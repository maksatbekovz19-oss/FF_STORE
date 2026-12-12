'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { YupayClient, YupayApiError } = require('../../src/services/yupayClient');

const KEY = `ypk_${'a'.repeat(32)}`;
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('YuPay client reads the configured key and sends Bearer auth to official API host', async () => {
  let seen;
  const client = new YupayClient({ env: { YUPAY_API_KEY: KEY }, fetchImpl: async (url, options) => {
    seen = { url, options };
    return jsonResponse({ items: [] });
  } });
  assert.deepEqual(await client.getCatalog(), { items: [] });
  assert.equal(seen.url, 'https://api.yupay.uz/merchant/v1/catalog');
  assert.equal(seen.options.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(seen.url.includes(KEY), false);
});

test('missing or malformed API key is rejected before making a request', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse({}); };
  for (const env of [{}, { YUPAY_API_KEY: 'wrong' }]) {
    const client = new YupayClient({ env, fetchImpl });
    await assert.rejects(client.getCatalog(), (error) => error.code === 'yupay_not_configured');
  }
  assert.equal(calls, 0);
});

test('incorrect remote credential produces a sanitized authentication error', async () => {
  const client = new YupayClient({ env: { YUPAY_API_KEY: KEY }, fetchImpl: async () => jsonResponse({ detail: KEY, password: 'secret' }, 401) });
  await assert.rejects(client.getCatalog(), (error) => {
    assert.equal(error.code, 'yupay_auth_failed');
    assert.equal(error.status, 401);
    assert.equal(error.message.includes(KEY), false);
    assert.equal(error.message.includes('secret'), false);
    return true;
  });
});

test('catalog, Player ID validation and order status use the expected API functions', async () => {
  const seen = [];
  const client = new YupayClient({ env: { YUPAY_API_KEY: KEY }, fetchImpl: async (url, options) => {
    seen.push({ url, options });
    return jsonResponse({ status: 'valid' });
  } });
  await client.getCatalog();
  await client.validatePlayer({ brand: 'free-fire', player_id: '12345', server_id: '7' });
  await client.getOrderStatus('ffkg-01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(seen[1].url.endsWith('/validate/player'), true);
  assert.deepEqual(JSON.parse(seen[1].options.body), { brand: 'free-fire', player_id: '12345', server_id: '7' });
  assert.equal(seen[2].url.endsWith('/orders/ffkg-01234567-89ab-cdef-0123-456789abcdef'), true);
});

test('Player ID input and provider validation errors are rejected safely', async () => {
  const client = new YupayClient({ env: { YUPAY_API_KEY: KEY }, fetchImpl: async () => jsonResponse({ code: 'invalid_player', detail: 'sensitive details' }, 422) });
  assert.throws(() => client.validatePlayer({ brand: '', player_id: '' }), (error) => error.code === 'invalid_player_input');
  await assert.rejects(client.validatePlayer({ brand: 'free-fire', player_id: 'bad-id' }), (error) => {
    assert.equal(error.status, 422);
    assert.equal(error.code, 'invalid_player');
    assert.equal(error.message.includes('sensitive details'), false);
    return true;
  });
});

test('request abort is reported as a retryable timeout without leaking credentials', async () => {
  const client = new YupayClient({ env: { YUPAY_API_KEY: KEY }, timeoutMs: 5, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { const error = new Error('aborted'); error.name = 'AbortError'; reject(error); }, { once: true });
  }) });
  await assert.rejects(client.getCatalog(), (error) => {
    assert.ok(error instanceof YupayApiError);
    assert.equal(error.code, 'yupay_timeout');
    assert.equal(error.retryable, true);
    assert.equal(error.message.includes(KEY), false);
    return true;
  });
});
