const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { migrate, INITIAL_REQUIRED_COLUMNS } = require('../../database/migrationRunner');

const coreTables = ['users', 'admins', 'categories', 'products', 'orders', 'order_items', 'payments', 'payment_events', 'sessions'];
const categorySlugs = ['membership', 'accounts', 'special-offers', 'gift-cards', 'vip-club', 'tournaments', 'ff-market'];

function fixtureDir(t, files = {
  '001_initial.sql': '-- migration 001_initial.sql',
  '002_marketplace_categories.sql': '-- migration 002_marketplace_categories.sql',
  '003_order_player_id.sql': '-- migration 003_order_player_id.sql',
  '004_add_diamonds_category.sql': '-- migration 004_add_diamonds_category.sql',
  '005_add_product_diamond_amount.sql': '-- migration 005_add_product_diamond_amount.sql'
}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-store-migrations-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const [filename, contents] of Object.entries(files)) fs.writeFileSync(path.join(directory, filename), contents);
  return directory;
}

function fakePool(options = {}) {
  const state = {
    ledgerExists: false,
    applied: [...(options.applied || [])],
    existingTables: new Set(options.existingTables || []),
    categorySlugs: new Set(options.categorySlugs || []),
    missingColumns: new Set(options.missingColumns || []),
    missingIndexes: new Set(options.missingIndexes || []),
    pgcrypto: options.pgcrypto !== false,
    hasPlayerId: Boolean(options.hasPlayerId),
    committedSql: [],
    rollbackCount: 0,
    lockAcquired: false,
    lockReleased: false,
    released: false
  };
  const client = {
    transaction: null,
    async query(sql, params = []) {
      const text = String(sql).trim();
      if (text.startsWith('SELECT pg_advisory_lock')) { state.lockAcquired = true; return { rows: [] }; }
      if (text.startsWith('SELECT pg_advisory_unlock')) { state.lockReleased = true; return { rows: [] }; }
      if (text.startsWith('CREATE TABLE IF NOT EXISTS public.schema_migrations')) { state.ledgerExists = true; return { rows: [] }; }
      if (text.startsWith('SELECT filename, checksum FROM public.schema_migrations')) return { rows: [...state.applied] };
      if (text.startsWith('SELECT table_name FROM information_schema.tables')) {
        return { rows: (params[0] || []).filter((name) => state.existingTables.has(name)).map((table_name) => ({ table_name })) };
      }
      if (text.startsWith('SELECT table_name, column_name FROM information_schema.columns')) {
        const rows = [];
        for (const [table_name, columns] of Object.entries(INITIAL_REQUIRED_COLUMNS)) {
          for (const column_name of columns) {
            if (!state.missingColumns.has(`${table_name}.${column_name}`)) rows.push({ table_name, column_name });
          }
        }
        return { rows };
      }
      if (text.startsWith('SELECT indexname FROM pg_indexes')) {
        return { rows: (params[0] || []).filter((indexname) => !state.missingIndexes.has(indexname)).map((indexname) => ({ indexname })) };
      }
      if (text.startsWith('SELECT EXISTS (SELECT 1 FROM pg_extension')) return { rows: [{ installed: state.pgcrypto }] };
      if (text.startsWith('SELECT slug FROM public.categories')) {
        return { rows: (params[0] || []).filter((slug) => state.categorySlugs.has(slug)).map((slug) => ({ slug })) };
      }
      if (text.startsWith('SELECT 1 FROM information_schema.columns')) return { rows: state.hasPlayerId ? [{ '?column?': 1 }] : [] };
      if (text === 'BEGIN') { this.transaction = { applied: [], sql: [] }; return { rows: [] }; }
      if (text === 'COMMIT') {
        state.applied.push(...this.transaction.applied);
        state.committedSql.push(...this.transaction.sql);
        this.transaction = null;
        return { rows: [] };
      }
      if (text === 'ROLLBACK') { state.rollbackCount += 1; this.transaction = null; return { rows: [] }; }
      if (text.startsWith('INSERT INTO public.schema_migrations')) {
        this.transaction.applied.push({ filename: params[0], checksum: params[1] });
        return { rows: [] };
      }
      if (text.startsWith('-- migration')) {
        if (text.includes('FAIL_MIGRATION')) throw new Error('fixture migration failure');
        this.transaction.sql.push(text);
        return { rows: [] };
      }
      throw new Error(`Unexpected fake database query: ${text}`);
    },
    release() { state.released = true; }
  };
  return { state, pool: { async connect() { return client; } } };
}

test('fresh database applies each migration once and records it', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool();
  const first = await migrate(fake.pool, { migrationsDir });
  const second = await migrate(fake.pool, { migrationsDir });

  assert.deepEqual(first.applied, [
    '001_initial.sql', '002_marketplace_categories.sql', '003_order_player_id.sql',
    '004_add_diamonds_category.sql', '005_add_product_diamond_amount.sql'
  ]);
  assert.deepEqual(second.applied, []);
  assert.equal(fake.state.applied.length, 5);
  assert.equal(fake.state.committedSql.length, 5);
  assert.equal(fake.state.lockAcquired, true);
  assert.equal(fake.state.lockReleased, true);
  assert.equal(fake.state.released, true);
});

test('fully verified legacy schema is baselined without rerunning SQL', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool({ existingTables: coreTables, categorySlugs, hasPlayerId: true });
  const result = await migrate(fake.pool, { migrationsDir });

  assert.deepEqual(result.applied, ['004_add_diamonds_category.sql', '005_add_product_diamond_amount.sql']);
  assert.equal(fake.state.applied.length, 5);
  assert.equal(fake.state.committedSql.length, 2);
});

test('legacy schema without player_id applies only the additive player id migration', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool({ existingTables: coreTables, categorySlugs, hasPlayerId: false });
  const result = await migrate(fake.pool, { migrationsDir });

  assert.deepEqual(result.applied, [
    '003_order_player_id.sql', '004_add_diamonds_category.sql', '005_add_product_diamond_amount.sql'
  ]);
  assert.equal(fake.state.applied.length, 5);
  assert.equal(fake.state.committedSql.length, 3);
  assert.match(fake.state.committedSql[0], /003_order_player_id/);
});

test('partial untracked schema is left untouched and migration is refused', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool({ existingTables: ['orders', 'products'] });

  await assert.rejects(migrate(fake.pool, { migrationsDir }), /Untracked partial schema/);
  assert.equal(fake.state.applied.length, 0);
  assert.equal(fake.state.committedSql.length, 0);
  assert.equal(fake.state.lockReleased, true);
});

test('legacy schema with incomplete marketplace data is not modified automatically', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool({ existingTables: coreTables, categorySlugs: ['membership'], hasPlayerId: false });

  await assert.rejects(migrate(fake.pool, { migrationsDir }), /incomplete marketplace categories/);
  assert.equal(fake.state.applied.length, 0);
  assert.equal(fake.state.committedSql.length, 0);
});

test('legacy tables missing initial columns are not baselined', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool({
    existingTables: coreTables,
    categorySlugs,
    hasPlayerId: true,
    missingColumns: ['orders.total']
  });

  await assert.rejects(migrate(fake.pool, { migrationsDir }), /Untracked partial schema/);
  assert.equal(fake.state.applied.length, 0);
  assert.equal(fake.state.committedSql.length, 0);
});

test('changed applied migration checksum blocks subsequent migrations', async (t) => {
  const migrationsDir = fixtureDir(t);
  const fake = fakePool();
  await migrate(fake.pool, { migrationsDir });
  fs.writeFileSync(path.join(migrationsDir, '002_marketplace_categories.sql'), '-- changed migration');

  await assert.rejects(migrate(fake.pool, { migrationsDir }), /checksum changed/);
  assert.equal(fake.state.committedSql.length, 5);
});

test('failed migration rolls back its SQL and tracking record', async (t) => {
  const migrationsDir = fixtureDir(t, { '001_initial.sql': '-- migration FAIL_MIGRATION' });
  const fake = fakePool();

  await assert.rejects(migrate(fake.pool, { migrationsDir }), /fixture migration failure/);
  assert.equal(fake.state.applied.length, 0);
  assert.equal(fake.state.committedSql.length, 0);
  assert.equal(fake.state.rollbackCount, 1);
  assert.equal(fake.state.lockReleased, true);
});
