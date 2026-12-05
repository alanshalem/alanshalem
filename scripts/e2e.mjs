// The Playwright end-to-end suite (e2e/), run in the pinned image against the local docker compose stack with a
// throwaway database, media and seeded content, and torn down afterwards. Never against production or staging.
//
//   node scripts/e2e.mjs                     run the suite
//   node scripts/e2e.mjs --update-snapshots  regenerate the reference screenshots inside the image (then commit them)
//   node scripts/e2e.mjs --only <pattern>    run only the tests matching a Playwright grep pattern
//
// What it does, step by step:
//   1. Computes a throwaway admin password hash (the same PBKDF2-SHA256 parameters as apps/api Pbkdf2PasswordHasher)
//      and a random builder token, and passes them to compose as environment variables (compose's shell environment
//      overrides infra/.env, so a developer's own infra/.env is never read, changed or clobbered).
//   2. Builds and starts the stack in its own compose project (a random name: its database, media and site volumes
//      are throwaway and isolated from any local stack) on a dedicated port (e2e/docker-compose.e2e.yml replaces the
//      production 80/443 ports), and waits until the builder published the site (`up --wait`).
//   3. Seeds the throwaway stack through the admin API (login, one image, the settings, the hero and one article per
//      language with math, code and the image), then waits until the builder republished the site with that content.
//   4. Copies e2e/ into a scratch directory and installs its own dependencies there with npm inside the Playwright
//      image (the host's Windows pnpm symlinks cannot be followed by a Linux container). Then runs Playwright with the
//      host's network: `localhost` is the stack, and the browser treats `localhost` as a secure origin, which the
//      admin's `__Host-admin` cookie needs over plain HTTP.
//   5. Stops and deletes the throwaway stack (`down -v`) and the scratch copy in every case.
//
// Every docker command is wrapped in a timeout (spawnSync's own timeout, so a hung build or test never hangs CI) and
// every `docker run` uses `--rm`.
import { spawnSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = resolve(fileURLToPath(new URL('..', import.meta.url)));

// The pinned image the suite runs in (and the @playwright/test version e2e/package.json pins to match it).
const PLAYWRIGHT_IMAGE = 'mcr.microsoft.com/playwright:v1.65.1-noble';
// A dedicated port: never the dev servers already running on this PC (5090, 5173, 4321) nor the stack's default ports.
const PORT = process.env.E2E_PORT ?? '18082';
// The throwaway admin password: only ever used against this script's throwaway stack, never a real credential.
const PASSWORD = 'blog-e2e-test-password';

const run = (args, options = {}) => {
  console.log(`\n$ docker ${args.join(' ')}`);
  const { env, ...spawnOptions } = options;
  const result = spawnSync('docker', args, { stdio: 'inherit', ...spawnOptions, env: { ...process.env, ...env } });
  if (result.error) {
    console.error(`docker: ${result.error.message}`);
    return { status: 1 };
  }
  return { status: result.status ?? (result.signal ? 1 : 0) };
};

/** The PBKDF2-SHA256 hash of the admin password, exactly as apps/api Pbkdf2PasswordHasher writes it. */
const passwordHash = () => {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(PASSWORD, salt, 600_000, 32, 'sha256');
  return `pbkdf2-sha256$600000$${salt.toString('base64')}$${hash.toString('base64')}`;
};

/* ------------------------------- Seeded content ------------------------------- */

// A tiny but real PNG (RGB, vertical/horizontal gradient) generated in memory: the API checks magic bytes and
// optimizes it with libvips, so a binary fixture is not needed and the bytes are deterministic.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, crc]);
};
const gradientPng = (width, height) => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const row = y * (1 + width * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x += 1) {
      const i = row + 1 + x * 3;
      raw[i] = Math.round((x / (width - 1)) * 255);
      raw[i + 1] = Math.round((y / (height - 1)) * 255);
      raw[i + 2] = 128;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

/** The articles the suite asserts against, one per language, with math, code and the uploaded image. */
const posts = {
  es: {
    title: 'Mi primer artículo',
    slug: 'mi-primer-articulo',
    summary: 'Un artículo de prueba con matemática, código y una imagen.',
    tags: ['software'],
  },
  en: {
    title: 'My first article',
    slug: 'my-first-article',
    summary: 'A test article with math, code and an image.',
    tags: ['software'],
  },
};

const bodyOf = (mediaUrl, lang) =>
  lang === 'es'
    ? `Este artículo demuestra **Markdown**: matemática, código y una imagen.\n\n` +
      `La fórmula de Einstein $E = mc^2$ relaciona masa y energía. Y una integral:\n\n` +
      '```math\n\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}\n```\n\n' +
      `Un ejemplo en Python:\n\n\`\`\`py\ndef saludar(nombre):\n    return f"\u00a1Hola, {nombre}!"\n\`\`\`\n\n` +
      `Y una imagen subida desde el admin:\n\n![Ejemplo de imagen](${mediaUrl})\n`
    : `This article demonstrates **Markdown**: math, code and an image.\n\n` +
      `Einstein's formula $E = mc^2$ relates mass and energy. And an integral:\n\n` +
      '```math\n\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}\n```\n\n' +
      `An example in Python:\n\n\`\`\`py\ndef greet(name):\n    return f"Hello, {name}!"\n\`\`\`\n\n` +
      `And an image uploaded from the admin:\n\n![Example image](${mediaUrl})\n`;

/* ------------------------------- Admin API seeding ------------------------------- */

const baseUrl = `http://localhost:${PORT}`;
const csrf = { 'X-Requested-With': 'blog-admin' };

const fail = (what, response, body) => {
  throw new Error(`${what} failed: ${response.status} ${response.statusText}\n${body}`);
};

const jsonRequest = async (cookie, method, path, body) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...csrf, Cookie: cookie, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) fail(`${method} ${path}`, response, await response.text());
  return response;
};

const seedStack = async () => {
  // One login for the whole seed (the login endpoint is rate limited).
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { ...csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  if (!login.ok) fail('login', login, await login.text());
  const setCookie = login.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  if (!cookie.startsWith('__Host-admin=')) throw new Error(`login did not set the __Host-admin cookie: ${setCookie}`);

  // One image, reused by the cover of one article, the other's body and the hero (the hero requires 16:9 at least
  // 1280×720; 1920×1080 is its ideal).
  const image = gradientPng(1920, 1080);
  const upload = new FormData();
  upload.append('file', new Blob([image], { type: 'image/png' }), 'seed.png');
  const uploaded = await fetch(`${baseUrl}/api/admin/media`, {
    method: 'POST',
    headers: { ...csrf, Cookie: cookie },
    body: upload,
  });
  if (!uploaded.ok) fail('upload', uploaded, await uploaded.text());
  const media = await uploaded.json();
  const mediaUrl = media.url;
  const mediaId = media.id;

  const created = {};
  for (const lang of ['es', 'en']) {
    const post = posts[lang];
    const response = await jsonRequest(cookie, 'POST', '/api/admin/posts', {
      title: post.title,
      slug: post.slug,
      summary: post.summary,
      body: bodyOf(mediaUrl, lang),
      tags: post.tags,
      coverUrl: lang === 'es' ? mediaUrl : null,
      coverAlt: lang === 'es' ? 'Ejemplo de imagen' : null,
      lang,
    });
    const saved = await response.json();
    created[lang] = saved;
    await jsonRequest(cookie, 'POST', `/api/admin/posts/${saved.id}/publish`);
  }

  await jsonRequest(cookie, 'PUT', '/api/admin/settings', {
    name: 'E2E Blog',
    tagline: 'Un blog de prueba para Playwright.',
    bio: 'Este es un blog de ejemplo **con Markdown**.',
    taglineEn: 'A Playwright test blog.',
    bioEn: 'This is an example blog **with Markdown**.',
    email: 'e2e@example.com',
    githubUrl: 'https://github.com/example',
    linkedinUrl: null,
    xUrl: null,
  });

  await jsonRequest(cookie, 'POST', '/api/admin/hero-images', {
    mediaId,
    alt: 'Foto de prueba',
    credit: 'Playwright',
    altEn: 'Test photo',
  });

  // The site is republished once the builder finishes (the saves coalesce into one build). Poll the home page until
  // the seeded name appears: at that point the article and the hero are in the same build.
  const deadline = Date.now() + 180_000;
  for (;;) {
    const response = await fetch(`${baseUrl}/es/`);
    const html = await response.text();
    if (html.includes('E2E Blog')) return;
    if (Date.now() > deadline) throw new Error('the seeded site did not appear within 180 s');
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
};

/* ------------------------------- Run ------------------------------- */

const args = process.argv.slice(2);
const updateSnapshots = args.includes('--update-snapshots');
const onlyIndex = args.indexOf('--only');
const playwrightArgs = [
  ...(onlyIndex >= 0 ? ['--grep', args[onlyIndex + 1]] : []),
  ...(updateSnapshots ? ['--update-snapshots'] : []),
];

// Scratch under D:/tmp on this PC, the runner's temp in CI.
const scratchRoot = process.platform === 'win32' && existsSync('D:/tmp') ? 'D:/tmp' : tmpdir();
// The e2e package, copied: the container installs its dependencies with npm (a Linux node_modules the image can run;
// the host's Windows pnpm symlinks are not mountable into Linux).
const workDir = mkdtempSync(join(scratchRoot, 'blog-e2e-'));
cpSync(resolve(repository, 'e2e'), join(workDir, 'e2e'), {
  recursive: true,
  filter: (source) =>
    !source.includes('node_modules') && !source.includes('test-results') && !source.includes('playwright-report'),
});
// The container writes its report and test results here (kept on failure so the report can be inspected).
const resultsDir = process.env.E2E_RESULTS_DIR ?? mkdtempSync(join(scratchRoot, 'blog-e2e-results-'));

const project = `blog-e2e-${randomBytes(4).toString('hex')}`;
const stackEnv = {
  E2E_PORT: PORT,
  SITE_ADDRESS: ':80',
  SITE_URL: `http://localhost:${PORT}`,
  ADMIN_PASSWORD_HASH: passwordHash(),
  BUILDER_TOKEN: randomBytes(32).toString('hex'),
};
const compose = (command) =>
  run(['compose', '-p', project, '-f', 'infra/docker-compose.yml', '-f', 'e2e/docker-compose.e2e.yml', ...command], {
    cwd: repository,
    timeout: command[0] === 'down' ? 300_000 : 1_500_000,
    env: stackEnv,
  });

let status = 1;
try {
  // Build and start the throwaway stack, waiting until the builder published the (still empty) site.
  const up = compose(['up', '-d', '--build', '--wait']);
  if (up.status === 0) {
    // Seed the content and wait for the republished site.
    let seedFailed = false;
    try {
      await seedStack();
    } catch (error) {
      seedFailed = true;
      console.error(`seeding failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    // Install the e2e package's dependencies inside the image (the image has the browsers; no download).
    const install = seedFailed
      ? { status: 1 }
      : run(
          [
            'run',
            '--rm',
            '--network',
            'host',
            '--volume',
            `${workDir}:/work`,
            '--env',
            'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1',
            '--workdir',
            '/work/e2e',
            PLAYWRIGHT_IMAGE,
            'npm',
            'install',
            '--no-package-lock',
            '--no-audit',
            '--no-fund',
          ],
          { cwd: repository, timeout: 600_000 },
        );
    if (install.status === 0) {
      const test = run(
        [
          'run',
          '--rm',
          '--network',
          'host',
          '--volume',
          `${workDir}:/work`,
          '--volume',
          `${resultsDir}:/e2e-results`,
          '--env',
          `E2E_BASE_URL=http://localhost:${PORT}`,
          '--env',
          `E2E_ADMIN_PASSWORD=${PASSWORD}`,
          '--env',
          'E2E_RESULTS_DIR=/e2e-results',
          '--workdir',
          '/work/e2e',
          PLAYWRIGHT_IMAGE,
          'node',
          'node_modules/@playwright/test/cli.js',
          'test',
          ...playwrightArgs,
        ],
        { cwd: repository, timeout: 600_000 },
      );
      status = test.status;
      if (updateSnapshots && status === 0) {
        // The new reference screenshots the image wrote land back in the repository (commit them).
        cpSync(join(workDir, 'e2e/tests/screenshots'), resolve(repository, 'e2e/tests/screenshots'), {
          recursive: true,
        });
      }
    } else {
      status = install.status;
    }
  } else {
    status = up.status;
  }
} finally {
  // The throwaway database, media and site go away even when the suite failed; the copied sources and (on success)
  // the results too. The report is kept on failure for inspection.
  compose(['down', '-v', '--remove-orphans']);
  // On Linux (CI) the Playwright container writes node_modules and the report as root, so the runner user cannot
  // delete them. Hand them back to this user first; Docker Desktop on Windows/macOS maps ownership and needs nothing.
  if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    const owner = `${process.getuid()}:${process.getgid()}`;
    for (const dir of [workDir, resultsDir]) {
      run(['run', '--rm', '--volume', `${dir}:/owned`, PLAYWRIGHT_IMAGE, 'chown', '-R', owner, '/owned'], {
        cwd: repository,
        timeout: 120_000,
      });
    }
  }
  rmSync(workDir, { recursive: true, force: true });
  if (status === 0) rmSync(resultsDir, { recursive: true, force: true });
}

if (status !== 0) console.error(`\nPlaywright report (kept on failure): ${resultsDir}/report/index.html`);
process.exit(status);
