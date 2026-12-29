const json = (d, s = 200, h = {}) => Response.json(d, { status: s, headers: h });
const err = (m, s = 400) => json({ error: m }, s);
const STATUS = ['جديد', 'قيد المراجعة', 'قيد التجهيز', 'جاري التوصيل', 'مكتمل', 'ملغي'];
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const int = v => Math.max(0, Math.round(Number(v) || 0));
const sign = async (v, secret) => hex(await crypto.subtle.sign('HMAC',
  await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), enc.encode(v)));

async function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256)) === hash;
}
async function isAdmin(req, env) {
  const [exp, sig] = (req.headers.get('cookie')?.match(/sid=([\w.]+)/)?.[1] || '').split('.');
  return +exp > Date.now() && sig === await sign(exp, env.SESSION_SECRET);
}
const settings = async db => Object.fromEntries((await db.prepare('SELECT * FROM settings').all()).results.map(r => [r.key, r.value]));
const all = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;

async function createOrder(b, env) {
  const db = env.DB, s = await settings(db);
  if (s.open !== '1') return err('المتجر لا يستقبل الطلبات حالياً');
  const name = str(b.name), phone = str(b.phone, 15), address = str(b.address, 500), idem = str(b.idem, 60);
  if (!name || !/^\+?\d{10,14}$/.test(phone) || !address || !idem) return err('أكمل الاسم ورقم هاتف صحيح والعنوان');
  const old = await db.prepare('SELECT number,total,delivery FROM orders WHERE idem=?').bind(idem).first();
  if (old) return json(old);
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 40) return err('السلة غير صالحة');
  if (new Set(b.items.map(it => int(it.id))).size !== b.items.length) return err('السلة تحتوي على منتج مكرر؛ حدّثها وحاول مرة أخرى');
  const number = 'DK-' + hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
  const stmts = []; const orderLines = []; let sum = 0;
  for (const it of b.items) {
    const p = await db.prepare(`SELECT p.*,COALESCE((SELECT o.sale_price FROM offers o WHERE o.product_id=p.id AND o.active=1 AND datetime(o.starts_at)<=datetime('now') AND datetime(o.ends_at)>=datetime('now') ORDER BY o.sale_price ASC LIMIT 1),p.price) effective_price FROM products p WHERE p.id=? AND p.active=1`).bind(int(it.id)).first();
    const qty = int(it.qty), step = p && ['كيلو', 'لتر'].includes(p.unit) ? 50 : 1000;
    if (!p || !qty || qty % step) return err('منتج أو كمية غير صالحة');
    if (qty > p.stock) return err(`الكمية المتاحة من ${p.name} لا تكفي`);
    const total = Math.round(p.effective_price * qty / 1000); sum += total;
    orderLines.push({name:p.name,description:p.description||'',unit:p.unit,qty,price:p.effective_price,total});
    stmts.push(db.prepare('UPDATE products SET stock=stock-?,note=? WHERE id=?').bind(qty, 'طلب ' + number, p.id),
      db.prepare('INSERT INTO items(order_number,product_id,name,unit,qty,price,total) VALUES(?,?,?,?,?,?,?)').bind(number, p.id, p.name, p.unit, qty, p.effective_price, total));
  }
  if (sum < int(s.min_order)) return err(`الحد الأدنى للطلب ${s.min_order / 100} جنيه`);
  const delivery = int(s.delivery), total = sum + delivery;
  stmts.push(db.prepare('INSERT INTO orders(number,idem,name,phone,address,area,notes,total,delivery) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(number, idem, name, phone, address, str(b.area), str(b.notes, 500), total, delivery));
  // batch معاملة واحدة: قيد CHECK(stock>=0) يلغي الطلب كله عند تعارض المخزون
  try { await db.batch(stmts); } catch { return err('تغيّر المخزون، راجع السلة وحاول مرة أخرى', 409); }
  return json({ number, total, delivery, items: orderLines });
}

async function api(req, env, url) {
  const db = env.DB, path = url.pathname.slice(5), m = req.method;
  if (m !== 'GET' && req.headers.get('origin') && req.headers.get('origin') !== url.origin) return err('مرفوض', 403);
  const body = async () => await req.json().catch(() => ({}));

  if (path === 'store') return json({ settings: await settings(db),
    categories: await all(db, 'SELECT * FROM categories WHERE active=1 ORDER BY sort'),
    products: await all(db, `SELECT p.id,p.category_id,p.name,p.description,p.unit,
      COALESCE((SELECT o.sale_price FROM offers o WHERE o.product_id=p.id AND o.active=1
        AND datetime(o.starts_at)<=datetime('now') AND datetime(o.ends_at)>=datetime('now')
        ORDER BY o.sale_price ASC LIMIT 1),p.price) price,
      CASE WHEN EXISTS(SELECT 1 FROM offers o WHERE o.product_id=p.id AND o.active=1
        AND datetime(o.starts_at)<=datetime('now') AND datetime(o.ends_at)>=datetime('now'))
        THEN p.price ELSE p.old_price END old_price,
      p.stock,p.image,p.featured,p.is_new
      FROM products p WHERE p.active=1 ORDER BY p.id DESC`) });
  if (path === 'order' && m === 'POST') return createOrder(await body(), env);
  if (path === 'track' && m === 'POST') {
    const b = await body();
    const o = await db.prepare('SELECT number,status,total,created FROM orders WHERE number=? AND phone=?').bind(str(b.number).toUpperCase(), str(b.phone)).first();
    return o ? json(o) : err('لا يوجد طلب بهذه البيانات', 404);
  }
  if (path === 'login' && m === 'POST') {
    if (!env.ADMIN_PASSWORD || str((await body()).password, 200) !== env.ADMIN_PASSWORD) { await new Promise(r => setTimeout(r, 1500)); return err('كلمة المرور غير صحيحة', 401); }
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return err('إعداد SESSION_SECRET ناقص في Cloudflare', 500);
    const exp = String(Date.now() + 8 * 36e5);
    return json({ ok: 1 }, 200, { 'set-cookie': `sid=${exp}.${await sign(exp, env.SESSION_SECRET)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` });
  }

  if (!await isAdmin(req, env)) return err('سجّل الدخول أولاً', 401);
  if (path === 'logout') return json({ ok: 1 }, 200, { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
  if (path === 'admin') return json({ settings: await settings(db),
    categories: await all(db, 'SELECT * FROM categories ORDER BY sort'),
    products: await all(db, `SELECT p.*,o.sale_price offer_price,o.starts_at,o.ends_at,o.active offer_active
      FROM products p LEFT JOIN offers o ON o.product_id=p.id ORDER BY p.id DESC`),
    offers: await all(db, 'SELECT o.*,p.name product_name,p.price original_price FROM offers o JOIN products p ON p.id=o.product_id ORDER BY o.id DESC'),
    customers: await all(db, `SELECT phone,MAX(name) name,MAX(address) address,COUNT(*) orders,
      SUM(CASE WHEN status='مكتمل' THEN total ELSE 0 END) spent,MAX(created) last_order
      FROM orders GROUP BY phone ORDER BY last_order DESC LIMIT 500`),
    daily: await all(db, `SELECT date(created) day,COUNT(*) orders,
      SUM(CASE WHEN status='مكتمل' THEN total ELSE 0 END) sales FROM orders
      WHERE created>=date('now','-29 days') GROUP BY date(created) ORDER BY day`),
    orders: await all(db, 'SELECT * FROM orders ORDER BY id DESC LIMIT 200'),
    items: await all(db, `SELECT i.*,COALESCE(p.description,'') details FROM items i LEFT JOIN products p ON p.id=i.product_id WHERE i.order_number IN (SELECT number FROM orders ORDER BY id DESC LIMIT 200)`),
    movements: await all(db, 'SELECT m.*,p.name FROM movements m JOIN products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 100'),
    stats: await db.prepare("SELECT COUNT(*) orders, SUM(date(created,'+2 hours')=date('now','+2 hours')) today, SUM(CASE WHEN status='مكتمل' THEN total ELSE 0 END) sales, COUNT(DISTINCT phone) customers FROM orders").first() });

  if (path === 'upload' && m === 'POST') {
    const buf = await req.arrayBuffer(), h = new Uint8Array(buf.slice(0, 12));
    const jpg = h[0] === 255 && h[1] === 216 && h[2] === 255;
    const png = h[0] === 137 && h[1] === 80 && h[2] === 78 && h[3] === 71 && h[4] === 13 && h[5] === 10 && h[6] === 26 && h[7] === 10;
    const webp = h[0] === 82 && h[1] === 73 && h[2] === 70 && h[3] === 70 && h[8] === 87 && h[9] === 69 && h[10] === 66 && h[11] === 80;
    if (buf.byteLength > 2e6 || !(jpg || png || webp)) return err('الصورة لازم تكون JPG أو PNG أو WebP وأقل من 2 ميجا');
    const key = (png ? 'png_' : webp ? 'webp_' : 'jpg_') + crypto.randomUUID();
    await env.IMG.put(key, buf);
    return json({ url: '/img/' + key });
  }
  const b = await body();
  if (path === 'offer') {
    const product=int(b.product_id), price=int(b.sale_price);
    const starts=str(b.starts_at,30), ends=str(b.ends_at,30);
    if(!product||!price||!starts||!ends||starts>=ends||!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(starts)||!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(ends)) return err('بيانات العرض أو مدته غير صحيحة');
    const p=await db.prepare('SELECT price FROM products WHERE id=?').bind(product).first();
    if(!p||price>=p.price) return err('سعر العرض يجب أن يكون أقل من السعر الأصلي');
    if(b.id) await db.prepare('UPDATE offers SET product_id=?,sale_price=?,starts_at=?,ends_at=?,active=? WHERE id=?')
      .bind(product,price,starts,ends,b.active?1:0,int(b.id)).run();
    else await db.prepare('INSERT INTO offers(product_id,sale_price,starts_at,ends_at,active) VALUES(?,?,?,?,?)')
      .bind(product,price,starts,ends,b.active?1:0).run();
  } else if (path === 'offer-delete') {
    await db.prepare('DELETE FROM offers WHERE id=?').bind(int(b.id)).run();
  } else if (path === 'product-delete') {
    const id = int(b.id);
    if (!id) return err('المنتج غير صحيح');
    const product = await db.prepare('SELECT id FROM products WHERE id=?').bind(id).first();
    if (!product) return err('المنتج غير موجود', 404);
    // حذف العروض وسجل حركات المخزون ثم المنتج؛ تفاصيل الطلبات السابقة تظل محفوظة في items.
    await db.batch([
      db.prepare('DELETE FROM offers WHERE product_id=?').bind(id),
      db.prepare('DELETE FROM movements WHERE product_id=?').bind(id),
      db.prepare('DELETE FROM products WHERE id=?').bind(id)
    ]);
  } else if (path === 'category-delete') {
    const used=await db.prepare('SELECT COUNT(*) n FROM products WHERE category_id=? AND active=1').bind(int(b.id)).first();
    if(used.n) return err('انقل أو أخفِ المنتجات التابعة للقسم أولاً');
    await db.prepare('UPDATE categories SET active=0 WHERE id=?').bind(int(b.id)).run();
  } else if (path === 'product') {
    const v = [int(b.category_id), str(b.name), str(b.description, 1000), str(b.unit, 20), int(b.price), int(b.old_price), str(b.image), b.featured ? 1 : 0, b.is_new ? 1 : 0, b.active ? 1 : 0];
    if (!v[1] || v[4] < 1 || v[4] > 100000000 || v[5] < 0) return err('الاسم والسعر مطلوبان، وتأكد من صحة الأسعار');
    if (b.id) await db.prepare('UPDATE products SET category_id=?,name=?,description=?,unit=?,price=?,old_price=?,image=?,featured=?,is_new=?,active=? WHERE id=?').bind(...v, int(b.id)).run();
    else await db.prepare('INSERT INTO products(category_id,name,description,unit,price,old_price,image,featured,is_new,active) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(...v).run();
  } else if (path === 'stock') {
    const d = Math.round(Number(b.delta) || 0);
    try { await db.prepare('UPDATE products SET stock=stock+?,note=? WHERE id=?').bind(d, 'تعديل يدوي', int(b.id)).run(); }
    catch { return err('لا يمكن أن يصبح المخزون أقل من صفر'); }
  } else if (path === 'category') {
    if (!str(b.name)) return err('اسم القسم مطلوب');
    if (b.id) await db.prepare('UPDATE categories SET name=?,sort=?,active=?,image=? WHERE id=?').bind(str(b.name), int(b.sort), b.active ? 1 : 0, str(b.image,500), int(b.id)).run();
    else await db.prepare('INSERT INTO categories(name,sort,active,image) VALUES(?,?,?,?)').bind(str(b.name), int(b.sort), b.active ? 1 : 0, str(b.image,500)).run();
  } else if (path === 'status') {
    if (!STATUS.includes(b.status)) return err('حالة غير صالحة');
    const n = str(b.number);
    const current = await db.prepare('SELECT status FROM orders WHERE number=?').bind(n).first();
    if (!current) return err('الطلب غير موجود',404);
    if (current.status === 'ملغي') return err('لا يمكن تعديل طلب ملغي',409);
    if (current.status === 'مكتمل' && b.status === 'ملغي') return err('لا يمكن إلغاء طلب مكتمل؛ راجع المخزون يدوياً إذا لزم',409);
    if (b.status === 'ملغي') {
      const stmts = [];
      for (const it of await all(db, 'SELECT * FROM items WHERE order_number=?', n))
        stmts.push(db.prepare("UPDATE products SET stock=stock+?,note=? WHERE id=?").bind(it.qty, 'إلغاء ' + n, it.product_id));
      stmts.push(db.prepare("UPDATE orders SET status=? WHERE number=? AND status<>'ملغي'").bind(b.status, n));
      await db.batch(stmts);
    } else {
      await db.prepare("UPDATE orders SET status=? WHERE number=? AND status<>'ملغي'").bind(b.status,n).run();
    }
  } else if (path === 'settings') {
    const keys = Object.keys(await settings(db));
    await db.batch(keys.filter(k => k in b).map(k => db.prepare('UPDATE settings SET value=? WHERE key=?').bind(str(b[k], k==='hero'?5000:500), k)));
  } else return err('غير موجود', 404);
  return json({ ok: 1 });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return api(req, env, url).catch(e => (console.error(e), err('حدث خطأ، حاول مرة أخرى', 500)));
    if (url.pathname.startsWith('/img/')) {
      const key = url.pathname.slice(5), type = key.startsWith('png_') ? 'image/png' : key.startsWith('webp_') ? 'image/webp' : 'image/jpeg';
      const img = await env.IMG.get(key, 'stream');
      return img ? new Response(img, { headers: { 'content-type': type, 'cache-control': 'public,max-age=31536000,immutable' } }) : err('غير موجود', 404);
    }
    return env.ASSETS.fetch(req);
  }
};
