import { expect, test, type Page } from './fixtures';
import type { ReportOptions, ReportQuery, TimeReport } from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const options: ReportOptions = {
  columns: [
    { value: 'year', label: 'Year' },
    { value: 'month', label: 'Month' },
  ],
  criteria: [
    { value: 'activity', label: 'Activity' },
    { value: 'project', label: 'Project' },
  ],
  filters: [
    { key: 'spent_on', label: 'Date', kind: 'date_past', remote: false, options: [] },
    { key: 'user_id', label: 'User', kind: 'list', remote: true, options: [] },
    {
      key: 'activity_id',
      label: 'Activity',
      kind: 'list',
      remote: false,
      options: [
        { value: '9', label: 'Development' },
        { value: '8', label: 'Design' },
      ],
    },
    { key: 'comments', label: 'Comment', kind: 'text', remote: false, options: [] },
  ],
};
const users = [
  { value: 'me', label: '<< me >>' },
  { value: '43', label: 'Other User' },
];
const report: TimeReport = {
  headers: ['Project', '2026-12', 'Total time'],
  rows: [
    { name: 'Hub Agent', hours: ['2:30', '2:30'] },
    { name: 'E-Commerce', hours: ['', '8:00'] },
  ],
  totals: ['2:30', '10:30'],
};
const defaults: ReportQuery = {
  columns: 'month',
  criterion: 'project',
  filters: [
    { key: 'spent_on', operator: '><', values: ['2026-12-01', '2026-12-31'] },
    { key: 'user_id', operator: '=', values: ['me'] },
  ],
};

async function setup(page: Page) {
  const queries: ReportQuery[] = [];
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/reports/time/options', (r) => r.fulfill({ json: options }));
  await page.route('**/api/reports/time/options/user_id', (r) => r.fulfill({ json: users }));
  await page.route('**/api/reports/time', (r) => {
    queries.push(r.request().postDataJSON());
    return r.fulfill({ json: report });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Thời gian', exact: true }).click();
  return queries;
}
const generate = (page: Page) => page.getByRole('button', { name: 'Tạo báo cáo' }).click();

test('starts with my time this month by project and shows the hours from Redmine', async ({
  page,
}) => {
  const queries = await setup(page);
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('row').nth(2)).toHaveText('E-Commerce–8:00');
  await expect(table.getByRole('row').last()).toHaveText('Tổng thời gian2:3010:30');
  expect(queries.at(-1)).toEqual(defaults);
  await expect(page.getByLabel('User', { exact: true })).toHaveValue('me');
  await expect(page.getByLabel('Date đến')).toHaveValue('2026-12-31');
});

test('changes, adds, removes and resets filters', async ({ page }) => {
  const queries = await setup(page);
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByLabel('Cột theo').selectOption('Year');
  await page.getByLabel('Nhóm theo').selectOption('Activity');
  await page.getByLabel('Điều kiện Date').selectOption('tháng trước');
  await expect(page.getByLabel('Date', { exact: true })).toHaveCount(0);
  await page.getByLabel('User', { exact: true }).selectOption('Other User');
  await page.getByLabel('Thêm bộ lọc').selectOption('Activity');
  await page.getByLabel('Thêm bộ lọc').selectOption('Comment');
  await expect(page.getByLabel('Thêm bộ lọc').getByRole('option')).toHaveCount(1);

  // An empty value is never sent.
  const before = queries.length;
  await generate(page);
  expect(queries).toHaveLength(before);
  await page.getByLabel('Comment', { exact: true }).fill('fix');
  await generate(page);
  await expect
    .poll(() => queries.at(-1))
    .toEqual({
      columns: 'year',
      criterion: 'activity',
      filters: [
        { key: 'spent_on', operator: 'lm', values: [] },
        { key: 'user_id', operator: '=', values: ['43'] },
        { key: 'activity_id', operator: '=', values: ['9'] },
        { key: 'comments', operator: '~', values: ['fix'] },
      ],
    });
  await page.getByRole('button', { name: 'Bỏ bộ lọc User' }).click();
  await generate(page);
  await expect.poll(() => queries.at(-1)?.filters.length).toBe(3);
  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await expect.poll(() => queries.at(-1)).toEqual(defaults);
});

test('shows empty reports and errors, and returns to login on expiry', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('table')).toBeVisible();
  const answer = (status: number, json: unknown) =>
    page.route('**/api/reports/time', (r) => r.fulfill({ status, json }));
  await answer(200, { headers: [], rows: [], totals: [] });
  await generate(page);
  await expect(page.getByText('Không có time log nào khớp bộ lọc.')).toBeVisible();
  await answer(422, { code: 'VALIDATION_FAILED', message: 'User cannot be blank' });
  await generate(page);
  await expect(page.getByRole('alert')).toContainText('User cannot be blank');
  await expect(page.getByText('Không có time log nào khớp bộ lọc.')).toHaveCount(0);
  await answer(401, { code: 'SESSION_EXPIRED', message: 'Phiên Redmine đã hết hạn.' });
  await generate(page);
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
});

test('filter choices that fail to load can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await setup(page);
  await expect(page.getByLabel('User', { exact: true })).toBeVisible();
  await page.route('**/api/reports/time/options/user_id', (r) =>
    fail
      ? r.fulfill({ status: 502, json: { code: 'UPSTREAM_UNAVAILABLE', message: 'offline' } })
      : r.fulfill({ json: users }),
  );
  await page.getByRole('button', { name: 'Tổng quan', exact: true }).click();
  await page.getByRole('button', { name: 'Thời gian', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Không tải được lựa chọn. Thử lại' });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(page.getByLabel('User', { exact: true })).toHaveValue('me');
});

test('a wide report scrolls inside its box on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await setup(page);
  const periods = Array.from({ length: 31 }, (_, i) => `2026-12-${i + 1}`);
  await page.route('**/api/reports/time', (r) =>
    r.fulfill({
      json: {
        headers: ['Project', ...periods],
        rows: [{ name: 'A long project name '.repeat(5), hours: periods.map(() => '8:00') }],
        totals: periods.map(() => '8:00'),
      },
    }),
  );
  await expect(page.getByRole('table')).toBeVisible();
  await generate(page);
  await expect(page.getByRole('columnheader', { name: '2026-12-31' })).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('desktop reads reports through native commands only', async ({ page }) => {
  await page.addInitScript(
    ({ connected, options, users, report }) => {
      const calls: unknown[] = [];
      Object.assign(window, {
        calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args: unknown) => {
            if (command === 'auth_status') return connected;
            calls.push([command, args]);
            if (command === 'report_options') return options;
            return command === 'report_filter_options' ? users : report;
          },
        },
      });
    },
    { connected, options, users, report },
  );
  await page.clock.setFixedTime(new Date(2026, 11, 24, 10));
  let http = 0;
  await page.route('**/api/**', (r) => {
    http++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Thời gian', exact: true }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByLabel('User', { exact: true })).toHaveValue('me');
  const calls = await page.evaluate(() => (window as unknown as { calls: unknown[] }).calls);
  expect(calls).toContainEqual(['report_time', { query: defaults }]);
  expect(calls).toContainEqual(['report_filter_options', { key: 'user_id' }]);
  expect(http).toBe(0);
});
