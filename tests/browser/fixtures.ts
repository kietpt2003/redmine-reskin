import { test as base } from '@playwright/test';

export { expect, type Page } from '@playwright/test';

/** Opens the app after the contributor intro, which intro.spec.ts covers. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => sessionStorage.setItem('estuary.introSeen', '1'));
    await use(page);
  },
});
