'use strict';

const { prepareTestDatabase } = require('../../scripts/testDatabaseSafety');

try {
  prepareTestDatabase();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
