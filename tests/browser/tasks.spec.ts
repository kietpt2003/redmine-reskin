import { expect, test, type Page } from './fixtures';
import type { Route } from '@playwright/test';
import type {
  FieldOption,
  Issue,
  ReportCondition,
  Task,
  TaskFilter,
  TaskOptions,
  TaskQuery,
} from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const filter = (key: string, label: string, kind: string, more: Partial<TaskFilter> = {}) => ({
  key,
  label,
  kind,
  group: '',
  remote: false,
  options: [],
  ...more,
});
const option = (value: string, label: string): FieldOption => ({ value, label });
const options: TaskOptions = {
  filters: [
    filter('status_id', 'Status', 'list_status', {
      options: [option('1', 'New'), option('2', 'In Progress'), option('5', 'Closed')],
    }),
    filter('author_id', 'Author', 'list', { remote: true }),
    filter('subject', 'Subject', 'text'),
    filter('estimated_hours', 'Estimated time', 'float'),
    filter('due_date', 'Due date', 'date', { group: 'Date' }),
    filter('relates', 'Related to', 'relation', { group: 'Relations' }),
  ],
  operators: [
    { kind: 'list_status', operators: [option('o', 'open'), option('=', 'is')] },
    { kind: 'list', operators: [option('=', 'is'), option('!', 'is not')] },
    { kind: 'text', operators: [option('~', 'contains')] },
    {
      kind: 'date',
      operators: [option('><', 'between'), option('<t+', 'in less than'), option('t', 'today')],
    },
    { kind: 'relation', operators: [option('=', 'is'), option('=p', 'any issues in project')] },
  ],
  projects: [option('1', 'Hub'), option('2', '» Agent')],
};
const users = [option('me', '<< me >>'), option('43', 'Other User')];
const task = (id: number, more: Partial<Task> = {}): Task => ({
  id,
  subject: `Task ${id}`,
  project: { id: 1, name: 'Hub' },
  tracker: { id: 3, name: 'Task' },
  status: { id: 2, name: 'In Progress' },
  priority: { id: 2, name: 'Normal' },
  author: { id: 42, name: 'Demo User' },
  assigned_to: { id: 42, name: 'Demo User' },
  done_ratio: 40,
  start_date: null,
  due_date: null,
  created_on: '2026-12-01T03:00:00Z',
  updated_on: '2026-12-20T03:00:00Z',
  ...more,
});
const all = Array.from({ length: 60 }, (_, i) => task(i + 1));
all[0].due_date = '2026-12-01';
const defaults: TaskQuery = {
  related: ['assigned_to_id', 'author_id', 'watcher_id'],
  filters: [{ key: 'status_id', operator: 'o', values: [] }],
  sort: 'updated_on:desc',
  offsets: [],
};

async function setup(page: Page) {
  const queries: TaskQuery[] = [];
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/tasks/options', (r) => r.fulfill({ json: options }));
  await page.route('**/api/tasks/options/author_id', (r) => r.fulfill({ json: users }));
  await page.route('**/api/tasks', (r) => {
    const query: TaskQuery = r.request().postDataJSON();
    queries.push(query);
    // The second page starts with a task that moved down meanwhile.
    const from = query.offsets.length ? 49 : 0;
    return r.fulfill({
      json: {
        tasks: all.slice(from, from + 50),
        total: from ? null : all.length,
        next: from ? [null, null, null] : [50, null, 20],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Công việc', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  return queries;
}
/** The filters start folded: first the whole panel, then each of Redmine's groups. */
async function unfold(page: Page) {
  const panel = page.locator('.tasklist-filter-panel');
  await panel.locator('> summary').click();
  for (const group of await panel.locator('details > summary').all()) await group.click();
}
const apply = (page: Page) => page.getByRole('button', { name: 'Áp dụng' }).click();
const rows = (page: Page) => page.locator('[data-task]');
const sent = (queries: TaskQuery[]) =>
  queries
    .at(-1)
    ?.filters.map(({ key, operator, values }: ReportCondition) => [key, operator, ...values]);

test('starts with my open tasks and lists every Redmine filter in its group', async ({ page }) => {
  const queries = await setup(page);
  expect(queries).toEqual([defaults]);
  await expect(page.getByText('Đang hiện 50 / 60 issue')).toBeVisible();
  for (const name of ['Được giao cho tôi', 'Tôi tạo', 'Tôi theo dõi'])
    await expect(page.getByLabel(name)).toBeChecked();
  const box = page.getByRole('checkbox', { name: 'Status' });
  await expect(box).toBeHidden();
  await page.getByText('Tất cả bộ lọc của Redmine (6)').click();
  await expect(page.getByText('Chung (4)')).toContainText('1 đang dùng');
  await expect(box).toBeHidden();
  await page.getByText('Chung (4)').click();
  await expect(box).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Due date' })).toBeHidden();
  await page.getByText('Date (1)').click();
  await page.getByText('Relations (1)').click();
  for (const [group, labels] of [
    ['Chung', ['Status', 'Author', 'Subject', 'Estimated time']],
    ['Date', ['Due date']],
    ['Relations', ['Related to']],
  ] as const) {
    const boxes = page.getByRole('group', { name: group, exact: true }).getByRole('checkbox');
    await expect(boxes).toHaveCount(labels.length);
    for (const [i, label] of labels.entries())
      await expect(boxes.nth(i)).toHaveAccessibleName(label);
  }
  await expect(page.getByRole('checkbox', { name: 'Status' })).toBeChecked();
  const first = rows(page).first();
  await expect(first.getByRole('link', { name: '#1 · Task 1' })).toHaveAttribute(
    'href',
    'https://redmine.estuary.solutions/issues/1',
  );
  await expect(first).toContainText('Quá hạn');
  await expect(rows(page).nth(1)).not.toContainText('Quá hạn');
});

test('every kind of filter is filled in as Redmine expects and applied together', async ({
  page,
}) => {
  const queries = await setup(page);
  await unfold(page);
  await page.getByLabel('Điều kiện Status').selectOption('is');
  await page.getByLabel('Status', { exact: true }).last().selectOption('New');
  await page.getByLabel('Status', { exact: true }).last().selectOption('In Progress');
  await page.getByLabel('Status', { exact: true }).last().selectOption('Closed');
  await page.getByRole('button', { name: 'Bỏ Closed khỏi Status' }).click();
  for (const name of ['Subject', 'Estimated time', 'Due date', 'Related to'])
    await page.getByRole('checkbox', { name }).check();
  await page.getByLabel('Điều kiện Due date').selectOption('in less than');
  await page.getByLabel('Điều kiện Related to').selectOption('any issues in project');
  await expect(page.getByText('Bộ lọc đã đổi, chưa áp dụng.')).toBeVisible();

  // Nothing is sent until every value is there.
  await apply(page);
  expect(queries).toHaveLength(1);
  const value = (key: string) => page.locator(`[data-filter="${key}"] .report-values`);
  await value('subject').locator('input').fill(' login ');
  await value('estimated_hours').locator('input').fill('2.5');
  await value('due_date').locator('input').fill('7');
  await value('relates').locator('select').selectOption('» Agent');
  await apply(page);
  await expect
    .poll(() => sent(queries))
    .toEqual([
      ['status_id', '=', '1', '2'],
      ['subject', '~', 'login'],
      ['estimated_hours', '=', '2.5'],
      ['due_date', '<t+', '7'],
      ['relates', '=p', '2'],
    ]);
  await expect(page.getByText('Bộ lọc đã đổi, chưa áp dụng.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Bỏ bộ lọc Subject' }).click();
  await expect(page.getByRole('checkbox', { name: 'Subject' })).not.toBeChecked();
  await page.getByLabel('Điều kiện Due date').selectOption('between');
  await value('due_date').locator('input').nth(1).fill('2026-12-31');
  await value('due_date').locator('input').first().fill('2026-12-01');
  await apply(page);
  await expect
    .poll(() => sent(queries)?.[2])
    .toEqual(['due_date', '><', '2026-12-01', '2026-12-31']);
  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await expect.poll(() => queries.at(-1)).toEqual(defaults);
});

test('relations apply at once and never clash with the same Redmine filter', async ({ page }) => {
  const queries = await setup(page);
  await unfold(page);
  await page.getByLabel('Tôi theo dõi').uncheck();
  await expect.poll(() => queries.at(-1)?.related).toEqual(['assigned_to_id', 'author_id']);
  await page.getByRole('checkbox', { name: 'Author' }).check();
  await expect(page.getByLabel('Tôi tạo')).not.toBeChecked();
  await page.getByLabel('Author', { exact: true }).last().selectOption('Other User');
  await apply(page);
  await expect.poll(() => queries.at(-1)?.related).toEqual(['assigned_to_id']);
  expect(sent(queries)).toEqual([
    ['status_id', 'o'],
    ['author_id', '=', '43'],
  ]);
  await page.getByLabel('Tôi tạo').check();
  await expect.poll(() => sent(queries)).toEqual([['status_id', 'o']]);
  await expect(page.getByRole('checkbox', { name: 'Author' })).not.toBeChecked();
  await page.getByLabel('Tôi tạo').uncheck();
  await page.getByLabel('Được giao cho tôi').uncheck();
  await expect(page.getByText('hiện mọi issue bạn được xem')).toBeVisible();
  await expect.poll(() => queries.at(-1)?.related).toEqual([]);
  await page.getByLabel('Sắp xếp').selectOption('Tạo cũ nhất');
  await expect.poll(() => queries.at(-1)?.sort).toBe('created_on:asc');
});

test('scrolling down adds more tasks without repeating one, and a failure waits for retry', async ({
  page,
}) => {
  // Short enough that the end of the first page is still far away.
  await page.setViewportSize({ width: 1180, height: 300 });
  const queries = await setup(page);
  await expect(rows(page)).toHaveCount(50);
  expect(queries).toHaveLength(1);
  let failures = 0;
  const offline = (r: Route) => {
    failures++;
    return r.fulfill({ status: 502, json: { code: 'UPSTREAM_UNAVAILABLE', message: 'offline' } });
  };
  await page.route('**/api/tasks', offline);
  await rows(page).last().scrollIntoViewIfNeeded();
  await expect(page.getByRole('alert')).toContainText('offline');
  await page.waitForTimeout(300);
  expect(failures).toBe(1);
  await expect(rows(page)).toHaveCount(50);
  await page.unroute('**/api/tasks', offline);
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(rows(page)).toHaveCount(60);
  expect(queries.slice(1)).toEqual([{ ...defaults, offsets: [50, null, 20] }]);
  await expect(page.getByText('Đang tải thêm…')).toHaveCount(0);
  await expect(page.getByText('Đang hiện 60 / 60 issue')).toBeVisible();
});

test('scrolling continues while a slow page is loading', async ({ page }) => {
  await setup(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/tasks', async (r) => {
    const more = r.request().postDataJSON().offsets.length > 0;
    if (more) await held;
    await r.fulfill({
      json: {
        tasks: all.map((t) => ({ ...t, id: t.id + (more ? 50 : 0) })).slice(0, 50),
        total: 200,
        next: more ? [null] : [50],
      },
    });
  });
  await page.getByRole('button', { name: 'Tải lại' }).click();
  await expect(page.getByText('Đang hiện 50 / 200 issue')).toBeVisible();
  await rows(page).last().scrollIntoViewIfNeeded();
  await expect(page.getByText('Đang tải thêm…')).toBeVisible();
  const room = await page.evaluate(
    () => document.documentElement.scrollHeight - innerHeight - scrollY,
  );
  expect(room).toBeGreaterThan(2000);
  release();
  await expect(rows(page).nth(50)).toBeAttached();
});

test('the table fits the default desktop window without scrolling sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await setup(page);
  const long = task(2, {
    subject: 'VNHUB - Rà soát và tối ưu hiệu năng màn hình danh sách đơn hàng',
    project: { id: 1, name: 'DeHeus-ePanga-CD-26-Very-Long-Project-Name' },
    status: { id: 9, name: 'Ready for Customer Testing' },
    assigned_to: { id: 5, name: 'Nguyễn Phan Phước Thịnh' },
    due_date: '2026-12-01',
  });
  await page.route('**/api/tasks', (r) =>
    r.fulfill({ json: { tasks: [long], total: 1, next: [null] } }),
  );
  await page.getByRole('button', { name: 'Tải lại' }).click();
  await expect(rows(page)).toHaveCount(1);
  const extra = await page
    .locator('.report-result')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(extra).toBe(0);
});

test('the issue column stays above the others when the table scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await setup(page);
  const table = page.locator('.report-result');
  await table.evaluate((el) => (el.scrollLeft = 120));
  expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(80);
  const covered = await rows(page)
    .first()
    .evaluate((row) => {
      row.scrollIntoView({ block: 'center' });
      const issue = row.querySelector('th')!;
      const box = issue.getBoundingClientRect();
      return Array.from({ length: Math.floor(box.width / 10) }, (_, i) =>
        document.elementFromPoint(box.left + 5 + i * 10, box.top + box.height / 2),
      ).every((el) => issue.contains(el));
    });
  expect(covered).toBe(true);
});

test('a slow answer never replaces the newest list', async ({ page }) => {
  await setup(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/tasks', async (r) => {
    const slow = r.request().postDataJSON().related.length === 2;
    if (slow) await held;
    await r.fulfill({ json: { tasks: [task(slow ? 901 : 902)], total: 1, next: [null] } });
  });
  await page.getByLabel('Tôi theo dõi').uncheck();
  await page.getByLabel('Tôi tạo').uncheck();
  await expect(rows(page)).toHaveAttribute('data-task', '902');
  const late = page.waitForResponse('**/api/tasks');
  release();
  await late;
  await expect(rows(page)).toHaveAttribute('data-task', '902');
});

test('shows empty lists, errors and choices to retry, and returns to login on expiry', async ({
  page,
}) => {
  await setup(page);
  await unfold(page);
  let broken = true;
  await page.route('**/api/tasks/options/author_id', (r) =>
    broken
      ? r.fulfill({ status: 502, json: { code: 'UPSTREAM_UNAVAILABLE', message: 'offline' } })
      : r.fulfill({ json: users }),
  );
  await page.getByRole('checkbox', { name: 'Author' }).check();
  const retry = page.getByRole('button', { name: 'Không tải được lựa chọn. Thử lại' });
  await expect(retry).toBeVisible();
  broken = false;
  await retry.click();
  await page.locator('[data-filter="author_id"] .report-values select').selectOption('<< me >>');

  const answer = (status: number, json: unknown) =>
    page.route('**/api/tasks', (r) => r.fulfill({ status, json }));
  await answer(200, { tasks: [], total: 0, next: [null] });
  await apply(page);
  await expect(page.getByText('Không có issue nào khớp bộ lọc.')).toBeVisible();
  await answer(422, { code: 'VALIDATION_FAILED', message: 'Due date is invalid' });
  await apply(page);
  await expect(page.getByRole('alert')).toContainText('Due date is invalid');
  await answer(401, { code: 'SESSION_EXPIRED', message: 'Phiên Redmine đã hết hạn.' });
  await apply(page);
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
});

test('status, progress and time are updated from the list', async ({ page }) => {
  await setup(page);
  const saved: Issue = { ...task(2), done_ratio: 100, description: null };
  await page.route('**/api/issues/2/editor', (r) =>
    r.fulfill({
      json: {
        issue: { ...saved, done_ratio: 40 },
        lockVersion: '1',
        fields: [
          {
            key: 'issue[done_ratio]',
            label: '% Done',
            kind: 'select',
            required: false,
            multiple: false,
            values: ['40'],
            options: [option('40', '40 %'), option('100', '100 %')],
          },
        ],
      },
    }),
  );
  await page.route('**/api/issues/2', (r) =>
    r.fulfill({ json: { issue: saved, refreshRequired: false } }),
  );
  await page.getByRole('button', { name: 'Progress #2: 40%' }).click();
  await page.getByRole('dialog').getByRole('combobox').selectOption('100');
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('button', { name: 'Progress #2: 100%' })).toBeVisible();
  await expect(page.getByText('Đã cập nhật issue #2.')).toBeVisible();

  await page.route('**/api/issues/3/time-log', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ json: { activities: [option('5', 'Development')], defaultActivity: '5' } })
      : r.fulfill({ json: { entry: null } }),
  );
  await page.getByRole('button', { name: 'Log time issue #3', exact: true }).click();
  await page.getByLabel('Số giờ').fill('2');
  await page.getByRole('dialog').getByRole('button', { name: 'Log time' }).click();
  await expect(page.getByText('Đã log 2h cho issue #3 ngày 24/12/2026.')).toBeVisible();
});

test('mobile never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await unfold(page);
  for (const name of ['Subject', 'Due date']) await page.getByRole('checkbox', { name }).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('no Vietnamese is left on the page in English', async ({ page }) => {
  await setup(page);
  await unfold(page);
  await page.getByRole('checkbox', { name: 'Subject' }).check();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByText('Showing 50 of 60 issues')).toBeVisible();
  const text = await page
    .locator('main')
    .evaluate((main) =>
      [
        (main as HTMLElement).innerText,
        ...[...main.querySelectorAll('[aria-label],[placeholder]')].map(
          (el) => `${el.getAttribute('aria-label')} ${el.getAttribute('placeholder')}`,
        ),
      ].join('\n'),
    );
  expect(text).not.toMatch(
    /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữự]/i,
  );
});

test('desktop reads tasks through native commands only', async ({ page }) => {
  await page.addInitScript(
    ({ connected, options, users, tasks }) => {
      const calls: unknown[] = [];
      Object.assign(window, {
        calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args: unknown) => {
            if (command === 'auth_status') return connected;
            calls.push([command, args]);
            if (command === 'task_options') return options;
            return command === 'task_filter_options' ? users : { tasks, total: 1, next: [null] };
          },
        },
      });
    },
    { connected, options, users, tasks: [task(7)] },
  );
  let http = 0;
  await page.route('**/api/**', (r) => {
    http++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Công việc', exact: true }).click();
  await expect(rows(page)).toHaveCount(1);
  await unfold(page);
  await page.getByRole('checkbox', { name: 'Author' }).check();
  await expect(page.getByLabel('Author', { exact: true }).last()).toBeVisible();
  const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
  await expect.poll(calls).toContainEqual(['task_filter_options', { key: 'author_id' }]);
  expect(await calls()).toContainEqual(['task_list', { query: defaults }]);
  expect(http).toBe(0);
});
