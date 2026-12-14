-- Run once against an already deployed D1 database.
ALTER TABLE products ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0;
CREATE TABLE offers(
 id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 sale_price INTEGER NOT NULL CHECK(sale_price>0), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX offers_product_dates ON offers(product_id,active,starts_at,ends_at);
