const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ORDER_STATUSES,
  canTransitionOrderStatus,
  shouldRestoreInventory
} = require('../../src/services/orderStatus');

test('order status allowlist contains the database-supported statuses', () => {
  assert.deepEqual(ORDER_STATUSES, ['pending', 'paid', 'processing', 'completed', 'cancelled', 'failed']);
});

test('pending orders can be paid, cancelled, or failed', () => {
  for (const next of ['paid', 'cancelled', 'failed']) assert.equal(canTransitionOrderStatus('pending', next), true);
  assert.equal(canTransitionOrderStatus('pending', 'completed'), false);
});

test('paid orders progress to processing and processing orders complete', () => {
  assert.equal(canTransitionOrderStatus('paid', 'processing'), true);
  assert.equal(canTransitionOrderStatus('processing', 'completed'), true);
  assert.equal(canTransitionOrderStatus('paid', 'completed'), false);
});

test('cancelled, failed, and completed orders are terminal; same-status updates are idempotent', () => {
  for (const terminal of ['cancelled', 'failed', 'completed']) {
    assert.equal(canTransitionOrderStatus(terminal, terminal), true);
    for (const next of ORDER_STATUSES) {
      if (next !== terminal) assert.equal(canTransitionOrderStatus(terminal, next), false);
    }
  }
});

test('inventory is restored only when pending becomes cancelled or failed', () => {
  assert.equal(shouldRestoreInventory('pending', 'cancelled'), true);
  assert.equal(shouldRestoreInventory('pending', 'failed'), true);
  for (const status of ['paid', 'processing', 'completed', 'cancelled', 'failed']) {
    assert.equal(shouldRestoreInventory(status, 'cancelled'), false);
    assert.equal(shouldRestoreInventory(status, 'failed'), false);
  }
});
