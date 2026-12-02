import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openStore } from './store.mjs';

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith('--'));
if (!file || args.some((arg) => arg.startsWith('--') && arg !== '--publish')) {
  console.error('Usage: node import-products.mjs products.json [--publish]');
  process.exit(2);
}
const email = process.env.IMPORT_ADMIN_EMAIL;
const password = process.env.IMPORT_ADMIN_PASSWORD;
if (!email || !password) {
  console.error('Set IMPORT_ADMIN_EMAIL and IMPORT_ADMIN_PASSWORD for an existing admin account.');
  process.exit(2);
}
let rows;
try { rows = JSON.parse(readFileSync(resolve(file), 'utf8')); }
catch { console.error('Input must be a readable JSON array.'); process.exit(2); }
const store = openStore(process.env.DB_PATH || 'data/platform.sqlite');
try {
  const { user } = store.login(email, password);
  const result = store.importProducts(user, rows, { publish: args.includes('--publish') });
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(`${error.code || 'import_failed'}: ${error.message}`);
  process.exitCode = 1;
} finally { store.close(); }
