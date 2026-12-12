const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const { translations, categoryLabels } = require('../../src/middleware/locale');

const views = path.join(__dirname, '../../src/views');
const shared = (locale = 'kg') => ({
  locale,
  t: translations[locale],
  title: 'FF STORE KG',
  cartCount: 0,
  csrfToken: '',
  checkoutIdempotencyKey: '00000000-0000-4000-8000-000000000001',
  user: null,
  admin: null,
  categoryLabel: (category) => categoryLabels[category.slug]?.[locale] || category.name
});
const render = (view, locals = {}) => ejs.renderFile(path.join(views, `pages/${view}.ejs`), { ...shared(), ...locals });

test('checkout displays accessible contact fields, a live cart summary, and honest payment state', async () => {
  const html = await render('checkout', { playerId: '123456789' });
  assert.match(html, /id="checkoutPlayerId"/);
  assert.match(html, /aria-describedby="checkoutPlayerHint"/);
  assert.match(html, /data-checkout-items/);
  assert.match(html, /data-checkout-total/);
  assert.match(html, /Онлайн төлөм азырынча жок/);
  assert.match(html, /name="phone"/);
});

test('diamond product detail keeps Player ID checkout available while other categories keep the generic cart flow', async () => {
  const diamondHtml = await render('product', {
    product: { id: 'test-diamond', slug: '100-diamonds', name: '100 Diamonds', category_name: 'Алмаздар', category_slug: 'free-fire-diamonds', diamond_amount: 100, price: '165', stock: 4, status: 'active' }
  });
  const membershipHtml = await render('product', {
    product: { id: 'test-membership', slug: 'weekly', name: 'Weekly Membership', category_name: 'Мүчөлүк', category_slug: 'membership', diamond_amount: null, price: '200', stock: 2, status: 'active' }
  });
  assert.match(diamondHtml, /100<\/strong> алмаз/);
  assert.match(diamondHtml, /id="detailPlayerId"/);
  assert.match(diamondHtml, /data-detail-add="test-diamond"/);
  assert.match(membershipHtml, /data-detail-add="test-membership"/);
  assert.doesNotMatch(membershipHtml, /id="detailPlayerId"/);
});

test('cart and order pages include clear loading, empty, error, and confirmation regions', async () => {
  const cart = await render('cart');
  const confirmation = await render('order-confirmation', { order: { order_number: 'FF-TEST-01', status: 'pending', total: '520' } });
  const tracking = await render('track');
  assert.match(cart, /data-cart-root/);
  assert.match(cart, /role="status"/);
  assert.match(confirmation, /Заказ кабыл алынды/);
  assert.match(confirmation, /FF-TEST-01/);
  assert.match(confirmation, /Күтүүдө/);
  assert.match(tracking, /data-track-result/);
  assert.match(tracking, /aria-live="polite"/);
});

test('cart summary is loaded from the existing cart API and checkout stays unavailable for an empty or failed cart', () => {
  const script = fs.readFileSync(path.join(__dirname, '../../public/js/main.js'), 'utf8');
  assert.match(script, /async function loadCheckoutSummary\(\)/);
  assert.match(script, /api\('\/api\/cart'\)/);
  assert.match(script, /submit\.disabled = true/);
  assert.match(script, /escapeHTML\(item\.name\)/);
  assert.match(script, /data-retry-checkout/);
});

test('mobile cart, checkout, and navigation receive touch-sized responsive layouts', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../public/css/responsive.css'), 'utf8');
  const accessibilityCss = fs.readFileSync(path.join(__dirname, '../../public/css/premium.css'), 'utf8');
  assert.match(css, /\.cart-table tbody tr\s*\{\s*display:\s*grid/);
  assert.match(css, /\.track-controls\s*\{\s*flex-direction:\s*column/);
  assert.match(css, /\.primary-nav\.open\s*\{\s*display:\s*flex/);
  assert.match(accessibilityCss, /prefers-reduced-motion/);
});
