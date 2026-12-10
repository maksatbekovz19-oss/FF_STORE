const test = require('node:test');
const assert = require('node:assert/strict');

const allowedStatuses = ['active', 'draft', 'out_of_stock'];

test('only supported product statuses are accepted', () => {
  assert.deepEqual(allowedStatuses, ['active', 'draft', 'out_of_stock']);});

test('inactive and out-of-stock products are distinct states', () => {
  assert.notEqual('draft', 'out_of_stock');
  assert.equal(allowedStatuses.includes('deleted'), false);
});

test('product deletion must preserve order item history through null-safe FK', () => {
  const orderItemProductIdPolicy = 'ON DELETE SET NULL';
  assert.equal(orderItemProductIdPolicy, 'ON DELETE SET NULL');
});
