import { expect, test, type Page } from './fixtures';
import type { ProjectItem, ProjectTaskQuery, Task } from '../../packages/contracts/src';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const projects: ProjectItem[] = [
  { id: 1, name: 'Alpha', parent: null, status: 1 },
  { id: 2, name: 'Alpha mobile', parent: { id: 1 }, status: 1 },
  // Its parent is closed, so it is not in the list.
  { id: 3, name: 'Beta', parent: { id: 99 }, status: 1 },
];
const task = (id: number, project: number): Task => ({
  id,
  subject: `Board task ${id}`,
  project: { id: project, name: `Project ${project}` },
  tracker: { id: 1, name: 'Task' },
  status: { id: 2, name: 'In Progress' },
  priority: { id: 2, name: 'Normal' },
  author: null,
  assigned_to: { id: 42, name: 'Demo User' },
  done_ratio: 40,
  start_date: null,
  due_date: id === 100 ? '2026-12-01' : null,
  created_on: '2026-12-01T00:00:00Z',
  updated_on: '2026-12-02T00:00:00Z',
});

async function setup(page: Page) {
  const queries: ProjectTaskQuery[] = [];
  const reads = { projects: 0, scans: 0, fail: false };
  await page.clock.install({ time: new Date(2026, 11, 31, 10) });
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: connected }));
  await page.route('**/api/projects/explorer?*', (r) => {
    reads.scans++;
    return r.fulfill({ json: { projects: [], tasks: [] } });
  });
  await page.route('**/api/projects', (r) => {
    reads.projects++;
    return r.fulfill({ json: projects });
  });
  await page.route('**/api/projects/tasks', (r) => {
    const query = r.request().postDataJSON() as ProjectTaskQuery;
    queries.push(query);
    if (reads.fail)
      return r.fulfill({
        status: 502,
        json: {
          code: 'UPSTREAM_UNAVAILABLE',
          message: 'Chưa kết nối được Redmine. Vui lòng thử lại.',
        },
      });
    const total = query.projectId === 1 ? 60 : 1;
    const ids = Array.from({ length: total }, (_, i) => query.projectId * 100 + i);
    const read = Math.min(total, query.offset + 25);
    return r.fulfill({
      json: {
        tasks: ids.slice(query.offset, read).map((id) => task(id, query.projectId)),
        total,
        next: [read < total ? read : null],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dự án nhanh', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Alpha', exact: true })).toBeVisible();
  return { queries, reads };
}
const pick = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const rows = (page: Page) => page.locator('[data-task]');

test('opening reads only the project names, then one page of the chosen project', async ({
  page,
}) => {
  const { queries, reads } = await setup(page);
  await page.waitForTimeout(600);
  expect(reads).toMatchObject({ projects: 1, scans: 0 });
  expect(queries).toHaveLength(0);

  await pick(page, 'Alpha');
  await expect(rows(page)).toHaveCount(25);
  await expect(page.locator('[data-task="100"]')).toContainText('Quá hạn');
  expect(queries).toEqual([
    {
      projectId: 1,
      onlyMine: false,
      onlyOpen: true,
      createdSince: null,
      search: '',
      offset: 0,
    },
  ]);
  // Scrolling to the end never loads by itself.
  const more = page.getByRole('button', { name: 'Tải thêm 25 issue' });
  await more.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  expect(queries).toHaveLength(1);
  await more.click();
  await expect(rows(page)).toHaveCount(50);
  await more.click();
  await expect(rows(page)).toHaveCount(60);
  await expect(more).toHaveCount(0);
  expect(queries.map((query) => query.offset)).toEqual([0, 25, 50]);
});

test('going back to a project or to the tab uses what was read until it is old', async ({
  page,
}) => {
  const { queries, reads } = await setup(page);
  await pick(page, 'Alpha');
  await expect(rows(page)).toHaveCount(25);
  await pick(page, 'Beta');
  await expect(rows(page)).toHaveCount(1);
  await pick(page, 'Alpha');
  await expect(rows(page)).toHaveCount(25);
  await pick(page, 'Tổng quan');
  await pick(page, 'Dự án nhanh');
  await expect(rows(page)).toHaveCount(25);
  await page.waitForTimeout(600);
  expect(queries).toHaveLength(2);
  expect(reads.projects).toBe(1);

  await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect.poll(() => queries.length).toBe(3);
  await expect(rows(page)).toHaveCount(25);
  await page.clock.fastForward('06:00');
  await pick(page, 'Beta');
  await expect.poll(() => queries.length).toBe(4);
});

test('quick changes and typing settle into one request', async ({ page }) => {
  const { queries } = await setup(page);
  await pick(page, 'Alpha');
  await expect(rows(page)).toHaveCount(25);
  await page.getByRole('checkbox', { name: 'Tạo gần đây' }).check();
  const slider = page.getByRole('slider', { name: 'Số tháng kể từ khi tạo issue' });
  await slider.press('End');
  await expect(page.locator('.month-track output')).toHaveText('12 tháng');
  await expect.poll(() => queries.at(-1)?.createdSince).toBe('2025-12-31');
  expect(queries.length).toBeLessThanOrEqual(3);

  const before = queries.length;
  const search = page.getByRole('searchbox', { name: 'Tìm issue' });
  await search.pressSequentially('login');
  await page.waitForTimeout(600);
  expect(queries).toHaveLength(before);
  await search.press('Enter');
  await expect.poll(() => queries.at(-1)?.search).toBe('login');
  expect(queries).toHaveLength(before + 1);
});

test('a failed read waits for the user, and projects are found without Redmine', async ({
  page,
}) => {
  const { queries, reads } = await setup(page);
  await page.getByRole('searchbox', { name: 'Tìm dự án' }).fill('mobile');
  await expect(page.getByRole('button', { name: 'Alpha', exact: true })).toHaveCount(0);
  reads.fail = true;
  await pick(page, 'Alpha mobile');
  await expect(page.getByRole('alert')).toContainText('Chưa kết nối được Redmine');
  await page.waitForTimeout(800);
  expect(queries).toHaveLength(1);
  reads.fail = false;
  await page.getByRole('button', { name: 'Thử lại' }).click();
  await expect(rows(page)).toHaveCount(1);
  expect(reads.projects).toBe(1);
});

test('subprojects open on demand, favorites come first and the page fits a phone', async ({
  page,
}) => {
  await setup(page);
  await expect(page.getByRole('button', { name: 'Alpha mobile', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mở rộng dự án Alpha', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Alpha mobile', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Yêu thích dự án Beta' }).click();
  await expect(page.getByRole('heading', { name: 'Yêu thích' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Beta', exact: true })).toHaveCount(2);
  await pick(page, 'Alpha');
  await expect(rows(page)).toHaveCount(25);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
