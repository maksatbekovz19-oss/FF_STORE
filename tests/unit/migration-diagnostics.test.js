const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler, isAuthorized } = require('../../src/routes/migrationDiagnostics');

const token = 'a'.repeat(48);

function mockResponse() {
  return {
    headers: {},
    statusCode: null,
    body: null,
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function mockRequest(authorization) {
  return { get: (name) => name === 'authorization' ? authorization : undefined };
}

test('migration diagnostics remain disabled without a long admin token', async () => {
  let statusCalls = 0;
  const handler = createHandler({ getToken: () => undefined, getStatus: async () => { statusCalls += 1; } });
  const response = mockResponse();

  await handler(mockRequest(`Bearer ${token}`), response);

  assert.equal(response.statusCode, 404);
  assert.equal(statusCalls, 0);
  assert.equal(response.headers['Cache-Control'], 'no-store');
});

test('a browser-style request without the bearer header receives the guarded JSON 404', async () => {
  let statusCalls = 0;
  const handler = createHandler({ getToken: () => token, getStatus: async () => { statusCalls += 1; } });
  const response = mockResponse();

  await handler(mockRequest(undefined), response);

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, { error: 'Not found' });
  assert.equal(statusCalls, 0);
});

test('migration diagnostics require a timing-safe bearer token', () => {
  assert.equal(isAuthorized(`Bearer ${token}`, token), true);
  assert.equal(isAuthorized(`Bearer ${'b'.repeat(48)}`, token), false);
  assert.equal(isAuthorized(token, token), false);
  assert.equal(isAuthorized(`Bearer ${'short'}`, 'short'), false);
});

test('authorized diagnostics return only database, migration summary, and missing tables', async () => {
  const handler = createHandler({
    getToken: () => token,
    getStatus: async () => ({
      database: 'ff_store',
      tables: ['categories'],
      missingTables: ['sessions'],
      migrations: { ledgerExists: false, applied: [], pending: ['001_initial.sql'], mismatched: [] },
      secret: 'must-not-be-returned'
    })
  });
  const response = mockResponse();

  await handler(mockRequest(`Bearer ${token}`), response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    database: 'ff_store',
    migrations: { ledgerExists: false, applied: [], pending: ['001_initial.sql'], mismatched: [] },
    missingTables: ['sessions']
  });
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.headers.Vary, 'Authorization');
});

test('database errors return a generic response without exposing error details', async () => {
  const handler = createHandler({
    getToken: () => token,
    getStatus: async () => { throw new Error('contains credentials and connection details'); }
  });
  const response = mockResponse();

  await handler(mockRequest(`Bearer ${token}`), response);

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { error: 'Migration diagnostics unavailable' });
});
