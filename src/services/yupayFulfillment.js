'use strict';

const TERMINAL_STATUSES = new Set(['delivered', 'failed']);

function mapRemoteStatus(remote) {
  const status = remote?.status;
  if (remote?.failure_reason === 'fulfillment_delayed') return 'fulfillment_delayed';
  if (status === 'delivered') return 'delivered';
  if (status === 'failed' && remote?.failure_reason === 'fulfillment_failed_refunded') return 'failed';
  if (status === 'failed') return 'refund_review';
  // Unknown provider statuses remain in flight; never turn an unfamiliar status into a failure.
  return 'pending';
}

async function processOne({ repository, client, now = () => Date.now() }) {
  const job = await repository.claimOutbox();
  if (!job) return { processed: false };
  const fulfillment = job.fulfillment;
  try {
    let remote;
    if (['pending', 'fulfillment_delayed', 'submission_unknown', 'refund_review'].includes(fulfillment.status)) {
      try {
        remote = await client.getOrderStatus(fulfillment.merchant_order_id);
      } catch (error) {
        if (error.code !== 'yupay_not_found' && error.status !== 404) throw error;
      }
    }
    if (!remote) {
      try {
        remote = await client.createOrder(fulfillment.request_body);
      } catch (error) {
        const status = error.code === 'yupay_timeout' || error.retryable ? 'submission_unknown' : 'failed';
        await repository.updateFulfillment({ id: fulfillment.id, status, errorCode: error.code, retryAt: new Date(now() + 30000) });
        return { processed: true, status };
      }
    }
    const status = mapRemoteStatus(remote);
    await repository.updateFulfillment({
      id: fulfillment.id,
      status,
      providerOrderId: remote.order_id || null,
      providerFailureReason: remote.failure_reason || null,
      refundedUsd: remote.refunded_usd !== undefined && Number.isFinite(Number(remote.refunded_usd)) && Number(remote.refunded_usd) >= 0
        ? Number(remote.refunded_usd)
        : null,
      retryAt: TERMINAL_STATUSES.has(status) ? null : new Date(now() + 30000)
    });
    return { processed: true, status };
  } catch (error) {
    await repository.updateFulfillment({ id: fulfillment.id, status: 'submission_unknown', errorCode: error.code || 'yupay_unavailable', retryAt: new Date(now() + 30000) });
    return { processed: true, status: 'submission_unknown' };
  }
}

module.exports = { processOne, mapRemoteStatus, TERMINAL_STATUSES };
