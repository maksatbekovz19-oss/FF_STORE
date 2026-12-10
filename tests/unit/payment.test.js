const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { TestPaymentAdapter } = require('../../src/services/paymentService');

test('test payment adapter creates pending payment', async () => {
  process.env.PAYMENT_MODE = 'test';
  const payment = await new TestPaymentAdapter('secret').createPayment({ id: 'order-1' });
  assert.equal(payment.status, 'pending');
  assert.equal(payment.provider, 'test');
  assert.match(payment.providerPaymentId, /^test_/);
});

test('webhook signature is accepted only when valid', () => {
  const adapter = new TestPaymentAdapter('secret');
  const body = Buffer.from('{"status":"paid"}');
  const valid = crypto.createHmac('sha256', 'secret').update(body).digest('hex');
  assert.equal(adapter.verifyWebhook(body, valid), true);
  assert.equal(adapter.verifyWebhook(body, 'invalid'), false);
});
