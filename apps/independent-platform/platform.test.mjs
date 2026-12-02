import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, travelEstimate } from './store.mjs';

test('catalogues stay separate and a local request is unpaid', () => {
  const store = openStore(':memory:');
  try {
    const admin = store.createUser('admin@example.test', 'a-very-long-admin-password', 'admin');
    const buyer = store.createUser('buyer@example.test', 'a-very-long-buyer-password');
    const local = store.saveProduct(admin, { sku: 'L-1', slug: 'local-item', catalogue: 'local', currency: 'PKR', title: 'Local item', category: 'home', price_minor: 300000, stock_qty: 5, published: true });
    const global = store.saveProduct(admin, { sku: 'G-1', slug: 'global-item', catalogue: 'global', currency: 'USD', title: 'Global item', category: 'home', price_minor: 1500, stock_qty: 5, published: true });
    assert.equal(store.productList({ catalogue: 'local' }).length, 1);
    assert.equal(store.productList({ catalogue: 'global' }).length, 1);
    assert.throws(() => store.setCartItem(buyer.id, 'local', global.id, 1), { code: 'catalogue_mismatch' });
    store.setCartItem(buyer.id, 'local', local.id, 1);
    store.setCartItem(buyer.id, 'global', global.id, 1);
    const order = store.submitLocalCod(buyer.id, { country: 'PK', name: 'Test Buyer', phone: '03000000000', line1: 'Test address' });
    assert.equal(order.total_minor, 325000);
    assert.equal(order.payment_status, 'unpaid');
    assert.equal(store.cart(buyer.id, 'local').items.length, 0);
    assert.equal(store.cart(buyer.id, 'global').items.length, 1);
    assert.equal(store.orders(buyer.id).length, 1);
  } finally { store.close(); }
});

test('sessions and roles protect customer and admin data', () => {
  const store = openStore(':memory:');
  try {
    const admin = store.createUser('admin@example.test', 'a-very-long-admin-password', 'admin');
    const buyer = store.createUser('buyer@example.test', 'a-very-long-buyer-password');
    const { token } = store.login('buyer@example.test', 'a-very-long-buyer-password');
    assert.equal(store.session(token).id, buyer.id);
    assert.throws(() => store.adminOrders(buyer), { code: 'forbidden' });
    assert.deepEqual(store.adminOrders(admin), []);
    store.logout(token);
    assert.equal(store.session(token), null);
  } finally { store.close(); }
});

test('only the owning customer sees tracking and admin changes follow fulfilment order', () => {
  const store = openStore(':memory:');
  try {
    const admin = store.createUser('admin@example.test', 'a-very-long-admin-password', 'admin');
    const buyer = store.createUser('buyer@example.test', 'a-very-long-buyer-password');
    const other = store.createUser('other@example.test', 'a-very-long-other-password');
    const product = store.saveProduct(admin, { sku: 'L-2', slug: 'tracked-item', catalogue: 'local', currency: 'PKR', title: 'Tracked item', category: 'home', price_minor: 10000, stock_qty: 2, published: true });
    store.setCartItem(buyer.id, 'local', product.id, 1);
    const { code } = store.submitLocalCod(buyer.id, { country: 'PK', name: 'Buyer', phone: '03000000000', line1: 'Test address' });
    assert.throws(() => store.orderDetail(other.id, code), { code: 'not_found' });
    assert.throws(() => store.updateOrder(buyer, code, { status: 'confirmed' }), { code: 'forbidden' });
    assert.throws(() => store.updateOrder(admin, code, { status: 'dispatched', tracking_number: 'X1' }), { code: 'invalid_transition' });
    store.updateOrder(admin, code, { status: 'confirmed', note: 'Supplier confirmed' });
    assert.throws(() => store.updateOrder(admin, code, { status: 'dispatched' }), { code: 'tracking_required' });
    store.updateOrder(admin, code, { status: 'dispatched', tracking_number: 'PK-123' });
    const detail = store.orderDetail(buyer.id, code);
    assert.equal(detail.status, 'dispatched');
    assert.deepEqual(detail.events.map((event) => event.status), ['request_received', 'confirmed', 'dispatched']);
    assert.equal(detail.events.at(-1).tracking_number, 'PK-123');
  } finally { store.close(); }
});

test('supplier JSON import is atomic and keeps records in draft by default', () => {
  const store = openStore(':memory:');
  try {
    const admin = store.createUser('admin@example.test', 'a-very-long-admin-password', 'admin');
    const buyer = store.createUser('buyer@example.test', 'a-very-long-buyer-password');
    const row = { sku: 'S-1', slug: 'supplier-item', catalogue: 'global', currency: 'USD', title: 'Supplier item', category: 'home', price_minor: 1299, stock_qty: 3, published: true };
    assert.throws(() => store.importProducts(buyer, [row]), { code: 'forbidden' });
    assert.deepEqual(store.importProducts(admin, [row]), { created: 1, updated: 0, drafts: 1 });
    assert.equal(store.productList({ catalogue: 'global' }).length, 0);
    assert.throws(() => store.importProducts(admin, [{ ...row, sku: 'S-2', slug: 'second-item' }, { ...row, sku: 'S-3', slug: 'bad-item', price_minor: -1 }]), { code: 'invalid_product' });
    assert.deepEqual(store.importProducts(admin, [row], { publish: true }), { created: 0, updated: 1, drafts: 0 });
    assert.deepEqual(store.importProducts(admin, [row]), { created: 0, updated: 1, drafts: 0 });
    assert.equal(store.productList({ catalogue: 'global' }).length, 1);
  } finally { store.close(); }
});

test('travel estimate follows the stated markup with no live-fare claim', () => {
  assert.equal(travelEstimate(10000, 2, 500), 24500);
  assert.throws(() => travelEstimate(-1, 2, 0), { code: 'invalid_quote' });
});
