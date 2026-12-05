import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

// The documentation cites commands and file paths that must exist: this test reads README (docs/README.md, the
// project README), CONTRIBUTING and DEPLOYMENT, extracts every `pnpm <script>` / `npm run <script>` and every
// backtick-quoted file path, and fails on any reference that is not real. It keeps the three docs honest: a typo in a
// command or a path is caught here, not by a confused reader.
//
// Only the canonical forms are parsed for scripts (a command line has at most one script, after the runner and any
// flags): `pnpm build`, `pnpm --filter @blog/admin build`, `npm run build`. pnpm/npm built-ins (install, audit, …)
// are commands, not scripts, so they are not checked. File paths are checked against both the repo root and the
// doc's own directory; absolute server paths, placeholders (<…>) and URLs are not repo paths and are skipped.

const root = new URL('../../', import.meta.url);
const DOCS_DIR = 'docs';
const DOCS = ['docs/README.md', 'docs/CONTRIBUTING.md', 'docs/DEPLOYMENT.md'];

/** pnpm/npm commands that are built-ins, not package.json scripts. */
const BUILTINS = new Set([
  'install',
  'uninstall',
  'add',
  'remove',
  'dlx',
  'exec',
  'audit',
  'why',
  'outdated',
  'update',
  'list',
  'publish',
  'rebuild',
  'link',
  'unlink',
  'pack',
  'store',
  'config',
  'init',
  'create',
  'fetch',
  'patch',
  'ci',
  'run',
]);

/** Bare file names worth checking when they appear in backticks (short contextual names like `backup.sh` are not). */
const BARE_FILES = new Set([
  'package.json',
  'AGENTS.md',
  'CLAUDE.md',
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'ARCHITECTURE.md',
  'DEPLOYMENT.md',
  'pnpm-lock.yaml',
  'eslint.config.mjs',
  'commitlint.config.mjs',
  '.prettierrc.json',
  '.prettierignore',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.trivyignore',
  '.dockerignore',
  '.git-blame-ignore-revs',
  'Makefile',
]);

const textOf = (path: string): string => readFileSync(new URL(path, root), 'utf8');

/** Inline `code` spans plus the lines of fenced code blocks: the places the docs cite commands. */
function commandLines(text: string): string[] {
  const lines: string[] = [];
  for (const match of text.matchAll(/`([^`\n]+)`/g)) lines.push(match[1]!);
  for (const block of text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)) {
    for (const line of block[1]!.split('\n')) {
      const trimmed = line.trim();
      if (trimmed !== '') lines.push(trimmed);
    }
  }
  return lines;
}

/** Splits a shell line on `&&` / `||` / `;` into individual commands. */
function commands(line: string): string[] {
  return line.split(/\s*(?:&&|\|\||;)\s*/);
}

interface ScriptRef {
  package?: string;
  script: string;
}

/** The script a `pnpm`/`npm`/`make` command invokes, or null when there is nothing to check (a built-in). */
function scriptRef(words: string[]): ScriptRef | null {
  let i = 1;
  let pkg: string | undefined;
  while (i < words.length) {
    const token = words[i]!;
    if (token === 'run') {
      const script = words[i + 1];
      return script === undefined || script.startsWith('-') ? null : { package: pkg, script };
    }
    if (BUILTINS.has(token)) return null; // a built-in command; its arguments are not scripts
    if (token.startsWith('-')) {
      if (token === '--filter' || token === '-F') {
        pkg = words[i + 1];
        i += 2;
        continue;
      }
      i++; // a flag (-r, --if-present, --prod, ...); the script may follow it
      continue;
    }
    if (token.startsWith('@') && token.includes('/')) {
      pkg = token;
      i++;
      continue; // the package name of a --filter
    }
    return { package: pkg, script: token }; // the first non-flag, non-built-in token is the script
  }
  return null;
}

function packageJsonFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...packageJsonFiles(path));
    else if (entry.name === 'package.json') found.push(path);
  }
  return found;
}

interface Scripts {
  root: Record<string, string>;
  /** package name (from each package.json) -> its scripts. */
  workspaces: Map<string, Record<string, string>>;
}

function loadScripts(): Scripts {
  const workspaces = new Map<string, Record<string, string>>();
  let rootScripts: Record<string, string> = {};
  const rootPackageJson = fileURLToPath(new URL('package.json', root));
  for (const path of packageJsonFiles(fileURLToPath(root))) {
    const pkg = JSON.parse(readFileSync(path, 'utf8')) as { name?: string; scripts?: Record<string, string> };
    if (path === rootPackageJson) rootScripts = pkg.scripts ?? {};
    else if (pkg.name !== undefined) workspaces.set(pkg.name, pkg.scripts ?? {});
  }
  return { root: rootScripts, workspaces };
}

describe('documentation commands exist', () => {
  const scripts = loadScripts();

  it('every pnpm/npm script cited in README, CONTRIBUTING and DEPLOYMENT is defined', () => {
    for (const doc of DOCS) {
      for (const line of commandLines(textOf(doc))) {
        for (const command of commands(line)) {
          const words = command.split(/\s+/).filter(Boolean);
          if (words[0] !== 'pnpm' && words[0] !== 'npm') continue;
          const ref = scriptRef(words);
          if (ref === null) continue;
          const defined =
            ref.package !== undefined
              ? Object.hasOwn(scripts.workspaces.get(ref.package) ?? {}, ref.script)
              : Object.hasOwn(scripts.root, ref.script);
          assert.ok(
            defined,
            `${doc}: "${command}" cites ${ref.package ?? 'a root'} script "${ref.script}" that is not defined`,
          );
        }
      }
    }
  });

  it('every make target cited in README, CONTRIBUTING and DEPLOYMENT is defined in the Makefile', () => {
    const makefile = existsSync(new URL('Makefile', root)) ? textOf('Makefile') : null;
    const targets = new Set(
      (makefile ?? '')
        .split('\n')
        .map((line) => /^([A-Za-z0-9_.-]+):/.exec(line)?.[1])
        .filter((t): t is string => t !== undefined),
    );
    for (const doc of DOCS) {
      for (const line of commandLines(textOf(doc))) {
        for (const command of commands(line)) {
          const words = command.split(/\s+/).filter(Boolean);
          if (words[0] !== 'make') continue;
          const target = words.find((word, index) => index > 0 && !word.startsWith('-')) ?? null;
          if (target === null) continue;
          assert.ok(
            makefile !== null && targets.has(target),
            `${doc}: "make ${target}" cites a target but there is no Makefile or no such target`,
          );
        }
      }
    }
  });
});

describe('documentation file paths exist', () => {
  // Real references the repo cannot check: files that only exist on the VPS or are generated per environment.
  const ALLOWED_PATHS = new Set([
    'infra/.env',
    'bin/obj', // gitignored C# build output, named as the bin/ and obj/ shorthand
    'actions/cache', // a GitHub Actions cache key, not a repo file
    'code/', // Dokploy clones the branch into <appName>/code on the VPS
    'dynamic/', // Traefik dynamic config on the VPS (/etc/dokploy/traefik/dynamic/)
  ]);
  const spans = DOCS.flatMap((doc) => textOf(doc).match(/`([^`\n]+)`/g) ?? []).map((s) => s.slice(1, -1));

  it('every repo file path cited in README, CONTRIBUTING and DEPLOYMENT exists', () => {
    const missing: string[] = [];
    for (const span of spans) {
      const path = span.replace(/#.*$/, '');
      if (/[<>\s]/.test(path)) continue; // a placeholder (<appName>) or a multi-word command
      if (/[()[\]!|=]/.test(path)) continue; // Markdown syntax (![...](...), tables) or KEY=value, not a path
      if (path.startsWith('$')) continue; // a shell variable ($PWD/...), not a repo file
      if (path.startsWith('/')) continue; // an absolute server path, not a repo file
      if (path.startsWith('@')) continue; // an npm scoped package name (@blog/admin, @commitlint/...), not a path
      if (/^[a-z][a-z0-9+.-]*:/i.test(path)) continue; // a URL or a scheme (http:, ghcr.io:)
      if (!path.includes('/') && !BARE_FILES.has(path)) continue; // a short contextual name, not a checked path
      if (path.startsWith('data/')) continue; // runtime data, gitignored (data/), never a repo file
      if (ALLOWED_PATHS.has(path)) continue; // a real reference the repo cannot check (a generated or VPS-only file)
      if (!existsInRepo(path)) missing.push(path);
    }
    assert.deepEqual(missing, [], 'these cited paths do not exist in the repo');
  });

  function existsInRepo(path: string): boolean {
    // Cited paths are repo-relative (the common case), or relative to the docs (sibling runbooks), or relative to
    // infra/ (the compose files, caddy/, backup.sh are described from the infra/ context).
    const bases = ['', `${DOCS_DIR}/`, 'infra/'];
    if (path.includes('*')) {
      const prefix = path.slice(0, path.indexOf('*'));
      return bases.some((base) => existsSync(new URL(`${base}${prefix}`, root)));
    }
    return bases.some((base) => existsSync(new URL(`${base}${path}`, root)));
  }
});
