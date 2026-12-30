import test from 'node:test';
import assert from 'node:assert/strict';
import { Redmine } from '../../apps/worker/src/redmine.ts';
import { RedmineApi, monthRange, validDate } from '../../apps/worker/src/api.ts';
import { RedmineSessionObject } from '../../apps/worker/src/session.ts';
import { reportFilterOptions, reportOptions, timeReport } from '../../apps/worker/src/reports.ts';
import { teamEntries, teamIssues, teamOptions } from '../../apps/worker/src/team.ts';
import {
  projectTasks,
  taskFilterOptions,
  taskList,
  taskOptions,
} from '../../apps/worker/src/tasks.ts';
import { redmineFixture } from './fixture.mjs';

async function fixture(t) {
  const mock = await redmineFixture();
  t.after(() => mock.close());
  const client = new Redmine(undefined, mock.base);
  return { ...mock, client, api: new RedmineApi(client) };
}
const credentials = () => ({ username: 'demo', password: 'valid' });

test('login verifies CSRF/cookies and profile, clears password and never serializes credentials', async (t) => {
  const f = await fixture(t);
  const input = credentials();
  const profile = await f.client.login(input);
  assert.deepEqual(profile, { id: 42, login: 'demo', displayName: 'Demo User' });
  assert.equal(input.password, '');
  const snapshot = f.client.snapshot(Date.now() + 60000);
  assert.ok(!JSON.stringify(snapshot).includes('password'));
  const restored = new Redmine(snapshot, f.base);
  assert.equal((await restored.profile()).id, 42);
  const issue = await new RedmineApi(restored).issue(11);
  assert.equal(issue.subject, 'Task 11');
  assert.ok(
    f.calls.some(
      (call) => call.path === '/issues/11.json' && call.headers['x-redmine-api-key'] === f.key(),
    ),
  );
});

test('bad credentials, two factor and cross-origin redirect fail without following another host', async (t) => {
  const f = await fixture(t);
  f.mode.failLogin = true;
  await assert.rejects(f.client.login(credentials()), (e) => e.code === 'INVALID_CREDENTIALS');
  f.mode.failLogin = false;
  f.mode.twoFactor = true;
  await assert.rejects(f.client.login(credentials()), (e) => e.code === 'TWO_FACTOR_REQUIRED');
  f.mode.twoFactor = false;
  f.mode.crossRedirect = true;
  await assert.rejects(f.client.login(credentials()), (e) => e.code === 'UNEXPECTED_RESPONSE');
});

test('calendar paginates actual server size and filters month/user; comments normalize null', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const month = await f.api.calendar('2026-12');
  assert.deepEqual(
    month.entries.map((e) => e.id),
    [1, 2, 5],
  );
  assert.equal(month.entries[0].comments, '');
  const calls = f.calls.filter((c) => c.path === '/time_entries.json');
  assert.deepEqual(
    calls.map((c) => c.query.get('offset')),
    ['0', '2', '4'],
  );
  assert.equal(calls[0].query.get('user_id'), '42');
  assert.equal(calls[0].query.get('to'), '2026-12-31');
  assert.deepEqual(monthRange('2024-02'), ['2024-02-01', '2024-02-29']);
  assert.equal(validDate('2026-02-29'), false);
  await assert.rejects(f.api.calendar('2026-13'), (e) => e.code === 'INVALID_INPUT');
});

test('API key refresh retries only a rejected GET and accounts retain isolated jars/keys', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  await f.api.issue(11);
  f.mode.keyVersion = 2;
  await f.api.issue(11);
  assert.equal(f.calls.filter((c) => c.path === '/my/api_key').length, 2);
  const other = new Redmine(undefined, f.base);
  await other.login({ username: 'second', password: 'valid' });
  assert.equal((await other.profile()).id, 43);
  await new RedmineApi(other).issue(11);
  assert.notEqual(other.snapshot(0).apiKey, f.client.snapshot(0).apiKey);
});

test('editor comes from actual form, validates optimistic lock and sends only changed fields', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const editor = await f.api.editor(11);
  assert.equal(editor.fields.length, 5);
  assert.equal(editor.fields[0].label, 'Subject');
  assert.equal(editor.lockVersion, '4');
  assert.equal(editor.fields[1].options.length, 2);
  assert.equal(editor.fields.at(-1).multiple, true);
  await assert.rejects(
    f.api.update(11, { lockVersion: '3', changes: [{ key: 'issue[subject]', values: ['New'] }] }),
    (e) => e.code === 'CONFLICT',
  );
  await assert.rejects(
    f.api.update(11, { lockVersion: '4', changes: [{ key: 'issue[admin]', values: ['yes'] }] }),
    (e) => e.code === 'VALIDATION_FAILED',
  );
  await assert.rejects(
    f.api.update(11, { lockVersion: '4', changes: [{ key: 'issue[status_id]', values: ['99'] }] }),
    (e) => e.code === 'VALIDATION_FAILED',
  );
  assert.equal(f.writes.length, 0);
  const saved = await f.api.update(11, {
    lockVersion: '4',
    changes: [{ key: 'issue[subject]', values: ['New'] }],
  });
  assert.equal(saved.issue.subject, 'New');
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0].params.has('issue[done_ratio]'), false);
});

test('completion uses workflow status, updates only incorrect fields, skips completed and rejects unsupported', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const result = await f.api.complete(11);
  assert.equal(result.issue.status.id, 77);
  assert.equal(result.issue.done_ratio, 100);
  assert.equal(result.warning, null);
  assert.equal((await f.api.complete(11)).updated, false);
  assert.equal(f.writes.length, 1);
  f.issues.get(12).done_ratio = 100;
  await f.api.complete(12);
  assert.equal(f.writes.at(-1).params.has('issue[done_ratio]'), false);
  f.mode.unsupported = true;
  await assert.rejects(f.api.complete(13), (e) => e.code === 'VALIDATION_FAILED');
});

test('permission/validation errors preserve session; failed reload after write returns saved warning', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  f.mode.rejectWrite = true;
  await assert.rejects(
    f.api.complete(11),
    (e) => e.code === 'VALIDATION_FAILED' && e.message.includes('Required custom'),
  );
  assert.equal((await f.client.profile()).id, 42);
  f.mode.rejectWrite = false;
  f.mode.forbidden = true;
  await assert.rejects(f.api.issue(11), (e) => e.code === 'PERMISSION_DENIED');
  f.mode.forbidden = false;
  f.mode.reloadFailure = true;
  const result = await f.api.complete(11);
  assert.equal(result.updated, true);
  assert.equal(result.issue, null);
  assert.ok(result.warning);
  assert.equal(f.writes.length, 1);
});

test('time logging validates input, returns project activities and never retries a mutation', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const form = await f.api.timeLogForm(11);
  assert.deepEqual(
    form.activities.map((a) => a.value),
    ['5', '6'],
  );
  assert.equal(form.defaultActivity, '5');
  const valid = { spentOn: '2026-12-01', hours: 2, activityId: 5, comments: 'review' };
  await assert.rejects(
    f.api.logTime(11, { ...valid, hours: 25 }),
    (e) => e.code === 'INVALID_INPUT',
  );
  const result = await f.api.logTime(11, valid);
  assert.equal(result.entry.hours, 2);
  assert.equal(f.logs.length, 1);
  f.mode.logStatus = 401;
  await assert.rejects(f.api.logTime(11, valid), (e) => e.code === 'PERMISSION_DENIED');
  assert.equal(
    f.calls.filter((c) => c.path === '/time_entries.json' && c.method === 'POST').length,
    2,
  );
});

test('subtasks use the actual form, keep the parent and are created exactly once', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const first = await f.api.subtaskForm(11, null);
  assert.equal(first.trackerId, 3);
  assert.equal(first.parentAllowed, false);
  const form = await f.api.subtaskForm(11, 5);
  assert.equal(form.parentAllowed, true);
  assert.deepEqual(
    form.fields.map((field) => [field.label, field.required]),
    [
      ['Subject', true],
      ['Ưu tiên', false],
      ['Team', true],
    ],
  );
  const subject = { key: 'issue[subject]', values: ['New subtask'] };
  const team = { key: 'issue[custom_field_values][12]', values: ['MB'] };
  for (const bad of [
    { trackerId: 3, changes: [subject, team] },
    { trackerId: 9, changes: [subject, team] },
    { trackerId: 5, changes: [subject] },
    { trackerId: 5, changes: [subject, team, { key: 'issue[admin]', values: ['no'] }] },
    { trackerId: 5, changes: [subject, team, { key: 'issue[parent_issue_id]', values: ['12'] }] },
  ])
    await assert.rejects(f.api.createSubtask(11, bad), (e) => e.code === 'VALIDATION_FAILED');
  assert.equal(f.created.length, 0);

  const input = { trackerId: 5, changes: [subject, team] };
  const saved = await f.api.createSubtask(11, input);
  assert.equal(saved.id, 101);
  assert.equal(saved.task.subject, 'New subtask');
  assert.deepEqual(saved.task.parent, { id: 11 });
  assert.deepEqual(Object.fromEntries(f.created[0]), {
    authenticity_token: 'csrf&fixture',
    'issue[tracker_id]': '5',
    'issue[parent_issue_id]': '11',
    'issue[subject]': 'New subtask',
    'issue[priority_id]': '2',
    'issue[custom_field_values][12]': 'MB',
  });

  f.mode.rejectWrite = true;
  await assert.rejects(
    f.api.createSubtask(11, input),
    (e) => e.code === 'VALIDATION_FAILED' && e.message === 'Due date is invalid',
  );
  f.mode.rejectWrite = false;
  f.mode.brokenCreate = true;
  await assert.rejects(f.api.createSubtask(11, input), (e) => e.code === 'UPSTREAM_UNAVAILABLE');
  assert.equal(f.created.length, 3);
});

test('project explorer filters ancestors/descendants, inactive status, dates and assignment', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const result = await f.api.explorer({
    onlyMine: true,
    includeInactive: false,
    createdSince: '2026-10-01',
    projectIds: [1],
  });
  assert.deepEqual(
    result.projects.map((p) => p.id),
    [1, 2],
  );
  assert.equal(result.tasks[0].spent_hours, 8);
  const call = f.calls.find((c) => c.path === '/issues.json');
  assert.equal(call.query.get('op[status_id]'), '*');
  assert.deepEqual(call.query.getAll('v[project_id][]'), ['1', '2']);
  assert.equal(call.query.get('v[assigned_to_id][]'), 'me');
  assert.deepEqual(
    await f.api.explorer({
      onlyMine: false,
      includeInactive: false,
      createdSince: null,
      projectIds: [],
    }),
    { projects: [], tasks: [] },
  );
});

test('light project view lists projects without issues and reads one page of 25 per request', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  assert.deepEqual(await f.api.projectList(), [
    { id: 1, name: 'Parent', parent: null, status: 1 },
    { id: 2, name: 'Child', parent: { id: 1 }, status: 1 },
  ]);
  const sent = () => f.calls.filter((c) => c.path === '/issues.json');
  assert.equal(sent().length, 0);
  f.mode.related = { assigned_to_id: [1, 60] };
  const query = {
    projectId: 1,
    onlyMine: true,
    onlyOpen: true,
    createdSince: '2026-10-01',
    search: ' login ',
    offset: 0,
  };
  const first = await projectTasks(f.client, query);
  assert.deepEqual([first.tasks.length, first.total, first.next], [25, 60, [25]]);
  assert.equal(first.tasks[0].description, undefined);
  assert.equal(sent().length, 1);
  const params = sent()[0].query;
  assert.equal(params.get('limit'), '25');
  assert.deepEqual(params.getAll('v[project_id][]'), ['1']);
  assert.equal(params.get('op[status_id]'), 'o');
  assert.equal(params.get('v[created_on][]'), '2026-10-01');
  assert.equal(params.get('v[subject][]'), 'login');
  const last = await projectTasks(f.client, { ...query, offset: 50 });
  assert.deepEqual([last.tasks.length, last.next], [10, [null]]);
  assert.equal(sent().length, 2);
  for (const patch of [
    { projectId: 0 },
    { offset: -1 },
    { createdSince: '2026-02-30' },
    { search: 'x'.repeat(256) },
    { limit: 500 },
  ])
    await assert.rejects(
      projectTasks(f.client, { ...query, ...patch }),
      (e) => e.code === 'INVALID_INPUT',
    );
  assert.equal(sent().length, 2);
});

test('spent time report reads Redmine options, sends valid filters and keeps hours aligned', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const options = await reportOptions(f.client);
  assert.deepEqual(
    options.filters.map((filter) => [filter.key, filter.remote]),
    [
      ['spent_on', false],
      ['user_id', true],
      ['activity_id', false],
    ],
  );
  assert.deepEqual(options.filters[2].options[0], { label: 'Dev }; "x"', value: '9' });
  assert.deepEqual(options.criteria, [{ value: 'project', label: 'Project' }]);
  assert.equal((await reportFilterOptions(f.client, 'user_id'))[1].value, '42');
  await assert.rejects(reportFilterOptions(f.client, '../x'), (e) => e.code === 'INVALID_INPUT');

  const date = { key: 'spent_on', operator: '><', values: ['2026-12-01', '2026-12-31'] };
  const user = { key: 'user_id', operator: '=', values: ['me'] };
  const query = (...filters) => ({ columns: 'month', criterion: 'project', filters });
  const sent = () => f.calls.filter((c) => c.query.has('set_filter'));
  for (const bad of [
    { ...query(), columns: 'hour' },
    query({ ...date, values: ['2026-12-31', '2026-12-01'] }),
    query({ ...date, values: ['2026-12-01'] }),
    query({ ...user, values: [' '] }),
    query({ ...user, operator: 'drop' }),
    query(user, user),
  ])
    await assert.rejects(timeReport(f.client, bad), (e) => e.code === 'INVALID_INPUT');
  assert.equal(sent().length, 0);

  const report = await timeReport(f.client, query(date, user));
  assert.deepEqual(report.rows, [{ name: 'Hub & Agent', hours: ['', '2:30', '2:30'] }]);
  assert.deepEqual(report.totals, ['', '2:30', '2:30']);
  const params = sent()[0].query;
  assert.deepEqual(params.getAll('f[]'), ['spent_on', 'user_id', '']);
  assert.deepEqual(params.getAll('v[spent_on][]'), date.values);
  assert.equal(params.get('op[user_id]'), '=');

  f.mode.reportPage = '<select id="columns"></select>';
  assert.deepEqual((await timeReport(f.client, query())).rows, []);
  f.mode.reportPage = '<div id="errorExplanation"><li>User cannot be blank</li></div>';
  await assert.rejects(
    timeReport(f.client, query()),
    (e) => e.code === 'VALIDATION_FAILED' && e.message === 'User cannot be blank',
  );
  f.mode.reportPage = '<h1>Home</h1>';
  await assert.rejects(timeReport(f.client, query()), (e) => e.code === 'UNEXPECTED_RESPONSE');
});

test('task list offers every Redmine filter with its group, order and operators', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const options = await taskOptions(f.client);
  assert.deepEqual(
    options.filters.map((filter) => [filter.key, filter.group, filter.remote]),
    [
      ['status_id', '', false],
      ['author_id', '', true],
      ['due_date', 'Date', false],
      ['cf_7', '', false],
    ],
  );
  assert.deepEqual(options.operators[0], {
    kind: 'list_status',
    operators: [
      { value: 'o', label: 'open' },
      { value: '=', label: 'is' },
      { value: '!', label: 'is not' },
    ],
  });
  assert.deepEqual(options.projects[1], { label: '» [Agent];', value: '2' });
  assert.equal((await taskFilterOptions(f.client, 'author_id'))[0].value, 'me');
  assert.equal(f.calls.at(-1).query.get('type'), 'IssueQuery');
  await assert.rejects(taskFilterOptions(f.client, '../x'), (e) => e.code === 'INVALID_INPUT');
});

test('related tasks are merged once in order, counted exactly and invalid queries never sent', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  f.mode.related = { assigned_to_id: [1, 120], author_id: [101, 130], watcher_id: [111, 115] };
  const all = ['assigned_to_id', 'author_id', 'watcher_id'];
  const query = (patch) => ({
    related: all,
    filters: [],
    sort: 'updated_on:desc',
    offsets: [],
    ...patch,
  });
  const ids = (page) => page.tasks.map((task) => task.id);
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const sent = () => f.calls.filter((c) => c.path === '/issues.json');
  const filter = (key, operator, ...values) => ({ filters: [{ key, operator, values }] });
  for (const bad of [
    { related: ['project_id'] },
    { related: ['author_id', 'author_id'] },
    { sort: 'subject' },
    { offsets: [0] },
    { offsets: [0, null, -1] },
    { extra: 1 },
    filter('author_id', '=', 'me'),
    filter('status_id', '='),
    filter('status_id', 'o', '1'),
    filter('status_id', 'drop', '1'),
    filter('due_date', '><', '2026-12-01'),
    filter('due_date', 't+', ' '),
  ])
    await assert.rejects(taskList(f.client, query(bad)), (e) => e.code === 'INVALID_INPUT');
  assert.equal(sent().length, 0);

  const first = await taskList(f.client, query());
  assert.equal(first.total, 130);
  // Assigned tasks 1-20 are unread, so nothing older than 21 can be shown yet.
  assert.deepEqual(ids(first), range(21, 130).reverse());
  assert.deepEqual(first.next, [100, null, null]);
  assert.ok(!JSON.stringify(first).includes('Not needed'));
  const count = sent().length;
  const last = await taskList(f.client, query({ offsets: first.next }));
  assert.equal(last.total, null);
  assert.deepEqual(ids(last), range(1, 20).reverse());
  assert.deepEqual(last.next, [null, null, null]);
  // Finished lists are not read again.
  assert.equal(sent().length, count + 1);
  const oldest = await taskList(f.client, query({ sort: 'created_on:asc' }));
  assert.deepEqual(ids(oldest), range(1, 100));
  assert.deepEqual(oldest.next, [100, 0, 0]);

  const before = sent().length;
  const one = await taskList(
    f.client,
    query({ related: ['author_id'], ...filter('status_id', '=', '1', '2') }),
  );
  assert.equal(one.total, 30);
  assert.equal(sent().length, before + 1);
  const params = sent().at(-1).query;
  assert.deepEqual(params.getAll('f[]'), ['status_id', 'author_id', '']);
  assert.deepEqual(params.getAll('v[status_id][]'), ['1', '2']);
  assert.equal(params.get('v[author_id][]'), 'me');
  assert.equal(params.get('sort'), 'updated_on:desc,id:desc');
  await assert.rejects(
    taskList(f.client, query({ related: [], ...filter('broken', '*') })),
    (e) => e.code === 'VALIDATION_FAILED' && e.message === 'Broken is invalid',
  );
});

test('team calendar reads chosen people in parts and looks up their issues together', async (t) => {
  const f = await fixture(t);
  await f.client.login(credentials());
  const user = (...values) => ({ key: 'user_id', operator: '=', values });
  const query = (filters, patch) => ({ month: '2026-12', filters, offset: 0, ...patch });
  const sent = () => f.calls.filter((c) => c.path === '/time_entries.json');
  const options = await teamOptions(f.client);
  assert.ok(options.filters.some((filter) => filter.key === 'user_id' && filter.remote));

  for (const bad of [
    query([user()]),
    query([user('me'), user('99')]),
    query([{ key: 'spent_on', operator: 't', values: [] }]),
    query([], { offset: -1 }),
    query([], { month: '2026-13' }),
    query([], { extra: 1 }),
    query(null),
  ])
    await assert.rejects(teamEntries(f.client, bad), (e) => e.code === 'INVALID_INPUT');
  assert.equal(sent().length, 0);

  const everyone = await teamEntries(f.client, query([]));
  assert.deepEqual(
    everyone.entries.map((e) => [e.id, e.user.id]),
    [
      [1, 42],
      [2, 42],
      [3, 99],
      [5, 42],
    ],
  );
  assert.deepEqual([everyone.total, everyone.next], [4, null]);
  const params = sent()[0].query;
  assert.deepEqual(params.getAll('f[]'), ['spent_on', '']);
  assert.deepEqual(params.getAll('v[spent_on][]'), ['2026-12-01', '2026-12-31']);
  const other = await teamEntries(f.client, query([user('99')]));
  assert.deepEqual(
    other.entries.map((e) => e.id),
    [3],
  );

  f.mode.repeat = 6;
  const before = sent().length;
  const part = await teamEntries(f.client, query([]));
  assert.deepEqual([part.entries.length, part.total, part.next], [20, 24, 20]);
  assert.equal(sent().length, before + 10);
  const rest = await teamEntries(f.client, query([], { offset: 20 }));
  assert.deepEqual([rest.entries.length, rest.next], [4, null]);

  const issues = await teamIssues(f.client, { ids: [11, 12] });
  assert.deepEqual(
    issues.map((issue) => issue.id),
    [11],
  );
  assert.equal(f.calls.at(-1).query.get('issue_id'), '11,12');
  await assert.rejects(
    teamIssues(f.client, { ids: [77] }),
    (e) => e.code === 'UNEXPECTED_RESPONSE',
  );
  for (const ids of [[], [0], ['1'], Array.from({ length: 101 }, (_, i) => i + 1)])
    await assert.rejects(teamIssues(f.client, { ids }), (e) => e.code === 'INVALID_INPUT');
});

test('Durable Object restores isolated sessions without persisting password and purges logout/expiry', async (t) => {
  const f = await fixture(t);
  const data = new Map();
  let alarm = null;
  const storage = {
    get: async (k) => structuredClone(data.get(k)),
    put: async (k, v) => data.set(k, structuredClone(v)),
    deleteAll: async () => data.clear(),
    deleteAlarm: async () => {
      alarm = null;
    },
    setAlarm: async (v) => {
      alarm = v;
    },
  };
  const env = {
    PUBLIC_ORIGIN: 'http://127.0.0.1:8790',
    LOCAL_DEV: 'true',
    TEST_REDMINE_ORIGIN: f.base,
  };
  const object = new RedmineSessionObject({ storage }, env);
  const response = await object.fetch(
    new Request('https://session.internal/internal/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials()),
    }),
  );
  assert.equal(response.status, 200);
  assert.ok(alarm > Date.now());
  assert.ok(!JSON.stringify([...data]).includes('password'));
  const restored = new RedmineSessionObject({ storage }, env);
  assert.equal(
    (await restored.fetch(new Request('https://pages.example/api/auth/me'))).status,
    200,
  );
  await restored.fetch(new Request('https://session.internal/internal/logout', { method: 'POST' }));
  assert.equal(data.size, 0);
  assert.equal(alarm, null);
  assert.equal(
    (await restored.fetch(new Request('https://pages.example/api/calendar?month=2026-12'))).status,
    401,
  );
});

test('login throttle serializes concurrent attempts and clears its bucket on alarm', async () => {
  const data = new Map();
  const storage = {
    get: async (key) => structuredClone(data.get(key)),
    put: async (key, value) => data.set(key, structuredClone(value)),
    deleteAll: async () => data.clear(),
    deleteAlarm: async () => {},
    setAlarm: async () => {},
  };
  const object = new RedmineSessionObject(
    { storage },
    { PUBLIC_ORIGIN: 'https://example.pages.dev' },
  );
  const requests = await Promise.all(
    Array.from({ length: 11 }, () =>
      object.fetch(new Request('https://session.internal/internal/throttle', { method: 'POST' })),
    ),
  );
  assert.equal(requests.filter((r) => r.status === 200).length, 10);
  assert.equal(requests.at(-1).status, 429);
  await object.alarm();
  assert.equal(data.size, 0);
  assert.equal(
    (
      await object.fetch(
        new Request('https://session.internal/internal/throttle', { method: 'POST' }),
      )
    ).status,
    200,
  );
});

test('expired session purges persisted cookies and key before any upstream call', async () => {
  const data = new Map([
    [
      'session',
      {
        jar: { fixture: 'must not deserialize' },
        apiKey: 'fixture-secret',
        expiresAt: Date.now() - 1,
      },
    ],
  ]);
  const storage = {
    get: async (key) => data.get(key),
    deleteAll: async () => data.clear(),
    deleteAlarm: async () => {},
  };
  const object = new RedmineSessionObject(
    { storage },
    { PUBLIC_ORIGIN: 'https://example.pages.dev' },
  );
  const response = await object.fetch(new Request('https://example.pages.dev/api/auth/me'));
  assert.equal(response.status, 401);
  assert.equal(data.size, 0);
});
