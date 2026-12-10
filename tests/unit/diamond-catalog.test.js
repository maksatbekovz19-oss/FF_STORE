const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveDiamondAmount, DIAMONDS_CATEGORY_SLUG } = require('../../src/services/productValidation');
const { clampQuantity, totalCents, formatSom, diamondUnit } = require('../../public/js/diamond-catalog');

test('diamond amount is mandatory only for the Free Fire Diamonds category', () => {
  assert.deepEqual(resolveDiamondAmount(DIAMONDS_CATEGORY_SLUG, '520'), { valid: true, amount: 520 });
  assert.deepEqual(resolveDiamondAmount(DIAMONDS_CATEGORY_SLUG, undefined), { valid: false, amount: null, error: 'required' });
  assert.deepEqual(resolveDiamondAmount('membership', undefined), { valid: true, amount: null });
  assert.deepEqual(resolveDiamondAmount('membership', '520'), { valid: true, amount: null });
});

test('diamond amount rejects zero, decimals, signs, and values outside PostgreSQL integer range', () => {
  for (const invalid of ['0', '1.5', '-20', '+20', '2147483648', 'five']) {
    assert.equal(resolveDiamondAmount(DIAMONDS_CATEGORY_SLUG, invalid).valid, false, invalid);
  }
});

test('diamond package quantity respects available stock and per-order cap', () => {
  assert.equal(clampQuantity('4', 3), 3);
  assert.equal(clampQuantity('99', 30), 10);
  assert.equal(clampQuantity('0', 5), 1);
  assert.equal(clampQuantity('1', 0), 0);
});

test('package totals use integer cents and render currency consistently', () => {
  assert.equal(totalCents(165.5, 3), 49650);
  assert.equal(formatSom(totalCents(165.5, 3), 'en'), '496.5 сом');
});

test('diamond amount labels handle Kyrgyz, Russian plural rules, and English', () => {
  assert.equal(diamondUnit(1, 'kg'), 'алмаз');
  assert.equal(diamondUnit(1, 'ru'), 'алмаз');
  assert.equal(diamondUnit(3, 'ru'), 'алмаза');
  assert.equal(diamondUnit(12, 'ru'), 'алмазов');
  assert.equal(diamondUnit(520, 'en'), 'diamonds');
});

test('diamond migration adds a nullable positive integer field and backfills recognizable legacy packages', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../database/migrations/005_add_product_diamond_amount.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS diamond_amount INTEGER/i);
  assert.match(sql, /SET diamond_amount = substring/i);
  assert.match(sql, /free-fire-diamonds/i);
  assert.match(sql, /CHECK \(diamond_amount IS NULL OR diamond_amount > 0\)/i);
  assert.doesNotMatch(sql, /\bDROP\b|\bTRUNCATE\b|\bDELETE\b/i);
});

test('diamond package styling keeps tablet and narrow mobile layouts', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../public/css/diamonds.css'), 'utf8');
  assert.match(css, /@media\s*\(max-width:\s*980px\)/);
  assert.match(css, /@media\s*\(max-width:\s*620px\)/);
  assert.match(css, /\.diamond-card:focus-visible/);
  assert.match(css, /\.diamond-card(?::disabled|\[disabled\])/);
});
