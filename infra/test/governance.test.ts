import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// Repository governance files: what Dependabot may propose (weekly, grouped, after a cooldown, never a forbidden
// license or a Node major nobody planned) and what every pull request states before review.
const read = (path: string): string => {
  const url = new URL(`../../${path}`, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
};

/** Each `- package-ecosystem:` entry of dependabot.yml, as text, keyed by ecosystem. */
function updates(text: string): Map<string, string> {
  const entries = text.split(/^ {2}- package-ecosystem: /m).slice(1);
  return new Map(entries.map((entry) => [entry.split('\n')[0]!.trim(), entry]));
}

/** The `ignore:` rules of an entry as `name|versions|update-types` strings, in order. */
function ignores(entry: string): string[] {
  const block = /\n {4}ignore:\n((?: {6}.*\n| {8}.*\n)+)/.exec(entry)?.[1] ?? '';
  return block
    .split(/^ {6}- /m)
    .slice(1)
    .map((rule) => {
      const field = (key: string): string => new RegExp(`${key}: (.+)`).exec(rule)?.[1]?.trim() ?? '';
      return [field('dependency-name'), field('versions'), field('update-types')].join('|');
    });
}

describe('dependabot.yml', () => {
  const all = updates(read('.github/dependabot.yml'));

  it('covers npm, NuGet, Dockerfiles, compose and actions', () => {
    assert.deepEqual([...all.keys()], ['npm', 'nuget', 'docker', 'docker-compose', 'github-actions']);
  });

  it('checks every ecosystem weekly, after a 7-day cooldown, in grouped pull requests', () => {
    for (const [ecosystem, entry] of all) {
      assert.match(entry, /\n {4}schedule:\n {6}interval: weekly\n/, ecosystem);
      assert.match(entry, /\n {4}cooldown:\n {6}default-days: 7\n/, ecosystem);
      // docker-compose has a single image (busybox): nothing to group.
      if (ecosystem !== 'docker-compose') assert.match(entry, /\n {4}groups:\n/, ecosystem);
    }
  });

  it('leaves Node majors to a human: @types/node in npm, the node base image in Docker', () => {
    assert.deepEqual(ignores(all.get('npm') ?? ''), ["'@types/node'||[version-update:semver-major]"]);
    assert.deepEqual(ignores(all.get('docker') ?? ''), ['node||[version-update:semver-major]']);
  });

  it('never proposes a library version under a forbidden license', () => {
    assert.deepEqual(ignores(all.get('nuget') ?? ''), [
      "FluentAssertions|['>= 8']|",
      "AutoMapper|['>= 15']|",
      "SixLabors.ImageSharp*|['>= 3']|",
    ]);
  });
});

describe('pull request template', () => {
  const template = read('.github/PULL_REQUEST_TEMPLATE.md');

  it('asks what changed, why, and how it was verified', () => {
    for (const heading of ['## What', '## Why', '## How it was verified']) {
      assert.ok(template.includes(`\n${heading}\n`) || template.startsWith(`${heading}\n`), heading);
    }
  });

  it('checks the rules of AGENTS.md before review', () => {
    for (const item of ['Conventional Commit', 'pnpm ci:local', 'Both languages', 'WCAG 2.2 AA', 'No secrets']) {
      assert.match(template, new RegExp(`^- \\[ \\] .*${item}`, 'm'), item);
    }
  });
});
