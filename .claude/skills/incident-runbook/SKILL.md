---
name: incident-runbook
description: "What to do when something is down: detect through the external uptime checks, triage from your machine (curl status codes) and the VPS (docker ps, logs, Dokploy Deployments), map symptoms to causes with the failure tables, roll back code with the previous tag and data with restore.sh, and close with a post-incident note. Use when a production or staging site, API, build, backup or certificate is failing."
---

# Incident runbook

## Detect

Every production surface has an external check that emails on failure (there is no in-app monitoring, so the check is
the alarm):

- `https://<domain>/` — the static site (what visitors see);
- `https://<domain>/api/health/ready` — the API and the database (the admin);
- the TLS certificate expiration (Traefik renews on its own; the alert tells you if renewal failed).

Staging is behind basic auth: a check there needs the credentials, or watch production only. Disk, RAM and CPU alerts
come from the provider or Dokploy monitoring; the cron backup log (`/var/log/alanshalem-<env>-backup.log`) should end
without errors.

## Triage

1. **Is it the code or the data?** A deploy changed the site → roll back code first (previous tag). A migration or an
   action damaged posts/settings/media → restore the backup. Most incidents are one of the two.
2. **From your machine**, confirm what is down and how it answers:

   ```bash
   curl -sI https://alanshalem.com/ | head -1                 # 302 to /es/ or /en/
   curl -s -o /dev/null -w '%{http_code}\n' https://alanshalem.com/es/
   curl -s -o /dev/null -w '%{http_code}\n' https://alanshalem.com/api/health/ready
   ```

3. **On the VPS**, see which container is unhealthy and why:

   ```bash
   ssh vps
   docker ps --format '{{.Names}} {{.Status}} {{.Image}}'
   docker logs --since 10m <appName>-api-1        # or -caddy-1, -builder-1
   docker logs --since 10m dokploy-traefik 2>&1 | grep -i error
   ```

4. **In Dokploy**, the service's **Deployments** tab shows whether a deploy failed and its log; the **Logs** tab has
   the container logs. A failed deploy ends with `container <appName>-<service>-1 is unhealthy` (or `exited`).

## The failure tables

`docs/release-guide.md` "If it fails" covers the deploy flow (no staging deploy, "superseded", a tag refused, a
Dokploy 401/403, a missing `IMAGE_TAG`, a stuck deploy, a failing smoke test). `docs/vps-guide.md` "If it fails"
covers the VPS itself (Compose file not found, 403 on everything, 404 after a deploy, bad staging auth, cert not
issued, wrong client IP, mangled admin hash). Look the symptom up there before improvising.

The most common causes, in short:

| Symptom                               | Cause                                                          | Fix                                               |
| ------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------- |
| Every page answers 403                | proxy-secret middleware missing or differs from `PROXY_SECRET` | re-add the chip / fix the secret, Deploy          |
| 404 from Traefik right after a deploy | Caddy is not healthy (e.g. `SITE_ENV` typo)                    | `Logs` → `caddy`, fix the Environment tab, Deploy |
| Production not 200 after a release    | the API did not start (migration, env value)                   | `Logs` → `api`, roll back the tag, fix forward    |
| Site fine, admin broken               | the API is down (static site never depends on it)              | check `/api/health/ready` and the API logs        |

## Roll back

- **Code** (the release broke the site, data is fine): deploy the previous tag — its images are still in GHCR:

  ```bash
  gh workflow run deploy.yml -f environment=production -f ref=<previous tag>
  ```

- **Data** (a migration or action damaged posts/settings/media): after the code rollback, restore the backup taken
  before the release (`docs/README.md` "Rollback"). The dry run changes nothing:

  ```bash
  BACKUP_DIR=/var/backups/alanshalem-production sh /etc/dokploy/compose/<appName>/code/infra/restore.sh \
    /var/backups/alanshalem-production/daily/<UTC>          # dry run
  # add --apply to actually restore; it saves the pre-restore state and logs the admin out
  ```

Fix forward on `master` and release a new tag; never patch on the tag.

## After the incident

- Confirm the public checks are green again (`docs/release-guide.md` "Verify production").
- Write down what broke, the trigger, the fix and how long the outage lasted. Update the failure table or the runbook
  if a symptom was missing, and add a test if a regression could have caught it.
- If a secret was exposed, rotate it (Dokploy key, `PROXY_SECRET`, `BUILDER_TOKEN`, admin password) and revoke the old
  one.

## Checklist

- [ ] The alarm was confirmed with `curl` (status code and the expected response).
- [ ] Code vs data identified; code rolled back with the previous tag, data with `restore.sh`.
- [ ] The fix went forward on `master` with a test; nothing was patched on a tag.
- [ ] Production verified green afterwards; the incident and the fix are written down.
- [ ] Exposed secrets rotated; the failure table updated if a symptom was new.

## Anti-patterns seen here

- "Fixing" a release by hand-editing files on the VPS (the next deploy re-clones and replaces them).
- Restoring data before rolling back code, so the old code immediately re-breaks the restored data.
- Deleting a tag to "roll back" instead of deploying the previous tag.
- Treating a red CI run as a flake instead of reproducing it locally with the README commands.
