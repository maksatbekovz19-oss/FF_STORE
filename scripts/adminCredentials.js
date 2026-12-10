function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function validateCredentials(email, password) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Жарактуу email дарегин киргизиңиз.');
  if (typeof password !== 'string' || password.length < 12) throw new Error('Сырсөз кеминде 12 символ болушу керек.');
}

async function createAdminAccount({ pool, bcrypt, email: inputEmail, password, name = 'FF STORE Admin' }) {
  const email = normalizeEmail(inputEmail);
  validateCredentials(email, password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const existing = await client.query('SELECT id FROM admins WHERE lower(trim(email))=$1', [email]);
    if (existing.rows.length) throw new Error('Бул email менен администратор бар. Сырсөздү өзгөртүү үчүн reset командасын колдонуңуз.');
    const hash = await bcrypt.hash(password, 12);
    const result = await client.query(
      'INSERT INTO admins(name,email,password_hash) VALUES($1,$2,$3) RETURNING id',
      [name, email, hash]
    );
    await client.query('COMMIT');
    return result.rows[0].id;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally { client.release(); }
}

async function resetAdminPassword({ pool, bcrypt, email: inputEmail, password }) {
  const email = normalizeEmail(inputEmail);
  validateCredentials(email, password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [email]);
    const hash = await bcrypt.hash(password, 12);
    const result = await client.query(
      'UPDATE admins SET password_hash=$1, updated_at=NOW() WHERE lower(trim(email))=$2 RETURNING id',
      [hash, email]
    );
    if (result.rowCount !== 1) throw new Error('Көрсөтүлгөн email менен администратор табылган жок.');
    await client.query('COMMIT');
    return result.rows[0].id;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw error;
  } finally { client.release(); }
}

function promptVisible(promptText) {
  const readline = require('node:readline/promises');
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
  return terminal.question(promptText).finally(() => terminal.close());
}

function promptHidden(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Сырсөздү жашыруун киргизүү үчүн интерактивдүү терминал керек.'));
      return;
    }
    let value = '';
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') return finish(new Error('Жокко чыгарылды.'));
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    stdout.write(promptText);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function promptConfirmedPassword() {
  const password = await promptHidden('Жаңы сырсөз (кеминде 12 символ): ');
  const confirmation = await promptHidden('Сырсөздү кайталаңыз: ');
  if (password !== confirmation) throw new Error('Сырсөздөр дал келген жок.');
  return password;
}

module.exports = {
  normalizeEmail,
  createAdminAccount,
  resetAdminPassword,
  promptVisible,
  promptConfirmedPassword
};