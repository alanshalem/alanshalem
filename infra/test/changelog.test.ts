import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// `pnpm changelog` (scripts/generate-changelog.ts) through its command line, on a scratch repository in the system
// temp folder: tags are ordered by release date (so a SemVer v1.0.0 that re-tags the last CalVer release comes after
// it, not before every CalVer tag), a tag on the same commit renders as a rename note, and commits after the last tag
// sit under Unreleased.

const SCRIPT = fileURLToPath(new URL('../../scripts/generate-changelog.ts', import.meta.url));

let root: string;
const at = (path: string): string => join(root, path);

const git = (args: string[], env: Record<string, string> = {}): void => {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(result.status, 0, result.stderr);
};

const commit = (date: string, message: string): void => {
  git(['commit', '-q', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
};

const writeThenCommit = (date: string, message: string, content: string): void => {
  writeFileSync(at('a.txt'), content);
  git(['add', 'a.txt']);
  commit(date, message);
};

/** A small replica of the real history: two CalVer tags, a CalVer tag re-tagged as v1.0.0, then one more commit. */
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'changelog-'));
  mkdirSync(at('docs'), { recursive: true });
  git(['init', '-q']);
  git(['config', 'user.name', 'Test']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'commit.gpgsign', 'false']);
  writeThenCommit('2026-11-27T10:00:00Z', 'feat: alpha', 'a\n');
  git(['tag', 'v2026.11.27']);
  writeThenCommit('2026-11-29T10:00:00Z', 'fix: beta', 'b\n');
  git(['tag', 'v2026.11.29']);
  writeThenCommit('2026-12-04T10:00:00Z', 'feat: gamma', 'c\n');
  git(['tag', 'v2026.12.04']);
  git(['tag', '-a', 'v1.0.0', '-m', 'first SemVer'], { GIT_COMMITTER_DATE: '2026-12-06T01:45:00Z' });
  writeThenCommit('2026-12-07T10:00:00Z', 'feat: delta', 'd\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const run = (): { status: number | null; stdout: string; stderr: string } => {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

const changelog = (): string => readFileSync(at('docs/CHANGELOG.md'), 'utf8');

describe('pnpm changelog', () => {
  it('orders tags by release date, re-tags as a rename note and puts later commits under Unreleased', () => {
    const result = run();

    assert.equal(result.status, 0, result.stderr);
    const text = changelog();

    // Unreleased first, then the tags in release order (oldest first): the CalVer tags, then v1.0.0 re-tags v2026.12.04.
    const headers = [...text.matchAll(/^## \[(.*?)\]/gm)].map((match) => match[1]);
    assert.deepEqual(headers, ['Unreleased', 'v2026.11.27', 'v2026.11.29', 'v2026.12.04', 'v1.0.0']);

    // v1.0.0 has its own section dated by the tag (UTC), not the commit, and names the release it re-tags.
    assert.match(text, /## \[v1\.0\.0\] - 2026-12-06\n\nSame code as `v2026\.12\.04` \(no commits of its own\)\./);

    // The commit after the last tag lands under Unreleased.
    assert.match(text, /## \[Unreleased\]\n\n### Added\n\n- Delta/);
  });
});
