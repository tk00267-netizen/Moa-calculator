// Vercel Serverless Function (v4.2): Free NEIS School Exam Auto-Sync + Middle School Keyword Fix + Debug Mode
// Zero external npm dependencies (uses Node.js built-in fetch)

const CUSTOM_EXAMS_KEY = 'moa_counter_exams_custom_v4';
const NEIS_CACHE_KEY = 'moa_counter_neis_cache_v4_2';
const NEIS_SCHOOLS_KEY = 'moa_counter_neis_schools_v4_2';
const NEIS_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours cache

// 경상남도교육청 NEIS 시도교육청코드: S10
const ATPT_CODE = 'S10';

// 마산 삼계·내서 핵심 5개교 + 마산 지역 일반 인문계 고등학교 전체 (총 17개교)
const TARGET_SCHOOLS = [
  { name: '삼계중학교', short: '삼계중', level: 'middle', group: 'samgye', addrHint: '마산' },
  { name: '내서중학교', short: '내서중', level: 'middle', group: 'samgye', addrHint: '마산' },
  { name: '광려중학교', short: '광려중', level: 'middle', group: 'samgye', addrHint: '마산' },
  { name: '마산내서여자고등학교', short: '마산내서여고', level: 'high', group: 'samgye', addrHint: '마산' },
  { name: '마산제일고등학교', short: '마산제일고', level: 'high', group: 'samgye', addrHint: '마산' },
  { name: '마산고등학교', short: '마산고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산여자고등학교', short: '마산여고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산중앙고등학교', short: '마산중앙고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산용마고등학교', short: '마산용마고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산무학여자고등학교', short: '마산무학여고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산제일여자고등학교', short: '마산제일여고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산삼진고등학교', short: '마산삼진고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산구암고등학교', short: '마산구암고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '마산가포고등학교', short: '마산가포고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '성지여자고등학교', short: '성지여고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '창신고등학교', short: '창신고', level: 'high', group: 'masan_high', addrHint: '마산' },
  { name: '합포고등학교', short: '합포고', level: 'high', group: 'masan_high', addrHint: '마산' }
];

// v4.2: 중학교 표기(2학기 2차 시험, 정기시험, 학기말 평가, 총괄평가 등)까지 모두 포착하도록 확장
const SCHOOL_EXAM_INCLUDE_RE = /중간|기말|지필|정기고사|정기평가|정기시험|1회\s*고사|2회\s*고사|1차\s*고사|2차\s*고사|1회\s*평가|2회\s*평가|1차\s*평가|2차\s*평가|1회\s*시험|2회\s*시험|1차\s*시험|2차\s*시험|학기말|총괄평가|고사|시험/;
const SCHOOL_EXAM_EXCLUDE_RE = /방학|개학|졸업|입학|체험|소풍|체육|축제|휴업|재량|예비소집|성적|원서|상담|설명회|학력평가|모의평가|모의고사|수능|수학능력|듣기|진단|기초학력|수행|체력|봉사|동아리|배치고사|선발고사|반편성|독서|한자|인증|자체평가|학교평가|교원|만족도|안전|심폐|소방|대피|건강|검진|예방|운전|면허|자격|경시|올림피아드|실기시험|편입|전입|재시험/;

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
  if (!creds) return null;
  const response = await fetch(creds.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });
  if (!response.ok) return null;
  return response.json();
}

async function redisGetJson(creds, key) {
  try {
    const res = await redisCommand(creds, ['GET', key]);
    if (!res || !res.result) return null;
    return typeof res.result === 'string' ? JSON.parse(res.result) : res.result;
  } catch (e) {
    return null;
  }
}

async function redisSetJson(creds, key, obj) {
  try {
    await redisCommand(creds, ['SET', key, JSON.stringify(obj)]);
  } catch (e) {}
}

function fmtYmd(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function ymdToIso(ymd) {
  if (!ymd || ymd.length !== 8) return '';
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function daysBetweenIso(isoA, isoB) {
  const a = new Date(isoA + 'T00:00:00Z');
  const b = new Date(isoB + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

function normalizeExamName(rawName, isoDate) {
  let clean = (rawName || '').trim();
  clean = clean
    .replace(/\(\s*\d+\s*일차\s*\)/g, '')
    .replace(/\d+\s*일차/g, '')
    .replace(/\d+\s*일째/g, '')
    .replace(/\(\s*\d+\s*\)/g, '')
    .replace(/\(\s*[123,·~\-\s]+학년\s*\)/g, '')
    .replace(/[123,·~\-]+\s*학년/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const month = Number((isoDate || '').slice(5, 7)) || 0;
  const sem = month >= 8 || month <= 2 ? '2학기' : '1학기';
  let kind = 'regular';
  if (/중간|1회\s*(고사|지필|평가|시험)|1차\s*(고사|지필|평가|시험)/.test(clean)) {
    kind = 'midterm';
  } else if (/기말|학기말|2회\s*(고사|지필|평가|시험)|2차\s*(고사|지필|평가|시험)/.test(clean)) {
    kind = 'final';
  }

  if (!/[12]학기/.test(clean)) {
    if (kind === 'midterm' && /1회|1차/.test(clean)) clean = `${sem} ${clean}`;
    else if (kind === 'final' && /2회|2차/.test(clean)) clean = `${sem} ${clean}`;
    else if (/^(중간|기말|지필|정기|총괄)/.test(clean)) clean = `${sem} ${clean}`;
  }

  if (!clean) clean = kind === 'midterm' ? `${sem} 중간고사` : (kind === 'final' ? `${sem} 기말고사` : `${sem} 지필고사`);
  return { clean, kind };
}

function mergeSchoolExamPeriods(rawList, school) {
  const sorted = [...rawList].sort((a, b) => a.date.localeCompare(b.date));
  const merged = [];

  for (const ev of sorted) {
    const { clean, kind } = normalizeExamName(ev.title, ev.date);
    const prev = merged[merged.length - 1];
    const gap = prev ? daysBetweenIso(prev.endDate, ev.date) : 999;

    const sameKind = prev && (
      prev.kind === kind ||
      prev.kind === 'regular' ||
      kind === 'regular' ||
      prev.rawEvent === clean
    );

    if (prev && gap >= 0 && gap <= 3 && sameKind) {
      if (ev.date > prev.endDate) prev.endDate = ev.date;
      if (!prev._dateSet.has(ev.date)) prev._dateSet.add(ev.date);
      if (ev.grades) {
        for (const g of ev.grades.split('·')) {
          if (g) prev._gradeSet.add(g);
        }
      }
      if (prev.kind === 'regular' && kind !== 'regular') {
        prev.kind = kind;
        prev.rawEvent = clean;
        prev.title = `${school.short} ${clean}`;
      }
    } else {
      const gradeSet = new Set();
      if (ev.grades) {
        for (const g of ev.grades.split('·')) {
          if (g) gradeSet.add(g);
        }
      }
      merged.push({
        id: `neis_${school.short}_${ev.date}_${merged.length}`,
        category: school.group === 'samgye' ? 'samgye' : 'masan_high',
        school: school.short,
        schoolFull: school.name,
        level: school.level,
        kind,
        title: `${school.short} ${clean}`,
        rawEvent: clean,
        date: ev.date,
        endDate: ev.date,
        _dateSet: new Set([ev.date]),
        _gradeSet: gradeSet,
        source: 'neis',
        confirmed: true
      });
    }
  }

  return merged.map(item => {
    const gradesArr = ['1학년', '2학년', '3학년'].filter(g => item._gradeSet.has(g));
    const grades = gradesArr.length === 3 ? '전학년' : gradesArr.join('·');
    const examDays = item._dateSet.size;
    return {
      id: item.id,
      category: item.category,
      school: item.school,
      schoolFull: item.schoolFull,
      level: item.level,
      title: item.title,
      rawEvent: item.rawEvent,
      date: item.date,
      endDate: item.endDate,
      examDays,
      grades,
      source: 'neis',
      confirmed: true
    };
  });
}

async function resolveSchoolCodes(neisKey, creds, forceRefresh = false) {
  const cached = !forceRefresh ? await redisGetJson(creds, NEIS_SCHOOLS_KEY) : null;
  const map = cached && typeof cached === 'object' ? cached : {};
  let updated = false;

  const missing = TARGET_SCHOOLS.filter(s => !map[s.name]);
  for (let i = 0; i < missing.length; i += 4) {
    const batch = missing.slice(i, i + 4);
    await Promise.all(batch.map(async (s) => {
      try {
        const url = `https://open.neis.go.kr/hub/schoolInfo?KEY=${encodeURIComponent(neisKey)}&Type=json&pIndex=1&pSize=20&ATPT_OFCDC_SC_CODE=${ATPT_CODE}&SCHUL_NM=${encodeURIComponent(s.name)}`;
        const res = await fetch(url);
        if (!res.ok) return;
        const json = await res.json();
        const rows = json?.schoolInfo?.[1]?.row || [];
        const exactInMasan = rows.find(r =>
          r.SCHUL_NM === s.name &&
          ((r.ORG_RDNMA || '').includes('마산') || (r.ORG_RDNMA || '').includes('창원'))
        );
        const exactAny = rows.find(r => r.SCHUL_NM === s.name);
        const inMasan = rows.find(r =>
          (r.ORG_RDNMA || '').includes('마산') || (r.ORG_RDNMA || '').includes('창원')
        );
        const chosen = exactInMasan || exactAny || inMasan || rows[0];
        if (chosen && chosen.SD_SCHUL_CODE) {
          map[s.name] = {
            code: chosen.SD_SCHUL_CODE,
            matchedName: chosen.SCHUL_NM,
            address: chosen.ORG_RDNMA || ''
          };
          updated = true;
        }
      } catch (e) {}
    }));
  }

  if (updated && creds) {
    await redisSetJson(creds, NEIS_SCHOOLS_KEY, map);
  }
  return map;
}

async function fetchAllNeisSchedules(neisKey, creds, includeDebug = false) {
  const schoolCodes = await resolveSchoolCodes(neisKey, creds, includeDebug);
  const now = new Date();
  const fromDt = new Date(now.getTime() - 10 * 86400000);
  const toDt = new Date(now.getTime() + 365 * 86400000);
  const fromYmd = fmtYmd(fromDt);
  const toYmd = fmtYmd(toDt);

  const allEvents = [];
  const debugInfo = {};
  let syncedSchools = 0;

  for (let i = 0; i < TARGET_SCHOOLS.length; i += 4) {
    const batch = TARGET_SCHOOLS.slice(i, i + 4);
    await Promise.all(batch.map(async (school) => {
      const entry = schoolCodes[school.name];
      const code = typeof entry === 'string' ? entry : entry?.code;
      if (!code) {
        if (includeDebug) debugInfo[school.short] = { error: 'School code not found' };
        return;
      }
      try {
        const url = `https://open.neis.go.kr/hub/SchoolSchedule?KEY=${encodeURIComponent(neisKey)}&Type=json&pIndex=1&pSize=300&ATPT_OFCDC_SC_CODE=${ATPT_CODE}&SD_SCHUL_CODE=${encodeURIComponent(code)}&AA_FROM_YMD=${fromYmd}&AA_TO_YMD=${toYmd}`;
        const res = await fetch(url);
        if (!res.ok) return;
        const json = await res.json();
        const rows = json?.SchoolSchedule?.[1]?.row || [];
        syncedSchools++;

        const filtered = [];
        const rawSample = [];
        for (const r of rows) {
          const evName = (r.EVENT_NM || '').trim();
          if (!evName) continue;
          const iso = ymdToIso(r.AA_YMD);
          if (!iso) continue;
          if (includeDebug && school.level === 'middle') {
            rawSample.push(`${iso}: ${evName}`);
          }
          if (!SCHOOL_EXAM_INCLUDE_RE.test(evName) || SCHOOL_EXAM_EXCLUDE_RE.test(evName)) continue;

          const gradeTags = [];
          if (r.ONE_GRADE_EVENT_YN === 'Y') gradeTags.push('1학년');
          if (r.TW_GRADE_EVENT_YN === 'Y') gradeTags.push('2학년');
          if (r.THREE_GRADE_EVENT_YN === 'Y') gradeTags.push('3학년');
          const grades = gradeTags.join('·');

          filtered.push({ date: iso, title: evName, grades });
        }

        const merged = mergeSchoolExamPeriods(filtered, school);
        allEvents.push(...merged);

        if (includeDebug && school.level === 'middle') {
          debugInfo[school.short] = {
            code,
            matchedName: entry?.matchedName || school.name,
            address: entry?.address || '',
            totalNeisRows: rows.length,
            matchedExamCount: merged.length,
            rawEventsSample: rawSample.slice(0, 40)
          };
        }
      } catch (e) {
        if (includeDebug && school.level === 'middle') {
          debugInfo[school.short] = { error: e.message };
        }
      }
    }));
  }

  allEvents.sort((a, b) => a.date.localeCompare(b.date));
  return {
    events: allEvents,
    syncedSchools,
    totalSchools: TARGET_SCHOOLS.length,
    syncedAt: Date.now(),
    ...(includeDebug ? { middleSchoolDebug: debugInfo } : {})
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const creds = getRedisCredentials();
  const neisKey = (process.env.NEIS_API_KEY || '').trim();

  try {
    if (req.method === 'GET') {
      const forceRefresh = req.query && (req.query.refresh === '1' || req.query.refresh === 'true');
      const isDebug = req.query && (req.query.debug === '1' || req.query.debug === 'true');
      const customData = creds ? await redisGetJson(creds, CUSTOM_EXAMS_KEY) : null;

      let neisResult = null;
      if (neisKey) {
        const cachedNeis = !forceRefresh && !isDebug && creds ? await redisGetJson(creds, NEIS_CACHE_KEY) : null;
        if (cachedNeis && cachedNeis.syncedAt && (Date.now() - cachedNeis.syncedAt < NEIS_CACHE_TTL_MS)) {
          neisResult = cachedNeis;
        } else {
          neisResult = await fetchAllNeisSchedules(neisKey, creds, isDebug);
          if (creds && neisResult && !isDebug) {
            await redisSetJson(creds, NEIS_CACHE_KEY, neisResult);
          }
        }
      }

      return res.status(200).json({
        redisConfigured: !!creds,
        neisConfigured: !!neisKey,
        customData: customData || null,
        neisEvents: neisResult ? neisResult.events : [],
        syncedSchools: neisResult ? neisResult.syncedSchools : 0,
        totalSchools: TARGET_SCHOOLS.length,
        lastNeisSync: neisResult ? neisResult.syncedAt : 0,
        ...(isDebug && neisResult?.middleSchoolDebug ? { middleSchoolDebug: neisResult.middleSchoolDebug } : {})
      });
    }

    if (req.method === 'POST') {
      if (!creds) {
        return res.status(200).json({ redisConfigured: false, ok: false });
      }
      let body = req.body;
      if (typeof body === 'string') body = JSON.parse(body);
      if (!body || !Array.isArray(body.exams)) {
        return res.status(400).json({ redisConfigured: true, ok: false, error: 'Invalid payload' });
      }
      const payload = {
        exams: body.exams,
        updatedAt: Number(body.updatedAt) || Date.now()
      };
      await redisSetJson(creds, CUSTOM_EXAMS_KEY, payload);
      return res.status(200).json({
        redisConfigured: true,
        ok: true,
        updatedAt: payload.updatedAt
      });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    return res.status(500).json({
      redisConfigured: !!creds,
      neisConfigured: !!neisKey,
      ok: false,
      error: err.message || 'Exam sync error'
    });
  }
};
