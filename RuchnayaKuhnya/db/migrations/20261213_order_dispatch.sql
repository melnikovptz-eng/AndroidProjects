-- Order dispatch fields and immutable status timeline.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_started_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prep_minutes INTEGER;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_provider TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_order_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_name TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_phone TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_tracking_url TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_status TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_lat DOUBLE PRECISION;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier_lon DOUBLE PRECISION;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE orders SET status_updated_at=COALESCE(updated_at,created_at,NOW()) WHERE status_updated_at IS NULL;
CREATE TABLE IF NOT EXISTS order_status_history (
 id BIGSERIAL PRIMARY KEY,
 order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 status TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 changed_by BIGINT REFERENCES admin_users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS order_status_history_order_idx ON order_status_history(order_id,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_active_dispatch_idx ON orders(status,created_at DESC);

ALTER TABLE store_payment_settings ADD COLUMN IF NOT EXISTS yandex_delivery_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE store_payment_settings ADD COLUMN IF NOT EXISTS yandex_delivery_token_enc TEXT;
