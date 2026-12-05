import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// `pnpm ci:local` (scripts/ci-local.ts) runs the same steps as the CI workflow, in the same order, with the same
// commands, working directories and environment. This test reads .github/workflows/ci.yml and compares: changing a
// step on one side only fails here. GitHub-only steps (checkout, actions, runner setup) and values that are GitHub
// expressions (`${{ ... }}`, which ci:local derives itself) are the only differences allowed.
const root = new URL('../../', import.meta.url);
const read = (path: string): string =>
  existsSync(new URL(path, root)) ? readFileSync(new URL(path, root), 'utf8') : '';

interface Step {
  name?: string;
  run?: string;
  uses?: string;
  shell?: string;
  workingDirectory?: string;
  env?: Record<string, string>;
}

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isComment = (line: string): boolean => line.trim().startsWith('#');
const scalar = (value: string): string =>
  value
    .replace(/\s+#.*$/, '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2');

/**
 * The steps of every job of a workflow, in order. A small reader for the subset of YAML the workflows use: block and
 * folded scalars, nested maps, and anchors/aliases for maps (env) and whole steps.
 */
function workflowSteps(text: string): Map<string, Step[]> {
  const lines = text.split('\n');
  const anchors = new Map<string, unknown>();
  const jobs = new Map<string, Step[]>();

  /** The `key: value` map indented at `depth`, from line `start`; returns the map and the next line. */
  function map(start: number, depth: number): [Record<string, string>, number] {
    const result: Record<string, string> = {};
    let index = start;
    for (; index < lines.length; index++) {
      const line = lines[index]!;
      if (line.trim() === '' || isComment(line)) continue;
      if (indentOf(line) < depth) break;
      const match = /^\s*([\w-]+):\s*(.*)$/.exec(line);
      if (match) result[match[1]!] = scalar(match[2]!);
    }
    return [result, index];
  }

  /** A block (`|`) or folded (`>-`) scalar starting after line `start`, deeper than `depth`. */
  function block(start: number, depth: number, folded: boolean): [string, number] {
    const body: string[] = [];
    let index = start;
    for (; index < lines.length; index++) {
      const line = lines[index]!;
      if (line.trim() !== '' && indentOf(line) <= depth) break;
      body.push(line);
    }
    while (body.length > 0 && body.at(-1)!.trim() === '') body.pop();
    const margin = Math.min(...body.filter((line) => line.trim() !== '').map(indentOf));
    const dedented = body.map((line) => line.slice(margin));
    return [folded ? dedented.join(' ') : dedented.join('\n'), index];
  }

  /** One step: its mapping lines are indented at `depth`. */
  function step(start: number, depth: number): [Step, number] {
    const found: Step = {};
    let index = start;
    while (index < lines.length) {
      const line = lines[index]!;
      if (line.trim() === '' || isComment(line)) {
        index++;
        continue;
      }
      if (indentOf(line) < depth) break;
      const match = /^\s*([\w-]+):\s*(.*)$/.exec(line)!;
      const [key, value] = [match[1]!, match[2]!.replace(/\s+#.*$/, '').trim()];
      index++;
      if (value === '|' || value === '|-' || value === '>-' || value === '>') {
        const [text, next] = block(index, depth, value.startsWith('>'));
        index = next;
        if (key === 'run') found.run = text;
        continue;
      }
      if (value === '' || value.startsWith('&')) {
        const [nested, next] = map(index, depth + 2);
        index = next;
        if (value.startsWith('&')) anchors.set(value.slice(1), nested);
        if (key === 'env') found.env = nested;
        continue;
      }
      if (value.startsWith('*')) {
        if (key === 'env') found.env = anchors.get(value.slice(1)) as Record<string, string>;
        continue;
      }
      if (key === 'name') found.name = scalar(value);
      if (key === 'run') found.run = scalar(value);
      if (key === 'uses') found.uses = scalar(value);
      if (key === 'shell') found.shell = scalar(value);
      if (key === 'working-directory') found.workingDirectory = scalar(value);
    }
    return [found, index];
  }

  let job: Step[] | undefined;
  let inJobs = false;
  for (let index = 0; index < lines.length;) {
    const line = lines[index]!;
    if (/^\S/.test(line)) inJobs = line.startsWith('jobs:');
    const header = inJobs ? /^ {2}([\w-]+):\s*$/.exec(line) : null;
    if (header) {
      job = [];
      jobs.set(header[1]!, job);
      index++;
      continue;
    }
    const item = /^(\s*)- (.*)$/.exec(line);
    if (job && item && indentOf(line) === 6) {
      const depth = indentOf(line) + 2;
      const first = item[2]!.trim();
      if (first.startsWith('*')) {
        job.push(anchors.get(first.slice(1)) as Step);
        index++;
        continue;
      }
      // `- &anchor` opens the step on the next line; `- key: value` has its first key on this line.
      const anchor = first.startsWith('&') ? first.slice(1) : undefined;
      if (!anchor) lines[index] = `${' '.repeat(depth)}${first}`;
      const [found, next] = step(anchor ? index + 1 : index, depth);
      if (anchor) anchors.set(anchor, found);
      job.push(found);
      index = next;
      continue;
    }
    index++;
  }
  return jobs;
}

/** A step as both sides must agree on: GitHub expressions in env are left out (ci:local derives them). */
function comparable(step: Step): Step {
  const env = Object.fromEntries(Object.entries(step.env ?? {}).filter(([, value]) => !value.includes('${{')));
  const result: Step = {};
  if (step.name !== undefined) result.name = step.name;
  result.run = step.run?.trimEnd();
  if (step.workingDirectory !== undefined) result.workingDirectory = step.workingDirectory;
  if (Object.keys(env).length > 0) result.env = env;
  return result;
}

interface Local {
  jobs: Record<string, { requires: string[]; steps: Step[] }>;
  ciOnly: Record<string, string>;
  ciSetupSteps: string[];
  findBash: () => string;
}
const scriptUrl = new URL('scripts/ci-local.ts', root);
const local = async (): Promise<Local> => {
  assert.ok(existsSync(scriptUrl), 'missing scripts/ci-local.ts');
  return (await import(scriptUrl.href)) as Local;
};
const ci = workflowSteps(read('.github/workflows/ci.yml'));

describe('ci:local mirrors the CI workflow', () => {
  it('reads the workflow (guard for the reader itself)', () => {
    assert.deepEqual([...ci.keys()], ['node', 'dotnet', 'infra', 'images', 'security', 'e2e', 'coverage']);
    assert.equal(ci.get('node')!.at(-1)!.run, 'pnpm agents:check');
    assert.equal(ci.get('infra')![1]!.env!.SITE_ADDRESS, 'blog.example.com');
  });

  it('every CI job is either run by ci:local or declared CI-only with a reason', async () => {
    const { jobs, ciOnly } = await local();
    assert.deepEqual([...Object.keys(jobs), ...Object.keys(ciOnly)].sort(), [...ci.keys()].sort());
    for (const reason of Object.values(ciOnly)) assert.ok(reason.length > 20, reason);
  });

  it('each mirrored job runs the same steps, in the same order, as the workflow', async () => {
    const { jobs, ciSetupSteps } = await local();
    for (const [name, job] of Object.entries(jobs)) {
      const expected = ci
        .get(name)!
        .filter((step) => step.uses === undefined && !ciSetupSteps.includes(step.name ?? ''))
        .map(comparable);
      assert.deepEqual(job.steps.map(comparable), expected, name);
    }
  });

  it('the Node job checks formatting, lints, typechecks, tests and builds for production', async () => {
    const runs = (await local()).jobs.node!.steps.map((step) => step.run);
    for (const command of [
      'pnpm format:check',
      'pnpm lint',
      'pnpm typecheck',
      'pnpm test',
      'pnpm --filter @blog/admin build',
    ]) {
      assert.ok(runs.includes(command), command);
    }
  });

  it('is a root script', () => {
    const manifest = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
    assert.equal(manifest.scripts?.['ci:local'], 'node scripts/ci-local.ts');
  });
});

describe('CI checks the whole repo and caches what it downloads', () => {
  it('Prettier, ESLint and dotnet format check every file, not only the changed ones', () => {
    const manifest = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
    assert.equal(manifest.scripts?.['format:check'], 'prettier --check .');
    assert.equal(manifest.scripts?.lint, 'eslint --max-warnings 0 .');
    for (const [job, run] of [
      ['node', 'pnpm format:check'],
      ['node', 'pnpm lint'],
      [
        'dotnet',
        'docker run --rm --volume "$PWD/apps/api:/src:ro" blog-api-dev dotnet format whitespace /src --folder --verify-no-changes',
      ],
    ] as const) {
      const step = ci.get(job)!.find((candidate) => candidate.run === run);
      assert.ok(step, `${job}: ${run}`);
      assert.equal(step.env?.CHANGED_SINCE, undefined, `${job}: ${run} needs no base commit`);
    }
    assert.doesNotMatch(read('.github/workflows/ci.yml'), /changed-files|CHANGED_SINCE/);
  });

  it('only the security job fetches the whole history (gitleaks); the others check out one commit', () => {
    const text = read('.github/workflows/ci.yml');
    const checkouts = text.match(/uses: actions\/checkout@[^\n]*\n(?:\s+#.*\n)*\s+with:\n(?:\s+[\w-]+:.*\n)+/g) ?? [];
    assert.equal(checkouts.filter((checkout) => /fetch-depth: 0/.test(checkout)).length, 1, 'security only');
  });

  it('gitleaks runs with `docker run` (not `uses: docker://`) and fails unless it scanned at least one commit', async () => {
    // A container action (`uses: docker://`) runs with HOME=/github/home: git never reads the image's safe.directory,
    // refuses the checkout ("detected dubious ownership") and gitleaks reports "0 commits scanned", "no leaks found"
    // and exit code 0. `docker run` keeps the image's HOME, and the step checks the count gitleaks reports.
    assert.ok(
      !/^\s*(?:- )?uses: docker:\/\//m.test(read('.github/workflows/ci.yml')),
      'ci.yml starts a container with `uses: docker://`',
    );
    const step = ci.get('security')!.find((candidate) => candidate.name === 'gitleaks (full history)');
    assert.ok(step, 'security: gitleaks (full history)');
    assert.equal(step.uses, undefined);
    assert.equal(step.shell, 'bash', 'bash -eo pipefail, as ci:local runs it');
    assert.match(step.env?.GITLEAKS_IMAGE ?? '', /^ghcr\.io\/gitleaks\/gitleaks:v[\d.]+@sha256:[0-9a-f]{64}$/);
    assert.match(
      step.run ?? '',
      /docker run --rm -v "\$PWD:\/repo:ro" "\$GITLEAKS_IMAGE" git --no-banner --redact --verbose --exit-code 1 \/repo /,
    );

    // ci:local runs the very same step.
    const { jobs, findBash } = await local();
    const mirrored = jobs.security?.steps.find((candidate) => candidate.name === step.name);
    assert.ok(mirrored, 'ci:local security: gitleaks (full history)');
    assert.deepEqual(comparable(mirrored), comparable(step));

    // The step's own script, with a stub in place of docker that prints what gitleaks would print and exits with its
    // code: the count decides, and gitleaks's own failure (1 = a leak, 125 = docker could not start it) is kept.
    const run = (output: string, status: number) =>
      spawnSync(
        findBash(),
        [
          '--noprofile',
          '--norc',
          '-eo',
          'pipefail',
          '-c',
          `docker() { printf '%s\\n' "$STUB_OUTPUT"; return "$STUB_STATUS"; }\n${step.run}`,
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, ...step.env, STUB_OUTPUT: output, STUB_STATUS: String(status) },
        },
      );
    const noCommits =
      '::error::gitleaks reported no scanned commits: it did not read the git history, so no secret was checked\n';
    for (const [output, status, expectedStatus, error] of [
      [
        "ERR [git] fatal: detected dubious ownership in repository at '/github/workspace'\nINF 0 commits scanned.\nINF no leaks found",
        0,
        1,
        noCommits,
      ],
      ['\u001b[1m0 commits scanned.\u001b[0m\nno leaks found', 0, 1, noCommits],
      ['INF no leaks found', 0, 1, noCommits],
      ['\u001b[1m188 commits scanned.\u001b[0m\n\u001b[1mno leaks found\u001b[0m', 0, 0, ''],
      ['INF 1 commits scanned.\nINF no leaks found', 0, 0, ''],
      ['INF 188 commits scanned.\nWRN leaks found: 1', 1, 1, ''],
      ['docker: Error response from daemon: manifest unknown', 125, 125, ''],
    ] as const) {
      const result = run(output, status);
      assert.equal(result.status, expectedStatus, output);
      assert.equal(result.stdout, `${output}\n${error}`, output);
      assert.equal(result.stderr, '', output);
    }
  });

  it('the NuGet packages of the dotnet job are cached between runs, keyed on the package versions', () => {
    const dotnet = ci.get('dotnet')!;
    const cache = dotnet.findIndex((step) => step.name === 'NuGet cache');
    const build = dotnet.findIndex((step) => step.name === 'dotnet build -warnaserror && dotnet test');
    assert.ok(cache >= 0 && build > cache, 'the cache is restored before the build');
    assert.match(dotnet[cache]!.uses ?? '', /^actions\/cache@[0-9a-f]{40}$/);
    assert.match(
      read('.github/workflows/ci.yml'),
      /- name: NuGet cache\n.*\n\s+with:\n\s+path: \$\{\{ runner\.temp \}\}\/nuget\n\s+key: nuget-\$\{\{ hashFiles\('apps\/api\/Directory\.Packages\.props', 'apps\/api\/\*\*\/\*\.csproj'\) \}\}\n/,
    );
    assert.equal(dotnet[build]!.env?.NUGET_CACHE, '${{ runner.temp }}/nuget');
    // Locally the same command keeps the packages in a Docker volume instead (no NUGET_CACHE): never in your own
    // NuGet folder.
    assert.match(dotnet[build]!.run ?? '', /--volume "\$\{NUGET_CACHE:-blog-ci-nuget\}:\/root\/\.nuget\/packages"/);
  });

  it('the pnpm store is cached by setup-node once pnpm exists', () => {
    const node = ci.get('node')!;
    const pnpm = node.findIndex((step) => step.name === 'pnpm from packageManager');
    const cache = node.findIndex((step) => step.name === 'pnpm store cache');
    assert.ok(pnpm >= 0 && cache > pnpm, 'the cache step comes after pnpm is installed');
    assert.match(node[cache]!.uses ?? '', /^actions\/setup-node@[0-9a-f]{40}$/);
    assert.match(read('.github/workflows/ci.yml'), /- name: pnpm store cache\n(?:.*\n){0,3}\s+cache: pnpm\n/);
  });
});
