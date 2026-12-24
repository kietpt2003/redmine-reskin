import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { versionFromSubjects } from '../../scripts/app-version.mjs';
import { useVietnamese } from './fixtures';

const redmineUrl = 'https://redmine.estuary.solutions/';
const profile = { id: 42, login: 'demo.user', displayName: 'Demo User' };
const contributors: { login: string; name: string }[] = JSON.parse(
  readFileSync(new URL('../../apps/web/src/intro/contributors.json', import.meta.url), 'utf8'),
);
const signIn = (page: Page) =>
  page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' });
const intro = (page: Page) => page.getByRole('main', { name: 'Giới thiệu đội ngũ phát triển' });

async function anonymous(page: Page, locale?: 'default') {
  if (!locale) await useVietnamese(page);
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { redmineUrl, profile: null } }));
}

test('the intro comes first with names and bundled avatars, and Skip opens sign-in', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).hostname !== '127.0.0.1') external.push(r.url());
  });
  await anonymous(page);
  await page.goto('/');
  await expect(intro(page)).toBeVisible();
  await expect(signIn(page)).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveCount(contributors.length);
  for (const [i, person] of contributors.entries()) {
    const item = page.getByRole('listitem').nth(i);
    await expect(item).toContainText(person.name);
    await expect(item).toContainText(`@${person.login}`);
    await expect
      .poll(() => item.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(signIn(page)).toBeVisible();
  await page.reload();
  await expect(signIn(page)).toBeVisible();
  expect(external.filter((url) => !url.startsWith('data:'))).toEqual([]);
});

test('the intro ends by itself and with Escape', async ({ page, context }) => {
  await page.clock.install();
  await anonymous(page);
  await page.goto('/');
  await expect(intro(page)).toBeVisible();
  await page.clock.runFor(7500);
  await expect(signIn(page)).toBeVisible();

  const other = await context.newPage();
  await anonymous(other);
  await other.goto('/');
  await expect(intro(other)).toBeVisible();
  await other.keyboard.press('Escape');
  await expect(signIn(other)).toBeVisible();
});

test('desktop also starts with the intro and skips to sign-in', async ({ page }) => {
  await useVietnamese(page);
  await page.addInitScript((redmineUrl) => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: async () => ({ redmineUrl, profile: null }),
    };
  }, redmineUrl);
  await page.goto('/');
  await expect(intro(page)).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(contributors.length);
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(signIn(page)).toBeVisible();
  await expect(page.getByText('DESKTOP APP')).toBeVisible();
});

test('shows the company name and the version and commit of Git', async ({ page }) => {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const version = versionFromSubjects(git('log', '--format=%s').split('\n'));
  await anonymous(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  await expect(
    page.getByText(`v${version} · ${git('rev-parse', '--short=7', 'HEAD')}`),
  ).toBeVisible();
  await expect(page.getByText('© Estuary Solutions · Nội bộ công ty')).toBeVisible();
  await expect(page.getByText('KHÔNG GIAN LÀM VIỆC CHUYÊN SÂU')).toBeVisible();
  await expect(page.getByText('Cùng một đội ngũ chuyên nghiệp.')).toBeVisible();
  await expect(page.getByText('ĐƯỢC XÂY DỰNG BỞI ESTUARY SOLUTIONS')).toBeVisible();
  await expect(page.locator('.brand')).toContainText('Estuary Solutions');
  await expect(page).toHaveTitle('Estuary Solutions · Redmine');
});

test('the blue panel moves, but stays still when reduced motion is requested', async ({ page }) => {
  await anonymous(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  const position = () =>
    page
      .locator('.water-waves svg')
      .first()
      .evaluate((el) => el.getBoundingClientRect().x);
  const before = await position();
  await expect.poll(position).not.toBe(before);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const running = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => ((a.effect as KeyframeEffect).target as Element).closest('.water')).length,
    );
  await expect.poll(running).toBe(0);
});

test('starts in English, translates visible errors and remembers the chosen language', async ({
  page,
}) => {
  await anonymous(page, 'default');
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText('A WORKSPACE FOR DEEP WORK')).toBeVisible();
  await expect(page.getByText('One professional team.')).toBeVisible();
  await expect(page.getByText('BUILT BY ESTUARY SOLUTIONS')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace.' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  const fail = (message: string) =>
    page.route('**/api/auth/login', (r) =>
      r.fulfill({ status: 401, json: { code: 'INVALID_CREDENTIALS', message } }),
    );
  const submit = async () => {
    await page.getByLabel('Username', { exact: true }).fill('demo.user');
    await page.getByLabel('Password', { exact: true }).fill('secret');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  await fail('Tên đăng nhập hoặc mật khẩu Redmine không đúng.');
  await submit();
  await expect(page.getByRole('alert')).toHaveText('Incorrect Redmine username or password.');
  await page.getByRole('button', { name: 'Tiếng Việt' }).click();
  await expect(page.getByRole('alert')).toContainText('không đúng');
  await page.getByRole('button', { name: 'English' }).click();
  await fail('Written by Redmine');
  await submit();
  await expect(page.getByRole('alert')).toHaveText('Written by Redmine');

  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { redmineUrl, profile } }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hello, Demo User.' })).toBeVisible();
  await page.getByRole('button', { name: 'Tiếng Việt' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
});

test('no Vietnamese interface text is left in English', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00Z'));
  await page.addInitScript(() => {
    sessionStorage.setItem('estuary.introSeen', '1');
  });
  const ref = (id: number, name: string) => ({ id, name });
  const issue = {
    id: 11,
    subject: 'Task',
    project: ref(1, 'Demo'),
    tracker: ref(1, 'Task'),
    status: ref(2, 'New'),
    done_ratio: 0,
    description: '',
    assigned_to: null,
    priority: null,
    start_date: null,
    due_date: null,
  };
  await page.route('**/api/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    const json = path.endsWith('/auth/me')
      ? { redmineUrl, profile }
      : path.endsWith('/calendar')
        ? {
            month: '2026-12',
            entries: [
              {
                id: 1,
                issue: { id: 11 },
                user: ref(42, 'Demo User'),
                project: ref(1, 'Demo'),
                hours: 1.5,
                spent_on: '2026-12-01',
                comments: '',
                activity: ref(1, 'Development'),
              },
            ],
          }
        : path.endsWith('/explorer')
          ? {
              projects: [{ id: 1, name: 'Demo', parent: null, status: 1 }],
              tasks: [{ ...issue, parent: null, spent_hours: 1 }],
            }
          : path.endsWith('/editor')
            ? {
                issue,
                lockVersion: '1',
                fields: [
                  {
                    key: 'issue[subject]',
                    label: 'Tiêu đề',
                    kind: 'text',
                    required: true,
                    multiple: false,
                    values: ['Task'],
                    options: [],
                  },
                ],
              }
            : path.endsWith('/time-log')
              ? { activities: [{ value: '9', label: 'Development' }], defaultActivity: '9' }
              : issue;
    return r.fulfill({ json });
  });
  const vietnamese = () =>
    page.evaluate(() => {
      const texts = [document.body.innerText];
      for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]'))
        if (!el.closest('.language-switch'))
          for (const name of ['aria-label', 'title', 'placeholder'])
            texts.push(el.getAttribute(name) ?? '');
      return texts.join('\n').match(/.*[À-ỹ].*/g) ?? [];
    });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hello, Demo User.' })).toBeVisible();
  expect(await vietnamese()).toEqual([]);

  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('[data-entry="1"]')).toContainText('Status: New');
  await expect(page.getByLabel('Month shown').locator('option:checked')).toHaveText('December');
  expect(await vietnamese()).toEqual([]);
  await page.getByRole('button', { name: 'Edit issue #11' }).click();
  await expect(page.getByRole('dialog').getByLabel('Subject')).toBeVisible();
  expect(await vietnamese()).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Log time for issue #11' }).click();
  await expect(page.getByRole('dialog').getByLabel('Activity')).toBeVisible();
  expect(await vietnamese()).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await expect(page.getByText('1 task · 1 project ·', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Expand project Demo' }).click();
  expect(await vietnamese()).toEqual([]);
});

for (const width of [390, 700, 900, 1180])
  test(`intro, sign-in and workspace fit a ${width}px window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await anonymous(page);
    const fits = () =>
      page.evaluate(() => {
        const brand = document.querySelector('.brand')!;
        const parent = brand.parentElement!.getBoundingClientRect();
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          brand.getBoundingClientRect().right <= parent.right
        );
      });
    await page.goto('/');
    await expect(intro(page)).toBeVisible();
    expect(await fits()).toBe(true);
    await page.getByRole('button', { name: 'Bỏ qua' }).click();
    await expect(signIn(page)).toBeVisible();
    expect(await fits()).toBe(true);
    await page.route('**/api/auth/me', (r) => r.fulfill({ json: { redmineUrl, profile } }));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
    expect(await fits()).toBe(true);
  });
