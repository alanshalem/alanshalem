import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// `pnpm changelog`: regenerate docs/CHANGELOG.md from the Conventional Commits and tags (Keep a Changelog style,
// grouped per tag). It reads git, never the checked-in file, so the output is deterministic for a given history.
//
// Section mapping: feat -> Added, fix -> Fixed, security -> Security, everything else (refactor, perf, build, ci,
// chore, docs, style, test) -> Changed. The profile bot's `[skip ci]` commits are noise and are skipped.
//
// Tags are ordered by their creation date (release order), not by name: the repo mixes SemVer `vX.Y.Z` (since
// `v1.0.0`) with the older CalVer `vYYYY.MM.DD[.N]` tags, and `version:refname` would place `v1.0.0` before the
// CalVer tags. A tag on the same commit as the previous one (v1.0.0 re-tags v2026.12.04) is a rename, not a release
// with its own commits.

const CHANGELOG = 'docs/CHANGELOG.md';
const SECTION_ORDER = ['Added', 'Changed', 'Fixed', 'Security'] as const;
type Section = (typeof SECTION_ORDER)[number];

interface Entry {
  section: Section;
  text: string;
}

interface Tag {
  name: string;
  /** Release date in UTC (the tag's creation date; a lightweight tag falls back to its commit's date). */
  date: string;
  /** The commit the tag points at (the peeled commit for an annotated tag). */
  commit: string;
}

let root = fileURLToPath(new URL('..', import.meta.url));

function git(args: string[]): string {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** Release tags in release order (oldest first). `creatordate` is the tag's creation date for annotated tags and the
 *  commit date for lightweight tags, so a mix of CalVer and SemVer tags stays in the order they were cut. */
function tags(): Tag[] {
  const out = git([
    'for-each-ref',
    '--sort=creatordate',
    '--format=%(refname:short)%00%(objectname)%00%(*objectname)%00%(creatordate:unix)',
    'refs/tags',
  ]);
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name, object, peeled, unix] = line.split('\x00');
      const date = new Date(Number(unix) * 1000).toISOString().slice(0, 10);
      // A lightweight tag points straight at the commit (peeled is empty); an annotated tag's target is the peeled commit.
      return { name: name!, date, commit: (peeled === '' ? object : peeled)! };
    });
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

function parseArgs(args: string[]): string | null {
  let root = fileURLToPath(new URL('..', import.meta.url));
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--root' && args[i + 1] !== undefined) root = args[++i]!;
    else return null;
  }
  return root;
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
    '[SemVer](https://semver.org/) `vX.Y.Z` since `v1.0.0` (cut 2026-12-06); the older CalVer tags `vYYYY.MM.DD[.N]`',
    'stay as history.',
  ];

  const last = all[all.length - 1];
  const unreleased = last === undefined ? commits('') : commits(`${last.name}..HEAD`);
  const unreleasedBody = renderSections(group(unreleased));
  body.push('', '## [Unreleased]', unreleasedBody === '' ? '\nNo unreleased changes.' : unreleasedBody);

  for (let i = 0; i < all.length; i++) {
    const tag = all[i]!;
    const previous = all[i - 1];
    const section =
      previous !== undefined && tag.commit === previous.commit
        ? `\nSame code as \`${previous.name}\` (no commits of its own).`
        : renderSections(group(commits(i === 0 ? tag.name : `${previous.name}..${tag.name}`)));
    body.push('', `## [${tag.name}] - ${tag.date}`, section);
  }

  const changelog = body.join('\n').trimEnd() + '\n';
  writeFileSync(`${root}/${CHANGELOG}`, changelog);
  console.log(`wrote ${CHANGELOG} (${all.length} tags, head ${head.slice(0, 7)})`);
}

const parsed = parseArgs(process.argv.slice(2));
if (parsed === null) {
  console.error('usage: node scripts/generate-changelog.ts [--root <dir>]');
  process.exitCode = 2;
} else {
  root = parsed;
  main();
}
