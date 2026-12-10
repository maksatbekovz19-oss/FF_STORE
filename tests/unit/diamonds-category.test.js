const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const { categoryLabels, translations } = require('../../src/middleware/locale');

const migrationPath = path.join(__dirname, '../../database/migrations/004_add_diamonds_category.sql');

test('diamonds category migration adds an active category by stable slug and can re-activate it', () => {
  const sql = fs.readFileSync(migrationPath, 'utf8');

  assert.match(sql, /INSERT INTO categories/i);
  assert.match(sql, /'free-fire-diamonds'/);
  assert.match(sql, /TRUE/);
  assert.match(sql, /ON CONFLICT\s*\(slug\)\s*DO UPDATE/i);
  assert.match(sql, /is_active\s*=\s*TRUE/i);
});

test('diamonds category label is localized in Kyrgyz, Russian, and English', () => {
  assert.deepEqual(categoryLabels['free-fire-diamonds'], {
    ru: 'Алмазы Free Fire',
    kg: 'Алмаздар',
    en: 'Free Fire Diamonds'
  });
});

test('homepage fallback category and navigation display diamonds in each language', async () => {
  const templatePath = path.join(__dirname, '../../src/views/pages/home.ejs');

  for (const [locale, label] of Object.entries(categoryLabels['free-fire-diamonds'])) {
    const categoryLabel = (category) => categoryLabels[category.slug]?.[locale] || category.name;
    const html = await ejs.renderFile(templatePath, {
      locale,
      t: translations[locale],
      title: 'FF STORE KG',
      categories: [],
      products: [],
      dbUnavailable: false,
      cartCount: 0,
      csrfToken: '',
      user: null,
      admin: null,
      categoryLabel
    });

    assert.match(html, new RegExp(`<h3>${label}</h3>`));
    assert.match(html, new RegExp(`<a href="/category/free-fire-diamonds">${label}</a>`));
  }
});
