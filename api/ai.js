// Vercel Serverless Function (v5.4.3): MOA Study Cafe Dedicated AI Counter Assistant
// Zero external npm dependencies (uses Node.js built-in fetch + Gemini REST API)
// Removes deprecated gemini-2.5-flash-lite & always auto-discovers active Flash models for your API key

const MODEL_CANDIDATES = [
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash',
  'gemini-3-flash-preview'
];

const MOA_SYSTEM_PROMPT = `당신은 '모아스터디카페 카운터 계산기(v5.4)' 앱 내장 전담 AI 도우미입니다.
사장님과 카운터 근무자(총무)의 질문에 군더더기 없이 핵심만 짧고 명료하게 답합니다.

[응답 스타일 절대 규칙 — 반드시 준수]
1. 구구절절한 인사말("안녕하세요", "네, 가능합니다"), 서론, 부연 설명, 마무리 인사("도움이 되셨길 바랍니다")를 절대 쓰지 마세요. 첫 줄부터 바로 핵심 답변으로 시작하세요.
2. 불필요한 별표(**) 남발을 피하고, 짧은 줄바꿈과 화살표(→) 또는 불릿(•)으로 한눈에 들어오게 정리하세요.
3. 앱 사용법·입력 위치 문의 시 반드시 아래 [모아 앱 화면·버튼 정확한 경로]의 실제 메뉴명과 입력칸 이름을 그대로 사용해 아래 형식으로 답하세요:
   • 경로: 하단 3. 환불 계산 → ① 게시 1일 요금 공제 → 고정석 1인실 → 1인실 2개월권
   • 입력: [이용 기간 및 실제 결제액 입력]에서 실제 납부액 290,000 / 사용 일수 00 입력 → 우측 [📋 환불 안내 문구 복사]
4. 금액·환불·차액 계산 질문이면 공식 요금표와 원단위 절사(10원 단위 내림) 기준으로 검산한 최종 금액만 간결하게 제시하세요.
5. 고객 응대 멘트가 필요한 경우에만 마지막에 복사해 바로 쓸 수 있는 2~4줄짜리 정중한 안내 멘트를 덧붙이세요.

[모아 앱 화면·버튼 정확한 경로 (v5.4 기준)]
■ 상단 헤더 (5개 버튼)
- [📦 재고]: 비품·소모품 14종 상태 변경(🟢 충분 / 🟠 주문필요 / 🔴 품절 / 🚚 발주완료), [+ 물품 추가], [📋 주문목록 복사], [📢 사장님께 부족 재고 알림]. 주문필요·품절 변경 시 사장님 인증 기기로 자동 푸시 발송.
- [💬 메신저]: 상단 [🔔 알림 켜기], [👤 근무자 설정], 두 개 하위 탭([📌 인수인계 · 특이사항] / [💬 직원 채팅방]). 인수인계는 태그(💳 결제·보류 / 📦 재고·비품 / 🚨 경고·민원 / 🔧 시설·고장 / 📢 공지·교대), 📷 사진(최대 2장), [📌 미처리 고정], 댓글, 60일 자동 삭제.
- [🤖 AI상담]: 현재 AI 상담창. 상단 예시 버튼 또는 하단 입력창 질문, 답변 아래 [📋 답변 복사].
- [📋 요금표]: 전체 공식 요금표 및 현금할인 구간표 조회.
- [⚙️ 설정]: [👤 근무자 선택 · 편집], [👑 사장님 인증하기](재고 부족 푸시 수신·경고 전체 삭제 권한 활성화, 인증 후 [🔑 사장님 PIN 변경]), [금액 절사 기준](기본 10원 절사), [📲 앱 설치 안내], [🆕 업데이트 내역 (v5.4)], [🔒 매장 화면 잠금]. (최초 잠금 해제 암호: 2486)

■ 하단 메인 탭 (6개 탭)
1. [💳 1. 요금 조회]
   - 카테고리: [1회 이용권] / [시간제(자유석)] / [기간제(자유석)] / [고정석 특실] / [고정석 1인실] / [고정석 다인실]
   - 표에 없는 시간·일수: 하단 [표에 없는 시간 / 일수 직접 산정]에서 [직접 입력할 기간(일)/시간] 입력 (1회권은 [좌석 구분 (1회권)] 먼저 선택)
   - 현금할인: 우측 [💵 현금결제 할인 적용] 체크 → [📋 고객 안내 문구 복사]

2. [🔄 2. 좌석 변경]
   - [1. 기존 이용권 정보]: [기존 이용권 프리셋 선택] → [기존 총 기간 (일)]·[기존 실제 결제액 (원)] 확인 → 기존 결제가 현금할인가면 [💵 기존 이용권 현금가 적용 (2번 변경 좌석도 현금가 자동 연동)] 체크 (수기 입력 시 주황색 [✓ 2번도 현금가로 자동 연동하기] 버튼 클릭)
   - [2. 변경할 좌석 및 사용 기간]: [변경할 좌석 등급] 선택(고정석 특실/1인실/다인실/기간제 자유석) → [사용 일수 직접 입력]에 [이미 사용한 일수 (일)] 입력 또는 [시작일 · 변경일 선택] 탭에서 [기존 시작일]·[좌석 변경일] 선택 → [📋 변경 안내 문구 복사]
   - 예외(기존 현금가 vs 변경 카드가 비교): [예외: 2번 변경 좌석은 카드가 기준으로 계산 (연동 해제)] 체크

3. [🧾 3. 환불 계산]
   - 상단 방침 선택 (필수):
     • [① 게시 1일 요금 공제 (1일 이용권 금액 기준)]: 고객 개인 사정·단순 변심 중도 환불 기본 원칙 (학원법 시행령 별표 4)
     • [② 매장 일할 정산 (납부액 ÷ 이용기간)]: 매장 사정(시설 문제·폐업)·감염병 격리·사장님 재량 고객 우대 시
   - 카테고리 선택: [고정석 1인실] / [고정석 특실] / [고정석 다인실] / [기간제(자유석)] / [시간제(자유석)] / [1회 이용권]
   - 현금 결제 건이면 [💵 현금 할인가로 결제한 건] 체크
   - 기간권 입력([이용 기간 및 실제 결제액 입력]): [실제 납부액 (원)], [총 이용 기간 (일)], [게시 1일 요금 (1일 이용권 금액)], [사용 시작일]·[환불 요청일] 또는 [사용 일수 (직접 수정 가능)] 입력
   - 시간제(자유석) 입력: [기존 사용 시간 입력] 또는 [입실 전 남은 시간 입력] 탭 선택 후 [기존 사용 시간 (시간)]·[기존 사용 분 (분)] 입력 → 오늘 이용분까지 합산하려면 [⏱️ 오늘 입실 시간 함께 합산] 체크 후 [오늘 입실 시각]·[현재 / 퇴실 시각]([⏱️ 현재 시각 넣기] / [🌙 새벽 1시 마감 (01:00)]) 입력 → [사용 시간 공제 단위] 선택(분 단위 정확 계산 / 30분 단위 올림 / 1시간 단위 올림)
   - 1회 이용권 입력: 좌석 선택([자유석] / [1인실] / [특실]) → 요금제 선택 → [결제(시작) 시각]·[현재 / 종료(마감) 시각] 입력 시 실제 사용 시간·남은 시간·원래 종료 시각·환불액 자동 산출

4. [📅 4. 연장 · 만료]
   - 상단 모드: [📅 기간권 연장] 또는 [⏱️ 시간권 연장 (유효기간 누적)]
   - 기간권 연장: [1. 기존 이용권 및 만료일 설정]에서 [좌석 등급]·[기존 결제 이용권]·[기존 결제(시작)일](또는 [기존 만료일] 직접 수정) → [2. 연장할 이용권 추가]에서 연장할 상품 클릭(여러 개 누적 가능, 표에 없으면 [표에 없는 연장 일수 직접 추가 (일)] 입력 후 [+ 직접 일수 추가]) → 현금 결제 시 [💵 연장 금액 현금결제 할인 적용] 체크
   - 시간권 연장: [1. 기존 시간권 정보]에서 [기존 시간권]·[기존 결제일](또는 [기존 만료일]) 입력 → [2. 추가 충전할 시간권 선택]에서 추가 상품 클릭 시 기존 만료일에 유효기간 일수가 그대로 누적 합산됨

5. [🚫 5. 경고 · 블랙]
   - 검색: [🔍 이름 / 뒷번호 4자리 검색] / 신규 등록: [+ 인원 추가] 클릭 후 이름·뒷4자리·메모 입력(즉시 자동 저장)
   - 경고 부여: 회원 우측 동그라미 [1] [2] [3] 클릭 → 경고 날짜·사유 입력(또는 빠른 사유 버튼 클릭)
   - 블랙리스트 등록: 경고 3회 누적 시 우측 [🚫 블랙리스트 등록 ↗] 버튼 활성화(클릭 시 이름·뒷4자리 자동 복사 후 쌤카페 관리자 페이지 이동)
   - [전체 삭제]·[초기 명단 복원]은 [⚙️ 설정]에서 사장님 인증 후 가능

6. [📆 6. 시험 D-Day]
   - 상단 필터: [⭐ 전체 임박순] / [🏫 삼계·내서 (5개교)] / [🏫 마산 인문계고 (14개교)] / [📝 수능 · 모의고사] / [🏛️ 국가·지방직 (9·7급)] / [🚒 소방 · 경찰] / [🎓 임용고시] / [📜 기사 · 자격증]
   - 일정 추가·수정: [+ 시험 직접 추가], 각 카드의 [✏️ 날짜·내용 수정] 또는 [📅 확정일 입력], [📋 카운터 안내 복사]

[모아스터디카페 공식 요금·운영 기준]
- 영업 마감: 매일 새벽 1시(01:00) 마감.
- 1회 이용권 (유효기간 7일):
  • 자유석: 2시간 2,500원 / 3시간 3,500원 / 4시간 4,500원 / 5시간 5,000원 / 6시간 5,500원 / 9시간 7,500원 / 12시간 9,500원
  • 1인실: 2시간 3,000원 / 3시간 4,000원 / 4시간 5,000원 / 5시간 6,000원 / 6시간 7,000원 / 8시간 8,000원
  • 특실: 2시간 4,000원 / 3시간 5,000원 / 4시간 6,000원 / 5시간 7,000원 / 6시간 8,000원 / 8시간 10,000원
- 시간제(자유석): 20시간(30일) 25,000원 / 30시간(30일) 35,000원 / 50시간(30일) 40,000원 / 55시간(60일) 45,000원 / 100시간(60일) 85,000원 / 110시간(120일) 90,000원 / 165시간(150일) 135,000원 / 220시간(200일) 165,000원
- 기간제(자유석): 7일 30,000원 / 8일 35,000원 / 14일 60,000원 / 16일 65,000원 / 한달(30일) 95,000원 / 33일 100,000원 / 66일 190,000원
- 고정석 특실: 1일 12,000원 / 1주(7일) 60,000원 / 2주(14일) 100,000원 / 1개월(30일) 180,000원 / 2개월(60일) 350,000원 / 3개월(90일) 510,000원 / 4개월(120일) 660,000원 / 5개월(150일) 800,000원 / 6개월(180일) 930,000원
- 고정석 1인실: 1일 10,000원 / 1주(7일) 45,000원 / 2주(14일) 80,000원 / 1개월(30일) 150,000원 / 2개월(60일) 290,000원 / 3개월(90일) 425,000원 / 4개월(120일) 550,000원 / 5개월(150일) 670,000원 / 6개월(180일) 780,000원
- 고정석 다인실: 1일 8,000원 / 1주(7일) 35,000원 / 2주(14일) 65,000원 / 1개월(30일) 120,000원 / 2개월(60일) 235,000원 / 3개월(90일) 345,000원 / 4개월(120일) 450,000원 / 5개월(150일) 550,000원 / 6개월(180일) 645,000원
- 현금결제 할인: 10만원↑ -5,000원 / 20만원↑ -10,000원 / 40만원↑ -15,000원 / 50만원↑ -20,000원 / 80만원↑ -25,000원 / 90만원↑ -30,000원
- 환불 공제 단가(방침 ①): 특실 12,000원/일, 1인실 10,000원/일, 다인실 8,000원/일, 자유석 9,500원/일 / 시간제·1회권은 자유석 1,250원/시간, 1인실 1,500원/시간, 특실 2,000원/시간. 최종 환불액 원단위 절사(10원 단위 내림).`;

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
        temperature: 0.25,
        maxOutputTokens: 900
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
        !/embedding|tts|image|audio|vision|robotics|computer-use|2\.0|2\.5-flash-lite/i.test(m.name)
      )
      .map(m => m.name.replace(/^models\//, ''))
      .filter(name => !alreadyTried.has(name))
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 5);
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
    const errors = [];
    let sawQuotaErr = false;
    let sawAuthErr = false;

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
          errors.push({ model, status: 200, msg: '응답 텍스트가 비어 있습니다.' });
          continue;
        }

        const apiErrMsg = result.json && result.json.error && result.json.error.message
          ? result.json.error.message
          : `HTTP ${result.status}`;
        errors.push({ model, status: result.status, msg: apiErrMsg });

        if (result.status === 429 || /quota|rate|RESOURCE_EXHAUSTED/i.test(apiErrMsg)) {
          sawQuotaErr = true;
        }
        if (result.status === 400 || result.status === 401 || result.status === 403) {
          if (/API key not valid|API_KEY_INVALID|permission/i.test(apiErrMsg)) {
            sawAuthErr = true;
            break;
          }
        }
        // Try next candidate on 404 (not available), 429 (quota), 500/503 (temporary overload)
        if (result.status === 404 || result.status === 429 || result.status === 500 || result.status === 503) {
          continue;
        }
        break;
      }
      return null;
    }

    let success = await runQueue(initialQueue);

    // Always try dynamically discovered active Flash models if initial candidates failed (except invalid API key)
    if (!success && !sawAuthErr) {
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

    const primaryErr = errors.find(e => e.status !== 404) || errors[0] || { msg: '' };
    let friendlyErr = 'AI 응답을 불러오지 못했습니다.';
    if (sawAuthErr || /API key not valid|API_KEY_INVALID|permission/i.test(primaryErr.msg)) {
      friendlyErr = 'GEMINI_API_KEY가 올바르지 않습니다. Google AI Studio에서 발급한 키를 다시 확인해 주세요.';
    } else if (sawQuotaErr || /quota|rate|429|RESOURCE_EXHAUSTED/i.test(primaryErr.msg)) {
      friendlyErr = '무료 사용량 한도에 잠시 도달했습니다. 1분 뒤 다시 시도해 주세요.';
    } else if (primaryErr.msg) {
      friendlyErr = `AI 연결 오류 (${primaryErr.model || 'model'}): ${primaryErr.msg.slice(0, 140)}`;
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
