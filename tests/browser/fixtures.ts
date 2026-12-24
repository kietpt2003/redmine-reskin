import { test as base, type Page } from '@playwright/test';

export { expect, type Page } from '@playwright/test';

/** The interface is English by default; most tests check the Vietnamese texts. */
export const useVietnamese = (page: Page) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('estuary.locale')) localStorage.setItem('estuary.locale', 'vi');
  });

/** Opens the app in Vietnamese after the contributor intro, which intro.spec.ts covers. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await useVietnamese(page);
    await page.addInitScript(() => sessionStorage.setItem('estuary.introSeen', '1'));
    await use(page);
  },
});
