import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dataDir = path.join(__dirname, 'server', 'data');
const dbPath = path.join(dataDir, 'coffeehouse.db');

console.log('Database path:', dbPath);
console.log('File exists:', fs.existsSync(dbPath));

try {
  const db = new DatabaseSync(dbPath);
  console.log('Database opened successfully');

  await db.exec('PRAGMA foreign_keys = ON;');
  console.log('Foreign keys enabled');

  const tables = db.execSync("SELECT name FROM sqlite_master WHERE type='table' AND name='users';");
  console.log('Tables:', tables);

  const columns = db.execSync("PRAGMA table_info(users);");
  const hasTrialColumn = columns.some(line => line.includes('trial_started_at'));
  console.log('Has trial_started_at column:', hasTrialColumn);

  await db.exec('BEGIN TRANSACTION;');
  if (!hasTrialColumn) {
    console.log('Adding trial_started_at column...');
    await db.exec('ALTER TABLE users ADD COLUMN trial_started_at TEXT;');
    console.log('Column added successfully');
  } else {
    console.log('Column already exists, skipping');
  }
  await db.exec('COMMIT;');

  console.log('Migration completed successfully');

  // 변경 사항 확인
  const newColumns = db.execSync("PRAGMA table_info(users);");
  console.log('Updated column list:');

  db.close();

} catch (error) {
  console.error('Migration failed:', error.message);
  process.exit(1);
}
