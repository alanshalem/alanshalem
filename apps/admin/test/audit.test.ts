import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  actionLabel,
  AUDIT_GROUPS,
  AUDIT_OUTCOMES,
  AUDIT_PAGE_SIZE,
  auditQuery,
  detailRows,
  EMPTY_AUDIT_FILTER,
  hasActiveFilter,
  rangeInvalid,
} from '../src/audit/audit.ts';
import { i18nFor } from '../src/i18n/i18n.ts';

/* The audit log's viewer: the query it sends, the range it checks and how a line reads. */

describe('the query', () => {
  it('always names the page and its size; an empty filter adds nothing', () => {
    assert.equal(auditQuery(EMPTY_AUDIT_FILTER, 1), `?page=1&pageSize=${AUDIT_PAGE_SIZE}`);
    assert.equal(auditQuery(EMPTY_AUDIT_FILTER, 3, 50), '?page=3&pageSize=50');
  });

  it('adds the filters that are set, escaped, and leaves out the blank ones', () => {
    assert.equal(
      auditQuery({ action: 'posts.', outcome: 'rejected', from: '2026-11-10', to: '2026-11-12' }, 2),
      `?page=2&pageSize=${AUDIT_PAGE_SIZE}&action=posts.&outcome=rejected&from=2026-11-10&to=2026-11-12`,
    );
    assert.equal(
      auditQuery({ ...EMPTY_AUDIT_FILTER, action: 'a b&c', from: '  ' }, 1),
      `?page=1&pageSize=${AUDIT_PAGE_SIZE}&action=a%20b%26c`,
    );
  });

  it('knows whether a filter is set', () => {
    assert.equal(hasActiveFilter(EMPTY_AUDIT_FILTER), false);
    assert.equal(hasActiveFilter({ ...EMPTY_AUDIT_FILTER, outcome: 'failed' }), true);
    assert.equal(hasActiveFilter({ ...EMPTY_AUDIT_FILTER, to: '2026-11-12' }), true);
  });

  it('the filters offered are the groups of the API actions and its three outcomes', () => {
    assert.deepEqual(AUDIT_OUTCOMES, ['succeeded', 'rejected', 'failed']);
    assert.ok(AUDIT_GROUPS.every((group) => group.endsWith('.')));
    assert.ok(AUDIT_GROUPS.includes('posts.'));
  });
});

describe('the range', () => {
  it('is invalid only when the last day is before the first', () => {
    assert.equal(rangeInvalid({ ...EMPTY_AUDIT_FILTER, from: '2026-11-12', to: '2026-11-10' }), true);
    assert.equal(rangeInvalid({ ...EMPTY_AUDIT_FILTER, from: '2026-11-10', to: '2026-11-10' }), false);
    assert.equal(rangeInvalid({ ...EMPTY_AUDIT_FILTER, from: '2026-11-10' }), false);
    assert.equal(rangeInvalid({ ...EMPTY_AUDIT_FILTER, to: '2026-11-10' }), false);
    assert.equal(rangeInvalid(EMPTY_AUDIT_FILTER), false);
  });
});

describe('how a line reads', () => {
  it('an action says what happened in the UI language; an unknown one shows its key', () => {
    assert.equal(actionLabel('posts.update', i18nFor('es').t), 'Editó un post');
    assert.equal(actionLabel('posts.update', i18nFor('en').t), 'Edited a post');
    assert.equal(actionLabel('auth.login.failed', i18nFor('en').t), 'Failed login');
    assert.equal(actionLabel('future.thing', i18nFor('en').t), 'future.thing');
  });

  it('the details become labelled rows; booleans and known words are translated', () => {
    const en = i18nFor('en');
    assert.deepEqual(detailRows('{"truncated":true,"status":409}', en.t), [
      { label: 'Details cut', value: 'Yes' },
      { label: 'Status', value: '409' },
    ]);
    assert.deepEqual(detailRows('{"truncated":false}', i18nFor('es').t), [{ label: 'Detalles cortados', value: 'No' }]);
  });

  it('a rejected line shows the status the API answered', () => {
    assert.deepEqual(detailRows('{"status":400}', i18nFor('en').t), [{ label: 'Status', value: '400' }]);
    assert.deepEqual(detailRows('{"status":404}', i18nFor('es').t), [{ label: 'Estado', value: '404' }]);
    assert.deepEqual(detailRows('{"posts":12}', i18nFor('en').t), [{ label: 'Posts', value: '12' }]);
  });

  it('an unknown detail key shows as it is, and a nested value as compact JSON', () => {
    assert.deepEqual(detailRows('{"weird":{"a":1}}', i18nFor('en').t), [{ label: 'weird', value: '{"a":1}' }]);
  });

  it('no details, or details that are not JSON, never break the line', () => {
    assert.deepEqual(detailRows(null, i18nFor('en').t), []);
    assert.deepEqual(detailRows('', i18nFor('en').t), []);
    assert.deepEqual(detailRows('not json', i18nFor('en').t), [{ label: '', value: 'not json' }]);
    assert.deepEqual(detailRows('[1,2]', i18nFor('en').t), [{ label: '', value: '[1,2]' }]);
  });
});
