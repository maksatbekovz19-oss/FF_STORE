'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyYupayWebhook, acceptWebhook } = require('../../src/services/yupayWebhook');

const KEY = `ypk_${'b'.repeat(32)}`;
function signed(body, { delivery = 'delivery-1', event = 'order.status_changed', seconds = 1700000000 } = {}) {
  const rawBody = Buffer.from(JSON.stringify(body));
  const timestamp = String(seconds);
  const hash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `${timestamp}\n${delivery}\n${event}\n${hash}`;
  const signature = crypto.createHmac('sha256', KEY).update(canonical).digest('hex');
  return { rawBody, headers: {
    'x-yupay-timestamp': timestamp,
    'x-yupay-delivery': delivery,
    'x-yupay-event': event,
    'x-yupay-key-signature': signature
  } };
}

test('valid YuPay HMAC-SHA256 is accepted; invalid signature and stale timestamp are rejected', () => {
  const message = signed({ merchant_order_id: 'ffkg-1', status: 'delivered' });
  assert.equal(verifyYupayWebhook({ ...message, apiKey: KEY, now: 1700000000000 }), true);
  assert.equal(verifyYupayWebhook({ ...message, apiKey: `${KEY}wrong`, now: 1700000000000 }), false);
  assert.equal(verifyYupayWebhook({ ...message, headers: { ...message.headers, 'x-yupay-key-signature': '0'.repeat(64) }, apiKey: KEY, now: 1700000000000 }), false);
  assert.equal(verifyYupayWebhook({ ...message, apiKey: KEY, now: 1700000400000 }), false);
});

test('duplicate webhook delivery is acknowledged once and deduplicated by delivery ID', async () => {
  const saved = new Set();
  const repository = { async recordWebhookDelivery({ deliveryId, payload }) {
    const inserted = !saved.has(deliveryId);
    saved.add(deliveryId);
    assert.equal(Object.hasOwn(payload, 'voucher_code'), false);
    return { inserted };
  } };
  const message = signed({ merchant_order_id: 'ffkg-1', status: 'delivered', voucher_code: 'must-not-store' });
  const first = await acceptWebhook({ ...message, apiKey: KEY, now: 1700000000000, repository });
  const duplicate = await acceptWebhook({ ...message, apiKey: KEY, now: 1700000000000, repository });
  assert.deepEqual(first, { accepted: true, duplicate: false, status: 200 });
  assert.deepEqual(duplicate, { accepted: true, duplicate: true, status: 200 });
});

test('invalid signature never reaches persistent deduplication storage', async () => {
  let calls = 0;
  const message = signed({ status: 'pending' });
  const result = await acceptWebhook({ ...message, headers: { ...message.headers, 'x-yupay-key-signature': 'bad' }, apiKey: KEY, now: 1700000000000, repository: { async recordWebhookDelivery() { calls += 1; } } });
  assert.deepEqual(result, { accepted: false, status: 401 });
  assert.equal(calls, 0);
});
