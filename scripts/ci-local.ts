// `pnpm ci:local`: the CI workflow (.github/workflows/ci.yml) on your machine, before pushing. The node, dotnet, infra,
// security and coverage jobs run here with the same steps, commands, working directories and environment as in CI;
// infra/test/ci-local.test.ts fails if this list and the workflow drift apart. What only makes sense on GitHub (checkout,
// runner setup, image scans and publishing) stays in CI.
//
//   pnpm ci:local                 every mirrored job, in order (node, dotnet, infra, security, coverage)
//   pnpm ci:local node infra      only those jobs
//   pnpm ci:local --list          the steps, without running them
//
// Every step runs with bash (`bash --noprofile --norc -eo pipefail -c`), like a GitHub `run:` step: Git Bash on Windows
// (found next to git), so it works the same from PowerShell. There MSYS_NO_PATHCONV=1 keeps Git Bash from rewriting
// Linux paths such as `/src` or `$PWD/apps/api:/src:ro` into Windows ones, which breaks every `docker run`. A failing
// step stops its job; the other jobs still run, as in CI, and the exit code is 1 if any job failed.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Step {
  name?: string;
  run: string;
  workingDirectory?: string;
  env?: Record<string, string>;
}

export interface Job {
  /** Commands the steps need on the PATH, checked before the job starts. */
  requires: string[];
  steps: Step[];
}

/** CI steps that set up the GitHub runner (your machine already has Node and pnpm): not run here. */
export const ciSetupSteps = ['Node version of the production images', 'pnpm from packageManager'];

/** CI jobs ci:local does not run, and why. */
export const ciOnly: Record<string, string> = {
  images:
    'builds the three production images for the Trivy scan and publishes them to GHCR: run `docker compose -f infra/docker-compose.yml build` by hand to try a Dockerfile',
  e2e: 'builds and starts the whole throwaway stack and runs Playwright in its pinned image (scripts/e2e.mjs): run `pnpm e2e` by hand to try it',
};

// Placeholder values for the VPS compose file, as in CI (there is no .env in CI, nor should there be).
const composePlaceholders = {
  SITE_ADDRESS: 'blog.example.com',
  SITE_URL: 'https://blog.example.com',
  ADMIN_PASSWORD_HASH: 'ci-placeholder-not-a-hash',
  BUILDER_TOKEN: 'ci-placeholder-not-a-token-ci-placeholder',
  PROXY_SECRET: 'ci-placeholder-not-a-proxy-secret',
};

export const jobs: Record<string, Job> = {
  node: {
    requires: ['pnpm'],
    steps: [
      { run: 'pnpm install --frozen-lockfile' },
      { name: 'Prettier (whole repo)', run: 'pnpm format:check' },
      { name: 'ESLint (whole repo)', run: 'pnpm lint' },
      { run: 'pnpm typecheck' },
      { run: 'pnpm test' },
      { run: 'pnpm --filter @blog/admin build' },
      { run: 'pnpm agents:check' },
    ],
  },
  dotnet: {
    requires: ['docker'],
    steps: [
      { name: 'API dev image (SDK + ffmpeg)', run: 'docker build --target dev --tag blog-api-dev apps/api' },
      {
        name: 'dotnet format (whole API)',
        run: 'docker run --rm --volume "$PWD/apps/api:/src:ro" blog-api-dev dotnet format whitespace /src --folder --verify-no-changes',
      },
      {
        name: 'dotnet build -warnaserror && dotnet test',
        run:
          `docker run --rm --volume "$PWD/apps/api:/src:ro" --volume "\${NUGET_CACHE:-blog-ci-nuget}:/root/.nuget/packages" ` +
          `blog-api-dev sh -euc ` +
          `'mkdir /tmp/api && tar -C /src --exclude=bin --exclude=obj --exclude=./src/Blog.Api/data -cf - . | tar -C /tmp/api -xf - && ` +
          `cd /tmp/api && dotnet build -warnaserror && dotnet test --no-build'`,
      },
    ],
  },
  infra: {
    requires: ['docker', 'jq'],
    steps: [
      {
        name: 'docker compose config (VPS)',
        workingDirectory: 'infra',
        run: 'docker compose -f docker-compose.yml config -q',
        env: composePlaceholders,
      },
      {
        name: 'docker compose config (Dokploy)',
        workingDirectory: 'infra',
        run: [
          'config=$(IMAGE_TAG=sha-ci-placeholder docker compose -f docker-compose.yml -f compose.dokploy.yml config --format json)',
          `jq -e '.services | [.api, .builder, .caddy] | all((has("build") | not) and (.image | endswith(":sha-ci-placeholder")) and .pull_policy == "missing")' <<<"$config"`,
          'if errors=$(docker compose -f docker-compose.yml -f compose.dokploy.yml config -q 2>&1); then',
          '  echo "::error::compose.dokploy.yml started without IMAGE_TAG"',
          '  exit 1',
          'fi',
          'if ! grep -q \'required variable IMAGE_TAG is missing a value\' <<<"$errors"; then',
          '  echo "::error::compose.dokploy.yml failed without IMAGE_TAG, but not because of it: $errors"',
          '  exit 1',
          'fi',
        ].join('\n'),
        env: composePlaceholders,
      },
      {
        name: 'docker compose config (local production copy)',
        workingDirectory: 'infra',
        run: 'docker compose -f docker-compose.yml -f compose.local.yml --env-file local.env config -q',
      },
      {
        name: 'docker compose config (dev)',
        workingDirectory: 'infra',
        run: 'docker compose -f compose.dev.yml --env-file local.env config -q',
      },
      {
        name: 'caddy validate',
        run: [
          "image=$(sed -n 's/^FROM \\(caddy:[^ ]*\\).*/\\1/p' infra/caddy/Dockerfile)",
          'test -n "$image"',
          'validate() {',
          '  docker run --rm --volume "$PWD/infra/caddy/Caddyfile:/etc/caddy/Caddyfile:ro" "$@" "$image" \\',
          '    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile',
          '}',
          "validate --env SITE_ADDRESS=blog.example.com --env 'CADDY_ACME_EMAIL=email ci@example.com'",
          'validate --env SITE_ADDRESS=:80',
          'validate --env SITE_ADDRESS=:80 --env SITE_ENV=staging \\',
          "  --env 'CADDY_TRUSTED_PROXIES=trusted_proxies static private_ranges' --env PROXY_SECRET=ci-placeholder-secret",
        ].join('\n'),
      },
      {
        name: 'Caddy at runtime (production, staging behind Traefik, proxy gate)',
        run: 'sh infra/test/caddy-runtime.sh',
      },
    ],
  },
  security: {
    requires: ['pnpm', 'docker'],
    steps: [
      { name: 'pnpm audit (production dependencies)', run: 'pnpm audit --prod --audit-level high' },
      {
        name: 'dotnet list package --vulnerable --include-transitive',
        run: [
          'docker build --target sdk --tag blog-api-sdk apps/api',
          'report=$(docker run --rm --volume "$PWD/apps/api:/src:ro" blog-api-sdk sh -euc \\',
          "  'mkdir /tmp/api && tar -C /src --exclude=bin --exclude=obj --exclude=./src/Blog.Api/data -cf - . | tar -C /tmp/api -xf - &&",
          "   cd /tmp/api && dotnet restore --verbosity quiet >&2 && dotnet list package --vulnerable --include-transitive')",
          'echo "$report"',
          'if echo "$report" | grep -q \'has the following vulnerable packages\'; then',
          '  exit 1',
          'fi',
        ].join('\n'),
      },
      {
        // The whole history of your clone: gitleaks fails on a leak and when it scanned no commit.
        name: 'gitleaks (full history)',
        run: [
          'status=0',
          'report=$(docker run --rm -v "$PWD:/repo:ro" "$GITLEAKS_IMAGE" git --no-banner --redact --verbose --exit-code 1 /repo 2>&1) || status=$?',
          'printf \'%s\\n\' "$report"',
          'if [ "$status" -ne 0 ]; then',
          '  exit "$status"',
          'fi',
          'if ! grep -Eq \'(^|[^0-9])[1-9][0-9]* commits scanned\' <<<"$report"; then',
          '  echo "::error::gitleaks reported no scanned commits: it did not read the git history, so no secret was checked"',
          '  exit 1',
          'fi',
        ].join('\n'),
        env: {
          GITLEAKS_IMAGE:
            'ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f',
        },
      },
    ],
  },
  coverage: {
    requires: ['pnpm', 'docker'],
    steps: [{ run: 'pnpm install --frozen-lockfile' }, { run: 'pnpm coverage' }],
  },
};

const root = fileURLToPath(new URL('..', import.meta.url));

/** bash as GitHub runs it: Git Bash on Windows (next to git; a bare `bash` there may be WSL's), `bash` elsewhere. */
export function findBash(): string {
  if (process.platform !== 'win32') return 'bash';
  const execPath = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout?.trim() ?? '';
  // <Git>/<mingw64|ucrt64>/libexec/git-core → <Git>/bin/bash.exe
  const bash = execPath ? resolve(execPath, '..', '..', '..', 'bin', 'bash.exe') : '';
  if (!bash || !existsSync(bash)) {
    throw new Error(
      'Git Bash not found next to git: ci:local runs the workflow steps with bash. Install Git for Windows.',
    );
  }
  return bash;
}

const seconds = (start: number): string => `${((performance.now() - start) / 1000).toFixed(1)} s`;

/** Runs the jobs; returns the process exit code. */
function main(args: string[]): number {
  const unknown = args.filter((arg) => arg !== '--list' && !Object.hasOwn(jobs, arg));
  if (unknown.length > 0) {
    const ciOnlyNames = unknown.filter((arg) => Object.hasOwn(ciOnly, arg));
    for (const name of ciOnlyNames) process.stderr.write(`${name} runs in CI only: ${ciOnly[name]}\n`);
    process.stderr.write(`Usage: pnpm ci:local [--list] [${Object.keys(jobs).join('|')}...]\n`);
    return 2;
  }
  const selected = args.filter((arg) => arg !== '--list');
  const names = selected.length > 0 ? selected : Object.keys(jobs);

  if (args.includes('--list')) {
    for (const name of names) {
      process.stdout.write(`${name}\n`);
      for (const step of jobs[name]!.steps) process.stdout.write(`  - ${step.name ?? step.run}\n`);
    }
    return 0;
  }

  const bash = findBash();
  const failed: string[] = [];
  for (const name of names) {
    const job = jobs[name]!;
    process.stdout.write(`\n=== ${name} ===\n`);
    const missing = job.requires.filter(
      (command) => spawnSync(bash, ['-c', `command -v ${command}`], { stdio: 'ignore' }).status !== 0,
    );
    if (missing.length > 0) {
      process.stderr.write(`${name}: needs ${missing.join(', ')} on the PATH (not found), so the job did not run\n`);
      failed.push(name);
      continue;
    }
    for (const step of job.steps) {
      const label = step.name ?? step.run;
      process.stdout.write(`\n--- ${name} > ${label}\n`);
      const start = performance.now();
      const result = spawnSync(bash, ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
        cwd: join(root, step.workingDirectory ?? ''),
        env: { ...process.env, ...(process.platform === 'win32' ? { MSYS_NO_PATHCONV: '1' } : {}), ...step.env },
        stdio: 'inherit',
      });
      const status = result.status ?? 1;
      process.stdout.write(`--- ${status === 0 ? 'ok' : `FAILED (exit ${status})`} in ${seconds(start)}: ${label}\n`);
      if (status !== 0) {
        failed.push(`${name} > ${label}`);
        break;
      }
    }
  }
  process.stdout.write(failed.length === 0 ? '\nci:local passed\n' : `\nci:local failed:\n  ${failed.join('\n  ')}\n`);
  return failed.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
