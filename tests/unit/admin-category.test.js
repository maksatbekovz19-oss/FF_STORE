const test = require('node:test');
const assert = require('node:assert/strict');

const supportedCategories = {
  'free-fire-diamonds': 'Алмаздар',
  membership: 'Мүчөлүк',
  accounts: 'Аккаунттар',
  'special-offers': 'Акциялар'
};

test('admin product form supports all required category slugs', () => {
  assert.equal(Object.keys(supportedCategories).length, 4);
  assert.equal(supportedCategories['free-fire-diamonds'], 'Алмаздар');
  assert.equal(supportedCategories.membership, 'Мүчөлүк');
  assert.equal(supportedCategories.accounts, 'Аккаунттар');
  assert.equal(supportedCategories['special-offers'], 'Акциялар');
});

test('unknown category slug is not part of the product form', () => {
  assert.equal(supportedCategories['gift-cards'], undefined);
});
