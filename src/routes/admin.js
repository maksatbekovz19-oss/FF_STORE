const express = require('express');
const bcrypt = require('bcrypt');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const pool = require('../config/database');
const requireAdmin = require('../middleware/adminAuth');
const { resolveDiamondAmount, diamondAmountErrorText } = require('../services/productValidation');
const router = express.Router();

function validateCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token') || req.body._csrf;
  if (!supplied || supplied !== req.session.csrfToken) return res.status(403).render('pages/error', { title: 'Ошибка проверки', status: 403, message: 'CSRF текшерүүсү өтпөдү.' });
  next();
}

router.get('/login', (req, res) => res.render('admin/login', { title: 'Админ кирүү' }));
router.post('/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false }), validateCsrf,
  [body('email').trim().isEmail().normalizeEmail(), body('password').isLength({ min: 8, max: 128 })], async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).render('admin/login', { title: 'Админ кирүү', error: 'Неверный email или пароль.' });
    try {
      const email = String(req.body.email).trim().toLowerCase();
      const { rows } = await pool.query('SELECT * FROM admins WHERE lower(trim(email)) = $1', [email]);
      if (!rows.length || !(await bcrypt.compare(req.body.password, rows[0].password_hash))) return res.status(401).render('admin/login', { title: 'Админ кирүү', error: 'Не удалось войти.' });
      req.session.admin = { id: rows[0].id, name: rows[0].name, email: rows[0].email };
      res.redirect('/admin/dashboard');
    } catch (error) { res.status(503).render('admin/login', { title: 'Админ кирүү', error: 'База данных недоступна.' }); }
  });

router.post('/logout', validateCsrf, (req, res) => { req.session.admin = null; res.redirect('/admin/login'); });
router.use(requireAdmin);

router.get('/', (req, res) => res.redirect('/admin/dashboard'));

router.get('/dashboard', async (req, res) => {
  try {
    const [stats, orders, products, categories] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS total_orders,
        COALESCE(SUM(total) FILTER (WHERE status='paid'),0)::numeric AS paid_total,
        COUNT(*) FILTER (WHERE status='pending')::int AS pending_orders,
        COUNT(*) FILTER (WHERE status='paid')::int AS paid_orders,
        COUNT(*) FILTER (WHERE status='processing')::int AS processing_orders,
        COUNT(*) FILTER (WHERE status='completed')::int AS completed_orders,
        COUNT(*) FILTER (WHERE status='cancelled')::int AS cancelled_orders,
        COUNT(*) FILTER (WHERE status='failed')::int AS failed_orders FROM orders`),
      pool.query('SELECT id, order_number, customer_name, player_id, status, total, created_at FROM orders ORDER BY created_at DESC LIMIT 20'),
      pool.query('SELECT id, category_id, name, slug, price, status, stock, diamond_amount FROM products ORDER BY created_at DESC LIMIT 20'),
      pool.query("SELECT id,name,slug FROM categories WHERE is_active=TRUE AND slug IN ('free-fire-diamonds','membership','accounts','special-offers') ORDER BY sort_order,name")
    ]);
    res.render('admin/dashboard', { title: 'Админ Dashboard', stats: stats.rows[0], orders: orders.rows, products: products.rows, categories: categories.rows });
  } catch (error) { res.status(503).render('pages/error', { title: 'База данных недоступна', status: 503, message: 'Проверьте конфигурацию подключения PostgreSQL.' }); }
});

router.post('/orders/:id/status', validateCsrf,
  [body('status').isIn(['pending','paid','processing','completed','cancelled','failed'])], async (req, res) => {
    const errors=validationResult(req); if(!errors.isEmpty()) return res.status(400).json({error:'Некорректный статус.'});
    try {
      const result = await pool.query('UPDATE orders SET status=$1, updated_at=NOW() WHERE id=$2',[req.body.status,req.params.id]);
      if (result.rowCount !== 1) return res.status(404).json({error:'Заказ табылган жок.'});
      res.redirect('/admin/dashboard');
    } catch (error) {
      console.error('Order status update failed', error);
      res.status(500).json({error:'Статус жаңыртылбай калды.'});
    }
  });

router.post('/products/:id', validateCsrf,
  [body('name').trim().isLength({min:2,max:180}), body('price').isFloat({min:0}), body('stock').isInt({min:0}), body('status').isIn(['active','draft','out_of_stock']), body('categoryId').isUUID(), body('diamondAmount').optional({checkFalsy:true}).isInt({min:1,max:2147483647})], async (req,res)=>{
    const errors=validationResult(req); if(!errors.isEmpty()) return res.status(400).json({error:'Товар маалыматтары туура эмес.'});
    try {
      const categoryResult = await pool.query("SELECT id, slug FROM categories WHERE id=$1 AND is_active=TRUE", [req.body.categoryId]);
      if (!categoryResult.rows.length) return res.status(400).json({error:'Тандалган категория табылган жок.'});
      const diamondAmount = resolveDiamondAmount(categoryResult.rows[0].slug, req.body.diamondAmount);
      if (!diamondAmount.valid) return res.status(400).json({error: diamondAmountErrorText(req.session.locale || 'ru', diamondAmount.error)});
      const result=await pool.query(`UPDATE products SET name=$1, category_id=$2, price=$3, stock=$4, status=$5, diamond_amount=$6, updated_at=NOW() WHERE id=$7`,[req.body.name,req.body.categoryId,req.body.price,req.body.stock,req.body.status,diamondAmount.amount,req.params.id]);
      if(result.rowCount!==1) return res.status(404).json({error:'Товар табылган жок.'});
      res.redirect('/admin/dashboard');
    } catch(error) {
      console.error('Product update failed', error);
      res.status(500).json({error:'Товар жаңыртылбай калды.'});
    }
  });

router.post('/products/:id/status', validateCsrf,
  [body('status').isIn(['active','draft','out_of_stock'])], async (req,res)=>{
    const errors=validationResult(req); if(!errors.isEmpty()) return res.status(400).json({error:'Товардын статусу туура эмес.'});
    const result=await pool.query('UPDATE products SET status=$1, updated_at=NOW() WHERE id=$2',[req.body.status,req.params.id]);
    if(result.rowCount!==1) return res.status(404).json({error:'Товар табылган жок.'});
    res.redirect('/admin/dashboard');
  });

router.post('/products/:id/delete', validateCsrf, async (req,res)=>{
    const result=await pool.query('DELETE FROM products WHERE id=$1',[req.params.id]);
    if(result.rowCount!==1) return res.status(404).json({error:'Товар табылган жок.'});
    res.redirect('/admin/dashboard');
  });

router.post('/products', validateCsrf,
  [body('name').trim().isLength({min:2,max:180}),body('price').isFloat({min:0}),body('stock').optional({checkFalsy:true}).isInt({min:0}),body('categoryId').isUUID(),body('diamondAmount').optional({checkFalsy:true}).isInt({min:1,max:2147483647})], async (req,res)=>{
    const errors=validationResult(req); if(!errors.isEmpty()) return res.status(400).json({error:'Некорректные данные товара.'});
    const categoryResult = await pool.query("SELECT id, slug FROM categories WHERE id=$1 AND is_active=TRUE AND slug IN ('free-fire-diamonds','membership','accounts','special-offers')", [req.body.categoryId]);
    if (!categoryResult.rows.length) return res.status(400).json({error:'Тандалган категория табылган жок.'});
    const diamondAmount = resolveDiamondAmount(categoryResult.rows[0].slug, req.body.diamondAmount);
    if (!diamondAmount.valid) return res.status(400).json({error: diamondAmountErrorText(req.session.locale || 'ru', diamondAmount.error)});
    const slug=req.body.name.toLowerCase().replace(/[^a-z0-9а-яё\s-]/gi,'').trim().replace(/\s+/g,'-')+'-'+Date.now().toString(36);
    await pool.query(`INSERT INTO products(category_id,name,slug,description,price,status,stock,diamond_amount) VALUES($1,$2,$3,$4,$5,'active',$6,$7)`,[req.body.categoryId,req.body.name,slug,req.body.description||'',req.body.price,Number(req.body.stock||0),diamondAmount.amount]);
    res.redirect('/admin/dashboard');
  });

module.exports=router;
