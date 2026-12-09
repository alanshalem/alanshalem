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

## What the admin shows besides the posts

Six screens read what the server knows about itself. None of them is visible to visitors, and the public site still
never calls the API except for the read counter described below.

- **Audit log** (`#/registro`, `GET /api/admin/audit`). Every admin mutation writes one line (who, what, to what, from
  where, how it ended) **in the same transaction as the change**: `BlogDbContext` adds the pending line (`IAuditPending`)
  to the first `SaveChanges` of the request that writes anything, so a change is never stored without its line nor a line
  without its change. A request that stores nothing (rejected, failed, unchanged) gets its line from the audit middleware
  on a `DbContext` of its own, with the outcome the HTTP status says. Each route says how it is audited
  (`.Audited(AuditActions.X)`, or `.NotAudited("reason")` for the ones that audit themselves); `AuditCoverageTests` walks
  the real route table, so a new mutation cannot skip it. Request bodies are never read: details are facts the code adds
  (a status, a count), and every text goes through `AuditRedactor` (key names that hold secrets, prefixed keys, JSON,
  Basic credentials, cookies, URL user info, an empty user included). Logins, OK and failed, are recorded with the IP the
  trusted proxies resolved (`ClientIp`), never a header of their own. Append-only; nothing edits or deletes a line.
- **Backups** (`#/sistema`, `GET /api/admin/system/backup`). The host's backup scripts write a small file
  (`/run/backup-status/blog.json`, mounted read-only into the API by `infra/compose.dokploy.yml`):
  `{"system":"blog","last_backup":{"at":ISO,"ok":bool,"size_bytes":n,"detail":str},"last_offsite":{"at":ISO,"ok":bool}}`,
  the same format on every system of the VPS. `FileBackupStatusReader` reads it on every request, never writes, and says
  `missing` (no file) or `unreadable` (not that format, bigger than 64 KB, or a date in the future) instead of showing
  a backup that did not happen. The screen calls a good backup older than 36 hours "stale".
- **Health and errors** (`#/sistema`, `GET /api/admin/system/health`). A logger provider queues every warning and error
  (masked, cut to fixed lengths) and a background job writes them to `error_event` (30 days, 5 000 rows at most, trimmed
  while writing and hourly). Every background job (`scheduled-publishing`, `site-rebuild-retry`, `video-processing`, the
  error writer and its prune) keeps its last run in `job_run` (one row per job), and a job that missed two runs says
  "stalled".
- **Publish status** (`#/publicacion`, `GET/POST /api/admin/publish`). The builder keeps the last 20 builds in
  `build-history.json` on the site volume and reports them in `GET /status`; the API remembers its own last request to
  the builder (`IBuildRequestLog`, fed by the same sender the durable trigger uses). "Publishing" is a request nobody
  answered with a build yet, "failed" is a failed build or a request the builder never got. "Publish again" goes through
  the durable trigger (so a builder that is down gets it retried every minute), is audited, and is limited to 6 a
  minute. The header badge polls every minute, every 3 seconds while building or just after a save.
- **Export** (`GET /api/admin/exports/posts`). A zip with `es/<slug>.md` and `en/<slug>.md`, each with a YAML front
  matter (title, slug, language, status, dates, tags, cover, translation group and the translations as relative file
  paths) followed by the body exactly as written. Drafts are included. The download is audited **before** its first byte:
  with no audit line there is no file.
- **Reads** (`#/lecturas`, `GET /api/admin/reads`): see the next section.

## Reads per post: counting without tracking

The question is "which posts are read, and in which language?", not "who reads". The design counts reads and nothing else.

```
Post page (static) ── after 8 s on screen ──► POST /api/reads {lang, slug}  (same origin, no cookie, no storage)
Caddy ─► API ReadService: bot filter ─► published post? ─► already counted today? (in-memory hash) ─► post_reads +1
Admin ◄── GET /api/admin/reads ◄── post_reads (post, day, number)
```

- **What is stored**: `post_reads(post_id, day, reads)`: one number per post and UTC day. The language is the post's own.
  No IP, no browser string, no referrer, no time of day, no visitor key, no cookie, no `localStorage`. Deleting a post
  deletes its numbers.
- **Counting a person once**: the API needs to know whether it already counted this reader today, so it hashes
  `network + User-Agent + post` (the network is an IPv4 address or the first 64 bits of an IPv6 one, because one host owns
  a whole /64 and can rotate through it) with a random salt that exists only in memory, replaced every UTC midnight and lost on every
  restart, and keeps the hash in an in-memory set that is cleared with the salt. Neither the salt nor a hash ever reaches
  the disk, the database or the logs, so yesterday's hashes cannot be recomputed and today's cannot be linked to
  tomorrow's. The set is capped (100 000): at the cap a visitor already in the set is still recognised (a repeat is never
  counted twice), and a NEW one is neither stored nor counted until the set is emptied at midnight, rather than growing the
  memory; nothing is locked out beyond that day. A restart forgets the day's hashes, so a person may count twice that day: an accepted inaccuracy for a blog.
- **What the visitor's browser sends**: the language (`<html lang>`) and the slug. The script (`apps/web/src/lib/reads.ts`)
  stays silent with Do Not Track or Global Privacy Control, and the API ignores those headers too.
- **Bots**: the beacon only fires after the page has been on screen for 8 seconds (most crawlers and bounces never get
  there), and the API drops a missing or absurd User-Agent and the common crawlers, headless browsers, link previewers,
  monitors and HTTP libraries (`BotFilter`). A drop is a 204 like any other: the beacon learns nothing about which posts
  exist, nor why a visit was not counted.
- **Abuse**: 30 requests a minute per network (`ReadsRateLimit`, in memory, the same IPv4 address or IPv6 /64 as the
  de-duplication), a body of about 1 KB at most (`RequestSizeLimit`, 413 over it), only a browser that says the request is
  same-origin is believed (`Sec-Fetch-Site`, and an `Origin` header, when present, must be the site's own host and port), only
  published posts count, and a draft or an unknown slug is a silent 204.
- **What the beacon answers**: 204 to everything it receives (malformed JSON, an array, the wrong types, too deep, a content
  type of any kind, a database that is down: the failure is logged and shown on the system screen, never to the reader).
  Only the transport answers otherwise: 429 from the rate limit and 413 over the size limit.
- **Strict CSP and Caddy**: the beacon is a `fetch` to the same origin, so the site's CSP (`default-src 'self'`) does not
  change; its inline script is a constant registered in `INLINE_SCRIPTS`, so it has a hash like the other two. Caddy sends
  `Cache-Control: no-store` for `/api/reads` and still answers 404 for `/api/internal`. Caddy's own access log keeps its
  usual line per request (IP and User-Agent) like for any page; that log is the server's, rotated by Docker, and the
  counter does not read it.
- **CSRF**: the global rule (`X-Requested-With: blog-admin` on every `/api` mutation) exempts exactly `POST /api/reads`:
  there is no session to forge, and the same-origin check above is what keeps other sites from calling it.

## Known limits of these screens

- The audit log is append-only and has no retention window: a line is a few hundred bytes and one admin writes few of them,
  but nothing prunes it. It stores the client IP of every admin action and login attempt (that is its point), so treat the
  database and its backups as holding personal data.
- Caddy's own access log keeps a line per request with the IP and User-Agent, `/api/reads` included, like for any page. The
  read counter does not read it; Docker rotates it (5 x 10 MB).
- A client that sends no `Sec-Fetch-Site` and no `Origin` (not a modern browser) is not refused by those two checks; the bot
  filter, the rate limit and the one-per-day rule are what bound it. The counts are a blog's, not an audited metric.
- A restart forgets the day's hashes, so a reader may count twice that day; the same restart is what keeps the salt out of
  any file.
- The Origin check compares host and port only: the scheme is whatever the proxies in front forward.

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
