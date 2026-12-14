-- الأسعار بالقرش، والكميات بالألف (1000 = وحدة واحدة أو 1 كيلو/لتر)
CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
CREATE TABLE products(id INTEGER PRIMARY KEY, category_id INTEGER REFERENCES categories(id), name TEXT NOT NULL, description TEXT DEFAULT '',
 unit TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>0), old_price INTEGER DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0 CHECK(stock>=0),
 image TEXT DEFAULT '', featured INTEGER DEFAULT 0, is_new INTEGER DEFAULT 0, active INTEGER DEFAULT 1, note TEXT DEFAULT '');
CREATE TABLE orders(id INTEGER PRIMARY KEY, number TEXT UNIQUE, idem TEXT UNIQUE, name TEXT, phone TEXT, address TEXT, area TEXT, notes TEXT,
 total INTEGER, delivery INTEGER, status TEXT DEFAULT 'جديد', created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE items(id INTEGER PRIMARY KEY, order_number TEXT, product_id INTEGER, name TEXT, unit TEXT, qty INTEGER, price INTEGER, total INTEGER);
CREATE TABLE movements(id INTEGER PRIMARY KEY, product_id INTEGER, delta INTEGER, reason TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TRIGGER stock_log AFTER UPDATE OF stock ON products WHEN NEW.stock<>OLD.stock
BEGIN INSERT INTO movements(product_id,delta,reason) VALUES(NEW.id,NEW.stock-OLD.stock,NEW.note); END;
INSERT INTO categories(name,sort) VALUES('البقالة والمواد الغذائية',1),('الأرز والمكرونة والبقوليات',2),('الزيوت والسمن',3),('السكر والشاي والقهوة',4),('الألبان والجبن',5),('اللحوم والدواجن',6),('المجمدات',7),('الخضروات والفاكهة',8),('المشروبات والعصائر',9),('المياه المعدنية',10),('الحلويات والشوكولاتة',11),('الشيبسي والسناكس',12),('المنظفات',13),('مستلزمات المنزل والعناية الشخصية',14);
INSERT INTO settings VALUES('name','أسواق الدكروري'),('tagline','كل احتياجات بيتك من مكان واحد'),('phone',''),('whatsapp',''),('address',''),('delivery','0'),('min_order','0'),('open','1'),('hero',''),('hero_pos','50'),('logo','');

CREATE TABLE IF NOT EXISTS offers(
 id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 sale_price INTEGER NOT NULL CHECK(sale_price>0), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS offers_product_dates ON offers(product_id,active,starts_at,ends_at);


-- New products and time-limited offers
-- Run once against an already deployed D1 database.
ALTER TABLE products ADD COLUMN is_new INTEGER NOT NULL DEFAULT 0;
CREATE TABLE offers(
 id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 sale_price INTEGER NOT NULL CHECK(sale_price>0), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX offers_product_dates ON offers(product_id,active,starts_at,ends_at);
