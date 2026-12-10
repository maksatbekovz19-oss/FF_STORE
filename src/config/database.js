const { Pool } = require('pg');

const defaultPoolMax = process.env.VERCEL ? 3 : 20;
const configuredPoolMax = Number.parseInt(process.env.PG_POOL_MAX || String(defaultPoolMax), 10);
const poolMax = Number.isInteger(configuredPoolMax) && configuredPoolMax > 0 && configuredPoolMax <= 20
  ? configuredPoolMax
  : defaultPoolMax;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : false,
  max: poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error', error));

module.exports = pool;
