// Vercel Serverless Function (v5.2): Conflict-Free Merge Sync for MOA Blacklist & Notes
// Zero external npm dependencies (uses Node.js built-in fetch + Upstash Redis REST API)

const REDIS_KEY = 'moa_counter_blacklist_v3';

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

function mergeMembers(remoteMembers, incomingMembers, deletedSet) {
  const map = new Map();
  for (const m of (Array.isArray(remoteMembers) ? remoteMembers : [])) {
    if (m && m.id && !deletedSet.has(m.id)) map.set(m.id, m);
  }
  for (const m of (Array.isArray(incomingMembers) ? incomingMembers : [])) {
    if (!m || !m.id || deletedSet.has(m.id)) continue;
    const existing = map.get(m.id);
    if (!existing) {
      map.set(m.id, m);
    } else {
      const exTs = Number(existing.updatedAt) || 0;
      const inTs = Number(m.updatedAt) || 0;
      if (inTs >= exTs) {
        map.set(m.id, m);
      }
    }
  }
  return Array.from(map.values());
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
      const parsed = await redisGetJson(creds, REDIS_KEY);
      if (!parsed) {
        return res.status(200).json({ configured: true, empty: true, data: null });
      }
      return res.status(200).json({ configured: true, empty: false, data: parsed });
    }

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);
      if (!body || !Array.isArray(body.members)) {
        return res.status(400).json({ configured: true, ok: false, error: 'Invalid payload' });
      }

      const existing = (await redisGetJson(creds, REDIS_KEY)) || {};
      let payload;

      if (body.forceReplace === true) {
        payload = {
          members: body.members,
          notes: typeof body.notes === 'string' ? body.notes : '',
          notesUpdatedAt: Number(body.notesUpdatedAt) || Date.now(),
          deletedIds: [],
          updatedAt: Math.max(Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0, Date.now())
        };
      } else {
        const mergedDeleted = Array.from(new Set([
          ...(Array.isArray(existing.deletedIds) ? existing.deletedIds : []),
          ...(Array.isArray(body.deletedIds) ? body.deletedIds : [])
        ])).slice(-200);
        const deletedSet = new Set(mergedDeleted);

        const mergedMembers = mergeMembers(existing.members, body.members, deletedSet);
        const exNotesTs = Number(existing.notesUpdatedAt) || 0;
        const inNotesTs = Number(body.notesUpdatedAt) || 0;
        const finalNotes = (inNotesTs >= exNotesTs && typeof body.notes === 'string')
          ? body.notes
          : (typeof existing.notes === 'string' ? existing.notes : (typeof body.notes === 'string' ? body.notes : ''));
        const finalNotesTs = Math.max(exNotesTs, inNotesTs);

        payload = {
          members: mergedMembers,
          notes: finalNotes,
          notesUpdatedAt: finalNotesTs,
          deletedIds: mergedDeleted,
          updatedAt: Math.max(Number(existing.updatedAt) || 0, Number(body.updatedAt) || 0, Date.now())
        };
      }

      await redisCommand(creds, ['SET', REDIS_KEY, JSON.stringify(payload)]);
      return res.status(200).json({
        configured: true,
        ok: true,
        updatedAt: payload.updatedAt,
        data: payload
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
