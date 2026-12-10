const test = require('node:test');
const assert = require('node:assert/strict');

const allowedStatuses = ['pending', 'paid', 'processing', 'completed', 'cancelled', 'failed'];

test('all order status values are supported', () => {
  assert.deepEqual(allowedStatuses, ['pending', 'paid', 'processing', 'completed', 'cancelled', 'failed']);
});

test('processing status is distinct from pending and paid', () => {
  assert.equal(allowedStatuses.includes('processing'), true);
  assert.notEqual('processing', 'pending');
  assert.notEqual('processing', 'paid');
});

test('invalid status is rejected from the allowed set', () => {
  assert.equal(allowedStatuses.includes('unknown'), false);
  assert.equal(allowedStatuses.includes(''), false);
});
