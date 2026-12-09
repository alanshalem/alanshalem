import type { PublishState } from '../api/types.ts';
import type { Translate } from '../i18n/i18n.ts';

/*
 * The publish status: which saves the admin watches, how often it asks the API whether the site was updated and what
 * the header badge says. Pure: no React, no DOM, `now` always comes in as a parameter.
 */

/** Announced on `window` after every save that changes the site, so the badge asks again at once. */
export const CONTENT_SAVED_EVENT = 'blog:content-saved';

// What the builder rebuilds the site for: the posts, the site settings and the hero gallery.
// The login, uploads and "publish again" itself are not saves of the site.
const CONTENT_ROUTES = /^\/admin\/(posts|settings|hero-images)(\/|$)/;

/** Whether a request is a write the site is rebuilt after (the API asks the builder when it succeeds). */
export const isContentWrite = (method: string, path: string): boolean => method !== 'GET' && CONTENT_ROUTES.test(path);

/** While a build runs, and for a while after a save (the builder starts two seconds later), ask every few seconds. */
export const FAST_POLL_MS = 3_000;
export const SLOW_POLL_MS = 60_000;
export const SAVE_WATCH_MS = 30_000;

export const pollDelay = (
  status: { readonly state: PublishState } | null,
  nowMs: number,
  watchUntilMs: number,
): number => (status?.state === 'publishing' || nowMs < watchUntilMs ? FAST_POLL_MS : SLOW_POLL_MS);

export type Tone = 'ok' | 'busy' | 'bad';

/** Not a published site is something to look at: an unknown state counts as bad until the builder answers. */
export const stateTone = (state: PublishState): Tone =>
  state === 'published' ? 'ok' : state === 'publishing' ? 'busy' : 'bad';

/** The header badge's words. */
export const badgeText = (state: PublishState, t: Translate): string => t(`publish.badge.${state}`);

/** "30 s", "1 min 1 s", "2 min": a build lasts seconds to minutes. */
export function durationText(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes === 0 ? `${seconds} s` : rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}
