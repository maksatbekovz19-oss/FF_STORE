'use strict';

const crypto = require('node:crypto');

function safeEqualHex(expected, candidate) {
  if (!/^[a-f0-9]{64}$/i.test(candidate)) return false;
  const expectedBytes = Buffer.from(expected, 'hex');
  const candidateBytes = Buffer.from(candidate, 'hex');
  return expectedBytes.length === candidateBytes.length && crypto.timingSafeEqual(expectedBytes, candidateBytes);
}

function verifyYupayWebhook({ headers, rawBody, apiKey, now = Date.now(), toleranceSeconds = 300 }) {
  if (!Buffer.isBuffer(rawBody) || typeof apiKey !== 'string' || !apiKey) return false;
  const timestamp = headers['x-yupay-timestamp'];
  const delivery = headers['x-yupay-delivery'];
  const event = headers['x-yupay-event'];
  const signatures = headers['x-yupay-key-signature'];
  if (!/^\d{1,12}$/.test(String(timestamp || '')) || !/^[\x21-\x7E]{1,200}$/.test(String(delivery || '')) || !/^[a-z0-9_.-]{1,100}$/i.test(String(event || '')) || typeof signatures !== 'string') return false;
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds) || Math.abs(Math.floor(now / 1000) - seconds) > toleranceSeconds) return false;
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `${timestamp}\n${delivery}\n${event}\n${bodyHash}`;
  const expected = crypto.createHmac('sha256', apiKey).update(canonical).digest('hex');
  return signatures.split(',').some((signature) => safeEqualHex(expected, signature.trim()));
}

async function acceptWebhook({ repository, headers, rawBody, apiKey, now }) {
  if (!verifyYupayWebhook({ headers, rawBody, apiKey, now })) {
    return { accepted: false, status: 401 };
  }
  let payload;
  try { payload = JSON.parse(rawBody.toString('utf8')); }
  catch (_) { return { accepted: false, status: 400 }; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { accepted: false, status: 400 };
  // Persist only documented, non-secret fields. Webhook bodies never need to
  // contain or retain delivery credentials or fulfillment artifacts.
  const eventType = headers['x-yupay-event'];
  const safePayload = eventType === 'order.status_changed'
    ? Object.fromEntries(['merchant_order_id', 'order_id', 'status', 'at'].filter((key) => typeof payload[key] === 'string').map((key) => [key, payload[key]]))
    : eventType === 'balance.credited'
      ? Object.fromEntries(['amount_usd', 'balance_usd'].filter((key) => ['number', 'string'].includes(typeof payload[key])).map((key) => [key, payload[key]]))
      : {};
  const result = await repository.recordWebhookDelivery({
    deliveryId: headers['x-yupay-delivery'],
    eventType,
    payload: safePayload
  });
  return { accepted: true, duplicate: !result.inserted, status: 200 };
}

module.exports = { verifyYupayWebhook, acceptWebhook };
