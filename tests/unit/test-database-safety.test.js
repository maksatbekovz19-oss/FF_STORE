'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTestDatabaseConfiguration } = require('../../scripts/testDatabaseSafety');

const local = 'postgresql://tester@127.0.0.1:55439/ff_store_yupay_test';

test('integration database guard accepts only matching loopback disposable database URLs', () => {
  assert.equal(validateTestDatabaseConfiguration({ DATABASE_URL: local, TEST_DATABASE_URL: local, NODE_ENV: 'test' }), true);
});

test('integration database guard stops when DATABASE_URL names production', () => {
  assert.throws(() => validateTestDatabaseConfiguration({
    DATABASE_URL: 'postgresql://redacted@127.0.0.1:55439/ff_store_db',
    TEST_DATABASE_URL: local,
    NODE_ENV: 'test'
  }), /stopped because the configured database may be production/);
});

test('integration database guard refuses remote hosts and non-disposable names', () => {
  assert.throws(() => validateTestDatabaseConfiguration({
    DATABASE_URL: 'postgresql://tester@example.invalid:5432/live',
    TEST_DATABASE_URL: 'postgresql://tester@example.invalid:5432/ff_store_test',
    NODE_ENV: 'test'
  }), /configured database may be production|loopback database/);
  assert.throws(() => validateTestDatabaseConfiguration({
    DATABASE_URL: 'postgresql://tester@127.0.0.1:5432/ff_store',
    TEST_DATABASE_URL: 'postgresql://tester@127.0.0.1:5432/ff_store',
    NODE_ENV: 'test'
  }), /loopback database/);
});
