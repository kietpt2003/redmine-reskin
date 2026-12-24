import { expect, test, type Page } from './fixtures';

const connected = {
  redmineUrl: 'https://redmine.estuary.solutions/',
  profile: { id: 42, login: 'demo.user', displayName: 'Demo User' },
};
const anonymous = { ...connected, profile: null };

async function initial(page: Page) {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: anonymous }));
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
}

test('login submits only credentials, clears password and restores session on reload', async ({
  page,
}) => {
  await initial(page);
  let calls = 0;
  await page.route('**/api/auth/login', async (route) => {
    calls++;
    expect(route.request().postDataJSON()).toEqual({
      username: 'demo.user@estuary.solutions',
      password: ' password&= ',
    });
    await route.fulfill({ json: connected });
  });
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('  demo.user  ');
  await page.getByLabel('Mật khẩu', { exact: true }).fill(' password&= ');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
  expect(calls).toBe(1);
  expect(
    await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]),
  ).toEqual([['estuary.locale'], ['estuary.introSeen']]);
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: connected }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
});

test('the company domain is filled in, and a full address is never given it twice', async ({
  page,
}) => {
  await initial(page);
  const sent: string[] = [];
  await page.route('**/api/auth/login', (route) => {
    sent.push(route.request().postDataJSON().username);
    return route.fulfill({ status: 401, json: { code: 'INVALID_CREDENTIALS', message: 'Sai.' } });
  });
  const name = page.getByLabel('Tên đăng nhập', { exact: true });
  const domain = page.locator('#username-domain');
  await expect(domain).toHaveText('@estuary.solutions');
  await expect(name).toHaveAccessibleDescription('@estuary.solutions');
  // One field to look at: both parts are equally high.
  expect((await domain.boundingBox())?.height).toBe((await name.boundingBox())?.height);
  for (const [typed, shown] of [
    ['demo.user', 'demo.user'],
    ['demo.user@Estuary.Solutions ', 'demo.user'],
    ['guest@example.com', 'guest@example.com'],
  ]) {
    await name.fill(typed);
    await expect(name).toHaveValue(shown);
    await expect(domain).toHaveCount(shown.includes('@') ? 0 : 1);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('secret');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue('');
  }
  expect(sent).toEqual([
    'demo.user@estuary.solutions',
    'demo.user@estuary.solutions',
    'guest@example.com',
  ]);
});

test('wrong password shows the server error and allows a retry without retaining password', async ({
  page,
}) => {
  await initial(page);
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      status: 401,
      json: {
        code: 'INVALID_CREDENTIALS',
        message: 'Tên đăng nhập hoặc mật khẩu Redmine không đúng.',
      },
    }),
  );
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('demo.user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('incorrect');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('không đúng');
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Tên đăng nhập', { exact: true })).toHaveValue('demo.user');
});

test('pending login prevents duplicate submission and password visibility is accessible', async ({
  page,
}) => {
  await initial(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route('**/api/auth/login', async (route) => {
    calls++;
    await pending;
    await route.fulfill({ json: connected });
  });
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('demo.user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('secret');
  await page.getByRole('button', { name: 'Hiện mật khẩu' }).click();
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Đang kết nối Redmine…' })).toBeDisabled();
  await expect(page.getByLabel('Tên đăng nhập', { exact: true })).toBeDisabled();
  expect(calls).toBe(1);
  release();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
});

test('session expiry returns to login, while permission errors preserve the account view', async ({
  page,
}) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: connected }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 403, json: { code: 'PERMISSION_DENIED', message: 'Không có quyền.' } }),
  );
  await page.getByRole('button', { name: 'Kiểm tra kết nối' }).click();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Không có quyền.');
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 401,
      json: { code: 'SESSION_EXPIRED', message: 'Phiên Redmine đã hết hạn.' },
    }),
  );
  await page.getByRole('button', { name: 'Kiểm tra kết nối' }).click();
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('hết hạn');
});

test('logout drops profile and does not retain the previous password', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: connected }));
  await page.route('**/api/auth/logout', (route) => route.fulfill({ json: anonymous }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Đăng nhập vào không gian của bạn.' }),
  ).toBeVisible();
  await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue('');
});

test('offline and unsupported two-factor login show actionable errors', async ({ page }) => {
  await initial(page);
  await page.route('**/api/auth/login', (route) => route.abort('failed'));
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('demo.user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('secret');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('kiểm tra mạng');
  await page.route('**/api/auth/login', (route) =>
    route.fulfill({
      status: 422,
      json: {
        code: 'TWO_FACTOR_REQUIRED',
        message: 'Tài khoản yêu cầu xác thực hai bước. Vui lòng dùng Redmine gốc.',
      },
    }),
  );
  await page.getByLabel('Mật khẩu', { exact: true }).fill('secret');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('hai bước');
  await expect(page.getByRole('link', { name: 'Mở Redmine gốc' })).toHaveAttribute(
    'href',
    'https://redmine.estuary.solutions/',
  );
});

test('mobile login has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await initial(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeVisible();
});

test('desktop UI uses native auth commands instead of HTTP', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: async (command: string) => {
        const profile = { id: 42, login: 'demo.user', displayName: 'Demo User' };
        return {
          redmineUrl: 'https://redmine.estuary.solutions/',
          profile: command === 'auth_login' ? profile : null,
        };
      },
    };
  });
  let httpCalls = 0;
  await page.route('**/api/**', (route) => {
    httpCalls++;
    return route.abort();
  });
  await page.goto('/');
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('demo.user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('secret');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Xin chào, Demo User.' })).toBeVisible();
  expect(httpCalls).toBe(0);
});
