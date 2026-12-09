# Changelog

All notable changes to this project will be documented in this file. It is generated from the Conventional
Commits and tags by `pnpm changelog` (`scripts/generate-changelog.ts`); do not edit it by hand.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Production releases are tagged with
[SemVer](https://semver.org/) `vX.Y.Z` since `v1.0.0` (cut 2026-12-06); the older CalVer tags `vYYYY.MM.DD[.N]`
stay as history.

## [Unreleased]

No unreleased changes.

## [v2026.11.27] - 2026-11-27

### Added

- Add self-hosted TeX Gyre Pagella fonts (latin subset, woff2)
- Add post cover, site settings and EF Core migrations
- Editorial redesign, site settings page and post cover field
- Editorial redesign with covers, generative fallback and site settings
- Hero photo gallery with multi-file upload
- Rotate hero photos per visit and serve responsive AVIF/WebP images
- Optimize every upload with NetVips and add hero photo gallery
- Play hero videos in the per-visit rotation
- Upload hero videos with size guidance and processing status
- Process hero videos with ffmpeg and enforce the hero size rule
- Trim and fade editor for hero videos before upload
- Trim, fade and bitrate-capped encoding for hero videos
- Manage Spanish/English versions of posts and localized settings
- Serve the site under /es/ and /en/ with translated slugs
- Spanish/English post versions and localized settings and hero texts
- Redirect / to /es/ or /en/ by the browser's preferred language
- Footnotes, callouts, figures and smart typography
- Post revision history and scheduled publishing
- Bilingual admin UI (es/en) — i18n core, pages, posts and settings
- Bilingual hero gallery, video editor and size guidance
- Editor writing tools — views, synced scroll, paste, find/replace, palette
- Accessible play/pause control for the hero video
- Editor helpers — counter, outline, linter, autosave, share preview, side-by-side
- Localized API error messages (es/en) with stable codes
- Durable site rebuild requests
- Send the UI language to the API (Accept-Language)
- Revision history and scheduled publishing UI
- ES|EN at the right on desktop; 404 page in the URL's language
- Self-hosted SVG generator for the GitHub profile
- Hero gallery as a thumbnail grid with a side panel
- CSP for the public site, robots.txt from SITE_URL, single site settings source
- Readiness endpoint, healthcheck and backup CLI modes
- Logout invalidates every session cookie; login hardening
- Deploy behind Dokploy's Traefik, staging noindex, trusted proxy chain

### Changed

- Import blog v0.1 with first local boot fixes
- Ffmpeg in the API image, video-ready compose and Caddy
- Guard the Caddy /api/internal block and media/admin headers
- Docker dev environment and local production copy; fix broken prod images
- Caddy caching, security headers on errors, faster health, robust builds
- Each endpoint module maps only its routes; rebuild review follow-ups
- Single sources for validation limits, block boundaries and site URL
- The site name and the hero credit are single values in both languages
- AGENTS.md and 12 Agent Skills with a sync/validate tool
- GitHub profile README, project README in .github/, MIT license
- Role 'Engineer from Argentina', shorter bio and no footer note; add @types/node to the root
- One Markdown render per update; pasted images as blocks
- Skills follow the site CSP, API-only settings and single tokens source
- Production hardening, healthchecks, capped logs and backups
- CI pipeline, Dependabot and an operations runbook
- A rollback that cannot stop the API never swaps the database
- Add unescapeHtml and tighten package and tooling principles
- Single source for hero size warnings, shared error text, pure post form
- One body render for reading time and move page logic to lib
- Init-permissions service, port guards and one builder token
- Rebase and retry the profile push; pin runner and Node
- Localize hero warnings per request; session-epoch port; single builder options binding
- English comments, script output and test names
- English comments and test names, no feature-log references
- Tokens.css is the only design-token source
- English comments in the CI workflow and Dependabot
- English output, comments and tests
- English comments and test names in the profile generator and tooling
- English comments, build errors, test names and element ids; reuse unescapeHtml
- English README, design system, agent guide and skills
- English comments in the editor and hero modules
- English comments and dev errors; reuse unescapeHtml in the share preview
- English test names and comments; pin single-pass alt decoding
- English comments and developer messages in Domain and Application
- English comments, logs and migration notes in Infrastructure
- English CLI output, logs and test comments
- English .trivyignore and a guard that infra and CI files stay English
- Target .NET 11 and update NuGet packages
- Update npm packages (TypeScript 7, Vite 8.4)
- .NET 11 API conventions; pending model changes and EF Core 11 migration names
- Pin the Caddy admin port as never published without counting digits
- Refactor code structure for improved readability and maintainability
- Release guide from staging to production
- Bump busybox from 1.36.1 to 1.38.0 in /infra (#2)
- Bump the actions group across 1 directory with 2 updates (#1)
- Protected master — Dependabot auto-merge and a deploy key for the profile bot (#8)
- Publish the scanned images to GHCR on every master commit (#9)
- Deploy the published images — staging after green CI, production by tag (#10)

### Fixed

- Reject percent-encoded dot segments in /media image paths
- Refetch API data on every render in astro dev
- Address video review findings and add HTTP-level API tests
- Actually block /api/internal at Caddy
- Video trim defaults, poster bounds and edit parsing from review
- Stop dev servers from serving stale modules on Windows
- 'Ver sitio' opens the public site in development
- Never show broken media; serve /media in astro dev
- 'outdated' compares content changes; translation slug fallback
- Readable text over photos, keyboard-reachable code/tables, standard headings
- Admin focus visibility, accessible names, unsaved-changes guard
- Missing admin assets return 404 instead of the SPA index cached for a year
- Mobile menu, nav state, 404, topic counts, readable RSS, + EN chip
- /api/internal 404 is no-store too
- Problem details for every error; localized video errors
- Session revocation fails closed if refreshing the cached epoch fails
- Safe restore with rollback, guarded off-site backups, verified media copies
- A restore never revives a session revoked by logout
- Keep the remote delete cap at twice a normal rotation; pin legacy snapshots
- Restore rollback stops the API before putting the previous copy back
- Move the project README to docs/ so the profile shows the profile README
- A var() cycle in tokens.css fails with a clear error; pin the skip link target
- Require Traefik's proxy secret behind Dokploy, reject unknown SITE_ENV
- Accept CVE-2025-6020 (libpam, node:22 Debian base) until a patched node:22 digest ships
- Fail the Dokploy deploy on a Caddy that cannot start; runbook in first-time order
- /admin without the trailing slash opens the admin
- Serve the unprefixed 404 in the browser's language, not both

## [v2026.11.29] - 2026-11-29

### Added

- TeX formulas in posts (MathML, Pagella Math) and split view sync inside lists (#13)
- Highlighted code, Mermaid diagrams, paste/drop files, TIFF/SVG uploads and builder rebuild on new versions (#14)

### Changed

- Delivery path in the architecture overview and the blog-architecture skill (#11)
- The environment-level IMAGE_TAG step is optional (#12)

## [v2026.12.01] - 2026-12-01

### Changed

- Wearemaking is live on the VPS (service, command, environment, deploys) (#15)
- Record ting and the wearemaking admin as live (#16)
- Move to Node 26 LTS with a pinned corepack (#17)

## [v2026.12.04] - 2026-12-04

### Added

- Serve OpenAPI only in Development and harden the containers (#25)

### Changed

- Refresh the env example (English, SDK 11, only the variables compose reads) (#18)
- Accept OpenSSL CVE-2026-124709 in the Caddy image until caddy:2-alpine ships 3.5.9-r2 (#19)
- Local quality gates (editorconfig, Prettier, ESLint, Husky, commitlint, ci:local, caches, PR template, Dependabot) (#20)
- Bump the docker-images group across 1 directory with 2 updates (#21)
- One-time reformat with Prettier 3.10.2 and dotnet format, and full-repo checks in CI (#22)
- List the reformat squash commit in .git-blame-ignore-revs (#23)
- Run gitleaks with docker run so it scans the history (it scanned 0 commits) (#24)

## [v1.0.0] - 2026-12-06

Same code as `v2026.12.04` (no commits of its own).

## [v1.0.1] - 2026-12-06

### Changed

- Add the restic backup and restore runbook (#26)
- Homogeneous docs, generated changelog and five agent skills (#27)
- Add a weekly ZAP baseline scan of staging (#28)
- Playwright + axe flows, 390/1440 baselines and coverage floors (#29)
- Adopt Semantic Versioning as of v1.0.0 (#30)
- Add the Uptime Kuma monitoring runbook and ops scripts (#31)
- Take the distro security fixes at build time (#32)

## [v1.1.0] - 2026-12-09

### Added

- Admin upgrades: audit log, backups, system, publish status, reads and export (#34)

### Changed

- Extend the CVE-2026-78661 acceptance to 2027-03-31 (#33)

### Fixed

- Upgrade the runtime image packages so glibc carries the security fix (#35)
