const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const pool = require('../../src/config/database');
const storeRouter = require('../../src/routes/store');
const { translations } = require('../../src/middleware/locale');

async function renderHomeWithQuery(query) {
  const originalQuery = pool.query;
  pool.query = query;
  let statusCode = 200;
  try {
    const result = await new Promise((resolve, reject) => {
      const res = {
        locals: {
          locale: 'en',
          t: translations.en,
          categoryLabel: (category) => category.name,
          cartCount: 0,
          csrfToken: '',
          user: null,
          admin: null
        },
        status(code) { statusCode = code; return this; },
        render(view, locals) {
          const templatePath = path.join(__dirname, '../../src/views', `${view}.ejs`);
          ejs.renderFile(templatePath, { ...this.locals, ...locals }, (error, html) => {
            if (error) reject(error);
            else resolve({ html, locals });
          });
        }
      };
      storeRouter.renderHome({ query: {} }, res, reject);
    });
    return { ...result, statusCode };
  } finally {
    pool.query = originalQuery;
  }
}

test('home route renders the storefront and an empty catalog when PostgreSQL lacks migrated tables', async () => {
  const result = await renderHomeWithQuery(async () => {
    const error = new Error('relation "categories" does not exist');
    error.code = '42P01';
    throw error;
  });

  assert.equal(result.statusCode, 200);
  assert.match(result.html, /PREMIUM GAMING STORE/);
  assert.match(result.html, /marketplace-card/);
  assert.match(result.html, /Products cannot be loaded right now/);
  assert.match(result.html, /href="\/css\/styles\.css"/);
  assert.match(result.html, /href="\/css\/marketplace\.css"/);
  assert.match(result.html, /href="\/css\/responsive\.css"/);
  assert.match(result.html, /src="\/js\/main\.js"/);
  assert.doesNotMatch(result.html, /42P01|DATABASE_URL|relation "categories" does not exist/i);
});

test('home route renders fetched products with prices and cart controls', async () => {
  let queryIndex = 0;
  const result = await renderHomeWithQuery(async () => {
    queryIndex += 1;
    if (queryIndex === 1) return { rows: [{ name: 'Free Fire Diamonds', slug: 'free-fire-diamonds' }] };
    return {
      rows: [{
        id: 'product-id',
        slug: 'diamond-pack',
        name: 'Diamond Pack',
        price: '250.00',
        category_name: 'Free Fire Diamonds',
        category_slug: 'free-fire-diamonds'
      }]
    };
  });

  assert.equal(result.statusCode, 200);
  assert.match(result.html, /Diamond Pack/);
  assert.match(result.html, /250/);
  assert.match(result.html, /data-product-id="product-id"/);
  assert.doesNotMatch(result.html, /No products available yet/);
});

test('storefront styles include desktop and mobile layouts for categories and products', () => {
  const storefrontCss = fs.readFileSync(path.join(__dirname, '../../public/css/styles.css'), 'utf8');
  const responsiveCss = fs.readFileSync(path.join(__dirname, '../../public/css/responsive.css'), 'utf8');
  const homeTemplate = fs.readFileSync(path.join(__dirname, '../../src/views/pages/home.ejs'), 'utf8');

  assert.match(storefrontCss, /\.marketplace-grid\s*\{[^}]*repeat\(4/);
  assert.match(responsiveCss, /@media\s*\(max-width:\s*(?:900|980)px\)/);
  assert.match(responsiveCss, /@media\s*\(max-width:\s*620px\)/);
  assert.match(responsiveCss, /\.product-grid\s*\{[^}]*1fr/);
  assert.match(homeTemplate, /class="marketplace-grid"/);
  assert.doesNotMatch(homeTemplate, /class="category-grid"/);
});
