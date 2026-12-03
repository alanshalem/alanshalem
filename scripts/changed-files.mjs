// The files changed against the base branch, and the format and lint checks that run only on them (CI and
// `pnpm ci:local`): the existing code is not reformatted in bulk, a change only has to leave its own files clean.
//
//   node scripts/changed-files.mjs <prettier|eslint|dotnet-format>
//
// Changed = committed on the branch since it left the base, plus uncommitted edits to tracked files; deleted and
// untracked files are left out. The base is the merge base with CHANGED_SINCE (CI: the pull request's base or the
// previous tip of a push) or, without it, with origin/master (or master). Plain JavaScript on purpose: the dotnet CI
// job runs it with the runner's own Node, without installing anything.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @param {string} cwd @param {string[]} args @returns {string | undefined} stdout, or undefined if git failed */
function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return result.status === 0 ? result.stdout : undefined;
}

/**
 * The commit to compare against.
 * @param {{ cwd?: string, since?: string }} [options]
 */
export function baseCommit({ cwd = process.cwd(), since = process.env.CHANGED_SINCE } = {}) {
  const given = since && !/^0+$/.test(since) ? since : undefined;
  const candidates = given ? [given] : ['origin/master', 'master'];
  for (const ref of candidates) {
    const base = git(cwd, ['merge-base', ref, 'HEAD'])?.trim();
    if (base) return base;
  }
  throw new Error(
    `No base to compare against (tried ${candidates.join(', ')}): fetch the base branch with \`git fetch origin master\`` +
      ' or the full history (actions/checkout with fetch-depth: 0).',
  );
}

/**
 * Repository-relative paths (with `/`) of the files changed against the base, sorted.
 * @param {{ cwd?: string, since?: string }} [options]
 * @returns {string[]}
 */
export function changedFiles(options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const top = git(cwd, ['rev-parse', '--show-toplevel'])?.trim();
  if (!top) throw new Error(`Not a git repository: ${cwd}`);
  const base = baseCommit({ ...options, cwd: top });
  const listed = git(top, ['diff', '--name-only', '--no-renames', '-z', base]) ?? '';
  return [...new Set(listed.split('\0').filter(Boolean))].filter((path) => existsSync(join(top, path))).sort();
}

const here = fileURLToPath(new URL('.', import.meta.url));
const bin = (path) => join(here, '..', 'node_modules', path);

/** What each check runs on: a file filter and the command for a batch of files (paths relative to the repo root). */
const tools = {
  prettier: {
    pick: () => true,
    command: (files) => [process.execPath, [bin('prettier/bin/prettier.cjs'), '--check', '--ignore-unknown', ...files]],
  },
  eslint: {
    pick: (file) => /\.[cm]?[jt]sx?$/.test(file),
    command: (files) => [
      process.execPath,
      [bin('eslint/bin/eslint.js'), '--max-warnings', '0', '--no-warn-ignored', ...files],
    ],
  },
  // With the SDK of the API's dev image (CI and ci:local build it first); --folder needs no restore.
  'dotnet-format': {
    pick: (file) => file.startsWith('apps/api/') && file.endsWith('.cs'),
    command: (files, top) => [
      'docker',
      [
        'run',
        '--rm',
        '--volume',
        `${join(top, 'apps', 'api')}:/src:ro`,
        'blog-api-dev',
        'dotnet',
        'format',
        'whitespace',
        '/src',
        '--folder',
        '--verify-no-changes',
        '--include',
        ...files.map((file) => file.slice('apps/api/'.length)),
      ],
    ],
  },
};

/** Runs one check on the changed files; returns the exit code. */
function main(args) {
  const name = args[0];
  const tool = Object.hasOwn(tools, name ?? '') ? tools[name] : undefined;
  if (!tool || args.length !== 1) {
    process.stderr.write(`Usage: node scripts/changed-files.mjs <${Object.keys(tools).join('|')}>\n`);
    return 2;
  }
  const top = git(process.cwd(), ['rev-parse', '--show-toplevel'])?.trim() ?? process.cwd();
  const base = baseCommit({ cwd: top });
  const files = changedFiles({ cwd: top }).filter(tool.pick);
  if (files.length === 0) {
    process.stdout.write(`${name}: no changed files to check\n`);
    return 0;
  }
  process.stdout.write(`${name}: ${files.length} changed files since ${base.slice(0, 12)}\n`);
  // Batches keep each command line well under the Windows limit (32 767 characters).
  let status = 0;
  for (let start = 0; start < files.length; start += 100) {
    const [command, commandArgs] = tool.command(files.slice(start, start + 100), top);
    const result = spawnSync(command, commandArgs, { cwd: top, stdio: 'inherit' });
    if (result.error) {
      process.stderr.write(`${name}: could not run ${command}: ${result.error.message}\n`);
      return 1;
    }
    status ||= result.status ?? 1;
  }
  return status;
}

// Run as a command (not imported). Windows paths compare without case: the drive letter may come in either.
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && same(fileURLToPath(import.meta.url), resolve(process.argv[1]))) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
