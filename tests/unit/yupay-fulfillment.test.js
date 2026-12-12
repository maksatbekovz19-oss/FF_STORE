'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { processOne, mapRemoteStatus } = require('../../src/services/yupayFulfillment');
const { PgYupayRepository, merchantOrderId } = require('../../src/services/yupayRepository');
const { startYupayWorker } = require('../../src/services/yupayWorker');

const itemId = '01234567-89ab-cdef-0123-456789abcdef';
const fulfillment = (status = 'queued') => ({
  id: 'fulfillment-1', order_id: 'order-1', order_item_id: itemId,
  merchant_order_id: merchantOrderId(itemId), sku_id: 'sku-1', expected_price: '0.5000',
  request_body: { merchant_order_id: merchantOrderId(itemId), sku_id: 'sku-1', expected_price: '0.5000', fulfillment_data: { player_id: '12345' } },
  status
});

function fakeRepository(initialStatus = 'queued') {
  let current = fulfillment(initialStatus);
  let locked = false;
  const updates = [];
  return {
    updates,
    async claimOutbox() {
      if (locked) return null;
      locked = true;
      return { outboxId: 'outbox-1', attempts: 1, fulfillment: { ...current } };
    },
    async updateFulfillment(update) {
      updates.push(update);
      current = { ...current, status: update.status };
      locked = false;
    },
    unlock() { locked = false; },
    get current() { return current; }
  };
}

test('merchant_order_id is deterministic and the database migration enforces uniqueness', () => {
  assert.equal(merchantOrderId(itemId), merchantOrderId(itemId));
  assert.match(merchantOrderId(itemId), /^[\x21-\x7E]{1,128}$/);
  const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations/006_yupay_fulfillment.sql'), 'utf8');
  assert.match(sql, /order_item_id UUID NOT NULL UNIQUE/);
  assert.match(sql, /merchant_order_id VARCHAR\(128\) NOT NULL UNIQUE/);
  assert.match(sql, /fulfillment_id UUID NOT NULL UNIQUE/);
  assert.match(sql, /ADD CONSTRAINT order_items_order_id_id_unique UNIQUE \(order_id, id\)/);
  assert.match(sql, /FOREIGN KEY \(order_id, order_item_id\)\s+REFERENCES order_items\(order_id, id\) ON DELETE RESTRICT/);
});

test('duplicate enqueue for the same order item reuses one immutable merchant_order_id', async () => {
  const rows = new Map();
  let outboxInserts = 0;
  const pgClient = {
    async query(sql, params = []) {
      if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) return { rows: [], rowCount: 0 };
      if (sql.includes('FROM orders o') && sql.includes('yupay_product_mappings')) return { rows: [{ status: 'paid', sku_id: 'sku-1', expected_price_usd: '0.5000' }], rowCount: 1 };
      if (sql.includes('INSERT INTO yupay_fulfillments')) {
        if (rows.has(params[2])) return { rows: [], rowCount: 0 };
        const row = { id: params[0], merchant_order_id: params[3], sku_id: params[4], expected_price: params[5], request_body: JSON.parse(params[6]), status: 'queued' };
        rows.set(params[2], row);
        return { rows: [{ id: row.id, merchant_order_id: row.merchant_order_id, status: row.status }], rowCount: 1 };
      }
      if (sql.includes('SELECT id, merchant_order_id, sku_id')) {
        const row = rows.get(params[0]);
        return { rows: row && JSON.stringify(row.request_body) === JSON.stringify(JSON.parse(params[1])) ? [row] : [], rowCount: row ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO yupay_outbox')) { outboxInserts += 1; return { rows: [], rowCount: 1 }; }
      throw new Error(`Unexpected mock SQL: ${sql}`);
    },
    release() {}
  };
  const repository = new PgYupayRepository({ connect: async () => pgClient });
  const input = { orderId: 'order-1', orderItemId: itemId, skuId: 'sku-1', expectedPrice: '0.5000', fulfillmentData: { player_id: '12345' } };
  const first = await repository.enqueueFulfillment(input);
  const second = await repository.enqueueFulfillment(input);
  assert.equal(first.merchant_order_id, merchantOrderId(itemId));
  assert.equal(second.merchant_order_id, first.merchant_order_id);
  assert.equal(rows.size, 1);
  assert.equal(outboxInserts, 1);
});

test('a paid order item is sent once; a subsequent outbox attempt reconciles status instead', async () => {
  const repository = fakeRepository();
  let creates = 0;
  let statusChecks = 0;
  const client = {
    async createOrder(body) { creates += 1; assert.equal(body.merchant_order_id, merchantOrderId(itemId)); return { status: 'pending', order_id: 'provider-1' }; },
    async getOrderStatus(id) { statusChecks += 1; assert.equal(id, merchantOrderId(itemId)); return { status: 'pending', order_id: 'provider-1' }; }
  };
  assert.equal((await processOne({ repository, client })).status, 'pending');
  repository.unlock();
  assert.equal((await processOne({ repository, client })).status, 'pending');
  assert.equal(creates, 1);
  assert.equal(statusChecks, 1);
});

test('parallel workers cannot claim the same local outbox item', async () => {
  const repository = fakeRepository();
  let createCount = 0;
  const client = { async createOrder() { createCount += 1; await new Promise((resolve) => setTimeout(resolve, 5)); return { status: 'pending' }; } };
  const results = await Promise.all([processOne({ repository, client }), processOne({ repository, client })]);
  assert.equal(results.filter((result) => result.processed).length, 1);
  assert.equal(createCount, 1);
});

test('pending and fulfillment_delayed remain non-terminal and are checked again', async () => {
  assert.equal(mapRemoteStatus({ status: 'paid' }), 'pending');
  assert.equal(mapRemoteStatus({ status: 'fulfilling' }), 'pending');
  assert.equal(mapRemoteStatus({ status: 'failed', failure_reason: 'fulfillment_delayed' }), 'fulfillment_delayed');
  assert.equal(mapRemoteStatus({ status: 'failed', failure_reason: 'fulfillment_failed' }), 'refund_review');
  assert.equal(mapRemoteStatus({ status: 'failed', failure_reason: 'fulfillment_failed_refunded' }), 'failed');
  const repository = fakeRepository('pending');
  let checks = 0;
  const client = { async createOrder() { throw new Error('must not create'); }, async getOrderStatus() { checks += 1; return { status: 'failed', failure_reason: 'fulfillment_delayed' }; } };
  const result = await processOne({ repository, client });
  assert.equal(result.status, 'fulfillment_delayed');
  assert.equal(repository.updates[0].retryAt instanceof Date, true);
  assert.equal(checks, 1);
});

test('a provider failure with an incomplete refund stays in review and retains refund amount', async () => {
  const repository = fakeRepository('pending');
  const client = { async getOrderStatus() { return { status: 'failed', failure_reason: 'fulfillment_failed', refunded_usd: '0.2500' }; } };
  const result = await processOne({ repository, client });
  assert.equal(result.status, 'refund_review');
  assert.equal(repository.updates[0].providerFailureReason, 'fulfillment_failed');
  assert.equal(repository.updates[0].refundedUsd, 0.25);
});

test('timeout leaves an unknown submission for same-ID reconciliation, not a fresh order', async () => {
  const repository = fakeRepository();
  const client = {
    async createOrder() { const error = new Error('timeout'); error.code = 'yupay_timeout'; error.retryable = true; throw error; },
    async getOrderStatus() { throw new Error('not expected on first attempt'); }
  };
  const result = await processOne({ repository, client });
  assert.equal(result.status, 'submission_unknown');
  assert.equal(repository.current.merchant_order_id, merchantOrderId(itemId));
  assert.equal(repository.current.request_body.merchant_order_id, merchantOrderId(itemId));
});

test('worker is off by default and enabled mode processes outbox through a mock client', async () => {
  let claims = 0;
  let creates = 0;
  const repository = {
    async claimOutbox() {
      claims += 1;
      return claims === 1 ? { outboxId: 'outbox-1', attempts: 1, fulfillment: fulfillment() } : null;
    },
    async updateFulfillment({ status }) { assert.equal(status, 'pending'); }
  };
  const client = {
    async createOrder() { creates += 1; return { status: 'pending' }; },
    async getOrderStatus() { return { status: 'pending' }; }
  };
  const disabled = startYupayWorker({ env: {}, repository, client });
  assert.equal(disabled.enabled, false);
  const fulfillmentFlagMissing = startYupayWorker({ env: { YUPAY_WORKER_ENABLED: 'true' }, repository, client });
  assert.equal(fulfillmentFlagMissing.enabled, false);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(claims, 0);

  const enabled = startYupayWorker({ env: { YUPAY_FULFILLMENT_ENABLED: 'true', YUPAY_WORKER_ENABLED: 'true' }, repository, client, pollIntervalMs: 5 });
  assert.equal(enabled.enabled, true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  await enabled.stop();
  assert.equal(creates, 1);
});

test('migration is additive and does not alter checkout, payment or earlier migrations', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations/006_yupay_fulfillment.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE yupay_product_mappings/);
  assert.match(sql, /CREATE TABLE yupay_fulfillments/);
  assert.match(sql, /CREATE TABLE yupay_outbox/);
  assert.match(sql, /CREATE TABLE yupay_webhook_deliveries/);
  assert.doesNotMatch(sql, /\b(DROP|TRUNCATE)\b|\bALTER\s+TABLE\s+(orders|products|payments)\b/i);
});
