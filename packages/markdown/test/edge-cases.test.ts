import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { excerpt, renderMarkdown, sanitizeUrl, type RenderOptions } from './support/markdown.ts';

/*
 * Malformed and boundary input that must stay literal text, plus empty containers. These paths are real behavior
 * (never a crash, never raw HTML), and covering them also keeps the branch coverage of `src/inline.ts` stable: V8
 * reports a varying number of extra zero-count ranges for code that no test executes, so the percentage moved
 * between runs on unchanged code (89.10 / 88.96 / 88.82 / 88.68).
 */

const html = (md: string, options: RenderOptions = {}): string => renderMarkdown(md, options).html;
const MATH: RenderOptions = { math: (tex, display) => `<m-${display ? 'block' : 'inline'}>${tex}</m>` };

describe('link titles and targets that do not close stay text', () => {
  it('an unclosed title', () => {
    assert.equal(html('[a](/u "unclosed'), '<p>[a](/u &quot;unclosed</p>');
  });

  it('spaces after the title are allowed', () => {
    assert.equal(html('[a](/u "t"   )'), '<p><a href="/u" title="t">a</a></p>');
  });

  it('something between the title and the closing parenthesis', () => {
    assert.equal(html('[a](/u "t" x)'), '<p>[a](/u &quot;t&quot; x)</p>');
  });

  it('a destination or label that never ends', () => {
    assert.equal(html('[a](/u'), '<p>[a](/u</p>');
    assert.equal(html('[a](<b'), '<p>[a](&lt;b</p>');
    assert.equal(html('![abc'), '<p>![abc</p>');
  });
});

describe('footnote references that do not apply stay text', () => {
  it('an id with a space, or an empty id', () => {
    assert.equal(html('[^x y] z'), '<p>[^x y] z</p>');
    assert.equal(html('[^] z'), '<p>[^] z</p>');
  });

  it('inside a link text the reference is not a footnote', () => {
    assert.equal(html('[x [^1] y](/u)\n\n[^1]: n'), '<p><a href="/u">x [^1] y</a></p>');
  });
});

describe('autolinks', () => {
  it('an unsafe or unclosed one stays escaped text', () => {
    assert.equal(html('<javascript:x> y'), '<p>&lt;javascript:x&gt; y</p>');
    assert.equal(html('<https://e.com'), '<p>&lt;https://e.com</p>');
  });

  it('inside a link text it is not a second link', () => {
    assert.equal(html('[<https://e.com>](/u)'), '<p><a href="/u">&lt;https://e.com&gt;</a></p>');
  });
});

describe('emphasis delimiters out of range or out of place', () => {
  it('a run of the wrong length', () => {
    assert.equal(html('****a****'), '<p>****a****</p>');
    assert.equal(html('a ~~~x~~~ b'), '<p>a ~~~x~~~ b</p>');
  });

  it('a closing delimiter preceded by a space does not close', () => {
    assert.equal(html('*a *'), '<p>*a *</p>');
  });

  it('an underscore inside a word does not close', () => {
    assert.equal(html('_a_b_'), '<p><em>a_b</em></p>');
    assert.equal(html('_a_ b'), '<p><em>a</em> b</p>');
  });
});

describe('figures that do not apply', () => {
  it('an empty caption is a plain image', () => {
    assert.equal(
      html('![a](/u "")'),
      '<p><img src="/u" alt="a" loading="lazy" decoding="async"></p>',
      'no figure without a caption',
    );
    assert.ok(html('![a](/u "t")', { figures: true }).startsWith('<figure>'));
  });

  it('an image followed by text, or with an unsafe URL, is no figure', () => {
    assert.equal(
      html('![a](/u "t") x', { figures: true }),
      '<p><img src="/u" alt="a" title="t" loading="lazy" decoding="async"> x</p>',
    );
    assert.equal(html('![a](javascript:x "t")', { figures: true }), '<p>a</p>');
  });

  it('a paragraph that starts like an image but is not one', () => {
    assert.equal(html('![abc', { figures: true }), '<p>![abc</p>');
  });
});

describe('containers without content', () => {
  it('a callout with only its marker keeps just the title', () => {
    assert.equal(
      html('> [!NOTE]'),
      '<aside class="callout callout-note">\n<p class="callout-title">Nota</p>\n</aside>',
    );
  });

  it('a table with a header and no rows has no tbody', () => {
    const out = html('| a |\n|---|');
    assert.ok(out.includes('<thead>'));
    assert.ok(!out.includes('<tbody>'));
  });
});

describe('math never looks inside links, code or bare URLs', () => {
  it('a closing dollar after those spans', () => {
    assert.equal(html('$a <https://x.com> b$', MATH), '<p><m-inline>a <https://x.com> b</m></p>');
    assert.equal(html('$a [x](y) b$', MATH), '<p><m-inline>a [x](y) b</m></p>');
    assert.equal(html('$a `c` b$', MATH), '<p><m-inline>a `c` b</m></p>');
    assert.equal(html('$a https://x.com/$ b$', MATH), '<p><m-inline>a https://x.com/$ b</m></p>');
  });

  it('a dollar inside a bare URL is text', () => {
    assert.equal(html('x https://e.com/$y z', MATH), '<p>x https://e.com/$y z</p>');
  });

  it('a run of three dollars with no formula is text', () => {
    assert.equal(html('$$$ a', MATH), '<p>$$$ a</p>');
  });
});

describe('excerpt and sanitizeUrl boundaries', () => {
  it('cuts at a word boundary when there is one late enough, and mid-word otherwise', () => {
    const words = excerpt('word '.repeat(60));
    assert.ok(words.endsWith('word…'));
    assert.ok(words.length <= 161);
    assert.equal(excerpt('a'.repeat(200)), `${'a'.repeat(160)}…`);
    assert.equal(excerpt(`aaaa ${'b'.repeat(200)}`), `aaaa ${'b'.repeat(155)}…`);
  });

  it('an empty or blank URL is rejected', () => {
    assert.equal(sanitizeUrl(''), null);
    assert.equal(sanitizeUrl('   '), null);
  });
});
