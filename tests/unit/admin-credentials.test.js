const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdminAccount, resetAdminPassword } = require('../../scripts/adminCredentials');

function fakePool({ existing = false } = {}) {
  const state = { queries: [], released: false, committed: false, rolledBack: false };
  const client = {
    async query(sql, values = []) {
      const text = String(sql);
      state.queries.push({ text, values });
      if (text === 'SELECT id FROM admins WHERE lower(trim(email))=$1') {
        return { rows: existing ? [{ id: 'existing-id' }] : [] };
      }
      if (text.startsWith('INSERT INTO admins')) return { rows: [{ id: 'new-id' }], rowCount: 1 };
      if (text.startsWith('UPDATE admins SET password_hash')) return { rows: [{ id: 'existing-id' }], rowCount: 1 };
      if (text === 'COMMIT') state.committed = true;
      if (text === 'ROLLBACK') state.rolledBack = true;
      return { rows: [] };
    },
    release() { state.released = true; }
  };
  return { state, pool: { async connect() { return client; } } };
}

test('new admin is bcrypt-hashed and inserted without updating existing accounts', async () => {
  const fake = fakePool();
  const hashCalls = [];
  const id = await createAdminAccount({
    pool: fake.pool,
    bcrypt: { async hash(value, rounds) { hashCalls.push({ value, rounds }); return 'bcrypt-hash'; } },
    email: ' New.Admin@Example.com ',
    password: 'a-strong-password-value'
  });
  const insert = fake.state.queries.find(({ text }) => text.startsWith('INSERT INTO admins'));
  assert.equal(id, 'new-id');
  assert.deepEqual(hashCalls, [{ value: 'a-strong-password-value', rounds: 12 }]);
  assert.equal(insert.values[1], 'new.admin@example.com');
  assert.equal(insert.values[2], 'bcrypt-hash');
  assert.equal(fake.state.queries.some(({ text }) => text.startsWith('UPDATE admins')), false);
  assert.equal(fake.state.committed, true);
  assert.equal(fake.state.released, true);
});

test('creating an existing admin refuses without changing its password', async () => {
  const fake = fakePool({ existing: true });
  let hashCalls = 0;
  await assert.rejects(createAdminAccount({
    pool: fake.pool,
    bcrypt: { async hash() { hashCalls += 1; return 'new-hash'; } },
    email: 'existing@example.com',
    password: 'a-strong-password-value'
  }), /администратор бар/);
  assert.equal(hashCalls, 0);
  assert.equal(fake.state.queries.some(({ text }) => text.startsWith('UPDATE admins')), false);
  assert.equal(fake.state.rolledBack, true);
});

test('password reset only updates the explicitly requested normalized email', async () => {
  const fake = fakePool();
  await resetAdminPassword({
    pool: fake.pool,
    bcrypt: { async hash(value, rounds) { assert.equal(rounds, 12); return 'new-bcrypt-hash'; } },
    email: ' TARGET@Example.com ',
    password: 'another-strong-password'
  });
  const update = fake.state.queries.find(({ text }) => text.startsWith('UPDATE admins SET password_hash'));
  assert.deepEqual(update.values, ['new-bcrypt-hash', 'target@example.com']);
  assert.equal(fake.state.committed, true);
  assert.equal(fake.state.released, true);
});
