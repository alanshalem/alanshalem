import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';

import { INLINE_SCRIPTS } from '../src/lib/csp.ts';
import { READ_ATTRIBUTE, READ_DELAY_MS, READ_ENDPOINT, READS_SCRIPT } from '../src/lib/reads.ts';

/*
 * The read beacon: after a post has been on screen for a few seconds, the page tells the API its language and slug,
 * and nothing else. It sets no cookie, reads no storage, and stays silent for visitors who ask not to be tracked.
 */

interface Sent {
  url: string;
  init: { method: string; keepalive: boolean; headers: Record<string, string>; body: string };
}

interface Page {
  marker?: string;
  lang?: string;
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
  hidden?: boolean;
  rejectFetch?: boolean;
}

/** Runs the script in a context with a fake page; returns what it sent, the timers it set and the listeners it added. */
function run(page: Page): {
  sent: Sent[];
  timers: Array<{ run: () => void; ms: number }>;
  listeners: Array<{ type: string; run: () => void }>;
  document: { hidden: boolean };
} {
  const sent: Sent[] = [];
  const timers: Array<{ run: () => void; ms: number }> = [];
  const listeners: Array<{ type: string; run: () => void }> = [];
  const document = {
    hidden: page.hidden ?? false,
    documentElement: { lang: page.lang ?? 'es' },
    querySelector: (selector: string) =>
      selector === `[${READ_ATTRIBUTE}]` && page.marker !== undefined
        ? { getAttribute: (name: string) => (name === READ_ATTRIBUTE ? (page.marker as string) : null) }
        : null,
    addEventListener: (type: string, run: () => void) => void listeners.push({ type, run }),
  };
  runInNewContext(READS_SCRIPT, {
    document,
    navigator: { doNotTrack: page.doNotTrack ?? null, globalPrivacyControl: page.globalPrivacyControl },
    setTimeout: (run: () => void, ms: number) => void timers.push({ run, ms }),
    JSON,
    fetch: (url: string, init: Sent['init']) => {
      sent.push({ url, init });
      return page.rejectFetch ? Promise.reject(new Error('offline')) : Promise.resolve({});
    },
  });
  return { sent, timers, listeners, document };
}

describe('READS_SCRIPT', () => {
  it('waits READ_DELAY_MS on a visible page and then posts the language and slug, same-origin, with nothing else', () => {
    const { sent, timers } = run({ marker: 'mi-post', lang: 'es' });
    assert.equal(sent.length, 0, 'nothing is sent while the page has not been read');
    assert.deepEqual(
      timers.map((timer) => timer.ms),
      [READ_DELAY_MS],
    );

    timers[0]?.run();

    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.url, READ_ENDPOINT);
    assert.equal(sent[0]?.init.method, 'POST');
    assert.equal(sent[0]?.init.keepalive, true);
    assert.deepEqual(JSON.parse(sent[0]?.init.body ?? ''), { lang: 'es', slug: 'mi-post' });
    assert.deepEqual(Object.keys(sent[0]?.init ?? {}).sort(), ['body', 'headers', 'keepalive', 'method']);
    assert.deepEqual(Object.keys(sent[0]?.init.headers ?? {}), ['Content-Type']);
  });

  it('sends the page language as it is (English pages say en)', () => {
    const { sent, timers } = run({ marker: 'my-post', lang: 'en' });
    timers[0]?.run();
    assert.deepEqual(JSON.parse(sent[0]?.init.body ?? ''), { lang: 'en', slug: 'my-post' });
  });

  it('a page that is hidden when the time is up waits until it is visible again, and sends once', () => {
    const { sent, timers, listeners, document } = run({ marker: 'x', hidden: true });
    timers[0]?.run();
    assert.equal(sent.length, 0);
    assert.deepEqual(
      listeners.map((listener) => listener.type),
      ['visibilitychange'],
    );

    document.hidden = false;
    listeners[0]?.run();
    assert.equal(sent.length, 1);
  });

  it('does nothing on a page without a post marker, and for Do Not Track and Global Privacy Control', () => {
    for (const page of [
      {},
      { marker: 'x', doNotTrack: '1' },
      { marker: 'x', globalPrivacyControl: true },
    ] satisfies Page[]) {
      const { sent, timers } = run(page);
      assert.deepEqual(timers, [], JSON.stringify(page));
      assert.equal(sent.length, 0);
    }
  });

  it('a failed request is swallowed: the page never shows an error for a counter', async () => {
    const { timers } = run({ marker: 'x', rejectFetch: true });
    assert.doesNotThrow(() => timers[0]?.run());
    await new Promise((resolve) => setImmediate(resolve));
  });

  it('touches no cookie and no storage, and stays small', () => {
    assert.doesNotMatch(
      READS_SCRIPT,
      /cookie|localStorage|sessionStorage|indexedDB|fingerprint|canvas|userAgent|referrer/i,
    );
    assert.ok(Buffer.byteLength(READS_SCRIPT) <= 600, `${Buffer.byteLength(READS_SCRIPT)} bytes`);
  });

  it('is registered for the CSP and used by the post page only, through its marker', () => {
    assert.equal(INLINE_SCRIPTS.READS_SCRIPT, READS_SCRIPT);
    const post = readFileSync(new URL('../src/pages/[lang]/[posts]/[slug].astro', import.meta.url), 'utf8');
    assert.match(post, /set:html=\{READS_SCRIPT\}/);
    assert.match(post, /\{\.\.\.\{ \[READ_ATTRIBUTE\]: post\.slug \}\}/);
    const home = readFileSync(new URL('../src/pages/[lang]/index.astro', import.meta.url), 'utf8');
    assert.doesNotMatch(home, /READS_SCRIPT/);
  });
});
