import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, 'server', 'data', 'coffeehouse.db');
console.log('Database path:', dbPath);

const db = new DatabaseSync(dbPath);
console.log('Database opened');

// 테이블 목록 확인
const tableNames = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log('Tables:', tableNames.map(t => t.name));

// 컬럼 정보 확인
const columnInfo = db.prepare("PRAGMA table_info(users)").all();
console.log('Columns:', columnInfo.map(c => c.name));

db.close();
