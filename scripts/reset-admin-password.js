require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../src/config/database');
const { promptVisible, promptConfirmedPassword, resetAdminPassword } = require('./adminCredentials');

async function main() {
  try {
    const email = process.argv[2] || await promptVisible('Администратордун email дареги: ');
    const password = await promptConfirmedPassword();
    await resetAdminPassword({ pool, bcrypt, email, password });
    console.log('Администратордун сырсөзү коопсуз жаңырды.');
  } finally { await pool.end(); }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { main };
