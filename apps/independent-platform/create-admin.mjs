import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { openStore } from './store.mjs';

const email = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD;
if (!email || !password) throw Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in the process environment; do not pass credentials as command arguments.');
const path = process.env.DB_PATH || 'data/platform.sqlite';
mkdirSync(dirname(path), { recursive: true });
const store = openStore(path);
try { const admin = store.createUser(email, password, 'admin'); console.log(`Created admin account ${admin.email}`); }
finally { store.close(); }
