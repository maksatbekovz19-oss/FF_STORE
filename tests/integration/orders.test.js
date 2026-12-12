const test = require('node:test');
require('./requireTestDatabase');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const { PgYupayRepository } = require('../../src/services/yupayRepository');

async function createProduct(categorySlug, token, { stock = 5, diamondAmount = null } = {}) {
  const category = await pool.query('SELECT id FROM categories WHERE slug=$1', [categorySlug]);
  assert.ok(category.rows[0], `Missing test category: ${categorySlug}`);
  const result = await pool.query(
    `INSERT INTO products(category_id,name,slug,price,stock,diamond_amount)
     VALUES($1,$2,$3,125.50,$4,$5) RETURNING id, name, stock`,
    [category.rows[0].id, `${token} product`, `${token}-product`, stock, diamondAmount]
  );
  return result.rows[0];
}

async function createAdmin(token) {
  const email = `${token}@example.test`;
  const password = crypto.randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 4);
  const result = await pool.query(
    'INSERT INTO admins(name,email,password_hash) VALUES($1,$2,$3) RETURNING id',
    ['Order Integration Admin', email, passwordHash]
  );
  return { id: result.rows[0].id, email, password };
}

async function loginAdmin(credentials) {
  const agent = request.agent(app);
  const page = await agent.get('/admin/login');
  const csrf = page.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(csrf);
  const login = await agent.post('/admin/login').type('form').send({
    email: credentials.email,
    password: credentials.password,
    _csrf: csrf
  });
  assert.equal(login.status, 302);
  return agent;
}

async function placeOrder(productId, quantity, email, token) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/csrf-token')).body.csrfToken;
  const add = await agent.post('/api/cart/add')
    .set('X-CSRF-Token', csrf)
    .send({ productId, quantity, playerId: '123456789' });
  assert.equal(add.status, 200);

  const checkoutPage = await agent.get('/checkout');
  const idempotencyKey = checkoutPage.text.match(/name="idempotencyKey" value="([0-9a-f-]{36})"/i)?.[1];
  assert.ok(idempotencyKey);

  const checkout = await agent.post('/api/checkout')
    .set('X-CSRF-Token', csrf)
    .send({
      name: `Customer ${token}`,
      email,
      phone: '+996700123456',
      playerId: '123456789',
      idempotencyKey
    });
  assert.equal(checkout.status, 201);
  const order = await pool.query('SELECT id, order_number FROM orders WHERE order_number=$1', [checkout.body.orderNumber]);
  assert.ok(order.rows[0]);
  return { ...order.rows[0], total: checkout.body.total };
}

async function setStatus(agent, orderId, csrf, status) {
  return agent.post(`/admin/orders/${orderId}/status`).type('form').send({ status, _csrf: csrf });
}

test('admins can see order details and cancel pending stock once, including concurrent repeated changes', async () => {
  const token = `orders-cancel-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const product = await createProduct('free-fire-diamonds', token, { diamondAmount: 520 });
  const customerEmail = `${token}@customer.example.test`;
  let order;
  let admin;
  let secondAdmin;

  try {
    order = await placeOrder(product.id, 2, customerEmail, token);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock, 3);

    admin = await createAdmin(token);
    secondAdmin = await createAdmin(`${token}-second-admin`);
    const adminA = await loginAdmin(admin);
    const adminB = await loginAdmin(secondAdmin);
    const dashboard = await adminA.get('/admin/dashboard');
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.headers['content-security-policy'], /script-src 'self'/);
    const orderRow = dashboard.text.match(new RegExp(`<tr><td>${order.order_number}</td>([\\s\\S]*?)</tr>`))?.[1];
    assert.ok(orderRow, 'Admin dashboard did not show the order row.');
    for (const value of [`Customer ${token}`, '+996700123456', customerEmail, '123456789', `${token} product`, '251']) {
      assert.ok(orderRow.includes(value), `Admin order row did not show ${value}`);
    }
    assert.match(dashboard.text, /\/js\/admin-orders\.js/);
    assert.doesNotMatch(dashboard.text, /onchange=/i);

    const csrfA = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrfA);
    const dashboardB = await adminB.get('/admin/dashboard');
    const csrfB = dashboardB.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrfB);

    const missingCsrf = await setStatus(adminA, order.id, undefined, 'cancelled');
    assert.equal(missingCsrf.status, 403);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock, 3);

    const [cancelA, cancelB] = await Promise.all([
      setStatus(adminA, order.id, csrfA, 'cancelled'),
      setStatus(adminB, order.id, csrfB, 'cancelled')
    ]);
    assert.equal(cancelA.status, 302);
    assert.equal(cancelB.status, 302);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock, 5);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [order.id])).rows[0].status, 'cancelled');

    const sameStatusAgain = await setStatus(adminA, order.id, csrfA, 'cancelled');
    assert.equal(sameStatusAgain.status, 302);
    const terminalTransition = await setStatus(adminA, order.id, csrfA, 'failed');
    assert.equal(terminalTransition.status, 409);
    const invalidStatus = await setStatus(adminA, order.id, csrfA, 'unknown');
    assert.equal(invalidStatus.status, 400);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock, 5);
    const history = await pool.query('SELECT from_status,to_status,actor_type,actor_admin_id FROM order_status_history WHERE order_id=$1 ORDER BY changed_at,id', [order.id]);
    assert.equal(history.rows.length, 2);
    assert.equal(history.rows[0].to_status, 'pending');
    assert.equal(history.rows[0].actor_type, 'checkout');
    assert.equal(history.rows[1].from_status, 'pending');
    assert.equal(history.rows[1].to_status, 'cancelled');
    assert.equal(history.rows[1].actor_type, 'admin');
    assert.equal(history.rows[1].actor_admin_id, admin.id);
  } finally {
    if (order) await pool.query('DELETE FROM orders WHERE id=$1', [order.id]);
    await pool.query('DELETE FROM products WHERE id=$1', [product.id]);
    if (admin) await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
    if (secondAdmin) await pool.query('DELETE FROM admins WHERE id=$1', [secondAdmin.id]);
  }
});

test('pending failure restores inventory while paid and completed orders keep inventory consumed', async () => {
  const token = `orders-states-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const failedProduct = await createProduct('membership', `${token}-failed`, { stock: 6 });
  const paidProduct = await createProduct('membership', `${token}-paid`, { stock: 6 });
  let failedOrder;
  let paidOrder;
  let admin;

  try {
    failedOrder = await placeOrder(failedProduct.id, 2, `${token}-failed@example.test`, token);
    paidOrder = await placeOrder(paidProduct.id, 2, `${token}-paid@example.test`, token);
    admin = await createAdmin(token);
    const agent = await loginAdmin(admin);
    const dashboard = await agent.get('/admin/dashboard');
    const csrf = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf);

    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [failedProduct.id])).rows[0].stock, 4);
    const fail = await setStatus(agent, failedOrder.id, csrf, 'failed');
    assert.equal(fail.status, 302);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [failedProduct.id])).rows[0].stock, 6);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [failedOrder.id])).rows[0].status, 'failed');
    assert.equal((await setStatus(agent, failedOrder.id, csrf, 'failed')).status, 302);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [failedProduct.id])).rows[0].stock, 6);

    assert.equal((await setStatus(agent, paidOrder.id, csrf, 'paid')).status, 302);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [paidProduct.id])).rows[0].stock, 4);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [paidOrder.id])).rows[0].status, 'paid');
    assert.equal((await setStatus(agent, paidOrder.id, csrf, 'processing')).status, 302);
    assert.equal((await setStatus(agent, paidOrder.id, csrf, 'completed')).status, 302);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [paidProduct.id])).rows[0].stock, 4);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [paidOrder.id])).rows[0].status, 'completed');
    assert.equal((await setStatus(agent, paidOrder.id, csrf, 'cancelled')).status, 409);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [paidProduct.id])).rows[0].stock, 4);
  } finally {
    if (failedOrder) await pool.query('DELETE FROM orders WHERE id=$1', [failedOrder.id]);
    if (paidOrder) await pool.query('DELETE FROM orders WHERE id=$1', [paidOrder.id]);
    await pool.query('DELETE FROM products WHERE id=ANY($1::uuid[])', [[failedProduct.id, paidProduct.id]]);
    if (admin) await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
  }
});

test('checkout remains available for other categories and creates pending orders', async () => {
  const token = `orders-membership-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const product = await createProduct('membership', token, { stock: 4 });
  let order;

  try {
    order = await placeOrder(product.id, 1, `${token}@example.test`, token);
    const result = await pool.query('SELECT status, total FROM orders WHERE id=$1', [order.id]);
    assert.equal(result.rows[0].status, 'pending');
    assert.equal(Number(result.rows[0].total), 125.5);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock, 3);
  } finally {
    if (order) await pool.query('DELETE FROM orders WHERE id=$1', [order.id]);
    await pool.query('DELETE FROM products WHERE id=$1', [product.id]);
  }
});

test('repeated checkout submission returns one order and consumes stock once', async () => {
  const token = `orders-idempotency-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const product = await createProduct('membership', token, { stock: 3 });
  const agent = request.agent(app);
  const csrf = (await agent.get('/csrf-token')).body.csrfToken;
  let orderId;
  try {
    const before = Number((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock);
    await agent.post('/api/cart/add').set('X-CSRF-Token', csrf).send({ productId: product.id, quantity: 2, playerId: '123456789' }).expect(200);
    const page = await agent.get('/checkout');
    const idempotencyKey = page.text.match(/name="idempotencyKey" value="([0-9a-f-]{36})"/i)?.[1];
    assert.ok(idempotencyKey);
    const requestBody = { name: 'Idempotent Customer', email: `${token}@example.test`, phone: '+996700123456', playerId: '123456789', idempotencyKey };
    const first = await agent.post('/api/checkout').set('X-CSRF-Token', csrf).send(requestBody);
    const repeated = await agent.post('/api/checkout').set('X-CSRF-Token', csrf).send(requestBody);
    assert.equal(first.status, 201);
    assert.equal(repeated.status, 200);
    assert.equal(repeated.body.duplicate, true);
    assert.equal(repeated.body.orderNumber, first.body.orderNumber);
    const saved = await pool.query('SELECT id FROM orders WHERE checkout_idempotency_key=$1', [idempotencyKey]);
    assert.equal(saved.rows.length, 1);
    orderId = saved.rows[0].id;
    assert.equal(Number((await pool.query('SELECT stock FROM products WHERE id=$1', [product.id])).rows[0].stock), before - 2);
  } finally {
    if (orderId) await pool.query('DELETE FROM orders WHERE id=$1', [orderId]);
    await pool.query('UPDATE products SET stock=3 WHERE id=$1', [product.id]);
    await pool.query('DELETE FROM products WHERE id=$1', [product.id]);
  }
});

test('paid status remains usable while YuPay fulfillment is disabled and never accesses YuPay tables', async () => {
  const token = `orders-yupay-disabled-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const product = await createProduct('membership', token, { stock: 3 });
  const order = await placeOrder(product.id, 1, `${token}@example.test`, token);
  const admin = await createAdmin(token);
  const agent = await loginAdmin(admin);
  const dashboard = await agent.get('/admin/dashboard');
  const csrf = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  const previousFlag = process.env.YUPAY_FULFILLMENT_ENABLED;
  const previousMethod = PgYupayRepository.prototype.enqueuePaidOrderItems;
  let called = false;
  try {
    process.env.YUPAY_FULFILLMENT_ENABLED = 'false';
    PgYupayRepository.prototype.enqueuePaidOrderItems = async () => { called = true; throw new Error('must not be called while disabled'); };
    const result = await setStatus(agent, order.id, csrf, 'paid');
    assert.equal(result.status, 302);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [order.id])).rows[0].status, 'paid');
    assert.equal(called, false);
  } finally {
    PgYupayRepository.prototype.enqueuePaidOrderItems = previousMethod;
    if (previousFlag === undefined) delete process.env.YUPAY_FULFILLMENT_ENABLED;
    else process.env.YUPAY_FULFILLMENT_ENABLED = previousFlag;
    await pool.query('DELETE FROM orders WHERE id=$1', [order.id]);
    await pool.query('UPDATE products SET stock=3 WHERE id=$1', [product.id]);
    await pool.query('DELETE FROM products WHERE id=$1', [product.id]);
    await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
  }
});
