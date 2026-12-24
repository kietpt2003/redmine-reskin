import { readFileSync } from 'node:fs';
import { expect, test, type Page } from './fixtures';
import type { Issue, IssueEditor, TimeEntry } from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const issue = (id: number, patch: Partial<Issue> = {}): Issue => ({
  id,
  subject: `Calendar task ${id}`,
  project: { id: 1, name: 'Demo' },
  tracker: { id: 1, name: id === 11 ? 'Bug' : 'Task' },
  status: { id: 2, name: 'In Progress' },
  done_ratio: 20,
  description: 'Description',
  assigned_to: { id: 42, name: 'Demo User' },
  priority: { id: 1, name: 'Normal' },
  start_date: '2026-12-01',
  due_date: '2026-12-31',
  ...patch,
});
const entry = (
  id: number,
  issueId: number | null,
  date: string,
  hours: number,
  project = 1,
): TimeEntry => ({
  id,
  issue: issueId ? { id: issueId } : null,
  user: { id: 42, name: 'Demo User' },
  project: { id: project, name: project === 1 ? 'Demo' : 'Other' },
  hours,
  spent_on: date,
  comments: `Work ${id}`,
  activity: { id: 1, name: 'Development' },
});
const entries = [
  entry(1, 11, '2026-12-01', 5),
  entry(2, 11, '2026-12-01', 3),
  entry(3, 12, '2026-12-02', 7.5),
  entry(4, 13, '2026-12-03', 8),
  entry(5, 14, '2026-12-04', 2),
  entry(6, 15, '2026-12-04', 6),
  entry(7, 16, '2026-12-05', 4, 2),
  entry(8, null, '2026-12-06', 1),
  entry(9, 99, '2026-11-30', 8),
];
const editor = (i: Issue): IssueEditor => ({
  issue: i,
  lockVersion: '4',
  fields: [
    {
      key: 'issue[subject]',
      label: 'Subject',
      kind: 'text',
      required: true,
      multiple: false,
      values: [i.subject],
      options: [],
    },
    {
      key: 'issue[status_id]',
      label: 'Status',
      kind: 'select',
      required: true,
      multiple: false,
      values: [String(i.status.id)],
      options: [
        { value: '2', label: 'In Progress' },
        { value: '77', label: 'Resolved' },
      ],
    },
    {
      key: 'issue[done_ratio]',
      label: 'Progress',
      kind: 'select',
      required: true,
      multiple: false,
      values: [String(i.done_ratio)],
      options: [
        { value: '20', label: '20 %' },
        { value: '100', label: '100 %' },
      ],
    },
  ],
});
async function setup(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/calendar?*', (r) => {
    const month = new URL(r.request().url()).searchParams.get('month');
    return r.fulfill({ json: { month, entries: month === '2026-12' ? entries : [] } });
  });
  const details: number[] = [];
  await page.route(/\/api\/issues\/\d+$/, (r) => {
    const id = Number(r.request().url().split('/').at(-1));
    details.push(id);
    return r.fulfill({
      json: issue(id, id === 12 ? { status: { id: 77, name: 'Resolved' }, done_ratio: 100 } : {}),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.getByText('Đang tải status và progress của các issue…')).toHaveCount(0);
  await expect(page.locator('[data-entry="1"]')).toContainText('Calendar task 11');
  return details;
}

test('loads initial status/progress, deduplicates details, colors days and filters visible issues', async ({
  page,
}) => {
  const details = await setup(page);
  expect(details.filter((id) => id === 11)).toHaveLength(1);
  expect(details).not.toContain(99);
  await expect(page.getByRole('region', { name: '2026-12-01' })).toHaveClass(/full/);
  await expect(page.getByRole('region', { name: '2026-12-02' })).toHaveClass(/short/);
  await expect(page.getByRole('region', { name: '2026-12-07' })).toHaveAttribute('data-hours', '0');
  await expect(page.locator('[data-entry="1"]')).toContainText('Progress: 20%');
  await expect(page.locator('[data-entry="3"]')).toContainText('Status: Resolved');
  await expect(page.locator('[data-entry="1"] .issue-tag.red')).toContainText('Bug');
  await expect(page.getByText('6 issue duy nhất', { exact: false })).toBeVisible();
  await page.getByLabel('Dự án', { exact: true }).selectOption('2');
  await expect(page.locator('[data-entry]')).toHaveCount(1);
  await expect(page.getByText('1 issue duy nhất', { exact: false })).toBeVisible();
  await page.getByLabel('Dự án', { exact: true }).selectOption('');
  await page.getByLabel('Status', { exact: true }).selectOption('77');
  await expect(page.locator('[data-entry]')).toHaveCount(1);
  await page.getByLabel('Status', { exact: true }).selectOption('');
  await page.getByLabel('Giờ trong ngày').selectOption('full');
  await expect(page.locator('[data-entry]')).toHaveCount(5);
  await page.getByLabel('Tìm issue').fill('Calendar task 11');
  await expect(page.locator('[data-entry]')).toHaveCount(2);
  await expect(page.getByRole('region', { name: '2026-12-01' })).toContainText('8 / 8h');
});

test('bulk updates filtered unique issues, shows live progress, continues failures and freezes scope', async ({
  page,
}) => {
  await setup(page);
  await page.getByLabel('Dự án', { exact: true }).selectOption('1');
  const calls: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/issues/*/complete', async (r) => {
    const id = Number(r.request().url().split('/').at(-2));
    calls.push(id);
    if (id === 11) await gate;
    if (id === 13)
      return r.fulfill({
        status: 422,
        json: { code: 'VALIDATION_FAILED', message: 'Workflow không hỗ trợ Done/Resolved.' },
      });
    return r.fulfill({
      json: {
        issue: issue(id, { status: { id: 77, name: 'Resolved' }, done_ratio: 100 }),
        updated: id !== 12,
        warning: id === 14 ? 'Đã lưu nhưng cần kiểm tra.' : null,
      },
    });
  });
  await page.getByRole('button', { name: 'Tự động Done / Resolved · Progress 100%' }).click();
  await expect(page.getByRole('progressbar', { name: 'Tiến độ cập nhật issue' })).toHaveAttribute(
    'value',
    '0',
  );
  await expect(page.getByLabel('Tháng hiển thị')).toBeDisabled();
  await expect(page.getByLabel('Dự án', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Tổng quan', exact: true })).toBeDisabled();
  await expect(page.locator('[data-bulk-issue="11"]')).toHaveAttribute('data-state', 'processing');
  await expect(page.locator('[data-bulk-issue="12"]')).toHaveAttribute('data-state', 'waiting');
  release();
  await expect(page.getByRole('progressbar', { name: 'Tiến độ cập nhật issue' })).toHaveAttribute(
    'value',
    '100',
  );
  expect(calls).toEqual([11, 12, 13, 14, 15]);
  await expect(page.locator('[data-bulk-issue="12"]')).toHaveAttribute('data-state', 'skipped');
  await expect(page.locator('[data-bulk-issue="13"]')).toHaveAttribute('data-state', 'failed');
  await expect(page.locator('[data-bulk-issue="14"]')).toHaveAttribute('data-state', 'warning');
  await expect(page.locator('[data-bulk-issue="15"]')).toHaveAttribute('data-state', 'updated');
  await expect(page.locator('[data-entry="1"]')).toContainText('Progress: 100%');
  await expect(page.locator('[data-entry="2"]')).toContainText('Progress: 100%');
  await expect(page.getByLabel('Tháng hiển thị')).toBeEnabled();
});

test('editor saves only changed fields, refreshes duplicate cards and preserves session on conflict', async ({
  page,
}) => {
  await setup(page);
  await page.route('**/api/issues/11/editor', (r) => r.fulfill({ json: editor(issue(11)) }));
  await page.getByRole('button', { name: 'Sửa issue #11', exact: true }).first().click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Subject')).toHaveValue('Calendar task 11');
  await modal.getByLabel('Subject').fill('Renamed task');
  let payload: unknown;
  await page.route(/\/api\/issues\/11$/, (r) => {
    payload = r.request().postDataJSON();
    return r.fulfill({
      status: 409,
      json: { code: 'CONFLICT', message: 'Issue đã được người khác thay đổi.' },
    });
  });
  await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(modal.getByRole('alert')).toContainText('người khác');
  expect(payload).toEqual({
    lockVersion: '4',
    changes: [{ key: 'issue[subject]', values: ['Renamed task'] }],
  });
  await expect(page.getByRole('button', { name: 'Calendar', exact: true })).toBeDisabled();
  await page.route(/\/api\/issues\/11$/, (r) =>
    r.fulfill({ json: { issue: issue(11, { subject: 'Renamed task' }), refreshRequired: false } }),
  );
  await modal.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.locator('[data-entry="1"]')).toContainText('Renamed task');
  await expect(page.locator('[data-entry="2"]')).toContainText('Renamed task');
});

test('month switch ignores a delayed old response and blocks old-month bulk actions', async ({
  page,
}) => {
  await setup(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/calendar?month=2026-11', async (r) => {
    await gate;
    await r.fulfill({ json: { month: '2026-11', entries: [entry(101, 99, '2026-11-02', 8)] } });
  });
  await page.getByLabel('Tháng hiển thị').selectOption('11');
  await expect(
    page.getByRole('button', { name: 'Tự động Done / Resolved · Progress 100%' }),
  ).toBeDisabled();
  await expect(page.locator('[data-entry]')).toHaveCount(0);
  await page.getByLabel('Năm hiển thị').selectOption('2027');
  await page.getByLabel('Tháng hiển thị').selectOption('1');
  await expect(page.getByText('Không có time log phù hợp trong tháng này.')).toBeVisible();
  release();
  await expect(page.getByLabel('Tháng hiển thị')).toHaveValue('1');
  await expect(page.getByLabel('Năm hiển thị')).toHaveValue('2027');
  await expect(page.locator('[data-entry]')).toHaveCount(0);
});

test('permission errors remain in Calendar and session expiry returns to login', async ({
  page,
}) => {
  await setup(page);
  await page.route('**/api/calendar?*', (r) =>
    r.fulfill({
      status: 403,
      json: { code: 'PERMISSION_DENIED', message: 'Không có quyền xem time log.' },
    }),
  );
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Không có quyền');
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  await page.route('**/api/calendar?*', (r) =>
    r.fulfill({
      status: 401,
      json: { code: 'SESSION_EXPIRED', message: 'Phiên Redmine đã hết hạn.' },
    }),
  );
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
});

test('mobile Calendar navigation is available and horizontal scroll stays inside calendar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const region = page.getByRole('region', { name: 'Lịch time log theo tháng' });
  expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Calendar', exact: true })).toBeVisible();
});

test('logs time from an issue card and updates the day total without a reload', async ({
  page,
}) => {
  await setup(page);
  let payload: unknown;
  await page.route('**/api/issues/12/time-log', (r) => {
    if (r.request().method() === 'GET')
      return r.fulfill({
        json: {
          activities: [
            { value: '8', label: 'Design' },
            { value: '9', label: 'Development' },
          ],
          defaultActivity: '9',
        },
      });
    payload = r.request().postDataJSON();
    return r.fulfill({ json: { entry: entry(50, 12, '2026-12-02', 0.5) } });
  });
  await page.getByRole('button', { name: 'Log time issue #12' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Ngày')).toHaveValue('2026-12-02');
  await expect(modal.getByLabel('Số giờ')).toHaveValue('0.5');
  await expect(modal.getByLabel('Hoạt động')).toHaveValue('9');
  await modal.getByLabel('Ghi chú').fill('Review');
  await modal.getByRole('button', { name: 'Log time', exact: true }).click();
  await expect(modal).toHaveCount(0);
  expect(payload).toEqual({
    spentOn: '2026-12-02',
    hours: 0.5,
    activityId: 9,
    comments: 'Review',
  });
  await expect(page.locator('[data-entry="50"]')).toContainText('Calendar task 12');
  await expect(page.getByRole('region', { name: '2026-12-02' })).toHaveClass(/full/);
});

test('an unconfirmed time log cannot be resent; the calendar is reloaded instead', async ({
  page,
}) => {
  await setup(page);
  let posts = 0;
  await page.route('**/api/issues/12/time-log', (r) => {
    if (r.request().method() === 'GET')
      return r.fulfill({
        json: { activities: [{ value: '9', label: 'Development' }], defaultActivity: null },
      });
    posts++;
    return r.abort();
  });
  await page.getByRole('button', { name: 'Log time issue #12' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByRole('button', { name: 'Log time', exact: true }).click();
  await expect(modal.getByRole('alert')).toContainText('có thể đã được ghi');
  await expect(modal.getByRole('button', { name: 'Log time', exact: true })).toHaveCount(0);
  const reload = page.waitForRequest('**/api/calendar?*');
  await modal.getByRole('button', { name: 'Đóng và tải lại lịch' }).click();
  await reload;
  expect(posts).toBe(1);
});

const showRows = (page: Page) => page.getByLabel('Kiểu hiển thị').selectOption('rows');

test('the assignee comes before the issue number, and an unassigned issue shows none', async ({
  page,
}) => {
  await setup(page);
  const card = page.locator('[data-entry="1"]');
  await expect(card.getByRole('link')).toHaveText('Demo User #11 · Calendar task 11');
  await page.route(/\/api\/issues\/\d+$/, (r) =>
    r.fulfill({
      json: issue(Number(r.request().url().split('/').at(-1)), { assigned_to: null }),
    }),
  );
  await showRows(page);
  await expect(page.locator('[data-span="1"] .trace-label')).toContainText('Demo User #11');
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.locator('[data-span="1"]')).toContainText('Calendar task 11');
  await expect(page.locator('.issue-assignee')).toHaveCount(0);
});

test('weekdays run across by default, and all seven fit the default desktop window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await setup(page);
  await expect(page.getByLabel('Kiểu hiển thị')).toHaveValue('columns');
  const labels = await page
    .locator('.weekday')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
  expect(labels).toHaveLength(7);
  expect(new Set(labels).size).toBe(1);
  const region = page.getByRole('region', { name: 'Lịch time log theo tháng' });
  expect(await region.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const [first, second] = [
    (await page.locator('[data-entry="1"]').boundingBox())!,
    (await page.locator('[data-entry="2"]').boundingBox())!,
  ];
  expect(second.x).toBe(first.x);
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
});

test('weekdays can run down the side, and the choice is remembered', async ({ page }) => {
  await setup(page);
  await showRows(page);
  const check = async () => {
    const labels = await page
      .locator('.weekday')
      .evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect()).map(({ x, y }) => ({ x, y })),
      );
    expect(new Set(labels.map(({ x }) => x)).size).toBe(1);
    expect(new Set(labels.map(({ y }) => y)).size).toBe(7);
    // 2026-12-01 is a Tuesday, 2026-12-06 a Sunday and 2026-12-07 the next Monday.
    const y = async (date: string) =>
      (await page.locator(`[aria-label="${date}"]`).boundingBox())!.y;
    expect(await y('2026-12-01')).toBe(labels[1].y);
    expect(await y('2026-12-06')).toBe(labels[6].y);
    expect(await y('2026-12-07')).toBe(labels[0].y);
  };
  await check();
  await page.reload();
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('[data-span="1"]')).toContainText('Calendar task 11');
  await expect(page.getByLabel('Kiểu hiển thị')).toHaveValue('rows');
  await check();
});

test('down the side, a day reads as a trace of its time logs', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 2600 });
  await setup(page);
  await showRows(page);
  const place = (id: number) =>
    page.locator(`[data-span="${id}"]`).evaluate((row) => {
      const lane = row.getBoundingClientRect();
      const bar = row.querySelector('.trace-bar')!.getBoundingClientRect();
      const label = row.querySelector('.trace-label')!.getBoundingClientRect();
      const hours = (x: number) => ((x - lane.left) * 8) / lane.width;
      return {
        start: hours(bar.left),
        end: hours(bar.right),
        y: lane.y,
        labelInside: label.left >= lane.left - 1 && label.right <= lane.right + 1,
      };
    });
  // Two logs of 5h and 3h: the second starts later, on its own line, where the first ends.
  const [first, second] = [await place(1), await place(2)];
  expect(first.start).toBeCloseTo(0, 1);
  expect(first.end).toBeCloseTo(5, 1);
  expect(second.start).toBeCloseTo(5, 1);
  expect(second.end).toBeCloseTo(8, 1);
  expect(second.y).toBeGreaterThan(first.y);
  expect(first.labelInside && second.labelInside).toBe(true);
  // A filter hides spans but leaves the others where they were.
  await page.getByLabel('Tìm issue').fill('Work 2');
  await expect(page.locator('[data-span]')).toHaveCount(1);
  expect((await place(2)).start).toBeCloseTo(5, 1);
  await page.getByLabel('Tìm issue').fill('');
  await page.route('**/api/issues/11/time-log', (r) =>
    r.fulfill({
      json: { activities: [{ value: '9', label: 'Development' }], defaultActivity: '9' },
    }),
  );
  // The full card, with its actions, opens under the span.
  await expect(page.locator('[data-entry]')).toHaveCount(0);
  await page.locator('[data-span="2"]').click();
  await expect(page.locator('[data-span="2"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-entry="2"]')).toContainText('Progress: 20%');
  await page
    .locator('[data-entry="2"]')
    .getByRole('button', { name: 'Log time issue #11' })
    .click();
  await expect(page.getByRole('dialog').getByLabel('Ngày')).toHaveValue('2026-12-01');
  await page.keyboard.press('Escape');
  await page.locator('[data-span="2"]').click();
  await expect(page.locator('[data-entry]')).toHaveCount(0);
});

test('down the side, progress charges like a battery instead of rising in waves', async ({
  page,
}) => {
  await setup(page);
  await showRows(page);
  const charge = (id: number) =>
    page.locator(`[data-span="${id}"] .entry-water`).evaluate((el) => {
      const [body, fill] = [el, el.firstElementChild!].map((e) => e.getBoundingClientRect());
      return {
        width: fill.width / body.width,
        height: fill.height / body.height,
        wave: getComputedStyle(el.firstElementChild!, '::before').content,
      };
    });
  await expect.poll(async () => (await charge(1)).width).toBeCloseTo(0.2, 2);
  await expect.poll(async () => (await charge(3)).width).toBeCloseTo(1, 2);
  expect(await charge(1)).toMatchObject({ height: 1, wave: 'none' });
});

test('down the side, a day over 8h stretches the scale and today is scrolled into view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 2600 });
  await setup(page);
  await showRows(page);
  const today = page.getByRole('region', { name: '2026-12-23' });
  await expect(today).toBeInViewport();
  const busy = Array.from({ length: 12 }, (_, i) => entry(200 + i, 11 + (i % 6), '2026-12-02', 1));
  await page.route('**/api/calendar?*', (r) =>
    r.fulfill({ json: { month: '2026-12', entries: [...entries, ...busy] } }),
  );
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  const day = page.getByRole('region', { name: '2026-12-02' });
  await expect(day.locator('[data-span]')).toHaveCount(13);
  await expect(today).toBeInViewport();
  expect(
    await page.locator('.trace-bar').evaluateAll((bars) =>
      bars.every((bar) => {
        const lane = bar.parentElement!.getBoundingClientRect();
        const { left, right } = bar.getBoundingClientRect();
        return left >= lane.left - 1 && right <= lane.right + 1;
      }),
    ),
  ).toBe(true);
  await page
    .getByRole('region', { name: 'Lịch time log theo tháng' })
    .evaluate((el) => (el.scrollLeft = 200));
  await expect(day.locator('.day-heading')).toBeInViewport({ ratio: 1 });
  await expect(day.locator('.day-done')).toContainText('1/6');
});

test('days count finished tasks and cards fill up to their progress', async ({ page }) => {
  await setup(page);
  // The two logs of issue 11 count as one task.
  const done = (date: string) => page.getByRole('region', { name: date }).locator('.day-done');
  await expect(done('2026-12-01')).toContainText('0/1');
  await expect(done('2026-12-02')).toContainText('1/1');
  await expect(done('2026-12-04')).toContainText('0/2');
  await expect(done('2026-12-06')).toHaveCount(0);
  await page.getByLabel('Tìm issue').fill('Calendar task 14');
  await expect(done('2026-12-04')).toContainText('0/2');
  await page.getByLabel('Tìm issue').fill('');
  const level = (id: number) =>
    page
      .locator(`[data-entry="${id}"] .entry-water`)
      .evaluate(
        (el) =>
          el.firstElementChild!.getBoundingClientRect().height / el.getBoundingClientRect().height,
      );
  await expect.poll(() => level(1)).toBeCloseTo(0.2, 2);
  await expect.poll(() => level(3)).toBeCloseTo(1, 2);
});

test('the finished count stays unknown while an issue could not be loaded', async ({ page }) => {
  await setup(page);
  await page.route(/\/api\/issues\/14$/, (r) =>
    r.fulfill({ status: 403, json: { code: 'PERMISSION_DENIED', message: 'Không có quyền.' } }),
  );
  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(page.locator('[data-entry="5"]')).toContainText('Không tải được');
  await expect(page.getByRole('region', { name: '2026-12-04' }).locator('.day-done')).toContainText(
    '–/2',
  );
});

test('the sidebar water moves and stays still when reduced motion is requested', async ({
  page,
}) => {
  await setup(page);
  const position = () =>
    page
      .locator('.sidebar .water-waves svg')
      .first()
      .evaluate((el) => el.getBoundingClientRect().x);
  const before = await position();
  await expect.poll(position).not.toBe(before);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect
    .poll(() =>
      page.locator('.sidebar .water').evaluate((el) => el.getAnimations({ subtree: true }).length),
    )
    .toBe(0);
});

test('the header stays in place while the page and the sidebar scroll', async ({ page }) => {
  await setup(page);
  for (const [width, height] of [
    [1280, 380],
    [390, 300],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      scrollTo(0, 600);
      document.querySelector('.sidebar')!.scrollTop = 600;
    });
    expect(await page.evaluate(() => scrollY)).toBe(600);
    expect(
      await page.evaluate(() =>
        ['.sidebar .brand', '.workspace-header'].map((part) => {
          const { x, y, height } = document.querySelector(part)!.getBoundingClientRect();
          // Nothing of the page may show through or on top.
          const top = document.elementFromPoint(x + 20, y + height / 2)!;
          return [y, !!top.closest(part)];
        }),
      ),
    ).toEqual([
      [0, true],
      [0, true],
    ]);
  }
});

test('every native command is declared in the Tauri manifest and permissions', () => {
  const read = (path: string) =>
    readFileSync(new URL(`../../apps/desktop/src-tauri/${path}`, import.meta.url), 'utf8');
  const commands = [...read('src/lib.rs').matchAll(/#\[tauri::command\]\s+(?:async )?fn (\w+)/g)];
  expect(commands.length).toBeGreaterThan(0);
  const granted = ['auth', 'calendar', 'projects', 'reports', 'tasks']
    .map((name) => read(`permissions/${name}.toml`))
    .join('');
  for (const [, command] of commands) {
    expect(read('build.rs')).toContain(`"${command}"`);
    expect(granted).toContain(`"${command}"`);
  }
});

test('desktop Calendar dispatches native commands and never calls HTTP', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
  await page.addInitScript(
    ({ connected, entries, detail, editor }) => {
      (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
        invoke: async (command: string, args?: unknown) => {
          if (command === 'open_issue') {
            (window as unknown as Record<string, unknown>).openedIssue = args;
            return null;
          }
          if (command === 'auth_status') return connected;
          if (command === 'calendar_month')
            return { month: '2026-12', entries: entries.slice(0, 2) };
          if (command === 'calendar_issue') return detail;
          if (command === 'calendar_issue_editor') return editor;
          if (command === 'calendar_complete_issue')
            return {
              issue: { ...detail, status: { id: 77, name: 'Resolved' }, done_ratio: 100 },
              updated: true,
              warning: null,
            };
          throw new Error(command);
        },
      };
    },
    { connected, entries, detail: issue(11), editor: editor(issue(11)) },
  );
  let httpCalls = 0;
  let popups = 0;
  page.on('popup', () => popups++);
  await page.route('**/api/**', (r) => {
    httpCalls++;
    return r.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('[data-entry="1"]')).toContainText('Calendar task 11');
  await page.getByRole('button', { name: 'Tự động Done / Resolved · Progress 100%' }).click();
  await expect(page.getByRole('progressbar', { name: 'Tiến độ cập nhật issue' })).toHaveAttribute(
    'value',
    '100',
  );
  await expect(page.locator('[data-entry="1"]')).toContainText('Progress: 100%');
  await page.locator('[data-entry="1"]').getByRole('link').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Record<string, unknown>).openedIssue))
    .toEqual({ id: 11 });
  expect(popups).toBe(0);
  expect(httpCalls).toBe(0);
});
