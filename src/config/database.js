const { Pool } = require('pg');

const defaultPoolMax = process.env.VERCEL ? 3 : 20;
const configuredPoolMax = Number.parseInt(process.env.PG_POOL_MAX || String(defaultPoolMax), 10);
const poolMax = Number.isInteger(configuredPoolMax) && configuredPoolMax > 0 && configuredPoolMax <= 20
  ? configuredPoolMax
  : defaultPoolMax;

const isProduction = process.env.NODE_ENV === 'production';

function getConnectionString(connectionString) {
  if (!isProduction || !connectionString) return connectionString;

  // pg-connection-string can replace the `ssl` object when SSL query options
  // are present, so remove them and let the Pool's explicit SSL config win.
  const url = new URL(connectionString);
  ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword'].forEach((key) => {
    url.searchParams.delete(key);
  });
  return url.toString();
}

const pool = new Pool({
  connectionString: getConnectionString(process.env.DATABASE_URL),
  ssl: isProduction ? { rejectUnauthorized: false } : false,
  max: poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error', error));

module.exports = pool;
