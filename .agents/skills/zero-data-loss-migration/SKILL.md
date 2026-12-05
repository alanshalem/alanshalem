---
name: zero-data-loss-migration
description: "The zero-data-loss protocol for moving a running system into Docker/Dokploy: inventory first, full verified backups (database dumps, volumes, env files, .NET DataProtection keys), a restore test into an ephemeral database with row counts and checksums, an encrypted off-site copy, a written RPO/RTO, a maintenance window, and a rollback plan that keeps the old stack stopped for at least 14 days. Use before any migration, Dokploy install, database move or deploy-script replacement where production data exists."
---

# Zero-data-loss migration

A migration is only done when the old data is provably safe to restore. The rule is absolute: **no record, upload or
volume of a production system may be lost, overwritten or corrupted** while it moves to Docker/Dokploy. This applies to
the blog, Ting and wearemaking, and especially to the client systems (CKing, CKinsight, Tiendafy) and Quantify.

## The order that keeps you safe

1. **Inventory first.** No inventory, no plan. On the server, document the current state before touching anything:
   `docker ps -a`, `docker volume ls`, `docker network ls`, which host proxy serves the domains (nginx, Caddy,
   Traefik), open ports and the provider firewall and `ufw`, crons and certificates, the Postgres major version, the
   size of each database and the free disk.
2. **Full, verified backups**, before any change:
   - database dumps: `pg_dump -Fc` per database plus `pg_dumpall --globals-only` for roles;
   - volumes and uploads (`tar`, with a checksum);
   - the current `.env` files;
   - the .NET **DataProtection keys** (without them sessions and protected data are invalidated);
   - `cking`/`ckinsight`'s `/respaldos`.
     Keep a copy on the server in a safe path outside the deploy directories, one downloaded locally, and one off-site.
3. **Verify the dumps** before stopping or migrating anything: `pg_restore --list` reads them back, and a SHA-256 is
   recorded for every file.
4. **Restore test.** Restore each dump into an ephemeral Postgres of the **same major version** and compare, per
   table: row counts, checksums of critical tables (`md5(string_agg(...))`), the last id and last date, and the state
   of `__EFMigrationsHistory`.
5. **Migrate** the databases into Docker/Dokploy-managed persistent volumes, restore the backups and confirm the data
   matches 100% **before** retiring the old instances and deleting the obsolete `deploy.sh` scripts.
6. **Rollback stays possible.** The old stack is left **stopped, not deleted**, for at least 14 days, with a procedure
   to go back in under 10 minutes.

## Protocol details that prevent the classic losses

- **Postgres major version change:** always dump/restore; never copy the data directory across major versions.
- **Off-site and encrypted:** the extra copy goes out with restic or `age` to Cloudflare R2 or Backblaze B2, never in
  plain text.
- **Maintenance window:** agreed with the client, outside business hours, with the service read-only or stopped during
  the final dump so no write lands between the backup and the cutover.
- **RPO/RTO written down:** how much data may be lost at most (target 0) and how long the outage may last.
- **Files:** uploads and volumes copied with `tar` plus a checksum; permissions and ownership verified after restore
  (`1000:1000`, non-root user).
- **Cutover:** DNS TTL lowered to 300 s a day before; while the proxy changes, two instances must never write to the
  same database.

## What this repo uses

The blog stores SQLite (not Postgres) and media in named volumes, so the same protocol reduces to `infra/backup.sh`
and `infra/restore.sh`:

- `backup.sh` asks the API for a **consistent** SQLite copy while it keeps serving (a raw volume copy could capture a
  half-written database), keeps 7 daily + 4 weekly snapshots, and uploads to an rclone `crypt` remote (it refuses an
  unencrypted remote unless `BACKUP_ALLOW_PLAINTEXT=1`).
- Before a release, back up production: `BACKUP_DIR=/var/backups/alanshalem-production BACKUP_RCLONE_REMOTE=secret:alanshalem-production sh backup.sh`.
- **Restore test** with the dry run first (`sh restore.sh <snapshot>` changes nothing and checks the snapshot), then
  `--apply`. Every restore saves the pre-restore state and logs the admin out (`docs/README.md` "Backups" and
  "Rollback").
- `restore.sh --apply` is the data rollback; the code rollback is the Deploy workflow with the previous tag.

## Checklist

- [ ] Inventory written before any change (containers, volumes, networks, proxy, ports, crons, certs, PG version).
- [ ] Full backups exist on the server, locally and off-site (encrypted), each with a SHA-256.
- [ ] Dumps verified (`pg_restore --list`) and a restore test passed with matching row counts and checksums.
- [ ] RPO/RTO written; a maintenance window is agreed; the service is read-only or stopped for the final dump.
- [ ] Data matches 100% before the old instances are retired; the old stack stays stopped ≥ 14 days.
- [ ] The rollback procedure is written and takes under 10 minutes.

## Anti-patterns seen here

- Copying a Postgres data directory across major versions instead of dump/restore.
- Deleting the old stack right after cutover (the rollback window is the insurance).
- Restoring into a different Postgres major version, which fails or corrupts silently.
- Trusting a raw volume copy of a database that is being written (use the consistent dump, not the directory).
