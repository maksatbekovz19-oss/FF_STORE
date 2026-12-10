require('dotenv').config();
const path = require('node:path');
const pool = require('../src/config/database');
const { loadMigrations, CORE_TABLES } = require('./migrationRunner');

async function migrationStatus(options = {}) {
  const db = options.pool || pool;
  const migrationsDir = options.migrationsDir || path.join(__dirname, 'migrations');
  const migrations = options.migrations || loadMigrations(migrationsDir);
  const client = await db.connect();
  try {
    const database = await client.query('SELECT current_database() AS name');
    const tableResult = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema='public' AND table_name = ANY($1::text[]) ORDER BY table_name`,
      [CORE_TABLES]
    );
    const tables = tableResult.rows.map((row) => row.table_name);
    const missingTables = CORE_TABLES.filter((name) => !tables.includes(name));
    const table = await client.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema='public' AND table_name='schema_migrations'`
    );
    const result = table.rows.length
      ? await client.query('SELECT filename, checksum FROM public.schema_migrations ORDER BY filename')
      : { rows: [] };
    const diskByName = new Map(migrations.map((item) => [item.filename, item.checksum]));
    const appliedNames = result.rows.map((row) => row.filename);
    const appliedSet = new Set(appliedNames);
    return {
      database: database.rows[0]?.name,
      missingTables,
      migrations: {
        ledgerExists: table.rows.length > 0,
        applied: appliedNames,
        pending: migrations.map((item) => item.filename).filter((filename) => !appliedSet.has(filename)),
        mismatched: result.rows
          .filter((row) => diskByName.get(row.filename) !== row.checksum.trim())
          .map((row) => row.filename)
      }
    };
  } finally { client.release(); }
}

async function main() {
  try {
    const status = await migrationStatus();
    console.log(JSON.stringify(status, null, 2));
  } finally { await pool.end(); }
}

if (require.main === module) {
  main().catch(() => { console.error('Migration status unavailable.'); process.exitCode = 1; });
}

module.exports = { migrationStatus };
