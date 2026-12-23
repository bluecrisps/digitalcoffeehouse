"use strict";

/*
 * 닉네임 정책 모듈 (DEV-BE-007)
 *
 * 확정 규칙:
 * - 길이: 2~20자. trim + 내부 공백 단일화 후 측정합니다. 가입·변경 공통이며,
 *   입력값이 20자를 넘으면 금지어 치환 여부와 무관하게 거부합니다.
 * - 허용 문자: 한글 완성형 가~힣(U+AC00~U+D7A3), 영문(A-Z, a-z), 숫자(0-9),
 *   공백(앞뒤 trim, 내부 연속 공백은 1개로 합침), 밑줄(_), 마침표(.), 하이픈(-).
 *   그 외(한글 자모 단독 문자, 이모지, 한자, 가나, 전각 문자, 특수문자 대부분)는 거부합니다.
 *   결정 사항: ① 자모 단독 문자는 허용하지 않습니다(완성형만).
 *   ② 내부 공백은 연속 공백을 1개로 합쳐 허용합니다.
 *   ③ 한글·영문·숫자 중 최소 1자는 있어야 합니다(밑줄·마침표·하이픈만인 닉네임 거부).
 * - 금지어: 거부하지 않고 커피·차 테마 표현으로 자동 치환합니다.
 *   치환 후에도 20자를 넘으면 거부합니다.
 *   탐지 정규화: 공백·밑줄·하이픈·마침표를 제거해 붙여서 검사합니다(예: "씨 발", "f.u.c.k" 탐지).
 *   영문은 소문자화와 숫자→영문 치환(0→o, 1→i, 3→e, 4→a, 5→s, 7→t, 8→b)을 함께 적용합니다.
 * - 중복 금지(409)와 손상 닉네임 거부(isSuspiciousNickname)는 이 모듈이 아닌
 *   server.js가 담당합니다. 손상 패턴 검사가 금지어 치환보다 먼저 실행됩니다.
 */

const NICKNAME_MIN_LENGTH = 2;
const NICKNAME_MAX_LENGTH = 20;
const NICKNAME_NOTICE =
  "입력하신 닉네임의 일부 표현이 커피하우스 표현으로 바뀌어 저장됐습니다.";

const NICKNAME_ALLOWED_CHARS_DESCRIPTION =
  "한글(가~힣), 영문(A-Z, a-z), 숫자(0-9), 공백, 밑줄(_), 마침표(.), 하이픈(-)";

// ---------------------------------------------------------------------------
// 금지어 목록 (카테고리별, 한국어 + 영어). 부분 문자열 일치로 탐지합니다.
// 과도한 오탐을 막기 위해 정상 단어 안에서 흔히 등장하는 짧은 조각(admin→badminton,
// ass→classic, meth→method 등)은 제외하고, 명백한 비속어·사칭 표현 위주로 유지합니다.
// 치환은 거부가 아니므로 오탐이 생겨도 닉네임이 커피하우스 표현으로 바뀌는 수준에 그칩니다.
// ---------------------------------------------------------------------------
const BANNED_TERMS_BY_CATEGORY = {
  // 욕설
  profanity: [
    // 한국어
    "씨발", "씨팔", "시발", "쒸발", "염병", "병신", "븅신", "개새끼", "좆", "존나",
    "지랄", "미친놈", "후레자식", "멍청이", "개같은",
    // 영어 (어간 포함: fuck→fucker/fucking, shit→bullshit 등)
    "fuck", "shit", "bitch", "bastard", "asshole", "damn",
  ],
  // 성적인 비속어·표현
  sexual: [
    "섹스", "야동", "포르노", "자위", "보지", "자지", "음경", "오르가즘", "창녀", "강간",
    "sex", "porn", "pussy", "dick", "cock", "vagina", "penis", "whore", "slut", "orgasm",
    "masturbat",
  ],
  // 혐오·차별 표현
  hate: [
    "김치녀", "된장녀", "한남충", "맘충", "틀딱", "급식충", "정신병자", "게이새끼", "호모새끼",
    "nigger", "nigga", "chink", "gook", "kike", "spic", "wetback", "tranny",
  ],
  // 도박·불법 관련
  gambling_illegal: [
    "도박", "카지노", "바카라", "슬롯머신", "마약", "대마초", "코카인", "필로폰", "헤로인",
    "casino", "gambl", "cocaine", "heroin", "marijuana", "methamphetamine",
  ],
  // 타인 사칭·운영자 사칭 표현
  impersonation: [
    "운영자", "관리자", "디지털커피하우스", "커피하우스공식", "공식계정",
    "administrator", "moderator", "officialaccount", "digitalcoffeehouse",
  ],
};

const BANNED_TERMS = Object.values(BANNED_TERMS_BY_CATEGORY).flat();

// 금지어 치환 표현 풀 (커피·차 테마, 모두 20자 이하)
const REPLACEMENT_POOL = [
  "커피 한 잔의 사람",
  "차 한 모금의 독자",
  "모닝 아메리카노",
  "따뜻한 라떼 친구",
  "카푸치노의 이야기꾼",
  "에스프레소의 꿈꾸는 자",
  "허브티 향기의 산책자",
  "녹차 한 잔의 관찰자",
  "카페 창가의 독서인",
  "아메리카노의 여행자",
  "오후의 홍차 독자",
  "milk tea lover",
];

let replacementCursor = 0;
function pickReplacementExpression() {
  const expression =
    REPLACEMENT_POOL[replacementCursor % REPLACEMENT_POOL.length];
  replacementCursor += 1;
  return expression;
}

// ---------------------------------------------------------------------------
// 메시지 및 검증 정규식
// ---------------------------------------------------------------------------
const LENGTH_MESSAGE = `닉네임은 ${NICKNAME_MIN_LENGTH}자 이상 ${NICKNAME_MAX_LENGTH}자 이하로 입력해 주세요.`;
const INVALID_CHARACTERS_MESSAGE = `닉네임에는 ${NICKNAME_ALLOWED_CHARS_DESCRIPTION}만 사용할 수 있습니다.`;
const TOO_LONG_AFTER_REPLACEMENT_MESSAGE = `표현을 바꿔 저장한 뒤에도 닉네임이 ${NICKNAME_MAX_LENGTH}자를 넘어 사용할 수 없습니다. 더 짧은 닉네임을 입력해 주세요.`;
const STILL_BANNED_MESSAGE =
  "사용할 수 없는 표현이 포함되어 있습니다. 닉네임을 바꿔 입력해 주세요.";

const ALLOWED_NICKNAME_RE = /^[\uAC00-\uD7A3A-Za-z0-9 _.\-]+$/;
const REQUIRED_CHAR_RE = /[\uAC00-\uD7A3A-Za-z0-9]/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const LEET_MAP = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b" };
const SEPARATORS = new Set([" ", "_", "-", "."]);

function fail(message) {
  return { ok: false, status: 400, message };
}

function charLength(value) {
  return Array.from(value).length;
}

// 탐지용 정규화 문자열과 원본 코드포인트 인덱스 매핑을 만듭니다.
// 구분자(공백·밑줄·하이픈·마침표)는 제거하고, 영문은 소문자+리트 치환을 적용합니다.
function buildSearchText(value) {
  const chars = Array.from(value);
  let text = "";
  const map = [];
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (SEPARATORS.has(ch)) continue;
    let normalized = ch;
    if (ch >= "A" && ch <= "Z") normalized = ch.toLowerCase();
    else if (Object.prototype.hasOwnProperty.call(LEET_MAP, ch)) {
      normalized = LEET_MAP[ch];
    }
    text += normalized;
    map.push(i);
  }
  return { text, map };
}

// 가장 먼저 등장하는 금지어(같은 위치면 가장 긴 표현)를 원본 구간과 함께 찾습니다.
function findFirstBanned(value) {
  const { text, map } = buildSearchText(value);
  let best = null;
  for (const term of BANNED_TERMS) {
    const start = text.indexOf(term);
    if (start < 0) continue;
    if (
      !best ||
      start < best.start ||
      (start === best.start && term.length > best.term.length)
    ) {
      best = { start, term };
    }
  }
  if (!best) return null;
  return {
    origStart: map[best.start],
    origEnd: map[best.start + best.term.length - 1],
  };
}

function sanitizeBannedWords(value) {
  let result = value;
  let adjusted = false;
  for (let iteration = 0; iteration < 10; iteration += 1) {
    const hit = findFirstBanned(result);
    if (!hit) break;
    const chars = Array.from(result);
    chars.splice(
      hit.origStart,
      hit.origEnd - hit.origStart + 1,
      pickReplacementExpression()
    );
    result = chars.join("");
    adjusted = true;
  }
  return { value: result, adjusted, stillBanned: findFirstBanned(result) !== null };
}

/**
 * 닉네임 입력값을 정책에 맞게 처리합니다.
 * 성공: { ok: true, nickname, adjusted }
 * 실패: { ok: false, status: 400, message }
 * 중복 검증과 손상 패턴 검사는 호출자(server.js)가 먼저/이후에 담당합니다.
 */
function processNickname(rawValue) {
  if (typeof rawValue !== "string") {
    return fail(INVALID_CHARACTERS_MESSAGE);
  }
  if (CONTROL_CHAR_RE.test(rawValue)) {
    return fail(INVALID_CHARACTERS_MESSAGE);
  }

  const collapsed = rawValue.trim().replace(/ +/g, " ");
  const length = charLength(collapsed);
  if (length < NICKNAME_MIN_LENGTH || length > NICKNAME_MAX_LENGTH) {
    return fail(LENGTH_MESSAGE);
  }
  if (
    !ALLOWED_NICKNAME_RE.test(collapsed) ||
    !REQUIRED_CHAR_RE.test(collapsed)
  ) {
    return fail(INVALID_CHARACTERS_MESSAGE);
  }

  const sanitized = sanitizeBannedWords(collapsed);
  if (sanitized.stillBanned) {
    return fail(STILL_BANNED_MESSAGE);
  }
  if (charLength(sanitized.value) > NICKNAME_MAX_LENGTH) {
    return fail(TOO_LONG_AFTER_REPLACEMENT_MESSAGE);
  }
  return { ok: true, nickname: sanitized.value, adjusted: sanitized.adjusted };
}

module.exports = {
  NICKNAME_MIN_LENGTH,
  NICKNAME_MAX_LENGTH,
  NICKNAME_NOTICE,
  NICKNAME_ALLOWED_CHARS_DESCRIPTION,
  BANNED_TERMS_BY_CATEGORY,
  BANNED_TERMS,
  REPLACEMENT_POOL,
  processNickname,
};
