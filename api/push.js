// Vercel Serverless Function (v5.0): Web Push Subscription & Auto-VAPID Manager
// Stores VAPID keys & device push subscriptions securely in Upstash Redis (Zero manual key setup!)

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

async function redisSetJson(creds, key, obj) {
  await redisCommand(creds, ['SET', key, JSON.stringify(obj)]);
}

async function getOrCreateVapidKeys(creds) {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY.trim(),
      privateKey: process.env.VAPID_PRIVATE_KEY.trim()
    };
  }
  const existing = await redisGetJson(creds, VAPID_REDIS_KEY);
  if (existing && existing.publicKey && existing.privateKey) {
    return existing;
  }
  if (!webpush) return null;
  const generated = webpush.generateVAPIDKeys();
  const payload = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    createdAt: Date.now()
  };
  await redisSetJson(creds, VAPID_REDIS_KEY, payload);
  return payload;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const creds = getRedisCredentials();
  if (!creds) {
    return res.status(200).json({
      configured: false,
      webPushAvailable: !!webpush,
      message: 'Upstash Redis not connected.'
    });
  }

  try {
    if (req.method === 'GET') {
      const vapid = await getOrCreateVapidKeys(creds);
      const subs = (await redisGetJson(creds, SUBS_REDIS_KEY)) || [];
      return res.status(200).json({
        configured: true,
        webPushAvailable: !!webpush,
        publicKey: vapid ? vapid.publicKey : null,
        subscriberCount: Array.isArray(subs) ? subs.length : 0
      });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const action = (body && body.action) || 'subscribe';
      let subs = (await redisGetJson(creds, SUBS_REDIS_KEY)) || [];
      if (!Array.isArray(subs)) subs = [];

      if (action === 'subscribe') {
        const sub = body.subscription;
        if (!sub || !sub.endpoint) {
          return res.status(400).json({ ok: false, error: 'Missing subscription' });
        }
        const deviceId = String(body.deviceId || '').slice(0, 64) || ('dev_' + Date.now());
        const author = String(body.author || '').slice(0, 20);
        // Replace existing entry for same endpoint or same deviceId
        subs = subs.filter(x => x && x.subscription && x.subscription.endpoint !== sub.endpoint && x.deviceId !== deviceId);
        subs.push({
          deviceId,
          author,
          subscription: sub,
          updatedAt: Date.now()
        });
        await redisSetJson(creds, SUBS_REDIS_KEY, subs);
        return res.status(200).json({ ok: true, subscriberCount: subs.length });
      }

      if (action === 'unsubscribe') {
        const deviceId = String(body.deviceId || '');
        const endpoint = body.endpoint || '';
        subs = subs.filter(x => {
          if (!x || !x.subscription) return false;
          if (endpoint && x.subscription.endpoint === endpoint) return false;
          if (deviceId && x.deviceId === deviceId) return false;
          return true;
        });
        await redisSetJson(creds, SUBS_REDIS_KEY, subs);
        return res.status(200).json({ ok: true, subscriberCount: subs.length });
      }

      if (action === 'test') {
        if (!webpush) {
          return res.status(200).json({ ok: false, webPushAvailable: false, error: 'web-push package missing' });
        }
        const vapid = await getOrCreateVapidKeys(creds);
        if (!vapid) {
          return res.status(200).json({ ok: false, error: 'VAPID keys unavailable' });
        }
        webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);
        const deviceId = String(body.deviceId || '');
        const target = body.subscription
          ? { subscription: body.subscription }
          : subs.find(x => x && x.deviceId === deviceId);
        if (!target || !target.subscription) {
          return res.status(404).json({ ok: false, error: '먼저 [휴대폰 알림 켜기]를 눌러주세요.' });
        }
        const payload = JSON.stringify({
          title: '🔔 모아스터디카페 알림 테스트',
          body: '휴대폰 알림 팝업이 정상 작동합니다! 이제 새 메신저 글·채팅이 오면 바로 알려드려요.',
          tab: 'chat',
          url: '/?open=feed&tab=chat',
          tag: 'moa-test-' + Date.now()
        });
        await webpush.sendNotification(target.subscription, payload, { TTL: 60, urgency: 'high' });
        return res.status(200).json({ ok: true, sent: 1 });
      }

      return res.status(400).json({ ok: false, error: 'Unknown action' });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      webPushAvailable: !!webpush,
      ok: false,
      error: err.message || 'Push error'
    });
  }
};
