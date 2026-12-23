import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.join(__dirname, 'server', 'data');
const dbPath = path.join(dataDir, 'coffeehouse.db');

console.log('[DB Migration] Opening database:', dbPath);

try {
  const db = new DatabaseSync(dbPath);
  console.log('[DB Migration] Database opened');

  // trial_started_at 컬럼 존재 여부 확인
  const columns = db.prepare("PRAGMA table_info(users)").all();
  const hasTrialColumn = columns.some(col => col.name === 'trial_started_at'); // columns는 객체 타입

  console.log('[DB Migration] Has trial_started_at column:', hasTrialColumn ? 'YES' : 'NO');

  if (!hasTrialColumn) {
    console.log('[DB Migration] Adding trial_started_at column...');
    // BEGIN TRANSACTION
    db.prepare("BEGIN TRANSACTION").run();
    db.prepare("ALTER TABLE users ADD COLUMN trial_started_at TEXT;").run();
    // COMMIT
    db.prepare("COMMIT").run();
    console.log('[DB Migration] Column added successfully');
  } else {
    console.log('[DB Migration] Column already exists, skipping');
  }

  // 최신 컬럼 목록 출력
  const newColumns = db.prepare("PRAGMA table_info(users)").all();
  console.log('[DB Migration] Current columns:', newColumns.map(c => c.name));

  db.close();
  console.log('[DB Migration] Migration completed');

} catch (error) {
  console.error('[DB Migration] Migration failed:', error.message);
  // 마이그레이션 실패 시 프로세스가 종료되지 않도록 조치
}
