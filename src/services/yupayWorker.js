'use strict';

const pool = require('../config/database');
const { YupayClient } = require('./yupayClient');
const { PgYupayRepository } = require('./yupayRepository');
const { processOne } = require('./yupayFulfillment');

function startYupayWorker({
  env = process.env,
  repository = new PgYupayRepository(pool),
  client = new YupayClient({ env }),
  pollIntervalMs = 1500,
  onError = () => {}
} = {}) {
  if (env.YUPAY_FULFILLMENT_ENABLED !== 'true' || env.YUPAY_WORKER_ENABLED !== 'true') {
    return { enabled: false, stop() {} };
  }

  let stopped = false;
  let timer;
  let active;
  const schedule = (delay) => {
    if (stopped) return;
    timer = setTimeout(run, delay);
    timer.unref?.();
  };
  const run = async () => {
    try {
      active = processOne({ repository, client });
      const result = await active;
      active = null;
      schedule(result.processed ? 0 : pollIntervalMs);
    } catch (_) {
      active = null;
      onError('YuPay worker iteration failed');
      schedule(pollIntervalMs);
    }
  };
  schedule(0);
  return {
    enabled: true,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      if (active) await active.catch(() => {});
    }
  };
}

module.exports = { startYupayWorker };
