-- Money is in cents. Times are ISO text in UTC. Buyer names and addresses are never stored here; they stay in Shopify.
CREATE TABLE items (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('print','local','link')), name TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
  price_cents INTEGER CHECK (price_cents > 0), stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','sold')), url TEXT, photo TEXT,
  minutes INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE recipe (item_id TEXT NOT NULL REFERENCES items(id), color TEXT NOT NULL, grams REAL NOT NULL, PRIMARY KEY (item_id, color));
CREATE TABLE filament (color TEXT PRIMARY KEY, grams_left REAL NOT NULL, cents_per_kg INTEGER NOT NULL, low_at REAL NOT NULL DEFAULT 150);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, label TEXT, total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','shipped','cancelled')), created_at TEXT NOT NULL, UNIQUE (source, external_id));
CREATE TABLE order_lines (order_id TEXT NOT NULL REFERENCES orders(id), item_id TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0), from_stock INTEGER NOT NULL DEFAULT 0);
CREATE TABLE print_jobs (
  id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders(id), item_id TEXT NOT NULL REFERENCES items(id), qty INTEGER NOT NULL CHECK (qty > 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','printing','done','failed','cancelled')),
  grams REAL, minutes INTEGER, cost_cents INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX jobs_status ON print_jobs (status, created_at);
CREATE INDEX jobs_item ON print_jobs (item_id, status, updated_at);
CREATE TABLE stock_log (at TEXT NOT NULL, item_id TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, ref TEXT);
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('sale','shipping','sales_tax','fee','refund','filament','expense','postage')),
  cents INTEGER NOT NULL, order_id TEXT, note TEXT);
CREATE TABLE hooks (id TEXT PRIMARY KEY, topic TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE notes (key TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')), dismissals INTEGER NOT NULL DEFAULT 0, quiet_until TEXT, at TEXT NOT NULL);
CREATE TABLE lessons (at TEXT NOT NULL, item_id TEXT, text TEXT NOT NULL);
