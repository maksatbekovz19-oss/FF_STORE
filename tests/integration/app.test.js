const test = require('node:test');
require('./requireTestDatabase');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/database');

test('health endpoint reports database status', async () => {
  const response = await request(app).get('/health');
  assert.ok([200, 503].includes(response.status));
  assert.equal(typeof response.body.status, 'string');
});

test('home page renders', async () => {
  const response = await request(app).get('/');
  assert.equal(response.status, 200);
  assert.match(response.text, /FF STORE KG/);
});

test('cart page renders', async () => {
  const response = await request(app).get('/cart');
  assert.equal(response.status, 200);
  assert.match(response.text, /Корзина/);
  assert.match(response.text, /data-cart-root/);
});

test('checkout asks for a valid Free Fire Player ID', async () => {
  const response = await request(app).get('/checkout');
  assert.equal(response.status, 200);
  assert.match(response.text, /name="playerId"/);
  assert.match(response.text, /pattern="\[0-9\]\{5,12\}"/);
  assert.match(response.text, /data-checkout-items/);
  assert.match(response.text, /data-checkout-total/);
  assert.match(response.text, /name="idempotencyKey" value="[0-9a-f-]{36}"/i);
});

test('locale switch refuses an external Referer redirect', async () => {
  const response = await request(app).get('/locale/en').set('Referer', 'https://example.invalid/phishing');
  assert.equal(response.status, 302);
  assert.equal(response.headers.location, '/');
});

test('storefront design assets are served by Express', async () => {
  for (const asset of ['/css/styles.css', '/css/marketplace.css', '/css/responsive.css', '/js/main.js', '/images/obsidian-crystal.svg']) {
    const response = await request(app).get(asset);
    assert.equal(response.status, 200, `${asset} should be available`);
    const bodyLength = response.text?.length || response.body?.length || 0;
    assert.ok(bodyLength > 0, `${asset} should not be empty`);
  }
});

test('cart supports add, update quantity and remove', async () => {
  const agent = request.agent(app);
  const tokenResponse = await agent.get('/csrf-token');
  const products = await pool.query("SELECT id FROM products WHERE status='active' AND stock>0 ORDER BY created_at LIMIT 1");
  assert.ok(products.rows.length);
  const productId = products.rows[0].id;

  const add = await agent.post('/api/cart/add')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ productId, quantity: 1, playerId: '123456789' });
  assert.equal(add.status, 200);

  const update = await agent.post('/api/cart/update')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ productId, quantity: 2 });
  assert.equal(update.status, 200);

  const cart = await agent.get('/api/cart');
  assert.equal(cart.status, 200);
  assert.equal(cart.body.items[0].quantity, 2);

  const remove = await agent.post('/api/cart/remove')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ productId });
  assert.equal(remove.status, 200);
  assert.equal(remove.body.cartCount, 0);
});

test('checkout rejects an invalid Player ID before creating an order', async () => {
  const agent = request.agent(app);
  const tokenResponse = await agent.get('/csrf-token');
  const response = await agent.post('/api/checkout')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ name: 'Test Customer', email: 'test@example.com', phone: '+996700000000', playerId: 'abc' });
  assert.equal(response.status, 400);
});

test('checkout creates pending order, decrements stock and returns confirmation page', async () => {
  const agent = request.agent(app);
  const tokenResponse = await agent.get('/csrf-token');
  const productResult = await pool.query("SELECT id,stock FROM products WHERE status='active' AND stock>0 ORDER BY created_at LIMIT 1");
  assert.ok(productResult.rows.length);
  const product = productResult.rows[0];

  await agent.post('/api/cart/add')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ productId: product.id, quantity: 1, playerId: '987654321' });

  const checkoutPage = await agent.get('/checkout');
  const idempotencyKey = checkoutPage.text.match(/name="idempotencyKey" value="([0-9a-f-]{36})"/i)?.[1];
  assert.ok(idempotencyKey);

  const checkout = await agent.post('/api/checkout')
    .set('X-CSRF-Token', tokenResponse.body.csrfToken)
    .send({ name: 'Покупатель Тест', email: 'purchase-test@example.com', phone: '+996700123456', playerId: '987654321', idempotencyKey });
  assert.equal(checkout.status, 201);
  assert.equal(typeof checkout.body.orderNumber, 'string');

  const order = await pool.query('SELECT status,player_id,total FROM orders WHERE order_number=$1', [checkout.body.orderNumber]);
  assert.equal(order.rows[0].status, 'pending');
  assert.equal(order.rows[0].player_id, '987654321');
  const history = await pool.query('SELECT from_status,to_status,actor_type FROM order_status_history WHERE order_id=(SELECT id FROM orders WHERE order_number=$1)', [checkout.body.orderNumber]);
  assert.deepEqual(history.rows, [{ from_status: null, to_status: 'pending', actor_type: 'checkout' }]);

  const stock = await pool.query('SELECT stock FROM products WHERE id=$1', [product.id]);
  assert.equal(stock.rows[0].stock, product.stock - 1);

  const confirmation = await agent.get(`/order/confirmation/${checkout.body.orderNumber}`);
  assert.equal(confirmation.status, 200);
  assert.match(confirmation.text, new RegExp(checkout.body.orderNumber));

  await pool.query('DELETE FROM orders WHERE order_number=$1', [checkout.body.orderNumber]);
  await pool.query('UPDATE products SET stock=$1, updated_at=NOW() WHERE id=$2', [product.stock, product.id]);
});

test('payment webhook cannot mark an order paid before a provider is configured', async () => {
  const payload = JSON.stringify({ orderNumber: 'FF00000000000000', status: 'paid' });
  const signature = crypto.createHmac('sha256', 'test-payment-secret').update(payload).digest('hex');
  const response = await request(app).post('/api/payment/webhook')
    .set('Content-Type', 'application/json')
    .set('x-ff-store-signature', signature)
    .send(payload);
  assert.equal(response.status, 503);
});

test('admin login page renders', async () => {
  const response = await request(app).get('/admin/login');
  assert.equal(response.status, 200);
  assert.match(response.text, /Админ кирүү/);
});

test('unknown page returns 404', async () => {
  const response = await request(app).get('/this-page-does-not-exist');
  assert.equal(response.status, 404);
});

process.on?.('beforeExit', async () => {
  await pool.end();
});
