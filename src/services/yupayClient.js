'use strict';

const DEFAULT_BASE_URL = 'https://api.yupay.uz/merchant/v1';
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_RESPONSE_BYTES = 1024 * 1024;

class YupayApiError extends Error {
  constructor(message, { code = 'yupay_request_failed', status = null, retryable = false } = {}) {
    super(message);
    this.name = 'YupayApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

function safeCode(value) {
  return typeof value === 'string' && /^[a-z0-9_-]{1,80}$/i.test(value) ? value : 'yupay_request_failed';
}

async function readBoundedBody(response) {
  const declaredLength = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    try { await response.body?.cancel(); } catch (_) {}
    throw new YupayApiError('YuPay response was too large.', { code: 'yupay_response_too_large', status: response.status });
  }
  if (!response.body?.getReader) return response.text();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new YupayApiError('YuPay response was too large.', { code: 'yupay_response_too_large', status: response.status });
      }
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, total).toString('utf8');
}

function validateCredential(env) {
  const key = env.YUPAY_API_KEY;
  if (typeof key !== 'string' || !/^ypk_[A-Za-z0-9_-]{12,200}$/.test(key)) {
    throw new YupayApiError('YuPay API is not configured.', { code: 'yupay_not_configured' });
  }
  return key;
}

class YupayClient {
  constructor({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.env = env;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async request(path, { method = 'GET', body } = {}) {
    if (typeof this.fetchImpl !== 'function') {
      throw new YupayApiError('YuPay transport is unavailable.', { code: 'yupay_transport_unavailable' });
    }
    const key = validateCredential(this.env);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await this.fetchImpl(`${DEFAULT_BASE_URL}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal
      });
    } catch (error) {
      const timedOut = controller.signal.aborted || error?.name === 'AbortError';
      throw new YupayApiError(timedOut ? 'YuPay request timed out.' : 'YuPay could not be reached.', {
        code: timedOut ? 'yupay_timeout' : 'yupay_unavailable',
        retryable: true
      });
    } finally {
      clearTimeout(timer);
    }

    let raw;
    try {
      raw = await readBoundedBody(response);
    } catch (error) {
      if (error instanceof YupayApiError) throw error;
      throw new YupayApiError('YuPay returned an unreadable response.', { code: 'yupay_invalid_response', status: response.status, retryable: response.status >= 500 });
    }

    let data = null;
    if (raw) {
      try { data = JSON.parse(raw); }
      catch (_) {
        throw new YupayApiError('YuPay returned an invalid response.', { code: 'yupay_invalid_response', status: response.status, retryable: response.status >= 500 });
      }
    }
    if (!response.ok) {
      const remoteCode = safeCode(data?.code || data?.type?.split('/').pop());
      throw new YupayApiError('YuPay request was rejected.', {
        code: response.status === 401 ? 'yupay_auth_failed' : remoteCode,
        status: response.status,
        retryable: response.status === 429 || response.status >= 500
      });
    }
    return data;
  }

  getCatalog() {
    return this.request('/catalog');
  }

  validatePlayer(input) {
    if (!input || typeof input.brand !== 'string' || typeof input.player_id !== 'string' || !input.brand.trim() || !input.player_id.trim()) {
      throw new YupayApiError('Player details are required.', { code: 'invalid_player_input' });
    }
    const body = { brand: input.brand.trim(), player_id: input.player_id.trim() };
    if (input.server_id !== undefined) body.server_id = String(input.server_id).trim();
    return this.request('/validate/player', { method: 'POST', body });
  }

  createOrder(input) {
    if (!input || typeof input.merchant_order_id !== 'string' || !/^[\x21-\x7E]{1,128}$/.test(input.merchant_order_id) || !input.sku_id || !input.fulfillment_data) {
      throw new YupayApiError('Invalid YuPay order input.', { code: 'invalid_order_input' });
    }
    return this.request('/orders', { method: 'POST', body: input });
  }

  getOrderStatus(merchantOrderId) {
    if (typeof merchantOrderId !== 'string' || !/^[\x21-\x7E]{1,128}$/.test(merchantOrderId)) {
      throw new YupayApiError('Invalid merchant order ID.', { code: 'invalid_order_id' });
    }
    return this.request(`/orders/${encodeURIComponent(merchantOrderId)}`);
  }
}

module.exports = { YupayClient, YupayApiError, DEFAULT_TIMEOUT_MS };
