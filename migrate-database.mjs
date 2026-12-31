#!/usr/bin/env node
// 디지털 커피하우스 DB 마이그레이션 보조 스크립트 (통합본)
//
// [원본 안내]
// 스키마 마이그레이션의 원본(source of truth)은 server/server.js 의 서버 기동 시
// 마이그레이션 블록입니다. 서버가 시작될 때 CREATE TABLE IF NOT EXISTS 와 기존 DB용
// ALTER TABLE / 인덱스 생성 / 평문 이메일·닉네임 암호화 변환이 자동으로 적용됩니다.
// 정상적인 배포에서는 이 스크립트를 따로 실행할 필요가 없습니다.
//
// 이 스크립트는 서버를 띄우지 않고 기존 DB 파일에 users.trial_started_at 컬럼만
// 단독으로 확인·추가해야 할 때 쓰는 보조 도구입니다.
// (2026-12-31: 기존 migrate-trial-started-at.mjs 를 이 파일로 통합했습니다.)
//
// 사용법:
//   node migrate-database.mjs [dbPath]
//   DATABASE_PATH=/path/to/coffeehouse.db node migrate-database.mjs
//   (경로 우선순위: [dbPath] 인자 > DATABASE_PATH > DB_PATH > server/data/coffeehouse.db)
//   ※ server/server.js 는 DATABASE_PATH(1순위) → DB_PATH(2순위) → 기본값 순으로 읽습니다.
//     (server.js:112-113 `process.env.DATABASE_PATH || process.env.DB_PATH || "server/data/coffeehouse.db"`)
//
// 안전 수칙:
// - 운영 DB에 바로 실행하지 말고 백업 사본에서 먼저 리허설합니다.
//   (pm/DEPLOYMENT-RUNBOOK.md §6.1)
// - 서버는 SQLite를 WAL 모드(PRAGMA journal_mode = WAL, server.js:246)로 엽니다. 서버가
//   실행 중일 때 coffeehouse.db 파일만 복사하면 최근 커밋이 빠지거나 -wal 파일과 내용이
//   어긋날 수 있습니다. 안전한 백업은 (a) 서버를 중단한 뒤 coffeehouse.db(+ 있으면 -wal/-shm)
//   복사, 또는 (b) `VACUUM INTO` 로 일관된 사본 만들기입니다. (pm/DEPLOYMENT-RUNBOOK.md §3)
// - DATA_ENCRYPTION_KEY 환경변수를 설정하지 않으면 서버가 DB 옆에 coffeehouse.db.encryption-key
//   파일을 자동 생성합니다(server.js:229-238). 이 키 파일 없이 .db만 백업·복원하면 암호화된
//   이메일·닉네임(email_enc/nickname_enc)을 복호화할 수 없습니다. 키 파일은 DB와 함께 백업하고,
//   운영에서는 고정된 DATA_ENCRYPTION_KEY 환경변수를 강력 권장합니다.
// - 마이그레이션 리허설로 사본에 서버를 띄울 때도 운영과 같은 키(같은 DATA_ENCRYPTION_KEY
//   환경변수 또는 같은 coffeehouse.db.encryption-key 파일)를 써야 합니다.
// - 마이그레이션 후 `PRAGMA integrity_check`로 DB 무결성을 확인하며, 결과가 `ok`가 아니면 실패(종료 코드 1)로 끝납니다.
// - 실패하면 트랜잭션을 롤백하고 종료 코드 1로 끝납니다. (성공으로 오인되는 0 종료 금지)

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rawPath =
  process.argv[2] ||
  process.env.DATABASE_PATH ||
  process.env.DB_PATH ||
  path.join('server', 'data', 'coffeehouse.db');
const dbPath = path.isAbsolute(rawPath) ? rawPath : path.resolve(__dirname, rawPath);

let db = null;
let inTransaction = false;
let exitCode = 0;

console.log('[DB Migration] Opening database:', dbPath);

try {
  if (!fs.existsSync(dbPath)) {
    throw new Error(`데이터베이스 파일이 없습니다: ${dbPath}`);
  }

  db = new DatabaseSync(dbPath);
  console.log('[DB Migration] Database opened');

  // 빈 파일(또는 잘못된 DB)을 마이그레이션한 척하지 않도록 users 테이블 존재를 먼저 확인합니다.
  const usersTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  if (!usersTable) {
    throw new Error(
      'users 테이블을 찾을 수 없습니다. server/server.js 로 먼저 초기화했는지 확인하세요.'
    );
  }

  const columns = db.prepare('PRAGMA table_info(users)').all();
  const hasTrialColumn = columns.some((col) => col.name === 'trial_started_at');
  console.log('[DB Migration] Has trial_started_at column:', hasTrialColumn ? 'YES' : 'NO');

  if (!hasTrialColumn) {
    console.log('[DB Migration] Adding trial_started_at column...');
    db.exec('BEGIN');
    inTransaction = true;
    try {
      db.exec('ALTER TABLE users ADD COLUMN trial_started_at TEXT;');
      db.exec('COMMIT');
      inTransaction = false;
    } catch (err) {
      // 트랜잭션이 열린 상태일 때만 롤백하고, 롤백 실패가 원인 오류를 덮지 않게 합니다.
      if (inTransaction) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // 롤백 실패는 무시하고 원인 오류를 그대로 던집니다.
        }
        inTransaction = false;
      }
      throw err;
    }
    console.log('[DB Migration] Column added successfully');
  } else {
    console.log('[DB Migration] Column already exists, skipping');
  }

  const newColumns = db.prepare('PRAGMA table_info(users)').all();
  console.log('[DB Migration] Current columns:', newColumns.map((c) => c.name));

  // db를 닫기 전에 DB 무결성을 확인합니다. ok가 아니면 실패로 처리합니다.
  const integrityRows = db.prepare('PRAGMA integrity_check').all();
  const integrityMessages = integrityRows.map((row) => Object.values(row)[0]);
  const integrityOk = integrityMessages.length === 1 && integrityMessages[0] === 'ok';
  console.log('[DB Migration] integrity_check:', integrityOk ? 'ok' : integrityMessages.join('; '));
  if (!integrityOk) {
    throw new Error(`integrity_check 실패: ${integrityMessages.join('; ')}`);
  }

  console.log('[DB Migration] Migration completed');
} catch (error) {
  console.error('[DB Migration] Migration failed:', error.message);
  exitCode = 1;
} finally {
  if (db) {
    try {
      if (inTransaction) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // 무시
        }
        inTransaction = false;
      }
      db.close();
    } catch (closeError) {
      console.error('[DB Migration] Failed to close database:', closeError.message);
      exitCode = 1;
    }
  }
}

process.exit(exitCode);
