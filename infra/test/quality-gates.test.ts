import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

// Guards over the local quality gates: the git hooks (Husky), what they run on the staged files (lint-staged) and the
// commit message rule (commitlint). The hooks must stay fast (only staged files) and must never break an install that
// has no git repository or no root dev dependencies (the Docker images).
const root = new URL('../../', import.meta.url);
const read = (path: string): string =>
  existsSync(new URL(path, root)) ? readFileSync(new URL(path, root), 'utf8') : '';

/** Lines without comments or blank lines, trimmed. */
const code = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

describe('git hooks', () => {
  const manifest = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };

  it('installs Husky on `pnpm install` without failing where Husky is absent (production image installs)', () => {
    assert.equal(manifest.scripts?.prepare, 'husky || exit 0');
  });

  it('pre-commit runs lint-staged and nothing else', () => {
    assert.deepEqual(code(read('.husky/pre-commit')), ['lint-staged']);
  });

  it('commit-msg checks the message with commitlint', () => {
    assert.deepEqual(code(read('.husky/commit-msg')), ['commitlint --edit "$1"']);
  });
});

describe('lint-staged', () => {
  type Task = string | string[] | ((files: string[]) => string | string[]);
  const configUrl = new URL('.lintstagedrc.mjs', root);
  const load = async (): Promise<Record<string, Task>> =>
    existsSync(configUrl) ? ((await import(configUrl.href)) as { default: Record<string, Task> }).default : {};

  it('formats and lints TypeScript, JavaScript, JSON, YAML, HTML, Markdown, CSS and the API C#', async () => {
    assert.deepEqual(Object.keys(await load()), [
      '*.{ts,tsx,mts,cts,js,mjs,cjs}',
      '*.{json,yml,yaml,html,md,css}',
      'apps/api/**/*.cs',
    ]);
  });

  it('runs every command on the staged files only, never on a whole folder', async () => {
    const config = await load();
    assert.ok(Object.keys(config).length > 0, 'missing .lintstagedrc.mjs');
    for (const [glob, task] of Object.entries(config)) {
      if (typeof task === 'function') {
        const api = fileURLToPath(new URL('apps/api', root));
        const staged = [join(api, 'src', 'Blog.Domain', 'Post.cs')];
        const command = [task(staged)].flat().join('\n');
        assert.match(
          command,
          /dotnet format whitespace ".*" --folder --include "src[\\/]Blog\.Domain[\\/]Post\.cs"$/,
          glob,
        );
        continue;
      }
      // String commands get the staged files appended by lint-staged: they must not name a target of their own.
      for (const command of [task].flat())
        assert.doesNotMatch(command, /\s(\.|\.\/\S*|"[^"]*")$/, `${glob}: ${command}`);
    }
  });
});

describe('commitlint', () => {
  // The CLI the commit-msg hook runs, through Node (no shell shims, so it behaves the same on Windows).
  const cli = fileURLToPath(new URL('node_modules/@commitlint/cli/cli.js', root));
  const lint = (message: string) =>
    spawnSync(process.execPath, [cli], { cwd: fileURLToPath(root), input: message, encoding: 'utf8' });

  it('accepts Conventional Commits in the style of the history, proper nouns and long body lines included', () => {
    for (const message of [
      'feat(api): add scheduled posts',
      'refactor(admin): English comments and dev errors',
      'ci: accept OpenSSL CVE-2026-124709 in the Caddy image\n\n- A body bullet that runs well past one hundred characters, as the body bullets of this history do.',
    ]) {
      const result = lint(message);
      assert.equal(result.status, 0, `${message}\n${result.stdout}${result.stderr}`);
    }
  });

  it('rejects a message without a type', () => {
    const result = lint('Update stuff');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /type may not be empty/);
  });
});
