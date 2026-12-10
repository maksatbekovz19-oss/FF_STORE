require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcrypt');
const pool = require('../src/config/database');

async function seed(options = {}) {
  const db = options.pool || pool;
  const hasher = options.bcrypt || bcrypt;
  const env = options.env || process.env;
  const log = options.log || (() => {});
  if (env.NODE_ENV === 'production') {
    throw new Error('Seed is disabled in production.');
  }

  const email = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (Boolean(email) !== Boolean(password)) {
    throw new Error('ADMIN_EMAIL жана ADMIN_PASSWORD экөө тең берилиши керек; сырсөз демейки боюнча түзүлбөйт.');
  }

  const seedFile = options.seedFile || path.join(__dirname, 'seeds', '001_seed.sql');
  await db.query(fs.readFileSync(seedFile, 'utf8'));

  if (email && password) {
    const passwordHash = await hasher.hash(password, 12);
    await db.query(
      `INSERT INTO admins(name,email,password_hash)
       SELECT 'FF STORE Admin',$1,$2
       WHERE NOT EXISTS (SELECT 1 FROM admins WHERE lower(trim(email))=lower(trim($1)))
       ON CONFLICT (email) DO NOTHING`,
      [email, passwordHash]
    );
    log('Seed data applied; existing admin credentials were not changed.');
  } else {
    log('Seed data applied; admin creation skipped because credentials were not provided.');
  }
}

async function main() {
  try {
    await seed({ log: (message) => console.log(message) });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Seed failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { seed };
