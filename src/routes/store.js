const express = require('express');
const crypto = require('node:crypto');
const pool = require('../config/database');
const router = express.Router();

async function getCategories() {
  const { rows } = await pool.query('SELECT * FROM categories WHERE is_active = TRUE ORDER BY sort_order, name');
  return rows;
}

const databaseUnavailableCodes = new Set([
  '3D000', '28000', '28P01', '42P01', '53300', '57P01',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND',
  'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN'
]);

function isDatabaseUnavailable(error) {
  return databaseUnavailableCodes.has(error?.code) || error?.code?.startsWith('08') === true;
}

async function renderHome(req, res, next) {
  try {
    const categories = await getCategories();
    const { rows: products } = await pool.query(`SELECT p.*, c.name AS category_name, c.slug AS category_slug
      FROM products p LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'active' ORDER BY p.created_at DESC LIMIT 8`);
    categories.forEach((category) => { category.name = res.locals.categoryLabel(category); });
    products.forEach((product) => { product.category_name = res.locals.categoryLabel({ slug: product.category_slug, name: product.category_name }); });
    res.render('pages/home', { title: 'FF STORE KG — Premium Gaming Store', categories, products, dbUnavailable: false });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return res.status(200).render('pages/home', {
        title: 'FF STORE KG — Premium Gaming Store',
        categories: [],
        products: [],
        dbUnavailable: true
      });
    }
    next(error);
  }
}

router.get('/', renderHome);

router.get('/category/:slug', async (req, res, next) => {
  try {
    const categoryResult = await pool.query('SELECT * FROM categories WHERE slug = $1 AND is_active = TRUE', [req.params.slug]);
    if (!categoryResult.rows.length) return res.status(404).render('pages/error', { title: 'Категория не найдена', status: 404, message: 'Такой категории нет.', locale: res.locals.locale || 'ru', t: res.locals.t });
    const category = categoryResult.rows[0];
    category.name = res.locals.categoryLabel(category);
    const sort = req.query.sort === 'price-desc' ? 'p.price DESC' : req.query.sort === 'price-asc' ? 'p.price ASC' : 'p.created_at DESC';
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const result = await pool.query(`SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id
      WHERE c.id = $1 AND p.status = 'active' AND ($2 = '' OR p.name ILIKE '%' || $2 || '%' OR p.description ILIKE '%' || $2 || '%')
      ORDER BY ${sort}`,[category.id, search]);
    const comingSoonSlugs = ['gift-cards', 'vip-club', 'tournaments', 'ff-market'];
    const section = {
      comingSoon: comingSoonSlugs.includes(category.slug),
      accounts: category.slug === 'accounts',
      membership: category.slug === 'membership',
      offers: category.slug === 'special-offers'
    };
    res.render('pages/category', { title: category.name, category, products: result.rows, search, section });
  } catch (error) { next(error); }
});

router.get('/product/:slug', async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.slug = $1`, [req.params.slug]);
    if (!rows.length) return res.status(404).render('pages/error', { title: 'Товар не найден', status: 404, message: 'Такого товара нет.', locale: res.locals.locale || 'ru', t: res.locals.t });
    rows[0].category_name = res.locals.categoryLabel({ slug: rows[0].category_slug, name: rows[0].category_name });
    res.render('pages/product', { title: rows[0].name, product: rows[0] });
  } catch (error) { next(error); }
});

router.get('/cart', (req, res) => res.render('pages/cart', { title: 'Корзина' }));
router.get('/checkout', (req, res) => {
  if (!req.session.checkoutIdempotencyKey) req.session.checkoutIdempotencyKey = crypto.randomUUID();
  res.render('pages/checkout', {
    title: 'Оформление заказа',
    playerId: req.session.playerId || '',
    checkoutIdempotencyKey: req.session.checkoutIdempotencyKey
  });
});
router.get('/order/confirmation/:number', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT order_number, status, total, currency FROM orders WHERE order_number=$1', [req.params.number]);
    if (!rows.length) return res.status(404).render('pages/error', { title: 'Заказ не найден', status: 404, message: 'Такого заказа нет.', locale: res.locals.locale || 'ru', t: res.locals.t });
    res.render('pages/order-confirmation', { title: 'Заказ принят', order: rows[0] });
  } catch (error) { next(error); }
});
router.get('/track', (req, res) => res.render('pages/track', { title: 'Отследить заказ' }));

router.renderHome = renderHome;
router.isDatabaseUnavailable = isDatabaseUnavailable;
module.exports = router;
