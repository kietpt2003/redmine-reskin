import { expect, test, type Page } from './fixtures';
import type {
  FieldOption,
  Issue,
  TaskFilter,
  TaskOptions,
  TeamQuery,
  TimeEntry,
} from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const option = (value: string, label: string): FieldOption => ({ value, label });
const filter = (key: string, label: string, kind: string, more: Partial<TaskFilter> = {}) => ({
  key,
  label,
  kind,
  group: '',
  remote: false,
  options: [],
  ...more,
});
const options: TaskOptions = {
  filters: [
    filter('spent_on', 'Date', 'date_past'),
    filter('user_id', 'User', 'list', { remote: true }),
    filter('comments', 'Comment', 'text'),
    filter('user.group', "User's group", 'list', {
      group: 'User',
      options: [option('7', 'Mobile')],
    }),
    filter('issue.status_id', "Issue's Status", 'list', {
      group: 'Issue',
      options: [option('2', 'In Progress')],
    }),
  ],
  operators: [
    { kind: 'list', operators: [option('=', 'is'), option('!', 'is not')] },
    { kind: 'text', operators: [option('~', 'contains')] },
    { kind: 'date_past', operators: [option('t', 'today')] },
  ],
  projects: [],
};
const users = [option('me', '<< me >>'), option('43', 'An Tran'), option('44', 'Binh Le')];
const names: Record<number, string> = { 42: 'Demo User', 43: 'An Tran', 44: 'Binh Le', 45: 'Chi' };
const entry = (id: number, user: number, issue: number, day: number, hours: number): TimeEntry => ({
  id,
  issue: { id: issue },
  user: { id: user, name: names[user] },
  project: { id: 1, name: 'Demo' },
  hours,
  spent_on: `2026-12-${String(day).padStart(2, '0')}`,
  comments: `Work ${id}`,
  activity: { id: 1, name: 'Development' },
});
const mine = [entry(1, 42, 11, 1, 8), entry(2, 42, 12, 2, 5)];
const others = [entry(3, 43, 11, 1, 8), entry(4, 43, 13, 2, 9), entry(5, 44, 14, 3, 4)];
const issue = (id: number): Issue => ({
  id,
  subject: `Team task ${id}`,
  project: { id: 1, name: 'Demo' },
  tracker: { id: 1, name: 'Task' },
  status: { id: 2, name: 'In Progress' },
  done_ratio: 20,
  description: '',
  assigned_to: null,
  priority: null,
  start_date: null,
  due_date: null,
});

async function setup(page: Page) {
  const queries: TeamQuery[] = [];
  const lookups: number[][] = [];
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/calendar?*', (r) =>
    r.fulfill({
      json: { month: new URL(r.request().url()).searchParams.get('month'), entries: mine },
    }),
  );
  await page.route(/\/api\/issues\/\d+$/, (r) =>
    r.fulfill({ json: issue(Number(r.request().url().split('/').at(-1))) }),
  );
  await page.route('**/api/team/options', (r) => r.fulfill({ json: options }));
  await page.route('**/api/reports/time/options/user_id', (r) => r.fulfill({ json: users }));
  await page.route('**/api/team/issues', (r) => {
    const { ids } = r.request().postDataJSON();
    lookups.push(ids);
    return r.fulfill({ json: ids.map(issue) });
  });
  await page.route('**/api/team', (r) => {
    const query: TeamQuery = r.request().postDataJSON();
    queries.push(query);
    const chosen = query.filters.find(({ key }) => key === 'user_id')?.values;
    const entries = [...mine, ...others].filter(
      ({ user }) => !chosen || chosen.includes(user.id === 42 ? 'me' : String(user.id)),
    );
    return r.fulfill({ json: { entries, total: entries.length, next: null } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('[data-entry="1"]')).toContainText('Team task 11');
  return { queries, lookups };
}
const several = (page: Page) => page.getByRole('button', { name: 'Nhiều người' }).click();
const apply = (page: Page) => page.getByRole('button', { name: 'Áp dụng' }).click();
const everyone = (page: Page) => page.getByRole('button', { name: 'Mọi người' }).click();
const day = (page: Page, date: number) =>
  page.getByRole('region', { name: `2026-12-0${date}`, exact: true });
async function unfold(page: Page) {
  const panel = page.locator('.filter-panel');
  await panel.locator('> summary').click();
  for (const group of await panel.locator('details > summary').all()) await group.click();
}

test('my own calendar stays until people are chosen, then each day is grouped by person', async ({
  page,
}) => {
  const { queries, lookups } = await setup(page);
  await expect(page.locator('.person-day')).toHaveCount(0);
  await several(page);
  const users = page.locator('[data-filter="user_id"]');
  await expect(users.getByRole('button', { name: /me/ })).toBeVisible();
  await expect(page.locator('[data-entry]')).toHaveCount(2);
  expect(queries).toHaveLength(0);
  await users.locator('.report-values select').selectOption('43');
  await apply(page);
  await expect(page.locator('[data-entry]')).toHaveCount(4);
  expect(queries).toEqual([
    {
      month: '2026-12',
      filters: [{ key: 'user_id', operator: '=', values: ['me', '43'] }],
      offset: 0,
    },
  ]);
  expect(lookups).toEqual([[11, 12, 13]]);
  await expect(page.locator('.filters-changed')).toHaveCount(0);
  // 14h together, but only one of the two people reached 8h.
  await expect(day(page, 1)).toHaveClass(/full/);
  await expect(day(page, 2)).toHaveClass(/short/);
  await expect(day(page, 2).locator('.day-hours')).toHaveText('14 / 16h');
  await expect(day(page, 2).locator('.day-hours')).toHaveAttribute('title', '1/2 người đủ 8h');
  await expect(day(page, 2).locator('.person-name.full')).toContainText('An Tran');
  await expect(day(page, 2).locator('.person-name.short')).toContainText('Demo User');
  // 23 weekdays of 8h for two people.
  await expect(page.locator('.month-progress strong')).toHaveText('30 / 368h');
  await day(page, 2)
    .getByRole('button', { name: /An Tran/ })
    .click();
  await expect(page.locator('[data-entry="4"]')).toHaveCount(0);
  await page.getByLabel('Người log time', { exact: true }).selectOption('42');
  await expect(page.locator('[data-entry]')).toHaveCount(2);

  await page.getByRole('button', { name: 'Tháng sau' }).click();
  await expect.poll(() => queries.at(-1)?.month).toBe('2027-01');
  expect(queries.at(-1)?.filters).toEqual(queries[0].filters);
  await page.getByRole('button', { name: 'Của tôi' }).click();
  await expect(page.locator('.team-filter, .person-day')).toHaveCount(0);
});

test('everyone is one click away, and bulk completion only touches my own issues', async ({
  page,
}) => {
  const { queries } = await setup(page);
  const completed: number[] = [];
  await page.route('**/api/issues/*/complete', (r) => {
    const id = Number(r.request().url().split('/').at(-2));
    completed.push(id);
    return r.fulfill({ json: { issue: issue(id), updated: true, warning: null } });
  });
  await several(page);
  await everyone(page);
  await expect(page.locator('.person-day')).toHaveCount(5);
  expect(queries).toEqual([{ month: '2026-12', filters: [], offset: 0 }]);
  await expect(page.getByText('2 issue bạn đã log time', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /Tự động Done/ }).click();
  await expect(page.locator('[data-bulk-issue][data-state="updated"]')).toHaveCount(2);
  expect(completed).toEqual([11, 12]);
  // Nobody else's logs can be chosen to get past that.
  await page.getByLabel('Người log time', { exact: true }).selectOption('43');
  await expect(page.getByText('0 issue bạn đã log time', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /Tự động Done/ })).toBeDisabled();
});

test('every Redmine filter is offered, and incomplete hours are not judged against 8h', async ({
  page,
}) => {
  const { queries } = await setup(page);
  await several(page);
  await unfold(page);
  const names = page.locator('.filter-panel');
  for (const name of ['User', 'Comment', "User's group", "Issue's Status"])
    await expect(names.getByRole('checkbox', { name, exact: true })).toBeVisible();
  // The month above already chooses the dates.
  await expect(names.getByRole('checkbox', { name: 'Date', exact: true })).toHaveCount(0);
  await names.getByRole('checkbox', { name: "User's group" }).check();
  await page.locator('[data-filter="user.group"] .report-values select').selectOption('7');
  await apply(page);
  await expect(day(page, 1)).toHaveClass(/full/);
  await names.getByRole('checkbox', { name: "Issue's Status" }).check();
  // An unfinished filter is not sent, not even by Everyone.
  await everyone(page);
  expect(queries).toHaveLength(1);
  await page.locator('[data-filter="issue.status_id"] .report-values select').selectOption('2');
  await apply(page);
  await expect(page.getByText('không được so với 8h', { exact: false })).toBeVisible();
  await expect(day(page, 1)).not.toHaveClass(/full|short/);
  await expect(day(page, 1).locator('.day-hours')).toHaveText('8h');
  await expect(page.getByLabel('Giờ trong ngày', { exact: true })).toBeDisabled();
  expect(queries.at(-1)?.filters.map(({ key }) => key)).toEqual([
    'user_id',
    'user.group',
    'issue.status_id',
  ]);
});

test('a big month is read in parts and its issues in lots of 100', async ({ page }) => {
  const { lookups } = await setup(page);
  const many = Array.from({ length: 250 }, (_, i) => entry(i + 1, 43 + (i % 3), i + 100, 1, 0.1));
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/team', async (r) => {
    const { offset } = r.request().postDataJSON();
    if (offset) await held;
    // The second part repeats the last log of the first one.
    await r.fulfill({
      json: {
        entries: offset ? many.slice(149) : many.slice(0, 150),
        total: 250,
        next: offset ? null : 150,
      },
    });
  });
  await several(page);
  await everyone(page);
  await expect(page.getByText('Đã tải 150 / 250 time log…')).toBeVisible();
  release();
  await expect(day(page, 1).locator('.day-hours')).toHaveText('25 / 24h');
  await expect.poll(() => lookups.map((lot) => lot.length)).toEqual([100, 100, 50]);
});

test('many people start folded', async ({ page }) => {
  await setup(page);
  await page.route('**/api/team', (r) =>
    r.fulfill({
      json: { entries: [...mine, ...others, entry(6, 45, 15, 1, 2)], total: 6, next: null },
    }),
  );
  await several(page);
  await everyone(page);
  await expect(page.locator('.person-day')).toHaveCount(6);
  await expect(page.locator('[data-entry]')).toHaveCount(0);
  await day(page, 1).getByRole('button', { name: /Chi/ }).click();
  await expect(page.locator('[data-entry]')).toHaveCount(1);
  await page.getByLabel('Kiểu hiển thị').selectOption('rows');
  await day(page, 1)
    .getByRole('button', { name: /Demo User/ })
    .click();
  await expect(day(page, 1).locator('.person-day').last()).toBeVisible();
});

test('errors can be tried again and an expired session returns to login', async ({ page }) => {
  await setup(page);
  await page.route('**/api/team/options', (r) =>
    r.fulfill({ status: 502, json: { code: 'NETWORK_ERROR', message: 'Mất mạng.' } }),
  );
  await several(page);
  await expect(page.getByRole('alert')).toContainText('Mất mạng.');
  await expect(page.locator('[data-entry]')).toHaveCount(2);
  await page.route('**/api/team/options', (r) => r.fulfill({ json: options }));
  await page.getByRole('alert').getByRole('button').click();
  await expect(page.locator('[data-filter="user_id"]')).toBeVisible();
  await page.route('**/api/team', (r) =>
    r.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'Phiên đã hết hạn.' } }),
  );
  await everyone(page);
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toBeVisible();
});

test('mobile never scrolls sideways and English has no Vietnamese left', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await several(page);
  await everyone(page);
  await expect(page.locator('.person-day')).toHaveCount(5);
  await unfold(page);
  await page.getByRole('checkbox', { name: 'Comment' }).check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Several people' })).toBeVisible();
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

test('desktop reads the team through native commands only', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
  await page.addInitScript(
    ({ connected, options, users, entries, detail }) => {
      const calls: unknown[] = [];
      Object.assign(window, {
        calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args?: unknown) => {
            if (command.startsWith('team_')) calls.push([command, args]);
            if (command === 'auth_status') return connected;
            if (command === 'calendar_month') return { month: '2026-12', entries: [] };
            if (command === 'team_options') return options;
            if (command === 'report_filter_options') return users;
            if (command === 'team_entries') return { entries, total: 1, next: null };
            if (command === 'team_issues') return [detail];
            throw new Error(command);
          },
        },
      });
    },
    { connected, options, users, entries: [others[0]], detail: issue(11) },
  );
  let http = 0;
  await page.route('**/api/**', (r) => {
    http++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await several(page);
  await everyone(page);
  await expect(page.locator('[data-entry="3"]')).toContainText('Team task 11');
  const calls = await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
  expect(calls).toContainEqual([
    'team_entries',
    { query: { month: '2026-12', filters: [], offset: 0 } },
  ]);
  expect(calls).toContainEqual(['team_issues', { query: { ids: [11] } }]);
  expect(http).toBe(0);
});
