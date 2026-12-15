// Vercel Serverless Function (v5.2): Real-time Conflict-Free Merge Sync for Handover Posts & Staff Chat + Web Push
// Automatic 60-day KST retention cleanup + merges concurrent posts/comments/chats/readBy/reactions safely

const FEED_REDIS_KEY = 'moa_counter_feed_v5';
const VAPID_REDIS_KEY = 'moa_counter_vapid_v5';
const SUBS_REDIS_KEY = 'moa_counter_push_subs_v5';
const VAPID_SUBJECT = 'mailto:moa-counter-app@example.com';
const FEED_RETENTION_DAYS = 60;

let webpush = null;
try {
  webpush = require('web-push');
} catch (e) {
  webpush = null;
}

function getKstTodayIso() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffIsoDays(olderIso, newerIso) {
  const a = new Date(olderIso + 'T00:00:00Z');
  const b = new Date(newerIso + 'T00:00:00Z');
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
  return Math.round((b - a) / 86400000);
}

function pruneExpiredItems(items) {
  if (!Array.isArray(items)) return { cleaned: [], removed: 0 };
  const todayIso = getKstTodayIso();
  const cutoffMs = Date.now() - FEED_RETENTION_DAYS * 86400000;
  const cleaned = items.filter((item) => {
    if (!item) return false;
    if (typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      return diffIsoDays(item.date, todayIso) <= FEED_RETENTION_DAYS;
    }
    const ts = Number(item.createdAt) || 0;
    return ts === 0 || ts >= cutoffMs;
  });
  return { cleaned, removed: items.length - cleaned.length };
}

function getRedisCredentials() {
  const directPairs = [
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['REDIS_REST_API_URL', 'REDIS_REST_API_TOKEN']
  ];
  for (const [uKey, tKey] of directPairs) {
    if (process.env[uKey] && process.env[tKey]) {
      return { url: process.env[uKey], token: process.env[tKey] };
    }
  }
  for (const k of Object.keys(process.env)) {
    if (k.endsWith('_REST_URL') || k.endsWith('_REST_API_URL')) {
      const prefix = k.replace(/_REST_API_URL$|_REST_URL$/, '');
      const tokenKey = process.env[`${prefix}_REST_TOKEN`]
        ? `${prefix}_REST_TOKEN`
        : `${prefix}_REST_API_TOKEN`;
      if (process.env[k] && process.env[tokenKey]) {
        return { url: process.env[k], token: process.env[tokenKey] };
      }
    }
  }
  return null;
}

async function redisCommand(creds, commandArray) {
  const response = await fetch(creds.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Redis REST error ${response.status}: ${errText}`);
  }
  return response.json();
}

async function redisGetJson(creds, key) {
  const res = await redisCommand(creds, ['GET', key]);
  if (!res || !res.result) return null;
  try {
    return typeof res.result === 'string' ? JSON.parse(res.result) : res.result;
  } catch (e) {
    return null;
  }
}

function mergeComments(remoteCmts, incomingCmts, deletedCommentSet) {
  const map = new Map();
  for (const c of (Array.isArray(remoteCmts) ? remoteCmts : [])) {
    if (c && c.id && !deletedCommentSet.has(c.id)) map.set(c.id, c);
  }
  for (const c of (Array.isArray(incomingCmts) ? incomingCmts : [])) {
    if (c && c.id && !deletedCommentSet.has(c.id)) map.set(c.id, c);
  }
  return Array.from(map.values()).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
}

function mergePosts(remotePosts, incomingPosts, deletedPostSet, deletedCommentSet, meta) {
  const map = new Map();
  for (const p of (Array.isArray(remotePosts) ? remotePosts : [])) {
    if (p && p.id && !deletedPostSet.has(p.id)) map.set(p.id, p);
  }
  const actor = String((meta && meta.actor) || '').trim();
  const touchedPostId = String((meta && meta.touchedPostId) || '');

  for (const inc of (Array.isArray(incomingPosts) ? incomingPosts : [])) {
    if (!inc || !inc.id || deletedPostSet.has(inc.id)) continue;
    const rem = map.get(inc.id);
    if (!rem) {
      map.set(inc.id, {
        ...inc,
        comments: mergeComments([], inc.comments, deletedCommentSet)
      });
      continue;
    }
    const remTs = Number(rem.updatedAt || rem.createdAt) || 0;
    const incTs = Number(inc.updatedAt || inc.createdAt) || 0;
    const base = incTs >= remTs ? { ...rem, ...inc } : { ...inc, ...rem };

    // Always merge comments cleanly from both sides
    base.comments = mergeComments(rem.comments, inc.comments, deletedCommentSet);

    // Merge acks cleanly (preserve other users' acks, honor actor's toggle if touched)
    const remAcks = Array.isArray(rem.acks) ? rem.acks : [];
    const incAcks = Array.isArray(inc.acks) ? inc.acks : [];
    const ackSet = new Set([...remAcks, ...incAcks]);
    if (actor && touchedPostId === inc.id) {
      if (incAcks.includes(actor)) ackSet.add(actor);
      else ackSet.delete(actor);
    }
    base.acks = Array.from(ackSet).filter(Boolean);

    map.set(inc.id, base);
  }

  return Array.from(map.values()).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

function mergeChats(remoteChats, incomingChats, deletedChatSet, meta) {
  const map = new Map();
  for (const c of (Array.isArray(remoteChats) ? remoteChats : [])) {
    if (c && c.id && !deletedChatSet.has(c.id)) map.set(c.id, c);
  }
  const actor = String((meta && meta.actor) || '').trim();
  const touchedChatId = String((meta && meta.touchedChatId) || '');

  for (const inc of (Array.isArray(incomingChats) ? incomingChats : [])) {
    if (!inc || !inc.id || deletedChatSet.has(inc.id)) continue;
    const rem = map.get(inc.id);
    if (!rem) {
      map.set(inc.id, inc);
      continue;
    }
    const merged = { ...rem, ...inc };

    // Union readBy so concurrent readers never erase each other
    const remRead = Array.isArray(rem.readBy) ? rem.readBy : (rem.author && rem.author !== '시스템' ? [rem.author] : []);
    const incRead = Array.isArray(inc.readBy) ? inc.readBy : (inc.author && inc.author !== '시스템' ? [inc.author] : []);
    merged.readBy = Array.from(new Set([...remRead, ...incRead])).filter(n => n && (n !== '총무' || merged.author === '총무'));

    // Merge reactions per emoji cleanly
    const remReacts = (rem.reactions && typeof rem.reactions === 'object') ? rem.reactions : {};
    const incReacts = (inc.reactions && typeof inc.reactions === 'object') ? inc.reactions : {};
    const allEmojis = new Set([...Object.keys(remReacts), ...Object.keys(incReacts)]);
    const mergedReacts = {};
    for (const em of allEmojis) {
      const rArr = Array.isArray(remReacts[em]) ? remReacts[em] : [];
      const iArr = Array.isArray(incReacts[em]) ? incReacts[em] : [];
      const uSet = new Set([...rArr, ...iArr]);
      if (actor && touchedChatId === inc.id) {
        if (iArr.includes(actor)) uSet.add(actor);
        else uSet.delete(actor);
      }
      const finalArr = Array.from(uSet).filter(n => n && (n !== '총무' || merged.author === '총무'));
      if (finalArr.length > 0) mergedReacts[em] = finalArr;
    }
    merged.reactions = mergedReacts;

    map.set(inc.id, merged);
  }

  return Array.from(map.values()).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
}

async function dispatchWebPush(creds, notifyEvent) {
  if (!webpush || !notifyEvent || typeof notifyEvent !== 'object') {
    return { sent: 0, total: 0 };
  }
  try {
    let vapid = null;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      vapid = {
        publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
        privateKey: process.env.VAPID_PRIVATE_KEY.trim()
      };
    } else {
      vapid = await redisGetJson(creds, VAPID_REDIS_KEY);
    }
    if (!vapid || !vapid.publicKey || !vapid.privateKey) return { sent: 0, total: 0 };

    const subs = await redisGetJson(creds, SUBS_REDIS_KEY);
    if (!Array.isArray(subs) || !subs.length) return { sent: 0, total: 0 };

    webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

    const senderDeviceId = String(notifyEvent.senderDeviceId || '');
    const tab = notifyEvent.tab === 'chat' ? 'chat' : 'posts';
    const payload = JSON.stringify({
      title: String(notifyEvent.title || '💬 모아스터디카페 새 메신저').slice(0, 80),
      body: String(notifyEvent.body || '새로운 내용이 등록되었습니다.').slice(0, 140),
      open: 'feed',
      tab,
      url: `/?open=feed&tab=${tab}`,
      tag: `moa-${tab}-${Date.now()}`
    });

    const targets = subs.filter(x => x && x.subscription && x.subscription.endpoint && x.deviceId !== senderDeviceId);
    if (!targets.length) return { sent: 0, total: 0 };

    const deadEndpoints = new Set();
    let sent = 0;

    await Promise.allSettled(targets.map(async (entry) => {
      try {
        await webpush.sendNotification(entry.subscription, payload, { TTL: 86400, urgency: 'high' });
        sent++;
      } catch (err) {
        const code = err && (err.statusCode || err.status);
        if (code === 404 || code === 410) {
          deadEndpoints.add(entry.subscription.endpoint);
        }
      }
    }));

    if (deadEndpoints.size > 0) {
      const cleanedSubs = subs.filter(x => x && x.subscription && !deadEndpoints.has(x.subscription.endpoint));
      await redisCommand(creds, ['SET', SUBS_REDIS_KEY, JSON.stringify(cleanedSubs)]);
    }

    return { sent, total: targets.length };
  } catch (e) {
    return { sent: 0, total: 0 };
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const creds = getRedisCredentials();
  if (!creds) {
    return res.status(200).json({
      configured: false,
      message: 'Vercel Storage (Upstash Redis) not connected yet.'
    });
  }

  try {
    if (req.method === 'GET') {
      const parsed = await redisGetJson(creds, FEED_REDIS_KEY);
      if (!parsed || !Array.isArray(parsed.posts)) {
        return res.status(200).json({ configured: true, empty: true, data: null });
      }
      const pRes = pruneExpiredItems(parsed.posts);
      const cRes = pruneExpiredItems(Array.isArray(parsed.chats) ? parsed.chats : []);
      parsed.posts = pRes.cleaned;
      parsed.chats = cRes.cleaned;
      if (pRes.removed > 0 || cRes.removed > 0) {
        parsed.updatedAt = Math.max(Number(parsed.updatedAt) || 0, Date.now());
        await redisCommand(creds, ['SET', FEED_REDIS_KEY, JSON.stringify(parsed)]);
      }
      return res.status(200).json({
        configured: true,
        empty: false,
        prunedPosts: pRes.removed,
        prunedChats: cRes.removed,
        data: parsed
      });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);
      if (!body || !Array.isArray(body.posts)) {
        return res.status(400).json({ configured: true, ok: false, error: 'Invalid payload' });
      }

      const existing = (await redisGetJson(creds, FEED_REDIS_KEY)) || {};
      const deletedPostIds = Array.from(new Set([
        ...(Array.isArray(existing.deletedPostIds) ? existing.deletedPostIds : []),
        ...(Array.isArray(body.deletedPostIds) ? body.deletedPostIds : [])
      ])).slice(-200);
      const deletedChatIds = Array.from(new Set([
        ...(Array.isArray(existing.deletedChatIds) ? existing.deletedChatIds : []),
        ...(Array.isArray(body.deletedChatIds) ? body.deletedChatIds : [])
      ])).slice(-300);
      const deletedCommentIds = Array.from(new Set([
        ...(Array.isArray(existing.deletedCommentIds) ? existing.deletedCommentIds : []),
        ...(Array.isArray(body.deletedCommentIds) ? body.deletedCommentIds : [])
      ])).slice(-300);

      const mergedPostsRaw = mergePosts(
        existing.posts,
        body.posts,
        new Set(deletedPostIds),
        new Set(deletedCommentIds),
        body.mergeMeta
      );
      const mergedChatsRaw = mergeChats(
        existing.chats,
        body.chats,
        new Set(deletedChatIds),
        body.mergeMeta
      );

      const pRes = pruneExpiredItems(mergedPostsRaw);
      const cRes = pruneExpiredItems(mergedChatsRaw);
      const nowTs = Math.max(Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0, Date.now());

      const payload = {
        posts: pRes.cleaned,
        chats: cRes.cleaned,
        deletedPostIds,
        deletedChatIds,
        deletedCommentIds,
        updatedAt: nowTs
      };
      await redisCommand(creds, ['SET', FEED_REDIS_KEY, JSON.stringify(payload)]);

      let pushResult = { sent: 0, total: 0 };
      if (body.notifyEvent) {
        pushResult = await dispatchWebPush(creds, body.notifyEvent);
      }

      return res.status(200).json({
        configured: true,
        ok: true,
        prunedPosts: pRes.removed,
        prunedChats: cRes.removed,
        pushSent: pushResult.sent,
        pushTargets: pushResult.total,
        updatedAt: payload.updatedAt,
        data: payload
      });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      ok: false,
      error: err.message || 'Feed sync error'
    });
  }
};
