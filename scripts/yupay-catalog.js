'use strict';

const { YupayClient } = require('../src/services/yupayClient');
const { buildYupayCatalogReport } = require('../src/services/yupayCatalog');

const LOCAL_PRODUCTS_SQL = `
  SELECT p.id, p.name, p.price, p.diamond_amount, c.slug AS category_slug
  FROM products p
  LEFT JOIN categories c ON c.id=p.category_id
  WHERE c.slug IN ('free-fire-diamonds','membership')
  ORDER BY c.slug, p.name`;

async function createCatalogReport({ client = new YupayClient(), db } = {}) {
  if (!db || typeof db.query !== 'function') throw new Error('Read-only product database connection is required.');
  // Only the provider's documented read endpoint is invoked here.
  const [catalog, products] = await Promise.all([
    client.getCatalog(),
    db.query(LOCAL_PRODUCTS_SQL)
  ]);
  return buildYupayCatalogReport(catalog, products.rows);
}

async function main() {
  const pool = require('../src/config/database');
  try {
    const report = await createCatalogReport({ db: pool });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (_) {
    process.stderr.write('YuPay каталогун алуу мүмкүн болгон жок. API key, egress IP allowlist жана сервис байланышын текшериңиз.\n');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) main();

module.exports = { createCatalogReport, LOCAL_PRODUCTS_SQL };
