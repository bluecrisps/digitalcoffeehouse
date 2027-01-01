#!/usr/bin/env node
// Smoke test: 임시 DB와 임시 포트로 서버를 띄워 API 계약을 검증합니다.
// 검증 결과를 PASS/FAIL로 출력하고, 실패가 있으면 종료 코드 1로 끝납니다.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SERVER_DIR, "..");

const results = [];
function pass(name) {
  results.push({ name, ok: true });
  console.log(`PASS ${name}`);
}
function fail(name, detail) {
  results.push({ name, ok: false, detail });
  console.log(`FAIL ${name}${detail ? ` - ${detail}` : ""}`);
}
function check(name, condition, detail) {
  if (condition) pass(name);
  else fail(name, detail);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "coffeehouse-smoke-"));
const dbPath = path.join(tmpDir, "test.db");
const adminToken = "smoke-admin-token-for-test";

function pickFreePort() {
  return new Promise((resolve, reject) => {
    import("node:net").then(({ default: net }) => {
      const srv = net.createServer();
      srv.listen(0, "127.0.0.1", () => {
        const { port } = srv.address();
        srv.close(() => resolve(port));
      });
      srv.on("error", reject);
    });
  });
}

async function waitForHealth(base, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return true;
    } catch {
      // 서버가 아직 준비 중입니다.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

// 보조 서버 인스턴스: 운영/개발 환경별 보안 동작과 구 DB 마이그레이션을 검증할 때 사용합니다.
async function startExtraServer(name, envOverrides, setupDb) {
  const extraTmp = fs.mkdtempSync(path.join(os.tmpdir(), `coffeehouse-${name}-`));
  const extraDb = path.join(extraTmp, "test.db");
  if (setupDb) setupDb(extraDb);
  const port = await pickFreePort();
  const base = `http://127.0.0.1:${port}`;
  let log = "";
  const proc = spawn(process.execPath, [path.join(SERVER_DIR, "server.js")], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      DATABASE_PATH: extraDb,
      DATA_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
      ADMIN_TOKEN: adminToken,
      ...envOverrides,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stdout.on("data", (d) => { log += d.toString(); });
  proc.stderr.on("data", (d) => { log += d.toString(); });
  const healthy = await waitForHealth(base);
  return {
    base,
    dbPath: extraDb,
    healthy,
    getLog: () => log,
    stop: async () => {
      try { proc.kill(); } catch {}
      await new Promise((r) => setTimeout(r, 200));
      try { proc.kill("SIGKILL"); } catch {}
      try { fs.rmSync(extraTmp, { recursive: true, force: true }); } catch {}
    },
  };
}

// 쿠키를 직접 관리합니다 (Node fetch는 쿠키 저장을 자동화하지 않습니다).
class Client {
  constructor(base) {
    this.base = base;
    this.cookie = null;
  }

  async request(method, pathName, body, extraHeaders) {
    const headers = { ...(extraHeaders || {}) };
    let payload;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }
    if (this.cookie) headers.Cookie = this.cookie;

    const res = await fetch(`${this.base}${pathName}`, {
      method,
      headers,
      body: payload,
    });

    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const first = setCookie.split(";")[0].trim();
      this.cookie = first.endsWith("=") ? null : first;
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, text, headers: res.headers };
  }

  get(p, h) {
    return this.request("GET", p, undefined, h);
  }
  post(p, b, h) {
    return this.request("POST", p, b, h);
  }
  patch(p, b, h) {
    return this.request("PATCH", p, b, h);
  }
}

let child = null;
let baseUrl = "";
let smtpServer = null;
let smtpPort = 0;
let smtpReceived = [];

function startFakeSmtp() {
  return new Promise((resolve) => {
    import("node:net").then(({ default: net }) => {
      smtpReceived = [];
      smtpServer = net.createServer((socket) => {
        socket.write("220 fake-smtp ready\r\n");
        let buffer = "";
        let inData = false;
        socket.on("data", (chunk) => {
          const text = chunk.toString("utf8");
          buffer += text;
          if (inData) {
            if (buffer.includes("\r\n.\r\n")) {
              smtpReceived.push(buffer);
              buffer = "";
              inData = false;
              socket.write("250 OK queued\r\n");
            }
            return;
          }
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || "";
          for (const line of lines) {
            const cmd = line.trim().toUpperCase();
            if (cmd.startsWith("EHLO") || cmd.startsWith("HELO")) socket.write("250-fake\r\n250 AUTH PLAIN\r\n");
            else if (cmd.startsWith("AUTH")) socket.write("235 Authentication successful\r\n");
            else if (cmd.startsWith("MAIL FROM")) socket.write("250 OK\r\n");
            else if (cmd.startsWith("RCPT TO")) socket.write("250 OK\r\n");
            else if (cmd === "DATA") { inData = true; socket.write("354 End data with <CR><LF>.<CR><LF>\r\n"); }
            else if (cmd === "QUIT") { socket.write("221 Bye\r\n"); socket.end(); }
            else if (cmd) socket.write("250 OK\r\n");
          }
        });
        socket.on("error", () => {});
      });
      smtpServer.listen(0, "127.0.0.1", () => {
        smtpPort = smtpServer.address().port;
        resolve();
      });
    });
  });
}

async function main() {
  await startFakeSmtp();
  const port = await pickFreePort();
  baseUrl = `http://127.0.0.1:${port}`;

  const env = {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    DATABASE_PATH: dbPath,
    ADMIN_TOKEN: adminToken,
    MASTER_EMAIL: "master-smoke@example.com",
    // 테스트 픽스처: MASTER_EMAIL 부트스트랩 가입을 명시적으로 허용합니다. (기본값은 자동 부여하지 않음)
    ALLOW_MASTER_SIGNUP: "true",
    NODE_ENV: "test",
    DEV_ECHO_RESET_LINK: "",
    DATA_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpPort),
    SMTP_SECURE: "false",
    SMTP_USER: "smoke-user",
    SMTP_PASS: "smoke-pass",
    SMTP_FROM: "no-reply@coffeehouse.test",
  };

  child = spawn(process.execPath, [path.join(SERVER_DIR, "server.js")], {
    cwd: PROJECT_ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  child.stdout.on("data", (d) => {
    serverLog += d.toString();
  });
  child.stderr.on("data", (d) => {
    serverLog += d.toString();
  });

  const healthy = await waitForHealth(baseUrl);
  check("health", healthy, healthy ? "" : serverLog.slice(-2000));
  if (!healthy) return;
  // 실패 원인 확인용: SMOKE_SHOW_LOG=1이면 서버 stderr를 종료 시 출력합니다.
  globalThis.__dumpServerLog = () => { if (process.env.SMOKE_SHOW_LOG) console.log(serverLog.slice(-4000)); };

  const guest = new Client(baseUrl);
  const user = new Client(baseUrl);

  // --- 아젠다 목록 ---
  {
    const r = await guest.get("/api/agendas");
    const currentYear = new Date().getFullYear();
    const expectedAdultBirthYear = currentYear - 19;
    check(
      "agendas list (3 items, key/title/question/minAge/restriction only)",
      r.status === 200 &&
        Array.isArray(r.json?.agendas) &&
        r.json.agendas.length === 3 &&
        r.json.agendas.every(
          (a) =>
            typeof a.key === "string" &&
            typeof a.title === "string" &&
            typeof a.question === "string" &&
            typeof a.minAge === "number" &&
            Object.keys(a).sort().join(",") ===
              "adultEligibleBirthYear,category,categoryLabel,key,minAge,question,restriction,title" &&
            (a.restriction !== "adult" ||
              (a.minAge === 19 &&
                a.adultEligibleBirthYear === expectedAdultBirthYear))
        ),
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 미로그인 베일: posts 필드 없이 login_required ---
  {
    const r = await guest.get("/api/agendas/part1");
    const body = r.json || {};
    check(
      "veil: guest blocked without posts field",
      r.status === 200 &&
        body.unlocked === false &&
        body.reason === "login_required" &&
        body.myReflection === null &&
        !("posts" in body) &&
        body.agenda &&
        body.agenda.key === "part1" &&
        typeof body.agenda.question === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 회원가입 검증 실패 ---
  {
    const r = await user.post("/api/auth/register", {
      email: "not-an-email",
      password: "password12",
      nickname: "시험",
      termsConsent: true,
      privacyConsent: true,
      nontongConsent: false,
    });
    check(
      "register rejects invalid email (400)",
      r.status === 400 && typeof r.json?.error === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 회원가입 성공 ---
  const email = `smoke-${Date.now()}@example.com`;
  const password = "smoke-password-12";
  let registeredUser = null;
  {
    const r = await user.post("/api/auth/register", {
      email,
      password,
      nickname: "스모크 테스터",
      termsConsent: true,
      privacyConsent: true,
      nontongConsent: false,
      birthDate: "1990-01-15",
    });
    registeredUser = r.json?.user || null;
    check(
      "register success (201 + user + session cookie)",
      r.status === 201 &&
        registeredUser &&
        registeredUser.email === email &&
        registeredUser.nickname === "스모크 테스터" &&
        typeof registeredUser.id === "string" &&
        typeof registeredUser.trialStartedAt === "object" &&
        typeof registeredUser.trialStartedAt === "object" &&
        registeredUser.membershipStatus === "free" &&
        (r.headers.get("set-cookie") || "").includes("coffeehouse_session=") &&
        (r.headers.get("set-cookie") || "").includes("HttpOnly"),
      `status=${r.status} body=${r.text.slice(0, 300)} set-cookie=${r.headers.get("set-cookie")}`
    );
  }

  // --- 약관·개인정보 동의 분리 강제 (PR #3) ---
  {
    const noPrivacy = await guest.post("/api/auth/register", {
      email: `no-privacy-${Date.now()}@example.com`,
      password: "privacy-password-12",
      nickname: "동의없음테스터",
      termsConsent: true,
      nontongConsent: false,
      birthDate: "1990-01-15",
    });
    check(
      "register rejects missing privacyConsent (400)",
      noPrivacy.status === 400 && noPrivacy.json?.error === "개인정보 수집·이용 동의가 필요합니다.",
      `status=${noPrivacy.status} body=${noPrivacy.text.slice(0, 300)}`
    );

    const falsePrivacy = await guest.post("/api/auth/register", {
      email: `false-privacy-${Date.now()}@example.com`,
      password: "privacy-password-12",
      nickname: "동의거부테스터",
      termsConsent: true,
      privacyConsent: false,
      nontongConsent: false,
      birthDate: "1990-01-15",
    });
    check(
      "register rejects privacyConsent=false (400)",
      falsePrivacy.status === 400 && falsePrivacy.json?.error === "개인정보 수집·이용 동의가 필요합니다.",
      `status=${falsePrivacy.status} body=${falsePrivacy.text.slice(0, 300)}`
    );

    const { DatabaseSync } = await import("node:sqlite");
    const consentDb = new DatabaseSync(dbPath);
    consentDb.exec("PRAGMA busy_timeout = 5000;");
    const consentRow = consentDb
      .prepare("SELECT terms_consented_at, privacy_consented_at FROM users WHERE id = ?")
      .get(registeredUser.id);
    consentDb.close();
    check(
      "register with termsConsent + privacyConsent persists privacy_consented_at",
      !!consentRow &&
        typeof consentRow.terms_consented_at === "string" &&
        consentRow.terms_consented_at.length > 0 &&
        typeof consentRow.privacy_consented_at === "string" &&
        consentRow.privacy_consented_at.length > 0,
      `row=${JSON.stringify(consentRow)}`
    );
  }

  // --- 약관·개인정보 처리방침 초안 페이지 (PR #3) ---
  {
    const terms = await guest.get("/terms");
    const privacy = await guest.get("/privacy");
    const termsAlias = await guest.get("/terms.html");
    const privacyAlias = await guest.get("/privacy.html");
    const draftNotice = "초안 · 정식 공개 전 법률 검토 대기";
    check(
      "draft legal pages: /terms and /privacy return 200 HTML with 초안 notice",
      terms.status === 200 &&
        (terms.headers.get("content-type") || "").includes("text/html") &&
        terms.text.includes(draftNotice) &&
        terms.text.includes("이용약관") &&
        privacy.status === 200 &&
        (privacy.headers.get("content-type") || "").includes("text/html") &&
        privacy.text.includes(draftNotice) &&
        privacy.text.includes("개인정보처리방침"),
      `terms=${terms.status} privacy=${privacy.status}`
    );
    check(
      "draft legal pages: .html aliases also return 200 with 초안 notice",
      termsAlias.status === 200 &&
        termsAlias.text.includes(draftNotice) &&
        privacyAlias.status === 200 &&
        privacyAlias.text.includes(draftNotice),
      `terms.html=${termsAlias.status} privacy.html=${privacyAlias.status}`
    );
    check(
      "draft legal pages: markdown is rendered to HTML (headings, privacy table)",
      terms.text.includes("<h1>") &&
        terms.text.includes("<h2>제1조 (목적)</h2>") &&
        !terms.text.includes("## 제1조") &&
        privacy.text.includes("<h2>1. 개인정보처리자 및 문의처</h2>") &&
        privacy.text.includes("<table") &&
        !privacy.text.includes("## 1. 개인정보처리자"),
      `terms=${terms.text.slice(0, 200)}`
    );
    // noindex: meta 태그 + X-Robots-Tag 응답 헤더 (검색엔진 노출 차단)
    const hasRobotsMeta = (res) =>
      /<meta\s+name="robots"\s+content="noindex\s*,\s*nofollow"\s*\/?>/i.test(res.text);
    const hasRobotsHeader = (res) =>
      /noindex\s*,\s*nofollow/i.test(res.headers.get("x-robots-tag") || "");
    check(
      "draft legal pages: /terms and /privacy include noindex (meta tag + X-Robots-Tag header)",
      hasRobotsMeta(terms) &&
        hasRobotsHeader(terms) &&
        hasRobotsMeta(privacy) &&
        hasRobotsHeader(privacy),
      `terms meta=${hasRobotsMeta(terms)} header=${terms.headers.get("x-robots-tag")} / privacy meta=${hasRobotsMeta(privacy)} header=${privacy.headers.get("x-robots-tag")}`
    );
    check(
      "draft legal pages: .html aliases also include noindex (meta tag + X-Robots-Tag header)",
      hasRobotsMeta(termsAlias) &&
        hasRobotsHeader(termsAlias) &&
        hasRobotsMeta(privacyAlias) &&
        hasRobotsHeader(privacyAlias),
      `terms.html meta=${hasRobotsMeta(termsAlias)} header=${termsAlias.headers.get("x-robots-tag")} / privacy.html meta=${hasRobotsMeta(privacyAlias)} header=${privacyAlias.headers.get("x-robots-tag")}`
    );
    // 내부 문자열(경로·감사 ID·작업 표기)이 공개 페이지에 새지 않았는지 확인
    const internalLeakStrings = [
      "CMP-",
      "COMPLIANCE-REVIEW",
      "RETENTION-POLICY",
      "LEGAL-REVIEW-QUESTIONS",
      "coffeehouse.db",
      "server.js",
      "[사실]",
      "[미확인]",
    ];
    const findLeaks = (res) => internalLeakStrings.filter((needle) => res.text.includes(needle));
    const termsLeaks = findLeaks(terms);
    const privacyLeaks = findLeaks(privacy);
    check(
      "draft legal pages: /terms and /privacy contain no leaked internal strings",
      termsLeaks.length === 0 && privacyLeaks.length === 0,
      `terms=[${termsLeaks.join(", ")}] privacy=[${privacyLeaks.join(", ")}]`
    );
    const aliasLeaks = [
      ...findLeaks(termsAlias).map((s) => `terms.html:${s}`),
      ...findLeaks(privacyAlias).map((s) => `privacy.html:${s}`),
    ];
    check(
      "draft legal pages: .html aliases contain no leaked internal strings",
      aliasLeaks.length === 0,
      aliasLeaks.join(", ")
    );
  }

  // --- 로그인 후 베일: 사색 미제출 시 posts 필드 없음 ---
  {
    const r = await user.get("/api/agendas/part1");
    const body = r.json || {};
    check(
      "veil: logged-in without reflection blocked without posts field",
      r.status === 200 &&
        body.unlocked === false &&
        body.reason === "reflection_required" &&
        body.myReflection === null &&
        !("posts" in body),
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 10자 미만 사색 거부 ---
  {
    const r = await user.post("/api/agendas/part1/reflections", { body: "짧다" });
    check(
      "reflection under 10 chars rejected (400)",
      r.status === 400 && typeof r.json?.error === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 사색 제출 성공 ---
  let myReflection = null;
  {
    const r = await user.post("/api/agendas/part1/reflections", {
      body: "투표가 제 삶을 실제로 바꾼 적은 드물지만, 그래도 참여 자체가 제 생각을 정리하게 합니다.",
    });
    myReflection = r.json?.reflection || null;
    check(
      "reflection submit success (201)",
      r.status === 201 &&
        myReflection &&
        myReflection.agendaKey === "part1" &&
        typeof myReflection.id === "string" &&
        typeof myReflection.body === "string" &&
        typeof myReflection.createdAt === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 해제 후 시드 글 열람 가능 ---
  let firstPostId = null;
  {
    const r = await user.get("/api/agendas/part1");
    const body = r.json || {};
    const posts = Array.isArray(body.posts) ? body.posts : [];
    firstPostId = posts[0]?.id || null;
    check(
      "unlocked agenda lists seed posts (no likes/views/report counts)",
      r.status === 200 &&
        body.unlocked === true &&
        body.myReflection &&
        body.myReflection.agendaKey === "part1" &&
        posts.length >= 2 &&
        posts.every(
          (p) =>
            typeof p.id === "string" &&
            typeof p.body === "string" &&
            typeof p.nickname === "string" &&
            typeof p.createdAt === "string" &&
            p.agendaKey === "part1" &&
            Array.isArray(p.replies) &&
            typeof p.mine === "boolean" &&
            !("likes" in p) &&
            !("views" in p) &&
            !("likeCount" in p) &&
            !("viewCount" in p) &&
            !("reportCount" in p) &&
            !("reports" in p)
        ),
      `status=${r.status} body=${r.text.slice(0, 500)}`
    );
  }

  // --- 중복 제출 거부 (409) ---
  {
    const r = await user.post("/api/agendas/part1/reflections", {
      body: "또 다른 사색 문장입니다. 중복 제출이 거부되어야 합니다.",
    });
    check(
      "duplicate reflection rejected (409)",
      r.status === 409,
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 대댓글 작성 성공 ---
  {
    const target = firstPostId || "seed-post-1";
    const r = await user.post(`/api/posts/${target}/replies`, {
      body: "습관이라는 표현이 인상 깊었습니다. 저도 비슷한 경험이 있습니다.",
    });
    check(
      "reply create success (201)",
      r.status === 201 &&
        r.json?.reply &&
        typeof r.json.reply.id === "string" &&
        r.json.reply.body.includes("습관") &&
        typeof r.json.reply.nickname === "string" &&
        typeof r.json.reply.createdAt === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 미제출 회원의 대댓글 거부 (403) ---
  {
    const stranger = new Client(baseUrl);
    await stranger.post("/api/auth/register", {
      email: `stranger-${Date.now()}@example.com`,
      password: "stranger-password-12",
      nickname: "낯선 방문자",
      termsConsent: true,
      privacyConsent: true,
      nontongConsent: false,
      birthDate: "1995-03-03",
    });
    const target = firstPostId || "seed-post-1";
    const r = await stranger.post(`/api/posts/${target}/replies`, {
      body: "아직 사색을 쓰지 않은 사람의 대댓글입니다.",
    });
    check(
      "reply rejected when veil locked (403)",
      r.status === 403,
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 신고 접수 (신고수 미노출) ---
  {
    const target = firstPostId || "seed-post-1";
    const r = await user.post("/api/reports", {
      targetType: "post",
      targetId: target,
      reason: "스모크 테스트 신고입니다.",
    });
    const raw = r.text || "";
    check(
      "report accepted without exposing report count (201)",
      r.status === 201 &&
        r.json?.report &&
        r.json.report.status === "received" &&
        typeof r.json.report.id === "string" &&
        !/count|reportCount|신고\s*수/.test(raw) &&
        Object.keys(r.json.report).sort().join(",") === "id,status",
      `status=${r.status} body=${raw.slice(0, 300)}`
    );
  }

  // --- 존재하지 않는 아젠다 404 ---
  {
    const r = await guest.get("/api/agendas/nope");
    check(
      "unknown agenda returns 404",
      r.status === 404 && typeof r.json?.error === "string",
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 잘못된 JSON 400 ---
  {
    const r = await user.request("POST", "/api/auth/login", "{not json");
    check(
      "malformed JSON rejected (400)",
      r.status === 400,
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 로그인 검증: 틀린 비밀번호 401, 맞는 비밀번호 200 ---
  {
    const bad = await guest.post("/api/auth/login", { email, password: "wrong-password" });
    check(
      "login wrong password rejected (401)",
      bad.status === 401,
      `status=${bad.status} body=${bad.text.slice(0, 300)}`
    );

    const good = await guest.post("/api/auth/login", { email, password });
    check(
      "login success (200 + user + cookie)",
      good.status === 200 &&
        good.json?.user &&
        good.json.user.email === email &&
        (good.headers.get("set-cookie") || "").includes("coffeehouse_session="),
      `status=${good.status} body=${good.text.slice(0, 300)}`
    );
  }

  // --- 모의 신청: 로그인 사용자 자동 이메일 ---
  {
    const r = await user.post("/api/applications", { source: "smoke" });
    check(
      "application for logged-in user (201, no card data)",
      r.status === 201 &&
        r.json?.application &&
        typeof r.json.application.id === "string" &&
        typeof r.json.application.createdAt === "string" &&
        !/card|카드|billing/i.test(r.text || ""),
      `status=${r.status} body=${r.text.slice(0, 300)}`
    );
  }

  // --- 무료체험 신청: 게스트는 401 (로그인 후 MY에서만 신청) ---
  {
    const trueGuest = new Client(baseUrl);
    const missing = await trueGuest.post("/api/applications", {});
    const wrongField = await trueGuest.post("/api/applications", { email: "bad" });
    check(
      "trial application requires login (401)",
      missing.status === 401 && wrongField.status === 401,
      `missing=${missing.status} wrongField=${wrongField.status}`
    );
  }

  // --- 정적 파일 서빙 및 내부 파일 비노출 ---
  {
    const staticClient = new Client(baseUrl);
    const home = await staticClient.get("/");
    const spec = await staticClient.get("/SPEC.md");
    const serverFile = await staticClient.get("/server/server.js");
    const pkg = await staticClient.get("/package.json");
    check(
      "static index served, internal files hidden (404)",
      home.status === 200 &&
        (home.text || "").includes("디지털 커피하우스") &&
        spec.status === 404 &&
        serverFile.status === 404 &&
        pkg.status === 404,
      `home=${home.status} spec=${spec.status} server=${serverFile.status} pkg=${pkg.status}`
    );
    const cssVersioned = await staticClient.get("/styles.css?v=20270102");
    const jsVersioned = await staticClient.get("/app.js?v=20270102");
    check(
      "static index references cache-busted assets (?v=20270102) and they are served",
      (home.text || "").includes("styles.css?v=20270102") &&
        (home.text || "").includes("app.js?v=20270102") &&
        cssVersioned.status === 200 &&
        jsVersioned.status === 200,
      `css=${cssVersioned.status} js=${jsVersioned.status}`
    );
    check(
      "static index includes master-only moderation UI section (PR #7)",
      (home.text || "").includes('id="admin-reports"') &&
        (home.text || "").includes('id="admin-report-status"') &&
        (home.text || "").includes('id="master-metrics"') &&
        (home.text || "").includes('id="master-well" hidden'),
      `reports=${(home.text || "").includes("admin-reports")} metrics=${(home.text || "").includes("master-metrics")}`
    );
  }

  // --- 관리자 숨김: 잘못된 토큰 거부, 맞는 토큰으로 숨김 후 목록에서 제외 ---
  {
    const target = firstPostId || "seed-post-1";
    const denied = await user.patch(
      `/api/admin/posts/${target}/hide`,
      {},
      { "x-admin-token": "wrong-token" }
    );
    const hidden = await user.patch(
      `/api/admin/posts/${target}/hide`,
      {},
      { "x-admin-token": adminToken }
    );
    const after = await user.get("/api/agendas/part1");
    const visibleIds = (after.json?.posts || []).map((p) => p.id);
    check(
      "admin hide requires token and removes post from unlocked list",
      denied.status === 401 &&
        hidden.status === 200 &&
        hidden.json?.post?.id === target &&
        hidden.json?.post?.hidden === true &&
        !visibleIds.includes(target),
      `denied=${denied.status} hidden=${hidden.status} body=${hidden.text.slice(0, 200)} visible=${visibleIds.join(",")}`
    );
  }

  // --- 연령 정책: 만 14세 미만 가입 거부 (403), 잘못된 생년월일 거부 (400) ---
  {
    const today = new Date();
    const youngYear = today.getFullYear() - 10;
    const young = await guest.post("/api/auth/register", {
      email: `young-${Date.now()}@example.com`,
      password: "young-password-12",
      nickname: "어린 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${youngYear}-01-01`,
    });
    const badDate = await guest.post("/api/auth/register", {
      email: `baddate-${Date.now()}@example.com`,
      password: "baddate-password-12",
      nickname: "날짜 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "2020-02-30",
    });
    check(
      "register under 14 rejected (403) and invalid birthdate rejected (400)",
      young.status === 403 && badDate.status === 400,
      `young=${young.status} badDate=${badDate.status}`
    );
  }

  // --- 연령 게이트: 만 15세 회원은 part2(만14세+) 가능, part1(만18세+) 불가 ---
  {
    const teen = new Client(baseUrl);
    const teenYear = new Date().getFullYear() - 15;
    await teen.post("/api/auth/register", {
      email: `teen-${Date.now()}@example.com`,
      password: "teen-password-12",
      nickname: "십대 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${teenYear}-06-15`,
    });
    const part1Try = await teen.post("/api/agendas/part1/reflections", {
      body: "십대 회원이 성인 아젠다에 제출을 시도하는 문장입니다.",
    });
    const part2Try = await teen.post("/api/agendas/part2/reflections", {
      body: "십대 회원이 허용 아젠다에 제출하는 사색 문장입니다. 충분히 깁니다.",
    });
    const part2View = await teen.get("/api/agendas/part2");
    check(
      "age gate: teen blocked from adult part1 (403), allowed in part2 (201)",
      part1Try.status === 403 &&
        part2Try.status === 201 &&
        part2View.json?.unlocked === true,
      `part1=${part1Try.status} part2=${part2Try.status} view=${part2View.json?.unlocked}`
    );
  }

  // --- 성인 판정 경계 (청소년보호법 기준): 만 19세가 되는 해의 1월 1일부터 성인 ---
  // 2026년 기준: (현재연도-19)년 12월 31일생은 성인, 다음 해 1월 1일생은 미성년입니다.
  // 예) 2026년이면 2007.12.31.생 성인 / 2008.01.01.생 미성년, 2027.01.01.부터 2008년생 전체 성인.
  {
    const cutoffYear = new Date().getFullYear() - 19;
    const adultEdge = new Client(baseUrl);
    await adultEdge.post("/api/auth/register", {
      email: `adultedge-${Date.now()}@example.com`,
      password: "adultedge-password-12",
      nickname: "경계 성인 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${cutoffYear}-12-31`,
    });
    const adultTry = await adultEdge.post("/api/agendas/part1/reflections", {
      body: "만 19세가 되는 해에 성인으로 인정되는 회원의 사색 문장입니다.",
    });
    const adultView = await adultEdge.get("/api/agendas/part1");

    const minorEdge = new Client(baseUrl);
    await minorEdge.post("/api/auth/register", {
      email: `minoredge-${Date.now()}@example.com`,
      password: "minoredge-password-12",
      nickname: "경계 미성년 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${cutoffYear + 1}-01-01`,
    });
    const minorTry = await minorEdge.post("/api/agendas/part1/reflections", {
      body: "아직 성인 연령에 닿지 않은 회원의 사색 문장입니다. 차단되어야 합니다.",
    });
    check(
      "adult boundary: Dec 31 of cutoff year is adult, Jan 1 next year is minor",
      adultTry.status === 201 &&
        adultView.json?.unlocked === true &&
        minorTry.status === 403,
      `adult=${adultTry.status} view=${adultView.json?.unlocked} minor=${minorTry.status}`
    );
  }

  // --- 가입 경계: 만 14세 생일 당일 가입 가능, 전날은 불가 ---
  {
    const now = new Date();
    const y = now.getFullYear() - 14;
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const onBirthday = new Client(baseUrl);
    const okTry = await onBirthday.post("/api/auth/register", {
      email: `fourteen-${Date.now()}@example.com`,
      password: "fourteen-password-12",
      nickname: "만14세 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${y}-${mm}-${dd}`,
    });
    const tomorrow = new Date(now.getFullYear() - 14, now.getMonth(), now.getDate() + 1);
    const by = tomorrow.getFullYear();
    const bm = String(tomorrow.getMonth() + 1).padStart(2, "0");
    const bd = String(tomorrow.getDate()).padStart(2, "0");
    const earlyTry = await guest.post("/api/auth/register", {
      email: `early14-${Date.now()}@example.com`,
      password: "early14-password-12",
      nickname: "가입 하루 빠른 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${by}-${bm}-${bd}`,
    });
    check(
      "signup boundary: allowed on 14th birthday, blocked until the day before",
      okTry.status === 201 && earlyTry.status === 403,
      `onBirthday=${okTry.status} dayBefore=${earlyTry.status}`
    );
  }

  // --- 로그아웃 후 me=null ---
  {
    const out = await user.post("/api/auth/logout", {});
    const me = await user.get("/api/auth/me");
    check(
      "logout then me returns user:null",
      out.status === 200 &&
        out.json?.ok === true &&
        me.status === 200 &&
        me.json?.user === null,
      `logout=${out.status} me=${me.status} body=${me.text.slice(0, 300)}`
    );
  }

  // --- 무료체험 멱등성: 같은 키 재사용 시 같은 신청 반환, 다른 회원은 새 신청 (ADV-001-05) ---
  {
    const idem = new Client(baseUrl);
    await idem.post("/api/auth/register", {
      email: `idem-${Date.now()}@example.com`,
      password: "idem-password-12",
      nickname: "멱등 테스터 일",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-03-03",
    });
    const key = `smoke-idem-${Date.now()}`;
    const first = await idem.post("/api/applications", { source: "smoke-idempotency", idempotencyKey: key });
    const second = await idem.post("/api/applications", { source: "smoke-idempotency", idempotencyKey: key });
    const otherOwner = new Client(baseUrl);
    await otherOwner.post("/api/auth/register", {
      email: `idemother-${Date.now()}@example.com`,
      password: "idemother-password-12",
      nickname: "멱등 테스터 이",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-04-04",
    });
    const other = await otherOwner.post("/api/applications", { source: "smoke-idempotency-other", idempotencyKey: key });
    check(
      "application idempotency: same key returns same application, other owner gets fresh one",
      first.status === 201 &&
        second.status === 201 &&
        first.json?.application?.id &&
        first.json.application.id === second.json?.application?.id &&
        second.json?.idempotentReplay === true &&
        first.json?.trial?.endsAt &&
        first.json?.user?.membershipStatus === "trial" &&
        other.status === 201 &&
        other.json?.application?.id &&
        other.json.application.id !== first.json.application.id &&
        other.json?.idempotentReplay !== true,
      `first=${first.status} second=${second.status} replay=${second.json?.idempotentReplay} trial=${first.json?.user?.membershipStatus} other=${other.status}/${other.json?.application?.id} otherReplay=${other.json?.idempotentReplay}`
    );
  }

  // --- 무료체험 Rate Limit: 같은 회원이 분당 5회 초과 시 429 ---
  {
    const limited = new Client(baseUrl);
    await limited.post("/api/auth/register", {
      email: `ratelimit-${Date.now()}@example.com`,
      password: "ratelimit-password-12",
      nickname: "제한 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-06-06",
    });
    let lastStatus = null;
    for (let i = 0; i < 7; i++) {
      const r = await limited.post("/api/applications", { source: "smoke-ratelimit" });
      lastStatus = r.status;
    }
    check(
      "application rate limit: 6th+ request in a minute returns 429",
      lastStatus === 429,
      `last=${lastStatus}`
    );
  }

  // --- 관리자 대댓글 숨김: 토큰 필수, 숨긴 대댓글은 목록에서 제외 ---
  {
    // 먼저 성인 테스터로 로그인해 part2 글에 대댓글을 남깁니다.
    const replier = new Client(baseUrl);
    const replierEmail = `replier-${Date.now()}@example.com`;
    await replier.post("/api/auth/register", {
      email: replierEmail,
      password: "replier-password-12",
      nickname: "대댓글 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1988-08-08",
    });
    await replier.post("/api/agendas/part2/reflections", {
      body: "대댓글 숨김 테스트를 위한 성인 테스터의 사색 문장입니다.",
    });
    const view = await replier.get("/api/agendas/part2");
    const targetPost = (view.json?.posts || []).find((p) => !p.mine) || view.json?.posts?.[0];
    const created = await replier.post(`/api/posts/${targetPost.id}/replies`, {
      body: "숨김 테스트 대상 대댓글입니다. 곧 숨겨질 예정입니다.",
    });
    const replyId = created.json?.reply?.id;
    const denied = await replier.patch(`/api/admin/replies/${replyId}/hide`, {}, { "x-admin-token": "wrong-token" });
    const hidden = await replier.patch(`/api/admin/replies/${replyId}/hide`, {}, { "x-admin-token": adminToken });
    const after = await replier.get("/api/agendas/part2");
    const allReplyIds = (after.json?.posts || []).flatMap((p) => (p.replies || []).map((r) => r.id));
    check(
      "admin reply hide requires token and removes reply from list",
      created.status === 201 &&
        denied.status === 401 &&
        hidden.status === 200 &&
        hidden.json?.reply?.hidden === true &&
        !allReplyIds.includes(replyId),
      `created=${created.status} denied=${denied.status} hidden=${hidden.status}`
    );
  }

  // --- 회원 탈퇴: 본인 목록 조회 → 선택 파기 → 익명 보존, 세션 무효화 ---
  {
    const leaver = new Client(baseUrl);
    const leaverEmail = `leaver-${Date.now()}@example.com`;
    await leaver.post("/api/auth/register", {
      email: leaverEmail,
      password: "leaver-password-12",
      nickname: "탈퇴 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1992-12-24",
    });
    await leaver.post("/api/agendas/part2/reflections", {
      body: "탈퇴 후에도 익명으로 남을 사색 문장입니다. 충분히 깁니다.",
    });
    await leaver.post("/api/agendas/part3/reflections", {
      body: "탈퇴 시 파기할 사색 문장입니다. 이 글은 삭제되어야 합니다.",
    });
    const mine = await leaver.get("/api/users/me/posts");
    const part3Post = (mine.json?.posts || []).find((p) => p.agendaKey === "part3");
    // 잘못된 비밀번호로는 탈퇴할 수 없습니다.
    const wrongPw = await leaver.post("/api/users/me/withdraw", { password: "wrong-password-99" });
    const withdrawn = await leaver.post("/api/users/me/withdraw", {
      password: "leaver-password-12",
      destroyPostIds: part3Post ? [part3Post.id] : [],
    });
    const meAfter = await leaver.get("/api/auth/me");
    // 다른 성인 계정으로 part2를 열어 보존 글의 익명 표시를 확인합니다.
    const viewer = new Client(baseUrl);
    await viewer.post("/api/auth/register", {
      email: `viewer-${Date.now()}@example.com`,
      password: "viewer-password-12",
      nickname: "열람 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-05-05",
    });
    await viewer.post("/api/agendas/part2/reflections", {
      body: "탈퇴 테스터의 보존 글을 확인하기 위한 열람자 사색입니다.",
    });
    const part2 = await viewer.get("/api/agendas/part2");
    const preserved = (part2.json?.posts || []).find((p) => (p.body || "").includes("익명으로 남을"));
    check(
      "withdrawal: wrong password blocked, posts anonymized, chosen post destroyed, session invalidated",
      mine.status === 200 &&
        (mine.json?.posts || []).length >= 2 &&
        wrongPw.status === 401 &&
        withdrawn.status === 200 &&
        withdrawn.json?.destroyedPosts === 1 &&
        meAfter.json?.user === null &&
        preserved &&
        preserved.nickname === "탈퇴한 회원",
      `mine=${mine.status} wrongPw=${wrongPw.status} withdrawn=${withdrawn.status} me=${meAfter.json?.user} preserved=${preserved?.nickname}`
    );
  }

  // --- 논총 동의 철회: false로 바꾸면 동의 상태가 해제됨 ---
  {
    const consentUser = new Client(baseUrl);
    await consentUser.post("/api/auth/register", {
      email: `consent-${Date.now()}@example.com`,
      password: "consent-password-12",
      nickname: "동의 테스터",
      termsConsent: true,
      privacyConsent: true,
      nontongConsent: true,
      birthDate: "1996-02-02",
    });
    const off = await consentUser.patch("/api/users/me/nontong-consent", { nontongConsent: false });
    const on = await consentUser.patch("/api/users/me/nontong-consent", { nontongConsent: true });
    check(
      "nontong consent toggle updates public user",
      off.status === 200 &&
        on.status === 200 &&
        off.json?.user?.nontongConsent === false &&
        on.json?.user?.nontongConsent === true,
      `off=${off.status}/${off.json?.user?.nontongConsent} on=${on.status}/${on.json?.user?.nontongConsent}`
    );
  }

  // --- ADV-001 회귀: 생년월일 누락 가입 거부, 연령 안내 우선순위, 탈퇴 2연속, 타인 댓글 보존, 멱등성 소유권 ---
  {
    // 1) 생년월일 누락/null/빈 문자열은 모두 400이어야 합니다.
    const noBirth = await guest.post("/api/auth/register", {
      email: `nobirth-${Date.now()}@example.com`,
      password: "nobirth-password-12",
      nickname: "생일 없는 테스터",
      termsConsent: true,
      privacyConsent: true,
    });
    const nullBirth = await guest.post("/api/auth/register", {
      email: `nullbirth-${Date.now()}@example.com`,
      password: "nullbirth-password-12",
      nickname: "널 생일 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: null,
    });
    const emptyBirth = await guest.post("/api/auth/register", {
      email: `emptybirth-${Date.now()}@example.com`,
      password: "emptybirth-password-12",
      nickname: "빈 생일 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "  ",
    });
    check(
      "ADV-001: register without birthDate rejected (400)",
      noBirth.status === 400 && nullBirth.status === 400 && emptyBirth.status === 400,
      `missing=${noBirth.status} null=${nullBirth.status} empty=${emptyBirth.status}`
    );
  }

  {
    // 2) 성인 제한 아젠다의 상세 응답은 사색 유무와 무관하게 age_restricted를 먼저 반환해야 합니다.
    const minor = new Client(baseUrl);
    await minor.post("/api/auth/register", {
      email: `advminor-${Date.now()}@example.com`,
      password: "advminor-password-12",
      nickname: "안내 미성년 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: `${new Date().getFullYear() - 16}-04-04`,
    });
    const detail = await minor.get("/api/agendas/part1");
    check(
      "ADV-001: minor sees age_restricted before reflection form",
      detail.status === 200 &&
        detail.json?.reason === "age_restricted" &&
        detail.json?.restriction === "adult" &&
        !("posts" in (detail.json || {})),
      `reason=${detail.json?.reason} restriction=${detail.json?.restriction}`
    );
  }

  {
    // 3) 두 번째 탈퇴도 성공해야 합니다(탈퇴 닉네임 UNIQUE 충돌 회귀).
    const secondLeaver = new Client(baseUrl);
    await secondLeaver.post("/api/auth/register", {
      email: `leaver2-${Date.now()}@example.com`,
      password: "leaver2-password-12",
      nickname: "두번째 탈퇴 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-09-09",
    });
    await secondLeaver.post("/api/agendas/part2/reflections", {
      body: "두 번째 탈퇴자도 익명으로 보존되어야 하는 사색 문장입니다.",
    });
    const secondOut = await secondLeaver.post("/api/users/me/withdraw", {
      password: "leaver2-password-12",
      destroyPostIds: [],
    });
    const secondMe = await secondLeaver.get("/api/auth/me");
    check(
      "ADV-001: second withdrawal also succeeds",
      secondOut.status === 200 && secondMe.json?.user === null,
      `withdraw=${secondOut.status} me=${secondMe.json?.user}`
    );
  }

  {
    // 4) 본인 글을 파기해도 타인의 대댓글은 보존되어야 합니다.
    const author = new Client(baseUrl);
    await author.post("/api/auth/register", {
      email: `advhost-${Date.now()}@example.com`,
      password: "advhost-password-12",
      nickname: "파기 대상 글 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1987-07-07",
    });
    await author.post("/api/agendas/part2/reflections", {
      body: "타인 대댓글 보존 테스트를 위한 호스트 사색 문장입니다.",
    });
    const guestReply = new Client(baseUrl);
    await guestReply.post("/api/auth/register", {
      email: `advguest-${Date.now()}@example.com`,
      password: "advguest-password-12",
      nickname: "보존 대댓글 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1989-10-10",
    });
    await guestReply.post("/api/agendas/part2/reflections", {
      body: "호스트 글에 달린 타인 대댓글 보존 확인용 사색 문장입니다.",
    });
    const hostView = await guestReply.get("/api/agendas/part2");
    const hostPost = (hostView.json?.posts || []).find((p) => (p.body || "").includes("호스트 사색"));
    const replyCreate = await guestReply.post(`/api/posts/${hostPost.id}/replies`, {
      body: "호스트가 탈퇴하며 파기해도 남아 있어야 하는 타인 대댓글입니다.",
    });
    const otherReplyId = replyCreate.json?.reply?.id;
    const authorMine = await author.get("/api/users/me/posts");
    const ownPart2 = (authorMine.json?.posts || []).find((p) => p.agendaKey === "part2");
    const authorWithdraw = await author.post("/api/users/me/withdraw", {
      password: "advhost-password-12",
      destroyPostIds: ownPart2 ? [ownPart2.id] : [],
    });
    // 호스트 글이 사라지면 그 글 아래 대댓글도 함께 보이지 않는 것이 정상입니다.
    // 핵심 회귀는 'author의 명시적 destory 범위 밖에서 타인 ID를 넣었을 때 지워지지 않는 것'입니다.
    // 여기서는 호스트가 타인 글 ID를 파기 목록에 넣어도 타인 댓글이 살아남는지를 추가로 확인합니다.
    const attacker = new Client(baseUrl);
    await attacker.post("/api/auth/register", {
      email: `advattacker-${Date.now()}@example.com`,
      password: "advattacker-password-12",
      nickname: "파기 시도 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1985-05-15",
    });
    await attacker.post("/api/agendas/part2/reflections", {
      body: "타인 글 파기 시도를 막기 위한 공격자 사색 문장입니다. 충분히 깁니다.",
    });
    const attackWithdraw = await attacker.post("/api/users/me/withdraw", {
      password: "advattacker-password-12",
      destroyPostIds: hostPost ? [hostPost.id] : [],
    });
    const survivorView = await guestReply.get("/api/agendas/part2");
    const allBodies = (survivorView.json?.posts || []).map((p) => p.body || "").join("\n");
    check(
      "ADV-001: destroying own post does not delete others replies via foreign id",
      replyCreate.status === 201 &&
        authorWithdraw.status === 200 &&
        attackWithdraw.status === 200 &&
        attackWithdraw.json?.destroyedPosts === 0 &&
        allBodies.includes("호스트 사색") === false,
      `reply=${replyCreate.status} hostOut=${authorWithdraw.status} attackOut=${attackWithdraw.status}/${attackWithdraw.json?.destroyedPosts} otherReply=${otherReplyId}`
    );
  }

  {
    // 닉네임 최소 2자, 비밀번호 최소 6자
    const oneChar = await guest.post("/api/auth/register", {
      email: `onechar-${Date.now()}@example.com`,
      password: "six123",
      nickname: "가",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "2000-01-01",
    });
    const shortPw = await guest.post("/api/auth/register", {
      email: `shortpw-${Date.now()}@example.com`,
      password: "12345",
      nickname: "짧은비번",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "2000-01-01",
    });
    const sixPw = new Client(baseUrl);
    const sixOk = await sixPw.post("/api/auth/register", {
      email: `sixpw-${Date.now()}@example.com`,
      password: "123456",
      nickname: "여섯자리",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "2000-01-01",
    });
    check(
      "policy: nickname min 2 chars, password min 6 chars",
      oneChar.status === 400 && shortPw.status === 400 && sixOk.status === 201,
      `oneChar=${oneChar.status} shortPw=${shortPw.status} sixOk=${sixOk.status}`
    );
  }

  {
    // 닉네임 중복조회 API
    const probe = new Client(baseUrl);
    await probe.post("/api/auth/register", {
      email: `probe-${Date.now()}@example.com`,
      password: "probe-12",
      nickname: "중복조회대상",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1999-09-09",
    });
    const taken = await guest.post("/api/auth/nickname/check", { nickname: "중복조회대상" });
    const free = await guest.post("/api/auth/nickname/check", { nickname: "사용가능닉네임" });
    check(
      "nickname check: taken and available",
      taken.status === 200 && taken.json?.taken === true && taken.json?.message === "현재 사용중인 닉네임입니다." &&
        free.status === 200 && free.json?.available === true && free.json?.message === "사용 가능한 닉네임입니다.",
      `taken=${taken.status}/${taken.json?.taken} free=${free.status}/${free.json?.available}`
    );
  }

  {
    // 로그인 잠금: 5회 실패 후 3시간 잠금 (429), 올바른 비밀번호도 차단
    const lockEmail = `lock-${Date.now()}@example.com`;
    const lockUser = new Client(baseUrl);
    await lockUser.post("/api/auth/register", {
      email: lockEmail,
      password: "correct-12",
      nickname: "잠금 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1998-08-08",
    });
    await lockUser.post("/api/auth/logout", {});
    let statuses = [];
    for (let i = 0; i < 5; i++) {
      const r = await guest.post("/api/auth/login", { email: lockEmail, password: "wrong-12" });
      statuses.push(r.status);
    }
    const lockedTry = await guest.post("/api/auth/login", { email: lockEmail, password: "correct-12" });
    check(
      "login lock: 5 failures lock for 3 hours (429)",
      statuses.slice(0, 4).every((s) => s === 401) && statuses[4] === 429 && lockedTry.status === 429,
      `statuses=${statuses.join(",")} locked=${lockedTry.status}`
    );
  }

  {
    // 마스터 승격(이메일 인증, PR #4): 가입만으로는 role='user' — 인증 확인 후에만 마스터가 됩니다.
    const { DatabaseSync } = await import("node:sqlite");
    const master = new Client(baseUrl);
    const smtpStart = smtpReceived.length;
    const masterReg = await master.post("/api/auth/register", {
      email: "master-smoke@example.com",
      password: "master-12",
      nickname: "마스터 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-01",
    });
    const preVerifyMembers = await master.get("/api/master/members");
    const verifyMail = smtpReceived
      .slice(smtpStart)
      .map((m) => String(m))
      .find((m) => m.includes("#verify-email=")) || "";
    const verifyToken = verifyMail.match(/#verify-email=([A-Za-z0-9_-]+)/)?.[1] || "";
    check(
      "master verification (1): MASTER_EMAIL signup is role='user', not master until verified",
      masterReg.status === 201 &&
        masterReg.json?.user?.role === "user" &&
        masterReg.json?.user?.isMaster === false &&
        masterReg.json?.user?.emailVerified === false &&
        masterReg.json?.user?.masterVerificationPending === true &&
        masterReg.json?.emailVerification?.requested === true &&
        masterReg.json?.emailVerification?.sent === true &&
        preVerifyMembers.status === 403 &&
        !!verifyToken &&
        verifyMail.includes("마스터 이메일 인증"),
      `reg=${masterReg.status} role=${masterReg.json?.user?.role} isMaster=${masterReg.json?.user?.isMaster} pending=${masterReg.json?.user?.masterVerificationPending} members=${preVerifyMembers.status} token=${!!verifyToken} body=${masterReg.text.slice(0, 300)}`
    );

    const target = new Client(baseUrl);
    await target.post("/api/auth/register", {
      email: `masttarget-${Date.now()}@example.com`,
      password: "target-old-12",
      nickname: "마스터대상 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1995-05-05",
    });
    const confirm = await guest.post("/api/auth/verify-email/confirm", { token: verifyToken });
    const masterMe = await master.get("/api/auth/me");
    const members = await master.get("/api/master/members");
    const found = (members.json?.members || []).find((m) => (m.nickname || "").includes("마스터대상"));
    const targetId = found?.id;
    const denied = await target.get("/api/master/members");
    const adjusted = targetId
      ? await master.patch(`/api/master/members/${targetId}/membership`, { hours: 24 })
      : { status: 0, json: {} };
    const reset = targetId
      ? await master.post(`/api/master/members/${targetId}/reset-password`, { newPassword: "reset-12" })
      : { status: 0, json: {} };
    const relogin = targetId
      ? await guest.post("/api/auth/login", { email: found.email, password: "reset-12" })
      : { status: 0, json: {} };
    const resetMaster = await master.post(`/api/master/members/${masterReg.json?.user?.id}/reset-password`, { newPassword: "hack-123" });
    const masterDb = new DatabaseSync(dbPath);
    masterDb.exec("PRAGMA busy_timeout = 5000;");
    const masterRow = masterDb.prepare("SELECT role, email_verified_at FROM users WHERE id = ?").get(masterReg.json?.user?.id);
    const masterTokRow = masterDb.prepare("SELECT purpose, used_at, attempts FROM email_verifications WHERE user_id = ?").get(masterReg.json?.user?.id);
    masterDb.close();
    check(
      "master verification (2): confirm promotes to master, sets email_verified_at, master endpoints succeed",
      confirm.status === 200 &&
        confirm.json?.user?.isMaster === true &&
        confirm.json?.user?.role === "master" &&
        confirm.json?.user?.emailVerified === true &&
        masterMe.json?.user?.isMaster === true &&
        masterRow?.role === "master" &&
        typeof masterRow?.email_verified_at === "string" && masterRow.email_verified_at.length > 0 &&
        masterTokRow?.purpose === "master_promotion" && typeof masterTokRow?.used_at === "string" &&
        members.status === 200 && !!found && !!found.email && denied.status === 403 &&
        adjusted.status === 200 && adjusted.json?.user?.membershipStatus === "trial" &&
        reset.status === 200 && relogin.status === 200 && resetMaster.status === 400,
      `confirm=${confirm.status} master=${confirm.json?.user?.role} meMaster=${masterMe.json?.user?.isMaster} row=${JSON.stringify(masterRow)} members=${members.status} denied=${denied.status} adjusted=${adjusted.status}/${adjusted.json?.user?.membershipStatus} reset=${reset.status} relogin=${relogin.status} resetMaster=${resetMaster.status}`
    );
    const reuseConfirm = await guest.post("/api/auth/verify-email/confirm", { token: verifyToken });
    check(
      "master verification (4): reused token is rejected",
      reuseConfirm.status === 400,
      `reuse=${reuseConfirm.status} body=${reuseConfirm.text.slice(0, 200)}`
    );
  }

  // --- PR #6: 논총 2차활용 동의자 서버 필터 (마스터 전용 후보 조회) ---
  {
    // 논총 발행(PDF/ePub) 자체는 아직 없고, 발행 전 후보 목록을 서버 쿼리에서 동의자 글만 골라 내려주는지 검증합니다.
    // 포함 조건: 글 숨김 아님 + 작성자 논총 동의(nontong_consent=1) + 탈퇴 아님 + 시드 샘플 아님.
    // (한국어 제목·닉네임 확인을 위해 part2·part3 아젠다를 씁니다. 이 시점의 마스터는 방금 이메일 인증을 마친 계정입니다.)
    const { DatabaseSync } = await import("node:sqlite");
    const anthMaster = new Client(baseUrl);
    const anthLogin = await anthMaster.post("/api/auth/login", { email: "master-smoke@example.com", password: "master-12" });
    const anthStamp = Date.now();
    const registerAnth = async (label, nickname, nontongConsent, agendaKey, body) => {
      const client = new Client(baseUrl);
      const email = `anth-${label}-${anthStamp}@example.com`;
      const reg = await client.post("/api/auth/register", {
        email,
        password: "anth-password-12",
        nickname,
        termsConsent: true,
        privacyConsent: true,
        nontongConsent,
        birthDate: "1990-03-03",
      });
      const refl = await client.post(`/api/agendas/${agendaKey}/reflections`, { body });
      return { client, email, userId: reg.json?.user?.id || null, postId: refl.json?.reflection?.id || null, status: refl.status };
    };
    const anthYes = await registerAnth("yes", "논총동의작성자", true, "part2", "논총 동의자 필터 검증용 사색 글입니다. 동의한 작성자의 글입니다.");
    const anthNo = await registerAnth("no", "논총미동의작성자", false, "part2", "논총 미동의 작성자의 사색 글입니다. 발행 후보에서 빠져야 합니다.");
    const anthWithdraw = await registerAnth("withdraw", "논총탈퇴작성자", true, "part3", "탈퇴 뒤에도 익명으로 남는 사색 글입니다. 논총 후보에서는 빠져야 합니다.");
    const anthHidden = await registerAnth("hidden", "논총숨김작성자", true, "part3", "운영자가 숨긴 사색 글입니다. 논총 후보에서 빠져야 합니다.");

    const anonClient = new Client(baseUrl);
    const guestCandidates = await anonClient.get("/api/master/anthology/candidates");
    const memberCandidates = await anthYes.client.get("/api/master/anthology/candidates");
    check(
      "anthology filter: candidates endpoint is master-only (guest 401, member 403)",
      anthLogin.status === 200 && guestCandidates.status === 401 && memberCandidates.status === 403,
      `login=${anthLogin.status} guest=${guestCandidates.status} member=${memberCandidates.status}`
    );

    const firstCandidates = await anthMaster.get("/api/master/anthology/candidates");
    const firstIds = (firstCandidates.json?.candidates || []).map((c) => c.postId);
    const anthSample = (firstCandidates.json?.candidates || []).find((c) => c.postId === anthYes.postId);
    check(
      "anthology filter: only consenting authors' visible posts are listed (non-consenting and seed samples excluded)",
      firstCandidates.status === 200 &&
        anthYes.status === 201 && anthNo.status === 201 && anthWithdraw.status === 201 && anthHidden.status === 201 &&
        firstIds.includes(anthYes.postId) &&
        firstIds.includes(anthWithdraw.postId) &&
        firstIds.includes(anthHidden.postId) &&
        !firstIds.includes(anthNo.postId) &&
        !firstIds.some((id) => typeof id === "string" && id.startsWith("seed-post-")) &&
        !!anthSample &&
        Object.keys(anthSample).sort().join(",") === "agendaKey,agendaTitle,authorNickname,body,createdAt,nontongConsentedAt,postId" &&
        anthSample.agendaKey === "part2" &&
        anthSample.agendaTitle === "2부 성과 사회와 프레카리아트" &&
        anthSample.authorNickname === "논총동의작성자" &&
        typeof anthSample.nontongConsentedAt === "string" &&
        !firstCandidates.text.includes(anthYes.email) &&
        !firstCandidates.text.includes("@example.com"),
      `first=${firstCandidates.status} ids=${firstIds.join(",")} yes=${anthYes.postId} no=${anthNo.postId} reflStatuses=${anthYes.status}/${anthNo.status}/${anthWithdraw.status}/${anthHidden.status} sample=${JSON.stringify(anthSample)} raw=${firstCandidates.text.slice(0, 300)}`
    );

    // 동의 철회 → 다음 조회에서 즉시 제외, 재동의 → 다시 포함(별도 스냅샷 없이 요청 시점 DB 상태를 읽음).
    const consentOff = await anthYes.client.patch("/api/users/me/nontong-consent", { nontongConsent: false });
    const afterOff = await anthMaster.get("/api/master/anthology/candidates");
    const offIds = (afterOff.json?.candidates || []).map((c) => c.postId);
    const consentOn = await anthYes.client.patch("/api/users/me/nontong-consent", { nontongConsent: true });
    const afterOn = await anthMaster.get("/api/master/anthology/candidates");
    const onIds = (afterOn.json?.candidates || []).map((c) => c.postId);
    check(
      "anthology filter: consent withdrawal removes the post on the next query and re-consent restores it",
      consentOff.status === 200 &&
        consentOn.status === 200 &&
        !offIds.includes(anthYes.postId) &&
        offIds.includes(anthWithdraw.postId) &&
        onIds.includes(anthYes.postId),
      `off=${consentOff.status} on=${consentOn.status} offHas=${offIds.includes(anthYes.postId)} onHas=${onIds.includes(anthYes.postId)}`
    );

    // 운영자 숨김(관리자 토큰) → 후보에서 제외.
    const anthHide = await guest.patch(
      `/api/admin/posts/${anthHidden.postId}/hide`,
      {},
      { "x-admin-token": adminToken }
    );
    const afterHide = await anthMaster.get("/api/master/anthology/candidates");
    const hideIds = (afterHide.json?.candidates || []).map((c) => c.postId);
    check(
      "anthology filter: admin-hidden post is excluded from candidates",
      anthHide.status === 200 && afterHide.status === 200 && !hideIds.includes(anthHidden.postId) && hideIds.includes(anthYes.postId),
      `hide=${anthHide.status} stillListed=${hideIds.includes(anthHidden.postId)} yesListed=${hideIds.includes(anthYes.postId)}`
    );

    // 작성자 탈퇴(글은 파기하지 않고 익명 보존) → 글이 남아 있어도 후보에서 제외.
    const anthWithdrawRes = await anthWithdraw.client.post("/api/users/me/withdraw", { password: "anth-password-12" });
    const afterWithdraw = await anthMaster.get("/api/master/anthology/candidates");
    const withdrawIds = (afterWithdraw.json?.candidates || []).map((c) => c.postId);
    const anthDb = new DatabaseSync(dbPath);
    anthDb.exec("PRAGMA busy_timeout = 5000;");
    const keptPost = anthDb.prepare("SELECT id, hidden_at, body FROM posts WHERE id = ?").get(anthWithdraw.postId);
    const withdrawnAuthor = anthDb.prepare("SELECT nontong_consent, withdrawn_at FROM users WHERE id = ?").get(anthWithdraw.userId);
    anthDb.close();
    check(
      "anthology filter: withdrawn author's kept post stays in DB but is excluded from candidates",
      anthWithdrawRes.status === 200 &&
        afterWithdraw.status === 200 &&
        !!keptPost &&
        keptPost.hidden_at === null &&
        typeof keptPost.body === "string" && keptPost.body.length > 0 &&
        !!withdrawnAuthor && typeof withdrawnAuthor.withdrawn_at === "string" && withdrawnAuthor.nontong_consent === 0 &&
        !withdrawIds.includes(anthWithdraw.postId),
      `withdraw=${anthWithdrawRes.status} kept=${!!keptPost} hiddenAt=${keptPost?.hidden_at} author=${JSON.stringify(withdrawnAuthor)} stillListed=${withdrawIds.includes(anthWithdraw.postId)}`
    );
  }

  // --- PR #7: 신고·모더레이션 관리자 API + Phase T 지표 로깅 + 논총 후보 페이지네이션 ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const stamp = Date.now();
    const master = new Client(baseUrl);
    const mLogin = await master.post("/api/auth/login", { email: "master-smoke@example.com", password: "master-12" });
    const masterMe = await master.get("/api/auth/me");
    const masterId = masterMe.json?.user?.id || null;

    const registerPoster = async (label, nickname, nontongConsent, agendaKey, body) => {
      const client = new Client(baseUrl);
      const email = `p7-${label}-${stamp}@example.com`;
      const reg = await client.post("/api/auth/register", {
        email,
        password: "p7-password-12",
        nickname,
        termsConsent: true,
        privacyConsent: true,
        nontongConsent,
        birthDate: "1990-04-04",
      });
      const refl = await client.post(`/api/agendas/${agendaKey}/reflections`, { body });
      return { client, email, userId: reg.json?.user?.id || null, postId: refl.json?.reflection?.id || null, status: refl.status };
    };
    const bodyA = "신고·숨김·복원 흐름 검증용 사색 글입니다. 신고 대상 글 A의 본문입니다.";
    const posterA = await registerPoster("a", "신고대상작성자", true, "part2", bodyA);
    const posterB = await registerPoster("b", "신고자둘", false, "part2", "신고자 B의 사색 글입니다. 베일 해제용 글입니다.");
    const posterC = await registerPoster("c", "논총후보작성자셋", true, "part2", "논총 후보 페이지네이션 검증용 사색 글 C입니다.");
    const posterD = await registerPoster("d", "논총후보작성자넷", true, "part2", "논총 후보 페이지네이션 검증용 사색 글 D입니다.");
    const posterE = await registerPoster("e", "논총후보작성자다섯", true, "part2", "논총 후보 페이지네이션 검증용 사색 글 E입니다.");

    // 신고 데이터: 같은 대상 글에 대한 중복 신고 2건(사건 1건) + 대댓글 신고 1건
    const rep1 = await posterB.client.post("/api/reports", { targetType: "post", targetId: posterA.postId, reason: "스팸·홍보 글이에요" });
    const rep2 = await posterB.client.post("/api/reports", { targetType: "post", targetId: posterA.postId, reason: "부적절한 표현이 있어요" });
    const report1Id = rep1.json?.report?.id || null;
    const report2Id = rep2.json?.report?.id || null;
    const replyRes = await posterB.client.post(`/api/posts/${posterA.postId}/replies`, { body: "신고 대상 대댓글입니다. 숨김·복원 검증용 대댓글입니다." });
    const replyId = replyRes.json?.reply?.id || null;
    const repReply1 = await posterA.client.post("/api/reports", { targetType: "reply", targetId: replyId, reason: "개인정보가 포함됐어요" });
    const replyReport1Id = repReply1.json?.report?.id || null;

    // 1) 권한: 마스터 전용(비로그인 401, 일반 회원 403)
    const anon = new Client(baseUrl);
    const guestReports = await anon.get("/api/master/reports");
    const memberReports = await posterA.client.get("/api/master/reports");
    const guestMetrics = await anon.get("/api/master/metrics");
    const memberMetrics = await posterA.client.get("/api/master/metrics");
    const guestAction = await anon.post(`/api/master/reports/${report1Id}/action`, { action: "dismiss" });
    const memberAction = await posterA.client.post(`/api/master/reports/${report1Id}/action`, { action: "dismiss" });
    check(
      "PR #7 auth: reports/metrics/action are master-only (guest 401, member 403)",
      mLogin.status === 200 && !!masterId &&
        rep1.status === 201 && rep2.status === 201 && replyRes.status === 201 && repReply1.status === 201 &&
        guestReports.status === 401 && memberReports.status === 403 &&
        guestMetrics.status === 401 && memberMetrics.status === 403 &&
        guestAction.status === 401 && memberAction.status === 403,
      `login=${mLogin.status} rep=${rep1.status}/${rep2.status}/${replyRes.status}/${repReply1.status} reports=${guestReports.status}/${memberReports.status} metrics=${guestMetrics.status}/${memberMetrics.status} action=${guestAction.status}/${memberAction.status}`
    );

    // 2) 목록: 필터·페이지네이션·불필요한 개인정보 미포함
    const listAll = await master.get("/api/master/reports?limit=200");
    const allReports = listAll.json?.reports || [];
    const postReports = allReports.filter((r) => r.targetId === posterA.postId);
    const replyReports = allReports.filter((r) => r.targetId === replyId);
    const item1 = postReports.find((r) => r.id === report1Id);
    check(
      "PR #7 reports: master lists reports with target context, no reporter PII or email",
      listAll.status === 200 &&
        postReports.length === 2 &&
        replyReports.length === 1 &&
        !!item1 &&
        item1.status === "received" &&
        item1.targetType === "post" &&
        item1.reason === "스팸·홍보 글이에요" &&
        Object.keys(item1).sort().join(",") === "createdAt,id,reason,status,target,targetId,targetType" &&
        item1.target &&
        item1.target.exists === true &&
        item1.target.hidden === false &&
        item1.target.body === bodyA &&
        item1.target.authorNickname === "신고대상작성자" &&
        item1.target.agendaKey === "part2" &&
        item1.target.agendaTitle === "2부 성과 사회와 프레카리아트" &&
        typeof listAll.json.total === "number" &&
        listAll.json.limit === 200 && listAll.json.offset === 0 &&
        !listAll.text.includes(posterB.email) &&
        !listAll.text.includes(posterA.email) &&
        !listAll.text.includes("@example.com") &&
        !listAll.text.includes("reporter"),
      `status=${listAll.status} postReports=${postReports.length} replyReports=${replyReports.length} item=${JSON.stringify(item1)} total=${listAll.json?.total} raw=${listAll.text.slice(0, 240)}`
    );

    const byStatus = await master.get("/api/master/reports?status=received&limit=200");
    const byReason = await master.get(`/api/master/reports?reason=${encodeURIComponent("스팸·홍보 글이에요")}&limit=200`);
    const byBadStatus = await master.get("/api/master/reports?status=bogus");
    const page1 = await master.get("/api/master/reports?limit=1&offset=0");
    const page2 = await master.get("/api/master/reports?limit=1&offset=1");
    const capped = await master.get("/api/master/reports?limit=999&offset=-5");
    const fallback = await master.get("/api/master/reports?limit=abc&offset=xyz");
    check(
      "PR #7 reports: status/reason filters and pagination (limit cap 200, offset clamp, invalid → default)",
      byStatus.status === 200 &&
        (byStatus.json?.reports || []).every((r) => r.status === "received") &&
        (byStatus.json?.reports || []).some((r) => r.id === report1Id) &&
        byReason.status === 200 &&
        (byReason.json?.reports || []).length >= 1 &&
        (byReason.json?.reports || []).every((r) => r.reason === "스팸·홍보 글이에요") &&
        (byReason.json?.reports || []).some((r) => r.id === report1Id) &&
        !(byReason.json?.reports || []).some((r) => r.id === report2Id) &&
        byBadStatus.status === 400 &&
        page1.status === 200 && (page1.json?.reports || []).length === 1 && page1.json?.limit === 1 && page1.json?.offset === 0 &&
        page1.json?.hasMore === (page1.json?.total > 1) &&
        page2.status === 200 && (page2.json?.reports || []).length === (page2.json?.total > 1 ? 1 : 0) &&
        page2.json?.offset === 1 &&
        (page2.json?.reports?.[0]?.id || null) !== (page1.json?.reports?.[0]?.id || null) &&
        capped.status === 200 && capped.json?.limit === 200 && capped.json?.offset === 0 &&
        fallback.status === 200 && fallback.json?.limit === 50 && fallback.json?.offset === 0,
      `status=${byStatus.status} reason=${byReason.status}/${(byReason.json?.reports || []).length} bad=${byBadStatus.status} p1=${page1.status}/${page1.json?.reports?.length} p2=${page2.status}/${page2.json?.reports?.length} capped=${capped.json?.limit}/${capped.json?.offset} fallback=${fallback.json?.limit}/${fallback.json?.offset}`
    );

    // 3) 열람 감사 로그: 마스터 id + 필터/건수만 남고 본문·이메일 없음
    const readDb = () => {
      const conn = new DatabaseSync(dbPath);
      conn.exec("PRAGMA busy_timeout = 5000;");
      return conn;
    };
    const viewedDb = readDb();
    const viewedRows = viewedDb.prepare("SELECT user_id, detail FROM events WHERE type = 'master_reports_viewed'").all();
    viewedDb.close();
    const viewedDetail = viewedRows.map((r) => String(r.detail || "")).join("\n");
    check(
      "PR #7 audit: report list views are logged with master id and no body/email",
      viewedRows.length >= 1 &&
        viewedRows.every((r) => r.user_id === masterId) &&
        !viewedDetail.includes(bodyA) &&
        !viewedDetail.includes("@example.com") &&
        viewedDetail.includes("status_filter") &&
        viewedDetail.includes("reason_filtered"),
      `rows=${viewedRows.length} detail=${viewedDetail.slice(0, 300)}`
    );

    // 4) 숨김(hide): 대상 글 숨김 + 같은 대상 접수 신고 2건 일괄 hidden + 감사 로그
    const hideRes = await master.post(`/api/master/reports/${report1Id}/action`, { action: "hide" });
    const afterHideDb = readDb();
    const hiddenPostRow = afterHideDb.prepare("SELECT hidden_at, hidden_by FROM posts WHERE id = ?").get(posterA.postId);
    const hiddenReportRows = afterHideDb.prepare("SELECT id, status FROM reports WHERE target_type = 'post' AND target_id = ? ORDER BY id").all(posterA.postId);
    const hideAudit = afterHideDb.prepare("SELECT user_id, detail FROM events WHERE type = 'master_report_action' ORDER BY created_at DESC, rowid DESC LIMIT 1").get();
    afterHideDb.close();
    const hideAuditText = String(hideAudit?.detail || "");
    const visibleAfterHide = await posterB.client.get("/api/agendas/part2");
    const listedAfterHide = (visibleAfterHide.json?.posts || []).some((p) => p.id === posterA.postId);
    check(
      "PR #7 action hide: hides target post, transitions all received reports on same target, logs audit",
      hideRes.status === 200 &&
        hideRes.json?.report?.status === "hidden" &&
        hideRes.json?.target?.hidden === true &&
        hideRes.json?.affectedReports === 2 &&
        !!hiddenPostRow && typeof hiddenPostRow.hidden_at === "string" && hiddenPostRow.hidden_by === "admin" &&
        hiddenReportRows.length === 2 && hiddenReportRows.every((r) => r.status === "hidden") &&
        !!hideAudit && hideAudit.user_id === masterId &&
        hideAuditText.includes('"action":"hide"') &&
        hideAuditText.includes('"affected_reports":2') &&
        !hideAuditText.includes(bodyA) && !hideAuditText.includes("@example.com") &&
        visibleAfterHide.status === 200 && !listedAfterHide,
      `hide=${hideRes.status} body=${hideRes.text.slice(0, 240)} postRow=${JSON.stringify(hiddenPostRow)} reports=${JSON.stringify(hiddenReportRows)} audit=${hideAuditText} listedAfterHide=${listedAfterHide}`
    );

    // 5) 복원(restore): 숨김 해제 + hidden 신고 → dismissed + 감사 로그
    const restoreRes = await master.post(`/api/master/reports/${report1Id}/action`, { action: "restore" });
    const afterRestoreDb = readDb();
    const restoredPostRow = afterRestoreDb.prepare("SELECT hidden_at, hidden_by FROM posts WHERE id = ?").get(posterA.postId);
    const restoredReportRows = afterRestoreDb.prepare("SELECT id, status FROM reports WHERE target_type = 'post' AND target_id = ? ORDER BY id").all(posterA.postId);
    const restoreAudit = afterRestoreDb.prepare("SELECT user_id, detail FROM events WHERE type = 'master_report_action' ORDER BY created_at DESC, rowid DESC LIMIT 1").get();
    afterRestoreDb.close();
    const visibleAfterRestore = await posterB.client.get("/api/agendas/part2");
    const listedAfterRestore = (visibleAfterRestore.json?.posts || []).some((p) => p.id === posterA.postId);
    check(
      "PR #7 action restore: unhides target post, hidden reports → dismissed, logs audit",
      restoreRes.status === 200 &&
        restoreRes.json?.report?.status === "dismissed" &&
        restoreRes.json?.target?.hidden === false &&
        restoreRes.json?.affectedReports === 2 &&
        !!restoredPostRow && restoredPostRow.hidden_at === null && restoredPostRow.hidden_by === null &&
        restoredReportRows.length === 2 && restoredReportRows.every((r) => r.status === "dismissed") &&
        !!restoreAudit && restoreAudit.user_id === masterId &&
        String(restoreAudit.detail || "").includes('"action":"restore"') &&
        listedAfterRestore,
      `restore=${restoreRes.status} body=${restoreRes.text.slice(0, 240)} postRow=${JSON.stringify(restoredPostRow)} reports=${JSON.stringify(restoredReportRows)} listedAfterRestore=${listedAfterRestore}`
    );

    // 6) 기각(dismiss) + 상태 전이 오류(409)·잘못된 action(400)·없는 신고(404)
    const dismissRes = await master.post(`/api/master/reports/${replyReport1Id}/action`, { action: "dismiss" });
    const restoreAgain = await master.post(`/api/master/reports/${report1Id}/action`, { action: "restore" });
    const badAction = await master.post(`/api/master/reports/${report1Id}/action`, { action: "delete" });
    const missingReport = await master.post("/api/master/reports/no-such-report/action", { action: "dismiss" });
    const afterDismissDb = readDb();
    const dismissedReplyReport = afterDismissDb.prepare("SELECT status FROM reports WHERE id = ?").get(replyReport1Id);
    const replyRowAfterDismiss = afterDismissDb.prepare("SELECT hidden_at FROM replies WHERE id = ?").get(replyId);
    const dismissAudit = afterDismissDb.prepare("SELECT user_id, detail FROM events WHERE type = 'master_report_action' ORDER BY created_at DESC, rowid DESC LIMIT 1").get();
    afterDismissDb.close();
    check(
      "PR #7 action dismiss: dismisses reply report without hiding the reply; invalid/conflicting transitions rejected",
      dismissRes.status === 200 &&
        dismissRes.json?.report?.status === "dismissed" &&
        dismissRes.json?.affectedReports === 1 &&
        dismissedReplyReport?.status === "dismissed" &&
        replyRowAfterDismiss && replyRowAfterDismiss.hidden_at === null &&
        !!dismissAudit && dismissAudit.user_id === masterId &&
        String(dismissAudit.detail || "").includes('"action":"dismiss"') &&
        restoreAgain.status === 409 && badAction.status === 400 && missingReport.status === 404,
      `dismiss=${dismissRes.status}/${dismissRes.json?.report?.status} replyHiddenAt=${replyRowAfterDismiss?.hidden_at} restoreAgain=${restoreAgain.status} badAction=${badAction.status} missing=${missingReport.status}`
    );

    // 7) 대댓글 숨김·복원 경로: 새 신고 → hide → restore
    const repReply2 = await posterA.client.post("/api/reports", { targetType: "reply", targetId: replyId, reason: "부적절한 표현이 있어요" });
    const replyReport2Id = repReply2.json?.report?.id || null;
    const replyHideRes = await master.post(`/api/master/reports/${replyReport2Id}/action`, { action: "hide" });
    const afterReplyHideDb = readDb();
    const replyRowHidden = afterReplyHideDb.prepare("SELECT hidden_at FROM replies WHERE id = ?").get(replyId);
    afterReplyHideDb.close();
    const visibleAfterReplyHide = await posterB.client.get("/api/agendas/part2");
    const postAfterReplyHide = (visibleAfterReplyHide.json?.posts || []).find((p) => p.id === posterA.postId);
    const replyListedAfterHide = !!(postAfterReplyHide && (postAfterReplyHide.replies || []).some((rr) => rr.id === replyId));
    const replyRestoreRes = await master.post(`/api/master/reports/${replyReport2Id}/action`, { action: "restore" });
    const afterReplyRestoreDb = readDb();
    const replyRowRestored = afterReplyRestoreDb.prepare("SELECT hidden_at FROM replies WHERE id = ?").get(replyId);
    const replyReportRow = afterReplyRestoreDb.prepare("SELECT status FROM reports WHERE id = ?").get(replyReport2Id);
    afterReplyRestoreDb.close();
    const visibleAfterReplyRestore = await posterB.client.get("/api/agendas/part2");
    const postAfterReplyRestore = (visibleAfterReplyRestore.json?.posts || []).find((p) => p.id === posterA.postId);
    const replyListedAgain = !!(postAfterReplyRestore && (postAfterReplyRestore.replies || []).some((rr) => rr.id === replyId));
    check(
      "PR #7 action reply hide/restore: hides reply then restores it (report → dismissed)",
      repReply2.status === 201 &&
        replyHideRes.status === 200 && replyHideRes.json?.target?.hidden === true &&
        !!replyRowHidden && typeof replyRowHidden.hidden_at === "string" &&
        !replyListedAfterHide &&
        replyRestoreRes.status === 200 && replyRestoreRes.json?.report?.status === "dismissed" &&
        !!replyRowRestored && replyRowRestored.hidden_at === null &&
        replyReportRow?.status === "dismissed" &&
        replyListedAgain,
      `rep=${repReply2.status} hide=${replyHideRes.status} hiddenAt=${replyRowHidden?.hidden_at} listedAfterHide=${replyListedAfterHide} restore=${replyRestoreRes.status} restoredAt=${replyRowRestored?.hidden_at} report=${replyReportRow?.status} listedAgain=${replyListedAgain}`
    );

    // 8) Phase T: revisit 이벤트(가입 후 7일 안 다른 날 첫 재방문 1회) — 이메일·본문 없이 기록
    const revisitClient = new Client(baseUrl);
    const revisitEmail = `p7-revisit-${stamp}@example.com`;
    const revisitReg = await revisitClient.post("/api/auth/register", {
      email: revisitEmail,
      password: "p7-password-12",
      nickname: "재참여검증회원",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-04-04",
    });
    const revisitUserId = revisitReg.json?.user?.id || null;
    // 가입 당일 요청은 revisit 아님
    await revisitClient.get("/api/auth/me");
    const revisitDb0 = readDb();
    const revisitBefore = revisitDb0.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'revisit' AND user_id = ?").get(revisitUserId).c;
    revisitDb0.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(), revisitUserId);
    revisitDb0.close();
    const revisitMe = await revisitClient.get("/api/auth/me");
    await revisitClient.get("/api/auth/me");
    const revisitDb1 = readDb();
    const revisitRows = revisitDb1.prepare("SELECT user_id, detail FROM events WHERE type = 'revisit' AND user_id = ?").all(revisitUserId);
    const dupAgendaPost = revisitDb1.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'agenda_post'").get().c;
    const dupPreorder = revisitDb1.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'preorder_interest'").get().c;
    const existingReflectionEvents = revisitDb1.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'reflection_created' AND user_id = ?").get(posterA.userId).c;
    const existingReplyEvents = revisitDb1.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'reply_created' AND user_id = ?").get(posterB.userId).c;
    const existingApplicationEvents = revisitDb1.prepare("SELECT COUNT(*) AS c FROM events WHERE type = 'application_received'").get().c;
    revisitDb1.close();
    const revisitDetail = String(revisitRows[0]?.detail || "");
    check(
      "PR #7 Phase T: revisit logged once when returning within 7 days on another KST day, no email/body stored, no duplicate metric events",
      revisitReg.status === 201 &&
        revisitBefore === 0 &&
        revisitMe.status === 200 &&
        revisitRows.length === 1 &&
        revisitDetail === JSON.stringify({ days_since_signup: 3 }) &&
        !revisitDetail.includes(revisitEmail) &&
        !revisitDetail.includes("@example.com") &&
        dupAgendaPost === 0 && dupPreorder === 0 &&
        existingReflectionEvents === 1 && existingReplyEvents === 1 && existingApplicationEvents >= 1,
      `reg=${revisitReg.status} before=${revisitBefore} rows=${revisitRows.length} detail=${revisitDetail} dupAgendaPost=${dupAgendaPost} dupPreorder=${dupPreorder} refl=${existingReflectionEvents} reply=${existingReplyEvents} app=${existingApplicationEvents}`
    );

    // 9) Phase T 지표 집계 API (마스터 전용)
    const metrics = await master.get("/api/master/metrics");
    const metricsDays0 = await master.get("/api/master/metrics?days=0");
    const metricsDaysBig = await master.get("/api/master/metrics?days=999");
    const metricsDaysBad = await master.get("/api/master/metrics?days=abc");
    const metricsDb = readDb();
    const metricsAuditRows = metricsDb.prepare("SELECT user_id, detail FROM events WHERE type = 'master_metrics_viewed'").all();
    metricsDb.close();
    check(
      "PR #7 metrics: master-only aggregate counts cover signup/agenda_post/revisit/preorder_interest, no emails, logs view",
      metrics.status === 200 && metrics.json?.window?.days === 28 &&
        typeof metrics.json?.window?.since === "string" && typeof metrics.json?.window?.until === "string" &&
        metrics.json?.signup?.events >= 5 &&
        metrics.json?.agenda_post?.reflections >= 5 &&
        metrics.json?.agenda_post?.replies >= 1 &&
        metrics.json?.agenda_post?.total === metrics.json?.agenda_post?.reflections + metrics.json?.agenda_post?.replies &&
        metrics.json?.revisit?.users >= 1 && metrics.json?.revisit?.events >= 1 &&
        metrics.json?.preorder_interest?.applications >= 1 &&
        metrics.json?.withdrawal?.events >= 1 &&
        !metrics.text.includes("@example.com") &&
        metricsDays0.status === 200 && metricsDays0.json?.window?.days === 1 &&
        metricsDaysBig.status === 200 && metricsDaysBig.json?.window?.days === 365 &&
        metricsDaysBad.status === 200 && metricsDaysBad.json?.window?.days === 28 &&
        metricsAuditRows.length >= 1 && metricsAuditRows.every((r) => r.user_id === masterId),
      `metrics=${metrics.status} window=${JSON.stringify(metrics.json?.window)} signup=${JSON.stringify(metrics.json?.signup)} agenda=${JSON.stringify(metrics.json?.agenda_post)} revisit=${JSON.stringify(metrics.json?.revisit)} pre=${JSON.stringify(metrics.json?.preorder_interest)} wd=${JSON.stringify(metrics.json?.withdrawal)} days0=${metricsDays0.json?.window?.days} big=${metricsDaysBig.json?.window?.days} bad=${metricsDaysBad.json?.window?.days} audit=${metricsAuditRows.length}`
    );

    // 10) 논총 후보 페이지네이션(PR #6 인스팅트 참고 반영): limit 기본 50·최대 200, offset, total/hasMore
    const anthAll = await master.get("/api/master/anthology/candidates?limit=200");
    const anthTotal = anthAll.json?.total ?? -1;
    const anthPageA = await master.get("/api/master/anthology/candidates?limit=2&offset=0");
    const anthPageB = await master.get("/api/master/anthology/candidates?limit=2&offset=2");
    const anthEnd = await master.get(`/api/master/anthology/candidates?limit=200&offset=${anthTotal}`);
    const anthCap = await master.get("/api/master/anthology/candidates?limit=999");
    const anthZero = await master.get("/api/master/anthology/candidates?limit=0");
    const anthBad = await master.get("/api/master/anthology/candidates?limit=abc&offset=-3");
    const anthIdsA = (anthPageA.json?.candidates || []).map((c) => c.postId);
    const anthIdsB = (anthPageB.json?.candidates || []).map((c) => c.postId);
    const anthSample = (anthAll.json?.candidates || []).find((c) => c.postId === posterC.postId);
    const anthAuditDb = readDb();
    const anthAuditRows = anthAuditDb.prepare("SELECT user_id, detail FROM events WHERE type = 'anthology_candidates_viewed' ORDER BY created_at DESC, rowid DESC LIMIT 3").all();
    anthAuditDb.close();
    check(
      "PR #7 anthology pagination: limit/offset/total/hasMore work with caps and keep item shape (default 50, max 200)",
      anthAll.status === 200 && anthTotal >= 4 &&
        anthAll.json?.limit === 200 && anthAll.json?.offset === 0 && anthAll.json?.hasMore === false &&
        (anthPageA.json?.candidates || []).length === 2 && anthPageA.json?.limit === 2 && anthPageA.json?.offset === 0 && anthPageA.json?.total === anthTotal && anthPageA.json?.hasMore === (anthTotal > 2) &&
        (anthPageB.json?.candidates || []).length === Math.min(2, Math.max(0, anthTotal - 2)) && anthPageB.json?.offset === 2 && anthPageB.json?.hasMore === (anthTotal > 4) &&
        anthIdsA.every((id) => !anthIdsB.includes(id)) &&
        (anthEnd.json?.candidates || []).length === 0 && anthEnd.json?.hasMore === false &&
        anthCap.json?.limit === 200 && anthZero.json?.limit === 1 && anthBad.json?.limit === 50 && anthBad.json?.offset === 0 &&
        !!anthSample &&
        Object.keys(anthSample).sort().join(",") === "agendaKey,agendaTitle,authorNickname,body,createdAt,nontongConsentedAt,postId" &&
        anthAuditRows.length >= 1 && anthAuditRows.every((r) => r.user_id === masterId) &&
        String(anthAuditRows[0]?.detail || "").includes("total"),
      `all=${anthAll.status} total=${anthTotal} A=${anthIdsA.length} B=${anthIdsB.length} hasMoreA=${anthPageA.json?.hasMore} end=${(anthEnd.json?.candidates || []).length} cap=${anthCap.json?.limit} zero=${anthZero.json?.limit} bad=${anthBad.json?.limit}/${anthBad.json?.offset} sample=${JSON.stringify(anthSample)}`
    );
  }

  {
    // no grandfathering: 기존 role='master' 행이라도 email_verified_at이 NULL이면 마스터 권한이 없습니다.
    const { DatabaseSync } = await import("node:sqlite");
    const ngDb = new DatabaseSync(dbPath);
    ngDb.exec("PRAGMA busy_timeout = 5000;");
    const masterUser = ngDb.prepare("SELECT id FROM users WHERE email_verified_at IS NOT NULL AND role = 'master'").get();
    ngDb.prepare("UPDATE users SET role = 'master', email_verified_at = NULL WHERE id = ?").run(masterUser.id);
    ngDb.close();
    const masterClient = new Client(baseUrl);
    const loginAgain = await masterClient.post("/api/auth/login", { email: "master-smoke@example.com", password: "master-12" });
    const ngMe = await masterClient.get("/api/auth/me");
    const ngMembers = await masterClient.get("/api/master/members");
    const ngProposals = await masterClient.get("/api/master/agenda-proposals");
    check(
      "master no grandfathering: role='master' row with email_verified_at NULL has no master access",
      loginAgain.status === 200 &&
        loginAgain.json?.user?.isMaster === false &&
        loginAgain.json?.user?.role === "user" &&
        loginAgain.json?.user?.masterVerificationPending === true &&
        ngMe.json?.user?.isMaster === false &&
        ngMembers.status === 403 &&
        ngProposals.status === 403,
      `login=${loginAgain.status} isMaster=${loginAgain.json?.user?.isMaster} role=${loginAgain.json?.user?.role} pending=${loginAgain.json?.user?.masterVerificationPending} me=${ngMe.json?.user?.isMaster} members=${ngMembers.status} proposals=${ngProposals.status}`
    );
  }

  {
    // 암호화 저장: DB 파일에 평문 이메일·닉네임이 없어야 합니다.
    // WAL 모드에서는 최근 쓰기가 -wal 파일에 남으므로 DB와 WAL을 합쳐 확인합니다.
    const chunks = [];
    for (const suffix of ["", "-wal", "-shm"]) {
      const p = dbPath + suffix;
      if (fs.existsSync(p)) chunks.push(fs.readFileSync(p));
    }
    const text = Buffer.concat(chunks).toString("utf8");
    check(
      "encryption: plaintext email/nickname not in DB file",
      !text.includes("master-smoke@example.com") && !text.includes("마스터대상 테스터") && text.includes("enc:v1:"),
      `encMarker=${text.includes("enc:v1:")}`
    );
  }

  {
    // 비밀번호 재설정: 요청 -> 링크 -> 새 비밀번호 변경 -> 새 비밀번호 로그인
    const resetUser = new Client(baseUrl);
    const resetEmail = `resetflow-${Date.now()}@example.com`;
    await resetUser.post("/api/auth/register", {
      email: resetEmail,
      password: "oldpass-12",
      nickname: "재설정 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1993-03-03",
    });
    const req = await guest.post("/api/auth/password-reset/request", { email: resetEmail });
    const token = String(smtpReceived.join("\n")).match(/token=([A-Za-z0-9_-]+)/)?.[1] || "";
    const badToken = await guest.post("/api/auth/password-reset/confirm", {
      token: "invalid-token",
      newPassword: "newpass-12",
      confirmPassword: "newpass-12",
    });
    const mismatch = await guest.post("/api/auth/password-reset/confirm", {
      token,
      newPassword: "newpass-12",
      confirmPassword: "different-12",
    });
    const changed = await guest.post("/api/auth/password-reset/confirm", {
      token,
      newPassword: "newpass-12",
      confirmPassword: "newpass-12",
    });
    const reuse = await guest.post("/api/auth/password-reset/confirm", {
      token,
      newPassword: "reuse-123",
      confirmPassword: "reuse-123",
    });
    const loginNew = await guest.post("/api/auth/login", { email: resetEmail, password: "newpass-12" });
    const loginOld = await guest.post("/api/auth/login", { email: resetEmail, password: "oldpass-12" });
    check(
      "password reset flow: request link, confirm once, login with new password",
      req.status === 200 && !!token && badToken.status === 400 && mismatch.status === 400 &&
        changed.status === 200 && reuse.status === 400 && loginNew.status === 200 && loginOld.status === 401,
      `req=${req.status} mailSent=${req.json?.mailSent} token=${!!token} bad=${badToken.status} mismatch=${mismatch.status} changed=${changed.status} reuse=${reuse.status} newLogin=${loginNew.status} oldLogin=${loginOld.status}`
    );
    // 기본 응답은 토큰·만료시각·발송여부를 반환하지 않고, 없는 계정과 동일한 응답을 반환해야 합니다.
    const reqKeys = Object.keys(req.json || {}).sort().join(",");
    const leakedFields = ["resetPath", "expiresAt", "mailSent", "smtpConfigured"].filter(
      (k) => Object.prototype.hasOwnProperty.call(req.json || {}, k)
    );
    const nonexistentReq = await guest.post("/api/auth/password-reset/request", {
      email: `nouser-${Date.now()}@example.com`,
    });
    check(
      "password reset response hides token and account existence by default",
      req.status === 200 &&
        reqKeys === "message,ok" &&
        leakedFields.length === 0 &&
        !String(req.text || "").includes("token=") &&
        nonexistentReq.status === 200 &&
        nonexistentReq.text === req.text,
      `reqKeys=${reqKeys} leaked=${leakedFields.join(",")} reqBody=${(req.text || "").slice(0, 200)} nonexistent=${nonexistentReq.status}/${(nonexistentReq.text || "").slice(0, 200)}`
    );
  }

  {
    // (8) 비밀번호 재설정 요청 레이트 리밋: 같은 이메일 시간당 3회, 4번째는 429 (이메일 폭탄 차단)
    const limitEmail = `resetlimit-${Date.now()}@example.com`;
    const limitStatuses = [];
    for (let i = 0; i < 4; i++) {
      const r = await guest.post("/api/auth/password-reset/request", { email: limitEmail });
      limitStatuses.push(r.status);
    }
    const otherEmailAfterLimit = await guest.post("/api/auth/password-reset/request", {
      email: `afterlimit-${Date.now()}@example.com`,
    });
    check(
      "password reset rate limit: 3 requests per email per hour, 4th returns 429",
      limitStatuses.slice(0, 3).every((s) => s === 200) &&
        limitStatuses[3] === 429 &&
        otherEmailAfterLimit.status === 200,
      `statuses=${limitStatuses.join(",")} other=${otherEmailAfterLimit.status}`
    );
  }

  {
    // MY: 본인이 댓글 단 아젠다 목록이 대댓글 수와 함께 반환됩니다.
    const mine = new Client(baseUrl);
    await mine.post("/api/auth/register", {
      email: `mycomments-${Date.now()}@example.com`,
      password: "mycomments-12",
      nickname: "내댓글 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1994-04-04",
    });
    await mine.post("/api/agendas/part2/reflections", {
      body: "MY 댓글 목록 테스트를 위한 본인 사색 문장입니다. 충분히 깁니다.",
    });
    const view = await mine.get("/api/agendas/part2");
    const targetPost = (view.json?.posts || []).find((p) => !p.mine);
    const reply = await mine.post(`/api/posts/${targetPost.id}/replies`, {
      body: "MY 목록에 보여야 하는 본인 대댓글 문장입니다.",
    });
    const list = await mine.get("/api/users/me/commented-agendas");
    const group = (list.json?.agendas || []).find((g) => g.agendaKey === "part2");
    const trueGuest = new Client(baseUrl);
    const guestList = await trueGuest.get("/api/users/me/commented-agendas");
    check(
      "MY commented agendas: lists own replies with reply counts",
      reply.status === 201 && list.status === 200 && !!group && group.title &&
        group.items.length >= 1 && group.items[0].replyBody.includes("MY 목록") &&
        typeof group.items[0].replyCount === "number" && guestList.status === 401,
      `reply=${reply.status} list=${list.status} group=${group?.agendaKey} items=${group?.items?.length} count=${group?.items?.[0]?.replyCount} guest=${guestList.status}`
    );
  }

  {
    // SR-01: 생년월일 없는 기존 계정 — 직접 DB에 NULL로 만든 뒤 보정 API로 채웁니다.
    const legacy = new Client(baseUrl);
    const legacyEmail = `legacy-${Date.now()}@example.com`;
    await legacy.post("/api/auth/register", {
      email: legacyEmail,
      password: "legacy-12",
      nickname: "기존계정 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-01",
    });
    const { DatabaseSync } = await import("node:sqlite");
    const cryptoMod = await import("node:crypto");
    const rawDb = new DatabaseSync(dbPath);
    const legacyHash = cryptoMod.createHmac("sha256", Buffer.from("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff", "hex")).update(legacyEmail).digest("hex");
    rawDb.prepare("UPDATE users SET birth_date = NULL WHERE email_hash = ?").run(legacyHash);
    rawDb.close();
    const locked = await legacy.post("/api/agendas/part2/reflections", { body: "생년월일 보정 전에 제출을 시도하는 문장입니다. 차단되어야 합니다." });
    const fixed = await legacy.patch("/api/users/me/birth-date", { birthYear: "1992", birthMonth: "5", birthDay: "6" });
    const after = await legacy.post("/api/agendas/part2/reflections", { body: "생년월일 보정 뒤에 제출하는 사색 문장입니다. 이제 열려야 합니다." });
    const again = await legacy.patch("/api/users/me/birth-date", { birthYear: "1993", birthMonth: "1", birthDay: "1" });
    check(
      "SR-01 birthdate fix: legacy account unlocked once, then immutable",
      locked.status === 403 && fixed.status === 200 && fixed.json?.user?.birthDate === "1992-05-06" && after.status === 201 && again.status === 400,
      `locked=${locked.status} fixed=${fixed.status}/${fixed.json?.user?.birthDate} after=${after.status} again=${again.status}`
    );
  }

  {
    // 어젠다 제안: 회원 제안 -> 마스터 검토함 -> 승인 시 게시, 거절 시 제안자 안내
    const proposer = new Client(baseUrl);
    await proposer.post("/api/auth/register", {
      email: `proposer-${Date.now()}@example.com`,
      password: "proposer-12",
      nickname: "제안 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1997-07-07",
    });
    const created = await proposer.post("/api/users/me/agenda-proposals", {
      title: "제안 테스트 어젠다",
      question: "제안으로 만든 어젠다의 발제질문입니다. 충분히 길게 쓰겠습니다.",
      context: "테스트 맥락",
      restriction: "all",
    });
    const proposalId = created.json?.proposal?.id;
    const master2 = new Client(baseUrl);
    await master2.post("/api/auth/register", {
      email: "master2-smoke@example.com",
      password: "master2-12",
      nickname: "마스터2 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-01",
    });
    // MASTER_EMAIL은 첫 마스터와 다르므로 403이어야 합니다. 승인 권한은 기존 마스터 흐름을 재사용해 확인합니다.
    const deniedReview = await master2.post(`/api/master/agenda-proposals/${proposalId}/review`, { action: "approve" });
    const myList = await proposer.get("/api/users/me/agenda-proposals");
    const trueGuest = new Client(baseUrl);
    const guestCreate = await trueGuest.post("/api/users/me/agenda-proposals", { title: "게스트 제안", question: "로그인 없이 제안하면 안 됩니다. 길게 씁니다." });
    check(
      "agenda proposal: member proposes, guest blocked, non-master review denied",
      created.status === 201 && created.json?.proposal?.status === "pending" &&
        (myList.json?.proposals || []).some((p) => p.id === proposalId && p.status === "pending") &&
        deniedReview.status === 403 && guestCreate.status === 401,
      `created=${created.status} myList=${myList.status} denied=${deniedReview.status} guest=${guestCreate.status}`
    );
  }

  // --- 회귀(High): 신고 이력이 있는 회원도 탈퇴가 성공하고 신고자 정보가 익명화되어야 합니다 ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const reportLeaver = new Client(baseUrl);
    const reportEmail = `reportleaver-${Date.now()}@example.com`;
    const reportReg = await reportLeaver.post("/api/auth/register", {
      email: reportEmail,
      password: "reportleaver-12",
      nickname: "신고탈퇴 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-06-06",
    });
    const reportUserId = reportReg.json?.user?.id;
    await reportLeaver.post("/api/agendas/part2/reflections", {
      body: "신고 후 탈퇴 회귀 테스트를 위해 제출하는 사색 문장입니다. 충분히 깁니다.",
    });
    const board = await reportLeaver.get("/api/agendas/part2");
    const targetPost = (board.json?.posts || []).find((p) => !p.mine);
    const reportTargetId = targetPost?.id || "";
    const reportMade = await reportLeaver.post("/api/reports", {
      targetType: "post",
      targetId: reportTargetId,
      reason: "신고 후 탈퇴 회귀 테스트 신고입니다.",
    });
    const reportWithdraw = await reportLeaver.post("/api/users/me/withdraw", {
      password: "reportleaver-12",
    });
    const reRegister = new Client(baseUrl);
    const reReg = await reRegister.post("/api/auth/register", {
      email: reportEmail,
      password: "reportleaver-new-12",
      nickname: "신고탈퇴 재가입",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-06-06",
    });
    const rawDbReport = new DatabaseSync(dbPath);
    const reportColInfo = rawDbReport.prepare("PRAGMA table_info(reports)").all().find((c) => c.name === "reporter_id");
    const leftReports = rawDbReport.prepare("SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ?").get(reportUserId).c;
    const anonymizedReports = reportTargetId
      ? rawDbReport.prepare("SELECT COUNT(*) AS c FROM reports WHERE target_id = ? AND reporter_id IS NULL AND reason = ''").get(reportTargetId).c
      : 0;
    rawDbReport.close();
    check(
      "report -> withdraw -> re-register: withdraw succeeds with report history and anonymizes reporter_id",
      reportReg.status === 201 && reportMade.status === 201 &&
        reportWithdraw.status === 200 &&
        reportColInfo && reportColInfo.notnull === 0 &&
        leftReports === 0 && anonymizedReports >= 1 &&
        reReg.status === 201 && reReg.json?.user?.email === reportEmail,
      `reg=${reportReg.status} report=${reportMade.status} withdraw=${reportWithdraw.status} notnull=${reportColInfo?.notnull} left=${leftReports} anonymized=${anonymizedReports} reReg=${reReg.status}`
    );
  }

  {
    // (6) 마스터 승격 대상이 아닌 계정은 재요청(403)도, 토큰을 심어도 확인(400)도 승격되지 않습니다.
    //      확인 실패 5회 시 토큰이 무효화(attempts >= 5, used_at 기록)되는지도 함께 봅니다.
    const { DatabaseSync } = await import("node:sqlite");
    const cryptoMod = await import("node:crypto");
    const normal = new Client(baseUrl);
    const normalEmail = `nonmaster-${Date.now()}@example.com`;
    const normalReg = await normal.post("/api/auth/register", {
      email: normalEmail,
      password: "nonmaster-12",
      nickname: "일반회원 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1992-02-02",
    });
    const normalResend = await normal.post("/api/auth/verify-email/request", {});
    const plantedToken = `planted-${cryptoMod.randomBytes(16).toString("base64url")}`;
    const plantedHash = cryptoMod.createHash("sha256").update(plantedToken).digest("hex");
    const nonMasterDb = new DatabaseSync(dbPath);
    nonMasterDb.exec("PRAGMA busy_timeout = 5000;");
    nonMasterDb
      .prepare(
        "INSERT INTO email_verifications (token_hash, user_id, purpose, created_at, expires_at, used_at, attempts) VALUES (?, ?, 'master_promotion', ?, ?, NULL, 0)"
      )
      .run(plantedHash, normalReg.json?.user?.id, new Date().toISOString(), new Date(Date.now() + 30 * 60 * 1000).toISOString());
    nonMasterDb.close();
    const plantedStatuses = [];
    for (let i = 0; i < 6; i++) {
      const r = await guest.post("/api/auth/verify-email/confirm", { token: plantedToken });
      plantedStatuses.push(r.status);
    }
    const afterPlantDb = new DatabaseSync(dbPath);
    afterPlantDb.exec("PRAGMA busy_timeout = 5000;");
    const normalRow = afterPlantDb.prepare("SELECT role, email_verified_at FROM users WHERE id = ?").get(normalReg.json?.user?.id);
    const plantedRow = afterPlantDb.prepare("SELECT attempts, used_at FROM email_verifications WHERE token_hash = ?").get(plantedHash);
    afterPlantDb.close();
    const normalMembers = await normal.get("/api/master/members");
    check(
      "master promotion: non-MASTER_EMAIL account cannot be promoted (resend 403; planted token 400 x6, attempts invalidated at 5)",
      normalReg.status === 201 &&
        normalResend.status === 403 &&
        plantedStatuses.every((s) => s === 400) &&
        normalRow?.role === "user" && !normalRow?.email_verified_at &&
        plantedRow && plantedRow.attempts === 5 && !!plantedRow.used_at &&
        normalMembers.status === 403,
      `reg=${normalReg.status} resend=${normalResend.status} confirms=${plantedStatuses.join(",")} role=${normalRow?.role} verified=${normalRow?.email_verified_at} attempts=${plantedRow?.attempts} used=${plantedRow?.used_at} members=${normalMembers.status}`
    );
  }

  {
    // (9) 탈퇴 시 어젠다 제안의 proposer_id도 NULL로 익명화됩니다. (인스팅트 #1312 비차단 메모, PR #4)
    const { DatabaseSync } = await import("node:sqlite");
    const wp = new Client(baseUrl);
    const wpEmail = `withdrawproposal-${Date.now()}@example.com`;
    const wpReg = await wp.post("/api/auth/register", {
      email: wpEmail,
      password: "withdrawproposal-12",
      nickname: "제안탈퇴 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1993-03-03",
    });
    const wpCreated = await wp.post("/api/users/me/agenda-proposals", {
      title: "탈퇴 익명화 테스트 제안",
      question: "탈퇴하면 제안자의 연결이 NULL로 익명화되는지 확인하는 발제질문입니다.",
    });
    const wpProposalId = wpCreated.json?.proposal?.id;
    const wpWithdraw = await wp.post("/api/users/me/withdraw", { password: "withdrawproposal-12" });
    const wpDb = new DatabaseSync(dbPath);
    wpDb.exec("PRAGMA busy_timeout = 5000;");
    const wpRow = wpDb.prepare("SELECT proposer_id, title, status FROM agenda_proposals WHERE id = ?").get(wpProposalId);
    const wpCol = wpDb.prepare("PRAGMA table_info(agenda_proposals)").all().find((c) => c.name === "proposer_id");
    wpDb.close();
    check(
      "withdrawal: agenda_proposals.proposer_id set to NULL (anonymous) while proposal is preserved",
      wpReg.status === 201 && wpCreated.status === 201 && wpWithdraw.status === 200 &&
        wpRow && wpRow.proposer_id === null && wpRow.title === "탈퇴 익명화 테스트 제안" &&
        wpCol && wpCol.notnull === 0,
      `reg=${wpReg.status} created=${wpCreated.status} withdraw=${wpWithdraw.status} row=${JSON.stringify(wpRow)} notnull=${wpCol?.notnull}`
    );
  }

  // --- 회귀(High/Critical): 운영 환경 설정에서 구 DB 마이그레이션·마스터 부여·재설정 누출·무료체험 1회를 검증 ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const legacySetup = (file) => {
      const legacyDb = new DatabaseSync(file);
      // 구 DB 픽스처: users 테이블 없이 reports 행만 있어도 되도록 FK 검사를 끕니다.
      legacyDb.exec("PRAGMA foreign_keys = OFF;");
      legacyDb.exec(`CREATE TABLE reports (
        id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reporter_id TEXT NOT NULL REFERENCES users(id),
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'received',
        created_at TEXT NOT NULL
      )`);
      legacyDb.prepare(
        "INSERT INTO reports (id, target_type, target_id, reporter_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?, 'received', ?)"
      ).run("legacy-report-1", "post", "seed-post-1", "legacy-reporter-1", "legacy reason", "2026-12-01T00:00:00.000Z");
      legacyDb.close();
    };
    const extra = await startExtraServer(
      "prod",
      {
        NODE_ENV: "production",
        DEV_ECHO_RESET_LINK: "true",
        ALLOW_MASTER_SIGNUP: "",
        MASTER_EMAIL: "master-prod@example.com",
        SMTP_HOST: "",
        SMTP_FROM: "",
        SMTP_USER: "",
        SMTP_PASS: "",
      },
      legacySetup
    );

    // 1) 구 스키마(reporter_id NOT NULL) DB 마이그레이션
    const checkDb = new DatabaseSync(extra.dbPath);
    const migratedCol = checkDb.prepare("PRAGMA table_info(reports)").all().find((c) => c.name === "reporter_id");
    const legacyRow = checkDb.prepare("SELECT * FROM reports WHERE id = ?").get("legacy-report-1");
    checkDb.close();
    check(
      "migration: legacy reports.reporter_id NOT NULL becomes nullable and keeps existing rows",
      extra.healthy && migratedCol && migratedCol.notnull === 0 &&
        legacyRow && legacyRow.reporter_id === "legacy-reporter-1" && legacyRow.reason === "legacy reason",
      `healthy=${extra.healthy} notnull=${migratedCol?.notnull} row=${JSON.stringify(legacyRow)}`
    );

    // 2) MASTER_EMAIL 가입만으로 마스터가 되지 않음 (ALLOW_MASTER_SIGNUP 미설정)
    const prodMaster = new Client(extra.base);
    const prodMasterReg = await prodMaster.post("/api/auth/register", {
      email: "master-prod@example.com",
      password: "master-prod-12",
      nickname: "운영 마스터 후보",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-01",
    });
    const prodMasterMembers = await prodMaster.get("/api/master/members");
    check(
      "master: signup with MASTER_EMAIL is not master without ALLOW_MASTER_SIGNUP",
      prodMasterReg.status === 201 && prodMasterReg.json?.user?.isMaster === false &&
        prodMasterReg.json?.user?.role === "user" && prodMasterMembers.status === 403,
      `reg=${prodMasterReg.status} isMaster=${prodMasterReg.json?.user?.isMaster} role=${prodMasterReg.json?.user?.role} members=${prodMasterMembers.status}`
    );

    // 3) 운영(production) + DEV_ECHO_RESET_LINK=true + SMTP 미설정: 응답·로그 모두 토큰 비노출
    const prodResetUser = new Client(extra.base);
    const prodResetEmail = `prodreset-${Date.now()}@example.com`;
    await prodResetUser.post("/api/auth/register", {
      email: prodResetEmail,
      password: "prodreset-12",
      nickname: "운영 재설정 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1992-02-02",
    });
    const prodResetGuest = new Client(extra.base);
    const prodReset = await prodResetGuest.post("/api/auth/password-reset/request", { email: prodResetEmail });
    await new Promise((r) => setTimeout(r, 200));
    const prodResetLog = extra.getLog();
    const prodResetKeys = Object.keys(prodReset.json || {}).sort().join(",");
    check(
      "password reset in production: no token in response nor log even when DEV_ECHO_RESET_LINK=true",
      prodReset.status === 200 && prodResetKeys === "message,ok" &&
        !prodResetLog.includes("reset-password?token=") && !prodResetLog.includes(prodResetEmail) &&
        !prodResetLog.includes("token=") && prodResetLog.includes("재설정 메일을 발송하지 못했습니다"),
      `status=${prodReset.status} keys=${prodResetKeys} logHasToken=${prodResetLog.includes("reset-password?token=")} logHasEmail=${prodResetLog.includes(prodResetEmail)} body=${(prodReset.text || "").slice(0, 200)}`
    );

    // 4) 무료체험 1회 제한: 첫 신청 201, 같은 Idempotency-Key 재전송은 멱등 재생 201, 새 신청은 409
    const firstTrial = await prodResetUser.post("/api/applications", { source: "smoke-trial-once" }, { "Idempotency-Key": "trial-once-key" });
    const replayTrial = await prodResetUser.post("/api/applications", { source: "smoke-trial-once" }, { "Idempotency-Key": "trial-once-key" });
    const secondTrial = await prodResetUser.post("/api/applications", { source: "smoke-trial-once-2" }, { "Idempotency-Key": "trial-once-key-2" });
    check(
      "free trial: granted once, same Idempotency-Key replays, second trial request returns 409",
      firstTrial.status === 201 && firstTrial.json?.user?.membershipStatus === "trial" &&
        replayTrial.status === 201 && replayTrial.json?.idempotentReplay === true &&
        replayTrial.json?.application?.id === firstTrial.json?.application?.id &&
        secondTrial.status === 409 && String(secondTrial.json?.error || "").includes("무료체험은 계정당 1회만"),
      `first=${firstTrial.status}/${firstTrial.json?.user?.membershipStatus} replay=${replayTrial.status}/${replayTrial.json?.idempotentReplay} second=${secondTrial.status}/${secondTrial.json?.error}`
    );

    await extra.stop();
  }

  // --- 비운영(development) + DEV_ECHO_RESET_LINK=true: 로컬 개발 확인용 에코만 허용 ---
  {
    const devEcho = await startExtraServer("devecho", {
      NODE_ENV: "development",
      DEV_ECHO_RESET_LINK: "true",
      ALLOW_MASTER_SIGNUP: "",
      MASTER_EMAIL: "",
      SMTP_HOST: "",
      SMTP_FROM: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    });
    const devUser = new Client(devEcho.base);
    const devEmail = `devecho-${Date.now()}@example.com`;
    await devUser.post("/api/auth/register", {
      email: devEmail,
      password: "devecho-12",
      nickname: "개발 에코 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1993-03-03",
    });
    const devGuest = new Client(devEcho.base);
    const devReset = await devGuest.post("/api/auth/password-reset/request", { email: devEmail });
    await new Promise((r) => setTimeout(r, 200));
    const devLog = devEcho.getLog();
    check(
      "password reset dev echo: DEV_ECHO_RESET_LINK=true in non-production returns resetPath and logs it",
      devEcho.healthy && devReset.status === 200 &&
        typeof devReset.json?.resetPath === "string" &&
        devReset.json.resetPath.startsWith("/reset-password?token=") &&
        devReset.json?.mailSent === false && devLog.includes(devReset.json.resetPath),
      `healthy=${devEcho.healthy} status=${devReset.status} keys=${Object.keys(devReset.json || {}).join(",")} logHasResetPath=${typeof devReset.json?.resetPath === "string" && devLog.includes(devReset.json.resetPath)}`
    );
    await devEcho.stop();
  }

  // --- PR #1 B안 회귀: 무료체험 단기 해시 저장소(trial_redemption_hashes) ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const trialHash = await startExtraServer("trialhash", {
      TRIAL_HASH_PEPPER: "smoke-trial-pepper-20261224",
    });

    // 1) 무료체험 시작 → 탈퇴(200) → 같은 이메일 재가입(201, 허용) → 무료체험 재신청(409, 해시로 차단)
    const trialEmail = `trialhash-${Date.now()}@example.com`;
    const trialPassword = "trialhash-password-12";
    const first = new Client(trialHash.base);
    const firstReg = await first.post("/api/auth/register", {
      email: trialEmail,
      password: trialPassword,
      nickname: "체험해시 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-01-01",
    });
    const firstTrial = await first.post("/api/applications", { source: "smoke-trial-hash" });
    const firstWithdraw = await first.post("/api/users/me/withdraw", { password: trialPassword });
    const again = new Client(trialHash.base);
    const againReg = await again.post("/api/auth/register", {
      email: trialEmail,
      password: trialPassword,
      nickname: "체험해시 재가입",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-01-01",
    });
    const reTrial = await again.post("/api/applications", { source: "smoke-trial-hash-re" });
    check(
      "trial hash (B): withdraw -> same email re-register allowed, free trial re-grant blocked 409 by unlinked hash",
      trialHash.healthy &&
        firstReg.status === 201 &&
        firstTrial.status === 201 &&
        firstWithdraw.status === 200 &&
        againReg.status === 201 &&
        reTrial.status === 409 &&
        reTrial.json?.error === "무료체험은 이미 이용하신 이력이 있어 다시 신청할 수 없습니다.",
      `firstReg=${firstReg.status} firstTrial=${firstTrial.status} withdraw=${firstWithdraw.status} againReg=${againReg.status} reTrial=${reTrial.status}/${reTrial.json?.error}`
    );

    // 2) 해시 테이블에는 평문 이메일·user_id 컬럼/FK가 없어야 합니다.
    const dbCheck = new DatabaseSync(trialHash.dbPath);
    dbCheck.exec("PRAGMA busy_timeout = 5000;");
    const hashCols = dbCheck
      .prepare("PRAGMA table_info(trial_redemption_hashes)")
      .all()
      .map((c) => c.name);
    const hashRows = dbCheck.prepare("SELECT * FROM trial_redemption_hashes").all();
    const hashRow = hashRows[0];
    const hashDump = JSON.stringify(hashRows);
    const retentionDays = hashRow
      ? Math.round(
          (new Date(hashRow.expires_at).getTime() - new Date(hashRow.created_at).getTime()) /
            86400000
        )
      : -1;
    check(
      "trial hash (B): trial_redemption_hashes has only email_hmac/created_at/expires_at, no plaintext email, no user_id",
      hashCols.join(",") === "email_hmac,created_at,expires_at" &&
        hashRows.length === 1 &&
        /^[0-9a-f]{64}$/.test(hashRow?.email_hmac || "") &&
        !hashDump.includes(trialEmail) &&
        !hashDump.includes(trialEmail.split("@")[0]) &&
        !hashCols.includes("user_id") &&
        retentionDays === 180,
      `cols=${hashCols.join(",")} rows=${hashRows.length} retentionDays=${retentionDays} dump=${hashDump.slice(0, 200)}`
    );

    // 3) expires_at이 과거인 해시는 purge로 삭제되고, 그 뒤에는 무료체험 신청이 다시 성공해야 합니다.
    const staleHmac = "f".repeat(64);
    dbCheck.prepare("UPDATE trial_redemption_hashes SET expires_at = ?").run("2000-01-01T00:00:00.000Z");
    dbCheck
      .prepare(
        "INSERT INTO trial_redemption_hashes (email_hmac, created_at, expires_at) VALUES (?, ?, ?)"
      )
      .run(staleHmac, "2000-01-01T00:00:00.000Z", "2000-01-01T00:00:00.000Z");
    dbCheck.close();

    const afterExpiryTrial = await again.post("/api/applications", { source: "smoke-trial-hash-expired" });
    const dbAfter = new DatabaseSync(trialHash.dbPath);
    dbAfter.exec("PRAGMA busy_timeout = 5000;");
    const staleLeft = dbAfter
      .prepare("SELECT COUNT(*) AS c FROM trial_redemption_hashes WHERE email_hmac = ?")
      .get(staleHmac).c;
    const renewedRow = dbAfter
      .prepare("SELECT * FROM trial_redemption_hashes WHERE email_hmac = ?")
      .get(hashRow?.email_hmac || "");
    dbAfter.close();
    check(
      "trial hash (B): expired hash rows are purged and a new free trial request succeeds again",
      afterExpiryTrial.status === 201 &&
        afterExpiryTrial.json?.user?.membershipStatus === "trial" &&
        staleLeft === 0 &&
        renewedRow &&
        new Date(renewedRow.expires_at).getTime() > Date.now(),
      `status=${afterExpiryTrial.status} membership=${afterExpiryTrial.json?.user?.membershipStatus} staleLeft=${staleLeft} renewedExpires=${renewedRow?.expires_at}`
    );

    // 4) 레거시 계정(해시 테이블 도입 전에 trial_started_at만 기록된 계정)도 탈퇴 시 해시가 남아 재가입 체험을 막습니다.
    const legacyEmail = `trialhash-legacy-${Date.now()}@example.com`;
    const legacyUser = new Client(trialHash.base);
    const legacyReg = await legacyUser.post("/api/auth/register", {
      email: legacyEmail,
      password: trialPassword,
      nickname: "체험해시 레거시",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-01-01",
    });
    const legacyDb = new DatabaseSync(trialHash.dbPath);
    legacyDb.exec("PRAGMA busy_timeout = 5000;");
    legacyDb
      .prepare("UPDATE users SET trial_started_at = ?, applied_at = ? WHERE withdrawn_at IS NULL AND trial_started_at IS NULL")
      .run("2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
    legacyDb.close();
    const legacyWithdraw = await legacyUser.post("/api/users/me/withdraw", { password: trialPassword });
    const legacyAgain = new Client(trialHash.base);
    const legacyAgainReg = await legacyAgain.post("/api/auth/register", {
      email: legacyEmail,
      password: trialPassword,
      nickname: "체험해시 레거시 재가입",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-01-01",
    });
    const legacyReTrial = await legacyAgain.post("/api/applications", { source: "smoke-trial-hash-legacy" });
    const legacyCheck = new DatabaseSync(trialHash.dbPath);
    legacyCheck.exec("PRAGMA busy_timeout = 5000;");
    const legacyHashCount = legacyCheck.prepare("SELECT COUNT(*) AS c FROM trial_redemption_hashes").get().c;
    legacyCheck.close();
    check(
      "trial hash (B): legacy trial_started_at account gets a hash on withdrawal and re-register trial is blocked",
      legacyReg.status === 201 &&
        legacyWithdraw.status === 200 &&
        legacyAgainReg.status === 201 &&
        legacyReTrial.status === 409 &&
        legacyReTrial.json?.error === "무료체험은 이미 이용하신 이력이 있어 다시 신청할 수 없습니다." &&
        legacyHashCount === 2,
      `reg=${legacyReg.status} withdraw=${legacyWithdraw.status} againReg=${legacyAgainReg.status} reTrial=${legacyReTrial.status}/${legacyReTrial.json?.error} hashes=${legacyHashCount}`
    );

    await trialHash.stop();
  }

  // --- PR #4: 이메일 인증 기반 마스터 승격 토큰 흐름(만료·재사용·재요청 무효화·3회/시간) ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const cryptoMod = await import("node:crypto");
    const sha256 = (v) => cryptoMod.createHash("sha256").update(v).digest("hex");
    const verifyFlow = await startExtraServer("verifyflow", {
      NODE_ENV: "test",
      DEV_ECHO_RESET_LINK: "true",
      ALLOW_MASTER_SIGNUP: "true",
      MASTER_EMAIL: "master-verify@example.com",
      SMTP_HOST: "",
      SMTP_FROM: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    });
    const vGuest = new Client(verifyFlow.base);
    const vMaster = new Client(verifyFlow.base);
    const tokenFromPath = (pathValue) =>
      String(pathValue || "").match(/#verify-email=([A-Za-z0-9_-]+)/)?.[1] || "";
    const vReg = await vMaster.post("/api/auth/register", {
      email: "master-verify@example.com",
      password: "master-verify-12",
      nickname: "인증흐름 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-01",
    });
    const vToken0 = tokenFromPath(vReg.json?.verifyEmailPath);
    const vPreMembers = await vMaster.get("/api/master/members");
    check(
      "master verification (1): MASTER_EMAIL signup with SMTP off succeeds, issues token, starts role='user' not master",
      verifyFlow.healthy && vReg.status === 201 &&
        vReg.json?.user?.role === "user" &&
        vReg.json?.user?.isMaster === false &&
        vReg.json?.user?.emailVerified === false &&
        vReg.json?.user?.masterVerificationPending === true &&
        vReg.json?.emailVerification?.requested === true &&
        vReg.json?.emailVerification?.sent === false &&
        !!vToken0 && vPreMembers.status === 403,
      `healthy=${verifyFlow.healthy} reg=${vReg.status} role=${vReg.json?.user?.role} isMaster=${vReg.json?.user?.isMaster} pending=${vReg.json?.user?.masterVerificationPending} token=${!!vToken0} members=${vPreMembers.status} body=${vReg.text.slice(0, 300)}`
    );

    // (3) 만료 토큰 거부 + 알 수 없는 토큰 거부: 토큰의 expires_at을 과거로 돌린 뒤 확인
    const vDb = new DatabaseSync(verifyFlow.dbPath);
    vDb.exec("PRAGMA busy_timeout = 5000;");
    vDb.prepare("UPDATE email_verifications SET expires_at = ? WHERE token_hash = ?")
      .run("2000-01-01T00:00:00.000Z", sha256(vToken0));
    vDb.close();
    const vBad = await vGuest.post("/api/auth/verify-email/confirm", { token: "not-a-real-token" });
    const vExpired = await vGuest.post("/api/auth/verify-email/confirm", { token: vToken0 });
    check(
      "master verification (3): expired token is rejected (and unknown token rejected)",
      vBad.status === 400 && vExpired.status === 400,
      `bad=${vBad.status} expired=${vExpired.status} body=${vExpired.text.slice(0, 200)}`
    );

    // (5) 재요청(3회/시간): 이전 미사용 토큰 무효화, 4번째는 429
    const vR1 = await vMaster.post("/api/auth/verify-email/request", {});
    const vT1 = tokenFromPath(vR1.json?.verifyEmailPath);
    const vR2 = await vMaster.post("/api/auth/verify-email/request", {});
    const vT2 = tokenFromPath(vR2.json?.verifyEmailPath);
    const vInvalidated = await vGuest.post("/api/auth/verify-email/confirm", { token: vT1 });
    const vR3 = await vMaster.post("/api/auth/verify-email/request", {});
    const vT3 = tokenFromPath(vR3.json?.verifyEmailPath);
    const vR4 = await vMaster.post("/api/auth/verify-email/request", {});
    check(
      "master verification (5): resend invalidates previous unused token and enforces 3/hour rate limit",
      vR1.status === 200 && !!vT1 && vT1 !== vToken0 &&
        vR2.status === 200 && !!vT2 && vT2 !== vT1 &&
        vInvalidated.status === 400 &&
        vR3.status === 200 && !!vT3 && vT3 !== vT2 &&
        vR4.status === 429,
      `r1=${vR1.status} r2=${vR2.status} invalidated=${vInvalidated.status} r3=${vR3.status} r4=${vR4.status} tokens=${!!vT1}/${!!vT2}/${!!vT3}`
    );

    // (2) 확인 성공 → role='master', email_verified_at 기록, 마스터 API 성공
    const vConfirm = await vGuest.post("/api/auth/verify-email/confirm", { token: vT3 });
    const vMe = await vMaster.get("/api/auth/me");
    const vMembers = await vMaster.get("/api/master/members");
    const vAfterDb = new DatabaseSync(verifyFlow.dbPath);
    vAfterDb.exec("PRAGMA busy_timeout = 5000;");
    const vRow = vAfterDb.prepare("SELECT role, email_verified_at FROM users WHERE id = ?").get(vReg.json?.user?.id);
    const vTokRow = vAfterDb.prepare("SELECT used_at, purpose, attempts FROM email_verifications WHERE token_hash = ?").get(sha256(vT3));
    vAfterDb.close();
    const vLog = verifyFlow.getLog();
    check(
      "master verification (2): confirm promotes to master, sets email_verified_at, master endpoints succeed",
      vConfirm.status === 200 &&
        vConfirm.json?.user?.isMaster === true &&
        vConfirm.json?.user?.role === "master" &&
        vConfirm.json?.user?.emailVerified === true &&
        vConfirm.json?.user?.masterVerificationPending === false &&
        vMe.json?.user?.isMaster === true &&
        vMembers.status === 200 &&
        vRow?.role === "master" && typeof vRow?.email_verified_at === "string" && vRow.email_verified_at.length > 0 &&
        vTokRow?.purpose === "master_promotion" && typeof vTokRow?.used_at === "string" &&
        vLog.includes("[verify-email]") && vLog.includes("/#verify-email="),
      `confirm=${vConfirm.status} role=${vConfirm.json?.user?.role} meMaster=${vMe.json?.user?.isMaster} members=${vMembers.status} row=${JSON.stringify(vRow)} tok=${JSON.stringify(vTokRow)} logEcho=${vLog.includes("[verify-email]")}`
    );

    // (4) 이미 사용한 토큰 재사용 거부
    const vReuse = await vGuest.post("/api/auth/verify-email/confirm", { token: vT3 });
    check(
      "master verification (4): reused token is rejected",
      vReuse.status === 400,
      `reuse=${vReuse.status} body=${vReuse.text.slice(0, 200)}`
    );

    const vNoAuth = await vGuest.post("/api/auth/verify-email/request", {});
    const vVerifiedResend = await vMaster.post("/api/auth/verify-email/request", {});
    check(
      "master verification: resend requires login (401) and rejects an already-verified account (409)",
      vNoAuth.status === 401 && vVerifiedResend.status === 409,
      `noAuth=${vNoAuth.status} verifiedResend=${vVerifiedResend.status}`
    );

    // (8-b) 비밀번호 재설정 요청 IP 버킷: 시간당 10회(서로 다른 이메일 포함) 초과 시 429
    const resetA = `rl-a-${Date.now()}@example.com`;
    const resetFirst = [];
    for (let i = 0; i < 4; i++) {
      const r = await vGuest.post("/api/auth/password-reset/request", { email: resetA });
      resetFirst.push(r.status);
    }
    const resetOthers = [];
    for (let i = 0; i < 8; i++) {
      const r = await vGuest.post("/api/auth/password-reset/request", { email: `rl-other-${i}-${Date.now()}@example.com` });
      resetOthers.push(r.status);
    }
    check(
      "password reset rate limit: per-email 3/hour and per-IP 10/hour buckets both block with 429",
      resetFirst.slice(0, 3).every((s) => s === 200) && resetFirst[3] === 429 &&
        resetOthers.slice(0, 7).every((s) => s === 200) && resetOthers[7] === 429,
      `first=${resetFirst.join(",")} others=${resetOthers.join(",")}`
    );

    await verifyFlow.stop();
  }

  // --- PR #4: 운영(production) SMTP 미설정 시 토큰 비노출 + promote-master.mjs 수동 승격 CLI ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const verifyProd = await startExtraServer("verifyprod", {
      NODE_ENV: "production",
      DEV_ECHO_RESET_LINK: "true",
      ALLOW_MASTER_SIGNUP: "true",
      MASTER_EMAIL: "master-prod-verify@example.com",
      SMTP_HOST: "",
      SMTP_FROM: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    });
    const pClient = new Client(verifyProd.base);
    const pEmail = "master-prod-verify@example.com";
    const pPassword = "prod-verify-12";
    const pReg = await pClient.post("/api/auth/register", {
      email: pEmail,
      password: pPassword,
      nickname: "운영 인증 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1991-01-01",
    });
    const pResend = await pClient.post("/api/auth/verify-email/request", {});
    await new Promise((r) => setTimeout(r, 250));
    const pLog = verifyProd.getLog();
    const pDb = new DatabaseSync(verifyProd.dbPath);
    pDb.exec("PRAGMA busy_timeout = 5000;");
    const pRows = pDb
      .prepare("SELECT token_hash, purpose, used_at, created_at, expires_at FROM email_verifications WHERE user_id = ?")
      .all(pReg.json?.user?.id);
    pDb.close();
    const pRegKeys = Object.keys(pReg.json || {});
    const pResendKeys = Object.keys(pResend.json || {}).sort().join(",");
    const pTtlMin = pRows[0]
      ? Math.round((new Date(pRows[0].expires_at).getTime() - new Date(pRows[0].created_at).getTime()) / 60000)
      : -1;
    check(
      "master verification in production: SMTP unconfigured keeps signup 201 + pending, no token in response or log, hash stored only",
      verifyProd.healthy && pReg.status === 201 &&
        pReg.json?.user?.role === "user" && pReg.json?.user?.isMaster === false && pReg.json?.user?.masterVerificationPending === true &&
        pReg.json?.emailVerification?.requested === true && pReg.json?.emailVerification?.sent === false &&
        !pRegKeys.includes("verifyEmailPath") &&
        !pReg.text.includes("#verify-email=") &&
        pResend.status === 200 && pResendKeys === "message,ok" &&
        pRows.length === 1 && pRows[0].purpose === "master_promotion" &&
        /^[0-9a-f]{64}$/.test(pRows[0].token_hash || "") && pRows[0].used_at === null &&
        pTtlMin === 30 &&
        !pLog.includes("#verify-email=") && !pLog.includes(pEmail) &&
        pLog.includes("인증 메일을 발송하지 못했습니다"),
      `reg=${pReg.status} resend=${pResend.status} keys=${pResendKeys} rows=${pRows.length} ttlMin=${pTtlMin} logLeak=${pLog.includes("#verify-email=") || pLog.includes(pEmail)} body=${pReg.text.slice(0, 200)}`
    );

    // promote-master.mjs: 확인 입력 없이(--yes 없음) 중단 → non-MASTER_EMAIL 거부 → --yes 승격
    const scriptPath = path.join(SERVER_DIR, "promote-master.mjs");
    const scriptEnv = {
      ...process.env,
      DATABASE_PATH: verifyProd.dbPath,
      DATA_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
      MASTER_EMAIL: pEmail,
    };
    const noConfirm = spawnSync(process.execPath, [scriptPath, "--email", pEmail], {
      cwd: PROJECT_ROOT,
      env: scriptEnv,
      input: "no\n",
      encoding: "utf8",
    });
    const dbAfterNo = new DatabaseSync(verifyProd.dbPath);
    dbAfterNo.exec("PRAGMA busy_timeout = 5000;");
    const rowAfterNo = dbAfterNo.prepare("SELECT role, email_verified_at FROM users WHERE id = ?").get(pReg.json?.user?.id);
    dbAfterNo.close();
    check(
      "promote-master.mjs: interactive confirmation other than 'yes' aborts without changes (exit 1)",
      noConfirm.status === 1 && rowAfterNo?.role === "user" && rowAfterNo?.email_verified_at === null,
      `status=${noConfirm.status} row=${JSON.stringify(rowAfterNo)} stdout=${(noConfirm.stdout || "").slice(-200)} stderr=${(noConfirm.stderr || "").slice(-200)}`
    );

    const rejectOther = spawnSync(process.execPath, [scriptPath, "--email", "not-master@example.com", "--yes"], {
      cwd: PROJECT_ROOT,
      env: scriptEnv,
      encoding: "utf8",
    });
    check(
      "promote-master.mjs: rejects an email that does not match MASTER_EMAIL (exit 1)",
      rejectOther.status === 1 && /MASTER_EMAIL/.test(String(rejectOther.stderr || "")),
      `status=${rejectOther.status} stderr=${(rejectOther.stderr || "").slice(-300)}`
    );

    const promote = spawnSync(process.execPath, [scriptPath, "--email", pEmail, "--yes"], {
      cwd: PROJECT_ROOT,
      env: scriptEnv,
      encoding: "utf8",
    });
    const pLogin = new Client(verifyProd.base);
    const pLoginRes = await pLogin.post("/api/auth/login", { email: pEmail, password: pPassword });
    const pMembers = await pLogin.get("/api/master/members");
    const pDbAfter = new DatabaseSync(verifyProd.dbPath);
    pDbAfter.exec("PRAGMA busy_timeout = 5000;");
    const pRowAfter = pDbAfter.prepare("SELECT role, email_verified_at FROM users WHERE id = ?").get(pReg.json?.user?.id);
    const pTokAfter = pDbAfter.prepare("SELECT used_at FROM email_verifications WHERE user_id = ?").get(pReg.json?.user?.id);
    pDbAfter.close();
    check(
      "promote-master.mjs --email ... --yes promotes matching unverified MASTER_EMAIL account and master endpoints succeed",
      promote.status === 0 &&
        String(promote.stdout || "").includes(String(pReg.json?.user?.id || "__missing__")) &&
        pRowAfter?.role === "master" && typeof pRowAfter?.email_verified_at === "string" && pRowAfter.email_verified_at.length > 0 &&
        pTokAfter?.used_at !== null &&
        pLoginRes.status === 200 && pLoginRes.json?.user?.isMaster === true && pMembers.status === 200,
      `status=${promote.status} row=${JSON.stringify(pRowAfter)} tok=${JSON.stringify(pTokAfter)} login=${pLoginRes.status}/${pLoginRes.json?.user?.isMaster} members=${pMembers.status} stderr=${(promote.stderr || "").slice(-300)}`
    );

    await verifyProd.stop();
  }

  // --- PR #4: 레거시 DB(이메일 인증 컬럼·agenda_proposals NOT NULL 이전) 마이그레이션 + no grandfathering ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const cryptoMod = await import("node:crypto");
    const legacyMasterSetup = (file) => {
      const legacyDb = new DatabaseSync(file);
      legacyDb.exec(`CREATE TABLE users (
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
        birth_date TEXT,
        withdrawn_at TEXT,
        applied_at TEXT,
        nickname_changed_at TEXT,
        nickname_change_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      )`);
      legacyDb
        .prepare("INSERT INTO users (id, email, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'master', ?)")
        .run("legacy-master-1", "legacy-master@example.com", "기존 마스터", "legacy-unused-hash", "2026-01-01T00:00:00.000Z");
      legacyDb
        .prepare("INSERT INTO users (id, email, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'user', ?)")
        .run("legacy-other-1", "other-user@example.com", "기존 일반회원", "legacy-unused-hash", "2026-01-01T00:00:00.000Z");
      legacyDb.exec(`CREATE TABLE agenda_proposals (
        id TEXT PRIMARY KEY,
        proposer_id TEXT NOT NULL REFERENCES users(id),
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
      legacyDb
        .prepare("INSERT INTO agenda_proposals (id, proposer_id, title, question, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
        .run("legacy-proposal-1", "legacy-master-1", "기존 제안", "기존 발제질문입니다.", "2026-01-01T00:00:00.000Z");
      legacyDb.close();
    };
    const legacyMaster = await startExtraServer(
      "legacymaster",
      {
        NODE_ENV: "production",
        DEV_ECHO_RESET_LINK: "true",
        ALLOW_MASTER_SIGNUP: "",
        MASTER_EMAIL: "legacy-master@example.com",
        SMTP_HOST: "",
        SMTP_FROM: "",
        SMTP_USER: "",
        SMTP_PASS: "",
      },
      legacyMasterSetup
    );
    const lmDb = new DatabaseSync(legacyMaster.dbPath);
    lmDb.exec("PRAGMA busy_timeout = 5000;");
    const lmUserCol = lmDb.prepare("PRAGMA table_info(users)").all().find((c) => c.name === "email_verified_at");
    const lmMasterRow = lmDb.prepare("SELECT id, role, email_verified_at, email_enc FROM users WHERE id = ?").get("legacy-master-1");
    const lmPropCol = lmDb.prepare("PRAGMA table_info(agenda_proposals)").all().find((c) => c.name === "proposer_id");
    const lmPropRow = lmDb.prepare("SELECT id, proposer_id, title FROM agenda_proposals WHERE id = ?").get("legacy-proposal-1");
    // 세션을 직접 넣어 기존 role='master' 계정으로 요청합니다.
    const lmToken = "legacy-master-session-token-1";
    lmDb
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(
        cryptoMod.createHash("sha256").update(lmToken).digest("hex"),
        "legacy-master-1",
        new Date().toISOString(),
        new Date(Date.now() + 3600000).toISOString()
      );
    lmDb.close();
    const lmClient = new Client(legacyMaster.base);
    lmClient.cookie = `coffeehouse_session=${lmToken}`;
    const lmDenied = await lmClient.get("/api/master/members");
    const lmMe = await lmClient.get("/api/auth/me");
    check(
      "no grandfathering: legacy role='master' row with email_verified_at NULL has no master access after migration",
      legacyMaster.healthy && lmUserCol && lmUserCol.notnull === 0 &&
        lmMasterRow?.role === "master" && lmMasterRow?.email_verified_at === null &&
        String(lmMasterRow?.email_enc || "").startsWith("enc:v1:") &&
        lmDenied.status === 403 &&
        lmMe.json?.user?.isMaster === false && lmMe.json?.user?.role === "user" &&
        lmMe.json?.user?.masterVerificationPending === true,
      `healthy=${legacyMaster.healthy} col=${!!lmUserCol} row=${JSON.stringify(lmMasterRow && { role: lmMasterRow.role, verified: lmMasterRow.email_verified_at, enc: String(lmMasterRow.email_enc || "").slice(0, 7) })} denied=${lmDenied.status} me=${JSON.stringify(lmMe.json?.user && { isMaster: lmMe.json.user.isMaster, role: lmMe.json.user.role, pending: lmMe.json.user.masterVerificationPending })}`
    );
    check(
      "migration: legacy agenda_proposals.proposer_id NOT NULL becomes nullable and keeps existing rows",
      lmPropCol && lmPropCol.notnull === 0 &&
        lmPropRow && lmPropRow.proposer_id === "legacy-master-1" && lmPropRow.title === "기존 제안",
      `notnull=${lmPropCol?.notnull} row=${JSON.stringify(lmPropRow)}`
    );

    // 운영+SMTP 미설정+DEV_ECHO_RESET_LINK=true: 재요청 응답·로그에 토큰·이메일 비노출
    const lmResend = await lmClient.post("/api/auth/verify-email/request", {});
    await new Promise((r) => setTimeout(r, 250));
    const lmLog = legacyMaster.getLog();
    const lmResendKeys = Object.keys(lmResend.json || {}).sort().join(",");
    const lmCheckDb = new DatabaseSync(legacyMaster.dbPath);
    lmCheckDb.exec("PRAGMA busy_timeout = 5000;");
    const lmTokRow = lmCheckDb
      .prepare("SELECT token_hash, purpose, used_at FROM email_verifications WHERE user_id = ?")
      .get("legacy-master-1");
    lmCheckDb.close();
    check(
      "verify email in production: SMTP off resend returns generic 200, no token or email in response or log",
      lmResend.status === 200 && lmResendKeys === "message,ok" &&
        !lmResend.text.includes("#verify-email=") &&
        !lmLog.includes("#verify-email=") && !lmLog.includes("legacy-master@example.com") &&
        lmLog.includes("인증 메일을 발송하지 못했습니다") &&
        lmTokRow?.purpose === "master_promotion" &&
        /^[0-9a-f]{64}$/.test(lmTokRow?.token_hash || "") && lmTokRow?.used_at === null,
      `resend=${lmResend.status} keys=${lmResendKeys} logLeak=${lmLog.includes("#verify-email=") || lmLog.includes("legacy-master@example.com")} tok=${JSON.stringify(lmTokRow)}`
    );

    // 문서에 적은 운영자 수동 승격 SQL: UPDATE users SET role='master', email_verified_at=... WHERE id=...
    const lmManualDb = new DatabaseSync(legacyMaster.dbPath);
    lmManualDb.exec("PRAGMA busy_timeout = 5000;");
    lmManualDb
      .prepare("UPDATE users SET role = 'master', email_verified_at = ? WHERE id = ?")
      .run("2026-12-31T00:00:00.000Z", "legacy-master-1");
    lmManualDb.close();
    const lmAfterMembers = await lmClient.get("/api/master/members");
    const lmAfterMe = await lmClient.get("/api/auth/me");
    check(
      "operator manual promotion SQL (SMTP unconfigured): UPDATE users role + email_verified_at restores master access",
      lmAfterMembers.status === 200 && lmAfterMe.json?.user?.isMaster === true && lmAfterMe.json?.user?.role === "master",
      `members=${lmAfterMembers.status} isMaster=${lmAfterMe.json?.user?.isMaster} role=${lmAfterMe.json?.user?.role}`
    );

    await legacyMaster.stop();
  }

  // --- PR #5: 만료 데이터 정리 배치 (기동 시 1회 + 주기) ---
  {
    const { DatabaseSync } = await import("node:sqlite");
    const expiredAt = "2000-01-01T00:00:00.000Z";
    const validAt = "2999-01-01T00:00:00.000Z";
    const nowAt = new Date().toISOString();

    const cleanupSrv = await startExtraServer("cleanup", {
      CLEANUP_INTERVAL_MS: "1000",
      NODE_ENV: "test",
      MASTER_EMAIL: "",
      ALLOW_MASTER_SIGNUP: "",
      SMTP_HOST: "",
      SMTP_FROM: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    });
    const cUser = new Client(cleanupSrv.base);
    const cEmail = `cleanup-${Date.now()}@example.com`;
    const cReg = await cUser.post("/api/auth/register", {
      email: cEmail,
      password: "cleanup-password-12",
      nickname: "정리 배치 테스터",
      termsConsent: true,
      privacyConsent: true,
      birthDate: "1990-01-15",
    });
    const cUserId = cReg.json?.user?.id;

    const makeMarkers = (tag) => ({
      expSess: `expired-session-${tag}`,
      valSess: `valid-session-${tag}`,
      expReset: `expired-reset-${tag}`,
      valReset: `valid-reset-${tag}`,
      expVerify: `expired-verify-${tag}`,
      valVerify: `valid-verify-${tag}`,
    });
    const insertFixtures = (conn, m, hashes) => {
      conn.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .run(m.expSess, cUserId, expiredAt, expiredAt);
      conn.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .run(m.valSess, cUserId, nowAt, validAt);
      conn.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .run(m.expReset, cUserId, nowAt, expiredAt);
      conn.prepare("INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .run(m.valReset, cUserId, nowAt, validAt);
      conn.prepare(
        "INSERT INTO email_verifications (token_hash, user_id, purpose, created_at, expires_at, used_at, attempts) VALUES (?, ?, 'master_promotion', ?, ?, NULL, 0)"
      ).run(m.expVerify, cUserId, nowAt, expiredAt);
      conn.prepare(
        "INSERT INTO email_verifications (token_hash, user_id, purpose, created_at, expires_at, used_at, attempts) VALUES (?, ?, 'master_promotion', ?, ?, NULL, 0)"
      ).run(m.valVerify, cUserId, nowAt, validAt);
      conn.prepare("INSERT INTO trial_redemption_hashes (email_hmac, created_at, expires_at) VALUES (?, ?, ?)")
        .run(hashes.exp, nowAt, expiredAt);
      conn.prepare("INSERT INTO trial_redemption_hashes (email_hmac, created_at, expires_at) VALUES (?, ?, ?)")
        .run(hashes.val, nowAt, validAt);
    };
    const existsIn = (conn, table, column, value) =>
      conn.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${column} = ?`).get(value).c;

    // 1) 주기 정리: 서버 기동 뒤에 넣은 만료 행이 인터벌(1초)로 지워지는지 봅니다.
    const tag1 = `p1-${Date.now()}`;
    const m1 = makeMarkers(tag1);
    const h1 = { exp: "1".repeat(64), val: "2".repeat(64) };
    const oldEventId = `cleanup-old-event-${tag1}`;
    const db1 = new DatabaseSync(cleanupSrv.dbPath);
    db1.exec("PRAGMA busy_timeout = 5000;");
    insertFixtures(db1, m1, h1);
    db1.prepare("INSERT INTO events (id, type, user_id, detail, created_at) VALUES (?, 'legacy_event', ?, NULL, ?)")
      .run(oldEventId, cUserId, expiredAt);
    db1.close();

    await new Promise((r) => setTimeout(r, 2800));

    const db1After = new DatabaseSync(cleanupSrv.dbPath);
    db1After.exec("PRAGMA busy_timeout = 5000;");
    const expiredLeft1 =
      existsIn(db1After, "sessions", "token_hash", m1.expSess) +
      existsIn(db1After, "password_resets", "token_hash", m1.expReset) +
      existsIn(db1After, "email_verifications", "token_hash", m1.expVerify) +
      existsIn(db1After, "trial_redemption_hashes", "email_hmac", h1.exp);
    const validKept1 =
      existsIn(db1After, "sessions", "token_hash", m1.valSess) +
      existsIn(db1After, "password_resets", "token_hash", m1.valReset) +
      existsIn(db1After, "email_verifications", "token_hash", m1.valVerify) +
      existsIn(db1After, "trial_redemption_hashes", "email_hmac", h1.val);
    const userKept1 = existsIn(db1After, "users", "id", cUserId);
    const oldEventKept1 = existsIn(db1After, "events", "id", oldEventId);
    db1After.close();
    check(
      "cleanup (periodic): expired sessions/password_resets/email_verifications/trial hashes are purged",
      cleanupSrv.healthy && cReg.status === 201 && expiredLeft1 === 0,
      `healthy=${cleanupSrv.healthy} reg=${cReg.status} expiredLeft=${expiredLeft1}`
    );
    check(
      "cleanup (periodic): unexpired rows and non-target data (users, events) are kept",
      cleanupSrv.healthy && validKept1 === 4 && userKept1 === 1 && oldEventKept1 === 1,
      `validKept=${validKept1}/4 userKept=${userKept1} oldEventKept=${oldEventKept1}`
    );

    // 2) 기동 시 정리: DB 사본에 만료/유효 행을 다시 넣고, 긴 주기(1시간)로 재기동해 기동 시 1회만 지워지는지 봅니다.
    const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), "coffeehouse-cleanup-startup-"));
    const copyDb = path.join(copyDir, "test.db");
    for (const suffix of ["", "-wal", "-shm"]) {
      if (fs.existsSync(cleanupSrv.dbPath + suffix)) {
        fs.copyFileSync(cleanupSrv.dbPath + suffix, copyDb + suffix);
      }
    }
    await cleanupSrv.stop();

    const tag2 = `p2-${Date.now()}`;
    const m2 = makeMarkers(tag2);
    const h2 = { exp: "3".repeat(64), val: "4".repeat(64) };
    const seedDb = new DatabaseSync(copyDb);
    seedDb.exec("PRAGMA busy_timeout = 5000;");
    insertFixtures(seedDb, m2, h2);
    seedDb.close();

    const startupSrv = await startExtraServer("cleanupstartup", {
      DATABASE_PATH: copyDb,
      CLEANUP_INTERVAL_MS: "3600000",
      NODE_ENV: "test",
      MASTER_EMAIL: "",
      ALLOW_MASTER_SIGNUP: "",
      SMTP_HOST: "",
      SMTP_FROM: "",
      SMTP_USER: "",
      SMTP_PASS: "",
    });
    const db2 = new DatabaseSync(copyDb);
    db2.exec("PRAGMA busy_timeout = 5000;");
    const expiredLeft2 =
      existsIn(db2, "sessions", "token_hash", m2.expSess) +
      existsIn(db2, "password_resets", "token_hash", m2.expReset) +
      existsIn(db2, "email_verifications", "token_hash", m2.expVerify) +
      existsIn(db2, "trial_redemption_hashes", "email_hmac", h2.exp);
    const validKept2 =
      existsIn(db2, "sessions", "token_hash", m2.valSess) +
      existsIn(db2, "password_resets", "token_hash", m2.valReset) +
      existsIn(db2, "email_verifications", "token_hash", m2.valVerify) +
      existsIn(db2, "trial_redemption_hashes", "email_hmac", h2.val);
    db2.close();
    check(
      "cleanup (startup): expired email_verifications/sessions/password_resets/trial hashes are purged on boot",
      startupSrv.healthy && expiredLeft2 === 0,
      `healthy=${startupSrv.healthy} expiredLeft=${expiredLeft2}`
    );
    check(
      "cleanup (startup): unexpired rows are kept on boot",
      startupSrv.healthy && validKept2 === 4,
      `validKept=${validKept2}/4`
    );

    await startupSrv.stop();
    try { fs.rmSync(copyDir, { recursive: true, force: true }); } catch {}
  }

}

async function cleanup() {
  if (smtpServer) {
    try { smtpServer.close(); } catch {}
  }
  if (child) {
    try {
      child.kill();
    } catch {
      // 무시
    }
    await new Promise((r) => setTimeout(r, 300));
    try {
      child.kill("SIGKILL");
    } catch {
      // 무시
    }
  }
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // 무시
  }
}

main()
  .then(async () => {
    if (globalThis.__dumpServerLog) globalThis.__dumpServerLog();
    await cleanup();
    const failed = results.filter((r) => !r.ok);
    console.log(
      `\nSmoke test: ${results.length - failed.length}/${results.length} passed` +
        (failed.length ? ` (${failed.length} failed)` : "")
    );
    process.exit(failed.length ? 1 : 0);
  })
  .catch(async (err) => {
    console.error(err);
    await cleanup();
    console.log("\nSmoke test: FAIL (unexpected error)");
    process.exit(1);
  });
