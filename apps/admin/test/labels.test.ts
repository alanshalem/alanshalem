import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { AUDIT_GROUPS } from '../src/audit/audit.ts';
import { es } from '../src/i18n/es.ts';

/*
 * The admin names what the API defines (the audit actions and the background jobs). Read from the C# so a new action or job
 * fails here instead of showing a raw key.
 */

const keys = new Set(Object.keys(es));

describe('the actions of the audit log', () => {
  const actions = [
    ...readFileSync(new URL('../../api/src/Blog.Application/Audit/AuditActions.cs', import.meta.url), 'utf8').matchAll(
      /public const string \w+ = "([a-z.-]+)";/g,
    ),
  ].map((match) => match[1]!);

  it('every action has its sentence', () => {
    assert.ok(actions.length >= 20);
    for (const action of actions) assert.ok(keys.has(`audit.action.${action}`), `audit.action.${action}`);
  });

  it('the groups to filter by are exactly the prefixes of the actions, each with its name', () => {
    const prefixes = [...new Set(actions.map((action) => `${action.split('.')[0]}.`))].sort();
    assert.deepEqual([...AUDIT_GROUPS].sort(), prefixes);
    for (const group of AUDIT_GROUPS) assert.ok(keys.has(`audit.group.${group}`), `audit.group.${group}`);
  });
});

describe('the background jobs of the system screen', () => {
  it('every job the API lists has its name', () => {
    const source = readFileSync(
      new URL('../../api/src/Blog.Application/Health/BackgroundJobs.cs', import.meta.url),
      'utf8',
    );
    const names = [...source.matchAll(/public const string \w+ = "([a-z-]+)";/g)].map((match) => match[1]!);
    assert.ok(names.length >= 3);
    for (const name of names) assert.ok(keys.has(`system.job.${name}`), `system.job.${name}`);
  });
});
