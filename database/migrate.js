require('dotenv').config();
const pool = require('../src/config/database');
const { migrate } = require('./migrationRunner');

async function main() {
  try {
    const result = await migrate(pool, { log: (message) => console.log(message) });
    console.log(`Migration run finished. Newly applied: ${result.applied.length}`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Migration failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
