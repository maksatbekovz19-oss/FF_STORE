'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { collectFreeFireCisSkus, buildYupayCatalogReport } = require('../../src/services/yupayCatalog');
const { createCatalogReport, LOCAL_PRODUCTS_SQL } = require('../../scripts/yupay-catalog');

const catalog = {
  brands: [
    {
      slug: 'free-fire-cis', name: 'Free Fire CIS', category_slug: 'top-ups',
      products: [
        { name: '100 Diamonds', required_fields: [{ key: 'player_id', label: 'Player ID', type: 'text', required: true }], skus: [
          { sku_id: 'sku-d100', sku_code: 'FF-D100-CIS', name: '100 Diamonds', price_usd: 0.5, retail_price_usd: 0.7, kind: 'fixed' }
        ] },
        { name: 'Weekly Lite', skus: [{ sku_id: 'sku-wl', sku_code: 'FF-WL-CIS', name: 'Weekly Lite', price_usd: 0.8, retail_price_usd: 1, kind: 'subscription' }] },
        { name: 'Weekly Membership', skus: [{ sku_id: 'sku-wm', sku_code: 'FF-WM-CIS', name: 'Weekly Membership', price_usd: 1, retail_price_usd: 1.3, kind: 'subscription' }] },
        { name: 'Monthly Membership', skus: [{ sku_id: 'sku-mm', sku_code: 'FF-MM-CIS', name: 'Monthly Membership', price_usd: 3, retail_price_usd: 3.5, kind: 'subscription' }] },
        { name: 'Limited Offer', skus: [{ sku_id: 'sku-other', sku_code: 'FF-X-CIS', name: 'Limited Offer', price_usd: 0.2, retail_price_usd: 0.3, kind: 'fixed' }] }
      ]
    },
    { slug: 'free-fire-global', name: 'Free Fire Global', products: [{ name: '100 Diamonds', skus: [{ sku_id: 'global-1', name: '100 Diamonds' }] }] },
    { slug: 'pubg-mobile-cis', name: 'PUBG Mobile CIS', products: [{ name: '600 UC', skus: [{ sku_id: 'pubg-1', name: '600 UC' }] }] }
  ]
};

test('catalog extractor returns only Free Fire CIS SKUs and separates requested product classes', () => {
  const report = buildYupayCatalogReport(catalog);
  assert.equal(report.groups.diamonds.length, 1);
  assert.equal(report.groups.weekly_lite.length, 1);
  assert.equal(report.groups.weekly_membership.length, 1);
  assert.equal(report.groups.monthly_membership.length, 1);
  assert.equal(report.groups.other.length, 1);
  assert.equal(report.groups.diamonds[0].sku_id, 'sku-d100');
  assert.equal(report.groups.diamonds[0].sku_code, 'FF-D100-CIS');
  assert.equal(report.groups.diamonds[0].price_usd, 0.5);
  assert.equal(report.groups.diamonds[0].retail_price_usd, 0.7);
  assert.equal(report.groups.diamonds[0].currency, 'USD');
  assert.equal(report.groups.diamonds[0].kind, 'fixed');
  assert.deepEqual(report.groups.diamonds[0].required_fields, [{
    key: 'player_id', label: 'Player ID', type: 'text', required: true, pattern: null, placeholder: null
  }]);
  assert.doesNotMatch(JSON.stringify(report), /global-1|pubg-1/);
});

test('local products get exact amount/type candidates but every candidate requires admin confirmation', () => {
  const report = buildYupayCatalogReport(catalog, [
    { id: 'local-100', name: 'Free Fire 100 Diamond', price: '165.00', diamond_amount: 100, category_slug: 'free-fire-diamonds' },
    { id: 'local-520', name: 'Free Fire 520 Diamond', price: '650.00', diamond_amount: 520, category_slug: 'free-fire-diamonds' },
    { id: 'local-weekly-lite', name: 'Weekly Lite', price: '150.00', diamond_amount: null, category_slug: 'membership' },
    { id: 'local-monthly', name: 'Monthly Membership', price: '400.00', diamond_amount: null, category_slug: 'membership' }
  ]);
  assert.equal(report.comparison[0].status, 'needs_admin_confirmation');
  assert.equal(report.comparison[0].candidates[0].sku_id, 'sku-d100');
  assert.equal(report.comparison[0].candidates[0].admin_confirmation_required, true);
  assert.equal(report.comparison[1].status, 'no_exact_candidate');
  assert.equal(report.comparison[2].candidates[0].sku_id, 'sku-wl');
  assert.equal(report.comparison[3].candidates[0].sku_id, 'sku-mm');
  assert.equal(report.mapping_written, false);
});

test('catalog report uses only GET catalog and a read-only local product query', async () => {
  let catalogCalls = 0;
  let databaseCalls = 0;
  const client = {
    async getCatalog() { catalogCalls += 1; return catalog; },
    async createOrder() { throw new Error('orders must never be called for a catalog read'); }
  };
  const db = { async query(sql) {
    databaseCalls += 1;
    assert.match(sql, /^\s*SELECT/i);
    assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b/i);
    return { rows: [] };
  } };
  const report = await createCatalogReport({ client, db });
  assert.equal(catalogCalls, 1);
  assert.equal(databaseCalls, 1);
  assert.equal(report.groups.diamonds[0].sku_id, 'sku-d100');
  assert.match(LOCAL_PRODUCTS_SQL, /^\s*SELECT/i);
  const script = fs.readFileSync(path.join(__dirname, '../../scripts/yupay-catalog.js'), 'utf8');
  assert.match(script, /client\.getCatalog\(\)/);
  assert.doesNotMatch(script, /createOrder\(|request\(['"]\/orders/);
});

test('no-cis and malformed catalog entries are not guessed into a mapping', () => {
  assert.deepEqual(collectFreeFireCisSkus({ brands: [{ slug: 'free-fire', name: 'Free Fire', products: [{ name: '100 Diamonds', skus: [{ sku_id: 'unknown-region', name: '100 Diamonds' }] }] }] }), []);
});
