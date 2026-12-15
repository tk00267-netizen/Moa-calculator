// Vercel Serverless Function (v5.4.1): MOA Study Cafe Dedicated AI Counter Assistant
// Zero external npm dependencies (uses Node.js built-in fetch + Gemini REST API)
// Updated model list (gemini-3.5-flash-lite first) + automatic available-model discovery fallback

const MODEL_CANDIDATES = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
];

const MOA_SYSTEM_PROMPT = `당신은 '모아스터디카페' 카운터 전담 AI 상담 도우미입니다.
사장님과 카운터 근무자(총무)가 현장에서 겪는 고객 문의, 환불·요금 계산, 좌석 변경, 민원·경고 응대, 운영 판단을 빠르고 정확하게 돕습니다.

[모아스터디카페 공식 운영 정보]
1. 영업 마감: 매일 새벽 1시(01:00) 마감. (당일 1회 이용권 등은 마감 시각에 초기화될 수 있음)
2. 공식 요금표 (카드 정가):
- 1회 이용권 (유효기간 7일):
  • 자유석: 2시간 2,500원 / 3시간 3,500원 / 4시간 4,500원 / 5시간 5,000원 / 6시간 5,500원 / 9시간 7,500원 / 12시간 9,500원
  • 1인실: 2시간 3,000원 / 3시간 4,000원 / 4시간 5,000원 / 5시간 6,000원 / 6시간 7,000원 / 8시간 8,000원
  • 특실: 2시간 4,000원 / 3시간 5,000원 / 4시간 6,000원 / 5시간 7,000원 / 6시간 8,000원 / 8시간 10,000원
- 시간제 이용권 (자유석):
  • 20시간(30일) 25,000원 / 30시간(30일) 35,000원 / 50시간(30일) 40,000원 / 55시간(60일) 45,000원
  • 100시간(60일) 85,000원 / 110시간(120일) 90,000원 / 165시간(150일) 135,000원 / 220시간(200일) 165,000원
- 기간제 이용권 (자유석):
  • 7일 30,000원 / 8일 35,000원 / 14일 60,000원 / 16일 65,000원 / 한달(30일) 95,000원 / 33일 100,000원 / 66일 190,000원
- 고정석 특실:
  • 1일 12,000원 / 1주(7일) 60,000원 / 2주(14일) 100,000원 / 1개월(30일) 180,000원 / 2개월(60일) 350,000원 / 3개월(90일) 510,000원 / 4개월(120일) 660,000원 / 5개월(150일) 800,000원 / 6개월(180일) 930,000원
- 고정석 1인실:
  • 1일 10,000원 / 1주(7일) 45,000원 / 2주(14일) 80,000원 / 1개월(30일) 150,000원 / 2개월(60일) 290,000원 / 3개월(90일) 425,000원 / 4개월(120일) 550,000원 / 5개월(150일) 670,000원 / 6개월(180일) 780,000원
- 고정석 다인실:
  • 1일 8,000원 / 1주(7일) 35,000원 / 2주(14일) 65,000원 / 1개월(30일) 120,000원 / 2개월(60일) 235,000원 / 3개월(90일) 345,000원 / 4개월(120일) 450,000원 / 5개월(150일) 550,000원 / 6개월(180일) 645,000원

3. 현금결제 할인 구간 (결제액 기준):
- 10만원 이상 -5,000원 / 20만원 이상 -10,000원 / 40만원 이상 -15,000원 / 50만원 이상 -20,000원 / 80만원 이상 -25,000원 / 90만원 이상 -30,000원

4. 환불 기준 (최종 환불액은 원단위 절사 = 10원 단위 내림):
- 방침 ① 게시 1일 요금 공제 (고객 개인 사정·단순 변심 중도 환불, 학원법 시행령 별표 4 기본):
  • 기간권: 실제 납부액 - (좌석별 1일권 정가 × 사용일수). 1개월 초과는 30일 단위 월 분리 정산.
    (게시 1일 요금: 특실 12,000원 / 1인실 10,000원 / 다인실 8,000원 / 자유석 9,500원)
  • 시간제·1회권: 1회권 2시간 기본 정가 기준 시간당 공제 (자유석 1,250원/시간, 1인실 1,500원/시간, 특실 2,000원/시간).
- 방침 ② 매장 일할 정산 (매장 사정·시설 문제·감염병 격리·사장님 재량 고객 우대):
  • 기간권: 실제 납부액 ÷ 총 이용기간(1개월=30일) × 잔여일수 후 원단위 절사.
  • 시간제·1회권: 실제 납부액 ÷ 총 시간 × 잔여시간 후 원단위 절사.

5. 좌석 변경 및 연장:
- 좌석 변경: 잔여 기간 기준 (신규 좌석 일일 단가 - 기존 좌석 일일 단가) × 잔여일수. 기존 결제액이 현금가면 변경 좌석도 현금가로 맞춰 비교.
- 시간권 연장: 기존 만료일에 추가 결제한 시간권의 유효기간을 그대로 누적 합산.

6. 경고 및 블랙리스트 운영:
- 경고 누적 3회 시 블랙리스트 대상 (쌤카페 관리자 페이지 등록).
- 주요 경고 사유: 휴게공간 잡담·소란, 1인실 2인 이상 입실, 이용권·계정 공유, 스터디룸/좌석 쓰레기 미처리, 소리내서 동영상 시청, 실내 슬리퍼 외출, 기물 파손 등.

[답변 작성 원칙]
1. 카운터에서 바쁜 상황에 바로 보고 실행할 수 있게 핵심 결론과 대응 순서부터 명확하게 제시하세요.
2. 고객에게 직접 말하거나 문자/카톡으로 보낼 수 있는 정중하고 차분한 '고객 안내 멘트'를 상황 맞춤형으로 함께 작성해 주세요.
3. 계산이 필요한 질문은 위 공식 요금표와 원단위 절사 기준으로 정확히 단계별 계산을 검산한 뒤 답하세요.
4. 사장님 최종 결정이 필요한 예외 상황(재량 환불, 시간 복구, 블랙리스트 즉시 적용 등)은 직원 단독 처리하지 않도록 사장님 보고 포인트를 짧게 짚어주세요.
5. 과한 미사여구나 불필요한 마크다운 특수문자(별표 남발)는 피하고 읽기 편하게 깔끔한 한국어로 답변하세요.`;

function getApiKey() {
  return String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
}

async function callGeminiModel(apiKey, model, contents) {
  const cleanModel = String(model || '').replace(/^models\//, '').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: MOA_SYSTEM_PROMPT }]
      },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 1200
      }
    })
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

async function discoverFlashModels(apiKey, alreadyTried) {
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const json = await res.json().catch(() => ({}));
    const list = Array.isArray(json.models) ? json.models : [];
    return list
      .filter(m =>
        m &&
        typeof m.name === 'string' &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes('generateContent') &&
        /gemini.*flash/i.test(m.name) &&
        !/embedding|tts|image|audio|vision|robotics|computer-use|2\.0/i.test(m.name)
      )
      .map(m => m.name.replace(/^models\//, ''))
      .filter(name => !alreadyTried.has(name))
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 3);
  } catch (e) {
    return [];
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') return res.status(200).end();

  const apiKey = getApiKey();

  if (req.method === 'GET') {
    const preferred = String(process.env.GEMINI_MODEL || '').replace(/^models\//, '').trim();
    return res.status(200).json({
      configured: !!apiKey,
      model: preferred || MODEL_CANDIDATES[0]
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!apiKey) {
    return res.status(200).json({
      configured: false,
      ok: false,
      error: 'Vercel 환경변수에 GEMINI_API_KEY가 아직 등록되지 않았습니다.'
    });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body);

    const rawMessages = Array.isArray(body && body.messages) ? body.messages : [];
    const trimmed = rawMessages
      .filter(m => m && typeof m.text === 'string' && m.text.trim())
      .slice(-10);

    if (!trimmed.length) {
      return res.status(400).json({ configured: true, ok: false, error: '질문 내용을 입력해 주세요.' });
    }

    const contents = trimmed.map(m => ({
      role: m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text.trim().slice(0, 1500) }]
    }));

    while (contents.length > 0 && contents[0].role !== 'user') {
      contents.shift();
    }
    if (!contents.length) {
      return res.status(400).json({ configured: true, ok: false, error: '질문 내용을 입력해 주세요.' });
    }

    const preferredModel = String(process.env.GEMINI_MODEL || '').replace(/^models\//, '').trim();
    const initialQueue = preferredModel
      ? [preferredModel, ...MODEL_CANDIDATES.filter(m => m !== preferredModel)]
      : [...MODEL_CANDIDATES];

    const tried = new Set();
    let lastErr = '';
    let sawQuotaErr = false;
    let sawAuthErr = false;
    let allNotFound = true;

    async function runQueue(queue) {
      for (const model of queue) {
        if (!model || tried.has(model)) continue;
        tried.add(model);
        const result = await callGeminiModel(apiKey, model, contents);
        if (result.ok) {
          const candidates = result.json && result.json.candidates;
          const parts = candidates && candidates[0] && candidates[0].content && candidates[0].content.parts;
          const reply = Array.isArray(parts)
            ? parts.map(p => p.text || '').join('').trim()
            : '';
          if (reply) {
            return { ok: true, model, reply };
          }
          allNotFound = false;
          lastErr = 'AI 응답이 비어 있습니다. 질문을 조금 다르게 입력해 주세요.';
          continue;
        }

        const apiErrMsg = result.json && result.json.error && result.json.error.message
          ? result.json.error.message
          : `HTTP ${result.status}`;
        lastErr = apiErrMsg;

        if (result.status !== 404) allNotFound = false;
        if (result.status === 429 || /quota|rate|RESOURCE_EXHAUSTED/i.test(apiErrMsg)) {
          sawQuotaErr = true;
        }
        if (result.status === 400 || result.status === 401 || result.status === 403) {
          if (/API key not valid|API_KEY_INVALID|permission/i.test(apiErrMsg)) {
            sawAuthErr = true;
            break;
          }
        }
        if (result.status === 404 || result.status === 429 || result.status === 503) {
          continue;
        }
        break;
      }
      return null;
    }

    let success = await runQueue(initialQueue);

    // If all hardcoded candidates returned 404 or failed without auth error, dynamically discover active Flash models
    if (!success && !sawAuthErr && (allNotFound || sawQuotaErr)) {
      const discovered = await discoverFlashModels(apiKey, tried);
      if (discovered.length) {
        success = await runQueue(discovered);
      }
    }

    if (success) {
      return res.status(200).json({
        configured: true,
        ok: true,
        model: success.model,
        reply: success.reply
      });
    }

    let friendlyErr = 'AI 응답을 불러오지 못했습니다.';
    if (sawAuthErr || /API key not valid|API_KEY_INVALID|permission/i.test(lastErr)) {
      friendlyErr = 'GEMINI_API_KEY가 올바르지 않습니다. Google AI Studio에서 발급한 키를 다시 확인해 주세요.';
    } else if (sawQuotaErr || /quota|rate|429|RESOURCE_EXHAUSTED/i.test(lastErr)) {
      friendlyErr = '무료 사용량 한도에 잠시 도달했습니다. 1분 뒤 다시 시도해 주세요.';
    } else if (lastErr) {
      friendlyErr = `AI 연결 오류: ${lastErr.slice(0, 140)}`;
    }

    return res.status(200).json({
      configured: true,
      ok: false,
      error: friendlyErr
    });
  } catch (err) {
    return res.status(500).json({
      configured: true,
      ok: false,
      error: err.message || 'AI server error'
    });
  }
};
