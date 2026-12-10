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

// This opt-in token-protected route must stay before PostgreSQL-backed sessions:
// it needs to work precisely when the `sessions` table is missing.
app.use('/_ops', require('./routes/migrationDiagnostics').router);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0 }));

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

app.use(require('./middleware/locale').localeMiddleware);

app.get('/locale/:locale', (req, res) => {
  if (['ru', 'kg', 'en'].includes(req.params.locale)) req.session.locale = req.params.locale;
  res.redirect(req.get('referer') || '/');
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
app.use('/', require('./routes/store'));
app.use('/api', require('./routes/api'));

app.use((req, res) => res.status(404).render('pages/error', { title: 'Страница не найдена', status: 404, message: 'Запрошенная страница не существует.', locale: res.locals.locale || 'ru', t: res.locals.t }));
app.use((error, req, res, next) => {
  console.error(error);
  res.status(error.status || 500).render('pages/error', { title: 'Произошла ошибка', status: error.status || 500, message: process.env.NODE_ENV === 'production' ? 'Произошла серверная ошибка. Повторите попытку позже.' : error.message, locale: res.locals.locale || 'ru', t: res.locals.t });
});

module.exports = app;
