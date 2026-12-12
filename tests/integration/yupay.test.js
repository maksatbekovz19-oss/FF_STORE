'use strict';

require('./requireTestDatabase');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const { PgYupayRepository } = require('../../src/services/yupayRepository');
const { YupayClient } = require('../../src/services/yupayClient');

process.on('beforeExit', async () => { await pool.end(); });

async function createFixture(token, suffix = '') {
  const category = await pool.query("SELECT id FROM categories WHERE slug='free-fire-diamonds'");
  assert.ok(category.rows[0], 'Test database migration must install Free Fire Diamonds category.');
  const products = [];
  for (let index = 0; index < 2; index += 1) {
    const product = await pool.query(
      `INSERT INTO products(category_id,name,slug,price,stock,status,diamond_amount)
       VALUES($1,$2,$3,10,5,'active',$4) RETURNING id`,
      [category.rows[0].id, `${token} ${suffix} product ${index}`, `${token}-${suffix || 'main'}-${index}`, (index + 1) * 100]
    );
    products.push(product.rows[0].id);
  }
  await pool.query(
    `INSERT INTO yupay_product_mappings(product_id,brand_slug,sku_id,expected_price_usd,fulfillment_template,is_active)
     VALUES($1,'free-fire',$3,0.5000,'{}'::jsonb,TRUE),($2,'free-fire',$4,0.7500,'{}'::jsonb,TRUE)`,
    [products[0], products[1], `${token}-sku-a`, `${token}-sku-b`]
  );
  const order = await pool.query(
    `INSERT INTO orders(order_number,customer_name,customer_email,customer_phone,player_id,status,subtotal,total)
     VALUES($1,$2,$3,'+996700000000','123456789','pending',30,30) RETURNING id`,
    [`FFYU${crypto.randomBytes(7).toString('hex')}`, token, `${token}@example.test`]
  );
  await pool.query(
    `INSERT INTO order_items(order_id,product_id,product_name,unit_price,quantity,line_total)
     VALUES($1,$2,$3,10,2,20),($1,$4,$5,10,1,10)`,
    [order.rows[0].id, products[0], `${token} item A`, products[1], `${token} item B`]
  );
  return { orderId: order.rows[0].id, products };
}

async function createAdmin(token) {
  const password = crypto.randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 4);
  const result = await pool.query(
    'INSERT INTO admins(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,email',
    ['YuPay Integration Test', `${token}@admin.example.test`, passwordHash]
  );
  return { ...result.rows[0], password };
}

async function loginAdmin(credentials) {
  const agent = request.agent(app);
  const page = await agent.get('/admin/login');
  const csrf = page.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(csrf);
  const result = await agent.post('/admin/login').type('form').send({ email: credentials.email, password: credentials.password, _csrf: csrf });
  assert.equal(result.status, 302);
  const dashboard = await agent.get('/admin/dashboard');
  const token = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(token);
  return { agent, csrf: token };
}

async function cleanupFixture(fixture) {
  if (!fixture) return;
  await pool.query('DELETE FROM yupay_outbox WHERE fulfillment_id IN (SELECT id FROM yupay_fulfillments WHERE order_id=$1)', [fixture.orderId]);
  await pool.query('DELETE FROM yupay_fulfillments WHERE order_id=$1', [fixture.orderId]);
  await pool.query('DELETE FROM orders WHERE id=$1', [fixture.orderId]);
  if (fixture.products?.length) await pool.query('DELETE FROM products WHERE id=ANY($1::uuid[])', [fixture.products]);
}

test('paid status atomically queues each mapped item once; unpaid and failed transactions queue nothing', async () => {
  const token = `yupay-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  let fixture;
  let rollbackFixture;
  let admin;
  let triggerInstalled = false;
  const originalFulfillmentEnabled = process.env.YUPAY_FULFILLMENT_ENABLED;
  try {
    process.env.YUPAY_FULFILLMENT_ENABLED = 'true';
    fixture = await createFixture(token);
    const repository = new PgYupayRepository(pool);
    assert.deepEqual(await repository.enqueuePaidOrder(fixture.orderId), []);
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_fulfillments WHERE order_id=$1', [fixture.orderId])).rows[0].count), 0);

    admin = await createAdmin(token);
    const { agent, csrf } = await loginAdmin(admin);
    const changeStatus = () => agent.post(`/admin/orders/${fixture.orderId}/status`).type('form').send({ status: 'paid', _csrf: csrf });
    assert.equal((await changeStatus()).status, 302);
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_fulfillments WHERE order_id=$1', [fixture.orderId])).rows[0].count), 2);
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_outbox WHERE fulfillment_id IN (SELECT id FROM yupay_fulfillments WHERE order_id=$1)', [fixture.orderId])).rows[0].count), 2);
    const bodies = await pool.query('SELECT request_body FROM yupay_fulfillments WHERE order_id=$1 ORDER BY merchant_order_id', [fixture.orderId]);
    assert.deepEqual(bodies.rows.map((row) => row.request_body.quantity).sort(), [1, 2]);
    assert.ok(bodies.rows.every((row) => row.request_body.fulfillment_data.player_id === '123456789'));

    // A repeated paid status is idempotent and cannot create extra rows.
    assert.equal((await changeStatus()).status, 302);
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_fulfillments WHERE order_id=$1', [fixture.orderId])).rows[0].count), 2);

    // Force an outbox insert failure and prove the status, fulfillment rows and
    // outbox rows all roll back as one transaction.
    rollbackFixture = await createFixture(`${token}-rollback`, 'rollback');
    await pool.query(`CREATE OR REPLACE FUNCTION public.fail_yupay_outbox_test() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced rollback test'; END $$`);
    await pool.query('CREATE TRIGGER fail_yupay_outbox_test BEFORE INSERT ON yupay_outbox FOR EACH ROW EXECUTE FUNCTION public.fail_yupay_outbox_test()');
    triggerInstalled = true;
    const rollbackResult = await agent.post(`/admin/orders/${rollbackFixture.orderId}/status`).type('form').send({ status: 'paid', _csrf: csrf });
    assert.equal(rollbackResult.status, 500);
    assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1', [rollbackFixture.orderId])).rows[0].status, 'pending');
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_fulfillments WHERE order_id=$1', [rollbackFixture.orderId])).rows[0].count), 0);
    assert.equal(Number((await pool.query('SELECT COUNT(*) AS count FROM yupay_outbox WHERE fulfillment_id IN (SELECT id FROM yupay_fulfillments WHERE order_id=$1)', [rollbackFixture.orderId])).rows[0].count), 0);
  } finally {
    if (originalFulfillmentEnabled === undefined) delete process.env.YUPAY_FULFILLMENT_ENABLED;
    else process.env.YUPAY_FULFILLMENT_ENABLED = originalFulfillmentEnabled;
    if (triggerInstalled) {
      await pool.query('DROP TRIGGER IF EXISTS fail_yupay_outbox_test ON yupay_outbox');
      await pool.query('DROP FUNCTION IF EXISTS public.fail_yupay_outbox_test()');
    }
    await cleanupFixture(rollbackFixture);
    await cleanupFixture(fixture);
    if (admin) await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
  }
});

test('fulfillment rejects an order item belonging to a different order', async () => {
  const token = `yupay-cross-order-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  let first;
  let second;
  try {
    first = await createFixture(token, 'first');
    second = await createFixture(`${token}-other`, 'second');
    const item = await pool.query('SELECT id FROM order_items WHERE order_id=$1 ORDER BY id LIMIT 1', [second.orderId]);
    assert.ok(item.rows[0]);

    await assert.rejects(
      pool.query(
        `INSERT INTO yupay_fulfillments
          (id, order_id, order_item_id, merchant_order_id, sku_id, expected_price, request_body, status)
         VALUES ($1,$2,$3,$4,'sku-cross-order',0,'{}'::jsonb,'queued')`,
        [crypto.randomUUID(), first.orderId, item.rows[0].id, `cross-${crypto.randomUUID()}`]
      ),
      (error) => error.code === '23503'
    );
  } finally {
    await cleanupFixture(second);
    await cleanupFixture(first);
  }
});

test('admin catalog route requires session and CSRF, rate-limits calls, and never exposes the API key', async () => {
  const token = `yupay-catalog-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  let admin;
  let originalGetCatalog;
  const originalApiKey = process.env.YUPAY_API_KEY;
  const testOnlyKey = 'test-only-yupay-key-never-use-live';
  let catalogCalls = 0;
  try {
    admin = await createAdmin(token);
    const anonymous = await request(app).get('/admin/yupay/catalog');
    assert.equal(anonymous.status, 302);
    assert.equal(anonymous.headers.location, '/admin/login');

    const { agent, csrf } = await loginAdmin(admin);
    originalGetCatalog = YupayClient.prototype.getCatalog;
    YupayClient.prototype.getCatalog = async () => {
      catalogCalls += 1;
      return { brands: [] };
    };
    process.env.YUPAY_API_KEY = testOnlyKey;

    const noCsrf = await agent.get('/admin/yupay/catalog');
    assert.equal(noCsrf.status, 403);
    assert.equal(catalogCalls, 0);

    for (let index = 0; index < 3; index += 1) {
      const response = await agent.get('/admin/yupay/catalog').set('x-csrf-token', csrf);
      assert.equal(response.status, 200);
      assert.match(response.headers['cache-control'], /no-store/);
      assert.equal(response.body.mapping_written, false);
      assert.equal(response.text.includes(testOnlyKey), false);
    }
    const limited = await agent.get('/admin/yupay/catalog').set('x-csrf-token', csrf);
    assert.equal(limited.status, 429);
    assert.equal(catalogCalls, 3);
  } finally {
    if (originalGetCatalog) YupayClient.prototype.getCatalog = originalGetCatalog;
    if (originalApiKey === undefined) delete process.env.YUPAY_API_KEY;
    else process.env.YUPAY_API_KEY = originalApiKey;
    if (admin) await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
  }
});
