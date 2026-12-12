CREATE TABLE yupay_product_mappings (
  product_id UUID PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  brand_slug VARCHAR(100) NOT NULL,
  sku_id VARCHAR(160) NOT NULL,
  expected_price_usd NUMERIC(12,4) NOT NULL CHECK (expected_price_usd >= 0),
  fulfillment_template JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_slug, sku_id)
);

-- PostgreSQL requires a unique key matching the full referenced column set.
-- id is already a primary key, so this adds no new data-level restriction.
ALTER TABLE order_items
  ADD CONSTRAINT order_items_order_id_id_unique UNIQUE (order_id, id);

CREATE TABLE yupay_fulfillments (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL UNIQUE,
  merchant_order_id VARCHAR(128) NOT NULL UNIQUE,
  sku_id VARCHAR(160) NOT NULL,
  expected_price NUMERIC(12,4) NOT NULL CHECK (expected_price >= 0),
  request_body JSONB NOT NULL,
  provider_order_id VARCHAR(160),
  status VARCHAR(32) NOT NULL CHECK (status IN ('queued','submission_unknown','pending','fulfillment_delayed','refund_review','delivered','failed')),
  last_error_code VARCHAR(100),
  provider_failure_reason VARCHAR(100),
  refunded_usd NUMERIC(12,4) CHECK (refunded_usd IS NULL OR refunded_usd >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT yupay_fulfillments_order_item_order_fk
    FOREIGN KEY (order_id, order_item_id)
    REFERENCES order_items(order_id, id) ON DELETE RESTRICT
);
CREATE INDEX idx_yupay_fulfillments_order ON yupay_fulfillments(order_id);
CREATE INDEX idx_yupay_fulfillments_status ON yupay_fulfillments(status);

CREATE TABLE yupay_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id UUID NOT NULL UNIQUE REFERENCES yupay_fulfillments(id) ON DELETE CASCADE,
  event_type VARCHAR(40) NOT NULL CHECK (event_type = 'submit_order'),
  status VARCHAR(16) NOT NULL CHECK (status IN ('queued','processing','done')) DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_yupay_outbox_ready ON yupay_outbox(status, available_at);

CREATE TABLE yupay_webhook_deliveries (
  delivery_id VARCHAR(200) PRIMARY KEY,
  event_type VARCHAR(100) NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
