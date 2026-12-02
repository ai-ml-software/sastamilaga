PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE,
  catalogue TEXT NOT NULL CHECK (catalogue IN ('local','global')),
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', category TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '', price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('PKR','USD')),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  image_url TEXT NOT NULL DEFAULT '', video_url TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((catalogue = 'local' AND currency = 'PKR') OR (catalogue = 'global' AND currency = 'USD'))
);
CREATE INDEX IF NOT EXISTS products_discovery ON products(catalogue,published,category,price_minor);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  catalogue TEXT NOT NULL CHECK (catalogue IN ('local','global')),
  product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 99),
  PRIMARY KEY(user_id,catalogue,product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  catalogue TEXT NOT NULL CHECK (catalogue IN ('local','global')),
  status TEXT NOT NULL, currency TEXT NOT NULL, subtotal_minor INTEGER NOT NULL,
  shipping_minor INTEGER, total_minor INTEGER,
  payment_method TEXT NOT NULL, payment_status TEXT NOT NULL,
  address_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS order_items (
  order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL REFERENCES products(id),
  sku TEXT NOT NULL, title TEXT NOT NULL, qty INTEGER NOT NULL, price_minor INTEGER NOT NULL,
  PRIMARY KEY(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  status TEXT NOT NULL, tracking_number TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', actor_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS order_events_history ON order_events(order_id,id);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id), action TEXT NOT NULL,
  entity TEXT NOT NULL, entity_id TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
