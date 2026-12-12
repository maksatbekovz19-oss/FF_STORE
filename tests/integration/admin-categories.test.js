'use strict';

require('./requireTestDatabase');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../../src/app');
const pool = require('../../src/config/database');

test('admins can add, edit, hide, and safely delete categories and select product status', async () => {
  const token = `admin-category-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const slug = token.toLowerCase();
  const password = crypto.randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 4);
  const adminResult = await pool.query(
    'INSERT INTO admins(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,email',
    ['Category Integration Admin', `${token}@admin.example.test`, passwordHash]
  );
  const admin = adminResult.rows[0];
  let categoryId;
  const productIds = [];
  let agent;
  let csrf;

  try {
    agent = request.agent(app);
    const loginPage = await agent.get('/admin/login');
    const loginCsrf = loginPage.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const login = await agent.post('/admin/login').type('form').send({ email: admin.email, password, _csrf: loginCsrf });
    assert.equal(login.status, 302);
    const dashboard = await agent.get('/admin/dashboard');
    csrf = dashboard.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf);

    const created = await agent.post('/admin/categories').type('form').send({
      name: `${token} Category`, slug, description: 'Test category', sortOrder: 12, _csrf: csrf
    });
    assert.equal(created.status, 302);
    categoryId = (await pool.query('SELECT id FROM categories WHERE slug=$1', [slug])).rows[0].id;

    const duplicate = await agent.post('/admin/categories').type('form').send({
      name: `${token} Duplicate`, slug, description: '', sortOrder: 13, _csrf: csrf
    });
    assert.equal(duplicate.status, 409);

    for (const status of ['active', 'inactive']) {
      const product = await agent.post('/admin/products').type('form').send({
        name: `${token} ${status} Product`, price: '42.50', stock: '3', status,
        categoryId, description: '', _csrf: csrf
      });
      assert.equal(product.status, 302);
      productIds.push((await pool.query('SELECT id FROM products WHERE category_id=$1 AND name=$2', [categoryId, `${token} ${status} Product`])).rows[0].id);
    }
    assert.deepEqual((await pool.query('SELECT status FROM products WHERE id=ANY($1::uuid[]) ORDER BY status', [productIds])).rows.map((row) => row.status), ['active', 'inactive']);

    const edited = await agent.post(`/admin/categories/${categoryId}`).type('form').send({
      name: `${token} Renamed`, description: 'Updated description', sortOrder: 2, isActive: 'false', _csrf: csrf
    });
    assert.equal(edited.status, 302);
    const category = (await pool.query('SELECT name,is_active FROM categories WHERE id=$1', [categoryId])).rows[0];
    assert.equal(category.name, `${token} Renamed`);
    assert.equal(category.is_active, false);

    const hiddenCategoryProductUpdate = await agent.post(`/admin/products/${productIds[1]}`).type('form').send({
      name: `${token} inactive Product`, price: '42.50', stock: '3', status: 'inactive', categoryId, _csrf: csrf
    });
    assert.equal(hiddenCategoryProductUpdate.status, 302);
    assert.equal((await pool.query('SELECT category_id FROM products WHERE id=$1', [productIds[1]])).rows[0].category_id, categoryId);

    const hiddenCategoryAdd = await agent.post('/api/cart/add').set('X-CSRF-Token', csrf).send({ productId: productIds[0], quantity: 1 });
    assert.equal(hiddenCategoryAdd.status, 404);
    assert.deepEqual((await agent.get('/api/cart')).body.items, []);

    const protectedDelete = await agent.post(`/admin/categories/${categoryId}/delete`).type('form').send({ _csrf: csrf });
    assert.equal(protectedDelete.status, 409);
    assert.equal((await pool.query('SELECT COUNT(*) FROM products WHERE id=ANY($1::uuid[])', [productIds])).rows[0].count, '2');

    await pool.query('DELETE FROM products WHERE id=ANY($1::uuid[])', [productIds]);
    productIds.length = 0;
    const deleted = await agent.post(`/admin/categories/${categoryId}/delete`).type('form').send({ _csrf: csrf });
    assert.equal(deleted.status, 302);
    assert.equal((await pool.query('SELECT 1 FROM categories WHERE id=$1', [categoryId])).rowCount, 0);
    categoryId = null;
  } finally {
    if (productIds.length) await pool.query('DELETE FROM products WHERE id=ANY($1::uuid[])', [productIds]);
    if (categoryId) await pool.query('DELETE FROM categories WHERE id=$1', [categoryId]);
    await pool.query('DELETE FROM admins WHERE id=$1', [admin.id]);
  }
});

process.on('beforeExit', async () => { await pool.end(); });
