import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Elements that vary per build or animate, masked in every reference screenshot: the rotating hero (background and
 * credit), the dates (baked in at publish time) and the footer's year (baked in at build time). Each mask is a whole
 * element so a pixel change inside it never fails a screenshot.
 */
export function dynamicMask(page: Page): Locator[] {
  return [
    page.locator('.hero-bg'),
    page.locator('#hero-credit'),
    page.locator('time[datetime]'),
    page.locator('.footer-legal'),
  ];
}

/**
 * Loads every lazy image and the fonts before a full-page capture, so the reference is deterministic: a
 * `loading="lazy"` image that had not started yet would otherwise be blank in one run and painted in the next.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // Scroll through the page once so every `loading="lazy"` image starts, then force them all eager and wait for the
    // fonts and the images to decode: a lazy image that had not started would otherwise be blank in one run and
    // painted in the next.
    const step = window.innerHeight;
    for (let y = 0; y <= document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    window.scrollTo(0, 0);
    for (const image of document.querySelectorAll<HTMLImageElement>('img')) image.loading = 'eager';
    await document.fonts?.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
}

/** A full-page reference screenshot at the current project's viewport (390 or 1440), with a 1% pixel budget. */
export async function expectSnapshot(page: Page, name: string, mask: Locator[] = []): Promise<void> {
  await settle(page);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: true,
    animations: 'disabled',
    maxDiffPixelRatio: 0.01,
    mask: [...dynamicMask(page), ...mask],
  });
}
