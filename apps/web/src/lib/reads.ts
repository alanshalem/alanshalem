/**
 * The read beacon: how the blog knows which posts are read and in which language, without cookies or tracking.
 *
 * After a post page has been on screen for `READ_DELAY_MS` the page tells the API (`POST /api/reads`) the post's language
 * and slug, and nothing else: no identifier, no storage, no cookie, no referrer, no screen or browser data (the request's
 * own address and User-Agent are only used by the API to drop repeats and bots, and are never stored; see
 * docs/ARCHITECTURE.md "Reads per post"). It stays silent for visitors with Do Not Track or Global Privacy Control, and
 * when the request fails (a counter must never show an error). The site stays static: this is the only script that talks to
 * the API, only on post pages, after the content is already there.
 */

/** Attribute on the post page's `<article>` that holds the post's slug (the page language is `<html lang>`). */
export const READ_ATTRIBUTE = 'data-read';

/** What counts as "read": the page has been on screen this long. Many crawlers and bounces never reach it. */
export const READ_DELAY_MS = 8000;

/** The API route (same origin: Caddy forwards `/api/*`; the CSP's `default-src 'self'` allows it). */
export const READ_ENDPOINT = '/api/reads';

/** The exact content of the post page's inline <script> (a constant: its CSP hash does not change between builds). */
export const READS_SCRIPT =
  `{let a=document.querySelector("[${READ_ATTRIBUTE}]"),n=navigator;` +
  `if(a&&n.doNotTrack!="1"&&!n.globalPrivacyControl){` +
  `let s=()=>fetch("${READ_ENDPOINT}",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},` +
  `body:JSON.stringify({lang:document.documentElement.lang,slug:a.getAttribute("${READ_ATTRIBUTE}")})}).catch(()=>{});` +
  `setTimeout(()=>document.hidden?document.addEventListener("visibilitychange",s,{once:true}):s(),${READ_DELAY_MS})}}`;
