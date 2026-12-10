const crypto = require('node:crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { migrationStatus } = require('../../database/migrationStatus');

const router = express.Router();
const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

function isAuthorized(authorization, expectedToken) {
  if (!expectedToken || Buffer.byteLength(expectedToken) < 32 || typeof authorization !== 'string') return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return false;

  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

function createHandler(options = {}) {
  const getStatus = options.getStatus || migrationStatus;
  const getToken = options.getToken || (() => process.env.MIGRATION_STATUS_TOKEN);

  return async function migrationDiagnosticsHandler(req, res) {
    res.set('Cache-Control', 'no-store');
    res.set('Vary', 'Authorization');

    if (!isAuthorized(req.get('authorization'), getToken())) {
      return res.status(404).json({ error: 'Not found' });
    }

    try {
      const status = await getStatus();
      return res.status(200).json({
        database: status.database,
        migrations: status.migrations,
        missingTables: status.missingTables
      });
    } catch (_) {
      return res.status(503).json({ error: 'Migration diagnostics unavailable' });
    }
  };
}

router.get('/migration-status', limiter, createHandler());

module.exports = { router, createHandler, isAuthorized };
