/*
 * The Markdown export: what the file is called. The API names it (`blog-posts-2026-12-09.zip`) in Content-Disposition; the
 * admin only has to save it under that name, and under a safe fallback when the header is missing.
 */

export const EXPORT_FALLBACK_NAME = 'blog-posts.zip';

/** The file name in a Content-Disposition header, or the fallback. Only plain names are believed: no path, nothing odd. */
export function exportFileName(contentDisposition: string | null): string {
  const name = contentDisposition
    ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(contentDisposition)?.[1]?.trim()
    : undefined;
  return name && /^[\w.-]{1,100}$/.test(name) && name.endsWith('.zip') ? name : EXPORT_FALLBACK_NAME;
}
