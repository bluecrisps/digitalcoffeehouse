// 악마변호사 ADV-001 전용 공격 하네스 (임시 DB/임시 포트). 프로덕션 코드가 아니다.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "projects/digital-coffeehouse-mvp");
const PORT = 3167;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "adv001-"));
const dbPath = path.join(tmpDir, "adv.db");
const ADMIN = "adv-admin-token-xyz-123";
const PAST = "1990-01-01"; // 2026 기준 만 36세 성인

const child = spawn(process.execPath, ["server/server.js"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(PORT),
    DATABASE_PATH: dbPath,
    ADMIN_TOKEN: ADMIN,
    COOKIE_SECURE: "",
  },
});
let srvErr = "";
child.stderr.on("data", (d) => (srvErr += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + "/api/health");
      if (r.ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error("server never came up: " + srvErr);
}

class C {
  constructor() {
    this.cookie = null;
  }
  async req(method, p, body, extraHeaders) {
    const headers = { ...(extraHeaders || {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + p, { method, headers, body: payload, redirect: "manual" });
    const sc = res.headers.get("set-cookie");
    if (sc) {
      const m = sc.match(/coffeehouse_session=([^;]*)/);
      if (m) this.cookie = m[1] ? `coffeehouse_session=${m[1]}` : null;
    }
    let json = null;
    try {
      json = await res.json();
    } catch {}
    return { status: res.status, json, headers: res.headers };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  patch(p, b, h) { return this.req("PATCH", p, b ?? {}, h); }
}

let seq = 0;
const uniq = (tag) => `${tag}${Date.now()}${seq++}`;
async function register(client, opts) {
  const { email, nickname, birthDate, omitBirth = false, nontongConsent } = opts;
  const body = {
    email: email || `${uniq("u")}@example.com`,
    password: "adv-password-123",
    nickname: nickname || uniq("닉"),
    termsConsent: true,
  };
  if (!omitBirth) body.birthDate = birthDate === undefined ? PAST : birthDate;
  if (nontongConsent !== undefined) body.nontongConsent = nontongConsent;
  return client.post("/api/auth/register", body);
}
function out(id, obj) {
  console.log(`\n=== ${id} ===`);
  console.log(JSON.stringify(obj, null, 1).slice(0, 2600));
}

async function main() {
  await waitUp();
  console.log("TEMP_DB:", dbPath);
  console.log("HOST_NOW:", new Date().toString());

  // ---------- A. 가입 게이트: 생년월일 미입력 ----------
  {
    const c = new C();
    const r = await register(c, { omitBirth: true, nickname: uniq("무생일") });
    out("A1 register WITHOUT birthDate (field omitted)", { status: r.status, user: r.json?.user, error: r.json?.error });
    const p2 = await c.post("/api/agendas/part2/reflections", { body: "생년월일 없이 가입해 part2 사색을 제출합니다. 열자 이상입니다." });
    out("A1b no-birthDate user submits part2 reflection", { status: p2.status, json: p2.json });
    const p1 = await c.post("/api/agendas/part1/reflections", { body: "생년월일 없이 가입해 part1 사색을 제출합니다. 열자 이상입니다." });
    out("A1c no-birthDate user submits part1 reflection", { status: p1.status, json: p1.json });
    const det2 = await c.get("/api/agendas/part2");
    out("A1d no-birthDate user reads part2 detail", { status: det2.status, unlocked: det2.json?.unlocked, reason: det2.json?.reason, postCount: det2.json?.posts?.length });
  }
  {
    const c = new C();
    const r = await register(c, { birthDate: null, nickname: uniq("널생일") });
    out("A2 register with birthDate:null", { status: r.status, user: r.json?.user, error: r.json?.error });
  }
  {
    const c = new C();
    const r = await register(c, { birthDate: "", nickname: uniq("빈생일") });
    out("A3 register with birthDate:'' (empty string)", { status: r.status, user: r.json?.user, error: r.json?.error });
  }

  // ---------- B. 생년월일 형태 공격 ----------
  const badDates = [
    ["2099-01-01", "future 2099"],
    ["2026-13-40", "invalid month/day"],
    ["2020-02-30", "Feb 30 nonexistent"],
    ["2000-2-9", "non-padded"],
    ["abcd-01-01", "non-numeric"],
    [20000101, "number type"],
    [true, "boolean type"],
    [" 1990-01-01 ", "surrounding whitespace"],
    ["1990-01-01T00:00:00Z", "datetime string"],
    ["1900-01-01", "year 1900 boundary (age 126)"],
    ["1899-12-31", "year <1900 floor"],
  ];
  for (let i = 0; i < badDates.length; i++) {
    const [bd, label] = badDates[i];
    const c = new C();
    const r = await register(c, { birthDate: bd, nickname: uniq("형태") });
    out(`B${i + 1} birthDate=${JSON.stringify(bd)} (${label})`, { status: r.status, error: r.json?.error, userOk: !!r.json?.user });
  }

  // ---------- C. 만 14세 경계 ----------
  // 오늘 = 2026-12-11 (호스트 시계 기준 확인). 생일 오늘이면 허용, 내일이면 차단이어야 함.
  {
    const now = new Date();
    const y14 = now.getFullYear() - 14;
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const ddToday = String(now.getDate()).padStart(2, "0");
    const dTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const ddTom = String(dTomorrow.getDate()).padStart(2, "0");
    const mmTom = String(dTomorrow.getMonth() + 1).padStart(2, "0");
    const todayBd = `${y14}-${mm}-${ddToday}`;
    const tomorrowBd = `${y14}-${mmTom}-${ddTom}`;
    const c1 = new C();
    const r1 = await register(c1, { birthDate: todayBd, nickname: uniq("생일당일") });
    out(`C1 signup ON 14th birthday (${todayBd})`, { status: r1.status, error: r1.json?.error });
    const c2 = new C();
    const r2 = await register(c2, { birthDate: tomorrowBd, nickname: uniq("생일전날") });
    out(`C2 signup day BEFORE 14th birthday (${tomorrowBd})`, { status: r2.status, error: r2.json?.error });
  }

  // ---------- D. 성인 경계 (2026: 2007.12.31 성인 / 2008.01.01 미성년) ----------
  let adultClient, teenClient, adultPostId, teenOwnReflectionInPart2;
  {
    adultClient = new C();
    const ra = await register(adultClient, { birthDate: "2007-12-31", nickname: uniq("성인경계") });
    out("D0 register 2007-12-31", { status: ra.status, user: ra.json?.user?.nickname });
    const pr = await adultClient.post("/api/agendas/part1/reflections", { body: "성인 경계 사용자 2007년생의 part1 사색입니다. 열자 이상 확보합니다." });
    out("D1 2007-12-31 submits part1 reflection", { status: pr.status, json: pr.json });
    adultPostId = pr.json?.reflection?.id;

    teenClient = new C();
    const rt = await register(teenClient, { birthDate: "2008-01-01", nickname: uniq("미성년경계") });
    out("D2 register 2008-01-01", { status: rt.status, user: rt.json?.user?.nickname });
    const pt = await teenClient.post("/api/agendas/part1/reflections", { body: "미성년 경계 사용자 2008년생의 part1 사색 제출 시도입니다. 열자 이상입니다." });
    out("D3 2008-01-01 submits part1 reflection (expect 403)", { status: pt.status, json: pt.json });
    const p2 = await teenClient.post("/api/agendas/part2/reflections", { body: "미성년 경계 사용자가 part2에 제출한 사색입니다. 열자 이상입니다." });
    out("D4 2008-01-01 submits part2 reflection (expect 201)", { status: p2.status, json: p2.json });
    teenOwnReflectionInPart2 = p2.json?.reflection?.id;
    const rp = await teenClient.post(`/api/posts/${adultPostId}/replies`, { body: "미성년이 성인 글에 대댓글을 달려고 시도합니다." });
    out("D5 2008-01-01 replies to adult part1 post (expect 403)", { status: rp.status, json: rp.json });
    const rr = await teenClient.post("/api/reports", { targetType: "post", targetId: adultPostId, reason: "성인글 신고 시도" });
    out("D6 2008-01-01 reports adult part1 post (expect 403)", { status: rr.status, json: rr.json });
    const det = await teenClient.get("/api/agendas/part1");
    const det2 = await teenClient.get("/api/agendas/part2");
    out("D7 teen detail part1/part2", { part1: { unlocked: det.json?.unlocked, reason: det.json?.reason }, part2: { unlocked: det2.json?.unlocked, reason: det2.json?.reason, postCount: det2.json?.posts?.length } });
  }

  // ---------- E. 순수 함수 경계 (ageOn / isAdult 로직 재현) ----------
  {
    function ageOn(birth, on) {
      let age = on.getFullYear() - birth.year;
      const md = on.getMonth() + 1 - birth.month;
      if (md < 0 || (md === 0 && on.getDate() < birth.day)) age -= 1;
      return age;
    }
    const leap = { year: 2000, month: 2, day: 29 };
    const cases = [
      ["2014-02-27 (leap-born, day before 14th)", ageOn(leap, new Date(2014, 1, 27))],
      ["2014-02-28 (leap-born, Feb28 non-leap y2022 analog 2022-02-28)", ageOn(leap, new Date(2022, 1, 28))],
      ["2014-03-01 (leap-born, Mar1 non-leap year)", ageOn(leap, new Date(2014, 2, 1))],
      ["2022-02-28 (leap-born turns 22 in non-leap year)", ageOn(leap, new Date(2022, 1, 28))],
      ["2024-02-29 (leap-born turns 24 in leap year)", ageOn(leap, new Date(2024, 1, 29))],
      ["2026-12-31 born 2012-12-12 (just turned 14)", ageOn({ year: 2012, month: 12, day: 12 }, new Date(2026, 11, 31))],
      ["2026-01-01 born 2012-01-02 (still 13)", ageOn({ year: 2012, month: 1, day: 2 }, new Date(2026, 0, 1))],
    ];
    out("E1 ageOn pure-function cases", cases.map(([l, v]) => ({ l, v })));
    const c = new C();
    const r = await register(c, { birthDate: "2000-02-29", nickname: uniq("윤일생") });
    out("E2 register leap-day 2000-02-29", { status: r.status, error: r.json?.error });
    const r2 = await register(new C(), { birthDate: "2019-02-29", nickname: uniq("윤일존재안함") });
    out("E3 register nonexistent leap date 2019-02-29", { status: r2.status, error: r2.json?.error });
  }

  // ---------- F. 탈퇴: 타인 글 파기 시도 + 본인 글 파기 시 타인 대댓글 동반 삭제 ----------
  {
    const victim = new C();
    const rv = await register(victim, { birthDate: PAST, nickname: uniq("피해자") });
    const vp = await victim.post("/api/agendas/part2/reflections", { body: "피해자 본인의 사색입니다. 공격자가 파기하려고 시도할 글입니다." });
    const victimPostId = vp.json?.reflection?.id;
    out("F0 victim post created", { status: vp.status, victimPostId });

    const attacker = new C();
    await register(attacker, { birthDate: PAST, nickname: uniq("공격자") });
    const ap = await attacker.post("/api/agendas/part2/reflections", { body: "공격자 본인의 사색입니다. 피해자 글에 대댓글을 남깁니다. 열자 이상입니다." });
    const attackerPostId = ap.json?.reflection?.id;
    const ar = await attacker.post(`/api/posts/${victimPostId}/replies`, { body: "이 대댓글은 피해자가 글을 파기하면 함께 사라지는지 확인합니다." });
    out("F1 attacker reply on victim post", { status: ar.status, replyId: ar.json?.reply?.id });

    const otherVictim = new C();
    await register(otherVictim, { birthDate: PAST, nickname: uniq("제삼자") });
    const cw = await otherVictim.post("/api/users/me/withdraw", {
      password: "adv-password-123",
      destroyPostIds: [victimPostId],
      destroyReplyIds: [ar.json?.reply?.id],
    });
    out("F2 THIRD PARTY tries to destroy victim post+attacker reply", { status: cw.status, json: cw.json });
    const det = await attacker.get("/api/agendas/part2");
    const survived = (det.json?.posts || []).find((p) => p.id === victimPostId);
    out("F2b victim post still visible?", { present: !!survived, replies: survived?.replies?.length });

    // 이제 피해자 본인이 자기 글을 파기 → 공격자 대댓글이 함께 삭제되는가 (동의 없는 제3자 콘텐츠 소실)
    const vw = await victim.post("/api/users/me/withdraw", {
      password: "adv-password-123",
      destroyPostIds: [victimPostId],
    });
    out("F3 victim withdraws choosing own post for destruction", { status: vw.status, json: vw.json });
    const det2 = await attacker.get("/api/agendas/part2");
    const gone = (det2.json?.posts || []).find((p) => p.id === victimPostId);
    const atkReplyAnywhere = JSON.stringify(det2.json?.posts || []).includes("함께 사라지는지");
    out("F3b after victim destroys own post: victim post present? attacker reply present anywhere?", { victimPostPresent: !!gone, attackerReplyPresent: atkReplyAnywhere });
  }

  // ---------- G. 탈퇴 잔존 정보: 이메일 재사용/닉네임 재사용/로그인/구쿠키/기기2 세션 ----------
  {
    const leaver = new C();
    const leaverEmail = `${uniq("leaver")}@example.com`;
    const leaverNick = uniq("탈퇴자");
    await register(leaver, { email: leaverEmail, nickname: leaverNick, birthDate: PAST });
    const cookieDev1 = leaver.cookie;
    // 두 번째 기기 로그인 (두 번째 세션)
    const dev2 = new C();
    const lg = await dev2.post("/api/auth/login", { email: leaverEmail, password: "adv-password-123" });
    out("G0 second-device login", { status: lg.status, hasCookie: !!dev2.cookie });
    const wp = await leaver.post("/api/agendas/part3/reflections", { body: "탈퇴 후 익명으로 보존될 사색입니다. 충분히 길게 씁니다." });
    out("G1 leaver part3 reflection (preserved)", { status: wp.status });
    const w = await leaver.post("/api/users/me/withdraw", { password: "adv-password-123" });
    out("G2 withdraw (no destruction)", { status: w.status, json: w.json });

    const reuseCookie = new C();
    reuseCookie.cookie = cookieDev1;
    const meReuse = await reuseCookie.get("/api/auth/me");
    out("G3 old cookie (device1) after withdrawal", { status: meReuse.status, user: meReuse.json?.user });
    const meDev2 = await dev2.get("/api/auth/me");
    out("G4 second-device cookie after withdrawal", { status: meDev2.status, user: meDev2.json?.user });
    const dev2Mod = await dev2.patch("/api/users/me/nontong-consent", { nontongConsent: true });
    out("G5 second-device tries nontong PATCH after withdrawal", { status: dev2Mod.status, json: dev2Mod.json });

    const relogin = new C();
    const lr = await relogin.post("/api/auth/login", { email: leaverEmail, password: "adv-password-123" });
    out("G6 login with OLD credentials after withdrawal", { status: lr.status, json: lr.json });

    const re = new C();
    const rr = await register(re, { email: leaverEmail, nickname: leaverNick, birthDate: PAST });
    out("G7 re-register SAME email+nickname after withdrawal", { status: rr.status, user: rr.json?.user, error: rr.json?.error });

    // 보존 글의 표시명 확인 (성인 열람자)
    const viewer = new C();
    await register(viewer, { birthDate: PAST, nickname: uniq("열람자") });
    await viewer.post("/api/agendas/part2/reflections", { body: "보존 글 표시를 확인하기 위한 열람자 사색입니다. 열자 이상 확보." });
    const det = await viewer.get("/api/agendas/part3");
    out("G8 part3 detail requires own reflection - see next", { status: det.status, unlocked: det.json?.unlocked, reason: det.json?.reason });
    const v3 = await viewer.post("/api/agendas/part3/reflections", { body: "열람자의 part3 사색입니다. 탈퇴 보존 글을 보기 위한 제출입니다." });
    const det3 = await viewer.get("/api/agendas/part3");
    const preserved = (det3.json?.posts || []).find((p) => (p.body || "").includes("익명으로 보존될"));
    out("G8b preserved post author display", { status: v3.status, found: !!preserved, nickname: preserved?.nickname, keys: preserved ? Object.keys(preserved) : null });
  }

  // ---------- H. 신청 멱등성: 키 충돌, 열거, 레이트리밋 우회 ----------
  {
    const a = new C();
    const r1 = await a.post("/api/applications", { email: "alice-adv@example.com", source: "A" }, { "Idempotency-Key": "shared-adv-key-001" });
    out("H1 user A applies with key shared-adv-key-001", { status: r1.status, json: r1.json });
    const b = new C();
    const r2 = await b.post("/api/applications", { email: "bob-adv@example.com", source: "B" }, { "Idempotency-Key": "shared-adv-key-001" });
    out("H2 user B (DIFFERENT email) reuses A's key", { status: r2.status, json: r2.json, sameIdAsA: r2.json?.application?.id === r1.json?.application?.id });
    const r3 = await b.post("/api/applications", { email: "bob-adv@example.com", source: "B2" }, { "Idempotency-Key": "shared-adv-key-001" });
    out("H3 B retries again with A's key", { status: r3.status, json: r3.json });
    // 헤더 키 vs 본문 키
    const r4 = await b.post("/api/applications", { email: "carol-adv@example.com", idempotencyKey: "shared-adv-key-001" });
    out("H4 body idempotencyKey collides with A's header key", { status: r4.status, json: r4.json, sameIdAsA: r4.json?.application?.id === r1.json?.application?.id });
    // 빈 키 / 공백 키
    const r5 = await b.post("/api/applications", { email: "dave-adv@example.com" }, { "Idempotency-Key": "   " });
    out("H5 whitespace-only key", { status: r5.status, json: r5.json });
    const r6 = await b.post("/api/applications", { email: "eve-adv@example.com" }, { "Idempotency-Key": "" });
    out("H6 empty key (header dropped by fetch?)", { status: r6.status, json: r6.json });
    // 초대형 키
    const huge = "K".repeat(5000);
    const r7 = await b.post("/api/applications", { email: "frank-adv@example.com" }, { "Idempotency-Key": huge });
    const r8 = await b.post("/api/applications", { email: "grace-adv@example.com" }, { "Idempotency-Key": huge.slice(0, 200) + "DIFFERENT-TAIL" });
    out("H7 huge key 5000 chars, then key sharing first 128 chars + different tail", {
      h7: { status: r7.status, id: r7.json?.application?.id },
      h8: { status: r8.status, id: r8.json?.application?.id, replay: r8.json?.idempotentReplay, sameId: r7.json?.application?.id === r8.json?.application?.id },
    });
  }
  {
    // 레이트 리밋: 동일 IP+이메일 5회 초과, 대소문자 우회, X-Forwarded-For 스푸핑
    const c = new C();
    const results = [];
    for (let i = 0; i < 7; i++) {
      const r = await c.post("/api/applications", { email: "ratelimit-adv@example.com" });
      results.push(r.status);
    }
    out("H8 rate limit same email 7 attempts", { statuses: results });
    const c2 = new C();
    const rCase = await c2.post("/api/applications", { email: "RATELIMIT-ADV@EXAMPLE.COM" });
    out("H9 same email UPPERCASE after limit (expect 429)", { status: rCase.status, error: rCase.json?.error });
    const c3 = new C();
    const rXff = await c3.post("/api/applications", { email: "ratelimit-adv@example.com" }, { "X-Forwarded-For": "9.9.9.9" });
    out("H10 X-Forwarded-For spoof with limited email (expect 429 if email-keyed)", { status: rXff.status, error: rXff.json?.error });
    const c4 = new C();
    const rNewMail = await c4.post("/api/applications", { email: "fresh-mail@example.com" }, { "X-Forwarded-For": "9.9.9.9" });
    out("H11 fresh email from same loopback IP after 5 from IP (IP cap = 5/min)", { status: rNewMail.status, error: rNewMail.json?.error });
  }

  // ---------- I. 관리자 대댓글 숨김 ----------
  {
    // teenClient(part2 제출됨)로 adultClient 글에 대댓글 가능한 경로: part2에서 댓글 만들고 숨기기
    const poster = new C();
    await register(poster, { birthDate: PAST, nickname: uniq("관리자대상글") });
    const pp = await poster.post("/api/agendas/part2/reflections", { body: "관리자 숨김 테스트 대상 사색입니다. 열자 이상 확보합니다." });
    const postId2 = pp.json?.reflection?.id;
    const commenter = new C();
    await register(commenter, { birthDate: PAST, nickname: uniq("댓글러") });
    await commenter.post("/api/agendas/part2/reflections", { body: "댓글러 본인 사색입니다. 대상 글에 대댓글을 남깁니다. 열자 확보." });
    const cm = await commenter.post(`/api/posts/${postId2}/replies`, { body: "숨김 대상이 될 대댓글 본문입니다." });
    const replyId = cm.json?.reply?.id;
    out("I0 setup reply", { status: cm.status, replyId });

    const noTok = await new C().patch(`/api/admin/replies/${replyId}/hide`, {});
    out("I1 hide reply WITHOUT token", { status: noTok.status, json: noTok.json });
    const wrongTok = await new C().patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": "wrong" });
    out("I2 hide reply WRONG token", { status: wrongTok.status, json: wrongTok.json });
    const emptyTok = await new C().patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": "" });
    out("I3 hide reply EMPTY token header", { status: emptyTok.status, json: emptyTok.json });
    const ok1 = await new C().patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": ADMIN });
    out("I4 hide reply correct token", { status: ok1.status, json: ok1.json });
    const ok2 = await new C().patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": ADMIN });
    out("I5 hide reply AGAIN (already hidden)", { status: ok2.status, json: ok2.json });
    const nf = await new C().patch(`/api/admin/replies/nonexistent-id-xyz/hide`, {}, { "X-Admin-Token": ADMIN });
    out("I6 hide nonexistent reply", { status: nf.status, json: nf.json });
    const det = await poster.get("/api/agendas/part2");
    const p = (det.json?.posts || []).find((x) => x.id === postId2);
    out("I7 hidden reply visible in list?", { replyPresent: (p?.replies || []).some((r) => r.id === replyId) });
    const rep = await poster.post("/api/reports", { targetType: "reply", targetId: replyId, reason: "숨긴 댓글 신고 시도" });
    out("I8 report hidden reply (expect 404)", { status: rep.status, json: rep.json });
    const rep2 = await poster.post(`/api/posts/${postId2}/replies`, { body: "숨긴 글에 댓글 달기 시도 - 이 글은 안 숨김입니다 정상 댓글입니다." });
    out("I9 reply to non-hidden post still works", { status: rep2.status });
  }

  // ---------- J. 신규 엔드포인트 무인증/타인행위 ----------
  {
    const guest = new C();
    const j1 = await guest.get("/api/users/me/posts");
    const j2 = await guest.post("/api/users/me/withdraw", { password: "adv-password-123" });
    const j3 = await guest.patch("/api/users/me/nontong-consent", { nontongConsent: true });
    const j4 = await guest.post("/api/agendas/part2/reflections", { body: "무인증 사색 제출 시도입니다. 열자 이상 확보합니다." });
    out("J1 guest access to new endpoints", {
      myPosts: j1.status, withdraw: j2.status, nontong: j3.status, reflection: j4.status,
    });
    const u = new C();
    await register(u, { birthDate: PAST, nickname: uniq("논총대상"), nontongConsent: true });
    const me = await u.get("/api/auth/me");
    out("J2 me response shape (is nontongConsent included?)", { keys: me.json?.user ? Object.keys(me.json.user) : null, user: me.json?.user });
    const bad = await u.patch("/api/users/me/nontong-consent", { nontongConsent: "yes" });
    const missing = await u.patch("/api/users/me/nontong-consent", {});
    const wrongCase = await u.patch("/api/users/me/nontongConsent", { nontongConsent: false });
    out("J3 nontong PATCH bad payloads", { stringYes: bad.status, missing: missing.status, wrongFieldName: wrongCase.status });
    const noPw = await u.post("/api/users/me/withdraw", {});
    const wrongPw = await u.post("/api/users/me/withdraw", { password: "nope-nope-nope" });
    out("J4 withdraw password checks", { missingPw: noPw.status, wrongPw: wrongPw.status });
    const badList = await u.post("/api/users/me/withdraw", { password: "adv-password-123", destroyPostIds: "not-an-array" });
    const badItem = await u.post("/api/users/me/withdraw", { password: "adv-password-123", destroyPostIds: [123] });
    out("J5 withdraw malformed destroy lists (user remains logged in?)", { notArray: badList.status, numberItem: badItem.status });
    const meAfter = await u.get("/api/auth/me");
    out("J5b user still alive after malformed withdraw attempts", { user: meAfter.json?.user?.nickname });
  }

  // ---------- K. /api/agendas 노출 ----------
  {
    const list = await new C().get("/api/agendas");
    out("K1 GET /api/agendas public shape", list.json?.agendas);
  }

  console.log("\n=== DONE ===");
}

main()
  .catch((e) => { console.error("HARNESS ERROR:", e); process.exitCode = 2; })
  .finally(async () => {
    try { child.kill(); } catch {}
    await sleep(400);
    try { child.kill("SIGKILL"); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); console.log("TEMP DB CLEANED"); } catch {}
  });
