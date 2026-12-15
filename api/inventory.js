// Vercel Serverless Function (v5.2): Real-time Merge Sync for Inventory + Owner-Only Stock Alert Web Push
// Prevents concurrent overwrite via per-item updatedAt merge + notifies ONLY owner-authenticated devices

const INV_REDIS_KEY = 'moa_counter_inventory_v5';
const VAPID_REDIS_KEY = 'moa_counter_vapid_v5';
const SUBS_REDIS_KEY = 'moa_counter_push_subs_v5';
const VAPID_SUBJECT = 'mailto:moa-counter-app@example.com';

let webpush = null;
try {
  webpush = require('web-push');
} catch (e) {
  webpush = null;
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

function mergeInventoryItems(remoteItems, incomingItems, deletedIdsSet) {
  const map = new Map();
  if (Array.isArray(remoteItems)) {
    for (const item of remoteItems) {
      if (item && item.id && !deletedIdsSet.has(item.id)) {
        map.set(item.id, item);
      }
    }
  }
  if (Array.isArray(incomingItems)) {
    for (const item of incomingItems) {
      if (!item || !item.id || deletedIdsSet.has(item.id)) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const exTs = Number(existing.updatedAt) || 0;
        const inTs = Number(item.updatedAt) || 0;
        if (inTs >= exTs) {
          map.set(item.id, item);
        }
      }
    }
  }
  return Array.from(map.values());
}

async function dispatchOwnerStockPush(creds, notifyEvent) {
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
    const includeSelf = !!notifyEvent.includeSelf;
    // Target ONLY owner-authenticated devices!
    const targets = subs.filter(x =>
      x &&
      x.role === 'owner' &&
      x.subscription &&
      x.subscription.endpoint &&
      (includeSelf || x.deviceId !== senderDeviceId)
    );
    if (!targets.length) return { sent: 0, total: 0 };

    const payload = JSON.stringify({
      title: String(notifyEvent.title || '📦 [재고 부족 알림] 모아스터디카페').slice(0, 80),
      body: String(notifyEvent.body || '주문 필요 또는 품절 물품이 있습니다.').slice(0, 160),
      open: 'inv',
      url: '/?open=inv',
      tag: String(notifyEvent.tag || ('moa-inv-' + Date.now())).slice(0, 60)
    });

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
      const parsed = await redisGetJson(creds, INV_REDIS_KEY);
      if (!parsed || !Array.isArray(parsed.items)) {
        return res.status(200).json({ configured: true, empty: true, data: null });
      }
      return res.status(200).json({
        configured: true,
        empty: false,
        data: parsed
      });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);

      // Allow pure owner summary notification without modifying items
      if (body && body.action === 'notify_owner_only' && body.notifyEvent) {
        const pushRes = await dispatchOwnerStockPush(creds, body.notifyEvent);
        return res.status(200).json({
          configured: true,
          ok: true,
          ownerPushSent: pushRes.sent,
          ownerTargets: pushRes.total
        });
      }

      if (!body || !Array.isArray(body.items)) {
        return res.status(400).json({ configured: true, ok: false, error: 'Invalid payload' });
      }

      const existing = (await redisGetJson(creds, INV_REDIS_KEY)) || {};
      const mergedDeleted = Array.from(new Set([
        ...(Array.isArray(existing.deletedIds) ? existing.deletedIds : []),
        ...(Array.isArray(body.deletedIds) ? body.deletedIds : [])
      ])).slice(-100);
      const deletedSet = new Set(mergedDeleted);

      const mergedItems = mergeInventoryItems(existing.items, body.items, deletedSet);
      const nowTs = Math.max(Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0, Date.now());
      const payload = {
        items: mergedItems,
        deletedIds: mergedDeleted,
        updatedAt: nowTs
      };

      await redisCommand(creds, ['SET', INV_REDIS_KEY, JSON.stringify(payload)]);

      let pushResult = { sent: 0, total: 0 };
      if (body.notifyEvent) {
        pushResult = await dispatchOwnerStockPush(creds, body.notifyEvent);
      }

      return res.status(200).json({
        configured: true,
        ok: true,
        updatedAt: payload.updatedAt,
        ownerPushSent: pushResult.sent,
        ownerTargets: pushResult.total,
        data: payload
      });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      ok: false,
      error: err.message || 'Inventory sync error'
    });
  }
};
