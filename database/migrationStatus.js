require('dotenv').config();
const path = require('node:path');
const pool = require('../src/config/database');
const { loadMigrations } = require('./migrationRunner');

async function migrationStatus(options = {}) {
  const db = options.pool || pool;
  const migrationsDir = options.migrationsDir || path.join(__dirname, 'migrations');
  const migrations = options.migrations || loadMigrations(migrationsDir);
  const client = await db.connect();
  try {
    const table = await client.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema='public' AND table_name='schema_migrations'`
    );
    if (!table.rows.length) {
      return { ledgerExists: false, applied: [], disk: migrations.map((item) => item.filename) };
    }
    const result = await client.query(
      'SELECT filename, checksum, applied_at FROM public.schema_migrations ORDER BY filename'
    );
    return { ledgerExists: true, applied: result.rows, disk: migrations.map((item) => item.filename) };
  } finally { client.release(); }
}

async function main() {
  try {
    const status = await migrationStatus();
    console.log(JSON.stringify(status, null, 2));
  } finally { await pool.end(); }
}

if (require.main === module) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { migrationStatus };
