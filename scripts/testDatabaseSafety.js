'use strict';

require('dotenv').config({ quiet: true });

function parseTarget(value) {
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) return null;
    return { host: url.hostname.toLowerCase(), database: decodeURIComponent(url.pathname.slice(1)).toLowerCase() };
  } catch (_) { return null; }
}

function isProductionTarget(value, env = process.env) {
  const target = parseTarget(value);
  if (!target) return true;
  return env.NODE_ENV === 'production'
    || Boolean(env.RENDER || env.RENDER_SERVICE_ID)
    || target.database === 'ff_store_db'
    || target.host.endsWith('.render.com')
    || target.host.endsWith('.render.internal');
}

function validateTestDatabaseConfiguration(env = process.env) {
  if (!env.DATABASE_URL || !env.TEST_DATABASE_URL) throw new Error('Integration tests require DATABASE_URL and TEST_DATABASE_URL for a disposable local database.');
  if (isProductionTarget(env.DATABASE_URL, env) || isProductionTarget(env.TEST_DATABASE_URL, { ...env, NODE_ENV: 'test', RENDER: '', RENDER_SERVICE_ID: '' })) {
    throw new Error('Integration tests stopped because the configured database may be production.');
  }
  const configured = parseTarget(env.DATABASE_URL);
  const test = parseTarget(env.TEST_DATABASE_URL);
  const loopback = new Set(['localhost', '127.0.0.1', '::1', '']);
  if (!loopback.has(test.host) || !/(?:^|[_-])(test|testing|disposable)(?:$|[_-])/i.test(test.database)) {
    throw new Error('Integration tests require a loopback database with a test or disposable name.');
  }
  if (configured.host !== test.host || configured.database !== test.database) {
    throw new Error('DATABASE_URL must target the same disposable test database as TEST_DATABASE_URL.');
  }
  return true;
}

function prepareTestDatabase(env = process.env) {
  validateTestDatabaseConfiguration(env);
  env.DATABASE_URL = env.TEST_DATABASE_URL;
  env.NODE_ENV = 'test';
  env.YUPAY_WORKER_ENABLED = 'false';
  env.YUPAY_FULFILLMENT_ENABLED = 'false';
  env.YUPAY_WEBHOOK_ENABLED = 'false';
  return true;
}

module.exports = { parseTarget, isProductionTarget, validateTestDatabaseConfiguration, prepareTestDatabase };
