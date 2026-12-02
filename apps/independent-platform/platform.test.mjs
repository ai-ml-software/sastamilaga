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

test('travel estimate follows the stated markup with no live-fare claim', () => {
  assert.equal(travelEstimate(10000, 2, 500), 24500);
  assert.throws(() => travelEstimate(-1, 2, 0), { code: 'invalid_quote' });
});
