---
name: release-tagging
description: "How releases are tagged in this repo: Semantic Versioning vX.Y.Z since v1.0.0 (cut 2026-12-06; the older CalVer vYYYY.MM.DD[.N] tags stay as history), the v* deploy workflow that matches every tag, and the five steps of the SemVer release flow (compute the bump from Conventional Commits, update changelogs and versions, validate local CI, create the annotated tag, publish the GitHub Release after staging). Use when tagging a release, deciding the next version, regenerating the changelog, or preparing a GitHub Release."
---

# Release tagging

## Where tags stand

- Production releases are tagged with **SemVer** `vX.Y.Z` since `v1.0.0` (cut on 2026-12-06; the same code as the last
  CalVer tag `v2026.12.04`). The next bump comes from the Conventional Commits since the last `vX.Y.Z` tag.
- The older **CalVer** tags `vYYYY.MM.DD[.N]` (`v2026.11.27`, `v2026.11.29`, `v2026.12.01`, `v2026.12.04`)
  stay as history: never delete, move or reuse a tag, and cut no new CalVer tags.
- `.github/workflows/deploy.yml` deploys **production on any `v*` tag** and staging after a green CI on `master`
  (build once, promote by tag). The `v*` pattern matches both CalVer and SemVer, so the switch changed nothing in the
  deploy workflow.

The everyday flow (merge → staging → tag → production) is `docs/release-guide.md`; the first deploy and one-time setup
are `docs/vps-guide.md`. This skill adds the versioning rules on top of those runbooks.

## The five steps (SemVer)

Every release from now on follows these steps.

1. **Compute the next bump** from the Conventional Commits since the last tag:

   ```bash
   git fetch origin --tags
   git log "$(git describe --tags --abbrev=0)"..HEAD --format='%s'
   ```

   (`git log v1.0.0..HEAD --format='%s'` works today.) A `feat` since the last tag → **minor** (and a `feat` marked
   `!` or `BREAKING CHANGE:` in its body → **major**); only `fix`, `perf`, `docs`, `refactor`, `chore`, `ci`,
   `build` → **patch**; no commits since the last tag → nothing to release.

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
   git tag -a <next-tag> <green-commit-sha> -m "<next-tag>"
   git push origin <next-tag>
   ```

   Pushing the tag starts the production deploy by itself (`.github/workflows/deploy.yml`). Watch it until green:

   ```bash
   gh run watch "$(gh run list --workflow deploy.yml --event push --json databaseId,displayTitle \
     -q "[.[] | select(.displayTitle == \"Deploy <next-tag> to production\")][0].databaseId")"
   ```

5. **Publish the GitHub Release** after the production deploy is green (a tag that deployed is the moment to announce
   it, never before). Use the changelog section of that tag as the notes:

   ```bash
   gh release create <next-tag> --title "<next-tag>" --notes-from-tag
   ```

   The deploy workflow has already shipped the images; the Release is the human-facing record and release notes, not
   the deploy itself.

## The CalVer history

Before SemVer, production releases were date tags. `v1.0.0` is the same code as the last CalVer tag `v2026.12.04`; the
older CalVer tags stay in history and are never moved, deleted or reused. No new CalVer tags are cut.

## Rules

- Tags are **never moved, deleted or reused**; a new release is a new tag. `git tag -d` and `git push origin :v…`
  are not a rollback — deploying the previous tag is (`docs/release-guide.md` "Rollback").
- The tag chooses what production runs; a merge after the tag changes nothing. A tag on a commit with no green CI run
  (a `[skip ci]` profile commit) is refused by the workflow before Dokploy is touched.
- Only the owner decides to tag or publish a Release. Never tag, push or release without that decision.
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
