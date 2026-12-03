import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { it } from 'node:test';

// Supply-chain rules for every workflow: third-party code is pinned to exact bytes, tokens are read-only unless a job
// asks for more, and checkout does not leave the token in .git/config for later steps.
const dir = new URL('../../.github/workflows/', import.meta.url);
const workflows = readdirSync(dir)
  .filter((name) => name.endsWith('.yml'))
  .map((name) => ({ name, text: readFileSync(new URL(name, dir), 'utf8') }));

// The profile job pushes the images it renders, with a deploy key: its checkout keeps the credentials on purpose.
const pushesWithCheckoutCredentials = new Set(['profile.yml']);

it('pins every action and container to a commit SHA or an image digest', () => {
  for (const { name, text } of workflows) {
    for (const [, ref] of text.matchAll(/^\s*(?:- )?uses: (\S+)/gm)) {
      assert.match(ref!, /^(?:[\w.-]+\/[\w./-]+@[0-9a-f]{40}|docker:\/\/\S+@sha256:[0-9a-f]{64})$/, `${name}: ${ref}`);
    }
  }
});

it('sets read-only (or no) token permissions at the top of every workflow', () => {
  for (const { name, text } of workflows) {
    assert.match(text, /^permissions:(?: \{\}|\n {2}contents: read\n(?! ))/m, name);
  }
});

it('never keeps the checkout token, except where a job pushes with it', () => {
  for (const { name, text } of workflows) {
    if (pushesWithCheckoutCredentials.has(name)) continue;
    const checkouts = text.split(/(?=^\s*- uses: actions\/checkout@)/m).slice(1);
    for (const checkout of checkouts) {
      const block = checkout.split(/\n\s*- /)[0]!;
      assert.match(block, /persist-credentials: false/, `${name}: ${block.split('\n')[0]}`);
    }
  }
});

it('cancels a stale CI run when the same branch or pull request gets a new push', () => {
  const ci = workflows.find(({ name }) => name === 'ci.yml')!.text;
  assert.match(ci, /^concurrency:\n {2}group: ci-\$\{\{ github\.ref \}\}\n {2}cancel-in-progress: true$/m);
});
