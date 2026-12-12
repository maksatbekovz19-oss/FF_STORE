'use strict';

const { prepareTestDatabase } = require('./testDatabaseSafety');

try {
  prepareTestDatabase();
} catch (error) {
  // The error is deliberately generic and never contains a connection string.
  console.error(error.message);
  process.exit(1);
}
