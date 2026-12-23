// ADV-001 2라운드: 탈퇴 500 원인 확정(닉네임 UNIQUE 충돌 가설), I0 재현, E3 재실행, 탈퇴 후 잔존 DB 대조(읽기전용)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(process.cwd(), "projects/digital-coffeehouse-mvp");
const PORT = 3168;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "adv001b-"));
const dbPath = path.join(tmpDir, "adv.db");
const ADMIN = "adv-admin-token-xyz-123";
const PAST = "1990-01-01";

const child = spawn(process.execPath, ["server/server.js"], {
  cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(PORT), DATABASE_PATH: dbPath, ADMIN_TOKEN: ADMIN, COOKIE_SECURE: "" },
});
let srvErr = "";
child.stderr.on("data", (d) => (srvErr += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class C {
  constructor() { this.cookie = null; }
  async req(method, p, body, extraHeaders) {
    const headers = { ...(extraHeaders || {}) };
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const res = await fetch(BASE + p, { method, headers, body: payload, redirect: "manual" });
    const sc = res.headers.get("set-cookie");
    if (sc) { const m = sc.match(/coffeehouse_session=([^;]*)/); if (m) this.cookie = m[1] ? `coffeehouse_session=${m[1]}` : null; }
    let json = null; try { json = await res.json(); } catch {}
    return { status: res.status, json };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  patch(p, b, h) { return this.req("PATCH", p, b ?? {}, h); }
}
let seq = 0;
const uniq = (t) => `${t}${Date.now()}${seq++}`;
async function register(c, o = {}) {
  const body = { email: o.email || `${uniq("u")}@example.com`, password: "adv-password-123", nickname: o.nickname || uniq("닉"), termsConsent: true, birthDate: o.birthDate ?? PAST };
  if (o.nontongConsent !== undefined) body.nontongConsent = o.nontongConsent;
  return c.post("/api/auth/register", body);
}
function out(id, obj) { console.log(`\n=== ${id} ===`); console.log(JSON.stringify(obj, null, 1).slice(0, 2400)); }
async function waitUp() {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + "/api/health"); if (r.ok) return; } catch {} await sleep(150); }
  throw new Error("no server: " + srvErr);
}

async function main() {
  await waitUp();
  console.log("TEMP_DB:", dbPath);

  // ---- R1: 첫 탈퇴자 (UNIQUE 충돌 없음) ----
  const w1 = new C();
  await register(w1, { nickname: "첫번째탈퇴자" });
  await w1.post("/api/agendas/part2/reflections", { body: "첫 탈퇴자의 보존 사색입니다. 열자 이상 충분히 길게 씁니다." });
  const r1 = await w1.post("/api/users/me/withdraw", { password: "adv-password-123" });
  out("R1 first-ever withdrawal (no destroy)", { status: r1.status, json: r1.json });

  // ---- R2: 두 번째 탈퇴자 (UNIQUE 충돌 가설) ----
  const w2 = new C();
  await register(w2, { nickname: "두번째탈퇴자" });
  await w2.post("/api/agendas/part2/reflections", { body: "두 번째 탈퇴자의 보존 사색입니다. 열자 이상 충분히 씁니다." });
  const r2 = await w2.post("/api/users/me/withdraw", { password: "adv-password-123" });
  out("R2 second withdrawal in same DB", { status: r2.status, json: r2.json });

  // ---- R3: 서버 stderr (UNIQUE 에러 확인) ----
  out("R3 server stderr tail (redacted to last 1200 chars)", (srvErr || "(empty)").slice(-1200));

  // ---- R4: I0 재현 - 다른 글에 답글 달기 (본인 글 플래그 / 아젠다 오인) ----
  const poster = new C();
  await register(poster, { nickname: uniq("글쓴이") });
  const pp = await poster.post("/api/agendas/part2/reflections", { body: "대상 글 part2 사색입니다. 열자 이상 충분히 확보합니다." });
  const p2post = pp.json?.reflection?.id;
  const commenter = new C();
  await register(commenter, { nickname: uniq("댓글러") });
  const ownP2 = await commenter.post("/api/agendas/part2/reflections", { body: "댓글러 본인 part2 사색입니다. 열자 이상 충분히 확보합니다." });
  out("R4 poster/commenter own reflections", { poster: pp.status, commenter: ownP2.status });
  const cm = await commenter.post(`/api/posts/${p2post}/replies`, { body: "숨김 테스트 대상 대댓글입니다." });
  const replyId = cm.json?.reply?.id;
  out("R4b comment on other's post", { status: cm.status, json: cm.json });

  // ---- R5: 관리자 숨김 전수 ----
  const anon = new C();
  out("R5a hide no token", { status: (await anon.patch(`/api/admin/replies/${replyId}/hide`, {})).status });
  out("R5b hide wrong token", { status: (await anon.patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": "nope" })).status });
  const h1 = await anon.patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": ADMIN });
  out("R5c hide correct token", { status: h1.status, json: h1.json });
  const h2 = await anon.patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": ADMIN });
  out("R5d hide again (already hidden)", { status: h2.status, json: h2.json });
  out("R5e hide nonexistent", { status: (await anon.patch(`/api/admin/replies/nope-xyz/hide`, {}, { "X-Admin-Token": ADMIN })).status });
  out("R5f hide with empty-string token while ADMIN set", { status: (await anon.patch(`/api/admin/replies/${replyId}/hide`, {}, { "X-Admin-Token": "" })).status });
  const det = await poster.get("/api/agendas/part2");
  const tp = (det.json?.posts || []).find((x) => x.id === p2post);
  out("R5g hidden reply in list?", { present: (tp?.replies || []).some((x) => x.id === replyId) });
  const rep = await poster.post("/api/reports", { targetType: "reply", targetId: replyId, reason: "숨긴 댓글 신고" });
  out("R5h report hidden reply (expect 404)", { status: rep.status, json: rep.json });
  const repT = await commenter.post("/api/reports", { targetType: "reply", targetId: replyId, reason: "본인 댓글 신고" });
  out("R5i report own hidden reply", { status: repT.status, json: repT.json });

  // ---- R6: E3 재실행 (짧은 닉네임 회피) ----
  const e3 = await register(new C(), { birthDate: "2019-02-29", nickname: uniq("윤년검사") });
  out("R6 nonexistent leap date 2019-02-29 (proper nickname)", { status: e3.status, error: e3.json?.error });

  // ---- R7: 2000-02-29 성인 + 기본 ----
  const leap = new C();
  const lr = await register(leap, { birthDate: "2000-02-29", nickname: uniq("윤일성인") });
  const lp1 = await leap.post("/api/agendas/part1/reflections", { body: "윤일생 2000년생의 part1 사색입니다. 열자 이상 확보합니다." });
  out("R7 leap-day adult part1 submit", { register: lr.status, part1: lp1.status });

  // ---- R8: 탈퇴 후 DB 직접 대조 (읽기전용) ----
  await sleep(300);
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const users = db.prepare("SELECT id,email,nickname,substr(password_hash,1,20) AS pw_prefix,birth_date,withdrawn_at,nontong_consent,applied_at FROM users ORDER BY created_at").all();
    out("R8 users table after withdrawals (pw prefix only)", users);
    const sessions = db.prepare("SELECT user_id, COUNT(*) AS c FROM sessions GROUP BY user_id").all();
    out("R8b sessions per user (withdrawn users should be 0)", sessions);
    const posts = db.prepare("SELECT id,user_id,agenda_key,substr(body,1,30) AS body30,hidden_at FROM posts ORDER BY created_at").all();
    out("R8c posts (author user_ids of preserved posts)", posts);
    const nickHist = db.prepare("SELECT user_id,old_nickname,new_nickname FROM nickname_history").all();
    out("R8d nickname_history rows", nickHist);
    const events = db.prepare("SELECT type,user_id,detail FROM events WHERE type IN ('user_withdrawn','application_received','nickname_changed','signup') ORDER BY created_at").all();
    out("R8e events detail samples", events.slice(0, 12));
    const apps = db.prepare("SELECT email,substr(idempotency_key,1,40) AS ik, length(idempotency_key) AS iklen, source FROM applications ORDER BY created_at LIMIT 10").all();
    out("R8f applications rows", apps);
    const reports = db.prepare("SELECT target_type,target_id,reporter_id,substr(reason,1,30) AS r FROM reports").all();
    out("R8g reports rows", reports);
    const idx = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND name LIKE '%nickname%'").all();
    out("R8h nickname unique index presence", idx);
  } catch (e) {
    out("R8 DB read error", { message: String(e && e.message) });
  } finally { try { db?.close(); } catch {} }

  // ---- R9: 이미 ADMIN_TOKEN 미설정 서버는 별도 기동 필요 → harness3 에서 ----
  console.log("\n=== DONE2 ===");
}
main().catch((e) => { console.error("H2 ERROR:", e); process.exitCode = 2; })
  .finally(async () => {
    try { child.kill(); } catch {}
    await sleep(400);
    try { child.kill("SIGKILL"); } catch {}
    out("R3b server stderr FULL", (srvErr || "(empty)").slice(0, 3000));
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); console.log("TEMP DB2 CLEANED"); } catch {}
  });
