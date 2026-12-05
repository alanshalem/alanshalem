import { expect, type Page } from '@playwright/test';

/** The throwaway admin password of the local stack (scripts/e2e.mjs writes its hash as ADMIN_PASSWORD_HASH). */
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'blog-e2e-test-password';

/** The header the admin's API requires on every mutation (the same value apps/admin sends). */
export const CSRF_HEADERS = { 'X-Requested-With': 'blog-admin' };

/** Logs the admin in through the login screen (the browser sets the __Host-admin cookie). */
export async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto('/admin/');
  await page.locator('#login-password').fill(ADMIN_PASSWORD);
  await page.locator('.login button[type="submit"]').click();
  await expect(page.locator('.shell-header')).toBeVisible();
}
