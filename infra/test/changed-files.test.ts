import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// scripts/changed-files.mjs: the files CI and ci:local format-check and lint are the ones changed against the base
// branch (committed on the branch or still uncommitted), never the whole repo. Exercised on a scratch git repository.
const script = fileURLToPath(new URL('../../scripts/changed-files.mjs', import.meta.url));
const load = async () =>
  (await import(new URL('../../scripts/changed-files.mjs', import.meta.url).href)) as {
    changedFiles: (options?: { cwd?: string; since?: string }) => string[];
  };

let repo = '';
const git = (...args: string[]): string => {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
};
const write = (path: string, text: string): void => {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const cli = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } });

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'changed-files-'));
  git('init', '--quiet', '--initial-branch=master');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  for (const path of ['kept.ts', 'edited.ts', 'deleted.ts', 'renamed.ts', 'docs/old.md']) write(path, `// ${path}\n`);
  git('add', '-A');
  git('commit', '--quiet', '-m', 'base');
  git('switch', '--quiet', '-c', 'feature');
  write('edited.ts', '// edited\n');
  write('added.ts', '// added\n');
  git('rm', '--quiet', 'deleted.ts');
  mkdirSync(join(repo, 'moved'));
  git('mv', 'renamed.ts', 'moved/renamed.ts');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'feature');
  write('docs/old.md', '# uncommitted\n');
  write('untracked.ts', '// never added\n');
});

after(() => rmSync(repo, { recursive: true, force: true }));

describe('changedFiles', () => {
  it('lists files committed on the branch and uncommitted edits, without deleted or untracked files', async () => {
    const { changedFiles } = await load();
    assert.deepEqual(changedFiles({ cwd: repo }), ['added.ts', 'docs/old.md', 'edited.ts', 'moved/renamed.ts']);
  });

  it('compares against an explicit base commit when CI gives one (a push compares with the previous tip)', async () => {
    const { changedFiles } = await load();
    const feature = git('rev-parse', 'HEAD');
    assert.deepEqual(changedFiles({ cwd: repo, since: feature }), ['docs/old.md']);
  });

  it('falls back to the base branch when the given commit is the all-zero SHA of a new branch', async () => {
    const { changedFiles } = await load();
    assert.deepEqual(changedFiles({ cwd: repo, since: '0'.repeat(40) }), [
      'added.ts',
      'docs/old.md',
      'edited.ts',
      'moved/renamed.ts',
    ]);
  });

  it('fails with a clear message when the given base commit is unknown, instead of checking nothing', async () => {
    const { changedFiles } = await load();
    assert.throws(() => changedFiles({ cwd: repo, since: 'f'.repeat(40) }), /No base to compare against/);
  });
});

describe('changed-files CLI', () => {
  it('rejects an unknown tool with the usage', () => {
    const result = cli(['stylelint']);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /^Usage: node scripts\/changed-files\.mjs <prettier\|eslint\|dotnet-format>/);
  });

  it('passes without running the tool when no file of its kind changed', () => {
    const result = cli(['dotnet-format']);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /dotnet-format: no changed files to check/);
  });

  it('runs the tool on the changed files only and fails when it fails', () => {
    // Prettier's defaults here (no config in the scratch repo): `// edited` is fine, a missing semicolon is not.
    write('edited.ts', 'export const x = 1\n');
    try {
      const result = cli(['prettier']);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /prettier: 4 changed files since [0-9a-f]{12}/);
      assert.match(result.stdout + result.stderr, /edited\.ts/);
      assert.doesNotMatch(result.stdout + result.stderr, /kept\.ts|untracked\.ts/);
    } finally {
      write('edited.ts', '// edited\n');
    }
  });
});
