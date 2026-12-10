const { Pool } = require('pg');
const { parse: parseConnectionString } = require('pg-connection-string');

const defaultPoolMax = process.env.VERCEL ? 3 : 20;
const configuredPoolMax = Number.parseInt(process.env.PG_POOL_MAX || String(defaultPoolMax), 10);
const poolMax = Number.isInteger(configuredPoolMax) && configuredPoolMax > 0 && configuredPoolMax <= 20
  ? configuredPoolMax
  : defaultPoolMax;

const SSL_URL_PARAMETERS = new Set([
  'ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslpassword',
  'sslnegotiation', 'uselibpqcompat'
]);

function getPoolConfig(env = process.env) {
  const connectionString = env.DATABASE_URL;
  const production = env.NODE_ENV === 'production';
  if (!production || !connectionString) {
    return {
      connectionString,
      ssl: production ? { rejectUnauthorized: true } : false
    };
  }

  const url = new URL(connectionString);
  const urlSslMode = url.searchParams.get('sslmode');
  const requestedSslMode = (env.DATABASE_SSL_MODE || urlSslMode || 'verify-full').toLowerCase();
  const sslMode = requestedSslMode === 'no-verify' ? 'require' : requestedSslMode;
  const acceptedModes = new Set(['verify-full', 'verify-ca', 'require']);
  if (!acceptedModes.has(sslMode)) {
    throw new Error('Production DATABASE_SSL_MODE must be verify-full, verify-ca, or require.');
  }

  // pg merges parsed connection-string values after Pool options. Remove every
  // URL SSL setting so the validated mode below is the one the TLS socket uses.
  const sslOptionsUrl = new URL(connectionString);
  ['ssl', 'sslmode', 'sslnegotiation', 'uselibpqcompat'].forEach((key) => {
    sslOptionsUrl.searchParams.delete(key);
  });
  const connectionOptions = parseConnectionString(sslOptionsUrl.toString());
  const ssl = connectionOptions.ssl && typeof connectionOptions.ssl === 'object'
    ? { ...connectionOptions.ssl }
    : {};
  for (const key of [...url.searchParams.keys()]) {
    if (SSL_URL_PARAMETERS.has(key.toLowerCase())) url.searchParams.delete(key);
  }

  if (sslMode === 'require') {
    // Render's same-region internal Postgres endpoint uses a self-signed TLS
    // certificate; `require` keeps TLS encryption while skipping CA validation.
    ssl.rejectUnauthorized = false;
  } else {
    ssl.rejectUnauthorized = true;
    if (sslMode === 'verify-ca') ssl.checkServerIdentity = () => undefined;
  }

  return { connectionString: url.toString(), ssl };
}

const pool = new Pool({
  ...getPoolConfig(),
  max: poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
});

pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error', error));

module.exports = pool;
