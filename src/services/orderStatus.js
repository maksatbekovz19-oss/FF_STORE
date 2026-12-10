const ORDER_STATUSES = Object.freeze([
  'pending',
  'paid',
  'processing',
  'completed',
  'cancelled',
  'failed'
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled', 'failed']),
  paid: Object.freeze(['processing']),
  processing: Object.freeze(['completed']),
  completed: Object.freeze([]),
  cancelled: Object.freeze([]),
  failed: Object.freeze([])
});

function isOrderStatus(status) {
  return ORDER_STATUSES.includes(status);
}

function canTransitionOrderStatus(currentStatus, nextStatus) {
  return currentStatus === nextStatus || ALLOWED_TRANSITIONS[currentStatus]?.includes(nextStatus) === true;
}

function shouldRestoreInventory(currentStatus, nextStatus) {
  return currentStatus === 'pending' && ['cancelled', 'failed'].includes(nextStatus);
}

module.exports = {
  ORDER_STATUSES,
  ALLOWED_TRANSITIONS,
  isOrderStatus,
  canTransitionOrderStatus,
  shouldRestoreInventory
};
