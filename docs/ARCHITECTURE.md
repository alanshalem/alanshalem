# Architecture

Technical decisions, data flow, patterns, testing strategy and folder structure of this monorepo. The one-paragraph
summary and the stack are in the [project README](README.md); this file is the "why" behind them. The agent-facing
condensation is the `blog-architecture` skill (`.agents/skills/`).

## The one idea

**Visitors only ever get static files.** Caddy serves precompressed HTML from disk; visitors never reach the API, the
builder or SQLite, so the site stays up even if the API is down. Everything dynamic happens in the admin, and
publishing regenerates the site. A new public feature is build-time data plus (at most) a tiny inline script, never a
runtime call from the public site.

## Data flow

```
Admin (React, /admin/) ──HTTP──► API (.NET, /api/admin/*, cookie + CSRF header) ──► SQLite (data/blog.db)
                                     │  content change ─► ISiteBuildTrigger (durable flag)
                                     ▼
Builder (Node) ◄── POST /build (Bearer) ── retried by SiteRebuildWorker until accepted
   └─ astro build (reads /api/internal/* with Bearer) ─► precompress br/gzip ─► releases/<ts>/ ─► rename `current`
Caddy ─► /srv/site/current (HTML) · /srv/media (uploads) · /srv/admin (SPA) · /api/* → api:8080
```

- A failed build leaves `current` untouched (`apps/builder/src/build.ts`, `releases.ts`: a symlink/rename swap).
- The site build fails loudly if the API fails (`apps/web/src/lib/api.ts` `getInternal`): an old site is better than an
  empty one.
- Rebuild requests are durable (`apps/api/src/Blog.Infrastructure/Build/DurableSiteBuildTrigger.cs`): saving never
  fails because the builder is down; the worker retries at startup and every minute.

How a change reaches the site, end to end: CI builds each image once per commit, staging runs them, and a `v*` tag
sends the same images to production (build once, promote by tag). Step by step: [DEPLOYMENT.md](DEPLOYMENT.md) and
[release-guide.md](release-guide.md).

## Stack

| Folder               | What it is                                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`           | .NET 11, Clean Architecture (Domain / Application / Infrastructure / Api), EF Core + SQLite, NetVips, ffmpeg.                                                                                                  |
| `apps/web`           | Astro 7, static output. Reads posts from the API at build time; logic in pure `src/lib/*.ts`, `.astro` files only render.                                                                                      |
| `apps/admin`         | React 19 + Vite SPA under `/admin/`. HTTP only in `src/api/client.ts`; rules in pure `.ts` modules; state in `use*.ts` hooks; UI in `.tsx`.                                                                    |
| `apps/builder`       | Dependency-free Node service: runs `astro build`, precompresses, swaps `current` atomically.                                                                                                                   |
| `packages/markdown`  | Own Markdown renderer (no deps, no raw HTML), used by the site and the admin preview so the preview equals the published page.                                                                                 |
| `packages/math`      | TeX → MathML with Temml (`trust: false`), injected as the renderer's `math` option by `postBodyOptions(lang)`.                                                                                                 |
| `packages/highlight` | Build-time syntax highlighting for fenced code (`hljs-*` spans), the renderer's `highlight` option.                                                                                                            |
| `packages/diagrams`  | Mermaid runtime shared by the site (only on pages with a diagram) and the admin preview (lazy).                                                                                                                |
| `packages/tokens`    | Design tokens (`tokens.css`, the single source) and `.prose` styles.                                                                                                                                           |
| `infra`              | `docker-compose.yml` (VPS), `compose.dokploy.yml` (behind Dokploy's Traefik), `compose.local.yml` + `local.env` (local copy), `compose.dev.yml`, `caddy/`, `backup.sh` / `restore.sh`; guard tests in `test/`. |
| `tooling`            | `dev-watch.ts` (polling watcher), `agents/` (skill sync + check), `profile/` (profile README SVG generator).                                                                                                   |
| `scripts`            | `ci-local.ts` (the CI jobs on your machine) and the changelog generator.                                                                                                                                       |
| `.github`            | `workflows/ci.yml`, `workflows/deploy.yml`, `workflows/profile.yml`, `PULL_REQUEST_TEMPLATE.md`, `dependabot.yml` (the project README must not live there: GitHub shows it before the root one).               |

## Technical decisions

- **Static-first.** The public site is 100% pre-rendered; the API is only for the admin and the build. This is what
  makes the site immune to an API outage and cheap to serve (precompressed br/gzip, immutable hashed assets).
- **Clean Architecture** in the API: the domain has no framework; ports live in Application, adapters in
  Infrastructure, and endpoints only map. The domain owns every rule and limit (GRASP: the expert owns the rule).
- **Build once, promote by tag.** CI publishes `ghcr.io/alanshalem/blog-<service>:sha-<commit>` once per commit and
  never repoints a tag; the VPS never builds. Staging runs the commit's images; a tag promotes the same bytes to
  production, so production is byte-for-byte what staging ran.
- **One source of truth per fact.** Languages, limits, URLs, tokens, actions and messages each have a single owner,
  with a parity test when two languages or two apps must agree (C# ↔ TS). The owners are listed in the
  `blog-architecture` skill; the pattern: never copy a constant or regex "just for the UI".
- **Own Markdown renderer, no raw HTML.** Everything is escaped and URLs pass an allowlist, so posts can never inject
  HTML or scripts; the same renderer (with the same `math`/`highlight` options) serves the site and the preview.
- **Bilingual by hand, not by machine.** Two fixed languages (`es` default, `en`), one field per language with an `En`
  fallback except proper names. Fixed UI strings are dictionaries with identical keys, enforced by parity tests.
- **KISS/YAGNI.** No generic i18n library, no speculative fields, no database the content does not need (SQLite, not
  Postgres, for a single-writer blog).

## Patterns

- **CUPID** in the front ends: composable, predictable, domain-named pure modules with thin render/hook layers. The
  admin keeps HTTP in one client, rules in pure modules, and state in hooks.
- **Ports and adapters** in the API: storage, build triggering, video processing and the clock are interfaces in
  Application with adapters in Infrastructure, registered in `DependencyInjection.cs`.
- **Atomic publishing:** the builder writes a new release directory, precompresses it, then swaps the `current`
  symlink; a failed build never touches what is published.
- **Fail loudly at build time:** the site build fails if the API is unreachable rather than emitting an empty site.

## Testing strategy

`pnpm test` runs every workspace plus `test:profile`, `test:agents` and `test:infra`; `cd apps/api && dotnet test`
runs the xUnit suite. The pyramid and conventions are the `testing-tdd` skill; the essentials:

- **Node:** `node --test` with no test libraries, erasable TypeScript, `node:assert/strict`.
- **API:** xUnit with an in-memory `ApiFactory` HTTP harness (temp folders, fake builder/transcoder) and a
  `[Trait("Category", "Ffmpeg")]` for the real ffmpeg tests.
- **Parity tests** pin every two-place agreement: API limits ↔ admin `limits.ts`, site/admin dictionaries es ↔ en, the
  message catalog, skill source ↔ generated copies, ports across Dockerfiles/C#/TS/Caddyfile/compose.
- **Guard tests on text** where the rule lives in text: CSS rules, the Caddyfile, C# constants read from source.
- **Infra changes need a real run:** compose and Caddy are validated with real Docker and Caddy, not only text tests.
- **TDD:** a failing test first (RED), the smallest fix (GREEN), then a preservation test for each touched behavior.

## Folder structure (API)

```
apps/api
├── src/Blog.Domain          # entities, records, Max* limits, message catalog (no framework)
├── src/Blog.Application     # use cases, DTOs, ports (Abstractions/Ports.cs)
├── src/Blog.Infrastructure  # EF Core, adapters, DependencyInjection.cs
├── src/Blog.Api             # Endpoints/*Endpoints.cs, Program.cs (only maps routes)
└── tests/Blog.Tests         # xUnit (ApiFactory, TestDoubles, TestImages, TestVideos)
```

The web and admin follow the same split: `src/lib/*.ts` (pure, tested) + `.astro`/`.tsx` (render), `src/api/client.ts`
(HTTP only).

## Contracts between apps

- JSON is camelCase; enums are camelCase strings.
- `/api/admin/*`: admin only (cookie `__Host-admin`, `X-Requested-With: blog-admin` on mutations); errors are
  ProblemDetails with a stable `code`.
- `/api/internal/*`: builder only (Bearer `BUILDER_TOKEN`, ≥ 32 chars); returns published posts, settings, media index
  and hero items for the build.
- DTO shapes are defined by the API and mirrored by the admin (`api/types.ts`) and the site (`lib/*.ts`); changing a
  DTO means changing all three in the same task.
