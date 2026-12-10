const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../../database/seed');

function fakePool(existingAdminHash = 'existing-admin-hash') {
  const state = { queries: [], adminHash: existingAdminHash };
  return {
    state,
    async query(sql, values) {
      state.queries.push({ sql: String(sql), values });
      if (String(sql).includes('INSERT INTO admins')) {
        assert.match(String(sql), /ON CONFLICT \(email\) DO NOTHING/i);
      }
      return { rows: [] };
    }
  };
}

test('seed uses insert-only conflict handling and preserves existing admin credentials', async () => {
  const db = fakePool();
  let hashCalls = 0;
  await seed({
    pool: db,
    bcrypt: { async hash() { hashCalls += 1; return 'new-test-hash'; } },
    env: { NODE_ENV: 'development', ADMIN_EMAIL: 'admin@example.invalid', ADMIN_PASSWORD: 'test-password' }
  });

  assert.equal(db.state.queries.length, 2);
  for (const { sql } of db.state.queries) {
    assert.doesNotMatch(sql, /\b(DELETE|TRUNCATE|DROP|UPDATE)\b/i);
  }
  assert.match(db.state.queries[0].sql, /ON CONFLICT \(slug\) DO NOTHING/i);
  assert.match(db.state.queries[1].sql, /ON CONFLICT \(email\) DO NOTHING/i);
  assert.equal(db.state.adminHash, 'existing-admin-hash');
  assert.equal(hashCalls, 1);
});

test('seed refuses to touch a production database', async () => {
  const db = fakePool();
  await assert.rejects(seed({ pool: db, env: { NODE_ENV: 'production' } }), /disabled in production/);
  assert.equal(db.state.queries.length, 0);
});

test('seed does not create an administrator when credentials are absent', async () => {
  const db = fakePool();
  let hashCalls = 0;
  await seed({
    pool: db,
    bcrypt: { async hash() { hashCalls += 1; return 'unused'; } },
    env: { NODE_ENV: 'development' }
  });

  assert.equal(db.state.queries.length, 1);
  assert.doesNotMatch(db.state.queries[0].sql, /INSERT INTO admins/i);
  assert.equal(hashCalls, 0);
});

test('seed requires both admin email and password before running SQL', async () => {
  const db = fakePool();
  await assert.rejects(
    seed({ pool: db, env: { NODE_ENV: 'development', ADMIN_EMAIL: 'admin@example.invalid' } }),
    /ADMIN_EMAIL жана ADMIN_PASSWORD экөө тең берилиши керек/
  );
  assert.equal(db.state.queries.length, 0);
});
