import { expect, test, type Page } from '@playwright/test';
import type { ExplorerData, ExplorerTask } from '../../packages/contracts/src';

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

test('a long subject never pushes the task buttons out of the project', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await setup(page);
  await page.route('**/api/projects/explorer?*', (r) =>
    r.fulfill({
      json: { ...data, tasks: [task(21, 2, { subject: 'A very long subject '.repeat(12) })] },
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
    ({ connected, data }) => {
      const calls: unknown[] = [];
      Object.assign(window, {
        calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args: unknown) => {
            if (command === 'auth_status') return connected;
            calls.push([command, args]);
            return command === 'explorer_load' ? data : null;
          },
        },
      });
    },
    { connected, data },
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
  await page.locator('[data-task="31"]').getByRole('link', { name: '+ Subtask' }).click();
  const calls = () => page.evaluate(() => (window as unknown as { calls: unknown[][] }).calls);
  await expect
    .poll(async () => (await calls()).slice(-2))
    .toEqual([
      ['open_project', { id: 3 }],
      ['open_new_subtask', { projectId: 3, parentId: 31 }],
    ]);
  expect((await calls())[0][0]).toBe('explorer_load');
  expect(http).toBe(0);
});
