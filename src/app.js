require('dotenv').config();
if (process.env.NODE_ENV === 'production') {
  const missing = ['DATABASE_URL', 'SESSION_SECRET'].filter((key) => !process.env[key]);
  if (missing.length) throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
}
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const crypto = require('crypto');
const pool = require('./config/database');
const storeRouter = require('./routes/store');
const { localeMiddleware } = require('./middleware/locale');
const { PgYupayRepository } = require('./services/yupayRepository');
const { createYupayWebhookRouter } = require('./routes/yupayWebhook');

const app = express();

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    }
  }
}));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.post('/api/payment/webhook', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }), (_req, res) => {
  res.status(503).json({ error: 'Төлөм провайдери туташтырыла элек.' });
});

// This endpoint stays disabled until migration 006 is applied and the webhook
// is intentionally enabled. Its raw parser must precede the global JSON parser.
app.use('/webhooks/yupay', createYupayWebhookRouter({
  repository: new PgYupayRepository(pool),
  enabled: process.env.YUPAY_FULFILLMENT_ENABLED === 'true'
    && process.env.YUPAY_WEBHOOK_ENABLED === 'true'
}));

// This opt-in token-protected route must stay before PostgreSQL-backed sessions:
// it needs to work precisely when the `sessions` table is missing.
app.use('/_ops', require('./routes/migrationDiagnostics').router);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0
}));

// Keep the storefront shell and its assets available even if PostgreSQL-backed
// sessions are unavailable because the schema has not been migrated yet.
app.get('/', (req, res, next) => {
  res.locals.cartCount = 0;
  res.locals.csrfToken = '';
  res.locals.user = null;
  res.locals.admin = null;
  return localeMiddleware(req, res, next);
}, storeRouter.renderHome);

app.use(session({
  store: process.env.NODE_ENV === 'production' && process.env.DATABASE_URL ? new pgSession({ pool, tableName: 'sessions', createTableIfMissing: false }) : undefined,
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7
  },
  name: 'ff_store_session'
}));

app.use(localeMiddleware);

function safeLocalReferer(req) {
  const referer = req.get('referer');
  if (!referer) return '/';
  try {
    const parsed = new URL(referer);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.host !== req.get('host')) return '/';
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//') || parsed.pathname.includes('\\')) return '/';
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch (_) {
    return '/';
  }
}

app.get('/locale/:locale', (req, res) => {
  if (['ru', 'kg', 'en'].includes(req.params.locale)) req.session.locale = req.params.locale;
  res.redirect(safeLocalReferer(req));
});

app.use((req, res, next) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  res.locals.csrfToken = req.session.csrfToken;
  res.locals.user = req.session.user || null;
  res.locals.admin = req.session.admin || null;
  res.locals.cartCount = (req.session.cart || []).reduce((sum, item) => sum + item.quantity, 0);
  next();
});

app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false }));

app.get('/csrf-token', (req, res) => res.json({ csrfToken: req.session.csrfToken }));

app.get('/health', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'connected' }); }
  catch (error) { res.status(503).json({ status: 'degraded', database: 'unavailable' }); }
});

app.use('/', require('./routes/seo'));
app.use('/admin', require('./routes/admin'));
app.use('/', storeRouter);
app.use('/api', require('./routes/api'));

app.use((req, res) => res.status(404).render('pages/error', { title: 'Страница не найдена', status: 404, message: 'Запрошенная страница не существует.', locale: res.locals.locale || 'ru', t: res.locals.t }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('Request failed');
  const locale = res.locals.locale || 'ru';
  const { translations } = require('./middleware/locale');
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
  res.locals.locale = locale;
  res.locals.t = res.locals.t || translations[locale] || translations.ru;
  res.locals.cartCount = Number(res.locals.cartCount) || 0;
  res.locals.csrfToken = res.locals.csrfToken || '';
  res.locals.user = res.locals.user || null;
  res.locals.admin = res.locals.admin || null;
  return res.status(status).render('pages/error', {
    title: 'Сайт временно недоступен',
    status,
    message: 'Не удалось загрузить страницу. Пожалуйста, попробуйте позже.',
    locale,
    t: res.locals.t
  });
});

module.exports = app;
