const test = require('node:test');
require('./requireTestDatabase');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/database');

test('diamonds catalog displays amount, price, and selection state; admin requires amount only for diamonds', async () => {
  const categoryRows = await pool.query("SELECT id, slug FROM categories WHERE slug IN ('free-fire-diamonds','membership')");
  const diamondCategory = categoryRows.rows.find((category) => category.slug === 'free-fire-diamonds');
  const membershipCategory = categoryRows.rows.find((category) => category.slug === 'membership');
  assert.ok(diamondCategory);
  assert.ok(membershipCategory);

  const token = `diamond-admin-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `${token}@example.test`;
  const password = 'local-test-password-123';
  const productNames = [`${token} Diamond`, `${token} Membership`];
  const catalogProductName = `${token} catalog 100 Diamond`;
  const catalogProductSlug = `${token}-catalog-100-diamond`;
  let adminId;

  try {
    await pool.query(
      `INSERT INTO products(category_id,name,slug,description,price,status,stock,diamond_amount)
       VALUES($1,$2,$3,'100 diamond integration fixture',165,'active',4,100)`,
      [diamondCategory.id, catalogProductName, catalogProductSlug]
    );

    const catalog = await request(app).get('/category/free-fire-diamonds?lang=en');
    assert.equal(catalog.status, 200);
    assert.match(catalog.text, /data-diamond-amount="100"/);
    assert.match(catalog.text, /aria-pressed="true"/);
    assert.match(catalog.text, /165/);
    assert.match(catalog.text, /In stock:/);
    assert.match(catalog.text, /\/css\/diamonds\.css/);
    assert.match(catalog.text, /\/js\/diamond-catalog\.js/);

    const passwordHash = await bcrypt.hash(password, 4);
    const adminResult = await pool.query(
      'INSERT INTO admins(name,email,password_hash) VALUES($1,$2,$3) RETURNING id',
      ['Local Integration Admin', email, passwordHash]
    );
    adminId = adminResult.rows[0].id;

    const agent = request.agent(app);
    const loginPage = await agent.get('/admin/login');
    const loginCsrf = loginPage.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(loginCsrf);
    const login = await agent.post('/admin/login').type('form').send({ email, password, _csrf: loginCsrf });
    assert.equal(login.status, 302);

    const dashboard = await agent.get('/admin/dashboard');
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.text, /data-diamond-amount-field/);
    assert.match(dashboard.text, /name="diamondAmount"/);
    const csrf = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf);

    const diamondBase = {
      name: productNames[0], price: '165.50', stock: '4', categoryId: diamondCategory.id
    };
    const missingAmount = await agent.post('/admin/products').type('form').send({ ...diamondBase, _csrf: csrf });
    assert.equal(missingAmount.status, 400);

    const createDiamond = await agent.post('/admin/products').type('form').send({ ...diamondBase, diamondAmount: '520', _csrf: csrf });
    assert.equal(createDiamond.status, 302);
    const diamondProduct = await pool.query('SELECT id, slug, diamond_amount FROM products WHERE name=$1', [productNames[0]]);
    assert.equal(diamondProduct.rows.length, 1);
    assert.equal(diamondProduct.rows[0].diamond_amount, 520);

    const updateWithoutAmount = await agent.post(`/admin/products/${diamondProduct.rows[0].id}`).type('form').send({
      ...diamondBase, status: 'active', _csrf: csrf
    });
    assert.equal(updateWithoutAmount.status, 400);

    const updateDiamond = await agent.post(`/admin/products/${diamondProduct.rows[0].id}`).type('form').send({
      ...diamondBase, diamondAmount: '1000', status: 'active', _csrf: csrf
    });
    assert.equal(updateDiamond.status, 302);
    const updatedDiamond = await pool.query('SELECT diamond_amount FROM products WHERE id=$1', [diamondProduct.rows[0].id]);
    assert.equal(updatedDiamond.rows[0].diamond_amount, 1000);

    const createOtherCategory = await agent.post('/admin/products').type('form').send({
      name: productNames[1], price: '200', stock: '2', categoryId: membershipCategory.id, _csrf: csrf
    });
    assert.equal(createOtherCategory.status, 302);
    const otherProduct = await pool.query('SELECT id, diamond_amount FROM products WHERE name=$1', [productNames[1]]);
    assert.equal(otherProduct.rows.length, 1);
    assert.equal(otherProduct.rows[0].diamond_amount, null);
  } finally {
    await pool.query('DELETE FROM products WHERE name=ANY($1::text[])', [productNames]);
    await pool.query('DELETE FROM products WHERE slug=$1', [catalogProductSlug]);
    if (adminId) await pool.query('DELETE FROM admins WHERE id=$1', [adminId]);
  }
});

test('migration 005 backfills KG, RU, and EN name formats and is safe to rerun', async () => {
  const category = await pool.query("SELECT id FROM categories WHERE slug='free-fire-diamonds'");
  assert.ok(category.rows[0]);

  const token = `backfill-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const fixtures = [
    { name: 'Кыргызча 100 Алмаз', amount: 100 },
    { name: 'Кыргызча 310 алмаздар', amount: 310 },
    { name: 'РУССКИЙ 100 АЛМАЗОВ', amount: 100 },
    { name: '520 Diamonds', amount: 520 },
    { name: '1060 diamond', amount: 1060 },
    { name: 'Пакет неизвестного размера', amount: null }
  ];
  const slugs = fixtures.map((_, index) => `${token}-${index}`);

  try {
    for (const [index, fixture] of fixtures.entries()) {
      await pool.query(
        `INSERT INTO products(category_id,name,slug,price,stock,diamond_amount)
         VALUES($1,$2,$3,10,1,NULL)`,
        [category.rows[0].id, fixture.name, slugs[index]]
      );
    }

    const migrationSql = fs.readFileSync(
      path.join(__dirname, '../../database/migrations/005_add_product_diamond_amount.sql'),
      'utf8'
    );
    await pool.query(migrationSql);
    await pool.query(migrationSql);

    const result = await pool.query(
      'SELECT slug, diamond_amount FROM products WHERE slug=ANY($1::text[])',
      [slugs]
    );
    const amountsBySlug = new Map(result.rows.map((row) => [row.slug, row.diamond_amount]));
    fixtures.forEach((fixture, index) => assert.equal(amountsBySlug.get(slugs[index]), fixture.amount, fixture.name));
  } finally {
    await pool.query('DELETE FROM products WHERE slug=ANY($1::text[])', [slugs]);
  }
});

test('unconfigured Diamonds cannot enter cart or checkout while configured and other-category products still work', async () => {
  const categories = await pool.query("SELECT id, slug FROM categories WHERE slug IN ('free-fire-diamonds','membership')");
  const diamonds = categories.rows.find((category) => category.slug === 'free-fire-diamonds');
  const membership = categories.rows.find((category) => category.slug === 'membership');
  assert.ok(diamonds);
  assert.ok(membership);

  const token = `diamond-guard-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const fixtures = [
    { name: `${token} NULL Diamonds`, slug: `${token}-null`, categoryId: diamonds.id, amount: null },
    { name: `${token} Configured Diamonds`, slug: `${token}-configured`, categoryId: diamonds.id, amount: 310 },
    { name: `${token} Membership`, slug: `${token}-membership`, categoryId: membership.id, amount: null }
  ];
  let products = [];
  const createdOrderNumbers = [];

  try {
    for (const fixture of fixtures) {
      const result = await pool.query(
        `INSERT INTO products(category_id,name,slug,price,stock,diamond_amount)
         VALUES($1,$2,$3,125,5,$4) RETURNING id, stock`,
        [fixture.categoryId, fixture.name, fixture.slug, fixture.amount]
      );
      products.push({ ...fixture, id: result.rows[0].id, stock: result.rows[0].stock });
    }

    const nullProduct = products[0];
    const configuredDiamond = products[1];
    const membershipProduct = products[2];
    const categoryPage = await request(app).get('/category/free-fire-diamonds?lang=en');
    assert.equal(categoryPage.status, 200);
    assert.match(categoryPage.text, new RegExp(`data-name="${nullProduct.name}"[^>]*data-diamond-amount=""[^>]*aria-pressed="false"[^>]*disabled`));

    const agent = request.agent(app);
    const tokenResponse = await agent.get('/csrf-token');
    const csrf = tokenResponse.body.csrfToken;

    const rejectedAdd = await agent.post('/api/cart/add')
      .set('X-CSRF-Token', csrf)
      .send({ productId: nullProduct.id, quantity: 1, playerId: '123456789' });
    assert.equal(rejectedAdd.status, 400);
    assert.deepEqual((await agent.get('/api/cart')).body.items, []);

    const addConfigured = await agent.post('/api/cart/add')
      .set('X-CSRF-Token', csrf)
      .send({ productId: configuredDiamond.id, quantity: 1, playerId: '123456789' });
    assert.equal(addConfigured.status, 200);
    assert.equal((await agent.get('/api/cart')).body.items[0].productId, configuredDiamond.id);

    // Simulate an old session cart whose package became unconfigured after it was added.
    await pool.query('UPDATE products SET diamond_amount=NULL WHERE id=$1', [configuredDiamond.id]);
    const rejectedUpdate = await agent.post('/api/cart/update')
      .set('X-CSRF-Token', csrf)
      .send({ productId: configuredDiamond.id, quantity: 1 });
    assert.equal(rejectedUpdate.status, 400);

    const rejectedCheckout = await agent.post('/api/checkout')
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Test Customer', email: `${token}@example.test`, phone: '+996700000000', playerId: '123456789' });
    assert.equal(rejectedCheckout.status, 400);
    assert.equal((await pool.query('SELECT stock FROM products WHERE id=$1', [configuredDiamond.id])).rows[0].stock, configuredDiamond.stock);
    assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM orders WHERE customer_email=$1', [`${token}@example.test`])).rows[0].count, 0);

    await pool.query('UPDATE products SET diamond_amount=310 WHERE id=$1', [configuredDiamond.id]);
    const checkoutPage = await agent.get('/checkout');
    const idempotencyKey = checkoutPage.text.match(/name="idempotencyKey" value="([0-9a-f-]{36})"/i)?.[1];
    assert.ok(idempotencyKey);
    const validDiamondCheckout = await agent.post('/api/checkout')
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Test Customer', email: `${token}@example.test`, phone: '+996700000000', playerId: '123456789', idempotencyKey });
    assert.equal(validDiamondCheckout.status, 201);
    createdOrderNumbers.push(validDiamondCheckout.body.orderNumber);
    assert.equal(validDiamondCheckout.body.total, 125);

    const otherAgent = request.agent(app);
    const otherCsrf = (await otherAgent.get('/csrf-token')).body.csrfToken;
    const addOther = await otherAgent.post('/api/cart/add')
      .set('X-CSRF-Token', otherCsrf)
      .send({ productId: membershipProduct.id, quantity: 1 });
    assert.equal(addOther.status, 200);
    const otherCheckoutPage = await otherAgent.get('/checkout');
    const otherIdempotencyKey = otherCheckoutPage.text.match(/name="idempotencyKey" value="([0-9a-f-]{36})"/i)?.[1];
    assert.ok(otherIdempotencyKey);
    const otherCheckout = await otherAgent.post('/api/checkout')
      .set('X-CSRF-Token', otherCsrf)
      .send({ name: 'Test Customer', email: `${token}-other@example.test`, phone: '+996700000000', playerId: '123456789', idempotencyKey: otherIdempotencyKey });
    assert.equal(otherCheckout.status, 201);
    createdOrderNumbers.push(otherCheckout.body.orderNumber);
  } finally {
    if (createdOrderNumbers.length) await pool.query('DELETE FROM orders WHERE order_number=ANY($1::text[])', [createdOrderNumbers]);
    if (products.length) {
      await pool.query('UPDATE products SET stock=5, diamond_amount=$1 WHERE id=$2', [fixtures[1].amount, products[1]?.id]);
      await pool.query('DELETE FROM products WHERE id=ANY($1::uuid[])', [products.map((product) => product.id)]);
    }
  }
});
