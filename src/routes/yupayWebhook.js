'use strict';

const express = require('express');
const { acceptWebhook } = require('../services/yupayWebhook');

function createYupayWebhookRouter({ repository, getApiKey = () => process.env.YUPAY_API_KEY, enabled = false }) {
  const router = express.Router();
  router.post('/', express.raw({ type: 'application/json', limit: '64kb' }), async (req, res) => {
    if (!enabled) return res.status(503).json({ error: 'Webhook is not enabled.' });
    try {
      const result = await acceptWebhook({
        repository,
        headers: req.headers,
        rawBody: req.body,
        apiKey: getApiKey()
      });
      if (!result.accepted) return res.status(result.status).json({ error: 'Invalid webhook.' });
      return res.status(200).json({ received: true, duplicate: result.duplicate });
    } catch (_) {
      // Do not include headers, payload, signature, API key or provider response in logs.
      return res.status(503).json({ error: 'Webhook could not be processed.' });
    }
  });
  return router;
}

module.exports = { createYupayWebhookRouter };
