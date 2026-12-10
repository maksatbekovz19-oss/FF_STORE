const crypto = require('crypto');

class TestPaymentAdapter {
  constructor(secret) { this.secret = secret || 'test-payment-secret'; }

  async createPayment(order) {
    if (process.env.PAYMENT_MODE !== 'test') throw new Error('Айрым провайдер азыр конфигурацияланган эмес.');
    const providerPaymentId = `test_${order.id}_${crypto.randomBytes(6).toString('hex')}`;
    return { provider: 'test', providerPaymentId, checkoutUrl: null, status: 'pending' };
  }

  verifyWebhook(rawBody, signature) {
    if (!signature) return false;
    const expected = crypto.createHmac('sha256', this.secret).update(rawBody).digest('hex');
    const expectedBuffer = Buffer.from(expected);
    const signatureBuffer = Buffer.from(String(signature));
    return expectedBuffer.length === signatureBuffer.length && crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
  }
}

class PaymentService {
  constructor(adapter) { this.adapter = adapter; }
  createPayment(order) { return this.adapter.createPayment(order); }
  verifyWebhook(rawBody, signature) { return this.adapter.verifyWebhook(rawBody, signature); }
}

module.exports = { PaymentService, TestPaymentAdapter };
