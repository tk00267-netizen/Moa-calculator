// Vercel Serverless Function (v5.2): Web Push + Store PIN (2486) + Owner Auth + Staff Roster
// Stores VAPID keys, device subscriptions (with role: owner|staff), owner PIN, and staff roster in Upstash Redis

const crypto = require('crypto');

const VAPID_REDIS_KEY = 'moa_counter_vapid_v5';
const SUBS_REDIS_KEY = 'moa_counter_push_subs_v5';
const OWNER_PIN_REDIS_KEY = 'moa_counter_owner_pin_v52';
const STAFF_ROSTER_REDIS_KEY = 'moa_counter_staff_roster_v52';
const VAPID_SUBJECT = 'mailto:moa-counter-app@example.com';

const DEFAULT_APP_PIN = '2486';
const DEFAULT_OWNER_PIN = '2486';
const DEFAULT_STAFF_ROSTER = ['사장님', '총무1', '총무2'];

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

function getAppPin() {
  return String(process.env.APP_PIN || DEFAULT_APP_PIN).trim();
}

async function getOwnerPinInfo(creds) {
  if (process.env.OWNER_PIN && String(process.env.OWNER_PIN).trim()) {
    return { pin: String(process.env.OWNER_PIN).trim(), source: 'env', customized: true };
  }
  const saved = await redisGetJson(creds, OWNER_PIN_REDIS_KEY);
  if (saved && saved.pin) {
    const p = String(saved.pin).trim();
    return { pin: p, source: 'redis', customized: p !== DEFAULT_OWNER_PIN };
  }
  return { pin: DEFAULT_OWNER_PIN, source: 'default', customized: false };
}

function makeOwnerToken(pin) {
  return crypto.createHash('sha256').update(`moa-owner-v52:${pin}`).digest('hex').slice(0, 32);
}

async function getStaffRoster(creds) {
  const saved = await redisGetJson(creds, STAFF_ROSTER_REDIS_KEY);
  if (saved && Array.isArray(saved.list) && saved.list.length > 0) {
    return saved.list;
  }
  return [...DEFAULT_STAFF_ROSTER];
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
      staffRoster: DEFAULT_STAFF_ROSTER,
      message: 'Upstash Redis not connected.'
    });
  }

  try {
    if (req.method === 'GET') {
      const [vapid, subsRaw, ownerPinInfo, staffRoster] = await Promise.all([
        getOrCreateVapidKeys(creds),
        redisGetJson(creds, SUBS_REDIS_KEY),
        getOwnerPinInfo(creds),
        getStaffRoster(creds)
      ]);
      const subs = Array.isArray(subsRaw) ? subsRaw : [];
      const ownerSubscriberCount = subs.filter(x => x && x.role === 'owner' && x.subscription && x.subscription.endpoint).length;
      return res.status(200).json({
        configured: true,
        webPushAvailable: !!webpush,
        publicKey: vapid ? vapid.publicKey : null,
        subscriberCount: subs.length,
        ownerSubscriberCount,
        ownerPinCustomized: ownerPinInfo.customized,
        ownerPinLockedByEnv: ownerPinInfo.source === 'env',
        staffRoster
      });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const action = (body && body.action) || 'subscribe';

      // 1. Store Access PIN verification (4-digit default 2486)
      if (action === 'verify_access') {
        const inputPin = String(body.pin || '').trim();
        if (inputPin === getAppPin()) {
          return res.status(200).json({ ok: true });
        }
        return res.status(200).json({ ok: false, error: '매장 암호가 올바르지 않습니다.' });
      }

      // 2. Owner PIN verification (grants ownerToken & upgrades device subscription role to 'owner')
      if (action === 'verify_owner') {
        const inputPin = String(body.pin || '').trim();
        const ownerPinInfo = await getOwnerPinInfo(creds);
        if (inputPin !== ownerPinInfo.pin) {
          return res.status(200).json({ ok: false, error: '사장님 인증 암호가 올바르지 않습니다.' });
        }
        const ownerToken = makeOwnerToken(ownerPinInfo.pin);
        const deviceId = String(body.deviceId || '').slice(0, 64);
        let subs = (await redisGetJson(creds, SUBS_REDIS_KEY)) || [];
        if (Array.isArray(subs) && deviceId) {
          let changed = false;
          subs = subs.map(x => {
            if (x && x.deviceId === deviceId) {
              changed = true;
              return { ...x, role: 'owner', author: String(body.author || x.author || '').slice(0, 20), updatedAt: Date.now() };
            }
            return x;
          });
          if (changed) await redisSetJson(creds, SUBS_REDIS_KEY, subs);
        }
        const ownerSubscriberCount = Array.isArray(subs)
          ? subs.filter(x => x && x.role === 'owner' && x.subscription && x.subscription.endpoint).length
          : 0;
        return res.status(200).json({
          ok: true,
          ownerToken,
          ownerPinCustomized: ownerPinInfo.customized,
          ownerPinLockedByEnv: ownerPinInfo.source === 'env',
          ownerSubscriberCount
        });
      }

      // 3. Revoke Owner Mode on this device
      if (action === 'revoke_owner') {
        const deviceId = String(body.deviceId || '').slice(0, 64);
        let subs = (await redisGetJson(creds, SUBS_REDIS_KEY)) || [];
        if (Array.isArray(subs) && deviceId) {
          subs = subs.map(x => (x && x.deviceId === deviceId ? { ...x, role: 'staff', updatedAt: Date.now() } : x));
          await redisSetJson(creds, SUBS_REDIS_KEY, subs);
        }
        return res.status(200).json({ ok: true });
      }

      // 4. Change Owner PIN (only authenticated owner; stored in Redis unless locked by Vercel env)
      if (action === 'change_owner_pin') {
        const ownerPinInfo = await getOwnerPinInfo(creds);
        if (ownerPinInfo.source === 'env') {
          return res.status(200).json({
            ok: false,
            error: 'Vercel 환경변수(OWNER_PIN)로 고정되어 있습니다. Vercel 설정에서 변경해 주세요.'
          });
        }
        const validToken = makeOwnerToken(ownerPinInfo.pin);
        const passedToken = String(body.ownerToken || '');
        const passedCurrentPin = String(body.currentPin || '').trim();
        if (passedToken !== validToken && passedCurrentPin !== ownerPinInfo.pin) {
          return res.status(200).json({ ok: false, error: '현재 사장님 인증이 필요합니다.' });
        }
        const newPin = String(body.newPin || '').trim();
        if (!/^\d{4,8}$/.test(newPin)) {
          return res.status(200).json({ ok: false, error: '새 암호는 숫자 4~8자리로 입력해 주세요.' });
        }
        await redisSetJson(creds, OWNER_PIN_REDIS_KEY, { pin: newPin, updatedAt: Date.now() });
        return res.status(200).json({
          ok: true,
          ownerToken: makeOwnerToken(newPin),
          ownerPinCustomized: newPin !== DEFAULT_OWNER_PIN
        });
      }

      // 5. Save Staff Roster (shared selectable worker buttons across all devices)
      if (action === 'save_roster') {
        const rawList = Array.isArray(body.list) ? body.list : [];
        const cleaned = [];
        for (const item of rawList) {
          const name = String(item || '').trim().slice(0, 12);
          if (name && !cleaned.includes(name) && cleaned.length < 12) {
            cleaned.push(name);
          }
        }
        if (!cleaned.length) cleaned.push(...DEFAULT_STAFF_ROSTER);
        await redisSetJson(creds, STAFF_ROSTER_REDIS_KEY, { list: cleaned, updatedAt: Date.now() });
        return res.status(200).json({ ok: true, staffRoster: cleaned });
      }

      // 6. Push Subscription Management
      let subs = (await redisGetJson(creds, SUBS_REDIS_KEY)) || [];
      if (!Array.isArray(subs)) subs = [];

      if (action === 'subscribe') {
        const sub = body.subscription;
        if (!sub || !sub.endpoint) {
          return res.status(400).json({ ok: false, error: 'Missing subscription' });
        }
        const deviceId = String(body.deviceId || '').slice(0, 64) || ('dev_' + Date.now());
        const author = String(body.author || '').slice(0, 20);

        // Verify ownerToken if device claims role === 'owner'
        const ownerPinInfo = await getOwnerPinInfo(creds);
        const validToken = makeOwnerToken(ownerPinInfo.pin);
        const isValidOwner = body.role === 'owner' && String(body.ownerToken || '') === validToken;
        const role = isValidOwner ? 'owner' : 'staff';

        subs = subs.filter(x => x && x.subscription && x.subscription.endpoint !== sub.endpoint && x.deviceId !== deviceId);
        subs.push({
          deviceId,
          author,
          role,
          subscription: sub,
          updatedAt: Date.now()
        });
        await redisSetJson(creds, SUBS_REDIS_KEY, subs);
        const ownerSubscriberCount = subs.filter(x => x && x.role === 'owner').length;
        return res.status(200).json({ ok: true, role, subscriberCount: subs.length, ownerSubscriberCount });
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
        const isInvTest = body.testType === 'inv';
        const payload = JSON.stringify(
          isInvTest
            ? {
                title: '📦 [사장님 재고 알림 테스트]',
                body: '재고가 부족하거나 품절되면 이 기기로 바로 알림 팝업이 도착합니다!',
                open: 'inv',
                url: '/?open=inv',
                tag: 'moa-inv-test-' + Date.now()
              }
            : {
                title: '🔔 모아스터디카페 알림 테스트',
                body: '휴대폰 알림 팝업이 정상 작동합니다! 이제 새 메신저 글·채팅이 오면 바로 알려드려요.',
                open: 'feed',
                tab: 'chat',
                url: '/?open=feed&tab=chat',
                tag: 'moa-test-' + Date.now()
              }
        );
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
