/**
 * The renderer under test, loaded with V8's lazy compilation off. The tests import it from here, never from `../src`.
 *
 * Why: `node --test` runs every test file in its own process and merges the V8 coverage of all of them. With lazy
 * compilation each process compiles a function only on its first call, and the block ranges V8 reports for the code
 * a process never ran (every dead `?? ''` default, every failure path) depend on how far that process got; when the
 * reports are merged, a varying number of extra zero-count ranges survive. The branch total moved between runs on
 * unchanged code (624 to 627 ranges; 89.10 / 88.96 / 88.82 / 88.68 %) while the covered ones never changed.
 * Compiling every function up front makes each process report the same ranges. The flag must be set before the
 * source is parsed, hence the dynamic import: a static one is parsed before any line of this file runs.
 */
import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-lazy');

export const markdown = await import('../../src/index.ts');

export const {
  blockStartLines,
  escapeHtml,
  excerpt,
  POST_BODY_RENDER_OPTIONS,
  readingTimeMinutes,
  readingTimeOfText,
  renderMarkdown,
  sanitizeUrl,
  slugify,
  toPlainText,
  unescapeHtml,
  wordCount,
} = markdown;

export type { CodeHighlighter, Heading, Lang, MathRenderer, RenderOptions, RenderResult } from '../../src/index.ts';
