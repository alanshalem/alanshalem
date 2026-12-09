# Deployment

How this blog runs on the VPS: environments, environment variables, Docker, Traefik, healthchecks, backups and
rollback. The step-by-step procedures are the linked runbooks — [vps-guide.md](vps-guide.md) (first deploy and
one-time setup) and [release-guide.md](release-guide.md) (everyday flow, release, hotfix, rollback, failures). This
file is the map and the rules behind them.

## Environments

|                 | Staging                                                        | Production                                       |
| --------------- | -------------------------------------------------------------- | ------------------------------------------------ |
| URL             | `https://staging.alanshalem.com` (asks for the `staging` user) | `https://alanshalem.com`                         |
| Dokploy service | `alanshalem` → environment `staging` → `blog`                  | `alanshalem` → environment `production` → `blog` |
| Deploys when    | the CI run of a merge into `master` is green                   | a `v*` tag is pushed                             |
| Runs            | the images of that commit                                      | the images of the tag's commit: what staging ran |
| Data            | its own database, media and session keys                       | the real ones                                    |

Both run on **Dokploy** (VPS `srv2192513`). Nothing is built on the VPS: CI publishes
`ghcr.io/alanshalem/blog-<service>:sha-<commit>` once per commit, staging runs them after a green CI on `master`, and
a `v*` tag promotes the same images to production. Each environment is its own Dokploy Compose service (own project
name, volumes, database, media, session keys and tokens); nothing is shared.

## Topology

Traefik owns 80/443 and the Let's Encrypt certificates. This stack's Caddy listens on `:80` inside the shared overlay
`dokploy-network` and publishes no port. Traefik adds an `X-Proxy-Secret` header to every request it forwards; Caddy
answers 403 to any request without the right value, so another container on the shared network cannot skip the staging
basic auth or forge the visitor IP. The override is `infra/compose.dokploy.yml`; the proxy gate is
`infra/caddy/Caddyfile`. Middlewares, domains and the deploy-by-API flow are the `dokploy-traefik` skill.

## Environment variables

The VPS values live in the service's **Environment tab**; Dokploy writes them to `infra/.env` on every deploy (edit
them in the panel, never on the server — the next deploy replaces that file). Secrets never go to git.

| Variable              | Where                                           | Notes                                                                                                                                |
| --------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `SITE_ADDRESS`        | Environment tab                                 | `:80` behind Traefik; `blog.example.com` on a plain VPS where Caddy does TLS                                                         |
| `SITE_URL`            | Environment tab                                 | `https://` + domain, no trailing slash                                                                                               |
| `SITE_ENV`            | Environment tab                                 | `staging` only; absent means `production`. Any other value stops Caddy (a typo never serves staging as indexable production)         |
| `BUILDER_TOKEN`       | Environment tab (secret)                        | `openssl rand -hex 32`, one per environment; the API requires ≥ 32 chars                                                             |
| `ADMIN_PASSWORD_HASH` | Environment tab (secret)                        | single quotes (it contains `$`); generated with `docker build --tag blog-api apps/api && docker run --rm -it blog-api hash-password` |
| `PROXY_SECRET`        | Environment tab (secret) + Traefik dynamic file | one per environment; Caddy answers 403 without it                                                                                    |
| `COMPOSE_FILE`        | Environment tab                                 | `docker-compose.yml:compose.dokploy.yml`, so VPS `docker compose`/`backup.sh`/`restore.sh` target the right stack                    |
| `IMAGE_TAG`           | Environment tab as `${{environment.IMAGE_TAG}}` | the deploy workflow sets it to `sha-<commit>` before every deploy                                                                    |

`infra/local.env` holds throwaway local-only values bound to 127.0.0.1 (never reuse them on the VPS). The
`.env.example` template is placeholders only; never commit a real `.env`.

## Docker

The production stack is `infra/docker-compose.yml` (api + builder + caddy + `init-permissions`), hardened: pinned base
images by digest, `no-new-privileges`, dropped capabilities, read-only filesystems, non-root API/builder, memory and
CPU caps, capped logs, and healthchecks with a start order that never couples the static site to the API. The Dokploy
override `infra/compose.dokploy.yml` replaces the `build:` of the three services with the published `IMAGE_TAG` images
and takes Caddy off 80/443. The dev stack (`compose.dev.yml`) and the local production copy (`compose.local.yml`) are
for your machine; the Dockerfiles and their rules are the `docker-and-deploy` skill and
`docs/README.md` "Development with Docker".

## Healthchecks

- `api`: `dotnet Blog.Api.dll healthcheck` asks `/api/health/ready` (200 if SQLite answers). `/api/health` only says
  the process is alive; it is the one Caddy uses to take the API out of rotation.
- `builder`: `node src/healthcheck.ts` asks its `GET /health`; it starts once the API is healthy.
- `caddy`: `wget` asks its own admin endpoint (`127.0.0.1:2019`, never published), so `up --wait` fails when Caddy
  refuses its configuration. Caddy waits only for `service_started` of the API, never its health.

Behind Dokploy, Traefik only routes a domain to a healthy Caddy: a Caddy that refuses its configuration leaves the
domain answering 404 from Traefik until a deploy with the fix.

## Backups

`infra/backup.sh` asks the API for a consistent SQLite copy while it keeps serving (a raw volume copy could capture a
half-written database), keeps 7 daily + 4 weekly snapshots in `BACKUP_DIR`, and uploads to an rclone `crypt` remote
(refusing an unencrypted remote unless `BACKUP_ALLOW_PLAINTEXT=1`). One cron line per environment, each with its own
`BACKUP_DIR`. Dokploy's Volume Backups do not replace this. Restore is `infra/restore.sh` (dry run first, then
`--apply`; it saves the pre-restore state and logs the admin out). Details: `docs/README.md` "Backups";
setup: [vps-guide.md](vps-guide.md) Phase 10.

The admin's backup card shows the result: the host's backup script writes `/run/backup-status/blog.json` after each
run (`{"system":"blog","last_backup":{"at":ISO,"ok":bool,"size_bytes":n,"detail":str},"last_offsite":{"at":ISO,"ok":bool}}`,
the same format on every system of the VPS) and `infra/compose.dokploy.yml` mounts that folder into the API **read-only**
(`Backup__StatusFile` changes the path). A missing file is not an error: the card says there is no backup data yet.

Before a release, back up production: it is the only way back for data.

## Publish history

The builder keeps the last 20 builds (when, how long, the release or the error) in `build-history.json` on the `site` volume,
next to the release folders (Caddy serves only `current`, so nothing exposes it). It survives restarts and image updates; deleting the
file only empties the history shown in the admin's "Publicación" screen. Releases and rollback are unchanged.

## Rollback

- **Code** (the release broke the site, data is fine): deploy the previous tag — its images are still in GHCR:
  `gh workflow run deploy.yml -f environment=production -f ref=<previous tag>`.
- **Data** (a migration or an action damaged posts/settings/media): after the code rollback, restore the backup with
  `restore.sh --apply`. There are no down migrations.

Step by step: [release-guide.md](release-guide.md) "Rollback" and [vps-guide.md](vps-guide.md) "Rollback".

## The runbooks

- [vps-guide.md](vps-guide.md) — first deploy and one-time setup, phase by phase (SSH, firewall, panel, DNS, secrets,
  Traefik files, project and environments, compose service, checks, backups), plus the wearemaking and ting
  differences.
- [release-guide.md](release-guide.md) — everyday flow, release to production, verification, hotfix, rollback,
  Dependabot, the failure table and the one-time setup of the deploy workflow.
