// The coverage floor (the ecosystem spec's "piso por repo", not a blind 100%): measure the TypeScript packages
// (packages/*, apps/web, apps/admin with `node --test --experimental-test-coverage`, and apps/builder in its Linux
// image where its symlink and `nice` tests run) and the backend (apps/api with coverlet in the SDK image), and fail
// below the committed floor. The floor is the current value rounded DOWN and it only goes up.
//
//   pnpm coverage            measure everything and check the floors (needs Docker for the builder and the backend)
//   node scripts/coverage.mjs --update   raise every floor to today's measurements (never lower one)
//
// To raise a floor: run `pnpm coverage`, take the printed values, round them down, and run the --update flag (it keeps
// whichever is higher: today's measurement or the committed floor). The numbers are evidence, not goals.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FLOORS_FILE = resolve(repository, 'scripts', 'coverage-floors.json');
const UPDATE = process.argv.includes('--update');

const read = (path) => readFileSync(resolve(repository, path), 'utf8');

// The TS workspaces measured on the host's Node (the same Node as the production images). Each has a line and a
// branch floor: the spec's "medir la cobertura de ramas, no solo de líneas".
const FRONTEND = [
  { key: 'markdown', dir: 'packages/markdown' },
  { key: 'math', dir: 'packages/math' },
  { key: 'highlight', dir: 'packages/highlight' },
  { key: 'diagrams', dir: 'packages/diagrams' },
  { key: 'web', dir: 'apps/web' },
  { key: 'admin', dir: 'apps/admin' },
];

// The image the builder is built with (apps/builder/Dockerfile), where its Linux-only tests run.
const NODE_IMAGE = /^ARG NODE_IMAGE=(node:[\w.:@-]+)$/m.exec(read('apps/builder/Dockerfile'))?.[1];

const floors = existsSync(FLOORS_FILE) ? JSON.parse(readFileSync(FLOORS_FILE, 'utf8')) : {};
const roundDown = (percent) => Math.floor(percent);

/** A finished spawnSync result: report it and return a failed measurement. */
const fail = (result, what) => {
  if (result.stdout) console.error(result.stdout);
  if (result.stderr) console.error(result.stderr);
  console.error(`coverage: ${what} failed (exit ${result.status ?? result.signal})`);
  return { status: result.status ?? 1, line: 0, branch: 0 };
};

/** The "all files" line and branch percentages from a `node --test --experimental-test-coverage` report. */
const parseNodeCoverage = (output) => {
  const match = /all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/.exec(output);
  if (!match) {
    console.error(output);
    console.error('coverage: could not parse the "all files" summary');
    return { status: 1, line: 0, branch: 0 };
  }
  return { status: 0, line: Number(match[1]), branch: Number(match[2]) };
};

/** A `node --test` suite with V8 coverage, in a directory. */
const nodeCoverage = (dir) => {
  const result = spawnSync(process.execPath, ['--test', '--experimental-test-coverage', 'test/*.test.ts'], {
    cwd: resolve(repository, dir),
    encoding: 'utf8',
  });
  if (result.status !== 0) return fail(result, `${dir} tests`);
  return parseNodeCoverage(`${result.stdout}\n${result.stderr}`);
};

/** apps/builder, measured in the image's Linux Node (its symlink and `nice` tests skip on Windows). */
const builderCoverage = () => {
  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--network',
      'none',
      // The non-root user of the production image: the builder's permission tests (a 0o555 release that pruning must
      // not delete) behave differently as root, which would skip the EACCES path and fail.
      '--user',
      'node',
      '--volume',
      `${repository}:/repo:ro`,
      '--workdir',
      '/repo/apps/builder',
      NODE_IMAGE,
      'node',
      '--test',
      '--experimental-test-coverage',
      'test/*.test.ts',
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) return fail(result, 'the builder tests in the image');
  return parseNodeCoverage(`${result.stdout}\n${result.stderr}`);
};

/** apps/api, measured with coverlet ("XPlat Code Coverage") in the dev image the API builds with (SDK + ffmpeg). */
const backendCoverage = () => {
  // The `dev` target of apps/api/Dockerfile: the SDK + the pinned ffmpeg, so the Ffmpeg tests run (the same image as
  // the dotnet job, where they pass). The bare SDK image has no ffmpeg and those tests fail to start it.
  const build = spawnSync('docker', ['build', '--target', 'dev', '--tag', 'blog-api-dev', 'apps/api'], {
    cwd: repository,
    stdio: 'inherit',
  });
  if (build.status !== 0) return { status: build.status ?? 1, line: 0, branch: 0 };

  const script = [
    'mkdir /tmp/api',
    'tar -C /src --exclude=bin --exclude=obj --exclude=./src/Blog.Api/data -cf - . | tar -C /tmp/api -xf -',
    'cd /tmp/api',
    'dotnet build 1>&2',
    'dotnet test --no-build --collect:"XPlat Code Coverage" --results-directory /tmp/coverage 1>&2',
    // Only the root element (its line-rate and branch-rate attributes): the whole XML would overflow the pipe buffer.
    'head -n 2 "$(find /tmp/coverage -name coverage.cobertura.xml)"',
  ].join(' && ');
  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '--volume',
      `${repository}/apps/api:/src:ro`,
      '--volume',
      `${process.env.NUGET_CACHE ?? 'blog-ci-nuget'}:/root/.nuget/packages`,
      '--env',
      'DOTNET_CLI_TELEMETRY_OPTOUT=1',
      '--env',
      'DOTNET_NOLOGO=1',
      'blog-api-dev',
      'sh',
      '-euc',
      script,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.error) {
    console.error(`docker: ${result.error.message}`);
    return { status: 1, line: 0, branch: 0 };
  }
  if (result.status !== 0) return fail(result, 'the backend coverage');

  const line = Number(/line-rate="([\d.]+)"/.exec(result.stdout)?.[1]);
  const branch = Number(/branch-rate="([\d.]+)"/.exec(result.stdout)?.[1]);
  if (!Number.isFinite(line) || !Number.isFinite(branch)) {
    console.error('could not find line-rate/branch-rate in the cobertura report');
    return { status: 1, line: 0, branch: 0 };
  }
  return { status: 0, line: line * 100, branch: branch * 100 };
};

const measured = {};
for (const { key, dir } of FRONTEND) measured[key] = nodeCoverage(dir);
measured.builder = builderCoverage();
measured.api = backendCoverage();

const keys = [...FRONTEND.map(({ key }) => key), 'builder', 'api'];

if (UPDATE) {
  const next = {};
  for (const key of keys) {
    next[key] = {
      line: Math.max(floors[key]?.line ?? 0, roundDown(measured[key].line)),
      branch: Math.max(floors[key]?.branch ?? 0, roundDown(measured[key].branch)),
    };
  }
  writeFileSync(FLOORS_FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`coverage floors written to scripts/coverage-floors.json:\n${JSON.stringify(next, null, 2)}`);
} else {
  let failures = 0;
  for (const key of keys) {
    const value = measured[key];
    const floor = floors[key] ?? { line: 0, branch: 0 };
    const ok = value.line >= floor.line && value.branch >= floor.branch;
    console.log(
      `${key}: line ${value.line.toFixed(2)}% (floor ${floor.line}%) · branch ${value.branch.toFixed(2)}% (floor ${floor.branch}%)` +
        (ok ? '' : '  ← below the floor'),
    );
    if (!ok) failures += 1;
  }
  if (failures > 0) {
    console.error(`\ncoverage: ${failures} measurement(s) below their floor`);
    process.exit(1);
  }
  console.log('\ncoverage: every floor met');
}
