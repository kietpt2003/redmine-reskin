import { expect, test, type Page } from './fixtures';
import type {
  Issue,
  Task,
  TaskFilter,
  TaskOptions,
  TaskQuery,
  TeamQuery,
  TimeEntry,
} from '../../packages/contracts/src';
import {
  dateOf,
  dayOf,
  monthsIn,
  plannedOn,
  rangeOf,
  step,
  withSubprojects,
} from '../../apps/web/src/gantt/timeline';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const filter = (key: string, label: string, kind: string): TaskFilter => ({
  key,
  label,
  kind,
  group: '',
  remote: false,
  options: kind === 'list' ? [{ value: '1', label: 'Hub' }] : [],
});
const options: TaskOptions = {
  filters: [
    filter('status_id', 'Status', 'list_status'),
    filter('project_id', 'Project', 'list'),
    filter('subject', 'Subject', 'text'),
  ],
  operators: [
    { kind: 'list_status', operators: [{ value: 'o', label: 'open' }] },
    { kind: 'list', operators: [{ value: '=', label: 'is' }] },
    { kind: 'text', operators: [{ value: '~', label: 'contains' }] },
  ],
  projects: [
    { value: '1', label: 'Hub' },
    { value: '2', label: '» Agent' },
    { value: '3', label: 'Shop' },
  ],
};
const task = (
  id: number,
  dates: [string | null, string | null],
  more: Partial<Task> = {},
): Task => ({
  id,
  subject: `Work item ${id}`,
  project: { id: 1, name: 'Hub' },
  tracker: { id: 3, name: 'Task' },
  status: { id: 2, name: 'In Progress' },
  priority: null,
  author: null,
  assigned_to: { id: 42, name: 'Demo User' },
  done_ratio: 40,
  start_date: dates[0],
  due_date: dates[1],
  created_on: '2026-12-01T03:00:00Z',
  updated_on: '2026-12-20T03:00:00Z',
  ...more,
});
const an = { id: 43, name: 'An Tran' };
const shop = { id: 3, name: 'Shop' };
// Today is 2026-12-24.
const all = [
  task(1, ['2026-12-21', '2026-12-30'], { done_ratio: 50 }),
  task(2, ['2026-12-01', '2026-12-20'], { assigned_to: an }),
  task(3, ['2026-12-01', '2026-12-10'], { status: { id: 5, name: 'Closed' }, done_ratio: 80 }),
  task(4, ['2027-06-01', '2027-06-30'], { project: shop, done_ratio: 0, assigned_to: null }),
  task(5, [null, null], { project: shop }),
  task(6, [null, '2026-12-28'], { project: shop, assigned_to: an }),
];
const log = (id: number, issue: number, date: string, hours: number): TimeEntry => ({
  id,
  issue: { id: issue },
  user: an,
  project: { id: 1, name: 'Hub' },
  hours,
  spent_on: date,
  comments: '',
  activity: { id: 1, name: 'Development' },
});
const logs = [log(1, 1, '2026-12-22', 3), log(2, 1, '2026-12-22', 2), log(3, 99, '2026-12-22', 8)];

async function setup(page: Page) {
  const queries: TaskQuery[] = [];
  const logQueries: TeamQuery[] = [];
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/tasks/options', (r) => r.fulfill({ json: options }));
  await page.route('**/api/tasks', (r) => {
    queries.push(r.request().postDataJSON());
    return r.fulfill({ json: { tasks: all, total: all.length, next: [null] } });
  });
  await page.route('**/api/team', (r) => {
    const query: TeamQuery = r.request().postDataJSON();
    logQueries.push(query);
    const entries = logs.filter(({ spent_on }) => spent_on.startsWith(query.month));
    return r.fulfill({ json: { entries, total: entries.length, next: null } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Tiến độ', exact: true }).click();
  await expect(row(page, 1)).toBeVisible();
  await expect.poll(() => logQueries.length).toBe(3);
  return { queries, logQueries };
}
const row = (page: Page, id: number) => page.locator(`[data-gantt="${id}"]`);
const shown = (page: Page) =>
  page.locator('[data-gantt]').evaluateAll((rows) => rows.map((r) => Number(r.dataset.gantt)));
const labelsApart = (page: Page) =>
  page.locator('.gantt-head .gantt-lane span').evaluateAll((labels) => {
    const boxes = labels.map((label) => label.getBoundingClientRect()).filter((box) => box.width);
    return boxes.length > 3 && boxes.every((box, i) => !i || box.left >= boxes[i - 1].right);
  });
/** Where a part of the chart starts and ends, in days after the first one shown. */
const days = (page: Page, selector: string, count: number) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, count) => {
      const lane = el.closest('.gantt-lane')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const day = (x: number) => ((x - lane.left) * count) / lane.width;
      return [day(box.left), day(box.right)];
    }, count);

test('dates, ranges and plans are counted in whole days', () => {
  expect(dateOf(dayOf('2028-02-29'))).toBe('2028-02-29');
  const shown = (scale: 'weeks' | 'months' | 'year') => {
    const { from, to } = rangeOf(scale, dayOf('2026-12-24'));
    return [dateOf(from), dateOf(to - 1)];
  };
  // 2026-12-14 is a Monday.
  expect(shown('weeks')).toEqual(['2026-12-14', '2027-01-10']);
  expect(shown('months')).toEqual(['2026-11-01', '2027-01-31']);
  expect(shown('year')).toEqual(['2026-09-01', '2027-08-31']);
  expect(dateOf(step('months', dayOf('2027-01-31'), 1))).toBe('2027-02-01');
  expect(monthsIn(rangeOf('weeks', dayOf('2026-12-24')))).toEqual(['2026-12', '2027-01']);
  const plan = (today: string) => plannedOn(all[0], dayOf(today));
  expect([plan('2026-12-20'), plan('2026-12-21'), plan('2026-12-30'), plan('2027-02-01')]).toEqual([
    0, 10, 100, 100,
  ]);
  expect(plannedOn(all[5], dayOf('2026-12-24'))).toBeNull();
  const tree = ['A', '» B', '\u00a0\u00a0» C', '» D', 'E'].map((label, i) => ({
    value: String(i),
    label,
  }));
  expect(withSubprojects(tree, '0')).toEqual(['0', '1', '2', '3']);
  expect(withSubprojects(tree, '1')).toEqual(['1', '2']);
  expect(withSubprojects(tree, '4')).toEqual(['4']);
});

test('bars run from start to due date, filled to their progress, grouped by project', async ({
  page,
}) => {
  const { queries, logQueries } = await setup(page);
  expect(queries).toHaveLength(1);
  expect(queries[0].related).toHaveLength(3);
  expect(queries[0].filters).toEqual([{ key: 'status_id', operator: 'o', values: [] }]);
  // Earliest first within a project; the undated one is last, on its own.
  expect(await shown(page)).toEqual([3, 2, 1, 6, 4, 5]);
  // The chart starts on 2026-11-01 and shows 92 days.
  const [from, to] = await days(page, '[data-gantt="1"] .gantt-bar', 92);
  expect(from).toBeCloseTo(50, 0);
  expect(to).toBeCloseTo(60, 0);
  const fill = await days(page, '[data-gantt="1"] .gantt-fill', 92);
  expect(fill[1]).toBeCloseTo(55, 0);
  await expect(row(page, 2).locator('.gantt-bar')).toHaveClass(/late/);
  await expect(row(page, 2)).toContainText('trễ 4 ngày');
  await expect(row(page, 3).locator('.gantt-bar')).toHaveClass(/done/);
  await expect(row(page, 6).locator('.gantt-bar')).toHaveClass(/partial/);
  await expect(row(page, 1)).toContainText('Demo User #1 · Work item 1');
  // 50, 40 and 100 (closed) against 40, 100 and 100 by the dates.
  await expect(page.getByRole('region', { name: 'Hub', exact: true })).toContainText(
    '63% / kế hoạch 80%',
  );
  // Days with time logs, one dot each, and none for issues that are not shown.
  await expect(page.locator('.gantt-log')).toHaveCount(1);
  await expect(page.locator('.gantt-log')).toHaveAttribute('title', '22/12/2026: 5h');
  expect(logQueries.map(({ month }) => month)).toEqual(['2026-11', '2026-12', '2027-01']);
  expect(logQueries[0].filters).toEqual([{ key: 'project_id', operator: '=', values: ['1', '3'] }]);
});

test('a whole project includes subprojects, everyone and finished issues', async ({ page }) => {
  const { queries } = await setup(page);
  await page.getByLabel('Dự án', { exact: false }).first().selectOption('1');
  await expect.poll(() => queries.length).toBe(2);
  expect(queries[1]).toEqual({
    related: [],
    filters: [{ key: 'project_id', operator: '=', values: ['1', '2'] }],
    sort: 'updated_on:desc',
    offsets: [],
  });
  // Changing the filters leaves the preset.
  await page.locator('.filter-panel > summary').click();
  await page.locator('.filter-panel details > summary').first().click();
  await page.getByRole('checkbox', { name: 'Subject' }).check();
  await page.locator('[data-filter="subject"] .report-values input').fill('login');
  await page.getByRole('button', { name: 'Áp dụng' }).click();
  await expect.poll(() => queries.length).toBe(3);
  expect(queries[2].filters.map(({ key }) => key)).toEqual(['project_id', 'subject']);
  await expect(page.locator('.gantt-project select')).toHaveValue('');
});

test('time moves, zooms and jumps to issues out of view', async ({ page }) => {
  const { logQueries } = await setup(page);
  const range = page.locator('.gantt-range');
  await expect(range).toHaveText('01/11/2026 – 31/01/2027');
  await page.getByRole('button', { name: 'Tiến thời gian' }).click();
  await expect(range).toHaveText('01/12/2026 – 28/02/2027');
  // Only the new month is read.
  await expect.poll(() => logQueries.length).toBe(4);
  expect(logQueries[3].month).toBe('2027-02');
  await row(page, 4).getByRole('button', { name: 'Chuyển đến 01/06/2027' }).click();
  await expect(range).toHaveText('01/05/2027 – 31/07/2027');
  await expect(row(page, 4).locator('.gantt-bar')).toBeVisible();
  await expect(row(page, 1).getByRole('button', { name: 'Chuyển đến 30/12/2026' })).toBeVisible();
  await page.getByRole('button', { name: 'Hôm nay' }).click();
  await page.getByRole('button', { name: '4 tuần' }).click();
  await expect(range).toHaveText('14/12/2026 – 10/01/2027');
  await expect(row(page, 2).locator('.gantt-bar')).toHaveClass(/cut-left/);
  // 40% of 20 days ended before the first day shown.
  expect(await days(page, '[data-gantt="2"] .gantt-fill', 28)).toEqual([
    expect.closeTo(0, 0),
    expect.closeTo(0, 0),
  ]);
  expect(await labelsApart(page)).toBe(true);
  await page.getByRole('button', { name: '12 tháng' }).click();
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await labelsApart(page)).toBe(true);
  await page.getByRole('button', { name: '3 tháng' }).click();
  expect(await labelsApart(page)).toBe(true);
  await page.getByRole('button', { name: '12 tháng' }).click();
  await expect(page.locator('.gantt-log')).toHaveCount(0);
  await expect(page.getByLabel('Hiện ngày có log time')).toBeDisabled();
});

test('issues are narrowed, grouped by person and folded without asking Redmine again', async ({
  page,
}) => {
  const { queries } = await setup(page);
  const show = (key: string) => page.locator(`[data-show="${key}"]`);
  await expect(show('late')).toHaveText('1 Quá hạn');
  await show('late').click();
  expect(await shown(page)).toEqual([2]);
  await show('soon').click();
  expect(await shown(page)).toEqual([1, 6]);
  await show('undated').click();
  expect(await shown(page)).toEqual([5]);
  await expect(row(page, 5).getByRole('button', { name: 'Đặt ngày' })).toBeVisible();
  await show('all').click();
  await page.getByLabel('Nhóm theo').selectOption('person');
  await expect(page.getByRole('region', { name: 'An Tran' }).locator('[data-gantt]')).toHaveCount(
    2,
  );
  await expect(page.getByRole('region', { name: 'Chưa giao' })).toBeVisible();
  await page.getByRole('button', { name: /^An Tran/ }).click();
  await expect(row(page, 2)).toHaveCount(0);
  expect(queries).toHaveLength(1);
});

test('dates and progress are edited, and time is logged, from the chart', async ({ page }) => {
  const { logQueries } = await setup(page);
  await row(page, 1).locator('.gantt-bar').click();
  await expect(row(page, 1)).toContainText('Đã log 5h trong khoảng đang xem: 22/12 An Tran 3h');
  const issue: Issue = { ...all[0], description: '' };
  await page.route('**/api/issues/1/editor', (r) =>
    r.fulfill({
      json: {
        issue,
        lockVersion: '1',
        fields: [
          {
            key: 'issue[due_date]',
            label: 'Due date',
            kind: 'date',
            required: false,
            multiple: false,
            values: ['2026-12-30'],
            options: [],
          },
        ],
      },
    }),
  );
  await page.route('**/api/issues/1', (r) =>
    r.fulfill({ json: { issue: { ...issue, due_date: '2026-12-22' }, refreshRequired: false } }),
  );
  await row(page, 1).getByRole('button', { name: 'Sửa issue #1' }).click();
  await page.getByRole('dialog').getByLabel('Due date').fill('2026-12-22');
  await page.getByRole('dialog').getByRole('button', { name: 'Lưu' }).click();
  await expect(row(page, 1).locator('.gantt-bar')).toHaveClass(/late/);
  await page.route('**/api/issues/1/time-log', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({
          json: { activities: [{ value: '9', label: 'Development' }], defaultActivity: '9' },
        })
      : r.fulfill({ json: { entry: null } }),
  );
  await row(page, 1).getByRole('button', { name: 'Log time issue #1' }).click();
  await page.getByRole('dialog').getByLabel('Số giờ').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Log time' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => logQueries.length).toBe(6);
});

test('all pages are read, failures wait for retry and expiry returns to login', async ({
  page,
}) => {
  await setup(page);
  let fail = true;
  await page.route('**/api/tasks', (r) => {
    const { offsets } = r.request().postDataJSON();
    if (!offsets.length)
      return r.fulfill({ json: { tasks: all.slice(0, 3), total: 6, next: [3, null, null] } });
    if (fail)
      return r.fulfill({ status: 502, json: { code: 'NETWORK_ERROR', message: 'Mất mạng.' } });
    return r.fulfill({ json: { tasks: all.slice(2), total: null, next: [null, null, null] } });
  });
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Mất mạng.');
  await expect(page.locator('[data-gantt]')).toHaveCount(3);
  fail = false;
  await page.getByRole('alert').getByRole('button').click();
  await expect(page.locator('[data-gantt]')).toHaveCount(6);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The chart still works without the time logs.
  await page.route('**/api/team', (r) =>
    r.fulfill({ status: 502, json: { code: 'NETWORK_ERROR', message: 'Mất mạng.' } }),
  );
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Không tải được time log.');
  await expect(page.locator('[data-gantt]')).toHaveCount(6);
  await page.route('**/api/tasks', (r) =>
    r.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'Phiên đã hết hạn.' } }),
  );
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toBeVisible();
});

test('the dates stay in view, and nothing scrolls sideways', async ({ page }) => {
  await setup(page);
  const fits = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
  for (const width of [1180, 800, 390]) {
    await page.setViewportSize({ width, height: 600 });
    expect(await fits()).toBe(true);
  }
  await page.setViewportSize({ width: 1180, height: 600 });
  await row(page, 4).scrollIntoViewIfNeeded();
  await page.mouse.move(700, 400);
  await page.mouse.wheel(0, 3000);
  const header = (await page.locator('.workspace-header').boundingBox())!;
  await expect
    .poll(async () => (await page.locator('.gantt-head').boundingBox())!.y)
    .toBeGreaterThanOrEqual(header.y + header.height - 1);
});

test('no Vietnamese is left on the page in English', async ({ page }) => {
  await setup(page);
  await row(page, 1).locator('.gantt-bar').click();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByText('63% / planned 80%')).toBeVisible();
  const text = await page
    .locator('main')
    .evaluate((main) =>
      [
        (main as HTMLElement).innerText,
        ...[...main.querySelectorAll('[aria-label],[title]')].map(
          (el) => `${el.getAttribute('aria-label')} ${el.getAttribute('title')}`,
        ),
      ].join('\n'),
    );
  expect(text).not.toMatch(
    /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữự]/i,
  );
});

test('desktop reads the chart through native commands only', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  await page.addInitScript(
    ({ connected, options, tasks }) => {
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          invoke: async (command: string) => {
            if (command === 'auth_status') return connected;
            if (command === 'task_options') return options;
            if (command === 'task_list') return { tasks, total: tasks.length, next: [null] };
            if (command === 'team_entries') return { entries: [], total: 0, next: null };
            throw new Error(command);
          },
        },
      });
    },
    { connected, options, tasks: all },
  );
  let http = 0;
  await page.route('**/api/**', (r) => {
    http++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Tiến độ', exact: true }).click();
  await expect(page.locator('[data-gantt]')).toHaveCount(6);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(http).toBe(0);
});
