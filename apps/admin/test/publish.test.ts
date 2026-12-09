import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { i18nFor } from '../src/i18n/i18n.ts';
import {
  badgeText,
  CONTENT_SAVED_EVENT,
  durationText,
  FAST_POLL_MS,
  isContentWrite,
  pollDelay,
  SAVE_WATCH_MS,
  SLOW_POLL_MS,
  stateTone,
} from '../src/publish/publish.ts';

/* The publish status: what the header badge says, how often the admin asks, and which saves it watches. */

const status = (state: 'publishing' | 'published' | 'failed' | 'unknown') => ({ state });

describe('which requests are a save of the site', () => {
  it('a write to the posts, the settings or the hero gallery is one (publishing, scheduling and restoring too)', () => {
    assert.equal(isContentWrite('POST', '/admin/posts'), true);
    assert.equal(isContentWrite('PUT', '/admin/posts/9f1'), true);
    assert.equal(isContentWrite('POST', '/admin/posts/9f1/publish'), true);
    assert.equal(isContentWrite('DELETE', '/admin/posts/9f1/schedule'), true);
    assert.equal(isContentWrite('PUT', '/admin/settings'), true);
    assert.equal(isContentWrite('POST', '/admin/hero-images'), true);
    assert.equal(isContentWrite('DELETE', '/admin/hero-images/9f1'), true);
  });

  it('a read, an upload, the login and "publish again" itself are not', () => {
    assert.equal(isContentWrite('GET', '/admin/posts'), false);
    assert.equal(isContentWrite('POST', '/admin/media'), false);
    assert.equal(isContentWrite('POST', '/auth/login'), false);
    assert.equal(isContentWrite('POST', '/admin/publish'), false);
    assert.equal(isContentWrite('PUT', '/admin/postscript'), false);
  });

  it('is announced with one event name', () => {
    assert.equal(CONTENT_SAVED_EVENT, 'blog:content-saved');
  });
});

describe('how often it asks', () => {
  const now = 1_000_000;

  it('quickly while a build is running and slowly otherwise', () => {
    assert.equal(pollDelay(status('publishing'), now, 0), FAST_POLL_MS);
    assert.equal(pollDelay(status('published'), now, 0), SLOW_POLL_MS);
    assert.equal(pollDelay(status('failed'), now, 0), SLOW_POLL_MS);
    assert.equal(pollDelay(null, now, 0), SLOW_POLL_MS);
  });

  it('quickly for a while after a save, whatever it says: the request may not have reached the builder yet', () => {
    assert.equal(pollDelay(status('published'), now, now + SAVE_WATCH_MS), FAST_POLL_MS);
    assert.equal(pollDelay(status('published'), now, now - 1), SLOW_POLL_MS);
  });
});

describe('what the badge says', () => {
  it('each state in both languages, with its tone', () => {
    assert.equal(badgeText('published', i18nFor('es').t), 'Sitio publicado');
    assert.equal(badgeText('publishing', i18nFor('es').t), 'Publicando…');
    assert.equal(badgeText('failed', i18nFor('en').t), 'Publishing failed');
    assert.equal(badgeText('unknown', i18nFor('en').t), 'Site status unknown');
    assert.deepEqual((['published', 'publishing', 'failed', 'unknown'] as const).map(stateTone), [
      'ok',
      'busy',
      'bad',
      'bad',
    ]);
  });

  it('a build lasts so many seconds, or minutes and seconds', () => {
    assert.equal(durationText(800), '1 s');
    assert.equal(durationText(61_400), '1 min 1 s');
    assert.equal(durationText(30_000), '30 s');
    assert.equal(durationText(120_000), '2 min');
  });
});
