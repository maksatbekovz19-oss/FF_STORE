const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const LOCK_ID = 703491207;
const INITIAL_MIGRATION = '001_initial.sql';
const MARKETPLACE_MIGRATION = '002_marketplace_categories.sql';
const PLAYER_ID_MIGRATION = '003_order_player_id.sql';
const CORE_TABLES = [
  'users', 'admins', 'categories', 'products', 'orders', 'order_items',
  'payments', 'payment_events', 'sessions'
];
const MARKETPLACE_CATEGORY_SLUGS = [
  'membership', 'accounts', 'special-offers', 'gift-cards',
  'vip-club', 'tournaments', 'ff-market'
];
const INITIAL_REQUIRED_COLUMNS = {
  users: ['id', 'name', 'email', 'phone', 'password_hash', 'created_at', 'updated_at'],
  admins: ['id', 'name', 'email', 'password_hash', 'created_at', 'updated_at'],
  categories: ['id', 'name', 'slug', 'description', 'sort_order', 'is_active', 'created_at', 'updated_at'],
  products: ['id', 'category_id', 'name', 'slug', 'description', 'price', 'image_url', 'status', 'stock', 'created_at', 'updated_at'],
  orders: ['id', 'order_number', 'user_id', 'customer_name', 'customer_email', 'customer_phone', 'status', 'subtotal', 'total', 'currency', 'created_at', 'updated_at'],
  order_items: ['id', 'order_id', 'product_id', 'product_name', 'unit_price', 'quantity', 'line_total', 'created_at'],
  payments: ['id', 'order_id', 'provider', 'provider_payment_id', 'amount', 'currency', 'status', 'created_at', 'updated_at'],
  payment_events: ['id', 'payment_id', 'provider_event_id', 'event_type', 'payload', 'signature_valid', 'processed_at', 'created_at'],
  sessions: ['sid', 'sess', 'expire']
};
const INITIAL_REQUIRED_INDEXES = [
  'idx_products_category', 'idx_products_status', 'idx_orders_status',
  'idx_orders_customer_email', 'idx_order_items_order',
  'idx_payments_status', 'idx_sessions_expire'
];

function loadMigrations(migrationsDir) {
  return fs.readdirSync(migrationsDir)
    .filter((filename) => /^\d+_[a-z0-9_-]+\.sql$/i.test(filename))
    .sort()
    .map((filename) => {
      const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
      return {
        filename,
        sql,
        checksum: crypto.createHash('sha256').update(sql).digest('hex')
      };
    });
}

async function inTransaction(client, callback) {
  await client.query('BEGIN');
  try {
    const result = await callback();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  }
}

async function inspectLegacySchema(client) {
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema='public' AND table_name = ANY($1::text[])`,
    [CORE_TABLES]
  );
  const existing = new Set(tables.rows.map((row) => row.table_name));
  if (existing.size === 0) return { kind: 'empty' };
  if (existing.size !== CORE_TABLES.length) {
    return { kind: 'partial', existing: [...existing] };
  }

  const columns = await client.query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema='public' AND table_name = ANY($1::text[])`,
    [CORE_TABLES]
  );
  const availableColumns = new Map(CORE_TABLES.map((table) => [table, new Set()]));
  for (const row of columns.rows) availableColumns.get(row.table_name)?.add(row.column_name);
  const missingColumns = Object.entries(INITIAL_REQUIRED_COLUMNS).flatMap(([table, required]) =>
    required.filter((column) => !availableColumns.get(table)?.has(column)).map((column) => `${table}.${column}`)
  );
  const indexes = await client.query(
    `SELECT indexname FROM pg_indexes
     WHERE schemaname='public' AND indexname = ANY($1::text[])`,
    [INITIAL_REQUIRED_INDEXES]
  );
  const availableIndexes = new Set(indexes.rows.map((row) => row.indexname));
  const missingIndexes = INITIAL_REQUIRED_INDEXES.filter((index) => !availableIndexes.has(index));
  const extension = await client.query("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pgcrypto') AS installed");
  if (missingColumns.length || missingIndexes.length || !extension.rows[0]?.installed) {
    return { kind: 'partial', existing: [...existing], missingColumns, missingIndexes, pgcrypto: Boolean(extension.rows[0]?.installed) };
  }

  const categories = await client.query(
    'SELECT slug FROM public.categories WHERE slug = ANY($1::text[])',
    [MARKETPLACE_CATEGORY_SLUGS]
  );
  const categorySlugs = new Set(categories.rows.map((row) => row.slug));
  const column = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema='public' AND table_name='orders' AND column_name='player_id'`
  );
  return {
    kind: 'legacy',
    marketplaceComplete: categorySlugs.size === MARKETPLACE_CATEGORY_SLUGS.length,
    hasPlayerId: column.rows.length > 0
  };
}

async function recordApplied(client, migration) {
  await client.query(
    `INSERT INTO public.schema_migrations(filename, checksum)
     VALUES ($1, $2)`,
    [migration.filename, migration.checksum]
  );
}

async function migrate(pool, options = {}) {
  const migrationsDir = options.migrationsDir || path.join(__dirname, 'migrations');
  const log = options.log || (() => {});
  const migrations = loadMigrations(migrationsDir);
  if (!migrations.length) throw new Error('No migration files found.');

  const client = await pool.connect();
  let lockAcquired = false;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    lockAcquired = true;
    await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);

    const appliedResult = await client.query(
      'SELECT filename, checksum FROM public.schema_migrations ORDER BY filename'
    );
    const applied = new Map(appliedResult.rows.map((row) => [row.filename, row.checksum.trim()]));
    const currentByName = new Map(migrations.map((migration) => [migration.filename, migration]));

    for (const [filename, checksum] of applied) {
      const current = currentByName.get(filename);
      if (!current) throw new Error(`Applied migration is missing from disk: ${filename}`);
      if (current.checksum !== checksum) {
        throw new Error(`Migration checksum changed after application: ${filename}`);
      }
    }

    if (applied.size === 0) {
      const legacy = await inspectLegacySchema(client);
      if (legacy.kind === 'partial') {
        throw new Error(`Untracked partial schema found (${legacy.existing.join(', ')}); refusing to run migrations.`);
      }
      if (legacy.kind === 'legacy') {
        if (!currentByName.has(INITIAL_MIGRATION)) throw new Error(`Cannot baseline legacy schema without ${INITIAL_MIGRATION}.`);
        if (!legacy.marketplaceComplete) {
          throw new Error('Untracked legacy schema has incomplete marketplace categories; refusing to alter existing data automatically.');
        }

        const baseline = [currentByName.get(INITIAL_MIGRATION), currentByName.get(MARKETPLACE_MIGRATION)].filter(Boolean);
        if (legacy.hasPlayerId) {
          if (!currentByName.has(PLAYER_ID_MIGRATION)) throw new Error(`Cannot baseline player_id without ${PLAYER_ID_MIGRATION}.`);
          baseline.push(currentByName.get(PLAYER_ID_MIGRATION));
        }
        await inTransaction(client, async () => {
          for (const migration of baseline) await recordApplied(client, migration);
        });
        for (const migration of baseline) applied.set(migration.filename, migration.checksum);
        log(`Baselined ${baseline.length} verified legacy migrations.`);
      }
    }

    const newlyApplied = [];
    for (const migration of migrations) {
      if (applied.has(migration.filename)) continue;
      await inTransaction(client, async () => {
        await client.query(migration.sql);
        await recordApplied(client, migration);
      });
      applied.set(migration.filename, migration.checksum);
      newlyApplied.push(migration.filename);
      log(`Applied ${migration.filename}`);
    }
    return { applied: newlyApplied, alreadyApplied: [...applied.keys()].filter((name) => !newlyApplied.includes(name)) };
  } finally {
    if (lockAcquired) {
      try { await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]); } catch (_) {}
    }
    client.release();
  }
}

module.exports = { migrate, loadMigrations, inspectLegacySchema, CORE_TABLES, INITIAL_REQUIRED_COLUMNS, INITIAL_REQUIRED_INDEXES, MARKETPLACE_CATEGORY_SLUGS };
