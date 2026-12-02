import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';

const schema = readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8');
export class StoreError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new StoreError(status, code, message); };
const tokenHash = (value) => createHash('sha256').update(value).digest('hex');
const emailOf = (value) => String(value || '').trim().toLowerCase();
const passwordHash = (password) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};
const passwordMatches = (password, encoded) => {
  const [salt, expected] = String(encoded).split(':');
  if (!salt || !expected || expected.length !== 128) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, 'hex'));
};
const positiveInt = (value, max = 99) => Number.isInteger(value) && value >= 1 && value <= max;

export function openStore(path = 'data/platform.sqlite') {
  const db = new DatabaseSync(path);
  db.exec(schema);
  const q = (sql) => db.prepare(sql);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const user = (id) => q('SELECT id,email,role FROM users WHERE id=?').get(id);
  const audit = (actor, action, entity, id) => q('INSERT INTO audit_log(actor_id,action,entity,entity_id) VALUES(?,?,?,?)').run(actor, action, entity, String(id));
  const cartRows = (userId, catalogue) => q(`SELECT p.id,p.sku,p.slug,p.title,p.price_minor,p.currency,p.stock_qty,p.published,c.qty
    FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? AND c.catalogue=? ORDER BY p.id`).all(userId, catalogue);
  return {
    close: () => db.close(),
    createUser(email, password, role = 'customer') {
      email = emailOf(email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || String(password).length < 12) fail(400, 'invalid_credentials', 'Use a valid email and a password of at least 12 characters.');
      if (!['customer', 'admin'].includes(role)) fail(400, 'invalid_role', 'Invalid role.');
      if (q('SELECT id FROM users WHERE email=?').get(email)) fail(409, 'email_exists', 'Email is already registered.');
      const id = q('INSERT INTO users(email,password_hash,role) VALUES(?,?,?)').run(email, passwordHash(password), role).lastInsertRowid;
      audit(id, 'user.created', 'user', id);
      return user(id);
    },
    login(email, password) {
      const row = q('SELECT * FROM users WHERE email=?').get(emailOf(email));
      if (!row || !passwordMatches(String(password), row.password_hash)) fail(401, 'invalid_credentials', 'Email or password is incorrect.');
      const token = randomBytes(32).toString('base64url');
      q('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(tokenHash(token), row.id, Date.now() + 7 * 86400000);
      return { token, user: user(row.id) };
    },
    session(token) {
      if (!token) return null;
      const row = q('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?').get(tokenHash(token), Date.now());
      return row ? user(row.user_id) : null;
    },
    logout(token) { if (token) q('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token)); },
    productList({ catalogue = 'local', search = '', category = '', sort = 'new', limit = 24, offset = 0 } = {}) {
      if (!['local', 'global'].includes(catalogue)) fail(400, 'invalid_catalogue', 'Choose local or global.');
      const order = { new: 'id DESC', price_asc: 'price_minor ASC,id ASC', price_desc: 'price_minor DESC,id ASC' }[sort];
      if (!order) fail(400, 'invalid_sort', 'Invalid sort.');
      limit = Math.min(100, Math.max(1, Number(limit) || 24)); offset = Math.max(0, Number(offset) || 0);
      const term = `%${String(search).slice(0, 100)}%`;
      return q(`SELECT id,sku,slug,catalogue,title,description,category,brand,price_minor,currency,stock_qty,image_url,video_url
        FROM products WHERE published=1 AND catalogue=? AND (?='' OR category=?) AND (title LIKE ? OR category LIKE ? OR brand LIKE ?)
        ORDER BY ${order} LIMIT ? OFFSET ?`).all(catalogue, category, category, term, term, term, limit, offset);
    },
    product(slug) { return q('SELECT * FROM products WHERE slug=? AND published=1').get(slug) || null; },
    saveProduct(actor, input, id = null) {
      if (actor?.role !== 'admin') fail(403, 'forbidden', 'Admin role required.');
      const p = {
        sku: String(input.sku || '').trim(), slug: String(input.slug || '').trim(),
        catalogue: input.catalogue, title: String(input.title || '').trim(), description: String(input.description || ''),
        category: String(input.category || '').trim(), brand: String(input.brand || '').trim(),
        price_minor: input.price_minor, currency: input.currency, stock_qty: input.stock_qty,
        image_url: String(input.image_url || ''), video_url: String(input.video_url || ''), published: input.published ? 1 : 0,
      };
      if (!p.sku || !/^[a-z0-9-]+$/.test(p.slug) || !p.title || !p.category ||
          !['local','global'].includes(p.catalogue) ||
          p.currency !== (p.catalogue === 'local' ? 'PKR' : 'USD') ||
          !Number.isSafeInteger(p.price_minor) || p.price_minor < 0 ||
          !Number.isSafeInteger(p.stock_qty) || p.stock_qty < 0) fail(400, 'invalid_product', 'Product fields or catalogue currency are invalid.');
      if (id) {
        const result = q(`UPDATE products SET sku=?,slug=?,catalogue=?,title=?,description=?,category=?,brand=?,price_minor=?,currency=?,stock_qty=?,image_url=?,video_url=?,published=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...Object.values(p), id);
        if (!result.changes) fail(404, 'not_found', 'Product not found.');
      } else id = q(`INSERT INTO products(sku,slug,catalogue,title,description,category,brand,price_minor,currency,stock_qty,image_url,video_url,published) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...Object.values(p)).lastInsertRowid;
      audit(actor.id, 'product.saved', 'product', id);
      return q('SELECT * FROM products WHERE id=?').get(id);
    },
    importProducts(actor, rows, { publish = false } = {}) {
      if (actor?.role !== 'admin') fail(403, 'forbidden', 'Admin role required.');
      if (!Array.isArray(rows) || !rows.length || rows.length > 1000) fail(400, 'invalid_import', 'Import 1 to 1,000 product records.');
      const seen = new Set();
      return tx(() => {
        const result = { created: 0, updated: 0, drafts: 0 };
        for (const row of rows) {
          const sku = String(row?.sku || '').trim();
          if (!row || typeof row !== 'object' || !sku || seen.has(sku)) fail(400, 'invalid_import', 'Each row needs a unique SKU.');
          seen.add(sku);
          const existing = q('SELECT id,published FROM products WHERE sku=?').get(sku);
          const input = { ...row, sku, published: (publish && row.published === true) || existing?.published === 1 };
          this.saveProduct(actor, input, existing?.id || null);
          result[existing ? 'updated' : 'created']++;
          if (!input.published) result.drafts++;
        }
        return result;
      });
    },
    cart(userId, catalogue) {
      if (!['local','global'].includes(catalogue)) fail(400, 'invalid_catalogue', 'Choose local or global.');
      const items = cartRows(userId, catalogue);
      return { catalogue, currency: catalogue === 'local' ? 'PKR' : 'USD', items,
        subtotal_minor: items.reduce((n, x) => n + x.price_minor * x.qty, 0) };
    },
    setCartItem(userId, catalogue, productId, qty) {
      if (!positiveInt(qty)) fail(400, 'invalid_quantity', 'Quantity must be 1 to 99.');
      const p = q('SELECT * FROM products WHERE id=? AND published=1').get(productId);
      if (!p || p.catalogue !== catalogue) fail(400, 'catalogue_mismatch', 'Product does not belong to this catalogue.');
      if (p.stock_qty < qty) fail(409, 'out_of_stock', 'Insufficient recorded stock.');
      q(`INSERT INTO cart_items(user_id,catalogue,product_id,qty) VALUES(?,?,?,?)
        ON CONFLICT(user_id,catalogue,product_id) DO UPDATE SET qty=excluded.qty`).run(userId, catalogue, productId, qty);
      return this.cart(userId, catalogue);
    },
    removeCartItem(userId, catalogue, productId) {
      q('DELETE FROM cart_items WHERE user_id=? AND catalogue=? AND product_id=?').run(userId, catalogue, productId);
      return this.cart(userId, catalogue);
    },
    submitLocalCod(userId, address) {
      if (!address || address.country !== 'PK' || !String(address.name || '').trim() || !String(address.phone || '').trim() || !String(address.line1 || '').trim())
        fail(400, 'invalid_address', 'A Pakistan delivery name, phone and address are required.');
      return tx(() => {
        const items = cartRows(userId, 'local');
        if (!items.length) fail(400, 'empty_cart', 'Local cart is empty.');
        for (const p of items) if (!p.published || p.stock_qty < p.qty) fail(409, 'stock_changed', 'Recorded product availability changed.');
        const subtotal = items.reduce((n, p) => n + p.price_minor * p.qty, 0);
        const shipping = subtotal > 500000 ? 0 : 25000;
        const code = `SM-${randomBytes(8).toString('hex').toUpperCase()}`;
        const id = q(`INSERT INTO orders(code,user_id,catalogue,status,currency,subtotal_minor,shipping_minor,total_minor,payment_method,payment_status,address_json)
          VALUES(?,?,'local','request_received','PKR',?,?,?,'cod','unpaid',?)`).run(code,userId,subtotal,shipping,subtotal+shipping,JSON.stringify(address)).lastInsertRowid;
        const insert = q('INSERT INTO order_items(order_id,product_id,sku,title,qty,price_minor) VALUES(?,?,?,?,?,?)');
        for (const p of items) insert.run(id,p.id,p.sku,p.title,p.qty,p.price_minor);
        q("INSERT INTO order_events(order_id,status,note,actor_id) VALUES(?,'request_received','Unpaid COD request received',?)").run(id,userId);
        q("DELETE FROM cart_items WHERE user_id=? AND catalogue='local'").run(userId);
        audit(userId, 'order.requested', 'order', id);
        return { code, status: 'request_received', payment_status: 'unpaid', currency: 'PKR', subtotal_minor: subtotal, shipping_minor: shipping, total_minor: subtotal+shipping };
      });
    },
    orders(userId) { return q('SELECT code,catalogue,status,currency,subtotal_minor,shipping_minor,total_minor,payment_method,payment_status,created_at FROM orders WHERE user_id=? ORDER BY id DESC').all(userId); },
    orderDetail(userId, code) {
      const order = q('SELECT * FROM orders WHERE user_id=? AND code=?').get(userId, String(code));
      if (!order) fail(404, 'not_found', 'Order not found.');
      const items = q('SELECT sku,title,qty,price_minor FROM order_items WHERE order_id=? ORDER BY product_id').all(order.id);
      const events = q('SELECT status,tracking_number,note,created_at FROM order_events WHERE order_id=? ORDER BY id').all(order.id);
      return { ...order, address: JSON.parse(order.address_json), address_json: undefined, items, events };
    },
    adminOrders(actor) { if (actor?.role !== 'admin') fail(403,'forbidden','Admin role required.'); return q('SELECT id,code,user_id,status,total_minor,created_at FROM orders ORDER BY id DESC LIMIT 100').all(); },
    updateOrder(actor, code, input) {
      if (actor?.role !== 'admin') fail(403, 'forbidden', 'Admin role required.');
      const transitions = { request_received: ['confirmed','cancelled'], confirmed: ['dispatched','cancelled'], dispatched: ['delivered'] };
      const status = String(input?.status || '');
      const tracking = String(input?.tracking_number || '').trim();
      const note = String(input?.note || '').trim();
      if (tracking.length > 100 || note.length > 500 || (tracking && !/^[A-Za-z0-9 _./-]+$/.test(tracking)))
        fail(400, 'invalid_update', 'Tracking number or note is invalid.');
      return tx(() => {
        const order = q('SELECT id,status,user_id FROM orders WHERE code=?').get(String(code));
        if (!order) fail(404, 'not_found', 'Order not found.');
        if (!transitions[order.status]?.includes(status)) fail(409, 'invalid_transition', 'This order status transition is not allowed.');
        if (status === 'dispatched' && !tracking) fail(400, 'tracking_required', 'A tracking number is required before dispatch.');
        q('UPDATE orders SET status=? WHERE id=?').run(status,order.id);
        q('INSERT INTO order_events(order_id,status,tracking_number,note,actor_id) VALUES(?,?,?,?,?)').run(order.id,status,tracking,note,actor.id);
        audit(actor.id, 'order.status_changed', 'order', order.id);
        return this.orderDetail(order.user_id, code);
      });
    },
  };
}

export function travelEstimate(supplierMinor, fxRate, fixedFeeMinor = 0) {
  if (![supplierMinor, fxRate, fixedFeeMinor].every((n) => Number.isFinite(n) && n >= 0)) fail(400, 'invalid_quote', 'Positive supplier cost, FX rate and fee required.');
  return Math.ceil(supplierMinor * fxRate * 1.2 + fixedFeeMinor);
}
