CREATE TABLE IF NOT EXISTS products (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Другое',
 description TEXT NOT NULL DEFAULT '', price_rub INTEGER NOT NULL CHECK(price_rub >= 0),
 unit TEXT NOT NULL DEFAULT 'шт.', image_url TEXT, active BOOLEAN NOT NULL DEFAULT TRUE,
 sort_order INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS orders (
 id BIGSERIAL PRIMARY KEY, customer_name TEXT NOT NULL, phone TEXT NOT NULL,
 address TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', goods_total INTEGER NOT NULL,
 delivery_total INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'awaiting_confirmation',
 payment_status TEXT NOT NULL DEFAULT 'unpaid', payment_provider TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS order_items (
 id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 product_id BIGINT, product_name TEXT NOT NULL, quantity NUMERIC(10,2) NOT NULL,
 unit TEXT NOT NULL, unit_price INTEGER NOT NULL, line_total INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS visitor_sessions (
 id TEXT PRIMARY KEY, display_name TEXT, consent BOOLEAN NOT NULL DEFAULT FALSE,
 page TEXT, last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS live_carts (
 session_id TEXT PRIMARY KEY REFERENCES visitor_sessions(id) ON DELETE CASCADE,
 items JSONB NOT NULL DEFAULT '[]'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS admin_users (
 id BIGSERIAL PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('owner','admin','manager','operator','analyst')),
 active BOOLEAN NOT NULL DEFAULT TRUE, token_version INTEGER NOT NULL DEFAULT 1,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 last_login_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS admin_audit_logs (
 id BIGSERIAL PRIMARY KEY, admin_id BIGINT REFERENCES admin_users(id) ON DELETE SET NULL,
 action TEXT NOT NULL, entity_type TEXT, entity_id TEXT,
 details JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders(created_at);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
CREATE INDEX IF NOT EXISTS visitors_last_seen_idx ON visitor_sessions(last_seen);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_users_active_idx ON admin_users(active,role);
