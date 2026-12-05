import { expect, test } from '@playwright/test';
import { expectAxeClean } from './axe';
import { loginAsAdmin } from './helpers';

test('the login screen is accessible', async ({ page }) => {
  await page.goto('/admin/');
  await expect(page.locator('.login')).toBeVisible();
  await expectAxeClean(page);
});

test('the admin main pages after login', async ({ page }) => {
  await loginAsAdmin(page);

  // Posts list: the seeded article is listed.
  await page.goto('/admin/#/');
  await expect(page.locator('h1').first()).toContainText('Posts');
  await expect(page.getByText('Mi primer artículo').first()).toBeVisible();
  await expectAxeClean(page);

  // Editor preview: the Markdown renders live with the same renderer and options as the site (math included).
  await page.goto('/admin/#/posts/new');
  await expect(page.locator('h1').first()).toContainText('Nuevo post');
  await page.locator('textarea.editor-input').fill('# Sección\n\nTexto con *énfasis* y $x + y$.');
  await expect(page.locator('.editor-preview .prose h2').first()).toContainText('Sección');
  await expect(page.locator('.editor-preview math').first()).toBeVisible();
  await expectAxeClean(page);

  // Settings and media: the hero gallery shows the seeded photo. Leaving the editor with its unsaved Markdown asks
  // for confirmation (the guard the admin shows); accept it, as the user choosing to leave.
  page.once('dialog', (dialog) => void dialog.accept());
  await page.goto('/admin/#/ajustes');
  await expect(page.locator('h1').first()).toContainText('Ajustes');
  await expect(page.locator('#settings-hero')).toBeVisible();
  await expect(page.locator('.hero-tile img').first()).toBeVisible();
  await expectAxeClean(page);
});
