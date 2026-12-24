import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { redmineFixture } from './fixture.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const origin = 'http://127.0.0.1:8790';
const fixture = await redmineFixture();
await mkdir(`${root}.cloudflare`, { recursive: true });
const state = await mkdtemp(`${root}.cloudflare/worker-smoke-`);
const children = [];
const stopped = new WeakSet();
let logs = '';
function start(args) {
  const child = spawn(process.execPath, [`${root}node_modules/wrangler/bin/wrangler.js`, ...args], {
    cwd: root,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      WRANGLER_LOG_PATH: `${root}.cloudflare/logs`,
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_HIDE_BANNER: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (v) => {
    logs += v;
  });
  child.stderr.on('data', (v) => {
    logs += v;
  });
  children.push(child);
  return child;
}
async function stop(child) {
  stopped.add(child);
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  if (process.platform === 'win32')
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {}
  }
  await exited;
}
async function ready(url, fn = (body) => body.runtime === 'cloudflare-worker') {
  for (let i = 0; i < 150; i++) {
    try {
      const response = await fetch(url);
      const body = await response.json();
      if (response.ok && fn(body)) return;
    } catch {}
    if (children.some((c) => !stopped.has(c) && c.exitCode !== null && c.exitCode !== 0))
      throw new Error(logs);
    await delay(200);
  }
  throw new Error(`Worker runtime did not start. ${logs}`);
}
const backendArgs = [
  'dev',
  '--config',
  'wrangler.worker.json',
  '--local',
  '--ip',
  '127.0.0.1',
  '--port',
  '8791',
  '--inspector-port',
  '9236',
  '--var',
  'LOCAL_DEV:true',
  '--var',
  `PUBLIC_ORIGIN:${origin}`,
  '--var',
  `TEST_REDMINE_ORIGIN:${fixture.base}`,
  '--persist-to',
  state,
];
const headers = (cookie) => ({
  Origin: origin,
  'Content-Type': 'application/json',
  ...(cookie ? { Cookie: cookie } : {}),
});
const call = (path, cookie, options = {}) =>
  fetch(`${origin}${path}`, { ...options, headers: { ...headers(cookie), ...options.headers } });
async function body(response, status = 200) {
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return data;
}
try {
  let backend = start(backendArgs);
  await ready('http://127.0.0.1:8791/api/health');
  start([
    'pages',
    'dev',
    'apps/web/dist',
    '--ip',
    '127.0.0.1',
    '--port',
    '8790',
    '--inspector-port',
    '9235',
  ]);
  await ready(`${origin}/api/health`);
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await body(await call('/api/auth/me'))).profile, null);
  await body(
    await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }),
    403,
  );
  let response = await call('/api/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'demo', password: 'valid' }),
  });
  const login = await body(response);
  assert.equal(login.profile.id, 42);
  assert.ok(!JSON.stringify(login).includes(fixture.key()));
  let cookie = response.headers.getSetCookie()[0]?.split(';')[0];
  assert.ok(cookie?.startsWith('reskin_session='));
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const month = await body(await call('/api/calendar?month=2026-12', cookie));
  assert.deepEqual(
    month.entries.map((e) => e.id),
    [1, 2, 5],
  );
  const editor = await body(await call('/api/issues/11/editor', cookie));
  assert.equal(editor.lockVersion, '4');
  assert.ok(!JSON.stringify(editor).includes('csrf&fixture'));
  const saved = await body(
    await call('/api/issues/11', cookie, {
      method: 'PATCH',
      body: JSON.stringify({
        lockVersion: editor.lockVersion,
        changes: [{ key: 'issue[subject]', values: ['Worker renamed'] }],
      }),
    }),
  );
  assert.equal(saved.issue.subject, 'Worker renamed');
  const completed = await body(
    await call('/api/issues/11/complete', cookie, { method: 'POST', body: '{}' }),
  );
  assert.equal(completed.issue.done_ratio, 100);
  assert.equal(completed.issue.status.id, 77);
  assert.equal(
    (await body(await call('/api/issues/11/complete', cookie, { method: 'POST', body: '{}' })))
      .updated,
    false,
  );
  const form = await body(await call('/api/issues/11/time-log', cookie));
  assert.equal(form.defaultActivity, '5');
  const logged = await body(
    await call('/api/issues/11/time-log', cookie, {
      method: 'POST',
      body: JSON.stringify({
        spentOn: '2026-12-01',
        hours: 2,
        activityId: 5,
        comments: 'runtime fixture',
      }),
    }),
  );
  assert.equal(logged.entry.hours, 2);
  assert.equal((await body(await call('/api/reports/time/options', cookie))).columns.length, 2);
  assert.equal(
    (await body(await call('/api/reports/time/options/user_id', cookie)))[0].value,
    'me',
  );
  const report = await body(
    await call('/api/reports/time', cookie, {
      method: 'POST',
      body: JSON.stringify({ columns: 'month', criterion: 'project', filters: [] }),
    }),
  );
  assert.equal(report.totals.at(-1), '2:30');
  assert.equal((await body(await call('/api/tasks/options', cookie))).filters.length, 4);
  assert.equal((await body(await call('/api/tasks/options/author_id', cookie)))[0].value, 'me');
  const tasks = await body(
    await call('/api/tasks', cookie, {
      method: 'POST',
      body: JSON.stringify({
        related: ['assigned_to_id', 'author_id', 'watcher_id'],
        filters: [{ key: 'status_id', operator: 'o', values: [] }],
        sort: 'updated_on:desc',
        offsets: [],
      }),
    }),
  );
  assert.deepEqual([tasks.total, tasks.tasks[0].id], [1, 11]);
  assert.ok((await body(await call('/api/team/options', cookie))).filters.length);
  const team = await body(
    await call('/api/team', cookie, {
      method: 'POST',
      body: JSON.stringify({ month: '2026-12', filters: [], offset: 0 }),
    }),
  );
  assert.equal(new Set(team.entries.map((entry) => entry.user.id)).size, 2);
  const found = await body(
    await call('/api/team/issues', cookie, { method: 'POST', body: JSON.stringify({ ids: [11] }) }),
  );
  assert.equal(found[0].id, 11);
  const subtaskForm = await body(await call('/api/issues/11/subtasks?trackerId=5', cookie));
  assert.equal(subtaskForm.parentAllowed, true);
  const subtask = await body(
    await call('/api/issues/11/subtasks', cookie, {
      method: 'POST',
      body: JSON.stringify({
        trackerId: 5,
        changes: [
          { key: 'issue[subject]', values: ['Runtime subtask'] },
          { key: 'issue[custom_field_values][12]', values: ['MB'] },
        ],
      }),
    }),
  );
  assert.deepEqual(subtask.task.parent, { id: 11 });
  const projects = await body(
    await call(
      '/api/projects/explorer?onlyMine=true&includeInactive=false&createdSince=2026-10-01&projectIds=1',
      cookie,
    ),
  );
  assert.deepEqual(
    projects.projects.map((p) => p.id),
    [1, 2],
  );
  assert.equal(projects.tasks[0].spent_hours, 8);
  fixture.mode.forbidden = true;
  await body(await call('/api/issues/11', cookie), 403);
  fixture.mode.forbidden = false;
  assert.equal((await body(await call('/api/auth/me', cookie))).profile.id, 42);
  await body(
    await call('/api/auth/login', cookie, {
      method: 'POST',
      body: JSON.stringify({ username: 'demo', password: 'wrong' }),
    }),
    401,
  );
  assert.equal((await body(await call('/api/auth/me', cookie))).profile.id, 42);
  response = await call('/api/auth/login', cookie, {
    method: 'POST',
    body: JSON.stringify({ username: 'demo', password: 'valid' }),
  });
  await body(response);
  const replacement = response.headers.getSetCookie()[0].split(';')[0];
  assert.notEqual(replacement, cookie);
  await body(await call('/api/auth/me', cookie), 401);
  cookie = replacement;
  response = await call('/api/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'second', password: 'valid' }),
  });
  await body(response);
  const second = response.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await body(await call('/api/auth/me', second))).profile.id, 43);
  assert.equal((await body(await call('/api/auth/me', cookie))).profile.id, 42);
  // Persisted sessions must survive a fresh workerd process, not just a JS cache.
  await stop(backend);
  backend = start(backendArgs);
  await ready('http://127.0.0.1:8791/api/health');
  let restored = false;
  for (let i = 0; i < 50; i++) {
    try {
      const r = await call('/api/auth/me', cookie);
      if (r.ok && (await r.json()).profile.id === 42) {
        restored = true;
        break;
      }
    } catch {}
    await delay(200);
  }
  assert.ok(restored, 'Session was not restored after worker restart');
  if (process.env.WORKER_BROWSER_SMOKE === '1') {
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
      const page = await browser.newPage();
      await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
      await page.goto(origin);
      await page.getByLabel('Tên đăng nhập', { exact: true }).fill('demo');
      await page.getByLabel('Mật khẩu', { exact: true }).fill('valid');
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await page.getByRole('heading', { name: 'Xin chào, Demo User.' }).waitFor();
      await page.getByRole('button', { name: 'Calendar', exact: true }).click();
      await page.getByText('Worker renamed', { exact: false }).first().waitFor();
      console.log(
        'PASS actual Chrome UI: login and Calendar through Pages + Worker + SQLite session, no Rust/Tunnel.',
      );
    } finally {
      await browser.close();
    }
  }
  await body(await call('/api/auth/logout', cookie, { method: 'POST', body: '{}' }));
  await body(await call('/api/auth/me', cookie), 401);
  assert.equal((await body(await call('/api/auth/me', second))).profile.id, 43);
  console.log(
    'PASS serverless runtime: Pages service binding, Worker auth/session rotation/isolation/restart/logout, Calendar, editor/complete/log time, projects, errors and cookies. No Rust gateway/Tunnel used.',
  );
} finally {
  for (const child of [...children].reverse()) await stop(child);
  await fixture.close();
  await rm(state, { recursive: true, force: true });
}
