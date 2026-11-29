// Vercel Serverless Function: Real-time Cloud Sync for MOA Blacklist & Notes
// Zero external npm dependencies (uses Node.js built-in fetch + Upstash Redis REST API)

const REDIS_KEY = 'moa_counter_blacklist_v3';

function getRedisCredentials() {
  // 1. Standard Vercel Marketplace (Upstash Redis) & Vercel KV env vars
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
  // 2. Custom prefix fallback (e.g., MOA_KV_REST_API_URL / MOA_KV_REST_API_TOKEN)
  const keys = Object.keys(process.env);
  for (const k of keys) {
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

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const creds = getRedisCredentials();
  if (!creds) {
    return res.status(200).json({
      configured: false,
      message: 'Vercel Storage (Upstash Redis) not connected yet.'
    });
  }

  try {
    if (req.method === 'GET') {
      const data = await redisCommand(creds, ['GET', REDIS_KEY]);
      if (!data || !data.result) {
        return res.status(200).json({
          configured: true,
          empty: true,
          data: null
        });
      }
      let parsed = null;
      try {
        parsed = typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
      } catch (e) {
        parsed = null;
      }
      return res.status(200).json({
        configured: true,
        empty: !parsed,
        data: parsed
      });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        body = JSON.parse(body);
      }
      if (!body || !Array.isArray(body.members)) {
        return res.status(400).json({ configured: true, ok: false, error: 'Invalid payload' });
      }
      const payload = {
        members: body.members,
        notes: typeof body.notes === 'string' ? body.notes : '',
        updatedAt: Number(body.updatedAt) || Date.now()
      };
      await redisCommand(creds, ['SET', REDIS_KEY, JSON.stringify(payload)]);
      return res.status(200).json({
        configured: true,
        ok: true,
        updatedAt: payload.updatedAt
      });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      ok: false,
      error: err.message || 'Sync server error'
    });
  }
};
