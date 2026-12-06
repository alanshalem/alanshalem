# Contributing

This is a personal blog; outside contributions are welcome as issues and small pull requests. The rules live in
[`AGENTS.md`](../AGENTS.md) (for people and coding agents alike) and the project [README](README.md). Code is MIT;
posts, photos and videos are not (see [`LICENSE`](../LICENSE)).

## Branch flow

Trunk-based with tags: **`master` is the only long-lived branch and is protected** (pull requests only, squash merge,
no force push, no deletion, all CI checks green). There is no `staging` branch — the staging environment deploys on
every green CI run on `master`, and production deploys on a `v*` tag.

1. `git switch -c feat/x`, work, commit (Conventional Commits, English), `git push -u origin feat/x`.
2. `gh pr create --fill` and fill the [template](../.github/PULL_REQUEST_TEMPLATE.md).
3. `gh pr merge --auto --squash` merges by itself when CI is green. CI on `master` then publishes the images and the
   Deploy workflow deploys staging.
4. Check staging, then release to production with a tag ([release-guide.md](release-guide.md) "Release to
   production").

Dependabot patch/minor PRs merge themselves when CI is green (`.github/workflows/dependabot-auto-merge.yml`); majors
wait for a human. The profile bot pushes its daily `[skip ci]` commit straight to `master` with a deploy key — the
only actor the ruleset lets through.

## Git hooks, Prettier and linting

`pnpm install` installs two hooks (Husky) that run through Git's own shell, so they work from PowerShell, Git Bash or
an editor:

- **pre-commit** runs lint-staged on the staged files only (a few seconds): Prettier formats TypeScript, JavaScript,
  JSON, YAML, HTML, Markdown and CSS; ESLint lints TypeScript/JavaScript (it never rewrites code);
  `dotnet format whitespace` formats the staged C# of the API. A lint error stops the commit.
- **commit-msg** requires a Conventional Commit, checked by commitlint.

Config lives in `.editorconfig`, `.prettierrc.json`, `eslint.config.mjs`, `commitlint.config.mjs` and
`apps/api/Directory.Build.props`; the table of what each matches is in [README.md](README.md) "Formatting and
linting". The repo was formatted once (`.git-blame-ignore-revs` lists those commits): run `pnpm format:check` and
`pnpm lint` before pushing, and never reformat unrelated files.

## Conventional Commits

`type(scope): summary` in English. Scopes used: `api`, `web`, `admin`, `markdown`, `infra`, `dev`, `a11y`, `i18n`,
`ux` (comma-separated when a commit spans two). Types: `feat`, `fix`, `refactor`, `build`, `test`, `perf`, `chore`,
`ci`, `docs`. Body bullets say what changed and why. One task = one commit, under ~2000 lines; risky work (schema and
migrations, background jobs, infra, security) goes alone, and every slice must compile and pass on its own. See the
`commit-and-review` skill for the full slicing and review rules.

## Testing

Behavior changes start with a failing test (RED), then the smallest fix (GREEN), then a preservation test for each
touched behavior. Run the focused suite first, then the workspace suite and `pnpm typecheck`; API changes also run
`cd apps/api && dotnet test`. The runners, conventions and parity tests are the `testing-tdd` skill. Infra, Caddy and
compose changes are validated by running the real thing, not only text tests.

The end-to-end flows (Playwright + axe) run in the pinned Playwright image against a throwaway stack on a dedicated
port, seeded with one article per language: `pnpm e2e` builds, seeds, runs and tears it down (`scripts/e2e.mjs`). It is
never run against production or staging. The reference screenshots live in `e2e/tests/screenshots/` (390 and 1440 px)
and are regenerated with `pnpm e2e -- --update-snapshots`.

## Coverage

Every workspace has a committed coverage floor, on lines **and** branches (`scripts/coverage-floors.json`), measured
with the runner each repo already has: `node --test --experimental-test-coverage` for the TypeScript packages (the
builder in its Linux image, where its symlink and `nice` tests run) and coverlet (`XPlat Code Coverage`) in the SDK
image for the API. `pnpm coverage` measures everything and checks the floors; `node scripts/coverage.mjs --update`
re-measures and keeps the higher of the committed floor and today's value (rounded down) — a floor only ever rises.
Add tests, then raise the floor; the numbers are evidence, not goals.

## Local validation before a PR

One command runs the CI workflow's `node`, `dotnet`, `infra` and `security` jobs on your machine with the same steps
(`scripts/ci-local.ts`; a test keeps it equal to `ci.yml`):

```bash
pnpm ci:local               # node, dotnet, infra and security, in order; the exit code is 1 if any job failed
pnpm ci:local node          # one job (or several: pnpm ci:local node infra)
pnpm ci:local --list        # the steps, without running them
```

The full command-by-command reproduction (format, lint, typecheck, tests, admin build, skill sync, the API in its dev
image, compose config, Caddy validation, dependency audits) is in [README.md](README.md) "How to verify". Run the jobs
this change touches before opening the PR, to save GitHub Actions minutes.

The weekly OWASP ZAP baseline scan (`.github/workflows/zap.yml`, Sundays 06:00 UTC) is scheduled only — it is not part
of `pnpm ci:local` and never runs as a pull request check. It scans staging and fails on new findings of Medium risk
or higher; a finding accepted on purpose is waived in `.zap/rules.tsv` with a reason, and the HTML/JSON reports are
kept as 14-day artifacts.

## Semantic Versioning and tags

Releases are tagged with **SemVer** `vX.Y.Z` since `v1.0.0` (cut on 2026-12-06; the same code as the last CalVer tag
`v2026.12.04`). Every release follows the five steps of the `release-tagging` skill — compute the bump from the
Conventional Commits since the last `vX.Y.Z` tag, update the changelog, validate local CI, create the annotated tag,
publish the GitHub Release — with the mechanical steps in [the sibling runbook](release-guide.md). The deploy workflow
matches any `v*` tag and promotes the tag's commit images to production. The older **CalVer** tags `vYYYY.MM.DD[.N]`
stay as history (never moved, deleted or reused); no new CalVer tags are cut.

## Changelog

`CHANGELOG.md` is generated from the Conventional Commits and tags (Keep a Changelog style, grouped per tag). Do not
edit it by hand. Regenerate it after a release or when the entries are wrong:

```bash
pnpm changelog
```

The generator is `scripts/generate-changelog.ts`; change it there if the grouping or the type mapping is wrong, then
rerun. The changelog is committed with the release it documents.
