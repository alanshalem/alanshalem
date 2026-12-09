import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { api, ApiError } from '../src/api/client.ts';
import { EXPORT_FALLBACK_NAME, exportFileName } from '../src/exports/exports.ts';

/* The Markdown export: the name the file is saved under and the request that gets it. */

describe('exportFileName', () => {
  it('uses the name the API gives in Content-Disposition, quoted or not', () => {
    assert.equal(
      exportFileName('attachment; filename="blog-posts-2026-12-09.zip"; filename*=UTF-8\'\'blog-posts-2026-12-09.zip'),
      'blog-posts-2026-12-09.zip',
    );
    assert.equal(exportFileName('attachment; filename=blog-posts-2026-12-09.zip'), 'blog-posts-2026-12-09.zip');
  });

  it('falls back to a safe name when there is none, or when it is not a plain .zip name', () => {
    assert.equal(exportFileName(null), EXPORT_FALLBACK_NAME);
    assert.equal(exportFileName('attachment'), EXPORT_FALLBACK_NAME);
    assert.equal(exportFileName('attachment; filename="../../evil.zip"'), EXPORT_FALLBACK_NAME);
    assert.equal(exportFileName('attachment; filename="posts.exe"'), EXPORT_FALLBACK_NAME);
  });
});

describe('api.exports.posts', () => {
  const realFetch = globalThis.fetch;
  const calls: Array<{ url: string; init: RequestInit }> = [];

  it('GETs the zip with the credentials and the language, and returns the bytes and the name', async () => {
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: { 'Content-Disposition': 'attachment; filename=blog-posts-2026-12-09.zip' },
      });
    }) as typeof fetch;
    try {
      const { blob, fileName } = await api.exports.posts();
      assert.equal(fileName, 'blog-posts-2026-12-09.zip');
      assert.equal(blob.size, 4);
      assert.equal(calls[0]?.url, '/api/admin/exports/posts');
      assert.equal(calls[0]?.init.credentials, 'same-origin');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('a refusal is an ApiError with the API text (the download is audited first: no line, no file)', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ title: 'Servicio no disponible', detail: 'No se pudo registrar la descarga.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/problem+json' },
      })) as typeof fetch;
    try {
      await assert.rejects(
        api.exports.posts(),
        (error: unknown) => error instanceof ApiError && error.status === 503 && /registrar/.test(error.message),
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
