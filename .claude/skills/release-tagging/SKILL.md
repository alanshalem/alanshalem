---
name: release-tagging
description: "How releases are tagged in this repo: the CalVer tags used today (vYYYY.MM.DD[.N], matched by the v* deploy workflow), the planned move to Semantic Versioning starting at v1.0.0 when the owner decides, and the five steps of the SemVer release flow (compute the bump from Conventional Commits, update changelogs and versions, validate local CI, create the annotated tag, publish the GitHub Release after staging). Use when tagging a release, deciding the next version, regenerating the changelog, or preparing a GitHub Release."
---

# Release tagging

## Where tags stand today

- Production releases are tagged with **CalVer**: `vYYYY.MM.DD[.N]` (`v2026.11.27`, `v2026.11.29`, `v2026.12.01`,
  `v2026.12.04`). A second release on the same day is `v2026.12.04.2`, then `.3`, and so on.
- `.github/workflows/deploy.yml` deploys **production on any `v*` tag** and staging after a green CI on `master`
  (build once, promote by tag). The tag's commit is what runs; tags are never moved or reused.
- **The plan is SemVer from `v1.0.0`** (owner decision pending). The `v*` pattern keeps working, so switching does not
  touch the deploy workflow. The existing CalVer tags stay: never delete, move or reuse a tag. When the owner decides,
  the first SemVer tag is `v1.0.0`; do not pick it before that decision.

The everyday flow (merge → staging → tag → production) is `docs/release-guide.md`; the first deploy and one-time setup
are `docs/vps-guide.md`. This skill adds the versioning rules on top of those runbooks.

## The five steps (SemVer)

Apply these once the owner has chosen SemVer. Until then, keep tagging CalVer (`docs/release-guide.md` "Release to
production") and use this list only as the plan.

1. **Compute the next bump** from the Conventional Commits since the last tag:

   ```bash
   git fetch origin --tags
   git log "$(git describe --tags --abbrev=0)"..HEAD --format='%s'
   ```

   - a `feat` since the last tag → **minor** (and a `feat` marked `!` or `BREAKING CHANGE:` in its body → **major**);
   - only `fix`, `perf`, `docs`, `refactor`, `chore`, `ci`, `build` → **patch**;
   - no commits since the last tag → nothing to release.

2. **Update the changelog and versions.** Regenerate `docs/CHANGELOG.md` from the commits and tags with
   `pnpm changelog` (Keep a Changelog style, grouped per tag), review it, and move the released entries under the new
   tag. There is no version constant in code to bump (the images are tagged by commit SHA, not by release).

3. **Validate the local CI** before anything is tagged:

   ```bash
   pnpm ci:local
   ```

   A red job is a stop, not a warning. At minimum the jobs this release touched must be green, and a behavior change
   came with a failing test first.

4. **Create the annotated tag** on the commit that ran green CI and that staging already deployed (never the head of
   `master` unless it is that commit; a `[skip ci]` commit such as the profile bot has no green CI and must not be
   tagged):

   ```bash
   git tag -a v1.0.0 <green-commit-sha> -m "v1.0.0"
   git push origin v1.0.0
   ```

   Pushing the tag starts the production deploy by itself (`.github/workflows/deploy.yml`). Watch it until green:

   ```bash
   gh run watch "$(gh run list --workflow deploy.yml --event push --json databaseId,displayTitle \
     -q "[.[] | select(.displayTitle == \"Deploy v1.0.0 to production\")][0].databaseId")"
   ```

5. **Publish the GitHub Release** after the production deploy is green (a tag that deployed is the moment to announce
   it, never before). Use the changelog section of that tag as the notes:

   ```bash
   gh release create v1.0.0 --title "v1.0.0" --notes-from-tag
   ```

   The deploy workflow has already shipped the images; the Release is the human-facing record and release notes, not
   the deploy itself.

## The CalVer flow (what to do today)

Until SemVer is chosen, a production release is a date tag (`docs/release-guide.md` "Release to production"):

1. Find the latest commit with a green CI run on `master` that staging already runs:
   `sha=$(gh run list --workflow CI --branch master --status success --limit 1 --json headSha -q '.[0].headSha')`.
2. Back up production before the release (`backup.sh` in the production `infra/`).
3. `git tag v$(date +%Y.%m.%d) "$sha"` and `git push origin v$(date +%Y.%m.%d)`; a second same-day release is `.2`.
4. Watch the `Deploy v… to production` run; verify with the checks of `docs/release-guide.md` "Verify production".
5. Regenerate `docs/CHANGELOG.md` with `pnpm changelog` and commit it, so the release is documented.

## Rules

- Tags are **never moved, deleted or reused**; a new release is a new tag. `git tag -d` and `git push origin :v…`
  are not a rollback — deploying the previous tag is (`docs/release-guide.md` "Rollback").
- The tag chooses what production runs; a merge after the tag changes nothing. A tag on a commit with no green CI run
  (a `[skip ci]` profile commit) is refused by the workflow before Dokploy is touched.
- Only the owner decides to tag, switch to SemVer, or publish a Release. Never tag, push or release without that
  decision.
- Annotated tags only (`-a`), so the tag carries a message, its author and its date.
- The changelog is generated, never hand-written: change `scripts/generate-changelog.ts` if the output is wrong, then
  rerun `pnpm changelog`.

## Checklist

- [ ] The bump follows the commits since the last tag (`feat` → minor, breaking → major, else patch).
- [ ] `pnpm changelog` regenerated `docs/CHANGELOG.md`; the release has a section under its tag.
- [ ] `pnpm ci:local` green before tagging; the tag points at a commit with a green CI run that staging ran.
- [ ] Tag created with `git tag -a`, pushed, and the production Deploy run watched to green.
- [ ] GitHub Release published after the deploy, with the changelog section as notes.
- [ ] No existing tag was moved, deleted or reused.

## Anti-patterns seen here

- Tagging the latest commit of `master` instead of the commit staging actually runs (they can differ).
- Tagging a `[skip ci]` profile-bot commit, which has no images and is refused by the deploy workflow (`L21` in the
  ecosystem plan: the first tag landed on one and had to be retagged).
- Creating a lightweight tag or reusing a date tag for a second same-day release instead of a new `.2` tag.
