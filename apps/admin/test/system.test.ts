import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { i18nFor } from '../src/i18n/i18n.ts';
import {
  ageText,
  BACKUP_STALE_HOURS,
  backupHealth,
  ERROR_FILTERS,
  healthQuery,
  jobLabel,
  sizeText,
} from '../src/system/system.ts';

/* The system screen: the backup card's verdicts, how old a thing is, and the filter of the recent errors. */

const NOW = Date.parse('2026-12-09T12:00:00Z');
const hoursAgo = (hours: number): string => new Date(NOW - hours * 3_600_000).toISOString();

describe('the backup card', () => {
  it('a backup that worked recently is ok', () => {
    assert.equal(backupHealth({ at: hoursAgo(3), ok: true }, NOW), 'ok');
    assert.equal(backupHealth({ at: hoursAgo(BACKUP_STALE_HOURS - 1), ok: true }, NOW), 'ok');
  });

  it('one that failed is failed however recent, and a good one that is too old is stale', () => {
    assert.equal(backupHealth({ at: hoursAgo(1), ok: false }, NOW), 'failed');
    assert.equal(backupHealth({ at: hoursAgo(BACKUP_STALE_HOURS + 1), ok: true }, NOW), 'stale');
    assert.equal(backupHealth({ at: hoursAgo(BACKUP_STALE_HOURS + 1), ok: false }, NOW), 'failed');
  });

  it('a backup without a date cannot be called ok: it is stale', () => {
    assert.equal(backupHealth({ at: null, ok: true }, NOW), 'stale');
  });

  it('a date a little in the future (clock skew) is as recent as it gets', () => {
    assert.equal(backupHealth({ at: hoursAgo(-2), ok: true }, NOW), 'ok');
  });
});

describe('how old', () => {
  const es = i18nFor('es').t;
  const en = i18nFor('en').t;

  it('minutes, hours and days, in both languages', () => {
    assert.equal(ageText(hoursAgo(0.5), NOW, es), 'hace 30 min');
    assert.equal(ageText(hoursAgo(5), NOW, es), 'hace 5 h');
    assert.equal(ageText(hoursAgo(49), NOW, es), 'hace 2 d');
    assert.equal(ageText(hoursAgo(5), NOW, en), '5 h ago');
    assert.equal(ageText(hoursAgo(49), NOW, en), '2 d ago');
  });

  it('under a minute, and a date in the future, say 0 min; no date is a dash', () => {
    assert.equal(ageText(new Date(NOW - 20_000).toISOString(), NOW, en), '0 min ago');
    assert.equal(ageText(hoursAgo(-3), NOW, en), '0 min ago');
    assert.equal(ageText(null, NOW, en), '—');
    assert.equal(ageText('not a date', NOW, en), '—');
  });
});

describe('sizes and the rest', () => {
  it('a size in KB or MB in the UI language; none is a dash', () => {
    assert.equal(sizeText(2048, i18nFor('en')), '2 KB');
    assert.equal(sizeText(5 * 1024 * 1024 + 300_000, i18nFor('es')), '5,3 MB');
    assert.equal(sizeText(10, i18nFor('en')), '1 KB');
    assert.equal(sizeText(null, i18nFor('en')), '—');
  });

  it('the filters of the recent errors and their query', () => {
    assert.deepEqual(ERROR_FILTERS, ['all', 'error', 'warning']);
    assert.equal(healthQuery('all'), '');
    assert.equal(healthQuery('error'), '?level=error');
    assert.equal(healthQuery('warning'), '?level=warning');
  });

  it('a job says its name in the UI language; an unknown one shows as it is', () => {
    assert.equal(jobLabel('scheduled-publishing', i18nFor('en').t), 'Scheduled posts');
    assert.equal(jobLabel('scheduled-publishing', i18nFor('es').t), 'Posts programados');
    assert.equal(jobLabel('future-job', i18nFor('en').t), 'future-job');
  });
});
