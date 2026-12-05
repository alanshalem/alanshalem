import { expect, test } from '@playwright/test';
import { expectAxeClean } from './axe';
import { expectSnapshot } from './screenshot';

/**
 * The critical public pages, in both languages plus the localized 404. Every one is scanned by axe (no serious or
 * critical violations); the ones with a `snapshot` name are also compared against their committed reference at 390 and
 * 1440 px. The content is seeded by scripts/e2e.mjs before the suite runs.
 */
const pages: ReadonlyArray<{ path: string; heading: RegExp; snapshot?: string }> = [
  { path: '/es/', heading: /E2E Blog/i, snapshot: 'home-es' },
  { path: '/en/', heading: /E2E Blog/i, snapshot: 'home-en' },
  { path: '/es/articulos/', heading: /Artículos/i },
  { path: '/en/articles/', heading: /Articles/i },
  { path: '/es/articulos/mi-primer-articulo/', heading: /Mi primer artículo/i, snapshot: 'article-es' },
  { path: '/en/articles/my-first-article/', heading: /My first article/i, snapshot: 'article-en' },
  { path: '/es/temas/', heading: /Temas/i },
  { path: '/en/topics/', heading: /Topics/i },
  { path: '/es/temas/software/', heading: /software/i },
  { path: '/en/topics/software/', heading: /software/i },
];

for (const { path, heading, snapshot } of pages) {
  test(`public page ${path}`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status(), `${path} must answer 200`).toBe(200);
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('h1').first()).toContainText(heading);
    await expectAxeClean(page);
    if (snapshot) await expectSnapshot(page, snapshot);
  });
}

test('an article renders math, highlighted code and an image', async ({ page }) => {
  await page.goto('/es/articulos/mi-primer-articulo/');
  await expect(page.locator('h1').first()).toContainText('Mi primer artículo');
  // Inline and display TeX become MathML (packages/math, Temml).
  await expect(page.locator('main math').first()).toBeVisible();
  // A fenced code block becomes highlighted code (class-based hljs-* spans).
  await expect(page.locator('main pre code.language-py').first()).toBeVisible();
  // The Markdown image is served from /media (the API's optimized asset).
  await expect(page.locator('main img').first()).toBeVisible();
  await expectAxeClean(page);
});

test('localized 404 page', async ({ page }) => {
  const response = await page.goto('/es/noexiste');
  expect(response?.status()).toBe(404);
  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('h1').first()).toContainText('Esta página no existe.');
  await expectAxeClean(page);
});
