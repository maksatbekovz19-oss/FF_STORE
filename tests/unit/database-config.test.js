const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const databasePath = path.resolve(__dirname, '../../src/config/database.js');
const pgPath = require.resolve('pg');

function loadPoolConfig({ nodeEnv, databaseUrl }) {
  const originalPool = require.cache[pgPath];
  const originalDatabase = require.cache[databasePath];
  const originalNodeEnv = process.env.NODE_ENV;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  let poolConfig;

  class MockPool {
    constructor(config) {
      poolConfig = config;
    }

    on() {}
  }

  require.cache[pgPath] = {
    id: pgPath,
    filename: pgPath,
    loaded: true,
    exports: { Pool: MockPool }
  };
  delete require.cache[databasePath];
  process.env.NODE_ENV = nodeEnv;
  process.env.DATABASE_URL = databaseUrl;

  try {
    require(databasePath);
    return poolConfig;
  } finally {
    if (originalPool) require.cache[pgPath] = originalPool;
    else delete require.cache[pgPath];
    if (originalDatabase) require.cache[databasePath] = originalDatabase;
    else delete require.cache[databasePath];
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  }
}

test('production PostgreSQL pool disables certificate verification and overrides URL SSL options', () => {
  const config = loadPoolConfig({
    nodeEnv: 'production',
    databaseUrl: 'postgres://user:password@db.example/store?sslmode=verify-full&sslrootcert=%2Ftmp%2Fca.pem&application_name=ff-store'
  });

  assert.deepEqual(config.ssl, { rejectUnauthorized: false });
  const connectionUrl = new URL(config.connectionString);
  assert.equal(connectionUrl.searchParams.has('sslmode'), false);
  assert.equal(connectionUrl.searchParams.has('sslrootcert'), false);
  assert.equal(connectionUrl.searchParams.get('application_name'), 'ff-store');
});

test('development PostgreSQL pool keeps local SSL behavior and connection string unchanged', () => {
  const connectionString = 'postgres://localhost/store?sslmode=disable';
  const config = loadPoolConfig({ nodeEnv: 'development', databaseUrl: connectionString });

  assert.equal(config.ssl, false);
  assert.equal(config.connectionString, connectionString);
});
