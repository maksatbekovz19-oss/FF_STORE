'use strict';

const crypto = require('node:crypto');

function merchantOrderId(orderItemId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(orderItemId))) throw new Error('Invalid order item ID.');
  return `ffkg-${String(orderItemId).toLowerCase()}`;
}

class PgYupayRepository {
  constructor(pool) { this.pool = pool; }

  // Call using the caller's transaction client after the parent order is set to
  // paid. This makes order status and all line-level outbox rows atomic.
  async enqueuePaidOrderItems(db, orderId) {
    const order = await db.query('SELECT status FROM orders WHERE id=$1 FOR UPDATE', [orderId]);
    if (order.rows[0]?.status !== 'paid') return [];

    const items = await db.query(
      `SELECT o.id AS order_id, o.player_id, oi.id AS order_item_id, oi.quantity,
              m.sku_id, m.expected_price_usd, m.fulfillment_template
       FROM orders o
       JOIN order_items oi ON oi.order_id=o.id
       JOIN yupay_product_mappings m ON m.product_id=oi.product_id AND m.is_active=TRUE
       WHERE o.id=$1 AND o.status='paid'
       ORDER BY oi.id
       FOR UPDATE OF oi, m`, [orderId]
    );
    const queued = [];
    for (const item of items.rows) {
      const template = item.fulfillment_template && typeof item.fulfillment_template === 'object' && !Array.isArray(item.fulfillment_template)
        ? item.fulfillment_template
        : {};
      const fulfillmentData = { ...template };
      if (item.player_id && !Object.hasOwn(fulfillmentData, 'player_id')) fulfillmentData.player_id = item.player_id;
      const body = {
        merchant_order_id: merchantOrderId(item.order_item_id),
        sku_id: item.sku_id,
        expected_price: item.expected_price_usd,
        quantity: Number(item.quantity),
        fulfillment_data: fulfillmentData
      };
      const result = await db.query(
        `INSERT INTO yupay_fulfillments
          (id, order_id, order_item_id, merchant_order_id, sku_id, expected_price, request_body, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'queued')
         ON CONFLICT (order_item_id) DO NOTHING
         RETURNING id, order_item_id, merchant_order_id, status`,
        [crypto.randomUUID(), item.order_id, item.order_item_id, body.merchant_order_id,
          item.sku_id, item.expected_price_usd, JSON.stringify(body)]
      );
      if (result.rows[0]) {
        await db.query(
          `INSERT INTO yupay_outbox (fulfillment_id, event_type, status)
           VALUES ($1,'submit_order','queued') ON CONFLICT (fulfillment_id) DO NOTHING`, [result.rows[0].id]
        );
        queued.push(result.rows[0]);
        continue;
      }
      const existing = await db.query(
        `SELECT id, order_item_id, merchant_order_id, status FROM yupay_fulfillments
         WHERE order_item_id=$1 FOR UPDATE`, [item.order_item_id]
      );
      if (!existing.rows[0] || existing.rows[0].merchant_order_id !== body.merchant_order_id) {
        throw new Error('Existing YuPay fulfillment does not match this order item.');
      }
      queued.push(existing.rows[0]);
    }
    return queued;
  }

  async enqueuePaidOrder(orderId) {
    const db = await this.pool.connect();
    try {
      await db.query('BEGIN');
      const result = await this.enqueuePaidOrderItems(db, orderId);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      try { await db.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { db.release(); }
  }

  async enqueueFulfillment({ orderId, orderItemId, skuId, expectedPrice, fulfillmentData }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const eligible = await client.query(
        `SELECT o.status, m.sku_id, m.expected_price_usd
         FROM orders o
         JOIN order_items oi ON oi.order_id=o.id
         JOIN yupay_product_mappings m ON m.product_id=oi.product_id AND m.is_active=TRUE
         WHERE o.id=$1 AND oi.id=$2
         FOR UPDATE OF o, oi, m`, [orderId, orderItemId]
      );
      const item = eligible.rows[0];
      if (!item || item.status !== 'paid' || item.sku_id !== skuId || Number(item.expected_price_usd) !== Number(expectedPrice)) {
        throw new Error('YuPay fulfillment requires a paid order and an active matching product mapping.');
      }
      const id = crypto.randomUUID();
      const mid = merchantOrderId(orderItemId);
      const requestBody = {
        merchant_order_id: mid,
        sku_id: skuId,
        expected_price: expectedPrice,
        fulfillment_data: fulfillmentData
      };
      const inserted = await client.query(
        `INSERT INTO yupay_fulfillments
          (id, order_id, order_item_id, merchant_order_id, sku_id, expected_price, request_body, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'queued')
         ON CONFLICT (order_item_id) DO NOTHING
         RETURNING id, merchant_order_id, status`,
        [id, orderId, orderItemId, mid, skuId, expectedPrice, JSON.stringify(requestBody)]
      );
      let row = inserted.rows[0];
      if (!row) {
        const existing = await client.query(
          `SELECT id, merchant_order_id, sku_id, expected_price, request_body, status
           FROM yupay_fulfillments WHERE order_item_id=$1 AND request_body=$2::jsonb FOR UPDATE`, [orderItemId, JSON.stringify(requestBody)]
        );
        row = existing.rows[0];
        if (!row || row.merchant_order_id !== mid || row.sku_id !== skuId || Number(row.expected_price) !== Number(expectedPrice)) {
          throw new Error('A fulfillment already exists with different immutable request data.');
        }
      } else {
        await client.query(
          `INSERT INTO yupay_outbox (fulfillment_id, event_type, status)
           VALUES ($1,'submit_order','queued') ON CONFLICT (fulfillment_id) DO NOTHING`, [row.id]
        );
      }
      await client.query('COMMIT');
      return row;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  }

  async claimOutbox() {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT o.id AS outbox_id, o.attempts, f.*
         FROM yupay_outbox o JOIN yupay_fulfillments f ON f.id=o.fulfillment_id
         WHERE o.available_at <= NOW()
           AND (o.status='queued' OR (o.status='processing' AND o.locked_until < NOW()))
         ORDER BY o.available_at, o.created_at
         FOR UPDATE OF o SKIP LOCKED LIMIT 1`
      );
      if (!result.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const row = result.rows[0];
      await client.query(
        `UPDATE yupay_outbox SET status='processing', locked_until=NOW()+INTERVAL '60 seconds', attempts=attempts+1
         WHERE id=$1`, [row.outbox_id]
      );
      await client.query('COMMIT');
      const { outbox_id: outboxId, attempts, ...fulfillment } = row;
      return { outboxId, attempts: attempts + 1, fulfillment };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  }

  async updateFulfillment({ id, status, providerOrderId = null, errorCode = null, providerFailureReason = null, refundedUsd = null, retryAt = null }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE yupay_fulfillments SET status=$2, provider_order_id=COALESCE($3,provider_order_id),
         last_error_code=$4, provider_failure_reason=$5, refunded_usd=COALESCE($6,refunded_usd), updated_at=NOW()
         WHERE id=$1`, [id, status, providerOrderId, errorCode, providerFailureReason, refundedUsd]
      );
      await client.query(
        `UPDATE yupay_outbox SET status=CASE WHEN $2 IN ('delivered','failed') THEN 'done' ELSE 'queued' END,
         available_at=COALESCE($3,NOW()+INTERVAL '30 seconds'), locked_until=NULL, updated_at=NOW()
         WHERE fulfillment_id=$1`, [id, status, retryAt]
      );
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) {}
      throw error;
    } finally { client.release(); }
  }

  async recordWebhookDelivery({ deliveryId, eventType, payload }) {
    const result = await this.pool.query(
      `INSERT INTO yupay_webhook_deliveries (delivery_id,event_type,payload)
       VALUES ($1,$2,$3::jsonb) ON CONFLICT (delivery_id) DO NOTHING RETURNING delivery_id`,
      [deliveryId, eventType, JSON.stringify(payload)]
    );
    return { inserted: result.rowCount === 1 };
  }
}

module.exports = { PgYupayRepository, merchantOrderId };
