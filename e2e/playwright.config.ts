import { defineConfig } from '@playwright/test';

// The throwaway stack's Caddy is published on the host's loopback; the container runs with the host's network
// (scripts/e2e.mjs) so `localhost` is the stack — and, crucially, the browser treats `localhost` as a secure origin,
// which the admin's `__Host-admin` cookie (Secure + __Host-) needs over plain HTTP. E2E_BASE_URL lets a local run
// override it.
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:18082';
// The container writes its artifacts here (a mounted scratch directory), never into the read-only repository.
const resultsDir = process.env.E2E_RESULTS_DIR ?? '/e2e-results';

export default defineConfig({
  testDir: './tests',
  // Two projects, one per reference viewport (the site's canonical widths: 390 mobile, 1440 desktop). Chromium only:
  // the reference screenshots are generated inside the pinned image so the fonts and rendering match CI.
  projects: [
    { name: 'mobile', use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
  ],
  // Small and fast: a handful of flows, a bounded timeout per test, and one worker so the admin's login rate limit and
  // the site under test are never approached by the suite itself.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  // The suite must be deterministic: a failure is reported, not retried away (the acceptance gate requires two clean
  // runs in a row).
  retries: 0,
  forbidOnly: true,
  outputDir: `${resultsDir}/test-results`,
  reporter: [['list'], ['html', { outputFolder: `${resultsDir}/report`, open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    // The site honors prefers-reduced-motion (scroll reveals and the hero rotation): disable motion so the pages are
    // fully visible and the reference screenshots are stable.
    reducedMotion: 'reduce',
    colorScheme: 'dark',
    // The admin's UI language follows navigator.language; fix it to the site's default (es) so its labels are stable.
    locale: 'es-AR',
  },
  // The baselines are committed next to the tests, generated inside the image (CI fonts, CI rendering).
  snapshotPathTemplate: '{testDir}/screenshots/{projectName}/{arg}{ext}',
});
