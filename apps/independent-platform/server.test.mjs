import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

test('HTTP auth, origin guard and payment gate', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'sm-platform-'));
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url),
    env: { ...process.env, PORT: String(port), DB_PATH: join(tmp, 'test.sqlite'), PUBLIC_ORIGIN: origin }, stdio: 'ignore' });
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try { if ((await fetch(`${origin}/api/health`)).ok) { ready = true; break; } } catch { /* startup */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'server started');
    const json = { 'content-type': 'application/json', origin };
    const register = await fetch(`${origin}/api/register`, { method: 'POST', headers: json, body: JSON.stringify({ email: 'buyer@example.test', password: 'a-long-test-password' }) });
    assert.equal(register.status, 201);
    const login = await fetch(`${origin}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ email: 'buyer@example.test', password: 'a-long-test-password' }) });
    assert.equal(login.status, 200);
    const session = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await fetch(`${origin}/api/me`, { headers: { cookie: session } })).json()).user.email, 'buyer@example.test');
    assert.equal((await fetch(`${origin}/api/admin/orders`, { headers: { cookie: session } })).status, 403);
    assert.equal((await fetch(`${origin}/api/checkout/global`, { method: 'POST', headers: { ...json, cookie: session }, body: '{}' })).status, 503);
    assert.equal((await fetch(`${origin}/api/logout`, { method: 'POST', headers: { ...json, cookie: session, origin: 'https://foreign.example' } })).status, 403);
  } finally {
    child.kill();
    await new Promise((resolve) => child.once('exit', resolve));
    rmSync(tmp, { recursive: true, force: true });
  }
});
