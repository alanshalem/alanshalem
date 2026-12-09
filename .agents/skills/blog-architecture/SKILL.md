---
name: blog-architecture
description: "Map of this bilingual static blog monorepo (Astro site, React admin, .NET API, Node builder, Caddy) covering where each kind of code lives, how data flows from the admin to published HTML, the HTTP contracts between apps and the single sources of truth. Use when starting any task in this repo, deciding where new code belongs, tracing a bug across apps, or changing a contract between apps."
---

# Blog architecture

## The one idea

Visitors only get static files that Caddy serves from disk. They never reach the API, Node or SQLite. Everything
dynamic happens in the admin, and publishing regenerates the site. Keep it that way: a new public feature is
build-time data plus (at most) a tiny inline script, never a runtime call from the public site.

```
Admin (React, /admin/) ──HTTP──► API (.NET, /api/admin/*, cookie + CSRF header) ──► SQLite (data/blog.db)
                                     │  content change ─► ISiteBuildTrigger (durable flag in site_build_state)
                                     ▼
Builder (Node) ◄── POST /build (Bearer) ── retried by SiteRebuildWorker until accepted
   └─ astro build (reads /api/internal/* with Bearer) ─► precompress br/gzip ─► releases/<ts>/ ─► rename `current`
Caddy ─► /srv/site/current (HTML) · /srv/media (uploads) · /srv/admin (SPA) · /api/* → api:8080
```

- A failed build leaves `current` untouched (`apps/builder/src/build.ts`, `releases.ts`: symlink swap with `rename`).
- The site build fails loudly if the API fails (`apps/web/src/lib/api.ts` `getInternal`): better the old site than an
  empty one.
- Rebuild requests are durable (`apps/api/src/Blog.Infrastructure/Build/DurableSiteBuildTrigger.cs`): saving never
  fails because the builder is down; the worker retries at startup and every minute.

## What the admin knows about the server (audit, backups, health, publish, reads, export)

- **Audit log**: every admin mutation is one `audit_log` line written in the same transaction as the change (`BlogDbContext`
  adds the request's pending `AuditEntry` to its first `SaveChanges`); a request that stores nothing is recorded by the audit
  middleware on its own `DbContext`. A route declares `.Audited(AuditActions.X)` or `.NotAudited("why")`;
  `AuditCoverageTests` walks the route table. Details go through `AuditRedactor`; request bodies are never read.
- **Backup card**: `FileBackupStatusReader` reads the host's `/run/backup-status/blog.json` (read-only mount); never writes.
- **Health**: warnings and errors are queued by a logger provider and written to `error_event`; every background job keeps its
  last run in `job_run` (`BackgroundJobs.All` lists them).
- **Publish status**: the builder keeps `build-history.json` on the site volume and serves it in `GET /status`; the API adds its
  last request (`IBuildRequestLog`). "Publish again" goes through the durable trigger.
- **Reads per post**: the one place a public page talks to the API. A hashed inline script (`lib/reads.ts`) posts
  `{lang, slug}` to `POST /api/reads` after 8 s on screen; the API counts one number per post and day (`post_reads`) and
  de-duplicates with an in-memory daily-salted hash. No cookie, no stored IP. See `docs/ARCHITECTURE.md`.
- **Export**: `GET /api/admin/exports/posts` is a zip of Markdown with front matter, audited before its first byte.

## Where things live

| You are adding…                                  | Put it in                                                                                                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A business rule or validation limit              | `apps/api/src/Blog.Domain` (entity or `*Content` record, `Max*` constants)                                                                                                                    |
| A use case                                       | `apps/api/src/Blog.Application/<Area>/<Area>Service.cs` (+ DTOs in `<Area>Dtos.cs`)                                                                                                           |
| A port (DB, disk, ffmpeg, clock)                 | interface in `Blog.Application/Abstractions/Ports.cs`, adapter in `Blog.Infrastructure`, registered in `DependencyInjection.cs`                                                               |
| An HTTP route                                    | `Blog.Api/Endpoints/<Area>Endpoints.cs` (maps only its routes; the group in `Program.cs` adds auth)                                                                                           |
| A user-facing API message                        | `Blog.Domain/MessageKeys.cs` + `MessageCatalog.cs` (es + en)                                                                                                                                  |
| Site logic (URLs, data shaping, HTML builders)   | `apps/web/src/lib/<topic>.ts` (pure, tested)                                                                                                                                                  |
| Site markup                                      | `apps/web/src/pages/**`, `components/*.astro`, `layouts/BaseLayout.astro` (render only)                                                                                                       |
| Admin HTTP calls                                 | `apps/admin/src/api/client.ts` (only HTTP), types in `api/types.ts`                                                                                                                           |
| Admin rules                                      | pure `.ts` module next to its feature (`hero/heroSize.ts`, `posts/lint.ts`, `editor/commands.ts`)                                                                                             |
| Admin state/effects                              | `use*.ts` hook in the feature folder; UI in `*.tsx` components                                                                                                                                |
| Markdown syntax                                  | `packages/markdown/src` (shared by site and admin preview)                                                                                                                                    |
| TeX math rendering (formula → MathML)            | `packages/math/src/index.ts` (`renderTex`, Temml with `trust: false`), injected into the renderer's `math` option                                                                             |
| Code highlighting (fenced code → `hljs-*` spans) | `packages/highlight/src/index.ts` (`highlightCode`, highlight.js core, curated languages), injected into the renderer's `highlight` option; colors are the `--code-*` tokens                  |
| Mermaid diagrams                                 | `packages/diagrams` (strict Mermaid, theme from the paper tokens); site: `apps/web/src/components/Diagrams.astro` only on pages with a diagram; admin: `apps/admin/src/editor/useDiagrams.ts` |
| An audited admin action                          | key in `Blog.Application/Audit/AuditActions.cs`, `.Audited(...)` on the route, a sentence `audit.action.<key>` in both admin dictionaries (`apps/admin/test/labels.test.ts` reads the C#)     |
| A background job the system screen lists         | `Blog.Application/Health/BackgroundJobs.cs` + `system.job.<name>` in both admin dictionaries; the worker passes `JobName` (`PeriodicWorker`)                                                  |
| Colors, fonts, spacing                           | `packages/tokens/src/tokens.css` (+ `prose.css` for post bodies)                                                                                                                              |
| Caching, headers, routing of public URLs         | `infra/caddy/Caddyfile`                                                                                                                                                                       |

## Contracts between apps

- JSON is camelCase; enums are camelCase strings (`JsonStringEnumConverter`).
- `/api/admin/*`: admin only (cookie `__Host-admin`, `X-Requested-With: blog-admin` on mutations). Errors are
  ProblemDetails with `title`, `detail` in the request language and a stable `code` (the message key).
- `/api/internal/*`: builder only (Bearer `Builder:Token`/`BUILDER_TOKEN`, ≥ 32 chars). Returns published posts,
  settings, media index and hero items for the build.
- DTO shapes are defined by the API (`Blog.Application/<Area>/<Area>Dtos.cs`) and mirrored by the admin
  (`api/types.ts`) and the site (`lib/*.ts` interfaces); media and video DTOs are summarized in skill `media-pipeline`.
  Changing a DTO means changing all three in the same task.

## Single sources of truth (do not duplicate)

| Fact                                                 | Owner                                                                                                                                                                                    | Mirrors guarded by                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Languages `es` (default) / `en`                      | `Blog.Domain/Language.cs`, `apps/web/src/lib/i18n.ts`, `apps/admin/src/languages.ts`                                                                                                     | one definition per app, nothing generic                                                                                                   |
| Validation limits                                    | C# domain constants                                                                                                                                                                      | `apps/admin/src/limits.ts` + `apps/admin/test/limits.test.ts` (reads the C#)                                                              |
| Public URLs                                          | `paths` in `apps/web/src/lib/i18n.ts`                                                                                                                                                    | pages never build URLs by hand                                                                                                            |
| Site URL                                             | Astro `site` (`apps/web/src/lib/site.ts`)                                                                                                                                                | —                                                                                                                                         |
| Markdown block boundaries                            | `renderMarkdown(...).blockStarts` (or `blockStartLines()`) from `@blog/markdown`                                                                                                         | the admin outline (and the scroll sync's fallback) read it from the single preview render (a copied regex drifted in 3 cases)             |
| Split-view scroll anchors (blocks + every list item) | `renderMarkdown(...).anchorLines` from `@blog/markdown`                                                                                                                                  | the admin scroll sync pairs it with the preview's top-level elements and `li`s (`apps/admin/test/editor-scroll.test.ts`)                  |
| Body render options                                  | `postBodyOptions(lang)` (`packages/math/src/index.ts`) = `POST_BODY_RENDER_OPTIONS` (`packages/markdown/src/presets.ts`) + the TeX renderer + the code highlighter + the post's language | the site build and the admin preview (`apps/admin/src/editor/preview.ts`) both call it; `packages/math/test/math.test.ts` pins the wiring |
| Editor actions                                       | `apps/admin/src/editor/actions.ts`                                                                                                                                                       | toolbar, palette, shortcuts and help read the same list                                                                                   |
| Design tokens                                        | `packages/tokens/src/tokens.css`                                                                                                                                                         | `apps/web/test/contrast.test.ts`; the profile SVGs read the same file (`tooling/profile/src/theme.ts`)                                    |
| Dev file watching                                    | `tooling/dev-watch.ts`                                                                                                                                                                   | used by both Vite configs                                                                                                                 |
| Agent skills                                         | `.agents/skills/`                                                                                                                                                                        | `node tooling/agents/sync.ts --check`                                                                                                     |
| How a change is verified                             | `.github/workflows/ci.yml` (jobs node, dotnet, infra, images, security)                                                                                                                  | README "How to verify" lists the same commands                                                                                            |
| Base images and their versions                       | the Dockerfiles (pinned by digest)                                                                                                                                                       | CI reads Node and Caddy from them; `infra/test/compose.test.ts`                                                                           |

## CI and dependency updates

`.github/workflows/ci.yml` runs on every push and pull request to `master`, read-only except the images job, with every
action pinned by SHA: **node** (typecheck, `pnpm test`, admin build, `agents:check`), **dotnet** (`-warnaserror` build and
all tests in the API dev image, real ffmpeg), **infra** (`docker compose config -q` for the three stacks, `caddy validate`),
**images** (builds the three production images from the VPS compose, scans them with Trivy and, on `master`, publishes
them to GHCR as `blog-<service>:sha-<commit>`) and **security**
(gitleaks over the full history, `pnpm audit --prod`, vulnerable NuGet packages). `.github/workflows/profile.yml` only
refreshes the profile images. `.github/dependabot.yml` proposes npm, NuGet, Docker, compose and actions updates weekly
(grouped, 7-day cooldown; Node majors and forbidden licenses ignored).
A red CI is a failed task, not a flaky one: reproduce it locally with the README commands.

## Delivery (build once, deploy many)

`master` is protected: changes arrive only through pull requests with every CI check green. The images CI publishes for
a commit are the only thing that runs on the VPS: `.github/workflows/deploy.yml` deploys them through Dokploy's API
(environment variable `IMAGE_TAG=sha-<commit>`, `infra/compose.dokploy.yml` resets `build:` to those images). A green
CI on `master` deploys staging; a `v*` tag deploys production with the same images; a manual run with an older tag is
the rollback. Dokploy's Auto Deploy stays off. Never add a build step to the VPS path or a second way to deploy:
change the workflow and `docs/release-guide.md` together.

## Checklist

- [ ] New public behavior is computed at build time; no runtime fetch from the public site.
- [ ] New data reaches the site through an `/api/internal/*` endpoint read with `getInternal` + `oncePerBuild`.
- [ ] Content changes that affect public pages call `ISiteBuildTrigger.RequestBuildAsync`.
- [ ] Any fact you need already has an owner in the table above; reuse it instead of re-declaring it.
- [ ] DTO changes are applied in API, admin types and web lib types together.
- [ ] A new check, app or image is wired into CI (`ci.yml`) and the README "How to verify" in the same commit.

## Anti-patterns seen here

- Copying a constant or regex into another app "just for the UI" (limits, block regexes, `IMAGE_TYPES`): they drift.
- Endpoint modules registering routes of other areas (`PostEndpoints` once mapped foreign routes; fixed in `c299d78`).
- Caching API responses per process in `astro dev` (froze admin edits until restart; `oncePerBuild` fixed it, `b68768e`).
