# Security policy

## Reporting a vulnerability

If you believe you have found a security vulnerability in this repository, please report it privately — do not open a
public issue.

Send an email to **alanshalem@gmail.com** with:

- a description of the vulnerability and the impact;
- the affected component or URL path, and the version/commit if you know it;
- steps to reproduce (or a proof of concept if you have one);
- any suggested fix.

What to expect:

- an acknowledgement within a few days (this is a personal project, not a full-time security team);
- the report is treated as confidential until a fix is released;
- credit in the release notes if you want it (tell me the name or handle to credit).

Please give a reasonable window to fix and release before disclosing publicly. Do not exploit the issue, exfiltrate
data, or access data that is not yours.

## In scope

- The code and configuration in this repository: the .NET API (`apps/api`), the Astro site (`apps/web`), the admin SPA
  (`apps/admin`), the builder (`apps/builder`), the shared packages (`packages/*`) and the infrastructure files
  (`infra/`, `.github/workflows/`).
- Authentication and sessions (admin cookie, CSRF, rate limiting), upload processing (images and videos), the
  Markdown/TeX renderers, the `/api/internal` builder contract, and the Caddy/Traefik proxy gate.

## Out of scope

- The live VPS and its contents (databases, media, environment values): do not test against production or staging.
- Third-party services and dependencies (GitHub, Dokploy, upstream images and NuGet/npm packages) — report those to
  their own maintainers.
- Social engineering, phishing, and denial of service against the hosting provider.
- Missing security headers or hardening not currently claimed in the documentation, unless it enables a concrete
  exploit.

## What is already enforced

The implemented controls are documented in [README.md](README.md) "Security (what is implemented)" and summarized in
the `security-audit` skill: `__Host-admin` session cookie with epoch invalidation, PBKDF2-SHA256 password hashes,
CSRF header on admin mutations, per-IP login rate limit on the real visitor IP, magic-byte upload validation (SVG
rasterized, never served), no raw HTML in Markdown, Temml with `trust: false`, `/api/internal` behind a Bearer token
and blocked from outside, and hardened containers (pinned digests, dropped capabilities, read-only filesystems,
non-root users). CI runs gitleaks over the full history, dependency audits, and a Trivy scan of the production images.
A weekly OWASP ZAP baseline scan of staging (`.github/workflows/zap.yml`, every Sunday at 06:00 UTC) fails only on new
findings of Medium risk or higher that are not accepted in `.zap/rules.tsv`, and keeps the HTML/JSON reports as 14-day
artifacts.

Also enforced: every admin mutation and login is recorded in an append-only audit log, in the same transaction as the change,
with passwords, tokens and keys masked; and the read counter (`POST /api/reads`, the only public mutation) stores one number
per post and day, nothing about the reader, is rate limited and ignores bots and visitors who ask not to be tracked
([ARCHITECTURE.md](ARCHITECTURE.md#reads-per-post-counting-without-tracking)).

A report that matches one of those documented controls and has no additional impact is a duplicate, not a new finding.
