import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// `pnpm changelog`: regenerate docs/CHANGELOG.md from the Conventional Commits and tags (Keep a Changelog style,
// grouped per tag). It reads git, never the checked-in file, so the output is deterministic for a given history.
//
// Section mapping: feat -> Added, fix -> Fixed, security -> Security, everything else (refactor, perf, build, ci,
// chore, docs, style, test) -> Changed. The profile bot's `[skip ci]` commits are noise and are skipped.

const root = fileURLToPath(new URL('..', import.meta.url));
const CHANGELOG = 'docs/CHANGELOG.md';
const SECTION_ORDER = ['Added', 'Changed', 'Fixed', 'Security'] as const;
type Section = (typeof SECTION_ORDER)[number];

interface Entry {
  section: Section;
  text: string;
}

function git(args: string[]): string {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** Tag names in release order (version:refname sorts CalVer and SemVer numerically). */
function tags(): string[] {
  return git(['tag', '--sort=version:refname']).split('\n').filter(Boolean);
}

/** One commit as `{ hash, subject, body }`, newest first, over the given revision range ("" = whole history). */
function commits(range: string): { hash: string; subject: string; body: string }[] {
  const out = git(['log', '--format=%H%x1f%s%x1f%b%x1e', ...(range === '' ? [] : [range])]);
  return out
    .split('\x1e')
    .filter((block) => block.includes('\x1f'))
    .map((block) => {
      const [hash, subject, body] = block.split('\x1f');
      return { hash: hash ?? '', subject: subject ?? '', body: body ?? '' };
    });
}

/** Conventional Commit type, or "chore" when the subject does not follow the convention. */
function typeOf(subject: string): string {
  return /^(\w+)(?:\([^)]*\))?!?:/.exec(subject)?.[1] ?? 'chore';
}

/** The subject with its `type(scope):` prefix removed and the first letter capitalized. */
function textOf(subject: string): string {
  const rest = /^\w+(?:\([^)]*\))?!?:\s*(.*)$/.exec(subject)?.[1] ?? subject;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

function sectionOf(type: string): Section {
  if (type === 'feat') return 'Added';
  if (type === 'fix') return 'Fixed';
  if (type === 'security') return 'Security';
  return 'Changed';
}

function isNoise(subject: string): boolean {
  return subject.includes('[skip ci]');
}

/** Group commits (already ordered newest first) into Keep a Changelog sections, oldest first inside each. */
function group(commits: { subject: string }[]): Map<Section, Entry[]> {
  const bySection = new Map<Section, Entry[]>();
  for (const commit of [...commits].reverse()) {
    if (isNoise(commit.subject)) continue;
    const entry = { section: sectionOf(typeOf(commit.subject)), text: textOf(commit.subject) };
    const existing = bySection.get(entry.section);
    if (existing !== undefined) existing.push(entry);
    else bySection.set(entry.section, [entry]);
  }
  return bySection;
}

function renderSections(sections: Map<Section, Entry[]>): string {
  const lines: string[] = [];
  for (const name of SECTION_ORDER) {
    const entries = sections.get(name);
    if (entries === undefined || entries.length === 0) continue;
    lines.push('', `### ${name}`, '');
    for (const entry of entries) lines.push(`- ${entry.text}`);
  }
  return lines.join('\n');
}

function main(): void {
  const all = tags();
  const head = git(['rev-list', '-1', 'HEAD']).trim();
  const body: string[] = [
    '# Changelog',
    '',
    'All notable changes to this project will be documented in this file. It is generated from the Conventional',
    'Commits and tags by `pnpm changelog` (`scripts/generate-changelog.ts`); do not edit it by hand.',
    '',
    'The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Production releases are tagged with',
    'CalVer `vYYYY.MM.DD[.N]`; the first [SemVer](https://semver.org/) tag will be `v1.0.0` when the owner decides (see',
    '`docs/CONTRIBUTING.md`).',
  ];

  const last = all[all.length - 1];
  const unreleased = last === undefined ? commits('') : commits(`${last}..HEAD`);
  const unreleasedBody = renderSections(group(unreleased));
  body.push('', '## [Unreleased]', unreleasedBody === '' ? '\nNo unreleased changes.' : unreleasedBody);

  for (let i = 0; i < all.length; i++) {
    const tag = all[i]!;
    const range = i === 0 ? tag : `${all[i - 1]}..${tag}`;
    const date = git(['log', '-1', '--format=%cs', tag]).trim();
    body.push('', `## [${tag}] - ${date}`, renderSections(group(commits(range))));
  }

  const changelog = body.join('\n').trimEnd() + '\n';
  writeFileSync(`${root}/${CHANGELOG}`, changelog);
  console.log(`wrote ${CHANGELOG} (${all.length} tags, head ${head.slice(0, 7)})`);
}

main();
