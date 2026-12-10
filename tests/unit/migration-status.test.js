const test = require('node:test');
const assert = require('node:assert/strict');
const { migrationStatus } = require('../../database/migrationStatus');

function createPool({ tables, ledgerExists, applied = [] }) {
  return {
    async connect() {
      return {
        async query(sql) {
          if (sql.startsWith('SELECT current_database()')) return { rows: [{ name: 'ff_store' }] };
          if (sql.includes('information_schema.tables') && sql.includes('ANY')) {
            return { rows: tables.map((table_name) => ({ table_name })) };
          }
          if (sql.includes("table_name='schema_migrations'")) return { rows: ledgerExists ? [{}] : [] };
          if (sql.includes('FROM public.schema_migrations')) return { rows: applied };
          throw new Error(`Unexpected query: ${sql}`);
        },
        release() {}
      };
    }
  };
}

test('migration status reports database name and missing core tables without a ledger', async () => {
  const status = await migrationStatus({
    pool: createPool({ tables: ['categories'], ledgerExists: false }),
    migrations: [{ filename: '001_initial.sql' }, { filename: '002_marketplace_categories.sql' }]
  });

  assert.equal(status.database, 'ff_store');
  assert.deepEqual(status.tables, ['categories']);
  assert.ok(status.missingTables.includes('sessions'));
  assert.equal(status.ledgerExists, false);
  assert.deepEqual(status.disk, ['001_initial.sql', '002_marketplace_categories.sql']);
});

test('migration status reports recorded migration state and complete core schema', async () => {
  const tables = ['users', 'admins', 'categories', 'products', 'orders', 'order_items', 'payments', 'payment_events', 'sessions'];
  const applied = [{ filename: '001_initial.sql', checksum: 'checksum', applied_at: '2026-01-01T00:00:00.000Z' }];
  const status = await migrationStatus({
    pool: createPool({ tables, ledgerExists: true, applied }),
    migrations: [{ filename: '001_initial.sql' }]
  });

  assert.equal(status.database, 'ff_store');
  assert.deepEqual(status.missingTables, []);
  assert.equal(status.ledgerExists, true);
  assert.deepEqual(status.applied, applied);
});
