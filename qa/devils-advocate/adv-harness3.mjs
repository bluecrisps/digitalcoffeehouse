// ADV-001 3라운드: (1) 올바른 탈퇴 1건으로 잔존정보 실측 (2) ADMIN 미설정 서버 503 확인 (3) 재시작 레이트리밋 리셋
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(process.cwd(), "projects/digital-coffeehouse-mvp");
const PORT = 3169;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "adv001c-"));
const dbPath = path.join(tmpDir, "adv.db");
const ADMIN = "adv-admin-token-xyz-123";
const PAST = "1990-01-01";

function startServer(envExtra) {
  const ch = spawn(process.execPath, ["server/server.js"], {
    cwd: ROOT, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(PORT), DATABASE_PATH: dbPath, COOKIE_SECURE: "", ...envExtra },
  });
  ch.stderr.on("data", () => {});
  return ch;
}
let srv = startServer({ ADMIN_TOKEN: ADMIN });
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
function out(id, obj) { console.log(`\n=== ${id} ===`); console.log(JSON.stringify(obj, null, 1).slice(0, 2600)); }
async function waitUp() {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + "/api/health"); if (r.ok) return; } catch {} await sleep(150); }
  throw new Error("no server");
}
async function killSrv() { try { srv.kill(); } catch {} await sleep(400); try { srv.kill("SIGKILL"); } catch {} await sleep(200); }

async function main() {
  await waitUp();
  console.log("TEMP_DB:", dbPath);

  // ---- S1: 닉네임 변경 이력 생성 (잔존 대조용) ----
  const leaver = new C();
  const leaverEmail = `${uniq("leaver")}@example.com`;
  const reg = await register(leaver, { email: leaverEmail, nickname: "원래닉네임Adv", nontongConsent: true });
  const dev2 = new C();
  await dev2.post("/api/auth/login", { email: leaverEmail, password: "adv-password-123" });
  const nickCh = await leaver.patch("/api/users/me/nickname", { nickname: "새닉네임Adv" });
  out("S1 nickname change (creates nickname_history row)", { status: nickCh.status, json: nickCh.json });

  // ---- S2: 신청(로그인) + 신고(타인 글 신고, reports 잔존용) ----
  const app1 = await leaver.post("/api/applications", {}, { "Idempotency-Key": "adv-s2-key" });
  out("S2 logged-in application", { status: app1.status, json: app1.json });
  const target = new C();
  await register(target, { nickname: uniq("신고대상") });
  const tp = await target.post("/api/agendas/part2/reflections", { body: "신고 테스트 대상 사색입니다. 열자 이상 충분히 확보합니다." });
  const targetPostId = tp.json?.reflection?.id;
  const myP = await leaver.post("/api/agendas/part2/reflections", { body: "탈퇴자 본인 part2 사색입니다. 보존될 글입니다. 열자 확보." });
  const rep = await leaver.post("/api/reports", { targetType: "post", targetId: targetPostId, reason: "테스트 신고 사유" });
  out("S2b leaver reports target post (reports row w/ reporter=leaver)", { status: rep.status, json: rep.json });

  // ---- S3: 탈퇴 (이 DB의 첫 탈퇴 → 성공해야 함) ----
  const w = await leaver.post("/api/users/me/withdraw", { password: "adv-password-123" });
  out("S3 FIRST withdrawal in this DB", { status: w.status, json: w.json });
  const me1 = await new C().get("/api/auth/me");
  out("S3b anonymous me", { status: me1.status, user: me1.json?.user });
  const oldC = new C(); oldC.cookie = leaver.cookie;
  out("S3c old cookie after success withdrawal", { status: (await oldC.get("/api/auth/me")).json?.user });
  const dev2me = await dev2.get("/api/auth/me");
  out("S3d second-device cookie after success withdrawal", { user: dev2me.json?.user });
  const relog = await new C().post("/api/auth/login", { email: leaverEmail, password: "adv-password-123" });
  out("S3e login with old credentials after SUCCESSFUL withdrawal", { status: relog.status, json: relog.json });
  const re = await new C().post("/api/auth/register", { email: leaverEmail, password: "adv-password-123", nickname: "새닉네임Adv", termsConsent: true, birthDate: PAST });
  out("S3f re-register same email+nickname after withdrawal", { status: re.status, error: re.json?.error });
  // 보존 글 표시
  const viewer = new C();
  await register(viewer, { nickname: uniq("열람자") });
  await viewer.post("/api/agendas/part2/reflections", { body: "탈퇴 보존글 확인용 열람자 사색입니다. 열자 이상 확보합니다." });
  const det = await viewer.get("/api/agendas/part2");
  const preserved = (det.json?.posts || []).find((p) => (p.body || "").includes("보존될 글입니다"));
  out("S3g preserved post display name", { found: !!preserved, nickname: preserved?.nickname });

  // ---- S4: DB 직접 대조 (탈퇴 후 잔존) ----
  await sleep(300);
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const wid = db.prepare("SELECT id FROM users WHERE withdrawn_at IS NOT NULL").all();
    out("S4 withdrawn user rows", wid);
    const u = db.prepare("SELECT email,nickname,birth_date,nontong_consent,nontong_consented_at,substr(password_hash,1,14) AS pfx,applied_at,trial_started_at,terms_consented_at,created_at FROM users WHERE withdrawn_at IS NOT NULL").all();
    out("S4b withdrawn row full residue", u);
    out("S4c sessions of withdrawn user", db.prepare("SELECT COUNT(*) AS c FROM sessions WHERE user_id IN (SELECT id FROM users WHERE withdrawn_at IS NOT NULL)").all());
    out("S4d nickname_history for withdrawn user", db.prepare("SELECT old_nickname,new_nickname FROM nickname_history WHERE user_id IN (SELECT id FROM users WHERE withdrawn_at IS NOT NULL)").all());
    out("S4e applications rows (email/user_id residue)", db.prepare("SELECT email,user_id,idempotency_key FROM applications").all());
    out("S4f reports rows (reporter residue)", db.prepare("SELECT reporter_id,target_id,reason FROM reports").all());
    out("S4g events for withdrawn user", db.prepare("SELECT type,detail FROM events WHERE user_id IN (SELECT id FROM users WHERE withdrawn_at IS NOT NULL) ORDER BY created_at").all());
    // 이벤트 detail에 이메일 원문이 남아있는지 전수 검사 (신청 이벤트)
    out("S4h any event detail containing '@example.com' or leaver email?", db.prepare("SELECT type,detail FROM events WHERE detail LIKE '%@example.com%' OR detail LIKE '%leaver%'").all());
  } catch (e) { out("S4 error", { message: String(e.message) }); } finally { try { db?.close(); } catch {} }

  // ---- S5: 레이트리밋 + 재시작 리셋 ----
  const rl = new C();
  const sts = [];
  for (let i = 0; i < 6; i++) sts.push((await rl.post("/api/applications", { email: "reset-check@example.com" })).status);
  out("S5 rate limit before restart (6 attempts)", { statuses: sts });
  await killSrv();
  srv = startServer({ ADMIN_TOKEN: ADMIN });
  await waitUp();
  const after = await new C().post("/api/applications", { email: "reset-check@example.com" });
  out("S5b same email right after RESTART (in-memory reset?)", { status: after.status, json: after.json });
  // 멱등성 키는 재시작 후에도 DB에 남는지
  const replay = await new C().post("/api/applications", { email: "someone-else@example.com" }, { "Idempotency-Key": "adv-s2-key" });
  out("S5c idempotency key replay after restart (different email)", { status: replay.status, json: replay.json });

  // ---- S6: ADMIN_TOKEN 미설정 서버 ----
  await killSrv();
  srv = startServer({ ADMIN_TOKEN: "" });
  await waitUp();
  const noAdmin = await new C().patch("/api/admin/replies/some-id/hide", {}, { "X-Admin-Token": "anything" });
  const noAdmin2 = await new C().patch("/api/admin/replies/some-id/hide", {});
  const noAdminPost = await new C().patch("/api/admin/posts/some-id/hide", {}, { "X-Admin-Token": "anything" });
  out("S6 ADMIN_TOKEN unset: hide reply/post", { replyWithToken: noAdmin.status, replyNoToken: noAdmin2.status, postWithToken: noAdminPost.status, replyJson: noAdmin.json });

  console.log("\n=== DONE3 ===");
}
main().catch((e) => { console.error("H3 ERROR:", e); process.exitCode = 2; })
  .finally(async () => {
    await killSrv();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); console.log("TEMP DB3 CLEANED"); } catch {}
  });
