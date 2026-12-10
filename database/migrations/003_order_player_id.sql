ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS player_id VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_orders_player_id ON orders(player_id);
