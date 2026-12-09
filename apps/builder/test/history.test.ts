import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { BuildHistory, HISTORY_FILE, HISTORY_LIMIT, type BuildRecord } from '../src/history.ts';

/* The builds the site went through the last ones, newest first, kept on the site volume across restarts. */

let dir: string;
const logs: string[] = [];
const log = (message: string): void => void logs.push(message);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'blog-history-'));
  logs.length = 0;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const record = (n: number, ok = true): BuildRecord => ({
  startedAt: `2026-12-09T10:${String(n).padStart(2, '0')}:00.000Z`,
  finishedAt: `2026-12-09T10:${String(n).padStart(2, '0')}:30.000Z`,
  ok,
  durationMs: 30_000,
  release: ok ? `2026120910${String(n).padStart(2, '0')}` : null,
  detail: ok ? `published ${n}` : `astro build failed ${n}`,
});

describe('BuildHistory', () => {
  it('starts empty when there is no file yet', async () => {
    const history = new BuildHistory(dir, log);
    await history.load();
    assert.deepEqual(history.list, []);
  });

  it('keeps the newest first and survives a restart', async () => {
    const history = new BuildHistory(dir, log);
    await history.load();
    await history.add(record(1));
    await history.add(record(2, false));

    assert.deepEqual(
      history.list.map((entry) => entry.detail),
      ['astro build failed 2', 'published 1'],
    );
    const restarted = new BuildHistory(dir, log);
    await restarted.load();
    assert.deepEqual(restarted.list, history.list);
  });

  it(`keeps only the last ${HISTORY_LIMIT}`, async () => {
    const history = new BuildHistory(dir, log);
    await history.load();
    for (let n = 0; n < HISTORY_LIMIT + 5; n += 1) await history.add(record(n % 60));

    assert.equal(history.list.length, HISTORY_LIMIT);
    assert.equal(JSON.parse(await readFile(join(dir, HISTORY_FILE), 'utf8')).length, HISTORY_LIMIT);
  });

  it('writes atomically: no temporary file is left behind', async () => {
    const history = new BuildHistory(dir, log);
    await history.load();
    await history.add(record(1));

    assert.deepEqual(await readdir(dir), [HISTORY_FILE]);
  });

  it('a file that is not the history is ignored, said once, and replaced by the next build', async () => {
    await writeFile(join(dir, HISTORY_FILE), '{ not json');
    const history = new BuildHistory(dir, log);
    await history.load();
    assert.deepEqual(history.list, []);
    assert.equal(logs.length, 1);
    assert.match(logs[0] ?? '', /build history/);

    await history.add(record(3));
    assert.equal(JSON.parse(await readFile(join(dir, HISTORY_FILE), 'utf8')).length, 1);
  });

  it('only well-formed records are loaded: a record with another shape is dropped', async () => {
    const good = record(1);
    await writeFile(
      join(dir, HISTORY_FILE),
      JSON.stringify([good, { ok: true }, 'text', null, { ...good, ok: 'yes' }, { ...good, durationMs: -1 }]),
    );
    const history = new BuildHistory(dir, log);
    await history.load();

    assert.deepEqual(history.list, [good]);
  });

  it('a build detail is cut so one failure cannot make the file grow without limit', async () => {
    const history = new BuildHistory(dir, log);
    await history.load();
    await history.add({ ...record(1, false), detail: 'x'.repeat(50_000) });

    assert.ok((history.list[0]?.detail.length ?? 0) <= 4_000);
  });

  it('a history that cannot be written is reported and the build is not affected', async () => {
    const history = new BuildHistory(join(dir, 'missing', 'folder'), log);
    await history.load();

    await assert.doesNotReject(history.add(record(1)));
    assert.equal(history.list.length, 1); // still known in memory until the next restart
    assert.match(logs.join('\n'), /could not save the build history/);
  });
});
