# Contributing

This is a personal blog; outside contributions are welcome as issues and small pull requests. The rules live in
[`AGENTS.md`](../AGENTS.md) (for people and coding agents alike) and the project [README](README.md).

1. Branch from `master` (trunk-based: `master` is protected, every change is a pull request; releases are tags).
2. `pnpm install` also installs the git hooks: commits must be [Conventional Commits](https://www.conventionalcommits.org/)
   in English, and the staged files are formatted and linted ([README, "Formatting and linting"](README.md#formatting-and-linting)).
3. Behavior changes start with a failing test. Before pushing, run `pnpm ci:local` (the CI jobs on your machine;
   [README, "How to verify"](README.md#how-to-verify)).
4. Open the pull request with the [template](../.github/PULL_REQUEST_TEMPLATE.md) filled in.

Code is MIT; posts, photos and videos are not (see [`LICENSE`](../LICENSE)).
