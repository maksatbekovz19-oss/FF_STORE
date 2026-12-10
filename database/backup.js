require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

function parseDatabaseUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL PostgreSQL URL болушу керек.');
  return {
    host: url.hostname,
    port: url.port || '5432',
    username: decodeURIComponent(url.username),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    password: decodeURIComponent(url.password)
  };
}

function createBackup(options = {}) {
  const databaseUrl = options.databaseUrl || process.env.DATABASE_URL;
  if (!databaseUrl) return Promise.reject(new Error('DATABASE_URL орнотулган эмес.'));
  if ((options.env || process.env).NODE_ENV === 'production' && options.allowProduction !== true) {
    return Promise.reject(new Error('Production backup requires explicit allowProduction=true.'));
  }

  const config = parseDatabaseUrl(databaseUrl);
  const outputDir = options.outputDir || path.join(__dirname, 'backups');
  fs.mkdirSync(outputDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = options.file || path.join(outputDir, `ff-store-${stamp}.dump`);

  return new Promise((resolve, reject) => {
    const child = spawn('pg_dump', [
      '--host', config.host,
      '--port', config.port,
      '--username', config.username,
      '--dbname', config.database,
      '--format=custom',
      '--file', file,
      '--no-owner',
      '--no-privileges'
    ], {
      env: { ...process.env, PGPASSWORD: config.password },
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) return resolve(file);
      reject(new Error(`pg_dump катасы: ${stderr.trim() || `exit ${code}`}`));
    });
  });
}

async function main() {
  try {
    const file = await createBackup();
    console.log(`Backup yaradıldı: ${file}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { createBackup, parseDatabaseUrl };
