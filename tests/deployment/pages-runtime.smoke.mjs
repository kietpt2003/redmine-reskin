import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const root = fileURLToPath(new URL('../../', import.meta.url));
const calls = [];
const upstream = http.createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  calls.push({
    url: req.url,
    method: req.method,
    origin: req.headers.origin,
    cookie: req.headers.cookie,
    body,
  });
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/auth/login'))
    res.setHeader('Set-Cookie', [
      'reskin_session=fixture; Path=/; HttpOnly; SameSite=Strict',
      'second=fixture; Path=/',
    ]);
  res.end(JSON.stringify({ status: 'ok', fixture: true }));
});
await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
let logs = '';
const child = spawn(process.execPath, ['scripts/cloudflare.mjs', 'dev'], {
  cwd: root,
  env: { ...process.env, GATEWAY_BIND: `127.0.0.1:${upstream.address().port}` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', (part) => {
  logs += part;
});
child.stderr.on('data', (part) => {
  logs += part;
});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(logs);
    try {
      const r = await fetch('http://127.0.0.1:8790/api/health');
      if (r.ok && (await r.json()).fixture) {
        ready = true;
        break;
      }
    } catch {}
    await delay(300);
  }
  assert.ok(ready, `Pages runtime failed to proxy fixture. ${logs}`);
  const response = await fetch('http://127.0.0.1:8790/api/auth/login?fixture=yes', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:8790',
      'Content-Type': 'application/json',
      Cookie: 'reskin_session=old',
    },
    body: '{"username":"fixture","password":"fixture"}',
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const call = calls.find((call) => call.method === 'POST');
  assert.equal(call.url, '/api/auth/login?fixture=yes');
  assert.equal(call.origin, 'http://127.0.0.1:8790');
  assert.equal(call.cookie, 'reskin_session=old');
  assert.equal((await fetch('http://127.0.0.1:8790/')).status, 200);
  const rejected = await fetch('http://127.0.0.1:8790/api/auth/logout', { method: 'POST' });
  assert.equal(rejected.status, 403);
  console.log(
    'PASS Wrangler/workerd runtime: static HTML, API proxy, Origin/body/cookies, two Set-Cookie headers, no-store and CSRF rejection.',
  );
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) =>
    child.exitCode !== null ? resolve() : child.once('exit', resolve),
  );
  await new Promise((resolve) => upstream.close(resolve));
}
