---
name: dokploy-traefik
description: "How Dokploy + Traefik run the blog on the VPS and the gotchas learned from the client-VPS migration: Traefik middlewares and domains, deploy through Dokploy's REST API, the compose.dokploy.yml proxy gate, TLS passthrough with PROXY protocol, on-demand TLS over TLS-ALPN-01, and the firewall/network fixes that bit a real cutover. Use when configuring Dokploy services, Traefik dynamic files, domains or middleware, or debugging why a Dokploy deploy or a proxied site is down."
---

# Dokploy and Traefik

## The model

Traefik owns 80/443 and the Let's Encrypt certificates; each app's Caddy listens on `:80` inside the shared overlay
`dokploy-network` and publishes no port. Traefik forwards plain HTTP and adds an `X-Proxy-Secret` header; the app's
Caddy answers 403 to any request without the right value, so another container on the shared network cannot skip the
staging basic auth or forge the visitor IP. The blog's side is `infra/compose.dokploy.yml` and the proxy gate in
`infra/caddy/Caddyfile`; the step-by-step setup is `docs/vps-guide.md`.

## Middlewares and domains

- **Proxy secret** (`<app>-proxy-secret.yml`): Traefik adds `X-Proxy-Secret` per environment
  (`<app>-production-proxy-secret`, `<app>-staging-proxy-secret`). It lives in Traefik's dynamic file and in the
  service's Environment tab, never in git.
- **Staging basic auth** (`<app>-staging-auth.yml`): `basicAuth` with `removeHeader: true`, the `staging` user's bcrypt
  hash. In Traefik, not Caddy, so the password is checked before anything reaches the app.
- **www redirect** (`<app>-www.yml`): a `redirectRegex` to the apex from a `noop@internal` service. Regexes go in
  **single quotes** — in double quotes `\.` is an invalid YAML escape, Traefik fails to read the whole file provider,
  and every `@file` middleware disappears at once (every site answers 403/404).
- **Domains** are attached to the Compose service (`caddy`, port 80) with middlewares as **chips**, not typed text.
  Text that is not turned into a chip is not saved; a domain with an empty middleware list makes Caddy answer 403.
- Traefik dynamic files are created over SSH first (the panel can only edit existing files), then edited in the panel
  so secrets never appear in a shell command.

## Deploy through the REST API

The GitHub deploy workflow drives Dokploy through its REST API (`/api/<router>.<procedure>`), with a better-auth
session or API key, rather than pressing Deploy in the panel:

- read a service: `GET /api/compose.one?composeId=<composeId>`;
- start a deploy: `POST /api/compose.deploy` with the JSON body;
- set service variables: the service's Environment tab / `compose.update`;
- set environment-level variables: `PATCH /api/environments/:id` (used to set `IMAGE_TAG`, Local env vars, etc.);
- `Auto Deploy` stays off: deploys come from GitHub, not from Dokploy's webhook (the workflow keeps it off).

The API key lives in Dokploy (Settings → API/CLI Keys) and in the GitHub environment secret `DOKPLOY_API_KEY`. Rate
limits can be disabled per key.

## Gotchas that bit a real cutover (client VPS)

- **Dokploy wrote `routers: {}`** into `dynamic/dokploy.yml`, which broke the whole file provider; the line was removed
  (the original saved) and the file provider came back.
- **`ufw` INPUT DROP blocked containers from reaching the host nginx** after the move into Dokploy: the host proxy
  port had to be allowed from `172.16.0.0/12` and `10.0.0.0/8` (the overlay and bridge ranges).
- **nginx `real_ip` trusts `172.16.0.0/12` and `10.0.0.0/8`**, not `172.17.0.0/16` — trusting the wrong range made the
  app see a proxy address instead of the visitor.
- **`net.ipv4.ip_nonlocal_bind=1`** so nginx can bind `172.17.0.1` at boot, before `docker0` exists.
- **The edge Caddy sits on `dokploy-network` only** and reaches the host through `docker_gwbridge`.
- **TLS passthrough:** a TCP `HostSNI(*)` router at priority 1 with PROXY protocol v2 preserves the visitor IP; the
  HTTP `PathPrefix(/)` catch-all keeps the redirect and the IP via `X-Forwarded-For` + `trusted_proxies`. Routers at
  priority 100 win over the catch-alls.
- **On-demand TLS works only over TLS-ALPN-01**, not HTTP-01: Traefik's acme-http router owns
  `/.well-known/acme-challenge/`. (This matters for Caddy's `on_demand_tls` on the client VPS.)
- **Raw-compose `${VAR}` reads the compose `env` field (`compose.update`), not `environment.update`** — a variable set
  in the wrong place looks set and is not read.
- **`api.insecure` must not be published**: the Traefik dashboard is reached through the panel domain, never on :8080
  from outside.
- The panel domain gets a Traefik Let's Encrypt certificate; http→https is a 301, and the Traefik-terminated router
  wins over the `HostSNI(*)` catch-all.

## When a deploy or a site is down

- `Dokploy → the environment → the service → Deployments` keeps the log of each deploy; `Logs` keeps the containers'
  logs. A failed deploy ends with `container <appName>-<service>-1 is unhealthy`.
- `docker logs --since 10m dokploy-traefik 2>&1 | grep -i error` shows a Traefik dynamic-file parse error.
- Every page answering 403 = the proxy-secret middleware is missing or differs from `PROXY_SECRET`; 404 right after a
  deploy = Caddy is not healthy yet, so Traefik has no route.
- The full failure table is `docs/release-guide.md` "If it fails" and `docs/vps-guide.md` "If it fails".

## Checklist

- [ ] Middlewares are chips on the domain, regexes single-quoted, secrets only in Bitwarden + the panel.
- [ ] The deploy goes through the API (or the GitHub workflow), Auto Deploy off, `IMAGE_TAG` set.
- [ ] Traefik dynamic files parse (`grep -i error` in `dokploy-traefik` logs shows nothing).
- [ ] The proxy gate holds: a request straight to `caddy` on `dokploy-network` answers 403.
- [ ] The API logs the visitor's real IP, not `10.…` or `172.…`.

## Anti-patterns seen here

- A double-quoted regex in a Traefik file taking down every `@file` middleware on the VPS at once.
- Middleware typed as text instead of a chip (not saved), leaving the domain with no proxy secret.
- Setting a raw-compose variable in `environment.update` and wondering why the stack does not read it.
- Publishing the Traefik `api.insecure` port, or leaving Auto Deploy on so the webhook races the workflow.
