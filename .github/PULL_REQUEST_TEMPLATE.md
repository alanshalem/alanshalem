## What

<!-- The change in one or two sentences. The title is a Conventional Commit: type(scope): summary. -->

## Why

<!-- The problem, the measurement or the decision behind it. Link the issue if there is one. -->

## How it was verified

<!-- Commands and results: pnpm ci:local (or the jobs you touched), new tests (RED then GREEN), real Caddy/Docker runs. -->

## Checklist

- [ ] Title and commits are a Conventional Commit in English (`type(scope): summary`).
- [ ] `pnpm ci:local` passes (or the jobs this change touches), and a behavior change came with a failing test first.
- [ ] Both languages covered (dictionary keys, `En` fields, routes), or not user-visible.
- [ ] WCAG 2.2 AA kept: keyboard path, visible focus, accessible names, contrast; or no UI change.
- [ ] Docs that describe the change updated (README, `DESIGN-SYSTEM.md`, skills + `pnpm agents:sync`).
- [ ] No secrets, local data or unrelated files; risky work (schema, infra, security) in its own commit.
