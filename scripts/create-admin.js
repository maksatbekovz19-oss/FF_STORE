require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../src/config/database');
const { promptVisible, promptConfirmedPassword, createAdminAccount } = require('./adminCredentials');

async function main() {
  try {
    const email = await promptVisible('Жаңы администратордун email дареги: ');
    const password = await promptConfirmedPassword();
    await createAdminAccount({ pool, bcrypt, email, password });
    console.log('Администратор коопсуз түзүлдү.');
  } finally { await pool.end(); }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
