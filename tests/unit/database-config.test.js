const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const databasePath = path.resolve(__dirname, '../../src/config/database.js');
const pgPath = require.resolve('pg');

function loadPoolConfig({ nodeEnv, databaseUrl, databaseSslMode }) {
  const originalPool = require.cache[pgPath];
  const originalDatabase = require.cache[databasePath];
  const originalNodeEnv = process.env.NODE_ENV;
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalDatabaseSslMode = process.env.DATABASE_SSL_MODE;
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
  if (databaseSslMode === undefined) delete process.env.DATABASE_SSL_MODE;
  else process.env.DATABASE_SSL_MODE = databaseSslMode;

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
    if (originalDatabaseSslMode === undefined) delete process.env.DATABASE_SSL_MODE;
    else process.env.DATABASE_SSL_MODE = originalDatabaseSslMode;
  }
}

test('production defaults to full certificate verification and removes SSL URL overrides', () => {
  const config = loadPoolConfig({
    nodeEnv: 'production',
    databaseUrl: 'postgres://user:password@db.example/store?sslmode=verify-full&ssl=0&sslnegotiation=direct&application_name=ff-store'
  });

  assert.equal(config.ssl.rejectUnauthorized, true);
  const connectionUrl = new URL(config.connectionString);
  assert.equal(connectionUrl.searchParams.has('sslmode'), false);
  assert.equal(connectionUrl.searchParams.has('ssl'), false);
  assert.equal(connectionUrl.searchParams.has('sslnegotiation'), false);
  assert.equal(connectionUrl.searchParams.get('application_name'), 'ff-store');

  const ConnectionParameters = require('pg/lib/connection-parameters');
  const actualPgConfig = new ConnectionParameters(config);
  assert.equal(actualPgConfig.ssl.rejectUnauthorized, true);
});

test('production maps Render internal sslmode=require to TLS without certificate verification', () => {
  const config = loadPoolConfig({
    nodeEnv: 'production',
    databaseUrl: 'postgres://user:password@db.example/store?sslmode=require',
    databaseSslMode: undefined
  });

  assert.equal(config.ssl.rejectUnauthorized, false);
  assert.equal(new URL(config.connectionString).searchParams.has('sslmode'), false);
  const ConnectionParameters = require('pg/lib/connection-parameters');
  const actualPgConfig = new ConnectionParameters(config);
  assert.equal(actualPgConfig.ssl.rejectUnauthorized, false);
});

test('DATABASE_SSL_MODE explicitly selects verified SSL over connection-string mode', () => {
  const config = loadPoolConfig({
    nodeEnv: 'production',
    databaseUrl: 'postgres://user:password@db.example/store?sslmode=require',
    databaseSslMode: 'verify-full'
  });

  assert.equal(config.ssl.rejectUnauthorized, true);
  assert.equal(new URL(config.connectionString).searchParams.has('sslmode'), false);
});

test('development PostgreSQL pool keeps local SSL behavior and connection string unchanged', () => {
  const connectionString = 'postgres://localhost/store?sslmode=disable';
  const config = loadPoolConfig({ nodeEnv: 'development', databaseUrl: connectionString });

  assert.equal(config.ssl, false);
  assert.equal(config.connectionString, connectionString);
});
