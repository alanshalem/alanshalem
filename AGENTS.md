# AGENTS.md

Context for any coding agent (Codex, Copilot, Cursor, Gemini CLI, Antigravity, OpenCode, Claude Code via `CLAUDE.md`).
Skills with the detail live in `.agents/skills/` (the source); `.claude/skills/` and `.github/skills/` are generated
copies — never edit them by hand.

## What this is

A personal, bilingual (Spanish/English) blog for a small shared VPS. The repo is also the owner's GitHub profile:
the root `README.md` is the profile page and the project README is `docs/README.md` (GitHub shows
`.github/README.md` before the root one, on the profile too, so nothing may live there). Code is MIT; posts, photos
and videos are not (see `LICENSE`). Visitors only ever get pre-built static files: **they never touch the API or the
database**, so the site stays up even if the API is down.

```
Visitor ─► Caddy ─► static HTML (precompressed br/gzip) from site/current (atomic symlink)
              ├─ /media/*  uploaded images/videos (immutable cache, Range)
              ├─ /admin/*  React SPA
              └─ /api/*    .NET API (/api/internal blocked from outside)
Admin ─► API ─► SQLite ; publish ─► durable rebuild request ─► builder ─► astro build ─► releases/<ts> ─► swap current
```

| Path                 | What                                                                                                                                                                                                                                              | Stack                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `apps/api`           | Clean Architecture: `Blog.Domain` / `Blog.Application` / `Blog.Infrastructure` / `Blog.Api`, xUnit tests in `tests/Blog.Tests`                                                                                                                    | .NET 11, EF Core + SQLite, NetVips, ffmpeg |
| `apps/web`           | Public site, 100% static, reads the API at build time; logic in `src/lib/*.ts`                                                                                                                                                                    | Astro 7                                    |
| `apps/admin`         | Admin SPA under `/admin/`; native Markdown editor                                                                                                                                                                                                 | React 19 + Vite                            |
| `apps/builder`       | Dependency-free Node service: runs `astro build`, precompresses, swaps `current`                                                                                                                                                                  | Node ≥ 26                                  |
| `packages/markdown`  | Own Markdown renderer (no deps, no raw HTML); used by site and admin preview                                                                                                                                                                      | TypeScript                                 |
| `packages/math`      | TeX → MathML injected into the renderer's `math` option; `postBodyOptions(lang)` = how a post body renders on site and preview (math + code highlighting)                                                                                         | TypeScript, Temml                          |
| `packages/highlight` | Build-time syntax highlighting for fenced code (class-based `hljs-*` spans), the renderer's `highlight` option                                                                                                                                    | TypeScript, highlight.js core              |
| `packages/diagrams`  | Mermaid runtime shared by the site (loaded only on pages with a diagram) and the admin preview (lazy)                                                                                                                                             | TypeScript, Mermaid                        |
| `packages/tokens`    | Design tokens (`tokens.css`, the single source) and `.prose` styles                                                                                                                                                                               | CSS                                        |
| `infra`              | `docker-compose.yml` (VPS), `compose.dokploy.yml` (behind Dokploy's Traefik: production + staging), `compose.local.yml` + `local.env` (local prod copy), `compose.dev.yml`, `caddy/Caddyfile`, `backup.sh` / `restore.sh`, guard tests in `test/` | Docker, Caddy 2, Dokploy                   |
| `.github`            | `workflows/ci.yml` (CI), `workflows/deploy.yml` (staging/production), `workflows/profile.yml` (profile images), `dependabot.yml`, `PULL_REQUEST_TEMPLATE.md`                                                                                      | GitHub Actions                             |
| `tooling`            | `dev-watch.ts` (polling watcher), `agents/` (skill sync + check), `profile/` (profile README SVG generator)                                                                                                                                       | Node                                       |
| `docs/design`        | `DESIGN-SYSTEM.md` (tokens live only in `packages/tokens`)                                                                                                                                                                                        | —                                          |

## Documentation

The four core docs live in `docs/` (the project README is `docs/README.md` because the root `README.md` is the
GitHub profile):

- `docs/README.md` — overview, stack, local setup, testing, local CI validation, environment variables, operations.
- `docs/ARCHITECTURE.md` — technical decisions, data flow, patterns, testing strategy, folder structure.
- `docs/DEPLOYMENT.md` — environments, variables, Docker, Traefik, healthchecks, backups, rollback (the step-by-step
  procedures are the linked `docs/vps-guide.md` and `docs/release-guide.md` runbooks).
- `docs/CONTRIBUTING.md` — branch flow, hooks, Prettier and linting, Conventional Commits, testing, local validation
  before a PR, versioning and tags, changelog.
- `docs/SECURITY.md` — how to report a vulnerability and what is in scope.
- `docs/CHANGELOG.md` — generated from the commits and tags by `pnpm changelog`; never edit it by hand.

## Run, test, build

Requirements without Docker: Node ≥ 26 (tests run `.ts` directly), pnpm 10 (Node 25+ no longer bundles corepack:
`npm install -g corepack@<version in apps/builder/Dockerfile> && corepack enable`), .NET SDK 11, and for hero videos
`ffmpeg`/`ffprobe` with `libsvtav1` and `libx264` on the PATH (or `Video:FfmpegPath` / `Video:FfprobePath`).

```bash
pnpm install                      # commit pnpm-lock.yaml; Docker builds use --frozen-lockfile
pnpm test                         # every workspace (markdown, math, web, admin, builder) + test:profile/agents/infra
pnpm typecheck                    # tsc / astro check
pnpm agents:check                 # skill copies in sync
pnpm format:check && pnpm lint    # Prettier and ESLint on the whole repo
pnpm coverage                     # coverage floors (lines + branches) per workspace; --update only raises them
pnpm e2e                          # Playwright + axe against a throwaway stack on a dedicated port (never prod/staging)
pnpm ci:local                     # the CI jobs node, dotnet, infra, security and coverage on your machine (scripts/ci-local.ts)
cd apps/api && dotnet build -warnaserror && dotnet test   # --filter "Category!=Ffmpeg" skips the real-ffmpeg tests
cd apps/api && dotnet run --project src/Blog.Api   # API on :5090
pnpm dev:admin                    # http://localhost:5173/admin/ (proxies /api and /media to :5090)
pnpm --filter @blog/web dev       # http://localhost:4321/ (astro dev; needs API_URL + BUILDER_TOKEN)
pnpm build:web && pnpm build:admin
node tooling/agents/sync.ts       # regenerate skill copies after editing .agents/skills (--check verifies)
```

Docker (only Docker installed), from the repo root / from `infra/`:

```bash
docker compose -f infra/compose.dev.yml --env-file infra/local.env up --build            # dev, live reload
docker compose -f docker-compose.yml -f compose.local.yml --env-file local.env up -d --build   # local prod copy, :8080
```

`--env-file` goes on every command of those projects (`up`, `logs`, `down`). Details: skill `docker-and-deploy`.

Deploy: Dokploy on srv2192513 runs `docker-compose.yml` + `compose.dokploy.yml` (Caddy on :80 inside
`dokploy-network`, Traefik does TLS; api/builder/caddy run the images CI published to GHCR, `IMAGE_TAG`, never a build
on the VPS), one Compose service per environment. Build once, promote by tag (`.github/workflows/deploy.yml`): a green
CI run on `master` → staging (`staging.alanshalem.com`, basic auth in Traefik, `SITE_ENV=staging` = noindex), a `v*`
tag → production (`alanshalem.com`) with the same images, rollback = the workflow with an older tag. Runbook:
`docs/README.md` "Operations". Never deploy, tag or push without the user.
VPS operations step by step (every system on the VPS, a check per phase): `docs/vps-guide.md`. Releases (PR → staging → tag → production, hotfix, rollback, one-time setup): `docs/release-guide.md`.

**How to verify = CI.** `.github/workflows/ci.yml` runs on every push and PR to `master` (read-only, actions pinned by
SHA): jobs `node` (install, Prettier and ESLint on the whole repo, typecheck, `pnpm test`, admin build,
`agents:check`), `dotnet` (`dotnet format whitespace` on the whole API, `-warnaserror` build + all tests inside the `dev` target
of `apps/api/Dockerfile`, real ffmpeg), `infra` (`docker compose config -q` for the three
stacks, `caddy validate`), `images` (build the three production images, Trivy, publish to GHCR on `master`), `security` (gitleaks over the full
history, failing if it scanned no commit; `pnpm audit --prod`, vulnerable NuGet packages), `e2e` (Playwright + axe against a
throwaway stack, in the pinned Playwright image) and `coverage` (the committed line-and-branch floors per workspace).
`pnpm ci:local` runs the `node`, `dotnet`, `infra`, `security` and `coverage` jobs locally with the same steps (a test
keeps it equal to `ci.yml`); the commands are in `docs/README.md` "How to verify"; the VPS runbook (deploy, update, rollback, backups, monitoring) is its "Operations" section.

A weekly OWASP ZAP baseline scan (`.github/workflows/zap.yml`) runs every Sunday at 06:00 UTC and by hand
(`workflow_dispatch`), never on a push or PR. It scans staging, fails only on new findings of Medium risk or higher
that are not accepted in `.zap/rules.tsv`, and is scheduled only, so `pnpm ci:local` does not run it.

## Non-negotiable rules

**Security**

- Never read, print or commit secrets: `.env`, `infra/.env.example` values, user-secrets, tokens, password hashes of
  real deployments. `infra/local.env` holds throwaway local-only values bound to 127.0.0.1; never reuse them on the VPS.
- Markdown never accepts raw HTML: everything is escaped (`escapeHtml`) and URLs pass `sanitizeUrl`
  (`http`, `https`, `mailto`, `tel`, relative). `set:html` / `dangerouslySetInnerHTML` only receive renderer output
  or strings built by escaping helpers.
- Admin routes: session cookie `__Host-admin` + `X-Requested-With: blog-admin` on every mutation. `/api/internal`
  needs the builder Bearer token and Caddy answers 404 for it from outside. Behind Dokploy, Caddy answers 403 to any
  request without Traefik's `X-Proxy-Secret` (`PROXY_SECRET`, never in git): the shared `dokploy-network` is no trust
  boundary.
- Every admin mutation (and every login, OK or failed, with the IP) is a line of the audit log, written in the same
  transaction as the change: a route says `.Audited(AuditActions.X)` or `.NotAudited("why")` and
  `AuditCoverageTests` fails otherwise. Secrets are masked before storing; request bodies are never logged.
- Reads per post are counted without cookies or tracking: one number per post and day, nothing about the reader (the
  de-duplication hash lives in memory and is dropped at midnight). `POST /api/reads` is the only public mutation.
- Uploads are verified by magic bytes (SVG accepted only to be rasterized: never stored or served as SVG); originals of videos never reach `/media`.

**Bilingual (es default, en)**

- Post content: one version per language, translated **by hand only** (no machine translation anywhere).
- Customizable texts have a Spanish field plus an `En` field that falls back to Spanish (`tagline`/`taglineEn`,
  `bio`/`bioEn`, hero `alt`/`altEn`) — **except proper names**: the site/author `name` and the hero photo `credit` are
  one single field for both languages.
- Fixed UI strings live in dictionaries with identical keys per language, enforced by parity tests (site
  `apps/web/src/lib/i18n.ts`, admin `apps/admin/src/i18n/`, API `MessageCatalog`). The API answers in the language of
  the first `Accept-Language` preference (the admin sends its UI language). Skill `bilingual-i18n`.

**Accessibility and robustness**

- Target WCAG 2.2 AA in site and admin: contrast measured (tests guard the tokens), visible focus, keyboard reachable
  everything, DOM order = visual order, accessible name starts with the visible text, pause control for motion,
  `prefers-reduced-motion` and Save-Data respected. Skill `accessibility-wcag`.
- Never show broken media: a missing image/video hides its container and leaves the dark background
  ("prefer a black background over anything broken"). A failed build never touches the published site.
- Body headings are standard: `##` = h2, `###` = h3 (a body `#` also renders as h2; the post title is the only h1).

**Engineering**

- Tests first for behavior changes: write the failing test (RED), make it pass (GREEN), keep previous behavior pinned.
  Skill `testing-tdd`.
- Principles as applied here: **one source of truth** per fact (languages, limits, URLs, tokens, actions, messages)
  with a test when two languages must agree (C# ↔ TS); **KISS/YAGNI** — two fixed languages, no generic i18n library,
  no speculative fields; **Clean Architecture** — domain has no framework, ports in Application, adapters in
  Infrastructure, endpoints only map; pure modules + thin render/hook layers in the front ends (CUPID: composable,
  predictable, domain-named); **GRASP** — the expert owns the rule (the domain validates, Caddy decides caching).
- English is the repository standard: code, identifiers, comments, tests (names and test-only strings), docs, skills,
  logs, exceptions, script and CLI output, and commit messages. Spanish only where readers or the admin see Spanish:
  the `es` dictionaries, the Spanish entries of the message catalog, Spanish routes and slugs (`/es/articulos`,
  `/es/temas`), and Spanish fixtures that assert Spanish output. Spanish UI copy is Rioplatense with voseo
  ("Guardá", "Entrá").
- Windows is a dev platform: dev servers use polling (`tooling/dev-watch.ts`) and `strictPort`; builder symlink tests
  may fail with EPERM there.

## Where new code goes (short version; skill `blog-architecture` has the full table)

- Rule or limit → API domain (`Blog.Domain`), mirrored limits in `apps/admin/src/limits.ts` (test reads the C#).
- Use case → `Blog.Application/<Area>/<Area>Service.cs`; adapter → `Blog.Infrastructure`; route → `Blog.Api/Endpoints`.
- Site logic → pure `apps/web/src/lib/*.ts`; `.astro` files only render.
- Admin: HTTP only in `src/api/client.ts`; rules in pure `.ts` modules; state in `use*.ts` hooks; UI in `.tsx`.
- Markdown syntax → `packages/markdown` (site and preview share `postBodyOptions(lang)` of `packages/math`, which
  spreads `POST_BODY_RENDER_OPTIONS` and adds the TeX renderer).
- Colors/fonts/spacing → `packages/tokens/src/tokens.css`. Caching/headers → `infra/caddy/Caddyfile`.

## Before you finish

- [ ] Failing test first, now green; focused suite, then `pnpm test` / `pnpm typecheck` / `dotnet test` as touched; the
      CI jobs you touched reproduced locally (`pnpm ci:local`, README "How to verify").
- [ ] Both languages covered (dictionary keys, `En` fields, routes); accessible names and keyboard path checked.
- [ ] Infra changes run for real (Caddy validated, compose brought up), not only text-tested.
- [ ] Docs that describe the change updated in the same commit (README, `DESIGN-SYSTEM.md`, skills +
      `node tooling/agents/sync.ts`).
- [ ] `git status` shows only intended files: no scratch dirs, caches, databases or secrets.

## Commits and review

- Conventional Commits in English: `type(scope): summary` — scopes used: `api`, `web`, `admin`, `markdown`, `infra`,
  `dev`, `a11y`, `i18n`, `ux`. Body bullets say what changed and why. Git hooks (Husky) enforce it: commit-msg runs
  commitlint, pre-commit formats and lints the staged files (README "Formatting and linting"). Pull requests follow
  `.github/PULL_REQUEST_TEMPLATE.md`.
- One task = one commit, small enough for native review (< ~2000 lines); risky work (schema/migrations, background
  jobs, infra/security) goes alone. Any split for review must compile and pass on its own.
- Never commit, push or publish without the user's decision. Skill `commit-and-review`.

## Skills index (`.agents/skills/<name>/SKILL.md`)

| Skill                      | Load when…                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `blog-architecture`        | you need the map: where code lives, data flow, contracts between apps, single sources of truth            |
| `dotnet-api-conventions`   | touching `apps/api`: entities, use cases, endpoints, errors/messages, EF Core migrations                  |
| `astro-site-conventions`   | touching `apps/web`: pages, `src/lib` modules, build-time API reads, inline scripts                       |
| `react-admin-conventions`  | touching `apps/admin`: api client, hooks, components, editor action registry, limits                      |
| `markdown-renderer`        | touching `packages/markdown` or how post bodies render in site and preview                                |
| `bilingual-i18n`           | adding any user-visible text, a customizable field, a route, or anything language-dependent               |
| `accessibility-wcag`       | building or reviewing any UI in site or admin                                                             |
| `design-system`            | styling: tokens, typography, colors, overlays, components                                                 |
| `media-pipeline`           | images or videos: upload, processing, storage, serving, rendering                                         |
| `testing-tdd`              | writing or running tests in any part of the repo                                                          |
| `docker-and-deploy`        | Docker, compose, Caddy, the builder, VPS deploy, local dev environment                                    |
| `commit-and-review`        | preparing commits, splitting work for review, handling review findings                                    |
| `release-tagging`          | tagging a release, choosing the next SemVer version (`vX.Y.Z` since `v1.0.0`), regenerating the changelog |
| `zero-data-loss-migration` | moving a running system into Docker/Dokploy without losing data (backups, restore test, rollback)         |
| `dokploy-traefik`          | Dokploy services, Traefik middlewares and domains, deploy by API, and the client-VPS gotchas              |
| `incident-runbook`         | something is down: detection, triage, the failure tables, code/data rollback, post-incident               |
| `security-audit`           | the SafeVibe checklist, the extra minimums, and this repo's security gates                                |
