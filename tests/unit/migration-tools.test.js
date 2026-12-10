const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseDatabaseUrl: parseBackupUrl, createBackup } = require('../../database/backup');
const { parseDatabaseUrl: parseRollbackUrl, restoreBackupToSeparateDatabase } = require('../../database/rollback');

test('backup parser extracts PostgreSQL connection values', () => {
  const config = parseBackupUrl('postgres://store_user:secret@db.example.com:5432/store_db');
  assert.equal(config.host, 'db.example.com');
  assert.equal(config.port, '5432');
  assert.equal(config.username, 'store_user');
  assert.equal(config.database, 'store_db');
});

test('backup rejects production unless explicitly allowed', async () => {
  await assert.rejects(createBackup({
    databaseUrl: 'postgres://store_user:secret@db.example.com/store_db',
    env: { NODE_ENV: 'production' }
  }), /explicit allowProduction=true/);
});

test('rollback requires both backup file and separate target URL', async () => {
  await assert.rejects(restoreBackupToSeparateDatabase({}), /backup файлы/);

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-store-rollback-'));
  const backupFile = path.join(directory, 'sample.dump');
  fs.writeFileSync(backupFile, 'test');
  await assert.rejects(restoreBackupToSeparateDatabase({ file: backupFile }), /өзүнчө target DATABASE URL/);
  fs.rmSync(directory, { recursive: true, force: true });
});

test('rollback parser rejects non-PostgreSQL URLs', () => {
  assert.throws(() => parseRollbackUrl('mysql://user:secret@host/db'), /PostgreSQL DATABASE_URL/);
});
