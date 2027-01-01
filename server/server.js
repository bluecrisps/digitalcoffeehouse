"use strict";

/*
 * 디지털 커피하우스 MVP 서버 (DEV-BE-001)
 * - Node.js 빌트인만 사용 (node:http, node:sqlite, node:crypto 등). 외부 의존성 없음.
 * - 베일 게이트(Blind Veil)는 서버에서 강제합니다: 로그인/본인 사색이 없으면
 *   글 목록 쿼리 자체를 실행하지 않고 발제질문만 반환합니다.
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const tls = require("node:tls");
const { DatabaseSync } = require("node:sqlite");
const { NICKNAME_NOTICE, processNickname } = require("./nickname-policy");

const SERVER_DIR = __dirname;
const PROJECT_ROOT = path.resolve(SERVER_DIR, "..");

// ---------------------------------------------------------------------------
// .env 로더 (빌트인만). 실제 환경변수가 있으면 그것을 우선합니다.
// ---------------------------------------------------------------------------
function loadDotEnv() {
  try {
    const raw = fs.readFileSync(path.join(PROJECT_ROOT, ".env"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      const key = match[1];
      if (key in process.env) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // .env 파일이 없어도 정상 동작합니다.
  }
}
loadDotEnv();

// ---------------------------------------------------------------------------
// 설정
// ---------------------------------------------------------------------------
const HOST = process.env.HOST || "127.0.0.1";
const PORT = (() => {
  const parsed = Number.parseInt(process.env.PORT || "3000", 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`Invalid PORT: ${process.env.PORT}`);
  }
  return parsed;
})();
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
// 마스터 계정: 이 이메일로 가입한 계정만 마스터 권한을 가집니다. 미설정 시 마스터 기능은 꺼집니다.
// 마스터는 로그인 세션으로 인증하며, 회원 목록 조회와 멤버십 기간 조정을 할 수 있습니다.
const MASTER_EMAIL = String(process.env.MASTER_EMAIL || "").trim().toLowerCase();
// 마스터 권한 부여: MASTER_EMAIL과 일치해도 가입만으로는 자동 부여하지 않습니다.
// 최초 부트스트랩/테스트에서만 ALLOW_MASTER_SIGNUP=true로 명시적으로 허용하고, 부여 후에는 끄는 것을 권장합니다.
const ALLOW_MASTER_SIGNUP = String(process.env.ALLOW_MASTER_SIGNUP || "").trim() === "true";
// COOKIE_SECURE=true일 때만 세션 쿠키에 Secure 속성을 붙입니다. 기본값(미설정)에서는 붙이지 않아 로컬 HTTP 개발을 깨지 않습니다.
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || "").trim() === "true";
// SMTP 설정: SMTP_HOST와 SMTP_FROM이 모두 있을 때만 비밀번호 재설정 메일을 실제로 발송합니다.
// 없으면 발송하지 않고 계정 존재 여부와 무관한 공통 안내만 반환합니다.
// 로컬에서 재설정 링크를 직접 확인해야 할 때만 DEV_ECHO_RESET_LINK=true(비운영 한정)를 명시합니다.
const SMTP_HOST = String(process.env.SMTP_HOST || "").trim();
const SMTP_PORT = (() => {
  const n = Number.parseInt(process.env.SMTP_PORT || "587", 10);
  return Number.isInteger(n) && n > 0 ? n : 587;
})();
const SMTP_SECURE = String(process.env.SMTP_SECURE || "").trim() === "true";
const SMTP_USER = String(process.env.SMTP_USER || "").trim();
const SMTP_PASS = String(process.env.SMTP_PASS || "");
const SMTP_FROM = String(process.env.SMTP_FROM || "").trim();
const MAIL_FROM_NAME = String(process.env.MAIL_FROM_NAME || "디지털 커피하우스").trim() || "디지털 커피하우스";
const SMTP_CONFIGURED = !!(SMTP_HOST && SMTP_FROM);
// 운영 여부. production에서는 개발용 재설정 링크 에코를 항상 끕니다.
const IS_PRODUCTION = String(process.env.NODE_ENV || "").trim().toLowerCase() === "production";
// 비밀번호 재설정 링크(토큰 포함)를 응답·로그에 노출하는 개발/테스트 전용 명시적 옵트인.
// DEV_ECHO_RESET_LINK=true 이고 NODE_ENV !== production 일 때만 동작합니다.
const DEV_ECHO_RESET_LINK =
  String(process.env.DEV_ECHO_RESET_LINK || "").trim() === "true" && !IS_PRODUCTION;
// 이메일 인증(마스터 승격) 토큰 정책 (2026-12-31, PR #4)
// - 토큰 유효 30분, 1회용, 같은 계정의 새 발급은 이전 미사용 토큰을 무효화합니다.
// - 확인 실패가 5회에 도달하면 토큰을 무효화합니다.
const EMAIL_VERIFY_PURPOSE_MASTER = "master_promotion";
const EMAIL_VERIFY_TTL_MS = 30 * 60 * 1000;
const EMAIL_VERIFY_MAX_ATTEMPTS = 5;
// 인증 메일 재요청 레이트 리밋: 계정·IP 각 시간당 3회.
const EMAIL_VERIFY_RESEND_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_RESEND_MAX = 3;
// 비밀번호 재설정 요청 레이트 리밋(이메일 폭탄 차단): 시간당 이메일 3회 / IP 10회.
const PASSWORD_RESET_RATE_WINDOW_MS = 60 * 60 * 1000;
const PASSWORD_RESET_EMAIL_MAX = 3;
const PASSWORD_RESET_IP_MAX = 10;
// 개인정보 암호화 키 (이메일·닉네임). 32바이트 hex(64자) 또는 base64 32바이트를 지원합니다.
// 미설정 시 로컬 개발용으로 DB 파일 옆 .encryption-key 파일에서 읽거나 새로 생성합니다.
// 운영에서는 반드시 환경변수로 주입하고, 키를 잃으면 암호화된 이메일을 복호화할 수 없습니다.
function loadEncryptionKey() {
  const raw = String(process.env.DATA_ENCRYPTION_KEY || "").trim();
  const fromString = (value) => {
    if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
    try {
      const buf = Buffer.from(value, "base64");
      if (buf.length === 32) return buf;
    } catch {}
    return null;
  };
  if (raw) {
    const key = fromString(raw);
    if (!key) throw new Error("DATA_ENCRYPTION_KEY는 32바이트 hex(64자) 또는 base64(32바이트)로 설정해 주세요.");
    return key;
  }
  return null;
}
let DATA_ENCRYPTION_KEY = loadEncryptionKey();

const RAW_DB_PATH =
  process.env.DATABASE_PATH || process.env.DB_PATH || "server/data/coffeehouse.db";
const DB_PATH =
  RAW_DB_PATH === ":memory:" ? RAW_DB_PATH : path.resolve(PROJECT_ROOT, RAW_DB_PATH);

const MAX_BODY_BYTES = 64 * 1024;
const SESSION_COOKIE = "coffeehouse_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7일
const LOGIN_MAX_FAILURES = 5;
const LOGIN_WINDOW_MS = 3 * 60 * 60 * 1000; // 5회 실패 시 3시간 동안 로그인 잠금
const LOGIN_LOCK_MS = 3 * 60 * 60 * 1000;
// 닉네임 변경 정책 C안: 가입 후 7일 이내 1회 무료 변경, 이후 마지막 변경 기준 30일 쿨다운.
const NICKNAME_INITIAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const NICKNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
// 연령 정책 (2026-12-11 PM 확정): 가입은 만 14세가 되는 생일부터 가능합니다(만 나이 기준).
// 성인 콘텐츠 기준은 한국 청소년보호법식: 만 19세가 되는 해의 1월 1일부터 성인으로 봅니다.
// 예) 2026년에는 2007.12.31.생까지 성인, 2008.01.01.생은 미성년.
//     2027.01.01.부터 2008.01.01.~2008.12.31.생도 성인이 되어 성인 콘텐츠에 접근할 수 있습니다.
// 아젠다별 제한은 AGENDAS.restriction 참조. 생년월일은 가입 시 수집합니다.
const MIN_SIGNUP_AGE = 14;
const ADULT_AGE = 19;
// 성인 제한 아젠다에서 프론트에 노출할 최소 생년 기준 연도 안내용 상수입니다.
function adultCutoffBirthYear(onDate) {
  const now = onDate || new Date();
  // 만 19세가 되는 해의 1월 1일 = (현재연도 - 19)년생의 12월 31일까지가 성인입니다.
  return now.getFullYear() - ADULT_AGE;
}
// 탈퇴 시 한 번에 파기할 수 있는 본인 게시물/대댓글 최대 개수 (요청 본문 보호용 상한).
const MAX_DESTROY_PER_WITHDRAW = 500;
// 무료체험: MY 페이지에서 신청한 회원은 신청 시점부터 168시간 동안 유료회원과 동일하게 이용할 수 있습니다.
// 무료체험은 계정당 1회만 허용합니다(trial_started_at은 실제 신청 시점에 기록).
const TRIAL_DURATION_MS = 168 * 60 * 60 * 1000;
// 무료체험 반복 지급 방지(B안, 2026-12-24): 탈퇴·재가입 우회를 막기 위한 단기 해시 저장소 설정.
// 이메일 HMAC 전용 pepper. 설정하면 그것을, 없으면 기존 서버 HMAC 비밀(DATA_ENCRYPTION_KEY)을 재사용합니다.
// 운영에서는 DB 밖에 보관하는 별도 TRIAL_HASH_PEPPER 설정을 권장합니다.
const TRIAL_HASH_PEPPER = String(process.env.TRIAL_HASH_PEPPER || "").trim() || null;
// 해시 보관 기간(일). 기본 180일, 양의 정수만 허용하며 1..730 범위로 보정합니다.
const TRIAL_HASH_RETENTION_DAYS = (() => {
  const raw = String(process.env.TRIAL_HASH_RETENTION_DAYS || "").trim();
  if (!/^\d+$/.test(raw)) return 180;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return 180;
  return Math.min(Math.max(n, 1), 730);
})();
const TRIAL_HASH_RETENTION_MS = TRIAL_HASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
// 만료 데이터 정리 배치 주기(기본 1시간, 2026-12-31 PR #5).
// 1000ms 미만이거나 잘못된 값이면 기본값을 씁니다. (스모크 테스트에서만 짧은 주기로 검증)
const CLEANUP_INTERVAL_MS = (() => {
  const raw = String(process.env.CLEANUP_INTERVAL_MS || "").trim();
  if (!/^\d+$/.test(raw)) return 60 * 60 * 1000;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1000) return 60 * 60 * 1000;
  return n;
})();
const MEMBERSHIP_FREE = "free";
const MEMBERSHIP_TRIAL = "trial";
const MEMBERSHIP_PAID = "paid";

// ---------------------------------------------------------------------------
// 아젠다 상수 (SPEC 기준 3개, 프론트 시안과 동일한 제목/발제질문)
// ---------------------------------------------------------------------------
// 카테고리 체계 (2026-12-16 사용자 요청): 언론사식 분류 + 일상 속 논쟁.
// 프론트 카테고리 탭/섹션 표기와 제안 폼 선택지로 함께 쓰입니다.
const AGENDA_CATEGORIES = [
  { key: "politics", label: "정치" },
  { key: "society", label: "사회" },
  { key: "economy", label: "경제" },
  { key: "culture", label: "문화" },
  { key: "tech", label: "기술" },
  { key: "environment", label: "환경" },
  { key: "daily", label: "일상 논쟁" },
];
const AGENDA_CATEGORY_KEYS = AGENDA_CATEGORIES.map((c) => c.key);
const AGENDA_CATEGORY_LABELS = new Map(AGENDA_CATEGORIES.map((c) => [c.key, c.label]));

const AGENDAS = [
  {
    key: "part1",
    title: "1부 투표 무용론과 피로감",
    question:
      "\u201C내가 한 표를 행사해 봤자 세상이 바뀌지 않는다\u201D는 생각에 얼마나 공감하시나요?",
    // 성인 제한: 만 19세가 되는 해의 1월 1일부터 접근 가능 (한국 청소년보호법 기준, 2026-12-11 PM 확정).
    restriction: "adult",
    minAge: ADULT_AGE,
    category: "politics",
  },
  {
    key: "part2",
    title: "2부 성과 사회와 프레카리아트",
    question:
      "현대 사회에서 나의 자존감은 \u2018성과\u2019와 어떻게 연결되어 있으며, 왜 우리는 연대하지 못할까요?",
    minAge: 14,
    category: "society",
  },
  {
    key: "part3",
    title: "3부 공론장의 복원과 훈련",
    question:
      "사견과 감정이 난무하는 인터넷 시대, 우리는 어떻게 공적인 대화를 나누는 법을 되살릴 수 있을까요?",
    minAge: 14,
    category: "society",
  },
];
const AGENDAS_BY_KEY = new Map(AGENDAS.map((a) => [a.key, a]));

function publicAgenda(agenda) {
  return {
    key: agenda.key,
    title: agenda.title,
    question: agenda.question,
    minAge: agenda.minAge,
    category: agenda.category || "daily",
    categoryLabel: AGENDA_CATEGORY_LABELS.get(agenda.category || "daily") || "일상 논쟁",
    restriction: agenda.restriction || null,
    // 성인 제한 아젠다는 현재 연도 기준 성인 생년 컷오프를 함께 내려줍니다. (예: 2026년 -> 2007)
    adultEligibleBirthYear:
      agenda.restriction === "adult" ? adultCutoffBirthYear() : null,
  };
}

// ---------------------------------------------------------------------------
// 데이터베이스 (node:sqlite)
// ---------------------------------------------------------------------------
if (DB_PATH !== ":memory:") {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  // 환경변수가 없으면 로컬 개발용 키 파일을 DB 옆에 둡니다. (git 제외 대상: server/data/)
  if (!DATA_ENCRYPTION_KEY) {
    const keyFile = DB_PATH + ".encryption-key";
    try {
      const saved = fs.readFileSync(keyFile, "utf8").trim();
      if (/^[0-9a-fA-F]{64}$/.test(saved)) DATA_ENCRYPTION_KEY = Buffer.from(saved, "hex");
    } catch {}
    if (!DATA_ENCRYPTION_KEY) {
      DATA_ENCRYPTION_KEY = crypto.randomBytes(32);
      try { fs.writeFileSync(keyFile, DATA_ENCRYPTION_KEY.toString("hex"), { encoding: "utf8", mode: 0o600 }); } catch {}
    }
  }
} else if (!DATA_ENCRYPTION_KEY) {
  DATA_ENCRYPTION_KEY = crypto.randomBytes(32);
}
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
try {
  db.exec("PRAGMA journal_mode = WAL;");
} catch {
  // :memory: 등에서는 WAL을 쓸 수 없어도 무시합니다.
}
db.exec("PRAGMA busy_timeout = 5000;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_enc TEXT,
  email_hash TEXT,
  nickname TEXT NOT NULL,
  nickname_enc TEXT,
  nickname_hash TEXT,
  password_hash TEXT NOT NULL,
  nontong_consent INTEGER NOT NULL DEFAULT 0,
  nontong_consented_at TEXT,
  terms_consented_at TEXT,
  privacy_consented_at TEXT,
  trial_started_at TEXT,
  trial_ends_at TEXT,
  membership_status TEXT NOT NULL DEFAULT 'free',
  paid_until TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  email_verified_at TEXT,
  birth_date TEXT,
  withdrawn_at TEXT,
  applied_at TEXT,
  nickname_changed_at TEXT,
  nickname_change_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  agenda_key TEXT NOT NULL,
  body TEXT NOT NULL,
  hidden_at TEXT,
  hidden_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_one_reflection_per_agenda
  ON posts(user_id, agenda_key) WHERE hidden_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_posts_agenda_created
  ON posts(agenda_key, created_at);

CREATE TABLE IF NOT EXISTS replies (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  hidden_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_replies_post_created
  ON replies(post_id, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reporter_id TEXT REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'received',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  email TEXT NOT NULL,
  email_enc TEXT,
  email_hash TEXT,
  source TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  user_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nickname_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  old_nickname TEXT NOT NULL,
  new_nickname TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nickname_history_user_created
  ON nickname_history(user_id, created_at);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- 이메일 인증(마스터 승격) 토큰 (2026-12-31, PR #4). 평문 토큰은 저장하지 않고 SHA-256 해시만 둡니다.
CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user_purpose
  ON email_verifications(user_id, purpose);

CREATE TABLE IF NOT EXISTS agenda_proposals (
  id TEXT PRIMARY KEY,
  proposer_id TEXT REFERENCES users(id),
  title TEXT NOT NULL,
  question TEXT NOT NULL,
  context TEXT,
  restriction TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reject_reason TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  agenda_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agenda_proposals_status_created ON agenda_proposals(status, created_at);
CREATE INDEX IF NOT EXISTS idx_agenda_proposals_proposer_created ON agenda_proposals(proposer_id, created_at);

-- 무료체험 반복 지급 방지(B안): 계정과 연결하지 않는 단기 이메일 해시 저장소.
-- 평문 이메일·user_id 컬럼/FK를 두지 않으며, 보관 기간이 지나면 purgeExpiredTrialHashes가 삭제합니다.
CREATE TABLE IF NOT EXISTS trial_redemption_hashes (
  email_hmac TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trial_redemption_hashes_expires ON trial_redemption_hashes(expires_at);
`);

// 기존 DB 마이그레이션: 닉네임 정책 컬럼이 없으면 추가합니다. (신규 DB는 위 스키마에 이미 포함됨)
const existingUserColumns = new Set(
  db.prepare("PRAGMA table_info(users)").all().map((c) => c.name)
);
if (!existingUserColumns.has("nickname_changed_at")) {
  db.exec("ALTER TABLE users ADD COLUMN nickname_changed_at TEXT");
}
if (!existingUserColumns.has("nickname_change_count")) {
  db.exec(
    "ALTER TABLE users ADD COLUMN nickname_change_count INTEGER NOT NULL DEFAULT 0"
  );
}
if (!existingUserColumns.has("birth_date")) {
  db.exec("ALTER TABLE users ADD COLUMN birth_date TEXT");
}
// 개인정보 수집·이용 동의 시각 (2026-12-31, PR #3). 기존 DB는 컬럼만 추가하고 과거 가입자 값은 NULL로 둡니다.
if (!existingUserColumns.has("privacy_consented_at")) {
  db.exec("ALTER TABLE users ADD COLUMN privacy_consented_at TEXT");
}
// 이메일 인증 시각 (2026-12-31, PR #4). 기존 DB는 컬럼만 추가하고 값을 채우지 않습니다.
// 기존 role='master' 계정도 email_verified_at이 NULL이면 마스터 권한이 없습니다(no grandfathering).
if (!existingUserColumns.has("email_verified_at")) {
  db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
}
if (!existingUserColumns.has("withdrawn_at")) {
  db.exec("ALTER TABLE users ADD COLUMN withdrawn_at TEXT");
}
if (!existingUserColumns.has("email_enc")) db.exec("ALTER TABLE users ADD COLUMN email_enc TEXT");
if (!existingUserColumns.has("email_hash")) db.exec("ALTER TABLE users ADD COLUMN email_hash TEXT");
if (!existingUserColumns.has("nickname_enc")) db.exec("ALTER TABLE users ADD COLUMN nickname_enc TEXT");
if (!existingUserColumns.has("nickname_hash")) db.exec("ALTER TABLE users ADD COLUMN nickname_hash TEXT");
if (!existingUserColumns.has("trial_ends_at")) db.exec("ALTER TABLE users ADD COLUMN trial_ends_at TEXT");
if (!existingUserColumns.has("membership_status")) db.exec("ALTER TABLE users ADD COLUMN membership_status TEXT NOT NULL DEFAULT 'free'");
if (!existingUserColumns.has("paid_until")) db.exec("ALTER TABLE users ADD COLUMN paid_until TEXT");
if (!existingUserColumns.has("role")) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
// 구 스키마의 trial_started_at NOT NULL을 새 스키마(nullable)로 맞춥니다. (CRIT-006 신규 가입 실패 수정)
// 주의: users를 rename하면 자식 테이블 FK가 옛 테이블을 가리킬 수 있으므로, legacy_alter_table로 FK 정의를 보존합니다.
try {
  const trialCol = db.prepare("PRAGMA table_info(users)").all().find((c) => c.name === "trial_started_at");
  if (trialCol && trialCol.notnull) {
    const colsNow = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
    const colList = colsNow.join(", ");
    // 주의: PRAGMA foreign_keys는 트랜잭션 안에서 무시됩니다. 반드시 BEGIN 밖에서 끄고,
    // 커밋/롤백 후 finally에서 다시 켭니다. (2026-12-23 실패 재현으로 확인된 원인)
    db.exec("PRAGMA legacy_alter_table = ON");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      // 새 테이블(users_new)을 만든 뒤 데이터를 옮기고, 기존 users를 옆으로 치운 다음 이름을 맞바꿉니다.
      // legacy_alter_table=ON이면 자식 FK 정의가 users_old_trial로 바뀌지 않아 DROP 시 FK 검사를 건너뜁니다.
      db.exec(`CREATE TABLE users_new (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        email_enc TEXT,
        email_hash TEXT,
        nickname TEXT NOT NULL,
        nickname_enc TEXT,
        nickname_hash TEXT,
        password_hash TEXT NOT NULL,
        nontong_consent INTEGER NOT NULL DEFAULT 0,
        nontong_consented_at TEXT,
        terms_consented_at TEXT,
        privacy_consented_at TEXT,
        trial_started_at TEXT,
        trial_ends_at TEXT,
        membership_status TEXT NOT NULL DEFAULT 'free',
        paid_until TEXT,
        role TEXT NOT NULL DEFAULT 'user',
        email_verified_at TEXT,
        birth_date TEXT,
        withdrawn_at TEXT,
        applied_at TEXT,
        nickname_changed_at TEXT,
        nickname_change_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`);
      db.exec(`INSERT INTO users_new (${colList}) SELECT ${colList} FROM users`);
      db.exec("ALTER TABLE users RENAME TO users_old_trial");
      db.exec("ALTER TABLE users_new RENAME TO users");
      db.exec("DROP TABLE users_old_trial");
      db.exec("COMMIT");
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch {}
      throw err;
    } finally {
      try { db.exec("PRAGMA foreign_keys = ON"); } catch {}
      try { db.exec("PRAGMA legacy_alter_table = OFF"); } catch {}
    }
  }
} catch (err) {
  console.warn(`trial_started_at 스키마 마이그레이션에 실패했습니다: ${err.message}`);
}
// 구 스키마의 reports.reporter_id NOT NULL을 nullable로 맞춥니다. (신고 이력이 있으면 탈퇴 시 익명화가 실패하던 문제)
// SQLite는 컬럼 제약 변경을 지원하지 않으므로 테이블을 재생성해 옮깁니다. (신규 DB는 위 스키마가 이미 nullable)
try {
  const reportCol = db.prepare("PRAGMA table_info(reports)").all().find((c) => c.name === "reporter_id");
  if (reportCol && reportCol.notnull) {
    const reportCols = db.prepare("PRAGMA table_info(reports)").all().map((c) => c.name);
    const reportColList = reportCols.join(", ");
    // trial_started_at 마이그레이션과 같은 이유로 트랜잭션 밖에서 FK를 끄고, finally에서 복구합니다.
    db.exec("PRAGMA legacy_alter_table = ON");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      db.exec(`CREATE TABLE reports_new (
        id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reporter_id TEXT REFERENCES users(id),
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'received',
        created_at TEXT NOT NULL
      )`);
      db.exec(`INSERT INTO reports_new (${reportColList}) SELECT ${reportColList} FROM reports`);
      db.exec("ALTER TABLE reports RENAME TO reports_old_notnull");
      db.exec("ALTER TABLE reports_new RENAME TO reports");
      db.exec("DROP TABLE reports_old_notnull");
      db.exec("COMMIT");
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch {}
      throw err;
    } finally {
      try { db.exec("PRAGMA foreign_keys = ON"); } catch {}
      try { db.exec("PRAGMA legacy_alter_table = OFF"); } catch {}
    }
  }
} catch (err) {
  console.warn(`reports.reporter_id 스키마 마이그레이션에 실패했습니다: ${err.message}`);
}
// 구 스키마의 agenda_proposals.proposer_id NOT NULL을 nullable로 맞춥니다. (탈퇴 시 제안자 연결을 NULL로 익명화, 2026-12-31 PR #4)
// 신규 DB는 위 스키마가 이미 nullable입니다. SQLite는 컬럼 제약 변경을 지원하지 않으므로 테이블을 재생성해 옮깁니다.
try {
  const proposalCol = db.prepare("PRAGMA table_info(agenda_proposals)").all().find((c) => c.name === "proposer_id");
  if (proposalCol && proposalCol.notnull) {
    const proposalCols = db.prepare("PRAGMA table_info(agenda_proposals)").all().map((c) => c.name);
    const proposalColList = proposalCols.join(", ");
    // reports 마이그레이션과 같은 이유로 트랜잭션 밖에서 FK를 끄고, finally에서 복구합니다.
    db.exec("PRAGMA legacy_alter_table = ON");
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      db.exec(`CREATE TABLE agenda_proposals_new (
        id TEXT PRIMARY KEY,
        proposer_id TEXT REFERENCES users(id),
        title TEXT NOT NULL,
        question TEXT NOT NULL,
        context TEXT,
        restriction TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        reject_reason TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        agenda_key TEXT,
        created_at TEXT NOT NULL
      )`);
      db.exec(`INSERT INTO agenda_proposals_new (${proposalColList}) SELECT ${proposalColList} FROM agenda_proposals`);
      db.exec("ALTER TABLE agenda_proposals RENAME TO agenda_proposals_old_notnull");
      db.exec("ALTER TABLE agenda_proposals_new RENAME TO agenda_proposals");
      db.exec("DROP TABLE agenda_proposals_old_notnull");
      db.exec("COMMIT");
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch {}
      throw err;
    } finally {
      try { db.exec("PRAGMA foreign_keys = ON"); } catch {}
      try { db.exec("PRAGMA legacy_alter_table = OFF"); } catch {}
    }
    db.exec("CREATE INDEX IF NOT EXISTS idx_agenda_proposals_status_created ON agenda_proposals(status, created_at)");
    db.exec("CREATE INDEX IF NOT EXISTS idx_agenda_proposals_proposer_created ON agenda_proposals(proposer_id, created_at)");
  }
} catch (err) {
  console.warn(`agenda_proposals.proposer_id 스키마 마이그레이션에 실패했습니다: ${err.message}`);
}
// 무료체험 1회 규칙: trial_started_at은 실제 신청 시점에만 기록합니다.
// 과거 가입 시 자동 기록된 값 중, 체험을 한 번도 시작하지 않은 회원(무료 상태·신청 이력 없음)은 NULL로 되돌립니다.
try {
  db.prepare(
    `UPDATE users SET trial_started_at = NULL
     WHERE trial_started_at IS NOT NULL AND applied_at IS NULL AND trial_ends_at IS NULL
       AND membership_status = 'free' AND withdrawn_at IS NULL`
  ).run();
} catch (err) {
  console.warn(`trial_started_at 1회 규칙 마이그레이션에 실패했습니다: ${err.message}`);
}
// 모의 신청 멱등성 키 컬럼 마이그레이션 (기존 DB)
// 주의: 구 DB에서는 컬럼이 없으므로, 인덱스는 컬럼 마이그레이션 이후에만 만들 수 있습니다.
const existingApplicationColumns = new Set(
  db.prepare("PRAGMA table_info(applications)").all().map((c) => c.name)
);
if (!existingApplicationColumns.has("idempotency_key")) {
  db.exec("ALTER TABLE applications ADD COLUMN idempotency_key TEXT");
}
if (!existingApplicationColumns.has("email_enc")) db.exec("ALTER TABLE applications ADD COLUMN email_enc TEXT");
if (!existingApplicationColumns.has("email_hash")) db.exec("ALTER TABLE applications ADD COLUMN email_hash TEXT");
try {
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_idempotency_key ON applications(idempotency_key) WHERE idempotency_key IS NOT NULL"
  );
} catch (err) {
  console.warn(`신청 멱등성 UNIQUE 인덱스를 만들지 못했습니다: ${err.message}`);
}
// 닉네임 UNIQUE 인덱스는 평문 nickname 기준이므로, 암호화 저장 후에는 nickname_hash UNIQUE로 대체합니다.
// 기존 평문 행이 남아 있는 동안은 두 기준을 함께 확인합니다(아래 마이그레이션이 평문을 암호문으로 바꾼 뒤 인덱스를 겁니다).
try {
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_hash_unique ON users(email_hash) WHERE email_hash IS NOT NULL");
} catch (err) {
  console.warn(`이메일 해시 UNIQUE 인덱스를 만들지 못했습니다: ${err.message}`);
}
try {
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_nickname_hash_unique ON users(nickname_hash) WHERE nickname_hash IS NOT NULL");
} catch (err) {
  console.warn(`닉네임 해시 UNIQUE 인덱스를 만들지 못했습니다: ${err.message}`);
}

// ---------------------------------------------------------------------------
// 개인정보 암호화 (이메일·닉네임): AES-256-GCM. 형식 enc:v1:<iv>:<tag>:<ciphertext> (base64url)
// 조회는 email_hash/nickname_hash(HMAC)로만 하고, 표시·인증 시에만 복호화합니다.
// 기존 평문 행은 서버 기동 시 1회 변환합니다(마이그레이션).
// ---------------------------------------------------------------------------
function encryptField(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", DATA_ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}
function decryptField(stored) {
  if (!stored || !String(stored).startsWith("enc:v1:")) return null;
  const parts = String(stored).split(":");
  if (parts.length !== 5) return null;
  const [, , ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv("aes-256-gcm", DATA_ENCRYPTION_KEY, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8");
}
function fieldHash(value) {
  return crypto.createHmac("sha256", DATA_ENCRYPTION_KEY).update(String(value)).digest("hex");
}
function encryptEmail(email) { return encryptField(email); }
function encryptNickname(nickname) { return encryptField(nickname); }
function emailHashOf(email) { return fieldHash(normalizeEmailValue(email)); }
function nicknameHashOf(nickname) { return fieldHash(String(nickname)); }
// 무료체험 반복 지급 방지용 단기 해시(B안): 계정과 연결하지 않는 일방향 HMAC-SHA256.
// 전용 TRIAL_HASH_PEPPER가 있으면 그것을, 없으면 서버 HMAC 비밀(DATA_ENCRYPTION_KEY)을 사용합니다.
function trialEmailHashOf(email) {
  const key = TRIAL_HASH_PEPPER ? Buffer.from(TRIAL_HASH_PEPPER, "utf8") : DATA_ENCRYPTION_KEY;
  return crypto.createHmac("sha256", key).update(`trial-redemption:${normalizeEmailValue(email)}`).digest("hex");
}
// 구 평문 저장분 호환: enc가 없으면 평문을 그대로 반환합니다(마이그레이션 전까지의 기존 계정).
function readEmail(row) { if (!row) return null; return decryptField(row.email_enc) || row.email || null; }
function readNickname(row) { if (!row) return null; return decryptField(row.nickname_enc) || row.nickname || null; }
function normalizeEmailValue(value) { return typeof value === "string" ? value.trim().toLowerCase() : ""; }

// 기존 평문 이메일을 암호문으로 1회 변환합니다. (키가 바뀌면 복호화 불가하므로 운영 키로 기동해야 합니다.)
try {
  const plainUsers = db.prepare("SELECT id, email, nickname FROM users WHERE email_enc IS NULL OR nickname_enc IS NULL").all();
  if (plainUsers.length) {
    const upd = db.prepare("UPDATE users SET email_enc = ?, email_hash = ?, nickname_enc = ?, nickname_hash = ?, email = ?, nickname = ? WHERE id = ?");
    db.exec("BEGIN");
    try {
      for (const row of plainUsers) {
        const email = normalizeEmailValue(row.email);
        const nickname = row.nickname;
        upd.run(encryptEmail(email), emailHashOf(email), encryptNickname(nickname), nicknameHashOf(nickname), encryptEmail(email), encryptNickname(nickname), row.id);
      }
      db.exec("COMMIT");
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }
  const plainApps = db.prepare("SELECT id, email FROM applications WHERE email_enc IS NULL").all();
  if (plainApps.length) {
    const updApp = db.prepare("UPDATE applications SET email_enc = ?, email_hash = ?, email = ? WHERE id = ?");
    db.exec("BEGIN");
    try {
      for (const row of plainApps) {
        const email = normalizeEmailValue(row.email);
        updApp.run(encryptEmail(email), emailHashOf(email), encryptEmail(email), row.id);
      }
      db.exec("COMMIT");
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  }
} catch (err) {
  console.warn(`개인정보 암호화 마이그레이션에 실패했습니다: ${err.message}`);
}

// 준비된 쿼리들
const q = {
  userByEmail: db.prepare("SELECT * FROM users WHERE email_hash = ? OR email = ?"),
  userById: db.prepare("SELECT * FROM users WHERE id = ?"),
  userByNickname: db.prepare("SELECT id FROM users WHERE nickname_hash = ? OR nickname_enc = ? OR nickname = ?"),
  userByNicknameHash: db.prepare("SELECT id FROM users WHERE nickname_hash = ?"),
  updateUserNickname: db.prepare(
    `UPDATE users
     SET email_enc = email_enc, nickname_enc = ?, nickname_hash = ?, nickname = ?, nickname_changed_at = ?, nickname_change_count = nickname_change_count + 1
     WHERE id = ?`
  ),
  insertNicknameHistory: db.prepare(
    `INSERT INTO nickname_history (id, user_id, old_nickname, new_nickname, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ),
  insertUser: db.prepare(
    `INSERT INTO users (id, email, email_enc, email_hash, nickname, nickname_enc, nickname_hash, password_hash, nontong_consent,
       nontong_consented_at, terms_consented_at, privacy_consented_at, trial_started_at, trial_ends_at, membership_status, paid_until, role, birth_date, applied_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ),
  countUsers: db.prepare("SELECT COUNT(*) AS c FROM users"),
  insertPost: db.prepare(
    `INSERT INTO posts (id, user_id, agenda_key, body, hidden_at, hidden_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`
  ),
  ownReflection: db.prepare(
    `SELECT * FROM posts
     WHERE user_id = ? AND agenda_key = ? AND hidden_at IS NULL
     ORDER BY created_at ASC, rowid ASC LIMIT 1`
  ),
  visiblePosts: db.prepare(
    `SELECT p.id, p.user_id, p.agenda_key, p.body, p.created_at,
            u.nickname AS author_nickname, u.nickname_enc AS author_nickname_enc, u.withdrawn_at AS author_withdrawn_at
     FROM posts p LEFT JOIN users u ON u.id = p.user_id
     WHERE p.agenda_key = ? AND p.hidden_at IS NULL
     ORDER BY p.created_at ASC, p.rowid ASC`
  ),
  postById: db.prepare(
    `SELECT p.*, u.nickname AS author_nickname, u.nickname_enc AS author_nickname_enc
     FROM posts p LEFT JOIN users u ON u.id = p.user_id
     WHERE p.id = ?`
  ),
  visibleRepliesForPost: db.prepare(
    `SELECT r.id, r.post_id, r.user_id, r.body, r.created_at,
            u.nickname AS author_nickname, u.nickname_enc AS author_nickname_enc, u.withdrawn_at AS author_withdrawn_at
     FROM replies r LEFT JOIN users u ON u.id = r.user_id
     WHERE r.post_id = ? AND r.hidden_at IS NULL
     ORDER BY r.created_at ASC, r.rowid ASC`
  ),
  insertReply: db.prepare(
    `INSERT INTO replies (id, post_id, user_id, body, hidden_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`
  ),
  replyWithPostAgenda: db.prepare(
    `SELECT r.*, p.agenda_key AS post_agenda_key, p.hidden_at AS post_hidden_at
     FROM replies r JOIN posts p ON p.id = r.post_id
     WHERE r.id = ?`
  ),
  insertReport: db.prepare(
    `INSERT INTO reports (id, target_type, target_id, reporter_id, reason, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'received', ?)`
  ),
  insertApplication: db.prepare(
    `INSERT INTO applications (id, user_id, email, email_enc, email_hash, source, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ),
  applicationByIdempotencyKey: db.prepare(
    "SELECT * FROM applications WHERE idempotency_key = ?"
  ),
  hideReply: db.prepare(
    "UPDATE replies SET hidden_at = COALESCE(hidden_at, ?) WHERE id = ?"
  ),
  // 논총 수록 후보(2027-01-01 PR #6): 논총 2차활용에 동의한 작성자의 공개 글만 선별합니다.
  // - u.nontong_consent = 1  : 동의자만. 동의 철회(false) 즉시 이 쿼리에서 빠집니다(별도 스냅샷 없음).
  // - u.withdrawn_at IS NULL : 탈퇴 계정 제외(탈퇴 시 withdrawUser가 nontong_consent=0으로도 덮지만 이중 방어).
  // - p.hidden_at IS NULL    : 운영자 숨김·탈퇴 파기 글 제외.
  // - 시드 샘플(seed-user-*, seed-post-*) 제외: 화면에 「예시 글」로 표시되는 예시 데이터이므로 발행 대상이 아닙니다.
  // - 페이지네이션(2027-01-02 PR #7): limit(기본 50·최대 200)/offset은 핸들러가 검증해 넘깁니다.
  //   동의 철회 이력(nontong_consented_at을 NULL로 지우는 현행) 보관 여부는 법무/PM 확정 전이라 스키마를 바꾸지 않습니다.
  anthologyCandidates: db.prepare(
    `SELECT p.id, p.agenda_key, p.body, p.created_at,
            u.nickname AS author_nickname, u.nickname_enc AS author_nickname_enc,
            u.nontong_consented_at AS nontong_consented_at
     FROM posts p JOIN users u ON u.id = p.user_id
     WHERE p.hidden_at IS NULL
       AND u.nontong_consent = 1
       AND u.withdrawn_at IS NULL
       AND p.user_id NOT LIKE 'seed-user-%'
       AND p.id NOT LIKE 'seed-post-%'
     ORDER BY p.created_at ASC, p.rowid ASC
     LIMIT ? OFFSET ?`
  ),
  // 페이지네이션 total 계산용: anthologyCandidates와 같은 WHERE 조건을 유지해야 합니다.
  anthologyCandidatesCount: db.prepare(
    `SELECT COUNT(*) AS c
     FROM posts p JOIN users u ON u.id = p.user_id
     WHERE p.hidden_at IS NULL
       AND u.nontong_consent = 1
       AND u.withdrawn_at IS NULL
       AND p.user_id NOT LIKE 'seed-user-%'
       AND p.id NOT LIKE 'seed-post-%'`
  ),
  ownPostsForWithdrawal: db.prepare(
    `SELECT id, agenda_key, body, created_at FROM posts
     WHERE user_id = ? ORDER BY created_at ASC, rowid ASC`
  ),
  ownRepliesForWithdrawal: db.prepare(
    `SELECT id, post_id, body, created_at FROM replies
     WHERE user_id = ? ORDER BY created_at ASC, rowid ASC`
  ),
  deletePost: db.prepare("DELETE FROM posts WHERE id = ? AND user_id = ?"),
  withdrawDestroyPost: db.prepare(
    `UPDATE posts SET hidden_at = ?, hidden_by = 'withdraw_destroy', body = ''
     WHERE id = ? AND user_id = ?`
  ),
  deleteReply: db.prepare("DELETE FROM replies WHERE id = ? AND user_id = ?"),
  deleteSessionsForUser: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
  withdrawUser: db.prepare(
    `UPDATE users SET email = ?, email_enc = ?, email_hash = NULL, nickname = ?, nickname_enc = ?, nickname_hash = ?, password_hash = ?, nontong_consent = 0,
       nontong_consented_at = NULL, birth_date = NULL, trial_started_at = NULL, trial_ends_at = NULL, membership_status = 'free', paid_until = NULL,
       role = 'user', email_verified_at = NULL, withdrawn_at = ?
     WHERE id = ?`
  ),
  markApplied: db.prepare("UPDATE users SET applied_at = ?, trial_started_at = ?, trial_ends_at = ?, membership_status = ? WHERE id = ?"),
  purgeExpiredTrialHashes: db.prepare("DELETE FROM trial_redemption_hashes WHERE expires_at <= ?"),
  // 만료 데이터 정리 배치(2026-12-31 PR #5): expires_at이 지난 임시·인증 행만 삭제합니다.
  purgeExpiredSessions: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
  purgeExpiredPasswordResets: db.prepare("DELETE FROM password_resets WHERE expires_at <= ?"),
  purgeExpiredEmailVerifications: db.prepare("DELETE FROM email_verifications WHERE expires_at <= ?"),
  getTrialRedemptionHash: db.prepare(
    "SELECT email_hmac, created_at, expires_at FROM trial_redemption_hashes WHERE email_hmac = ? AND expires_at > ?"
  ),
  upsertTrialRedemptionHash: db.prepare(
    `INSERT INTO trial_redemption_hashes (email_hmac, created_at, expires_at)
     VALUES (?, ?, ?)
     ON CONFLICT(email_hmac) DO UPDATE SET created_at = excluded.created_at, expires_at = excluded.expires_at`
  ),
  hidePost: db.prepare(
    "UPDATE posts SET hidden_at = COALESCE(hidden_at, ?), hidden_by = 'admin' WHERE id = ?"
  ),
  insertSession: db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`
  ),
  sessionWithUser: db.prepare(
    `SELECT u.*, s.expires_at AS session_expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  ),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
  insertEvent: db.prepare(
    `INSERT INTO events (id, type, user_id, detail, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ),
};

// 만료된 무료체험 해시 행을 정리합니다. (expires_at <= now)
function purgeExpiredTrialHashes(nowIsoValue) {
  const nowValue = nowIsoValue || nowIso();
  try {
    const result = q.purgeExpiredTrialHashes.run(nowValue);
    return result.changes || 0;
  } catch (err) {
    console.warn(`만료된 무료체험 해시 정리에 실패했습니다: ${err.message}`);
    return 0;
  }
}
// 만료 데이터 정리 배치(2026-12-31 PR #5).
// 대상은 만료 기준(expires_at)이 명확한 임시·인증 테이블뿐입니다:
// sessions(7일) · password_resets(30분) · email_verifications(30분) · trial_redemption_hashes(기본 180일).
// 사용자 계정·글·댓글·신고·신청·이벤트·닉네임 이력 등 보관 기간이 법무 확정 전인 데이터는 건드리지 않습니다.
//
// [필수 규칙 — expires_at 형식] 이 배치(와 위의 만료 조회 쿼리들)는 expires_at을 문자열 `<=`로 비교합니다.
// 따라서 expires_at에 넣는 값은 반드시 UTC ISO 8601 고정폭 문자열, 즉 `new Date(...).toISOString()`
// (예: `2027-01-01T04:00:00.000Z`) 형식만 사용해야 합니다. (인스팅트 PR #5 비차단 주석 ①)
// 로컬 타임 문자열(`2027-01-01 13:00:00`)이나 타임존 오프셋이 붙은 값(`+09:00`)처럼 형식이 다른 값을 넣으면
// 문자열 비교 순서가 어긋나 정리가 조용히 아무 것도 지우지 않거나(만료가 늦게 지워짐) 아직 유효한 행을 먼저 지울 수 있습니다.
// 새 테이블에 expires_at을 추가할 때도 같은 형식(toISOString())만 쓰고, nowIso()도 같은 형식입니다.
function cleanupExpiredRecords(nowIsoValue) {
  const nowValue = nowIsoValue || nowIso();
  const removed = { sessions: 0, passwordResets: 0, emailVerifications: 0, trialRedemptionHashes: 0 };
  const run = (key, fn) => {
    try {
      removed[key] = fn() || 0;
    } catch (err) {
      console.warn(`만료된 ${key} 정리에 실패했습니다: ${err.message}`);
    }
  };
  run("sessions", () => q.purgeExpiredSessions.run(nowValue).changes || 0);
  run("passwordResets", () => q.purgeExpiredPasswordResets.run(nowValue).changes || 0);
  run("emailVerifications", () => q.purgeExpiredEmailVerifications.run(nowValue).changes || 0);
  run("trialRedemptionHashes", () => purgeExpiredTrialHashes(nowValue));
  const total = Object.values(removed).reduce((sum, n) => sum + n, 0);
  if (total > 0) {
    console.log(
      `[cleanup] 만료 데이터 정리: sessions=${removed.sessions} password_resets=${removed.passwordResets} email_verifications=${removed.emailVerifications} trial_redemption_hashes=${removed.trialRedemptionHashes}`
    );
  }
  return removed;
}

let cleanupTimer = null;

// 주기 정리 배치를 시작합니다. .unref()로 프로세스 종료를 막지 않습니다.
function startCleanupScheduler() {
  if (cleanupTimer) return cleanupTimer;
  cleanupTimer = setInterval(() => {
    cleanupExpiredRecords();
  }, CLEANUP_INTERVAL_MS);
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();
  return cleanupTimer;
}

function stopCleanupScheduler() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

// 서버 기동 시 1회 만료 데이터를 정리하고, 이후 CLEANUP_INTERVAL_MS 주기로 반복합니다.
// [실행 시점 — 의도한 동작] 아래 cleanupExpiredRecords(nowIso())는 서버가 포트를 열기 전,
// 이 모듈이 로드(import/require)되는 시점에 바로 1회 실행됩니다. (인스팅트 PR #5 비차단 주석 ②)
// 따라서 HTTP 서버를 띄우지 않고 이 모듈을 불러오기만 하는 스크립트·도구·테스트도 이 정리(만료 행 삭제)를
// 한 번 수행합니다. 만료된 임시·인증 행만 지우는 안전한 동작이라 의도적으로 그대로 두며,
// 정리를 피해야 하는 작업은 별도 DB 사본에서 실행하세요.
cleanupExpiredRecords(nowIso());
startCleanupScheduler();

// ---------------------------------------------------------------------------
// 유틸리티
// ---------------------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function uid() {
  return crypto.randomUUID();
}

function nowIso() {
  return new Date().toISOString();
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function logEvent(type, userId, detail) {
  try {
    q.insertEvent.run(
      uid(),
      type,
      userId || null,
      detail ? JSON.stringify(detail) : null,
      nowIso()
    );
  } catch {
    // 이벤트 기록 실패가 본 요청을 실패시키지 않습니다.
  }
}

function isMasterUser(row) {
  if (!row || !MASTER_EMAIL) return false;
  // 마스터는 세 조건을 모두 만족해야 합니다 (2026-12-31, PR #4):
  // 1) role='master'  2) 현재 MASTER_EMAIL과 일치  3) 이메일 인증 완료(email_verified_at 있음)
  // 기존 role='master' 계정도 email_verified_at이 NULL이면 마스터가 아닙니다(no grandfathering).
  if (row.role !== "master") return false;
  if (!row.email_verified_at) return false;
  const email = readEmail(row);
  return !!email && String(email).trim().toLowerCase() === MASTER_EMAIL;
}
// 마스터 이메일 인증이 아직 끝나지 않은 승격 대상 계정인지 판단합니다(본인 화면 안내용).
function isMasterVerificationPending(row) {
  if (!row || !MASTER_EMAIL || row.withdrawn_at) return false;
  if (row.email_verified_at) return false;
  const email = readEmail(row);
  return !!email && String(email).trim().toLowerCase() === MASTER_EMAIL;
}

function membershipOf(row) {
  if (!row) return { status: MEMBERSHIP_FREE, label: "무료회원", trialEndsAt: null, paidUntil: null };
  const now = Date.now();
  const paidUntil = row.paid_until ? new Date(row.paid_until).getTime() : 0;
  if (row.membership_status === MEMBERSHIP_PAID && paidUntil > now) {
    return { status: MEMBERSHIP_PAID, label: "유료회원", trialEndsAt: row.trial_ends_at || null, paidUntil: row.paid_until || null };
  }
  const trialEnds = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : 0;
  if (row.membership_status === MEMBERSHIP_TRIAL && trialEnds > now) {
    return { status: MEMBERSHIP_TRIAL, label: "체험중", trialEndsAt: row.trial_ends_at || null, paidUntil: row.paid_until || null };
  }
  // 체험이 끝났거나 아직 신청하지 않은 회원은 무료회원으로 봅니다.
  return { status: MEMBERSHIP_FREE, label: "무료회원", trialEndsAt: row.trial_ends_at || null, paidUntil: row.paid_until || null };
}

function toPublicUser(row) {
  const membership = membershipOf(row);
  return {
    id: row.id,
    email: readEmail(row),
    nickname: readNickname(row),
    trialStartedAt: membership.status === MEMBERSHIP_TRIAL ? row.trial_started_at || null : null,
    trialEndsAt: membership.trialEndsAt,
    membershipStatus: membership.status,
    membershipLabel: membership.label,
    paidUntil: membership.paidUntil,
    role: isMasterUser(row) ? "master" : "user",
    isMaster: isMasterUser(row),
    emailVerified: Boolean(row.email_verified_at),
    masterVerificationPending: isMasterVerificationPending(row),
    nicknameChangedAt: row.nickname_changed_at || null,
    // 프로필의 논총 동의 상태를 정확히 표시하기 위해 동의 여부를 함께 내려줍니다. (ADV-001-06)
    nontongConsent: !!(row && row.nontong_consent),
    birthDate: row.birth_date || null,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// C-01 재발 방지: '??????'처럼 물음표만으로 이뤄진 닉네임이나, 인코딩 손상을 의심할 수 있는
// 닉네임(대체문자 포함, 전각 물음표만으로 구성)은 서버에서 거부합니다.
// 정상 한글/영문/숫자/공백 등 일반 닉네임은 그대로 통과합니다.
function isSuspiciousNickname(nickname) {
  if (!nickname) return true;
  if (/^\uFFFD+$/.test(nickname)) return true;
  if (nickname.includes("\uFFFD")) return true;
  if (/^[?？]+$/.test(nickname)) return true;
  return false;
}
// 닉네임 입력 검증: 손상 패턴 검사가 금지어 치환보다 먼저 실행됩니다.
// (물음표 전용·대체문자 포함 등 인코딩 손상이 의심되는 닉네임은 치환하지 않고 거부)
function validateNicknameInput(rawNickname) {
  if (typeof rawNickname !== "string") {
    throw new HttpError(400, "닉네임을 올바르게 입력해 주세요.");
  }
  const trimmed = rawNickname.trim();
  if (isSuspiciousNickname(trimmed)) {
    throw new HttpError(400, "닉네임을 올바르게 입력해 주세요.");
  }
  const result = processNickname(rawNickname);
  if (!result.ok) {
    throw new HttpError(result.status, result.message);
  }
  return result;
}
function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function isValidEmail(email) {
  return email.length > 0 && email.length <= 254 && EMAIL_RE.test(email);
}

// ---------------------------------------------------------------------------
// 연령 유틸리티 (생년월일 YYYY-MM-DD, 만 나이 판정)
// ---------------------------------------------------------------------------
function parseBirthDate(value) {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  // 존재하지 않는 날짜(2월 30일 등)는 UTC 변환 후 되돌려 확인해 거부합니다.
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function ageOn(birth, onDate) {
  const now = onDate || new Date();
  let age = now.getFullYear() - birth.year;
  const monthDiff = now.getMonth() + 1 - birth.month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < birth.day)) age -= 1;
  return age;
}

// 회원의 만 나이. 생년월일이 없는 기존 계정은 연령 제한이 걸린 아젠다를 이용할 수 없습니다(null).
function userAge(userRow) {
  if (!userRow || !userRow.birth_date) return null;
  const birth = parseBirthDate(userRow.birth_date);
  return birth ? ageOn(birth) : null;
}

// 성인 콘텐츠 접근 가능 여부 (한국 청소년보호법 기준):
// 만 19세가 되는 해의 1월 1일부터 성인입니다. 생년만으로 판정합니다.
// 2026년: 2007.12.31.생까지 성인, 2008.01.01.생부터 미성년.
// 2027.01.01.부터: 2008년생 전체가 성인이 됩니다.
function isAdult(userRow) {
  if (!userRow || !userRow.birth_date) return false;
  const birth = parseBirthDate(userRow.birth_date);
  if (!birth) return false;
  return birth.year <= adultCutoffBirthYear();
}

function ageRestrictionMessage(agenda) {
  if (agenda && agenda.restriction === "adult") {
    return "이 아젠다는 성인만 참여할 수 있습니다. (만 19세가 되는 해의 1월 1일부터 성인으로 봅니다)";
  }
  return `이 아젠다는 만 ${agenda ? agenda.minAge : MIN_SIGNUP_AGE}세 이상만 참여할 수 있습니다.`;
}

function meetsMinAge(userRow, minAge) {
  if (!minAge) return true;
  const age = userAge(userRow);
  return age !== null && age >= minAge;
}

function meetsAgendaRestriction(userRow, agenda) {
  if (!agenda) return true;
  if (agenda.restriction === "adult") return isAdult(userRow);
  return meetsMinAge(userRow, agenda.minAge);
}

// 탈퇴 시 표시명: 보존되는 글·대댓글의 작성자는 익명 표시됩니다.
const WITHDRAWN_DISPLAY_NAME = "탈퇴한 회원";

// 비밀번호 해시: scrypt + salt. 저장 형식 scrypt:<N>,<r>,<p>:<salt>:<hash>
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `scrypt:16384,8,1:${salt.toString("base64url")}:${derived.toString("base64url")}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split(":");
    if (parts.length !== 4 || parts[0] !== "scrypt") return false;
    const [n, r, p] = parts[1].split(",").map((v) => Number.parseInt(v, 10));
    const salt = Buffer.from(parts[2], "base64url");
    const expected = Buffer.from(parts[3], "base64url");
    if (!n || !r || !p || expected.length === 0) return false;
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N: n,
      r,
      p,
    });
    return (
      derived.length === expected.length &&
      crypto.timingSafeEqual(derived, expected)
    );
  } catch {
    return false;
  }
}

function safeEqualString(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// ---------------------------------------------------------------------------
// 쿠키 / 세션
// ---------------------------------------------------------------------------
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name) cookies[name] = part.slice(idx + 1).trim();
  }
  return cookies;
}

function sessionCookieHeader(token, maxAgeSeconds) {
  const securePart = COOKIE_SECURE ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax${securePart}; Max-Age=${maxAgeSeconds}`;
}

function expiredCookieHeader() {
  const securePart = COOKIE_SECURE ? "; Secure" : "";
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax${securePart}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

function createSessionCookie(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_MS);
  q.insertSession.run(
    sha256Hex(token),
    userId,
    createdAt.toISOString(),
    expiresAt.toISOString()
  );
  return sessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000));
}

// Phase T 핵심 지표(2027-01-02 PR #7): 재참여(revisit).
// 정의: 가입 시각으로부터 7일(168시간) 안, 가입일과 다른 날(KST)에 처음 돌아온 인증 요청을
// 사용자당 1회 `revisit` 이벤트로 기록합니다. 기존 `login` 이벤트는 실제 재로그인만 남고
// 7일 세션 쿠키로 돌아온 방문은 남지 않으므로, 세션 인증 시점(getSessionUser)에서 판정합니다.
// 개인정보 최소화: user_id와 경과 일수(days_since_signup)만 남기고 이메일·IP·본문은 저장하지 않습니다.
const REVISIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REVISIT_KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const revisitLoggedCache = new Set(); // 같은 프로세스에서 사용자당 DB 조회를 1회로 줄이기 위한 캐시
function kstDayNumber(ms) {
  return Math.floor((ms + REVISIT_KST_OFFSET_MS) / (24 * 60 * 60 * 1000));
}
function maybeLogRevisit(userRow) {
  try {
    if (!userRow || !userRow.id || !userRow.created_at) return;
    if (revisitLoggedCache.has(userRow.id)) return;
    const createdAt = new Date(userRow.created_at).getTime();
    if (!Number.isFinite(createdAt)) return;
    const now = Date.now();
    const elapsed = now - createdAt;
    const dayDiff = kstDayNumber(now) - kstDayNumber(createdAt);
    if (elapsed <= 0 || elapsed > REVISIT_WINDOW_MS || dayDiff < 1) return;
    const existing = db
      .prepare("SELECT 1 AS x FROM events WHERE type = 'revisit' AND user_id = ? LIMIT 1")
      .get(userRow.id);
    if (!existing) {
      logEvent("revisit", userRow.id, { days_since_signup: dayDiff });
    }
    revisitLoggedCache.add(userRow.id);
  } catch {
    // 지표 기록 실패가 본 요청을 실패시키지 않습니다.
  }
}

function getSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const row = q.sessionWithUser.get(tokenHash);
  if (!row) return null;
  if (new Date(row.session_expires_at).getTime() <= Date.now()) {
    try {
      q.deleteSession.run(tokenHash);
    } catch {
      // 무시
    }
    return null;
  }
  // 탈퇴한 계정의 기존 세션은 무효 처리합니다.
  if (row.withdrawn_at) return null;
  // Phase T 재참여 지표: 가입 후 7일 안에 다른 날(KST) 처음 돌아온 세션이면 1회 기록합니다.
  maybeLogRevisit(row);
  return row;
}

// ---------------------------------------------------------------------------
// 로그인 실패 잠금: 같은 IP+이메일로 5회 실패하면 3시간 동안 로그인을 막습니다.
// 잠금 중에는 새 실패를 쌓지 않고, 잠금이 풀린 뒤에만 다시 시도할 수 있습니다.
const loginAttempts = new Map(); // key -> {count, lockedUntil}

function loginKey(ip, email) { return `${ip}|${email}`; }

function getLoginLock(ip, email) {
  const key = loginKey(ip, email);
  const entry = loginAttempts.get(key);
  if (!entry) return null;
  if (entry.lockedUntil && Date.now() < entry.lockedUntil) return entry;
  if (entry.lockedUntil && Date.now() >= entry.lockedUntil) {
    loginAttempts.delete(key);
    return null;
  }
  return null;
}

function isLoginRateLimited(ip, email) {
  return !!getLoginLock(ip, email);
}

function recordLoginFailure(ip, email) {
  const key = loginKey(ip, email);
  const now = Date.now();
  const existing = loginAttempts.get(key);
  if (existing && existing.lockedUntil && now < existing.lockedUntil) return existing;
  const count = (existing ? existing.count : 0) + 1;
  const lockedUntil = count >= LOGIN_MAX_FAILURES ? now + LOGIN_LOCK_MS : 0;
  const entry = { count, lockedUntil };
  loginAttempts.set(key, entry);
  return entry;
}

function clearLoginFailures(ip, email) {
  loginAttempts.delete(loginKey(ip, email));
}

// ---------------------------------------------------------------------------
// HTTP 헬퍼
// ---------------------------------------------------------------------------
function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...(extraHeaders || {}),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on("end", () => {
      if (tooLarge) {
        reject(new HttpError(413, "요청 본문이 너무 큽니다."));
        return;
      }
      if (size === 0) {
        resolve({});
        return;
      }
      // C-01: Content-Type의 charset 유무/지정값과 무관하게 본문은 항상 UTF-8로 디코딩합니다.
      // JSON은 명세상 UTF-8이며, charset이 없거나 잘못 지정돼도 한글 닉네임이 깨지지 않게 합니다.
      // 표시 문자(charset 선언과 무관)가 아니면 400으로 거부해 손상된 저장을 막습니다.
      const raw = Buffer.concat(chunks);
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
      } catch {
        reject(new HttpError(400, "요청 본문이 UTF-8이 아닙니다."));
        return;
      }
      // BOM이 있으면 제거합니다(일부 클라이언트가 붙일 수 있음).
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new HttpError(400, "JSON 객체 본문이 필요합니다."));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, "유효하지 않은 JSON 입니다."));
      }
    });
    req.on("error", reject);
  });
}

function reflectionShape(row) {
  return {
    id: row.id,
    agendaKey: row.agenda_key,
    body: row.body,
    createdAt: row.created_at,
  };
}

function findOwnReflection(userId, agendaKey) {
  return q.ownReflection.get(userId, agendaKey) || null;
}

// 시드 샘플 글·대댓글 판정: 기존 시드 식별 방식(user_id 접두사 seed-user-*)을 재사용합니다.
// 글/대댓글 id 접두사(seed-post-*, seed-reply-*)도 함께 확인해 견본 표시를 일관되게 유지합니다.
function isSeedUserId(userId) {
  return typeof userId === "string" && userId.startsWith("seed-user-");
}

// 해제된 아젠다의 글 목록을 작성순으로 반환합니다.
// 이 함수는 베일이 열린 경우에만 호출됩니다.
function listVisiblePosts(agendaKey, currentUserId) {
  const posts = q.visiblePosts.all(agendaKey);
  return posts.map((post) => {
    const replies = q.visibleRepliesForPost.all(post.id).map((reply) => ({
      id: reply.id,
      body: reply.body,
      nickname: reply.author_withdrawn_at ? WITHDRAWN_DISPLAY_NAME : (decryptField(reply.author_nickname_enc) || reply.author_nickname || "알 수 없음"),
      createdAt: reply.created_at,
      mine: reply.user_id === currentUserId,
      isExample:
        isSeedUserId(reply.user_id) ||
        (typeof reply.id === "string" && reply.id.startsWith("seed-reply-")),
    }));
    return {
      id: post.id,
      body: post.body,
      nickname: post.author_withdrawn_at ? WITHDRAWN_DISPLAY_NAME : (decryptField(post.author_nickname_enc) || post.author_nickname || "알 수 없음"),
      createdAt: post.created_at,
      agendaKey: post.agenda_key,
      replies,
      mine: post.user_id === currentUserId,
      isExample:
        isSeedUserId(post.user_id) ||
        (typeof post.id === "string" && post.id.startsWith("seed-post-")),
    };
  });
}

// ---------------------------------------------------------------------------
// 시드: DB가 비어 있으면 샘플 사용자와 아젠다별 사색 글을 넣습니다.
// 시드 사용자는 서버 내부에서 만든 무작위 해시를 가지므로 로그인할 수 없습니다.
// ---------------------------------------------------------------------------
function seedDatabaseIfEmpty() {
  const count = q.countUsers.get().c;
  if (count > 0) return;

  const base = Date.now() - 1000 * 60 * 60 * 24;
  const at = (minutes) => new Date(base + 1000 * 60 * minutes).toISOString();
  const randomPasswordHash = () => hashPassword(crypto.randomBytes(32).toString("hex"));

  const seedUsers = [
    { id: "seed-user-1", nickname: "도시를 걷는 여행자", email: "sample1@example.invalid", nontong: 1 },
    { id: "seed-user-2", nickname: "철학하는 직장인", email: "sample2@example.invalid", nontong: 1 },
    { id: "seed-user-3", nickname: "서가에 앉은 학생", email: "sample3@example.invalid", nontong: 1 },
    { id: "seed-user-4", nickname: "새벽의 바리스타", email: "sample4@example.invalid", nontong: 0 },
  ];

  const seedPosts = [
    {
      id: "seed-post-1",
      userId: "seed-user-1",
      agendaKey: "part1",
      body: "투표장에 가는 일은 제게 습관에 가깝습니다. 결과가 몇 표 차이로 바뀌는 장면을 몇 번 보고 나니, 한 표가 무의미하다는 말은 제 경험과 맞지 않았습니다. 다만 피로가 쌓인 날에는 오히려 그 말을 믿고 싶어집니다.",
      minutes: 3,
    },
    {
      id: "seed-post-2",
      userId: "seed-user-2",
      agendaKey: "part1",
      body: "한 표로 세상이 바뀌지 않는다는 문장은 절반만 맞습니다. 선거는 한 번의 표로 끝나지 않고, 후보가 어떤 언어를 반복해서 쓰는지로도 움직입니다. 제가 피로한 이유는 제 표보다, 제 목소리가 닿지 않는다고 느끼는 데서 옵니다.",
      minutes: 11,
    },
    {
      id: "seed-post-3",
      userId: "seed-user-3",
      agendaKey: "part2",
      body: "성과가 흐린 날에는 자존감도 흐려집니다. 회사에서 맡은 일의 결과가 숫자로만 정리되니, 저는 잘한 날보다 수치가 떨어진 날을 더 오래 떠올립니다. 연대가 어렵다고 느끼는 이유도 여기에 있습니다. 비교가 먼저 오면 도움부터 구하기 어려워집니다.",
      minutes: 17,
    },
    {
      id: "seed-post-4",
      userId: "seed-user-4",
      agendaKey: "part2",
      body: "새벽 가게에서 일할 때 가장 먼저 드는 생각은 오늘 매출이 아니라, 실수 없이 하루를 넘길 수 있는가입니다. 성과라는 말은 넓게 들리지만 제 하루에서는 피로가 덜 쌓이는 쪽으로 자주 해석됩니다. 그게 자존감을 지키는 방식인지, 회피인지 아직 모르겠습니다.",
      minutes: 23,
    },
    {
      id: "seed-post-5",
      userId: "seed-user-1",
      agendaKey: "part3",
      body: "공적인 대화를 되살리는 일은 큰 선언보다 말의 순서를 고치는 데서 시작된다고 생각합니다. 먼저 듣고, 상대가 한 말을 같은 문장으로 다시 말한 뒤 제 생각을 붙입니다. 느리지만 이 순서가 감정의 속도를 늦춰 줍니다.",
      minutes: 31,
    },
    {
      id: "seed-post-6",
      userId: "seed-user-2",
      agendaKey: "part3",
      body: "커피하우스 시절의 대화는 느렸습니다. 신문을 읽고, 옆 사람의 말을 받아 적고, 자신의 문장으로 고쳐 말했습니다. 오늘의 인터넷은 그 순서를 건너뜁니다. 생각을 적기 전에 남의 반응부터 보게 되니, 제 문장은 반응을 피하려는 문장으로 먼저 굳어 버립니다.",
      minutes: 41,
    },
  ];

  const seedReplies = [
    {
      id: "seed-reply-1",
      postId: "seed-post-1",
      userId: "seed-user-3",
      body: "투표가 습관에 가깝다는 표현이 좋았습니다. 피로한 날의 제 생각은 행동보다 감정에 가까웠던 것 같습니다.",
      minutes: 35,
    },
    {
      id: "seed-reply-2",
      postId: "seed-post-3",
      userId: "seed-user-2",
      body: "비교가 먼저 오는 구조라는 말이 남습니다. 도움 요청을 늦추는 것이 성과 압박 때문일 수 있겠다는 생각이 들었습니다.",
      minutes: 45,
    },
    {
      id: "seed-reply-3",
      postId: "seed-post-5",
      userId: "seed-user-4",
      body: "듣고 다시 말하는 순서가 공적 대화의 훈련 같다는 데 동의합니다. 제 생각도 상대 문장부터 정리한 뒤에 쓰는 쪽이 덜 날카로워집니다.",
      minutes: 52,
    },
  ];

  db.exec("BEGIN");
  try {
    for (const user of seedUsers) {
      const seedEncEmail = encryptEmail(user.email);
      const seedEncNickname = encryptNickname(user.nickname);
      q.insertUser.run(
        user.id,
        seedEncEmail,
        seedEncEmail,
        emailHashOf(user.email),
        seedEncNickname,
        seedEncNickname,
        nicknameHashOf(user.nickname),
        randomPasswordHash(),
        user.nontong,
        user.nontong ? at(0) : null,
        at(0),
        at(0),
        null,
        null,
        MEMBERSHIP_FREE,
        null,
        "user",
        null,
        at(0)
      );
    }
    for (const post of seedPosts) {
      q.insertPost.run(
        post.id,
        post.userId,
        post.agendaKey,
        post.body,
        at(post.minutes),
        at(post.minutes)
      );
    }
    for (const reply of seedReplies) {
      q.insertReply.run(reply.id, reply.postId, reply.userId, reply.body, at(reply.minutes));
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // 무시
    }
    throw err;
  }
}
seedDatabaseIfEmpty();

// ---------------------------------------------------------------------------
// API 핸들러
// ---------------------------------------------------------------------------
async function handleRegister(req, res, body) {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";

  if (!isValidEmail(email)) {
    throw new HttpError(400, "이메일을 올바르게 입력해 주세요.");
  }
  // 손상 패턴 거부 → 길이·문자 허용·금지어 치환(정책 모듈). 중복은 치환된 최종 닉네임으로 검사합니다.
  const nicknameResult = validateNicknameInput(body.nickname);
  const nickname = nicknameResult.nickname;
  if (password.length < 6 || password.length > 1024) {
    throw new HttpError(400, "비밀번호는 6자 이상으로 입력해 주세요.");
  }
  if (body.termsConsent !== true) {
    throw new HttpError(400, "필수 약관 동의가 필요합니다.");
  }
  // 개인정보 수집·이용 동의도 필수입니다(초안 처리방침 기준, 2026-12-31 PR #3). 약관 동의와 별도 체크박스로 받습니다.
  if (body.privacyConsent !== true) {
    throw new HttpError(400, "개인정보 수집·이용 동의가 필요합니다.");
  }
  // 생년월일은 필수입니다. 만 14세가 되는 생일부터 가입할 수 있습니다(만 나이 기준, 2026-12-11 PM 확정).
  // 누락/null/빈 문자열은 400, 형식 오류는 400, 연령 미달은 403으로 구분합니다. (ADV-001-03)
  const rawBirthDate =
    body.birthDate === undefined || body.birthDate === null
      ? ""
      : String(body.birthDate).trim();
  if (!rawBirthDate) {
    throw new HttpError(400, "생년월일을 입력해 주세요. 만 14세가 되는 생일부터 가입할 수 있습니다.");
  }
  const parsedBirth = parseBirthDate(rawBirthDate);
  if (!parsedBirth) {
    throw new HttpError(400, "생년월일을 올바르게 입력해 주세요. (YYYY-MM-DD)");
  }
  const signupAge = ageOn(parsedBirth);
  if (signupAge < 0) {
    throw new HttpError(400, "생년월일을 올바르게 입력해 주세요. (YYYY-MM-DD)");
  }
  if (signupAge < MIN_SIGNUP_AGE) {
    throw new HttpError(403, "만 14세가 되는 생일부터 가입할 수 있습니다.");
  }
  const birthDate = `${parsedBirth.year}-${String(parsedBirth.month).padStart(2, "0")}-${String(parsedBirth.day).padStart(2, "0")}`;
  let nontongConsent = false;
  if (body.nontongConsent !== undefined) {
    if (typeof body.nontongConsent !== "boolean") {
      throw new HttpError(400, "논총 동의 값은 true 또는 false여야 합니다.");
    }
    nontongConsent = body.nontongConsent;
  }

  if (q.userByEmail.get(emailHashOf(email), encryptEmail(email))) {
    throw new HttpError(400, "이미 가입한 이메일입니다. 로그인해 주세요.");
  }
  const encNickname = encryptNickname(nickname);
  if (q.userByNickname.get(nicknameHashOf(nickname), encNickname, nickname)) {
    throw new HttpError(409, "이미 사용 중인 닉네임입니다.");
  }

  const now = nowIso();
  const encEmail = encryptEmail(email);
  const user = {
    id: uid(),
    email,
    nickname,
    passwordHash: hashPassword(password),
    nontongConsent: nontongConsent ? 1 : 0,
    nontongConsentedAt: nontongConsent ? now : null,
    termsConsentedAt: now,
    privacyConsentedAt: now,
    // 무료체험 시작 시각은 실제 체험 신청(POST /api/applications) 시점에 기록합니다. (계정당 1회)
    trialStartedAt: null,
    birthDate,
    createdAt: now,
  };
  try {
    q.insertUser.run(
      user.id,
      encEmail,
      encEmail,
      emailHashOf(email),
      encNickname,
      encNickname,
      nicknameHashOf(nickname),
      user.passwordHash,
      user.nontongConsent,
      user.nontongConsentedAt,
      user.termsConsentedAt,
      user.privacyConsentedAt,
      user.trialStartedAt,
      null,
      MEMBERSHIP_FREE,
      null,
      // role은 항상 'user' — 마스터 승격은 이메일 인증 완료 시에만 이뤄집니다 (2026-12-31, PR #4).
      "user",
      user.birthDate,
      user.createdAt
    );
  } catch (err) {
    if (
      String(err && err.message).includes("idx_users_nickname") ||
      String(err && err.message).includes("idx_users_email")
    ) {
      throw new HttpError(409, "이미 사용 중인 닉네임입니다.");
    }
    throw err;
  }

  const cookie = createSessionCookie(user.id);
  logEvent("signup", user.id, { nontong_consent: nontongConsent });
  // ALLOW_MASTER_SIGNUP은 가입 시 role 부여가 아니라, MASTER_EMAIL 일치 계정에
  // 마스터 승격 인증 토큰을 발급할지 여부만 결정합니다. SMTP 미설정이어도 가입은 성공하며 인증은 대기 상태로 남습니다.
  let verification = null;
  if (MASTER_EMAIL && email === MASTER_EMAIL && ALLOW_MASTER_SIGNUP) {
    try {
      verification = await issueAndSendMasterVerification(user);
      logEvent("master_verification_requested", user.id, { source: "signup", mailSent: verification.mailSent });
    } catch (err) {
      // 인증 토큰 발급·발송 실패가 가입 자체를 실패시키지 않습니다(인증은 대기 상태로 남고 재요청 가능).
      try { console.warn(`[verify-email] 가입 시 인증 토큰 발급에 실패했습니다: ${err.message}`); } catch {}
      verification = null;
    }
  }
  const responseBody = { user: toPublicUser(q.userById.get(user.id)) };
  if (verification) {
    responseBody.emailVerification = {
      requested: true,
      sent: verification.mailSent,
      expiresAt: verification.expiresAt,
    };
    // 개발/테스트 전용(비운영 한정): DEV_ECHO_RESET_LINK=true일 때만 링크를 응답으로 확인할 수 있습니다.
    if (DEV_ECHO_RESET_LINK) {
      responseBody.verifyEmailPath = verification.verifyPath;
      responseBody.smtpConfigured = verification.smtpConfigured;
    }
  }
  if (nicknameResult.adjusted) {
    responseBody.nicknameAdjusted = true;
    responseBody.notice = NICKNAME_NOTICE;
  }
  sendJson(res, 201, responseBody, { "Set-Cookie": cookie });
}

function handleChangeNickname(req, res, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }

  const nicknameResult = validateNicknameInput(body.nickname);
  const nickname = nicknameResult.nickname;

  if (nickname === readNickname(user)) {
    throw new HttpError(400, "현재 닉네임과 같은 닉네임입니다.");
  }

  // C안 판정: 가입 후 7일 이내 1회(쿨다운 없음) / 이후 마지막 변경 기준 30일 쿨다운.
  const nowDate = new Date();
  const createdAtMs = new Date(user.created_at).getTime();
  const changeCount = user.nickname_change_count || 0;
  const lastChangedAt = user.nickname_changed_at
    ? new Date(user.nickname_changed_at).getTime()
    : createdAtMs;
  const inInitialWindow = nowDate.getTime() - createdAtMs < NICKNAME_INITIAL_WINDOW_MS;
  const allowedByInitialWindow = inInitialWindow && changeCount === 0;
  const allowedByCooldown = nowDate.getTime() - lastChangedAt >= NICKNAME_COOLDOWN_MS;
  if (!allowedByInitialWindow && !allowedByCooldown) {
    throw new HttpError(
      409,
      "닉네임은 마지막 변경 후 30일이 지나야 다시 바꿀 수 있습니다."
    );
  }

  const existing = q.userByNickname.get(nicknameHashOf(nickname), encryptNickname(nickname), nickname);
  if (existing && existing.id !== user.id) {
    throw new HttpError(409, "이미 사용 중인 닉네임입니다.");
  }

  const now = nowDate.toISOString();
  const oldNickname = readNickname(user);
  const encNickname = encryptNickname(nickname);
  try {
    q.updateUserNickname.run(encNickname, nicknameHashOf(nickname), encNickname, now, user.id);
  } catch (err) {
    if (String(err && err.message).includes("idx_users_nickname")) {
      throw new HttpError(409, "이미 사용 중인 닉네임입니다.");
    }
    throw err;
  }

  try {
    q.insertNicknameHistory.run(uid(), user.id, oldNickname, nickname, now);
  } catch {
    // 이력 기록 실패가 본 요청을 실패시키지 않습니다.
  }
  logEvent("nickname_changed", user.id, {
    old_nickname: oldNickname,
    new_nickname: nickname,
  });

  const updated = q.userById.get(user.id);
  const responseBody = { user: toPublicUser(updated) };
  if (nicknameResult.adjusted) {
    responseBody.nicknameAdjusted = true;
    responseBody.notice = NICKNAME_NOTICE;
  }
  sendJson(res, 200, responseBody);
}

function handleLogin(req, res, body) {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const ip = req.socket.remoteAddress || "unknown";

  if (isLoginRateLimited(ip, email)) {
    const lock = getLoginLock(ip, email);
    const untilText = lock && lock.lockedUntil ? new Date(lock.lockedUntil).toLocaleString("ko-KR") : "";
    throw new HttpError(
      429,
      untilText
        ? `로그인 실패가 반복되어 ${untilText}까지 로그인할 수 없습니다.`
        : "로그인 실패가 반복되어 잠시 후 다시 시도해 주세요."
    );
  }

  const user = isValidEmail(email) ? q.userByEmail.get(emailHashOf(email), encryptEmail(email)) : null;
  // 탈퇴한 계정은 이메일이 익명 주소로 바뀌어 조회되지 않지만, withdrawn_at이 있으면 로그인할 수 없습니다.
  if (user && user.withdrawn_at) {
    throw new HttpError(401, "이메일 또는 비밀번호가 맞지 않습니다.");
  }
  if (!user || !verifyPassword(password, user.password_hash)) {
    const entry = recordLoginFailure(ip, email);
    const remaining = Math.max(0, LOGIN_MAX_FAILURES - entry.count);
    if (entry.lockedUntil) {
      const untilText = new Date(entry.lockedUntil).toLocaleString("ko-KR");
      throw new HttpError(429, `로그인 실패가 반복되어 ${untilText}까지 로그인할 수 없습니다.`);
    }
    throw new HttpError(401, `이메일 또는 비밀번호가 맞지 않습니다. (남은 시도 ${remaining}회)`);
  }

  clearLoginFailures(ip, email);
  const cookie = createSessionCookie(user.id);
  logEvent("login", user.id, {});
  sendJson(res, 200, { user: toPublicUser(user) }, { "Set-Cookie": cookie });
}

// ---------------------------------------------------------------------------
// 비밀번호 재설정: 요청 시 토큰을 만들어 링크를 제공합니다. SMTP가 설정돼 있으면 실제로 메일을 보내고,
// 없으면 링크를 응답과 서버 로그로 안내합니다(개발/로컬 확인용).
// ---------------------------------------------------------------------------
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

function smtpCommand(conn, command) {
  return new Promise((resolve, reject) => {
    const onData = (chunk) => {
      const text = chunk.toString("utf8");
      conn.off("data", onData);
      resolve(text);
    };
    const onError = (err) => { conn.off("data", onData); reject(err); };
    conn.once("data", onData);
    conn.once("error", onError);
    conn.write(command + "\r\n");
  });
}

// 트랜잭션 메일 공통 발송기 (비밀번호 재설정·이메일 인증). SMTP 미설정 시 발송하지 않고 false를 반환합니다.
async function sendSmtpEmail(email, subject, bodyLines) {
  if (!SMTP_CONFIGURED) return false;
  const useTls = SMTP_SECURE || SMTP_PORT === 465;
  const socket = useTls
    ? tls.connect({ host: SMTP_HOST, port: SMTP_PORT, servername: SMTP_HOST })
    : net.connect({ host: SMTP_HOST, port: SMTP_PORT });
  socket.setTimeout(15000);
  try {
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("error", reject);
      socket.once("timeout", () => reject(new Error("SMTP 연결 시간 초과")));
    });
    let greeting = await new Promise((resolve, reject) => {
      socket.once("data", (d) => resolve(d.toString("utf8")));
      socket.once("error", reject);
    });
    void greeting;
    let ehloText = "";
    try {
      ehloText = await smtpCommand(socket, `EHLO localhost`);
    } catch (err) {
      throw err;
    }
    const supportsStartTls = /STARTTLS/i.test(ehloText);
    if (!useTls && SMTP_USER && supportsStartTls) {
      const starttlsReply = await smtpCommand(socket, "STARTTLS");
      if (!starttlsReply.startsWith("220")) throw new Error("STARTTLS를 시작할 수 없습니다.");
      const tlsSocket = tls.connect({ socket, servername: SMTP_HOST });
      await new Promise((resolve, reject) => { tlsSocket.once("secureConnect", resolve); tlsSocket.once("error", reject); });
      // 이후 명령은 업그레이드된 소켓으로 보냅니다.
      socket.removeAllListeners("data");
      const ehlo = await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write("EHLO localhost\r\n");
      });
      void ehlo;
      const authPlain = Buffer.from(`\0${SMTP_USER}\0${SMTP_PASS}`, "utf8").toString("base64");
      const authReply = await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write(`AUTH PLAIN ${authPlain}\r\n`);
      });
      if (!authReply.startsWith("235")) throw new Error("SMTP 인증에 실패했습니다.");
      await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write(`MAIL FROM:<${SMTP_FROM}>\r\n`);
      });
      await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write(`RCPT TO:<${email}>\r\n`);
      });
      const body = [
        `From: ${MAIL_FROM_NAME} <${SMTP_FROM}>`,
        `To: ${email}`,
        `Subject: ${subject}`,
        "Content-Type: text/plain; charset=UTF-8",
        "",
        ...bodyLines,
        "",
      ].join("\r\n");
      await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write("DATA\r\n");
      });
      await new Promise((resolve, reject) => {
        tlsSocket.once("data", (d) => resolve(d.toString("utf8")));
        tlsSocket.once("error", reject);
        tlsSocket.write(body + "\r\n.\r\n");
      });
      tlsSocket.write("QUIT\r\n");
      tlsSocket.end();
      return true;
    }
    // STARTTLS를 광고하지 않는 서버(로컬 릴레이 등)에서는 평문 AUTH로 폴백합니다.
    if (SMTP_USER && !useTls) {
      const authPlain = Buffer.from(`\0${SMTP_USER}\0${SMTP_PASS}`, "utf8").toString("base64");
      const authReply = await smtpCommand(socket, `AUTH PLAIN ${authPlain}`);
      if (!authReply.startsWith("235")) throw new Error("SMTP 인증에 실패했습니다.");
    }
    await smtpCommand(socket, `MAIL FROM:<${SMTP_FROM}>`);
    await smtpCommand(socket, `RCPT TO:<${email}>`);
    await smtpCommand(socket, "DATA");
    const body = [
      `From: ${MAIL_FROM_NAME} <${SMTP_FROM}>`,
      `To: ${email}`,
      `Subject: ${subject}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      ...bodyLines,
      "",
    ].join("\r\n");
    await smtpCommand(socket, body + "\r\n.");
    socket.write("QUIT\r\n");
    socket.end();
    return true;
  } finally {
    try { socket.destroy(); } catch {}
  }
}

function sendPasswordResetEmail(email, resetUrl) {
  return sendSmtpEmail(email, "[디지털 커피하우스] 비밀번호 재설정 링크", [
    "비밀번호 재설정을 요청하셨습니다. 아래 링크를 열어 새 비밀번호를 설정해 주세요.",
    "링크는 30분 동안만 유효합니다. 본인이 요청하지 않았다면 이 메일을 무시해 주세요.",
    "",
    resetUrl,
  ]);
}

function sendEmailVerificationEmail(email, verifyUrl) {
  return sendSmtpEmail(email, "[디지털 커피하우스] 마스터 이메일 인증", [
    "마스터 계정 승격을 위한 이메일 인증 요청입니다. 아래 링크를 열어 인증을 완료해 주세요.",
    "링크는 30분 동안만 유효하며 한 번만 사용할 수 있습니다. 본인이 요청하지 않았다면 이 메일을 무시해 주세요.",
    "",
    verifyUrl,
  ]);
}

// 비밀번호 재설정 요청 레이트 리밋 (이메일 폭탄 차단, 인스팅트 #1280 항목 7)
// 슬라이딩 윈도우: 시간당 이메일 3회 / IP 10회. 계정 존재 여부와 무관하게 입력 이메일 기준으로 셉니다.
const passwordResetRequestAttempts = new Map(); // key -> [timestamps]

function checkPasswordResetRequestRateLimit(ip, email) {
  const now = Date.now();
  const buckets = [
    { key: `email:${email}`, max: PASSWORD_RESET_EMAIL_MAX },
    { key: `ip:${ip}`, max: PASSWORD_RESET_IP_MAX },
  ];
  const fresh = buckets.map(({ key }) =>
    (passwordResetRequestAttempts.get(key) || []).filter((t) => now - t < PASSWORD_RESET_RATE_WINDOW_MS)
  );
  if (fresh.some((arr, i) => arr.length >= buckets[i].max)) {
    throw new HttpError(429, "비밀번호 재설정 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  }
  buckets.forEach(({ key }, i) => {
    fresh[i].push(now);
    passwordResetRequestAttempts.set(key, fresh[i]);
  });
}

async function handlePasswordResetRequest(req, res, body) {
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    throw new HttpError(400, "이메일 형식으로 입력해 주세요.");
  }
  const ip = req.socket.remoteAddress || "unknown";
  checkPasswordResetRequestRateLimit(ip, email);
  // 계정 존재 여부를 노출하지 않도록, 존재하지 않거나 탈퇴한 계정도 같은 안내를 반환합니다.
  const RESET_REQUEST_MESSAGE = "가입한 이메일이면 비밀번호 재설정 링크를 보냈습니다.";
  const user = q.userByEmail.get(emailHashOf(email), encryptEmail(email));
  if (!user || user.withdrawn_at) {
    sendJson(res, 200, { ok: true, message: RESET_REQUEST_MESSAGE });
    return;
  }
  const token = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
  db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(user.id);
  db.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(sha256Hex(token), user.id, now.toISOString(), expiresAt.toISOString());
  const resetPath = `/reset-password?token=${token}`;
  const publicBase = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  const resetUrl = publicBase ? `${publicBase}${resetPath}` : resetPath;
  let mailSent = false;
  if (SMTP_CONFIGURED) {
    try {
      mailSent = await sendPasswordResetEmail(email, resetUrl);
    } catch (err) {
      // 오류 메시지에만 의존하고 이메일·토큰은 로그에 남기지 않습니다.
      try { console.warn(`[password-reset] SMTP 발송 실패: ${err.message}`); } catch {}
      mailSent = false;
    }
  }
  if (!mailSent) {
    if (DEV_ECHO_RESET_LINK) {
      // 개발/테스트 전용 명시적 옵트인(비운영 한정): 로컬 확인용으로만 링크를 남깁니다.
      try { console.log(`[password-reset] ${email} ${resetPath} (expires ${expiresAt.toISOString()})`); } catch {}
    } else if (IS_PRODUCTION) {
      // 운영에서는 최소한의 비밀값 없는 경고만 남깁니다(이메일·토큰·경로 없음).
      try { console.warn("[password-reset] 재설정 메일을 발송하지 못했습니다. SMTP 설정을 확인해 주세요."); } catch {}
    } else {
      try { console.warn("[password-reset] 재설정 메일이 발송되지 않았습니다. 로컬에서 링크 확인이 필요하면 DEV_ECHO_RESET_LINK=true를 설정하세요."); } catch {}
    }
  }
  logEvent("password_reset_requested", user.id, { mailSent });
  // 기본(그리고 항상 운영) 응답은 계정 존재 여부·메일 발송 여부를 드러내지 않는 공통 안내만 반환합니다.
  if (DEV_ECHO_RESET_LINK) {
    sendJson(res, 200, {
      ok: true,
      message: RESET_REQUEST_MESSAGE,
      resetPath,
      expiresAt: expiresAt.toISOString(),
      mailSent,
      smtpConfigured: SMTP_CONFIGURED,
    });
    return;
  }
  sendJson(res, 200, { ok: true, message: RESET_REQUEST_MESSAGE });
}

function handlePasswordResetConfirm(req, res, body) {
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
  if (!token) throw new HttpError(400, "재설정 링크가 올바르지 않습니다.");
  if (newPassword.length < 6 || newPassword.length > 1024) {
    throw new HttpError(400, "새 비밀번호는 6자 이상으로 입력해 주세요.");
  }
  if (newPassword !== confirmPassword) {
    throw new HttpError(400, "새 비밀번호와 확인 비밀번호가 일치하지 않습니다.");
  }
  const row = db.prepare("SELECT * FROM password_resets WHERE token_hash = ?").get(sha256Hex(token));
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    throw new HttpError(400, "재설정 링크가 만료됐거나 이미 사용됐습니다. 다시 요청해 주세요.");
  }
  const user = q.userById.get(row.user_id);
  if (!user || user.withdrawn_at) throw new HttpError(400, "재설정 링크가 올바르지 않습니다.");
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPassword), user.id);
    db.prepare("UPDATE password_resets SET used_at = ? WHERE token_hash = ?").run(nowIso(), sha256Hex(token));
    db.prepare("DELETE FROM password_resets WHERE user_id = ? AND token_hash != ?").run(user.id, sha256Hex(token));
    q.deleteSessionsForUser.run(user.id);
    db.exec("COMMIT");
  } catch (err) {
    try { db.exec("ROLLBACK"); } catch {}
    throw err;
  }
  logEvent("password_reset_completed", user.id, {});
  sendJson(res, 200, { ok: true, message: "비밀번호가 변경됐습니다. 새 비밀번호로 로그인해 주세요." });
}

// ---------------------------------------------------------------------------
// 이메일 인증 기반 마스터 승격 (2026-12-31, PR #4)
// - 가입 시 role은 항상 'user'입니다. ALLOW_MASTER_SIGNUP=true이고 이메일이 MASTER_EMAIL과 일치할 때만
//   purpose='master_promotion' 인증 토큰을 발급해 메일로 보냅니다.
// - POST /api/auth/verify-email/confirm(본문 { token })에서 토큰을 검증한 뒤
//   users.email_verified_at을 기록하고 role='master'로 승격합니다.
// - isMasterUser는 role='master' + MASTER_EMAIL 일치 + email_verified_at 존재를 모두 요구합니다.
// - 기존 role='master' 계정도 email_verified_at이 NULL이면 마스터 권한이 없습니다(no grandfathering).
// ---------------------------------------------------------------------------
const emailVerifyResendAttempts = new Map(); // key -> [timestamps]

function checkEmailVerifyResendRateLimit(ip, userId) {
  const now = Date.now();
  const buckets = [
    { key: `ip:${ip}`, max: EMAIL_VERIFY_RESEND_MAX },
    { key: `user:${userId}`, max: EMAIL_VERIFY_RESEND_MAX },
  ];
  const fresh = buckets.map(({ key }) =>
    (emailVerifyResendAttempts.get(key) || []).filter((t) => now - t < EMAIL_VERIFY_RESEND_WINDOW_MS)
  );
  if (fresh.some((arr, i) => arr.length >= buckets[i].max)) {
    throw new HttpError(429, "인증 메일 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  }
  buckets.forEach(({ key }, i) => {
    fresh[i].push(now);
    emailVerifyResendAttempts.set(key, fresh[i]);
  });
}

// 새 토큰을 발급하고 같은 계정·용도의 이전 미사용 토큰을 무효화(삭제)합니다.
function issueEmailVerificationToken(userId, purpose) {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + EMAIL_VERIFY_TTL_MS);
  db.prepare("DELETE FROM email_verifications WHERE user_id = ? AND purpose = ? AND used_at IS NULL").run(userId, purpose);
  db.prepare(
    `INSERT INTO email_verifications (token_hash, user_id, purpose, created_at, expires_at, used_at, attempts)
     VALUES (?, ?, ?, ?, ?, NULL, 0)`
  ).run(sha256Hex(token), userId, purpose, now.toISOString(), expiresAt.toISOString());
  return { token, expiresAt: expiresAt.toISOString() };
}

// 토큰은 URL 조각(#)에 두어 서버 요청·Referer·접근 로그에 남지 않게 하고, 프론트가 읽어 POST 본문으로만 보냅니다.
function buildEmailVerificationUrl(token) {
  const publicBase = String(process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  const verifyPath = `/#verify-email=${token}`;
  return { verifyPath, verifyUrl: publicBase ? `${publicBase}${verifyPath}` : verifyPath };
}

// 인증 토큰 발급 + 메일 발송 시도. SMTP 미설정/실패여도 예외를 던지지 않습니다(인증은 대기 상태 유지).
async function issueAndSendMasterVerification(user) {
  const { token, expiresAt } = issueEmailVerificationToken(user.id, EMAIL_VERIFY_PURPOSE_MASTER);
  const email = normalizeEmail(readEmail(user));
  const { verifyPath, verifyUrl } = buildEmailVerificationUrl(token);
  let mailSent = false;
  if (SMTP_CONFIGURED) {
    try {
      mailSent = await sendEmailVerificationEmail(email, verifyUrl);
    } catch (err) {
      // 오류 메시지에만 의존하고 이메일·토큰은 로그에 남기지 않습니다.
      try { console.warn(`[verify-email] SMTP 발송 실패: ${err.message}`); } catch {}
      mailSent = false;
    }
  }
  if (!mailSent) {
    if (DEV_ECHO_RESET_LINK) {
      // 개발/테스트 전용 명시적 옵트인(비운영 한정): 로컬 확인용으로만 링크를 남깁니다.
      try { console.log(`[verify-email] ${email} ${verifyPath} (expires ${expiresAt})`); } catch {}
    } else if (IS_PRODUCTION) {
      // 운영에서는 최소한의 비밀값 없는 경고만 남깁니다(이메일·토큰·경로 없음).
      try { console.warn("[verify-email] 인증 메일을 발송하지 못했습니다. SMTP 설정을 확인하거나 운영자 수동 승격 절차를 따르세요."); } catch {}
    } else {
      try { console.warn("[verify-email] 인증 메일이 발송되지 않았습니다. 로컬에서 링크 확인이 필요하면 DEV_ECHO_RESET_LINK=true를 설정하세요."); } catch {}
    }
  }
  return { expiresAt, verifyPath, mailSent, smtpConfigured: SMTP_CONFIGURED };
}

async function handleEmailVerificationRequest(req, res) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  if (user.withdrawn_at) throw new HttpError(401, "로그인이 필요합니다.");
  const email = normalizeEmail(readEmail(user));
  // 마스터 승격 대상(MASTER_EMAIL과 일치하는 계정)이 아니면 토큰을 발급하지 않습니다.
  if (!MASTER_EMAIL || email !== MASTER_EMAIL) {
    throw new HttpError(403, "마스터 승격 대상 계정이 아닙니다.");
  }
  if (user.email_verified_at) {
    throw new HttpError(409, "이미 이메일 인증이 완료된 계정입니다.");
  }
  const ip = req.socket.remoteAddress || "unknown";
  checkEmailVerifyResendRateLimit(ip, user.id);
  const verification = await issueAndSendMasterVerification(user);
  logEvent("master_verification_requested", user.id, { source: "resend", mailSent: verification.mailSent });
  const payload = { ok: true, message: "이메일 인증 메일을 보냈습니다. 메일이 오지 않으면 잠시 후 다시 시도해 주세요." };
  if (DEV_ECHO_RESET_LINK) {
    payload.verifyEmailPath = verification.verifyPath;
    payload.expiresAt = verification.expiresAt;
    payload.mailSent = verification.mailSent;
    payload.smtpConfigured = verification.smtpConfigured;
  }
  sendJson(res, 200, payload);
}

function handleEmailVerificationConfirm(req, res, body) {
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) throw new HttpError(400, "인증 링크가 올바르지 않습니다.");
  const tokenHash = sha256Hex(token);
  const row = db.prepare("SELECT * FROM email_verifications WHERE token_hash = ?").get(tokenHash);
  const INVALID_MESSAGE = "이메일 인증 링크가 만료됐거나 이미 사용됐습니다. 다시 요청해 주세요.";
  if (!row) throw new HttpError(400, INVALID_MESSAGE);
  if (row.used_at) throw new HttpError(400, INVALID_MESSAGE);
  if ((row.attempts || 0) >= EMAIL_VERIFY_MAX_ATTEMPTS) {
    db.prepare("UPDATE email_verifications SET used_at = COALESCE(used_at, ?) WHERE token_hash = ?").run(nowIso(), tokenHash);
    throw new HttpError(400, INVALID_MESSAGE);
  }
  // 실패 시 attempts를 1 늘리고, 5회에 도달하면 토큰을 무효화합니다.
  function fail(message) {
    db.prepare("UPDATE email_verifications SET attempts = attempts + 1 WHERE token_hash = ?").run(tokenHash);
    const updated = db.prepare("SELECT attempts FROM email_verifications WHERE token_hash = ?").get(tokenHash);
    if (updated && updated.attempts >= EMAIL_VERIFY_MAX_ATTEMPTS) {
      db.prepare("UPDATE email_verifications SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(nowIso(), tokenHash);
    }
    throw new HttpError(400, message);
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    fail(INVALID_MESSAGE);
  }
  if (row.purpose !== EMAIL_VERIFY_PURPOSE_MASTER) fail(INVALID_MESSAGE);
  const user = q.userById.get(row.user_id);
  if (!user || user.withdrawn_at) fail(INVALID_MESSAGE);
  const userEmail = normalizeEmail(readEmail(user));
  // 토큰 발급 뒤 MASTER_EMAIL이 바뀐 경우 등: 지금의 MASTER_EMAIL과 일치해야만 승격합니다.
  if (!MASTER_EMAIL || userEmail !== MASTER_EMAIL) {
    fail("이메일 인증을 완료할 수 없습니다. 계정의 이메일이 마스터 이메일과 일치하지 않습니다.");
  }
  const now = nowIso();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE email_verifications SET used_at = ? WHERE token_hash = ?").run(now, tokenHash);
    db.prepare("UPDATE email_verifications SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL AND token_hash != ?")
      .run(now, user.id, EMAIL_VERIFY_PURPOSE_MASTER, tokenHash);
    db.prepare("UPDATE users SET email_verified_at = ?, role = 'master' WHERE id = ?").run(now, user.id);
    db.exec("COMMIT");
  } catch (err) {
    try { db.exec("ROLLBACK"); } catch {}
    throw err;
  }
  logEvent("master_verified_promoted", user.id, {});
  sendJson(res, 200, {
    ok: true,
    message: "이메일 인증이 완료됐습니다. 마스터 권한이 부여됐습니다.",
    user: toPublicUser(q.userById.get(user.id)),
  });
}

function handleLogout(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  const user = getSessionUser(req);
  if (token) {
    try {
      q.deleteSession.run(sha256Hex(token));
    } catch {
      // 무시
    }
  }
  logEvent("logout", user ? user.id : null, {});
  sendJson(res, 200, { ok: true }, { "Set-Cookie": expiredCookieHeader() });
}

function handleMe(req, res) {
  const user = getSessionUser(req);
  sendJson(res, 200, { user: user ? toPublicUser(user) : null });
}

function handleAgendaDetail(req, res, agendaKey) {
  const agenda = AGENDAS_BY_KEY.get(agendaKey);
  if (!agenda) {
    throw new HttpError(404, "찾을 수 없는 아젠다입니다.");
  }
  const publicAgendaValue = publicAgenda(agenda);

  // 베일 게이트 1단계: 미로그인이면 글 목록 쿼리 자체를 실행하지 않습니다.
  const user = getSessionUser(req);
  if (!user) {
    sendJson(res, 200, {
      agenda: publicAgendaValue,
      unlocked: false,
      reason: "login_required",
      myReflection: null,
    });
    return;
  }

  // 연령 제한을 먼저 확인합니다. 연령 미달이면 사색 유무와 무관하게 age_restricted를 반환해
  // 프론트가 베일 폼 대신 제한 안내를 보여주도록 합니다. (ADV-001-07)
  if (!meetsAgendaRestriction(user, agenda)) {
    sendJson(res, 200, {
      agenda: publicAgendaValue,
      unlocked: false,
      reason: "age_restricted",
      minAge: agenda.minAge,
      restriction: agenda.restriction || null,
      adultEligibleBirthYear:
        agenda.restriction === "adult" ? adultCutoffBirthYear() : null,
      myReflection: null,
    });
    return;
  }

  // 베일 게이트 2단계: 본인 사색이 없으면 역시 글 목록 쿼리를 실행하지 않습니다.
  const own = findOwnReflection(user.id, agendaKey);
  if (!own) {
    sendJson(res, 200, {
      agenda: publicAgendaValue,
      unlocked: false,
      reason: "reflection_required",
      myReflection: null,
    });
    return;
  }

  // 해제됨: 숨김 글을 제외하고 작성순으로 반환합니다.
  const posts = listVisiblePosts(agendaKey, user.id);
  sendJson(res, 200, {
    agenda: publicAgendaValue,
    unlocked: true,
    myReflection: reflectionShape(own),
    posts,
  });
}

function handleCreateReflection(req, res, agendaKey, body) {
  const agenda = AGENDAS_BY_KEY.get(agendaKey);
  if (!agenda) {
    throw new HttpError(404, "찾을 수 없는 아젠다입니다.");
  }
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }
  // 연령 제한 아젠다는 사색 제출 자체를 막습니다.
  if (!meetsAgendaRestriction(user, agenda)) {
    throw new HttpError(403, ageRestrictionMessage(agenda));
  }

  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (text.length < 10 || text.length > 2000) {
    throw new HttpError(400, "사색은 10자 이상, 최대 2,000자까지 쓸 수 있습니다.");
  }

  if (findOwnReflection(user.id, agendaKey)) {
    throw new HttpError(409, "이 아젠다에는 이미 사색을 제출했습니다.");
  }

  const now = nowIso();
  const row = {
    id: uid(),
    user_id: user.id,
    agenda_key: agendaKey,
    body: text,
    created_at: now,
    updated_at: now,
  };
  try {
    q.insertPost.run(row.id, row.user_id, row.agenda_key, row.body, row.created_at, row.updated_at);
  } catch (err) {
    if (String(err && err.message).includes("UNIQUE")) {
      throw new HttpError(409, "이 아젠다에는 이미 사색을 제출했습니다.");
    }
    throw err;
  }

  logEvent("reflection_created", user.id, { agenda_key: agendaKey, post_id: row.id });
  sendJson(res, 201, { reflection: reflectionShape(row) });
}

function handleCreateReply(req, res, postId, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }

  const post = q.postById.get(postId);
  if (!post || post.hidden_at) {
    throw new HttpError(404, "찾을 수 없는 게시글입니다.");
  }

  // 해당 아젠다에서 본인 사색으로 베일이 열린 경우에만 허용합니다.
  if (!findOwnReflection(user.id, post.agenda_key)) {
    throw new HttpError(403, "공론장이 열린 뒤에만 대댓글을 남길 수 있습니다.");
  }
  const postAgenda = AGENDAS_BY_KEY.get(post.agenda_key);
  if (postAgenda && !meetsAgendaRestriction(user, postAgenda)) {
    throw new HttpError(403, ageRestrictionMessage(postAgenda));
  }

  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (text.length < 2) {
    throw new HttpError(400, "대댓글은 2자 이상이어야 합니다");
  }
  if (text.length > 1000) {
    throw new HttpError(400, "대댓글은 최대 1,000자까지 쓸 수 있습니다");
  }

  const now = nowIso();
  const reply = {
    id: uid(),
    post_id: postId,
    user_id: user.id,
    body: text,
    created_at: now,
  };
  q.insertReply.run(reply.id, reply.post_id, reply.user_id, reply.body, reply.created_at);
  logEvent("reply_created", user.id, {
    post_id: postId,
    agenda_key: post.agenda_key,
    reply_id: reply.id,
  });
  sendJson(res, 201, {
    reply: {
      id: reply.id,
      postId: reply.post_id,
      body: reply.body,
      nickname: user.nickname,
      createdAt: reply.created_at,
    },
  });
}

function handleCreateReport(req, res, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }

  const targetType = body.targetType;
  const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
  if (targetType !== "post" && targetType !== "reply") {
    throw new HttpError(400, "신고 대상 종류가 올바르지 않습니다.");
  }
  if (!targetId) {
    throw new HttpError(400, "신고 대상이 올바르지 않습니다.");
  }

  let reason = "";
  if (body.reason !== undefined) {
    if (typeof body.reason !== "string") {
      throw new HttpError(400, "신고 사유가 올바르지 않습니다.");
    }
    reason = body.reason.trim();
    if (reason.length > 500) {
      throw new HttpError(400, "신고 사유는 최대 500자까지 쓸 수 있습니다.");
    }
  }

  // 대상의 아젠다를 찾고, 본인 글·대댓글 신고를 거부한 뒤,
  // 신고인도 해당 아젠다에서 해제된 회원인지 확인합니다.
  let agendaKey = null;
  let targetOwnerId = null;
  if (targetType === "post") {
    const post = q.postById.get(targetId);
    if (!post || post.hidden_at) {
      throw new HttpError(404, "찾을 수 없는 게시글입니다.");
    }
    agendaKey = post.agenda_key;
    targetOwnerId = post.user_id;
  } else {
    const reply = q.replyWithPostAgenda.get(targetId);
    if (!reply || reply.hidden_at || reply.post_hidden_at) {
      throw new HttpError(404, "찾을 수 없는 대댓글입니다.");
    }
    agendaKey = reply.post_agenda_key;
    targetOwnerId = reply.user_id;
  }

  if (targetOwnerId && targetOwnerId === user.id) {
    throw new HttpError(
      400,
      targetType === "post"
        ? "본인의 사색은 신고할 수 없습니다."
        : "본인의 대댓글은 신고할 수 없습니다."
    );
  }

  if (!findOwnReflection(user.id, agendaKey)) {
    throw new HttpError(403, "공론장이 열린 뒤에만 신고할 수 있습니다.");
  }
  const reportAgenda = AGENDAS_BY_KEY.get(agendaKey);
  if (reportAgenda && !meetsAgendaRestriction(user, reportAgenda)) {
    throw new HttpError(403, ageRestrictionMessage(reportAgenda));
  }

  const report = { id: uid(), created_at: nowIso() };
  q.insertReport.run(
    report.id,
    targetType,
    targetId,
    user.id,
    reason || "회원 신고",
    report.created_at
  );
  logEvent("report_created", user.id, {
    target_type: targetType,
    target_id: targetId,
    report_id: report.id,
  });
  // 신고 수는 어떤 응답에도 노출하지 않습니다.
  sendJson(res, 201, { report: { id: report.id, status: "received" } });
}

// ---------------------------------------------------------------------------
// 모의 신청 Rate Limit (AUDIT Medium CMP-R11): IP+이메일 기준 분당/시간당 제한.
// 실PG 연동 전 필수 차단 항목의 1차 대응입니다. 실제 결제는 아직 없습니다.
// ---------------------------------------------------------------------------
const APPLICATION_RATE_WINDOW_MS = 60 * 1000;
const APPLICATION_MAX_PER_WINDOW = 5;
const applicationAttempts = new Map();

function pruneApplicationAttempts(key, now) {
  const arr = applicationAttempts.get(key) || [];
  const fresh = arr.filter((t) => now - t < APPLICATION_RATE_WINDOW_MS);
  if (fresh.length === 0) applicationAttempts.delete(key);
  else applicationAttempts.set(key, fresh);
  return fresh;
}

function checkApplicationRateLimit(ip, email) {
  const now = Date.now();
  const byIp = pruneApplicationAttempts(`ip:${ip}`, now);
  const byEmail = pruneApplicationAttempts(`email:${email}`, now);
  if (byIp.length >= APPLICATION_MAX_PER_WINDOW || byEmail.length >= APPLICATION_MAX_PER_WINDOW) {
    throw new HttpError(429, "신청 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  }
  byIp.push(now);
  applicationAttempts.set(`ip:${ip}`, byIp);
  byEmail.push(now);
  applicationAttempts.set(`email:${email}`, byEmail);
}

function handleCreateApplication(req, res, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "무료체험 신청은 로그인 후 MY 페이지에서 할 수 있습니다.");
  }
  if (user.withdrawn_at) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }

  let source = null;
  if (typeof body.source === "string" && body.source.trim()) {
    source = body.source.trim().slice(0, 100);
  }

  const email = readEmail(user) || "";

  // 멱등성 키: 클라이언트가 보낸 Idempotency-Key(헤더) 또는 본문 idempotencyKey.
  // 소유자 스코프: 로그인 사용자는 userId, 게스트는 정규화된 이메일로 키를 묶어 타인의 키 재사용·열거를 막습니다. (ADV-001-05)
  const rawKey =
    (typeof req.headers["idempotency-key"] === "string" && req.headers["idempotency-key"].trim()) ||
    (typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()) ||
    null;
  const keyOwner = `user:${user.id}`;
  const idempotencyKey = rawKey ? `${keyOwner}::${rawKey.slice(0, 128)}` : null;
  if (idempotencyKey) {
    const existing = q.applicationByIdempotencyKey.get(idempotencyKey);
    if (existing) {
      sendJson(res, 201, {
        application: { id: existing.id, createdAt: existing.created_at },
        idempotentReplay: true,
      });
      return;
    }
  }

  const ip = req.socket.remoteAddress || "unknown";
  checkApplicationRateLimit(ip, email);

  const now = nowIso();
  // 무료체험은 계정당 1회만 허용합니다. 같은 Idempotency-Key 재전송은 위에서 멱등 재생으로 처리됩니다.
  if (user.trial_started_at) {
    throw new HttpError(409, "무료체험은 계정당 1회만 신청할 수 있습니다.");
  }
  // B안(2026-12-24): 탈퇴 후 같은 이메일로 재가입한 계정도 단기 해시 저장소로 무료체험 재지급을 막습니다.
  // 해시 행은 계정(user_id)과 연결하지 않으며 보관 기간이 지나면 purgeExpiredTrialHashes가 삭제합니다.
  purgeExpiredTrialHashes(now);
  const trialHmac = email ? trialEmailHashOf(email) : null;
  if (trialHmac && q.getTrialRedemptionHash.get(trialHmac, now)) {
    throw new HttpError(409, "무료체험은 이미 이용하신 이력이 있어 다시 신청할 수 없습니다.");
  }

  const trialEndsAt = new Date(Date.now() + TRIAL_DURATION_MS).toISOString();
  const application = { id: uid(), created_at: now };
  const encEmail = encryptEmail(email);
  try {
    q.insertApplication.run(application.id, user.id, encEmail, encEmail, emailHashOf(email), source, idempotencyKey, now);
  } catch (err) {
    // 동시 요청 경합 시 UNIQUE 위반이면 기존 행을 반환합니다.
    if (idempotencyKey && String(err && err.message).includes("idx_applications_idempotency_key")) {
      const existing = q.applicationByIdempotencyKey.get(idempotencyKey);
      if (existing) {
        sendJson(res, 201, {
          application: { id: existing.id, createdAt: existing.created_at },
          idempotentReplay: true,
        });
        return;
      }
    }
    throw err;
  }
  if (user) {
    q.markApplied.run(now, now, trialEndsAt, MEMBERSHIP_TRIAL, user.id);
  }
  // 무료체험 지급 성공 시 단기 해시만 남깁니다(평문 이메일·user_id 미저장).
  if (trialHmac) {
    const trialHashExpiresAt = new Date(Date.now() + TRIAL_HASH_RETENTION_MS).toISOString();
    q.upsertTrialRedemptionHash.run(trialHmac, now, trialHashExpiresAt);
  }
  // 이벤트 로그에 이메일 원문을 넣지 않습니다 (CMP-R11: 중복 보관·노출 최소화).
  logEvent("application_received", user ? user.id : null, {
    application_id: application.id,
    source,
  });
  // 무료체험 신청: 신청 시점부터 168시간 동안 유료회원과 동일하게 이용할 수 있습니다.
  sendJson(res, 201, {
    application: { id: application.id, createdAt: application.created_at },
    trial: { startedAt: now, endsAt: trialEndsAt, hours: 168 },
    user: toPublicUser(q.userById.get(user.id)),
  });
}

// ---------------------------------------------------------------------------
// 닉네임 중복조회 (가입 화면)
// ---------------------------------------------------------------------------
function handleCheckNickname(req, res, body) {
  const nicknameResult = validateNicknameInput(body.nickname);
  const nickname = nicknameResult.nickname;
  const existing = q.userByNickname.get(nicknameHashOf(nickname), encryptNickname(nickname), nickname);
  const taken = !!existing;
  sendJson(res, 200, {
    available: !taken,
    taken,
    nickname,
    message: taken ? "현재 사용중인 닉네임입니다." : "사용 가능한 닉네임입니다.",
  });
}

// ---------------------------------------------------------------------------
// 마스터 전용: 회원 목록 조회 및 멤버십 기간 시간 단위 조정
// ---------------------------------------------------------------------------
function requireMaster(req) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  if (!isMasterUser(user)) throw new HttpError(403, "마스터 계정만 이용할 수 있습니다.");
  return user;
}

function handleMasterMembers(req, res) {
  requireMaster(req);
  const rows = db.prepare("SELECT * FROM users ORDER BY created_at ASC, id ASC").all();
  const members = rows.map((row) => {
    const pub = toPublicUser(row);
    return {
      ...pub,
      // 마스터 전용: 닉네임과 이메일을 평문으로 확인할 수 있습니다. (비밀번호 원문은 저장되지 않으므로 제공하지 않습니다.)
      email: readEmail(row),
      nickname: readNickname(row),
      role: isMasterUser(row) ? "master" : "user",
      withdrawn: !!row.withdrawn_at,
      createdAt: row.created_at,
      trialStartedAt: row.trial_started_at || null,
    };
  });
  sendJson(res, 200, { members });
}

function handleMasterResetPassword(req, res, userId, body) {
  const master = requireMaster(req);
  const target = q.userById.get(userId);
  if (!target) throw new HttpError(404, "찾을 수 없는 회원입니다.");
  if (isMasterUser(target)) throw new HttpError(400, "마스터 계정의 비밀번호는 리셋할 수 없습니다.");
  if (target.withdrawn_at) throw new HttpError(400, "탈퇴한 계정의 비밀번호는 리셋할 수 없습니다.");
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (newPassword.length < 6 || newPassword.length > 1024) {
    throw new HttpError(400, "새 비밀번호는 6자 이상으로 입력해 주세요.");
  }
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(newPassword), userId);
  // 보안을 위해 해당 회원의 기존 세션을 모두 무효화합니다.
  q.deleteSessionsForUser.run(userId);
  loginAttempts.delete(loginKey("*", readEmail(target) || ""));
  logEvent("master_password_reset", target.id, { by: master.id });
  sendJson(res, 200, { ok: true, message: "비밀번호가 리셋됐습니다. 해당 계정의 기존 로그인은 모두 해제됐습니다." });
}

function handleMasterUpdateMembership(req, res, userId, body) {
  requireMaster(req);
  const target = q.userById.get(userId);
  if (!target) throw new HttpError(404, "찾을 수 없는 회원입니다.");
  if (isMasterUser(target)) throw new HttpError(400, "마스터 계정의 멤버십은 조정할 수 없습니다.");

  // 시간 단위 조정: {hours: number} = 지금부터 N시간 뒤까지, 또는 {endsAt: ISO} 직접 지정, {status:'free'|'trial'|'paid', paidHours?}
  let status = body.status;
  let endsAt = null;
  if (body.endsAt) {
    const parsed = new Date(body.endsAt);
    if (isNaN(parsed.getTime())) throw new HttpError(400, "멤버십 종료 시각이 올바르지 않습니다.");
    endsAt = parsed.toISOString();
  } else if (typeof body.hours === "number") {
    if (!Number.isFinite(body.hours) || body.hours < 0 || body.hours > 24 * 366 * 5) {
      throw new HttpError(400, "조정할 시간은 0~43800시간 사이로 입력해 주세요.");
    }
    endsAt = new Date(Date.now() + body.hours * 60 * 60 * 1000).toISOString();
  } else if (typeof body.paidHours === "number") {
    if (!Number.isFinite(body.paidHours) || body.paidHours < 0) throw new HttpError(400, "유료 기간이 올바르지 않습니다.");
    status = MEMBERSHIP_PAID;
    endsAt = new Date(Date.now() + body.paidHours * 60 * 60 * 1000).toISOString();
  }
  if (!status && endsAt) status = MEMBERSHIP_TRIAL;
  if (status !== MEMBERSHIP_FREE && status !== MEMBERSHIP_TRIAL && status !== MEMBERSHIP_PAID) {
    throw new HttpError(400, "멤버십 상태는 free, trial, paid 중 하나여야 합니다.");
  }
  if (status === MEMBERSHIP_FREE) {
    db.prepare("UPDATE users SET membership_status = 'free', trial_ends_at = NULL, paid_until = NULL WHERE id = ?").run(userId);
  } else if (status === MEMBERSHIP_PAID) {
    if (!endsAt) throw new HttpError(400, "유료회원으로 설정하려면 paidHours 또는 endsAt이 필요합니다.");
    db.prepare("UPDATE users SET membership_status = 'paid', paid_until = ? WHERE id = ?").run(endsAt, userId);
  } else {
    if (!endsAt) endsAt = new Date(Date.now() + TRIAL_DURATION_MS).toISOString();
    db.prepare("UPDATE users SET membership_status = 'trial', trial_started_at = COALESCE(trial_started_at, ?), trial_ends_at = ? WHERE id = ?")
      .run(nowIso(), endsAt, userId);
  }
  logEvent("master_membership_updated", target.id, { by: "master", status, endsAt });
  sendJson(res, 200, { user: toPublicUser(q.userById.get(userId)) });
}

// ---------------------------------------------------------------------------
// 페이지네이션 헬퍼 (2027-01-02 PR #7): limit 기본값·최대값 캡, offset 보정
// 잘못된 값(숫자가 아님)은 기본값으로, 범위를 벗어난 값은 경계값으로 보정합니다.
// ---------------------------------------------------------------------------
function parsePagination(searchParams, options) {
  const opts = options || {};
  const defaultLimit = opts.defaultLimit || 50;
  const maxLimit = opts.maxLimit || 200;
  let limit = defaultLimit;
  let offset = 0;
  const rawLimit = searchParams ? searchParams.get("limit") : null;
  if (rawLimit !== null && String(rawLimit).trim() !== "") {
    const n = Number(rawLimit);
    if (Number.isFinite(n)) limit = Math.min(maxLimit, Math.max(1, Math.floor(n)));
  }
  const rawOffset = searchParams ? searchParams.get("offset") : null;
  if (rawOffset !== null && String(rawOffset).trim() !== "") {
    const n = Number(rawOffset);
    if (Number.isFinite(n)) offset = Math.max(0, Math.floor(n));
  }
  return { limit, offset };
}

// ---------------------------------------------------------------------------
// 논총 수록 후보 조회 (마스터 전용, 2027-01-01 PR #6 / 페이지네이션 2027-01-02 PR #7)
// CMP-R05·SPEC("논총 제외는 nontong_consent=false 글 필터"): 논총 2차활용 동의자 글만 서버 쿼리
// (q.anthologyCandidates)에서 강제로 선별합니다. 필터는 요청 시점의 DB 상태를 그대로 읽으므로
// 동의 철회·재동의, 운영자 숨김, 탈퇴가 다음 조회에 바로 반영됩니다.
// 논총 발행(PDF/ePub 제작·편집) 자체는 아직 구현 전이며, 이 API는 발행 전 후보 목록 조회만 합니다.
// 응답에는 작성자 이메일을 넣지 않고 닉네임·동의 시각까지만 내려줍니다.
// 페이지네이션: limit(기본 50·최대 200)·offset. 기존 호출은 candidates만 읽으므로 하위 호환됩니다.
// 참고: 동의 철회 이력(nontong_consented_at을 NULL로 지우는 현행) 보관 여부는 법무/PM 확정 전이라
// 스키마를 바꾸지 않고 주석으로만 남깁니다.
// ---------------------------------------------------------------------------
function listAnthologyCandidates(limit, offset) {
  return q.anthologyCandidates.all(limit, offset).map((row) => ({
    postId: row.id,
    agendaKey: row.agenda_key,
    agendaTitle: (AGENDAS_BY_KEY.get(row.agenda_key) || {}).title || null,
    body: row.body,
    authorNickname: decryptField(row.author_nickname_enc) || row.author_nickname || "알 수 없음",
    createdAt: row.created_at,
    nontongConsentedAt: row.nontong_consented_at || null,
  }));
}

function handleMasterAnthologyCandidates(req, res, searchParams) {
  const master = requireMaster(req);
  const { limit, offset } = parsePagination(searchParams, { defaultLimit: 50, maxLimit: 200 });
  const total = q.anthologyCandidatesCount.get().c;
  const candidates = listAnthologyCandidates(limit, offset);
  // 누가 언제 후보 목록을 열람했는지 이벤트 로그에 남깁니다(개인정보·글 본문은 넣지 않고 건수만).
  logEvent("anthology_candidates_viewed", master.id, { count: candidates.length, total, limit, offset });
  sendJson(res, 200, { candidates, total, limit, offset, hasMore: offset + candidates.length < total });
}

// ---------------------------------------------------------------------------
// 신고·모더레이션 관리자 API (마스터 전용, 2027-01-02 PR #7)
// - 상태값은 SPEC의 reports.status 값(received/hidden/dismissed)을 그대로 씁니다.
//   received(접수) → hidden(임시조치=숨김) → dismissed(복원·기각 후 종결)
// - 같은 대상(target_type+target_id)의 신고는 하나의 사건으로 묶어 같은 상태끼리 일괄 전이합니다(런북 §1.5·§4.1).
// - 모든 열람·상태 변경은 events에 감사 로그로 남기며, 글 본문·이메일·신고자 식별정보는 넣지 않습니다.
// - 신고자 id/닉네임/이메일은 응답에도 넣지 않습니다(불필요한 개인정보 제외).
// - 영구 삭제 확정(행 삭제·본문 비움)은 되돌릴 수 없어 API로 제공하지 않고 런북 §4.3 수동 절차로 남깁니다.
// ---------------------------------------------------------------------------
const REPORT_STATUSES = ["received", "hidden", "dismissed"];
const REPORT_ACTIONS = ["hide", "dismiss", "restore"];
const REPORT_ACTION_TRANSITION = {
  hide: { from: "received", to: "hidden" },
  dismiss: { from: "received", to: "dismissed" },
  restore: { from: "hidden", to: "dismissed" },
};
const REPORT_LIST_LIMIT_DEFAULT = 50;
const REPORT_LIST_LIMIT_MAX = 200;

function parseReportListQuery(searchParams) {
  let status = "";
  if (searchParams && searchParams.get("status") !== null) {
    status = String(searchParams.get("status")).trim();
    if (status && !REPORT_STATUSES.includes(status)) {
      throw new HttpError(400, "신고 상태 필터가 올바르지 않습니다.");
    }
  }
  let reason = "";
  if (searchParams && searchParams.get("reason") !== null) {
    reason = String(searchParams.get("reason")).trim();
    if (reason.length > 500) {
      throw new HttpError(400, "신고 사유 필터가 올바르지 않습니다.");
    }
  }
  const { limit, offset } = parsePagination(searchParams, {
    defaultLimit: REPORT_LIST_LIMIT_DEFAULT,
    maxLimit: REPORT_LIST_LIMIT_MAX,
  });
  return { status, reason, limit, offset };
}

function adminAuthorNickname(plain, enc, withdrawnAt) {
  if (withdrawnAt) return WITHDRAWN_DISPLAY_NAME;
  return decryptField(enc) || plain || "알 수 없음";
}

function reportRowToAdminItem(row) {
  let target;
  if (row.target_type === "post") {
    const exists = !!row.post_id;
    const agendaKey = exists ? row.post_agenda_key || null : null;
    target = {
      type: "post",
      id: row.target_id,
      exists,
      hidden: exists ? !!row.post_hidden_at : false,
      hiddenBy: exists ? row.post_hidden_by || null : null,
      body: exists ? row.post_body : null,
      authorNickname: exists
        ? adminAuthorNickname(row.post_author_nickname, row.post_author_nickname_enc, row.post_author_withdrawn_at)
        : null,
      agendaKey,
      agendaTitle: agendaKey ? (AGENDAS_BY_KEY.get(agendaKey) || {}).title || null : null,
      postId: null,
      parentHidden: false,
      createdAt: exists ? row.post_created_at : null,
    };
  } else {
    const exists = !!row.reply_id;
    const agendaKey = exists ? row.reply_parent_agenda_key || null : null;
    const hidden = exists ? !!row.reply_hidden_at : false;
    target = {
      type: "reply",
      id: row.target_id,
      exists,
      hidden,
      // replies에는 hidden_by 컬럼이 없고, hidden_at은 관리자 숨김 API만 기록합니다.
      hiddenBy: hidden ? "admin" : null,
      body: exists ? row.reply_body : null,
      authorNickname: exists
        ? adminAuthorNickname(row.reply_author_nickname, row.reply_author_nickname_enc, row.reply_author_withdrawn_at)
        : null,
      agendaKey,
      agendaTitle: agendaKey ? (AGENDAS_BY_KEY.get(agendaKey) || {}).title || null : null,
      postId: exists ? row.reply_post_id || null : null,
      parentHidden: exists ? !!row.reply_parent_hidden_at : false,
      createdAt: exists ? row.reply_created_at : null,
    };
  }
  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    target,
  };
}

const REPORT_ADMIN_SELECT_SQL = `
  SELECT r.id, r.target_type, r.target_id, r.reason, r.status, r.created_at,
         p.id AS post_id, p.agenda_key AS post_agenda_key, p.body AS post_body,
         p.hidden_at AS post_hidden_at, p.hidden_by AS post_hidden_by, p.created_at AS post_created_at,
         pu.nickname AS post_author_nickname, pu.nickname_enc AS post_author_nickname_enc, pu.withdrawn_at AS post_author_withdrawn_at,
         rp.id AS reply_id, rp.post_id AS reply_post_id, rp.body AS reply_body,
         rp.hidden_at AS reply_hidden_at, rp.created_at AS reply_created_at,
         ru.nickname AS reply_author_nickname, ru.nickname_enc AS reply_author_nickname_enc, ru.withdrawn_at AS reply_author_withdrawn_at,
         pp.hidden_at AS reply_parent_hidden_at, pp.agenda_key AS reply_parent_agenda_key
  FROM reports r
  LEFT JOIN posts p ON r.target_type = 'post' AND p.id = r.target_id
  LEFT JOIN users pu ON pu.id = p.user_id
  LEFT JOIN replies rp ON r.target_type = 'reply' AND rp.id = r.target_id
  LEFT JOIN users ru ON ru.id = rp.user_id
  LEFT JOIN posts pp ON rp.post_id = pp.id
`;

function handleMasterReports(req, res, searchParams) {
  const master = requireMaster(req);
  const { status, reason, limit, offset } = parseReportListQuery(searchParams);
  const where = ["1 = 1"];
  const params = [];
  if (status) {
    where.push("r.status = ?");
    params.push(status);
  }
  if (reason) {
    where.push("r.reason = ?");
    params.push(reason);
  }
  const whereSql = where.join(" AND ");
  const total = db.prepare(`SELECT COUNT(*) AS c FROM reports r WHERE ${whereSql}`).get(...params).c;
  const rows = db
    .prepare(`${REPORT_ADMIN_SELECT_SQL} WHERE ${whereSql} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  const reports = rows.map(reportRowToAdminItem);
  // 열람 감사 로그: 누가 언제 어떤 필터로 몇 건을 봤는지만 남깁니다(본문·이메일·필터 원문 텍스트 없음).
  logEvent("master_reports_viewed", master.id, {
    count: reports.length,
    total,
    limit,
    offset,
    status_filter: status || null,
    reason_filtered: !!reason,
  });
  sendJson(res, 200, { reports, total, limit, offset, hasMore: offset + reports.length < total });
}

function handleMasterReportAction(req, res, reportId, body) {
  const master = requireMaster(req);
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!REPORT_ACTIONS.includes(action)) {
    throw new HttpError(400, "조치 값이 올바르지 않습니다. (hide, dismiss, restore)");
  }
  const report = db.prepare("SELECT * FROM reports WHERE id = ?").get(reportId);
  if (!report) throw new HttpError(404, "찾을 수 없는 신고입니다.");
  const rule = REPORT_ACTION_TRANSITION[action];
  if (report.status !== rule.from) {
    throw new HttpError(
      409,
      action === "restore"
        ? "임시조치(숨김) 상태의 신고만 복원할 수 있습니다."
        : "접수 상태의 신고만 처리할 수 있습니다."
    );
  }

  // 대상 존재·상태 확인 (상태 변경 전에 검증)
  if (report.target_type === "post") {
    const post = q.postById.get(report.target_id) || null;
    if (!post) throw new HttpError(409, "신고 대상 글을 찾을 수 없어 처리할 수 없습니다.");
    if (post.hidden_by === "withdraw_destroy") {
      throw new HttpError(409, "탈퇴로 파기된 글은 숨김·복원 대상이 아닙니다.");
    }
    if (action === "restore" && !post.hidden_at) {
      throw new HttpError(409, "이미 숨김이 해제된 글입니다.");
    }
  } else if (report.target_type === "reply") {
    const reply = q.replyWithPostAgenda.get(report.target_id) || null;
    if (!reply) throw new HttpError(409, "신고 대상 대댓글을 찾을 수 없어 처리할 수 없습니다.");
    if (action === "restore" && !reply.hidden_at) {
      throw new HttpError(409, "이미 숨김이 해제된 대댓글입니다.");
    }
  } else {
    throw new HttpError(400, "신고 대상 종류가 올바르지 않습니다.");
  }

  const now = nowIso();
  let affected = 0;
  db.exec("BEGIN");
  try {
    if (action === "hide") {
      if (report.target_type === "post") q.hidePost.run(now, report.target_id);
      else q.hideReply.run(now, report.target_id);
    } else if (action === "restore") {
      if (report.target_type === "post") {
        db.prepare("UPDATE posts SET hidden_at = NULL, hidden_by = NULL WHERE id = ?").run(report.target_id);
      } else {
        db.prepare("UPDATE replies SET hidden_at = NULL WHERE id = ?").run(report.target_id);
      }
    }
    // 같은 대상의 신고는 하나의 사건으로 묶어 같은 상태끼리 일괄 전이합니다 (런북 §1.5·§4.1).
    const updated = db
      .prepare("UPDATE reports SET status = ? WHERE target_type = ? AND target_id = ? AND status = ?")
      .run(rule.to, report.target_type, report.target_id, rule.from);
    affected = updated.changes || 0;
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // 무시
    }
    throw err;
  }

  const targetAfter =
    report.target_type === "post"
      ? q.postById.get(report.target_id)
      : q.replyWithPostAgenda.get(report.target_id);
  const targetHiddenAfter = !!(targetAfter && targetAfter.hidden_at);
  // 상태 변경 감사 로그: 행위자(master)와 전이 결과만 남기고 본문·이메일은 넣지 않습니다.
  logEvent("master_report_action", master.id, {
    report_id: report.id,
    action,
    target_type: report.target_type,
    target_id: report.target_id,
    from_status: rule.from,
    to_status: rule.to,
    affected_reports: affected,
  });
  sendJson(res, 200, {
    ok: true,
    action,
    report: { id: report.id, status: rule.to },
    target: { type: report.target_type, id: report.target_id, hidden: targetHiddenAfter },
    affectedReports: affected,
  });
}

// ---------------------------------------------------------------------------
// Phase T 핵심 지표 집계 (마스터 전용, 2027-01-02 PR #7)
// 기존 events에 이미 기록되는 이벤트를 중복 기록하지 않고 그대로 재집계합니다.
// - agenda_post      : reflection_created(사색 글) + reply_created(대댓글) — 기존 이벤트 재집계
// - preorder_interest: application_received(무료체험 신청 = 유료 전환 관심의 실제 신호) — 기존 이벤트 재집계
// - revisit          : PR #7에서 새로 기록(가입 후 7일 안, 가입일과 다른 날(KST) 첫 재방문, 사용자당 1회)
// - signup / withdrawal : 기존 signup·user_withdrawn 이벤트 재집계
// 개인정보 최소화: 사용자 id·이메일·IP·본문은 응답에 넣지 않고 건수만 계산합니다.
// 주의: 탈퇴 시 withdrawUser가 해당 사용자의 events.user_id를 NULL로 익명화하므로 distinct users는 탈퇴자를 제외합니다.
// ---------------------------------------------------------------------------
function parseMetricsDays(searchParams) {
  const raw = searchParams ? searchParams.get("days") : null;
  let days = 28; // Phase T 4주 시험 기본 창
  if (raw !== null && String(raw).trim() !== "") {
    const n = Number(raw);
    if (Number.isFinite(n)) days = Math.min(365, Math.max(1, Math.floor(n)));
  }
  return days;
}

function handleMasterMetrics(req, res, searchParams) {
  const master = requireMaster(req);
  const days = parseMetricsDays(searchParams);
  const until = nowIso();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const countByType = db.prepare(
    "SELECT COUNT(*) AS c, COUNT(DISTINCT user_id) AS u FROM events WHERE type = ? AND created_at >= ?"
  );
  const signup = countByType.get("signup", since);
  const reflections = countByType.get("reflection_created", since);
  const replies = countByType.get("reply_created", since);
  const revisit = countByType.get("revisit", since);
  const applications = countByType.get("application_received", since);
  const withdrawals = countByType.get("user_withdrawn", since);
  const agendaAuthors = db
    .prepare(
      "SELECT COUNT(DISTINCT user_id) AS u FROM events WHERE type IN ('reflection_created', 'reply_created') AND created_at >= ?"
    )
    .get(since).u;
  const activeUsers = db
    .prepare("SELECT COUNT(DISTINCT user_id) AS u FROM events WHERE created_at >= ? AND user_id IS NOT NULL")
    .get(since).u;
  logEvent("master_metrics_viewed", master.id, { days });
  sendJson(res, 200, {
    window: { days, since, until },
    signup: { events: signup.c, users: signup.u },
    agenda_post: {
      total: reflections.c + replies.c,
      reflections: reflections.c,
      replies: replies.c,
      authors: agendaAuthors,
    },
    revisit: { events: revisit.c, users: revisit.u },
    preorder_interest: { applications: applications.c },
    withdrawal: { events: withdrawals.c },
    active_users: activeUsers,
  });
}

// ---------------------------------------------------------------------------
// 사용자 어젠다 제안: 로그인 회원이 제안하고, 마스터가 승인하면 어젠다 목록에 게시됩니다.
// ---------------------------------------------------------------------------
function proposalToPublic(row, proposer) {
  return {
    id: row.id,
    title: row.title,
    question: row.question,
    context: row.context || "",
    restriction: row.restriction || null,
    status: row.status,
    rejectReason: row.reject_reason || null,
    agendaKey: row.agenda_key || null,
    proposerId: row.proposer_id,
    proposerNickname: proposer ? readNickname(proposer) : null,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at || null,
  };
}

function handleCreateAgendaProposal(req, res, body) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const context = typeof body.context === "string" ? body.context.trim().slice(0, 500) : "";
  const restrictionRaw = typeof body.restriction === "string" ? body.restriction.trim() : "";
  if (!title || title.length > 120) throw new HttpError(400, "제안은 1~120자로 입력해 주세요.");
  if (!question || question.length > 2000) throw new HttpError(400, "발제질문은 1~2,000자로 입력해 주세요.");
  let restriction = null;
  if (restrictionRaw === "adult") restriction = "adult";
  else if (restrictionRaw && restrictionRaw !== "all") throw new HttpError(400, "연령 제한 값이 올바르지 않습니다.");
  const id = uid();
  const now = nowIso();
  db.prepare(
    `INSERT INTO agenda_proposals (id, proposer_id, title, question, context, restriction, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(id, user.id, title, question, context || null, restriction, now);
  logEvent("agenda_proposal_created", user.id, { proposal_id: id });
  const row = db.prepare("SELECT * FROM agenda_proposals WHERE id = ?").get(id);
  sendJson(res, 201, { proposal: proposalToPublic(row, user), message: "어젠다 제안이 접수됐습니다. 운영진 검토 후 게시됩니다." });
}

function handleMyAgendaProposals(req, res) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  const rows = db.prepare("SELECT * FROM agenda_proposals WHERE proposer_id = ? ORDER BY created_at DESC").all(user.id);
  sendJson(res, 200, { proposals: rows.map((r) => proposalToPublic(r, user)) });
}

function handleMasterProposals(req, res) {
  requireMaster(req);
  const rows = db.prepare("SELECT * FROM agenda_proposals ORDER BY created_at DESC").all();
  const proposals = rows.map((row) => proposalToPublic(row, q.userById.get(row.proposer_id)));
  sendJson(res, 200, { proposals });
}

function handleMasterReviewProposal(req, res, proposalId, body) {
  const master = requireMaster(req);
  const action = typeof body.action === "string" ? body.action : "";
  if (action !== "approve" && action !== "reject") throw new HttpError(400, "승인 또는 거절을 선택해 주세요.");
  const row = db.prepare("SELECT * FROM agenda_proposals WHERE id = ?").get(proposalId);
  if (!row) throw new HttpError(404, "찾을 수 없는 제안입니다.");
  if (row.status !== "pending") throw new HttpError(400, "이미 처리된 제안입니다.");
  const now = nowIso();
  if (action === "reject") {
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    db.prepare("UPDATE agenda_proposals SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?")
      .run(reason || "운영진 검토 결과 게시되지 않았습니다.", master.id, now, proposalId);
    logEvent("agenda_proposal_rejected", row.proposer_id, { proposal_id: proposalId });
    sendJson(res, 200, { proposal: proposalToPublic(db.prepare("SELECT * FROM agenda_proposals WHERE id = ?").get(proposalId), q.userById.get(row.proposer_id)) });
    return;
  }
  const baseKey = `user-${proposalId.slice(0, 8)}`;
  let agendaKey = baseKey;
  let suffix = 2;
  while (AGENDAS_BY_KEY.has(agendaKey)) { agendaKey = `${baseKey}-${suffix}`; suffix += 1; }
  const agenda = {
    key: agendaKey,
    title: row.title,
    question: row.question,
    restriction: row.restriction || undefined,
    minAge: row.restriction === "adult" ? ADULT_AGE : MIN_SIGNUP_AGE,
    context: row.context || "",
  };
  AGENDAS.push(agenda);
  AGENDAS_BY_KEY.set(agendaKey, agenda);
  db.prepare("UPDATE agenda_proposals SET status = 'approved', agenda_key = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?")
    .run(agendaKey, master.id, now, proposalId);
  logEvent("agenda_proposal_approved", row.proposer_id, { proposal_id: proposalId, agenda_key: agendaKey });
  sendJson(res, 200, { proposal: proposalToPublic(db.prepare("SELECT * FROM agenda_proposals WHERE id = ?").get(proposalId), q.userById.get(row.proposer_id)), agenda: publicAgenda(agenda) });
}

function handleAdminHidePost(req, res, postId) {
  if (!ADMIN_TOKEN) {
    throw new HttpError(503, "관리자 토큰이 설정되지 않았습니다.");
  }
  const token = req.headers["x-admin-token"];
  if (typeof token !== "string" || !safeEqualString(token, ADMIN_TOKEN)) {
    throw new HttpError(401, "관리자 권한이 없습니다.");
  }

  const post = q.postById.get(postId);
  if (!post) {
    throw new HttpError(404, "찾을 수 없는 게시글입니다.");
  }

  q.hidePost.run(nowIso(), postId);
  logEvent("admin_post_hidden", null, { post_id: postId, agenda_key: post.agenda_key });
  sendJson(res, 200, { post: { id: postId, hidden: true } });
}

function handleAdminHideReply(req, res, replyId) {
  if (!ADMIN_TOKEN) {
    throw new HttpError(503, "관리자 토큰이 설정되지 않았습니다.");
  }
  const token = req.headers["x-admin-token"];
  if (typeof token !== "string" || !safeEqualString(token, ADMIN_TOKEN)) {
    throw new HttpError(401, "관리자 권한이 없습니다.");
  }

  const reply = q.replyWithPostAgenda.get(replyId);
  if (!reply) {
    throw new HttpError(404, "찾을 수 없는 대댓글입니다.");
  }

  q.hideReply.run(nowIso(), replyId);
  logEvent("admin_reply_hidden", null, { reply_id: replyId, post_id: reply.post_id });
  sendJson(res, 200, { reply: { id: replyId, hidden: true } });
}

// ---------------------------------------------------------------------------
// 회원 탈퇴 (CMP-R02 해소) — PM 결정 2026-12-10:
// - 탈퇴 전 본인 게시물/대댓글 목록을 보여주고, 파기할 항목을 선택받습니다.
// - 선택하지 않은 글은 보존하되 작성자를 익명("탈퇴한 회원")으로 표시합니다.
// - 계정 정보(이메일·닉네임·비밀번호 해시·생년월일·논총 동의)는 익명값으로 덮고 세션을 전부 삭제합니다.
// ---------------------------------------------------------------------------
function handleMyPostsForWithdrawal(req, res) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }
  const posts = q.ownPostsForWithdrawal.all(user.id).map((p) => ({
    id: p.id,
    agendaKey: p.agenda_key,
    body: p.body,
    createdAt: p.created_at,
  }));
  const replies = q.ownRepliesForWithdrawal.all(user.id).map((r) => ({
    id: r.id,
    postId: r.post_id,
    body: r.body,
    createdAt: r.created_at,
  }));
  sendJson(res, 200, { posts, replies });
}

// MY: 본인이 대댓글을 단 아젠다 목록. 아젠다별로 본인 댓글과 그 댓글에 달린 대댓글 수를 묶어 반환합니다.
function handleMyCommentedAgendas(req, res) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  const rows = db.prepare(
    `SELECT p.agenda_key AS agenda_key, p.id AS post_id, p.body AS post_body,
            r.id AS reply_id, r.body AS reply_body, r.created_at AS reply_created_at,
            (SELECT COUNT(*) FROM replies rr WHERE rr.post_id = p.id AND rr.hidden_at IS NULL) AS reply_count
     FROM replies r JOIN posts p ON p.id = r.post_id
     WHERE r.user_id = ? AND r.hidden_at IS NULL AND p.hidden_at IS NULL
     ORDER BY p.agenda_key ASC, p.created_at ASC, r.created_at ASC`
  ).all(user.id);
  const byAgenda = new Map();
  for (const row of rows) {
    const agenda = AGENDAS_BY_KEY.get(row.agenda_key);
    if (!agenda) continue;
    if (!byAgenda.has(row.agenda_key)) {
      byAgenda.set(row.agenda_key, {
        agenda: publicAgenda(agenda),
        agendaKey: row.agenda_key,
        title: agenda.title,
        question: agenda.question,
        items: [],
        totalReplies: 0,
        totalReplyCount: 0,
      });
    }
    const group = byAgenda.get(row.agenda_key);
    group.items.push({
      postId: row.post_id,
      postBody: row.post_body,
      replyId: row.reply_id,
      replyBody: row.reply_body,
      replyCreatedAt: row.reply_created_at,
      replyCount: Number(row.reply_count || 0),
    });
    group.totalReplies += 1;
  }
  for (const group of byAgenda.values()) group.totalReplyCount = group.totalReplies;
  sendJson(res, 200, { agendas: Array.from(byAgenda.values()) });
}

function handleWithdraw(req, res, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }

  // 비밀번호로 본인 확인 (세션 탈취 시 제3자 탈퇴 방지).
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || !verifyPassword(password, user.password_hash)) {
    throw new HttpError(401, "탈퇴하려면 현재 비밀번호를 올바르게 입력해 주세요.");
  }

  // 파기 선택: {destroyPostIds?: string[], destroyReplyIds?: string[]}
  // 없으면 아무 글도 파기하지 않습니다. 본인 글만 삭제되므로 타인 글 ID는 무시됩니다.
  function parseIdList(value) {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      throw new HttpError(400, "탈퇴 본문 형식이 올바르지 않습니다.");
    }
    const out = [];
    for (const v of value) {
      if (typeof v !== "string" || !v.trim()) {
        throw new HttpError(400, "탈퇴 본문 형식이 올바르지 않습니다.");
      }
      out.push(v.trim());
      if (out.length > MAX_DESTROY_PER_WITHDRAW) {
        throw new HttpError(400, "한 번에 파기할 수 있는 글 수가 너무 많습니다.");
      }
    }
    return out;
  }
  const destroyPostIds = parseIdList(body.destroyPostIds);
  const destroyReplyIds = parseIdList(body.destroyReplyIds);

  const now = nowIso();
  let destroyedPosts = 0;
  let destroyedReplies = 0;
  db.exec("BEGIN");
  try {
    for (const id of destroyReplyIds) {
      const r = q.deleteReply.run(id, user.id);
      if (r.changes > 0) destroyedReplies += 1;
    }
    for (const id of destroyPostIds) {
      // 소유권 확인 후에만 파기합니다. 본인 글의 대댓글 중 본인 댓글은 함께 지웁니다.
      // 타인이 남긴 대댓글은 삭제하지 않고 보존합니다. 타인 댓글이 남은 글은 행을 지우면 FK에 걸리므로
      // 본문을 비우고 숨김 처리해 서비스에서 제거하면서 댓글 행은 보존합니다. (ADV-001-02)
      const owned = db
        .prepare("SELECT id FROM posts WHERE id = ? AND user_id = ?")
        .get(id, user.id);
      if (!owned) continue;
      const ownRepliesOfPost = db
        .prepare("DELETE FROM replies WHERE post_id = ? AND user_id = ?")
        .run(id, user.id);
      const othersLeft = db
        .prepare("SELECT COUNT(*) AS c FROM replies WHERE post_id = ?")
        .get(id).c;
      let p;
      if (othersLeft > 0) {
        p = q.withdrawDestroyPost.run(now, id, user.id);
      } else {
        p = q.deletePost.run(id, user.id);
      }
      if (p.changes > 0) {
        destroyedPosts += 1;
        destroyedReplies += ownRepliesOfPost.changes;
      }
    }
    // B안(2026-12-24): 무료체험 이력이 있는 계정은 이메일을 익명화하기 전에 단기 해시를 남깁니다.
    // 이미 해시 행이 있으면 삭제하지 않고 보관 기간을 갱신하며, 계정과의 연결(user_id)은 두지 않습니다.
    // (이 테이블 도입 전에 체험을 시작한 레거시 계정도 탈퇴 시점에 해시가 기록되어 재가입 우회를 막습니다.)
    if (user.trial_started_at) {
      const trialEmail = readEmail(user);
      const trialHmac = trialEmail ? trialEmailHashOf(trialEmail) : null;
      if (trialHmac) {
        const trialHashExpiresAt = new Date(Date.now() + TRIAL_HASH_RETENTION_MS).toISOString();
        q.upsertTrialRedemptionHash.run(trialHmac, now, trialHashExpiresAt);
      }
    }
    // 탈퇴 후 잔존 식별정보 익명화 (ADV-001-04): 신청 이메일·신고자 연결·닉네임 이력·이벤트의 옛 닉네임을 지웁니다.
    // 보존되는 글·대댓글 본문은 유지하되 작성자 연결은 users.withdrawn_at으로 익명 표시됩니다.
    db.prepare("UPDATE applications SET email = ?, email_enc = ?, email_hash = NULL, user_id = NULL WHERE user_id = ?")
      .run(encryptEmail(`withdrawn-${user.id}@withdrawn.invalid`), encryptEmail(`withdrawn-${user.id}@withdrawn.invalid`), user.id);
    db.prepare("UPDATE reports SET reporter_id = NULL, reason = '' WHERE reporter_id = ?")
      .run(user.id);
    // 어젠다 제안도 신청·신고·이벤트와 같이 제안자 연결을 NULL로 익명화합니다. (인스팅트 #1312 비차단 메모, PR #4)
    db.prepare("UPDATE agenda_proposals SET proposer_id = NULL WHERE proposer_id = ?").run(user.id);
    db.prepare("DELETE FROM email_verifications WHERE user_id = ?").run(user.id);
    db.prepare("DELETE FROM nickname_history WHERE user_id = ?").run(user.id);
    db.prepare("UPDATE events SET user_id = NULL, detail = NULL WHERE user_id = ?").run(user.id);
    q.deleteSessionsForUser.run(user.id);
    // 보존되는 글·대댓글은 작성자 표시가 익명이 되도록 닉네임을 변경하고, 이메일·비밀번호는 로그인 불가능한 값으로 덮습니다.
    // 닉네임 UNIQUE 충돌을 피하기 위해 탈퇴 닉네임은 계정별로 유일하게 만듭니다. (ADV-001-01)
    const withdrawnEmail = `withdrawn-${user.id}@withdrawn.invalid`;
    const withdrawnNickname = `${WITHDRAWN_DISPLAY_NAME}-${user.id.slice(0, 8)}`;
    q.withdrawUser.run(
      encryptEmail(withdrawnEmail),
      encryptEmail(withdrawnEmail),
      encryptNickname(withdrawnNickname),
      encryptNickname(withdrawnNickname),
      nicknameHashOf(withdrawnNickname),
      hashPassword(crypto.randomBytes(32).toString("hex")),
      now,
      user.id
    );
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // 무시
    }
    throw err;
  }

  logEvent("user_withdrawn", user.id, {
    destroyed_posts: destroyedPosts,
    destroyed_replies: destroyedReplies,
  });
  sendJson(res, 200, {
    ok: true,
    destroyedPosts,
    destroyedReplies,
    message: "탈퇴가 완료됐습니다. 선택하지 않은 글은 작성자 익명으로 보존됩니다.",
  }, { "Set-Cookie": expiredCookieHeader() });
}

// ---------------------------------------------------------------------------
// 생년월일 보정: 생년월일이 없는 기존 계정이 MY에서 직접 입력해 연령 제한을 해제할 수 있습니다. (SR-01)
// 이미 생년월일이 있는 계정은 변경하지 않습니다. (가입 시 확정값 보호)
// ---------------------------------------------------------------------------
function handleUpdateBirthDate(req, res, body) {
  const user = getSessionUser(req);
  if (!user) throw new HttpError(401, "로그인이 필요합니다.");
  if (user.birth_date) {
    throw new HttpError(400, "이미 생년월일이 등록되어 있습니다. 변경이 필요하면 관리자에게 문의해 주세요.");
  }
  let raw = "";
  if (typeof body.birthDate === "string" && body.birthDate.trim()) {
    raw = body.birthDate.trim();
  } else if (body.birthYear && body.birthMonth && body.birthDay) {
    raw = `${String(body.birthYear).trim()}-${String(body.birthMonth).trim().padStart(2, "0")}-${String(body.birthDay).trim().padStart(2, "0")}`;
  }
  if (!raw) throw new HttpError(400, "생년월일을 연·월·일로 입력해 주세요.");
  const parsed = parseBirthDate(raw);
  if (!parsed) throw new HttpError(400, "생년월일을 올바르게 입력해 주세요. (YYYY-MM-DD)");
  const age = ageOn(parsed);
  if (age < 0) throw new HttpError(400, "생년월일을 올바르게 입력해 주세요. (YYYY-MM-DD)");
  if (age < MIN_SIGNUP_AGE) throw new HttpError(403, "만 14세가 되는 생일부터 가입할 수 있습니다.");
  const birthDate = `${parsed.year}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
  db.prepare("UPDATE users SET birth_date = ? WHERE id = ? AND birth_date IS NULL").run(birthDate, user.id);
  logEvent("birth_date_completed", user.id, {});
  sendJson(res, 200, { user: toPublicUser(q.userById.get(user.id)) });
}

// ---------------------------------------------------------------------------
// 논총 2차활용 동의 철회/재동의 (CMP-R05) — 본인 동의 상태 변경
// ---------------------------------------------------------------------------
function handleUpdateNontongConsent(req, res, body) {
  const user = getSessionUser(req);
  if (!user) {
    throw new HttpError(401, "로그인이 필요합니다.");
  }
  if (typeof body.nontongConsent !== "boolean") {
    throw new HttpError(400, "논총 동의 값은 true 또는 false여야 합니다.");
  }
  // 본인 행만 갱신합니다.
  db.prepare(
    `UPDATE users SET nontong_consent = ?, nontong_consented_at = ? WHERE id = ?`
  ).run(body.nontongConsent ? 1 : 0, body.nontongConsent ? nowIso() : null, user.id);
  logEvent("nontong_consent_changed", user.id, { consent: body.nontongConsent });
  sendJson(res, 200, { user: toPublicUser(q.userById.get(user.id)) });
}

// ---------------------------------------------------------------------------
// 라우팅
// ---------------------------------------------------------------------------
function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function matchApiRoute(method, pathname) {
  // 명시적 경로
  const exact = {
    "/api/health": ["GET"],
    "/api/auth/register": ["POST"],
    "/api/auth/login": ["POST"],
    "/api/auth/logout": ["POST"],
    "/api/auth/me": ["GET"],
    "/api/auth/nickname/check": ["POST"],
    "/api/auth/password-reset/request": ["POST"],
    "/api/auth/password-reset/confirm": ["POST"],
    "/api/auth/verify-email/request": ["POST"],
    "/api/auth/verify-email/confirm": ["POST"],
    "/api/master/members": ["GET"],
    "/api/users/me/nickname": ["PATCH"],
    "/api/users/me/birth-date": ["PATCH"],
    "/api/users/me/nontong-consent": ["PATCH"],
    "/api/users/me/posts": ["GET"],
    "/api/users/me/commented-agendas": ["GET"],
    "/api/users/me/agenda-proposals": ["GET", "POST"],
    "/api/master/agenda-proposals": ["GET"],
    "/api/master/anthology/candidates": ["GET"],
    "/api/master/reports": ["GET"],
    "/api/master/metrics": ["GET"],
    "/api/users/me/withdraw": ["POST"],
    "/api/agendas": ["GET"],
    "/api/reports": ["POST"],
    "/api/applications": ["POST"],
  };
  if (exact[pathname]) {
    return { methods: exact[pathname], name: pathname, params: [] };
  }

  let m = pathname.match(/^\/api\/agendas\/([^/]+)\/reflections$/);
  if (m) return { methods: ["POST"], name: "createReflection", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/agendas\/([^/]+)$/);
  if (m) return { methods: ["GET"], name: "agendaDetail", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/posts\/([^/]+)\/replies$/);
  if (m) return { methods: ["POST"], name: "createReply", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/master\/agenda-proposals\/([^/]+)\/review$/);
  if (m) return { methods: ["POST"], name: "masterReviewProposal", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/master\/reports\/([^/]+)\/action$/);
  if (m) return { methods: ["POST"], name: "masterReportAction", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/master\/members\/([^/]+)\/membership$/);
  if (m) return { methods: ["PATCH"], name: "masterUpdateMembership", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/master\/members\/([^/]+)\/reset-password$/);
  if (m) return { methods: ["POST"], name: "masterResetPassword", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/admin\/posts\/([^/]+)\/hide$/);
  if (m) return { methods: ["PATCH"], name: "adminHidePost", params: [decodeSegment(m[1])] };

  m = pathname.match(/^\/api\/admin\/replies\/([^/]+)\/hide$/);
  if (m) return { methods: ["PATCH"], name: "adminHideReply", params: [decodeSegment(m[1])] };

  return null;
}

async function handleApi(req, res, pathname, searchParams) {
  const method = req.method || "GET";
  const route = matchApiRoute(method, pathname);
  if (!route) {
    throw new HttpError(404, "찾을 수 없는 경로입니다.");
  }
  if (!route.methods.includes(method)) {
    throw new HttpError(405, "허용되지 않은 메서드입니다.");
  }

  // 본문이 필요한 POST만 JSON으로 읽습니다 (로그아웃/관리자 숨김은 본문 불필요).
  // 닉네임 변경·논총 동의 변경(PATCH)도 본문이 필요하므로 PATCH를 포함합니다.
  const needsBody =
    (method === "POST" && route.name !== "/api/auth/logout") ||
    (method === "PATCH" &&
      (route.name === "/api/users/me/nickname" ||
        route.name === "/api/users/me/birth-date" ||
        route.name === "/api/users/me/nontong-consent" ||
        route.name === "masterUpdateMembership"));
  const body = needsBody ? await readJsonBody(req) : {};

  switch (route.name) {
    case "/api/health":
      sendJson(res, 200, { ok: true });
      return;
    case "/api/auth/register":
      await handleRegister(req, res, body);
      return;
    case "/api/auth/login":
      handleLogin(req, res, body);
      return;
    case "/api/auth/logout":
      handleLogout(req, res);
      return;
    case "/api/auth/me":
      handleMe(req, res);
      return;
    case "/api/auth/nickname/check":
      handleCheckNickname(req, res, body);
      return;
    case "/api/auth/password-reset/request":
      await handlePasswordResetRequest(req, res, body);
      return;
    case "/api/auth/password-reset/confirm":
      handlePasswordResetConfirm(req, res, body);
      return;
    case "/api/auth/verify-email/request":
      await handleEmailVerificationRequest(req, res, body);
      return;
    case "/api/auth/verify-email/confirm":
      handleEmailVerificationConfirm(req, res, body);
      return;
    case "/api/master/members":
      handleMasterMembers(req, res);
      return;
    case "masterUpdateMembership":
      handleMasterUpdateMembership(req, res, route.params[0], body);
      return;
    case "masterResetPassword":
      handleMasterResetPassword(req, res, route.params[0], body);
      return;
    case "/api/users/me/nickname":
      handleChangeNickname(req, res, body);
      return;
    case "/api/users/me/birth-date":
      handleUpdateBirthDate(req, res, body);
      return;
    case "/api/users/me/nontong-consent":
      handleUpdateNontongConsent(req, res, body);
      return;
    case "/api/users/me/posts":
      handleMyPostsForWithdrawal(req, res);
      return;
    case "/api/users/me/commented-agendas":
      handleMyCommentedAgendas(req, res);
      return;
    case "/api/users/me/agenda-proposals":
      if (method === "GET") handleMyAgendaProposals(req, res);
      else handleCreateAgendaProposal(req, res, body);
      return;
    case "/api/master/agenda-proposals":
      handleMasterProposals(req, res);
      return;
    case "/api/master/anthology/candidates":
      handleMasterAnthologyCandidates(req, res, searchParams);
      return;
    case "/api/master/reports":
      handleMasterReports(req, res, searchParams);
      return;
    case "masterReportAction":
      handleMasterReportAction(req, res, route.params[0], body);
      return;
    case "/api/master/metrics":
      handleMasterMetrics(req, res, searchParams);
      return;
    case "masterReviewProposal":
      handleMasterReviewProposal(req, res, route.params[0], body);
      return;
    case "/api/users/me/withdraw":
      handleWithdraw(req, res, body);
      return;
    case "/api/agendas":
      sendJson(res, 200, { agendas: AGENDAS.map(publicAgenda) });
      return;
    case "agendaDetail":
      handleAgendaDetail(req, res, route.params[0]);
      return;
    case "createReflection":
      handleCreateReflection(req, res, route.params[0], body);
      return;
    case "createReply":
      handleCreateReply(req, res, route.params[0], body);
      return;
    case "/api/reports":
      handleCreateReport(req, res, body);
      return;
    case "/api/applications":
      handleCreateApplication(req, res, body);
      return;
    case "adminHidePost":
      handleAdminHidePost(req, res, route.params[0]);
      return;
    case "adminHideReply":
      handleAdminHideReply(req, res, route.params[0]);
      return;
    default:
      throw new HttpError(404, "찾을 수 없는 경로입니다.");
  }
}

// ---------------------------------------------------------------------------
// 정적 파일: 허용 목록만 프로젝트 루트에서 서빙합니다.
// SPEC.md, server/, docs-source/ 등 내부 파일은 웹으로 노출하지 않습니다.
// 단, 초안 법률 문서(/terms, /privacy)는 공개용 초안(compliance/public/*-draft.md)을 읽어
// "초안 · 정식 공개 전 법률 검토 대기" 배지를 단 HTML로 렌더링해 제공합니다.
// (공개용 초안은 내부 경로·감사 ID·작업 표기를 뺀 문서이며, 검색 노출을 막기 위해 noindex를 붙입니다.
//  확정본이 생기면 이 경로를 확정본으로 교체합니다. 확정된 법률 문서처럼 표시하지 않습니다.)
// ---------------------------------------------------------------------------
const LEGAL_DOCS = {
  "/terms": { file: "compliance/public/terms-draft.md", title: "이용약관 (초안)" },
  "/terms.html": { file: "compliance/public/terms-draft.md", title: "이용약관 (초안)" },
  "/privacy": { file: "compliance/public/privacy-draft.md", title: "개인정보처리방침 (초안)" },
  "/privacy.html": { file: "compliance/public/privacy-draft.md", title: "개인정보처리방침 (초안)" },
};
const LEGAL_DOC_DRAFT_BANNER = "초안 · 정식 공개 전 법률 검토 대기";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMarkdown(text) {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function splitMarkdownRow(row) {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isMarkdownTableDivider(line) {
  if (!line || line.indexOf("|") === -1) return false;
  const cells = splitMarkdownRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

// compliance/*-DRAFT.md 에 쓰인 범위(제목·인용·표·목록·굵게·인라인 코드·구분선)만 지원하는 최소 변환기입니다.
function markdownToHtml(markdown) {
  const lines = String(markdown).replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(heading[2].trim())}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^\s*-{3,}\s*$/.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(renderInlineMarkdown(lines[i].replace(/^\s*>\s?/, "")));
        i += 1;
      }
      out.push(`<blockquote><p>${quoteLines.join("<br>")}</p></blockquote>`);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isMarkdownTableDivider(lines[i + 1])) {
      const headers = splitMarkdownRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitMarkdownRow(lines[i]));
        i += 1;
      }
      const headHtml = headers
        .map((cell) => `<th scope="col">${renderInlineMarkdown(cell)}</th>`)
        .join("");
      const bodyHtml = rows
        .map(
          (cells) =>
            `<tr>${headers
              .map((_, idx) => `<td>${renderInlineMarkdown(cells[idx] || "")}</td>`)
              .join("")}</tr>`
        )
        .join("");
      out.push(
        `<div class="legal-doc__table-wrap"><table class="legal-doc__table"><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*[-*]\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    const paragraph = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*-{3,}\s*$/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isMarkdownTableDivider(lines[i + 1]))
    ) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${renderInlineMarkdown(paragraph.join(" "))}</p>`);
  }
  return out.join("\n");
}

function renderLegalDocPage(doc) {
  const markdown = fs.readFileSync(path.join(PROJECT_ROOT, doc.file), "utf8");
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(doc.title)} | 디지털 커피하우스</title>
<link rel="stylesheet" href="/styles.css?v=20261231">
</head>
<body class="legal-doc">
<main class="legal-doc__sheet">
  <p class="legal-doc__back"><a class="btn btn--ghost btn--small" href="/">← 디지털 커피하우스로 돌아가기</a></p>
  <p class="legal-doc__banner" role="note"><strong>${LEGAL_DOC_DRAFT_BANNER}</strong><br>이 문서는 법률 검토 전 초안이며 법적 확정본이 아닙니다. 정식 공개 전 외부 법률 검토를 거쳐 확정됩니다.</p>
  <article class="legal-doc__body">
${markdownToHtml(markdown)}
  </article>
</main>
</body>
</html>
`;
}

function handleLegalDocStatic(req, res, doc) {
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }
  let html;
  try {
    html = renderLegalDocPage(doc);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  const data = Buffer.from(html, "utf8");
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": data.length,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  });
  if (method === "HEAD") res.end();
  else res.end(data);
}

const STATIC_FILES = {
  "/": "index.html",
  "/index.html": "index.html",
  "/reset-password": "index.html",
  "/styles.css": "styles.css",
  "/app.js": "app.js",
  "/favicon.ico": "favicon.ico",
};

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const FONTS_DIR = path.resolve(PROJECT_ROOT, "fonts");

function handleFontStatic(req, res, pathname) {
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  let relative;
  try {
    relative = decodeURIComponent(pathname.slice("/fonts/".length));
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  if (!relative || relative.includes("\0")) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  // traversal(../) 차단: 해석된 절대경로가 fonts/ 안에 있을 때만 허용합니다.
  const filePath = path.resolve(FONTS_DIR, relative);
  if (
    filePath === FONTS_DIR ||
    !filePath.startsWith(FONTS_DIR + path.sep) ||
    !filePath.toLowerCase().endsWith(".woff2")
  ) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  let data;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  res.writeHead(200, {
    "Content-Type": "font/woff2",
    "Content-Length": data.length,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") res.end();
  else res.end(data);
}

function handleStatic(req, res, pathname) {
  const method = req.method || "GET";
  if (pathname.startsWith("/fonts/")) {
    handleFontStatic(req, res, pathname);
    return;
  }
  const legalDoc = LEGAL_DOCS[pathname];
  if (legalDoc) {
    handleLegalDocStatic(req, res, legalDoc);
    return;
  }
  const filename = STATIC_FILES[pathname];
  if (!filename) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  const filePath = path.join(PROJECT_ROOT, filename);
  let data;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  res.writeHead(200, {
    "Content-Type": CONTENT_TYPES[path.extname(filename)] || "application/octet-stream",
    "Content-Length": data.length,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") res.end();
  else res.end(data);
}

// ---------------------------------------------------------------------------
// 서버 본체
// ---------------------------------------------------------------------------
async function handleRequest(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  let pathname = url.pathname;
  // 마지막 슬래시는 정규화합니다 (예: /api/agendas/ -> /api/agendas).
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, "") || "/";

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    await handleApi(req, res, pathname, url.searchParams);
  } else {
    handleStatic(req, res, pathname);
  }
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    if (err instanceof HttpError) {
      if (!res.headersSent) sendJson(res, err.status, { error: err.message });
      else res.end();
      return;
    }
    console.error(err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "서버 오류가 발생했습니다." });
    } else {
      res.end();
    }
  });
});

function closeServer() {
  stopCleanupScheduler();
  try {
    server.close();
  } catch {
    // 무시
  }
  try {
    db.close();
  } catch {
    // 무시
  }
}

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : PORT;
    console.log(`Server listening on http://${HOST}:${port}`);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      closeServer();
      process.exit(0);
    });
  }
}

module.exports = { server, db, close: closeServer, cleanupExpiredRecords, CLEANUP_INTERVAL_MS };
