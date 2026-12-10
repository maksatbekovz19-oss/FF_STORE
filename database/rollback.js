require('dotenv').config();
const fs = require('node:fs');
const { spawn } = require('node:child_process');

function parseDatabaseUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('PostgreSQL DATABASE_URL керек.');
  return {
    host: url.hostname,
    port: url.port || '5432',
    username: decodeURIComponent(url.username),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    password: decodeURIComponent(url.password)
  };
}

function restoreBackupToSeparateDatabase(options = {}) {
  const backupFile = options.file;
  const targetUrl = options.targetDatabaseUrl;
  if (!backupFile) return Promise.reject(new Error('Rollback backup файлы көрсөтүлгөн эмес.'));
  if (!fs.existsSync(backupFile)) return Promise.reject(new Error('Backup файлы табылган жок.'));
  if (!targetUrl) return Promise.reject(new Error('Rollback үчүн өзүнчө target DATABASE URL керек.'));

  const target = parseDatabaseUrl(targetUrl);
  return new Promise((resolve, reject) => {
    const child = spawn('pg_restore', [
      '--host', target.host,
      '--port', target.port,
      '--username', target.username,
      '--dbname', target.database,
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-privileges',
      backupFile
    ], {
      env: { ...process.env, PGPASSWORD: target.password },
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve(target.database);
      reject(new Error(`pg_restore катасы: ${stderr.trim() || `exit ${code}`}`));
    });
  });
}

async function main() {
  try {
    const database = await restoreBackupToSeparateDatabase({
      file: process.env.ROLLBACK_BACKUP_FILE,
      targetDatabaseUrl: process.env.ROLLBACK_TARGET_DATABASE_URL
    });
    console.log(`Rollback restore separate databaseга аткарылды: ${database}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { restoreBackupToSeparateDatabase, parseDatabaseUrl };
