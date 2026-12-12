const express = require('express');
const crypto = require('node:crypto');
const { body, validationResult } = require('express-validator');
const pool = require('../config/database');
const router = express.Router();

function validateCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token') || req.body._csrf;
  if (!supplied || supplied !== req.session.csrfToken) return res.status(403).json({ error: 'Проверка CSRF не пройдена.' });
  next();
}

function rotateCheckoutIdempotencyKey(req) {
  req.session.checkoutIdempotencyKey = crypto.randomUUID();
}

router.post('/cart/add', validateCsrf, [body('productId').isUUID(), body('quantity').optional().isInt({ min: 1, max: 99 }), body('playerId').optional({ checkFalsy: true }).matches(/^\d{5,12}$/)], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Некорректные данные.', errors: errors.array() });
  const quantity = Number(req.body.quantity || 1);
  const { rows } = await pool.query(`SELECT p.id, p.name, p.slug, p.price, p.status, p.stock,
      p.diamond_amount, c.slug AS category_slug, c.is_active AS category_active
    FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, [req.body.productId]);
  const product = rows[0];
  if (!product || product.status !== 'active' || !product.category_active || product.stock < quantity) return res.status(404).json({ error: 'Товар отсутствует или закончился.' });
  if (product.category_slug === 'free-fire-diamonds' && (!Number.isInteger(product.diamond_amount) || product.diamond_amount < 1)) {
    return res.status(400).json({ error: 'Количество алмазов для этого товара не задано.' });
  }
  if (req.body.playerId) req.session.playerId = req.body.playerId;
  req.session.cart = req.session.cart || [];
  const existing = req.session.cart.find((item) => item.productId === product.id);
  if (existing) existing.quantity = Math.min(existing.quantity + quantity, product.stock, 99);
  else req.session.cart.push({ productId: product.id, name: product.name, slug: product.slug, price: Number(product.price), quantity });
  rotateCheckoutIdempotencyKey(req);
  await new Promise((resolve) => req.session.save(resolve));
  res.json({ cartCount: req.session.cart.reduce((sum, item) => sum + item.quantity, 0) });
});

router.get('/cart', async (req, res, next) => {
  try {
    const cart = req.session.cart || [];
    if (!cart.length) return res.json({ items: [], total: 0 });
    const { rows } = await pool.query(`SELECT p.id, p.name, p.slug, p.price, p.diamond_amount, c.slug AS category_slug
      FROM products p JOIN categories c ON c.id=p.category_id
      WHERE p.id=ANY($1::uuid[]) AND p.status='active' AND c.is_active=TRUE`, [cart.map((item) => item.productId)]);
    const items = cart.flatMap((entry) => {
      const product = rows.find((row) => row.id === entry.productId);
      const isUnconfiguredDiamond = product?.category_slug === 'free-fire-diamonds'
        && (!Number.isInteger(product.diamond_amount) || product.diamond_amount < 1);
      return product && !isUnconfiguredDiamond ? [{ productId: product.id, name: product.name, slug: product.slug, price: Number(product.price), quantity: entry.quantity }] : [];
    });
    const totalCents = items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);
    res.json({ items, total: totalCents / 100 });
  } catch (error) { next(error); }
});

router.post('/cart/update', validateCsrf, [body('productId').isUUID(), body('quantity').isInt({ min: 1, max: 99 })], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Некорректные данные.' });
  const cart = req.session.cart || [];
  const item = cart.find((entry) => entry.productId === req.body.productId);
  if (!item) return res.status(404).json({ error: 'Товар корзинадан табылган жок.' });
  const { rows } = await pool.query(`SELECT p.stock, p.status, p.diamond_amount, c.slug AS category_slug, c.is_active AS category_active
    FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=$1`, [item.productId]);
  if (!rows.length || rows[0].status !== 'active' || !rows[0].category_active || Number(req.body.quantity) > rows[0].stock) return res.status(400).json({ error: 'Товардын калдыгы жетишсиз.' });
  if (rows[0].category_slug === 'free-fire-diamonds'
    && (!Number.isInteger(rows[0].diamond_amount) || rows[0].diamond_amount < 1)) {
    return res.status(400).json({ error: 'Количество алмазов для этого товара не задано.' });
  }
  item.quantity = Number(req.body.quantity);
  rotateCheckoutIdempotencyKey(req);
  await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  res.json({ cartCount: cart.reduce((sum, entry) => sum + entry.quantity, 0) });
});

router.post('/cart/remove', validateCsrf, [body('productId').isUUID()], async (req, res) => {
  if (!validationResult(req).isEmpty()) return res.status(400).json({ error: 'Некорректные данные.' });
  req.session.cart = (req.session.cart || []).filter((item) => item.productId !== req.body.productId);
  rotateCheckoutIdempotencyKey(req);
  await new Promise((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  res.json({ cartCount: req.session.cart.reduce((sum, item) => sum + item.quantity, 0) });
});

router.post('/checkout', validateCsrf, [
  body('name').trim().isLength({ min: 2, max: 120 }),
  body('email').trim().isEmail().normalizeEmail(),
  body('phone').trim().isLength({ min: 7, max: 32 }),
  body('playerId').trim().matches(/^\d{5,12}$/),
  body('idempotencyKey').isUUID()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Проверьте форму.', errors: errors.array() });
  const idempotencyKey = req.body.idempotencyKey;
  if (!req.session.checkoutIdempotencyKey || idempotencyKey !== req.session.checkoutIdempotencyKey) {
    return res.status(409).json({ error: 'Форма оформления устарела. Обновите страницу и попробуйте снова.' });
  }

  const respondWithExistingOrder = async () => {
    const { rows } = await pool.query(
      'SELECT order_number,total FROM orders WHERE checkout_idempotency_key=$1', [idempotencyKey]
    );
    if (!rows[0]) return false;
    req.session.cart = [];
    req.session.playerId = null;
    res.status(200).json({ orderNumber: rows[0].order_number, total: Number(rows[0].total), duplicate: true });
    return true;
  };

  if (await respondWithExistingOrder()) return;
  const cart = req.session.cart || [];
  if (!cart.length) return res.status(400).json({ error: 'Корзина пуста.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ids = cart.map((item) => item.productId);
    const products = await client.query(`SELECT p.id, p.name, p.price, p.stock, p.status,
        p.diamond_amount, c.slug AS category_slug, c.is_active AS category_active
      FROM products p JOIN categories c ON c.id=p.category_id
      WHERE p.id = ANY($1::uuid[]) ORDER BY p.id FOR UPDATE OF p`, [ids]);
    const concurrentDuplicate = await client.query(
      'SELECT order_number,total FROM orders WHERE checkout_idempotency_key=$1', [idempotencyKey]
    );
    if (concurrentDuplicate.rows[0]) {
      await client.query('COMMIT');
      req.session.cart = [];
      req.session.playerId = null;
      return res.status(200).json({ orderNumber: concurrentDuplicate.rows[0].order_number, total: Number(concurrentDuplicate.rows[0].total), duplicate: true });
    }
    if (products.rows.length !== cart.length) throw Object.assign(new Error('Товар не найден.'), { status: 400 });
    let subtotalCents = 0;
    const items = [];
    for (const cartItem of cart) {
      const product = products.rows.find((row) => row.id === cartItem.productId);
      if (!product || product.status !== 'active' || !product.category_active || product.stock < cartItem.quantity) throw Object.assign(new Error('Статус или остаток товара изменился.'), { status: 400 });
      if (product.category_slug === 'free-fire-diamonds'
        && (!Number.isInteger(product.diamond_amount) || product.diamond_amount < 1)) {
        throw Object.assign(new Error('Количество алмазов для этого товара не задано.'), { status: 400 });
      }
      const unitPrice = Number(product.price);
      const lineTotalCents = Math.round(unitPrice * 100) * cartItem.quantity;
      subtotalCents += lineTotalCents;
      const lineTotal = lineTotalCents / 100;
      items.push({ productId: product.id, productName: product.name, unitPrice, quantity: cartItem.quantity, lineTotal });
      await client.query('UPDATE products SET stock=stock-$1, updated_at=NOW() WHERE id=$2', [cartItem.quantity, product.id]);
    }
    const orderNumber = `FF${require('crypto').randomBytes(7).toString('hex').toUpperCase()}`;
    const playerId = req.body.playerId || req.session.playerId || null;
    const order = await client.query(`INSERT INTO orders (order_number, customer_name, customer_email, customer_phone, player_id, status, subtotal, total, checkout_idempotency_key)
      VALUES ($1,$2,$3,$4,$5,'pending',$6,$6,$7) RETURNING *`, [orderNumber, req.body.name, req.body.email, req.body.phone, playerId, (subtotalCents / 100).toFixed(2), idempotencyKey]);
    for (const item of items) {
      await client.query(`INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total)
        VALUES ($1,$2,$3,$4,$5,$6)`, [order.rows[0].id, item.productId, item.productName, item.unitPrice, item.quantity, item.lineTotal]);
    }
    await client.query(
      `INSERT INTO order_status_history(order_id,from_status,to_status,actor_type)
       VALUES ($1,NULL,'pending','checkout')`, [order.rows[0].id]
    );
    await client.query('COMMIT');
    req.session.cart = [];
    req.session.playerId = null;
    res.status(201).json({ orderNumber, total: subtotalCents / 100 });
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    if (error.code === '23505' && error.constraint === 'idx_orders_checkout_idempotency_key') {
      try { if (await respondWithExistingOrder()) return; } catch (_) {}
    }
    res.status(error.status || 500).json({ error: error.status ? error.message : 'Заказ создать не удалось.' });
  } finally { client.release(); }
});

router.get('/orders/:number', async (req, res) => {
  const { rows } = await pool.query(`SELECT o.*, COALESCE(json_agg(json_build_object('name', oi.product_name, 'quantity', oi.quantity, 'unitPrice', oi.unit_price, 'lineTotal', oi.line_total)) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
    FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id WHERE o.order_number = $1 GROUP BY o.id`, [req.params.number]);
  if (!rows.length) return res.status(404).json({ error: 'Заказ не найден.' });
  const order = rows[0];
  res.json({ order_number: order.order_number, status: order.status, total: order.total, currency: order.currency, items: order.items });
});

module.exports = router;
