import { expect, test, type Page } from './fixtures';
import { monthsAgo } from '../../apps/web/src/projects/tree';
import type {
  ExplorerData,
  ExplorerTask,
  IssueField,
  SubtaskForm,
} from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const task = (id: number, project: number, patch: Partial<ExplorerTask> = {}): ExplorerTask => ({
  id,
  subject: `Explorer task ${id}`,
  project: { id: project, name: `Project ${project}` },
  parent: null,
  tracker: { id: 1, name: 'Task' },
  status: { id: 2, name: 'In Progress' },
  assigned_to: null,
  spent_hours: 1.5,
  ...patch,
});
const data: ExplorerData = {
  projects: [
    { id: 1, name: 'Alpha', parent: null, status: 1 },
    { id: 2, name: 'Alpha mobile', parent: { id: 1 }, status: 1 },
    { id: 3, name: 'Beta', parent: null, status: 1 },
    { id: 4, name: 'Gamma', parent: null, status: 1 },
  ],
  tasks: [
    task(11, 1),
    task(12, 1, { parent: { id: 11 }, subject: 'Nested login fix' }),
    task(21, 2, { status: { id: 5, name: 'Closed' } }),
    task(31, 3),
    // The parent lives in another project, so this one is listed at its project's root.
    task(32, 3, { parent: { id: 11 } }),
  ],
};
const FAVORITES = 'estuary.favoriteProjects.v1.42';

async function setup(page: Page, favorites?: number[]) {
  const queries: Record<string, string>[] = [];
  await page.clock.setFixedTime(new Date(2026, 11, 31, 10));
  if (favorites)
    await page.addInitScript(
      ([key, value]) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, value);
      },
      [FAVORITES, JSON.stringify(favorites)],
    );
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/projects/explorer?*', (r) => {
    const query = Object.fromEntries(new URL(r.request().url()).searchParams);
    queries.push(query);
    const ids = query.projectIds?.split(',').map(Number);
    const projects = data.projects.filter(
      (p) => !ids || ids.includes(p.id) || ids.includes(p.parent?.id ?? 0),
    );
    return r.fulfill({
      json: {
        projects,
        tasks: data.tasks.filter((t) => projects.some((p) => p.id === t.project.id)),
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dự án', exact: true }).click();
  await expect(page.locator('[data-project]').first()).toBeVisible();
  return queries;
}

test('uses the requested default filters and sends every change to the server', async ({
  page,
}) => {
  const queries = await setup(page);
  const box = (name: string) => page.getByRole('checkbox', { name });
  await expect(box('Only My Tasks')).not.toBeChecked();
  await expect(box('Created: Last 2 Months')).toBeChecked();
  await expect(box('Include Inactive Projects')).not.toBeChecked();
  await expect(box('Only Favorite Projects')).not.toBeChecked();
  const last = () => queries.at(-1);
  // 31 December minus two months.
  expect(last()).toEqual({
    onlyMine: 'false',
    includeInactive: 'false',
    createdSince: '2026-10-31',
  });
  await box('Created: Last 2 Months').uncheck();
  await expect.poll(last).toEqual({ onlyMine: 'false', includeInactive: 'false' });
  await box('Include Inactive Projects').check();
  await expect.poll(last).toEqual({ onlyMine: 'false', includeInactive: 'true' });
  await box('Only My Tasks').check();
  await expect.poll(last).toEqual({ onlyMine: 'true', includeInactive: 'true' });
  // Gamma has no task, so it is hidden when only my tasks are shown.
  await expect(page.locator('[data-project="3"]')).toBeVisible();
  await expect(page.locator('[data-project="4"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Tổng quan', exact: true }).click();
  await page.getByRole('button', { name: 'Dự án', exact: true }).click();
  await expect(box('Only My Tasks')).toBeChecked();
});

test('selects 1–12 months, keeps the selection across tabs, and can disable the date filter', async ({
  page,
}) => {
  const queries = await setup(page);
  const slider = page.getByRole('slider', { name: 'Số tháng kể từ khi tạo issue' });
  await expect(slider).toHaveValue('2');
  await expect(slider).toHaveAttribute('min', '1');
  await expect(slider).toHaveAttribute('max', '12');
  await slider.focus();
  await slider.press('Home');
  await expect(slider).toHaveValue('1');
  await expect(
    page.getByRole('checkbox', { name: 'Created: Last 1 Month', exact: true }),
  ).toBeChecked();
  await expect.poll(() => queries.at(-1)?.createdSince).toBe('2026-11-30');
  await slider.press('End');
  await expect(slider).toHaveValue('12');
  await expect.poll(() => queries.at(-1)?.createdSince).toBe('2025-12-31');
  await page.getByRole('button', { name: 'Tổng quan', exact: true }).click();
  await page.getByRole('button', { name: 'Dự án', exact: true }).click();
  await expect(slider).toHaveValue('12');
  const checkbox = page.getByRole('checkbox', { name: 'Created: Last 12 Months', exact: true });
  await checkbox.uncheck();
  await expect(slider).toBeDisabled();
  await expect.poll(() => queries.at(-1)?.createdSince).toBeUndefined();
  await checkbox.check();
  await expect(slider).toBeEnabled();
  await expect.poll(() => queries.at(-1)?.createdSince).toBe('2025-12-31');
});

test('shows the chosen months on the slider and scans once after it rests', async ({ page }) => {
  const queries = await setup(page);
  expect(queries).toHaveLength(1);
  const value = page.locator('.month-track output');
  await expect(value).toHaveText('2 tháng');
  const slider = page.getByRole('slider', { name: 'Số tháng kể từ khi tạo issue' });
  // The checkbox size of the other filters once squeezed the whole track into 16px.
  expect((await slider.boundingBox())!.width).toBeGreaterThan(150);
  await slider.focus();
  for (let months = 3; months <= 8; months++) {
    await slider.press('ArrowRight');
    await expect(value).toHaveText(`${months} tháng`);
  }
  await expect.poll(() => queries.at(-1)?.createdSince).toBe('2026-04-30');
  await page.waitForTimeout(600);
  // Slow machines may rest once in between, but never one scan for each step.
  expect(queries.length).toBeLessThanOrEqual(3);
});

test('month cutoffs clamp the day at month ends, including leap years', () => {
  expect(monthsAgo(1, new Date(2026, 2, 31))).toBe('2026-02-28');
  expect(monthsAgo(1, new Date(2024, 2, 31))).toBe('2024-02-29');
  expect(monthsAgo(12, new Date(2024, 1, 29))).toBe('2023-02-28');
});

test('nests subprojects and subtasks, collapses and searches with matches opened', async ({
  page,
}) => {
  await setup(page);
  await expect(page.locator('[data-project="1"]')).toContainText('3 task');
  await expect(page.getByText('5 task · 4 dự án', { exact: false })).toBeVisible();
  await expect(page.locator('[data-task]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Mở rộng dự án Alpha', exact: true }).click();
  await expect(page.locator('[data-project="1"] [data-project="2"]')).toBeVisible();
  await expect(page.locator('[data-task="12"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Mở rộng issue #11' }).click();
  await expect(page.locator('[data-task="11"] [data-task="12"]')).toBeVisible();
  await page.getByRole('button', { name: 'Mở rộng dự án Beta' }).click();
  await expect(page.locator('[data-project="3"] [data-task="32"]')).toBeVisible();
  await page.getByRole('button', { name: 'Thu gọn tất cả' }).click();
  await expect(page.locator('[data-task]')).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Tìm issue' }).fill('login');
  await expect(page.locator('[data-task="12"] mark')).toHaveText('login');
  await expect(page.locator('[data-project="3"]')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Tìm issue' }).fill('');
  await page.getByRole('searchbox', { name: 'Tìm dự án' }).fill('#3');
  await expect(page.locator('[data-project]')).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Tìm dự án' }).fill('nothing');
  await expect(page.getByText('Không tìm thấy dữ liệu phù hợp.')).toBeVisible();
});

test('stores favorites on the device and starts with only favorites when there are any', async ({
  page,
}) => {
  const queries = await setup(page);
  const star = (name: string) =>
    page.getByRole('button', { name: `Yêu thích dự án ${name}`, exact: true });
  await star('Beta').click();
  await expect(star('Beta')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate((key) => localStorage.getItem(key), FAVORITES)).toBe('[3]');
  expect(queries.every((query) => query.projectIds === undefined)).toBe(true);

  await page.reload();
  await page.getByRole('button', { name: 'Dự án', exact: true }).click();
  const only = page.getByRole('checkbox', { name: 'Only Favorite Projects' });
  await expect(only).toBeChecked();
  await expect(page.locator('[data-project]')).toHaveCount(1);
  expect(queries.at(-1)?.projectIds).toBe('3');

  const requests = queries.length;
  await star('Beta').click();
  await expect(page.getByText('Chưa có dự án yêu thích.', { exact: false })).toBeVisible();
  expect(queries).toHaveLength(requests);
  await only.uncheck();
  await expect(page.locator('[data-project="4"]')).toBeVisible();
});

test('a slow answer for old filters never replaces the newer one', async ({ page }) => {
  await setup(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/projects/explorer?*onlyMine=true*', async (r) => {
    await gate;
    await r.fulfill({ json: { projects: [], tasks: [] } }).catch(() => {});
  });
  await page.getByRole('checkbox', { name: 'Only My Tasks' }).check();
  await page.getByRole('checkbox', { name: 'Only My Tasks' }).uncheck();
  await expect(page.locator('[data-project="4"]')).toBeVisible();
  release();
  await expect(page.locator('[data-project="4"]')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('logs time on a task, keeps errors in place and returns to login on expiry', async ({
  page,
}) => {
  await setup(page, [3]);
  await page.route('**/api/issues/31/time-log', (r) =>
    r.fulfill({
      json:
        r.request().method() === 'GET'
          ? { activities: [{ value: '9', label: 'Development' }], defaultActivity: '9' }
          : { entry: null },
    }),
  );
  await page.getByRole('button', { name: 'Mở rộng dự án Beta' }).click();
  await page.getByRole('button', { name: 'Log time issue #31' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Ngày')).toHaveValue('2026-12-31');
  await modal.getByLabel('Số giờ').fill('2');
  await modal.getByRole('button', { name: 'Log time', exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator('[data-task="31"]')).toContainText('3.5h');

  const fail = (status: number, code: string, message: string) =>
    page.route('**/api/projects/explorer?*', (r) => r.fulfill({ status, json: { code, message } }));
  await fail(502, 'UPSTREAM_UNAVAILABLE', 'Redmine phản hồi quá lâu.');
  await page.getByRole('button', { name: 'Đồng bộ' }).click();
  await expect(page.getByRole('alert')).toContainText('quá lâu');
  await fail(401, 'SESSION_EXPIRED', 'Phiên Redmine đã hết hạn.');
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
});

const field = (key: string, label: string, patch: Partial<IssueField> = {}): IssueField => ({
  key: `issue[${key}]`,
  label,
  kind: 'text',
  required: false,
  multiple: false,
  values: [''],
  options: [],
  ...patch,
});
const subtaskForm = (trackerId: number): SubtaskForm => ({
  parent: {
    id: 31,
    subject: 'Explorer task 31',
    project: { id: 3, name: 'Project 3' },
    tracker: { id: 1, name: 'Task' },
    status: { id: 2, name: 'In Progress' },
    done_ratio: 0,
    assigned_to: null,
    priority: null,
    start_date: null,
    due_date: null,
    description: null,
  },
  parentAllowed: trackerId !== 1,
  trackerId,
  trackers: [
    { value: '1', label: 'Task' },
    { value: '5', label: 'Sub Task' },
    { value: '6', label: 'Bug' },
  ],
  fields: [
    field('subject', 'Subject', { required: true }),
    field('priority_id', 'Priority', {
      kind: 'select',
      values: ['2'],
      options: [
        { value: '1', label: 'Low' },
        { value: '2', label: 'Normal' },
      ].slice(trackerId === 6 ? 1 : 0),
    }),
  ],
});

test('+ Subtask opens a form in the app, creates the issue and shows it under its parent', async ({
  page,
}) => {
  await setup(page);
  const trackers: (string | null)[] = [];
  const created: unknown[] = [];
  await page.route('**/api/issues/31/subtasks*', (r) => {
    if (r.request().method() === 'POST') {
      created.push(r.request().postDataJSON());
      return created.length === 1
        ? r.fulfill({
            status: 422,
            json: { code: 'VALIDATION_FAILED', message: 'Due date is invalid' },
          })
        : r.fulfill({
            json: { id: 90, task: task(90, 3, { subject: 'New one', parent: { id: 31 } }) },
          });
    }
    const tracker = new URL(r.request().url()).searchParams.get('trackerId');
    trackers.push(tracker);
    return r.fulfill({ json: subtaskForm(Number(tracker ?? 1)) });
  });
  await page.getByRole('button', { name: 'Mở rộng dự án Beta' }).click();
  await page.getByRole('button', { name: 'Tạo subtask cho issue #31' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Tracker')).toHaveValue('5');
  expect(trackers.at(-1)).toBe('5');
  expect(page.context().pages()).toHaveLength(1);

  // Typed values survive another tracker, except options it does not offer.
  await modal.getByLabel('Subject').fill('New one');
  await modal.getByLabel('Priority').selectOption('Low');
  await modal.getByLabel('Tracker').selectOption('Bug');
  await expect(modal.getByLabel('Priority')).toHaveValue('2');
  await expect(modal.getByLabel('Subject')).toHaveValue('New one');
  await modal.getByLabel('Tracker').selectOption('Task');
  await expect(modal.getByRole('alert')).toContainText('không cho phép đặt issue cha');
  const submit = modal.getByRole('button', { name: 'Tạo subtask', exact: true });
  await expect(submit).toBeDisabled();
  await modal.getByLabel('Tracker').selectOption('Sub Task');

  await submit.click();
  await expect(modal.getByRole('alert')).toContainText('Due date is invalid');
  await expect(modal.getByLabel('Subject')).toHaveValue('New one');
  await submit.click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator('[data-task="31"] [data-task="90"]')).toContainText('New one');
  await expect(page.getByText('Đã tạo subtask #90 trong issue #31.')).toBeVisible();
  expect(created).toHaveLength(2);
  expect(created[1]).toEqual({
    trackerId: 5,
    changes: [
      { key: 'issue[subject]', values: ['New one'] },
      { key: 'issue[priority_id]', values: ['1'] },
    ],
  });
});

test('an unconfirmed subtask cannot be sent twice', async ({ page }) => {
  const queries = await setup(page);
  let posts = 0;
  await page.route('**/api/issues/31/subtasks*', (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: subtaskForm(5) });
    posts++;
    return r.fulfill({
      status: 502,
      json: { code: 'UPSTREAM_UNAVAILABLE', message: 'offline' },
    });
  });
  await page.getByRole('button', { name: 'Mở rộng dự án Beta' }).click();
  await page.getByRole('button', { name: 'Tạo subtask cho issue #31' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Subject').fill('New one');
  await modal.getByRole('button', { name: 'Tạo subtask', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('Subtask có thể đã được tạo');
  await expect(modal.getByRole('button', { name: 'Tạo subtask', exact: true })).toHaveCount(0);
  const before = queries.length;
  await modal.getByRole('button', { name: 'Đóng và đồng bộ' }).click();
  await expect(modal).toHaveCount(0);
  await expect.poll(() => queries.length).toBe(before + 1);
  expect(posts).toBe(1);
});

test('the assignee comes before the issue number', async ({ page }) => {
  await setup(page);
  await page.route('**/api/projects/explorer?*', (r) =>
    r.fulfill({
      json: {
        ...data,
        tasks: [task(31, 3, { assigned_to: { id: 43, name: 'An Tran' } }), task(32, 3)],
      },
    }),
  );
  await page.getByRole('button', { name: 'Đồng bộ' }).click();
  await page.getByRole('searchbox', { name: 'Tìm issue' }).fill('3');
  await expect(page.locator('[data-task="31"] .task-row')).toContainText('An Tran #31');
  await expect(page.locator('[data-task="32"] .issue-assignee')).toHaveCount(0);
});

test('a long subject never pushes the task buttons out of the project', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await setup(page);
  await page.route('**/api/projects/explorer?*', (r) =>
    r.fulfill({
      json: {
        ...data,
        tasks: [
          task(21, 2, {
            subject: 'A very long subject '.repeat(12),
            assigned_to: { id: 43, name: 'A very long person name '.repeat(4) },
          }),
        ],
      },
    }),
  );
  await page.getByRole('button', { name: 'Đồng bộ' }).click();
  await page.getByRole('searchbox', { name: 'Tìm issue' }).fill('long');
  const button = await page.getByRole('button', { name: 'Log time issue #21' }).boundingBox();
  const project = await page.locator('[data-project="2"]').boundingBox();
  expect(button!.x + button!.width).toBeLessThanOrEqual(project!.x + project!.width);
});

test('mobile has no page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.getByRole('searchbox', { name: 'Tìm issue' }).fill('task');
  await expect(page.locator('[data-task="31"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('desktop loads and opens links through native commands only', async ({ page }) => {
  await page.addInitScript(
    ({ connected, data, form }) => {
      const calls: unknown[] = [];
      Object.assign(window, {
        calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args: unknown) => {
            if (command === 'auth_status') return connected;
            calls.push([command, args]);
            if (command === 'subtask_form') return form;
            if (command === 'subtask_create') return { id: 90, task: null };
            return command === 'explorer_load' ? data : null;
          },
        },
      });
    },
    { connected, data, form: subtaskForm(5) },
  );
  let http = 0;
  await page.route('**/api/**', (r) => {
    http++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dự án', exact: true }).click();
  await page.getByRole('button', { name: 'Mở rộng dự án Beta' }).click();
  await page.getByRole('link', { name: '#3', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo subtask cho issue #31' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Subject').fill('Native');
  await modal.getByRole('link', { name: 'Mở trong Redmine' }).click();
  await modal.getByRole('button', { name: 'Tạo subtask', exact: true }).click();
  await expect(modal).toHaveCount(0);
  const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[][] }).calls);
  await expect
    .poll(async () =>
      // React StrictMode loads the form twice in development.
      (await calls())
        .filter((call, i, all) => JSON.stringify(call) !== JSON.stringify(all[i - 1]))
        .slice(-4),
    )
    .toEqual([
      ['open_project', { id: 3 }],
      ['subtask_form', { parentId: 31, trackerId: null }],
      ['open_new_subtask', { projectId: 3, parentId: 31 }],
      [
        'subtask_create',
        {
          parentId: 31,
          input: { trackerId: 5, changes: [{ key: 'issue[subject]', values: ['Native'] }] },
        },
      ],
    ]);
  expect((await calls())[0][0]).toBe('explorer_load');
  expect(http).toBe(0);
});
