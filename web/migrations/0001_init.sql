-- Merch-for-donation schema (Cloudflare D1 / SQLite).
-- Per-language texts are JSON objects: {"uk": "...", "en": "...", ...}; missing languages fall back to "uk".

CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                 -- JSON {uk, en, pl, de, ga}
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,                 -- small WebP (<= 1200px), resized in the browser before upload
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  title TEXT NOT NULL,                -- JSON {uk, en, ...}
  description TEXT NOT NULL DEFAULT '{}', -- JSON {uk, en, ...}
  price INTEGER NOT NULL,             -- fixed donation per item, UAH
  cost INTEGER NOT NULL DEFAULT 0,    -- cost of the item, UAH (site shows price - cost as "to drones", approx.)
  lang TEXT NOT NULL DEFAULT 'any',   -- uk | en | pl | de | ga | any
  variants TEXT NOT NULL DEFAULT '[]',-- JSON array of strings, e.g. ["S","M","L"]
  image_id INTEGER REFERENCES images(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE top_items (
  lang TEXT NOT NULL,
  position INTEGER NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  PRIMARY KEY (lang, position)
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,          -- 6 digits, goes into the donation comment
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'new', -- new | paid | sent | cancelled
  lang TEXT NOT NULL DEFAULT 'uk',
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  delivery TEXT NOT NULL,             -- JSON {type: "ua"|"abroad", city, branch | country, postcode, address}
  comment TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL,                -- JSON snapshot [{id, title, variant, qty, price, cost, collection_id, collection}]
  total INTEGER NOT NULL,
  drones INTEGER NOT NULL,
  send_copy INTEGER NOT NULL DEFAULT 0,
  mail_status TEXT NOT NULL DEFAULT '',
  ttn TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX orders_created ON orders(created_at);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  hour TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, hour)
);

INSERT INTO settings (key, value) VALUES ('notify_emails', '["dragonlabteam@gmail.com"]');

INSERT INTO collections (name, sort) VALUES
  ('{"uk":"Тримаємо небо"}', 1),
  ('{"uk":"Україна — це люди"}', 2),
  ('{"uk":"Україна — це дім"}', 3),
  ('{"uk":"Україна зрозуміла без слів"}', 4),
  ('{"uk":"Мій внесок має значення"}', 5);
