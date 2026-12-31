#!/usr/bin/env node
// 디지털 커피하우스 — 마스터 수동 승격 보조 스크립트 (2026-12-31, PR #4)
//
// 용도:
// - SMTP를 설정할 수 없는 환경(또는 메일 수신이 불가능한 운영 비상 상황)에서
//   master-email 인증을 대신해 운영자가 대상 계정을 마스터로 수동 승격합니다.
//   (pm/DEPLOYMENT-RUNBOOK.md — "SMTP 미설정 시 운영자 수동 승격 절차")
// - 정상적인 경로는 가입 → 이메일 인증(POST /api/auth/verify-email/confirm) 입니다.
//   이 스크립트는 그 대체 수단이며, 실행 전후 상태를 화면에 그대로 출력합니다.
//
// 사용법:
//   node server/promote-master.mjs --email <마스터 이메일>
//   node server/promote-master.mjs --email <마스터 이메일> --yes   # 비대화형(확인 생략, 테스트/자동화용)
//
//   - DB 경로: DATABASE_PATH(1순위) → DB_PATH(2순위) → server/data/coffeehouse.db (server.js와 동일)
//     상대 경로는 프로젝트 루트 기준으로 해석합니다.
//   - 암호화 키: DATA_ENCRYPTION_KEY 환경변수(hex 64자 또는 base64 32바이트) →
//     없으면 DB 옆 <dbPath>.encryption-key 파일(서버와 동일한 키 로더). 키가 없으면 새로 만들지 않고 실패합니다.
//   - MASTER_EMAIL 환경변수(또는 .env)와 정규화(소문자·trim)한 --email 이 일치해야만 진행합니다.
//     일치하지 않거나 MASTER_EMAIL이 비어 있으면 승격하지 않고 종료 코드 1로 끝납니다.
//   - 대화형 실행에서는 대상 계정(id·현재 role·email_verified_at)을 보여 주고 `yes` 입력을 받습니다.
//   - 승격은 role='master', email_verified_at=now 로 한 트랜잭션에서 갱신합니다.
//     ※ no grandfathering: 이 스크립트를 실행하지 않은 기존 role='master' 계정은
//       email_verified_at이 NULL이므로 마스터 권한이 없습니다.
// - 실패하면 트랜잭션을 롤백하고 종료 코드 1로 끝납니다.

import { DatabaseSync } from "node:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SERVER_DIR, "..");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOG_PREFIX = "[promote-master]";

// server/server.js와 같은 .env 로더(프로젝트 루트 .env, 실제 환경변수가 우선).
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

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function parseArgs(argv) {
  const args = { email: "", yes: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--yes" || arg === "-y") {
      args.yes = true;
    } else if (arg === "--email") {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) throw new Error("--email 뒤에 이메일 주소가 필요합니다.");
      args.email = next;
      i += 1;
    } else if (arg.startsWith("--email=")) {
      args.email = arg.slice("--email=".length);
    } else {
      throw new Error(`알 수 없는 인자입니다: ${arg}`);
    }
  }
  return args;
}

function printUsage() {
  console.log(`사용법: node server/promote-master.mjs --email <마스터 이메일> [--yes]`);
  console.log(`  --email <addr>  MASTER_EMAIL과 일치하는 승격 대상 계정 이메일(필수)`);
  console.log("  --yes, -y       확인 입력(yes) 생략(테스트·자동화용)");
  console.log(`  --help, -h      이 도움말`);
}

// server/server.js의 loadEncryptionKey와 같은 형식(hex 64자 또는 base64 32바이트)을 읽되,
// 키가 없을 때 새 키를 만들지 않고 실패합니다(다른 키로 DB를 여는 사고 방지).
function resolveEncryptionKey(dbPath) {
  const raw = String(process.env.DATA_ENCRYPTION_KEY || "").trim();
  const fromString = (value) => {
    if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
    try {
      const buf = Buffer.from(value, "base64");
      if (buf.length === 32) return buf;
    } catch {
      // 무시
    }
    return null;
  };
  if (raw) {
    const key = fromString(raw);
    if (!key) throw new Error("DATA_ENCRYPTION_KEY는 32바이트 hex(64자) 또는 base64(32바이트)여야 합니다.");
    return key;
  }
  const keyFile = `${dbPath}.encryption-key`;
  try {
    const saved = fs.readFileSync(keyFile, "utf8").trim();
    const key = fromString(saved);
    if (key) return key;
  } catch {
    // 키 파일 없음
  }
  throw new Error(
    `암호화 키를 찾을 수 없습니다. DATA_ENCRYPTION_KEY 환경변수를 설정하거나 ${path.basename(keyFile)} 파일을 DB 옆에 두세요. (키 없이 새로 만들지 않습니다)`
  );
}

function decryptField(key, stored) {
  if (!stored || !String(stored).startsWith("enc:v1:")) return null;
  const parts = String(stored).split(":");
  if (parts.length !== 5) return null;
  const [, , ivB64, tagB64, dataB64] = parts;
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

// server.js의 readEmail과 같은 규칙: 암호문 복호화 → 실패/없음이면 평문 이메일 컬럼.
function readEmail(key, row) {
  if (!row) return null;
  return decryptField(key, row.email_enc) || row.email || null;
}

function askConfirmation(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (answer) => {
      answered = true;
      rl.close();
      resolve(answer);
    });
    rl.on("close", () => {
      if (!answered) resolve("");
    });
  });
}

async function main() {
  loadDotEnv();
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return 0;
  }
  const email = normalizeEmail(args.email);
  if (!email) {
    throw new Error("--email <마스터 이메일> 이 필요합니다.");
  }
  if (!EMAIL_RE.test(email) || email.length > 254) {
    throw new Error(`이메일 형식이 올바르지 않습니다: ${args.email}`);
  }
  const masterEmail = normalizeEmail(process.env.MASTER_EMAIL || "");
  if (!masterEmail) {
    throw new Error("MASTER_EMAIL 환경변수(또는 .env)가 설정되어 있지 않아 승격 대상 이메일을 확인할 수 없습니다.");
  }
  if (email !== masterEmail) {
    throw new Error(`이메일이 MASTER_EMAIL과 일치하지 않습니다: ${email} !== ${masterEmail}`);
  }

  const rawDbPath = process.env.DATABASE_PATH || process.env.DB_PATH || "server/data/coffeehouse.db";
  if (rawDbPath === ":memory:") {
    throw new Error(":memory: DB는 승격할 수 없습니다. DATABASE_PATH로 파일 경로를 지정하세요.");
  }
  const dbPath = path.resolve(PROJECT_ROOT, rawDbPath);
  if (!fs.existsSync(dbPath)) {
    throw new Error(`데이터베이스 파일이 없습니다: ${dbPath}`);
  }
  const key = resolveEncryptionKey(dbPath);

  let db = null;
  let inTransaction = false;
  try {
    db = new DatabaseSync(dbPath);
    db.exec("PRAGMA busy_timeout = 5000;");

    const usersTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
      .get();
    if (!usersTable) {
      throw new Error("users 테이블을 찾을 수 없습니다. server/server.js로 먼저 초기화했는지 확인하세요.");
    }

    // 이메일 조회: email_hash(HMAC) 우선, 없으면 행을 복호화해 대조합니다(레거시 평문 행 포함).
    const emailHash = crypto.createHmac("sha256", key).update(email).digest("hex");
    const matches = new Map();
    const byHash = db.prepare("SELECT * FROM users WHERE email_hash = ?").get(emailHash);
    if (byHash) matches.set(byHash.id, byHash);
    if (matches.size === 0) {
      const rows = db.prepare("SELECT * FROM users").all();
      for (const row of rows) {
        if (normalizeEmail(readEmail(key, row)) === email) matches.set(row.id, row);
      }
    }
    if (matches.size === 0) {
      throw new Error(`해당 이메일의 계정을 찾을 수 없습니다: ${email}`);
    }
    if (matches.size > 1) {
      throw new Error(`이메일에 해당하는 계정이 여러 개입니다(${matches.size}개). 수동 확인이 필요합니다: ${email}`);
    }
    const user = Array.from(matches.values())[0];
    if (user.withdrawn_at) {
      throw new Error(`탈퇴한 계정은 승격할 수 없습니다: ${user.id}`);
    }

    console.log(`${LOG_PREFIX} 승격 대상 계정:`);
    console.log(`  user id          : ${user.id}`);
    console.log(`  email            : ${email}`);
    console.log(`  현재 role        : ${user.role}`);
    console.log(`  email_verified_at: ${user.email_verified_at === null || user.email_verified_at === undefined ? "NULL" : user.email_verified_at}`);

    if (user.role === "master" && user.email_verified_at) {
      console.log(`${LOG_PREFIX} 이미 role='master'이고 이메일 인증이 완료된 계정입니다. 변경할 내용이 없습니다.`);
      return 0;
    }
    if (user.role !== "master" && user.email_verified_at) {
      console.log(`${LOG_PREFIX} 이미 이메일 인증이 완료된 계정입니다. role만 'master'로 갱신합니다.`);
    }

    if (!args.yes) {
      const answer = await askConfirmation("계속하려면 yes 를 입력하세요: ");
      if (String(answer || "").trim().toLowerCase() !== "yes") {
        throw new Error("확인 입력이 'yes'가 아니어 승격을 취소했습니다.");
      }
    }

    const now = new Date().toISOString();
    db.exec("BEGIN");
    inTransaction = true;
    try {
      db.prepare("UPDATE users SET role = 'master', email_verified_at = ? WHERE id = ?").run(now, user.id);
      // 미사용 이메일 인증 토큰이 있으면 함께 정리(무효화)합니다. (테이블이 없는 오래된 DB는 건너뜀)
      const hasVerifyTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'email_verifications'")
        .get();
      if (hasVerifyTable) {
        db.prepare(
          "UPDATE email_verifications SET used_at = COALESCE(used_at, ?) WHERE user_id = ? AND used_at IS NULL"
        ).run(now, user.id);
      }
      db.exec("COMMIT");
      inTransaction = false;
    } catch (err) {
      if (inTransaction) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // 롤백 실패는 무시하고 원인 오류를 그대로 던집니다.
        }
        inTransaction = false;
      }
      throw err;
    }

    const updated = db.prepare("SELECT id, role, email_verified_at FROM users WHERE id = ?").get(user.id);
    console.log(`${LOG_PREFIX} 승격 완료:`);
    console.log(`  user id          : ${updated.id}`);
    console.log(`  role             : ${updated.role}`);
    console.log(`  email_verified_at: ${updated.email_verified_at}`);
    return 0;
  } finally {
    if (db) {
      try {
        if (inTransaction) {
          try {
            db.exec("ROLLBACK");
          } catch {
            // 무시
          }
          inTransaction = false;
        }
        db.close();
      } catch (closeError) {
        console.error(`${LOG_PREFIX} 데이터베이스 닫기 실패:`, closeError.message);
      }
    }
  }
}

main()
  .then((code) => {
    process.exit(typeof code === "number" ? code : 0);
  })
  .catch((error) => {
    console.error(`${LOG_PREFIX} 실패:`, error && error.message ? error.message : error);
    process.exit(1);
  });
