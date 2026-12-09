import { readFile } from 'node:fs/promises';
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

  // The new screens (audit log, system, publish status, reads): axe, and no horizontal overflow from 390 px up.
  for (const hash of ['#/registro', '#/sistema', '#/publicacion', '#/lecturas']) {
    await page.goto(`/admin/${hash}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByText('Cargando', { exact: false })).toHaveCount(0);
    await expectAxeClean(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${hash} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(0);
  }

  // Settings and media: the hero gallery shows the seeded photo. Leaving the editor with its unsaved Markdown asks
  // for confirmation (the guard the admin shows); accept it, as the user choosing to leave.
  page.once('dialog', (dialog) => void dialog.accept());
  await page.goto('/admin/#/ajustes');
  await expect(page.locator('h1').first()).toContainText('Ajustes');
  await expect(page.locator('#settings-hero')).toBeVisible();
  await expect(page.locator('.hero-tile img').first()).toBeVisible();
  await expectAxeClean(page);
});

// A real browser's User-Agent: the default one says HeadlessChrome and the read counter (rightly) ignores robots.
test.describe('reads, publishing, audit and export', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  });

  test('a read is counted without cookies, and the screens show it, the publish status, the audit log and the export', async ({
    page,
    context,
  }) => {
    // The flow counts a read and downloads an export: it runs once (mobile), not at both viewports.
    test.skip(test.info().project.name !== 'mobile', 'the admin tools flow runs at the mobile viewport only');

    // A visitor reads a post: after a few seconds the page tells the API, with no cookie in either direction.
    const beacon = page.waitForResponse((response) => response.url().endsWith('/api/reads'), { timeout: 30_000 });
    await page.goto('/es/articulos/mi-primer-articulo/');
    const response = await beacon;
    expect(response.status()).toBe(204);
    expect(response.headers()['set-cookie']).toBeUndefined();
    expect(response.request().postDataJSON()).toEqual({ lang: 'es', slug: 'mi-primer-articulo' });
    expect(await context.cookies()).toEqual([]);

    await loginAsAdmin(page);

    // Reads: the post shows up with its language, in the chart's table and the per-post table.
    await page.goto('/admin/#/lecturas');
    await expect(page.getByRole('heading', { level: 1, name: 'Lecturas' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Español' }).first()).toBeVisible();
    await expect(page.getByRole('rowheader', { name: 'Mi primer artículo' })).toBeVisible();
    await page.getByRole('button', { name: '7 días' }).click();
    await expect(page.getByRole('button', { name: '7 días' })).toHaveAttribute('aria-pressed', 'true');

    // Backups and health: the local stack has no host backup folder, so the card says there is no data yet.
    await page.goto('/admin/#/sistema');
    await expect(page.getByText('El servidor todavía no informó ningún backup de este sistema.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: /Posts programados/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Errores recientes' })).toBeVisible();

    // Publishing: the header's badge and the view say whether the site was published, and it can be asked again.
    await page.goto('/admin/#/publicacion');
    await expect(page.getByRole('heading', { level: 1, name: 'Publicación' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Últimas publicaciones' })).toBeVisible();
    await expect(page.locator('.publish-badge')).toHaveAttribute('aria-label', /Sitio publicado|Publicando/);
    await page.getByRole('button', { name: 'Publicar de nuevo' }).click();
    await expect(page.getByText('Se pidió publicar de nuevo', { exact: false })).toBeVisible();

    // Export: a zip with the posts in Markdown, and the download is a line in the audit log.
    await page.goto('/admin/#/');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar posts (.zip)' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^blog-posts-\d{4}-\d{2}-\d{2}\.zip$/);
    const bytes = await readFile((await download.path())!);
    expect(bytes.subarray(0, 2).toString('latin1')).toBe('PK');
    expect(bytes.includes(Buffer.from('es/mi-primer-articulo.md'))).toBe(true);

    await page.goto('/admin/#/registro');
    await expect(page.getByText('Descargó los posts en Markdown').first()).toBeVisible();
    await expect(page.getByText('Pidió publicar el sitio de nuevo').first()).toBeVisible();
    await expect(page.getByText('Inició sesión').first()).toBeVisible();
    await page.getByLabel('Tipo de acción').selectOption('exports.');
    await page.getByLabel('Resultado').selectOption('succeeded');
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await expect(page.getByText('Pidió publicar el sitio de nuevo')).toHaveCount(0);
  });
});
