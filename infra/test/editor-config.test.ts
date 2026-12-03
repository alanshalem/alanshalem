import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// Line endings and whitespace are decided once, at the repository root, so every editor on every platform (Windows
// included) writes what git stores: LF everywhere, binaries never touched. The settings mirror the current code so they
// change no file: two spaces by default, four in C#, tabs in the shell scripts and the Caddyfile.
const root = new URL('../../', import.meta.url);
const read = (path: string): string =>
  existsSync(new URL(path, root)) ? readFileSync(new URL(path, root), 'utf8') : '';

/** Lines without comments or blank lines, trimmed. */
const code = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

/** The `key = value` pairs of an .editorconfig section (`*` for `[*]`), or undefined when the section is missing. */
function section(text: string, name: string): Map<string, string> | undefined {
  const lines = code(text);
  const start = lines.indexOf(`[${name}]`);
  if (start < 0) return undefined;
  const pairs = new Map<string, string>();
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('[')) break;
    const [key, value] = line.split('=').map((part) => part.trim());
    pairs.set(key!, value!);
  }
  return pairs;
}

describe('.gitattributes', () => {
  const rules = code(read('.gitattributes'));

  it('normalizes every text file to LF before any other rule', () => {
    assert.equal(rules[0], '* text=auto eol=lf');
  });

  it('marks every binary format the repo stores or may store as binary', () => {
    for (const extension of [
      'png',
      'jpg',
      'jpeg',
      'gif',
      'webp',
      'avif',
      'ico',
      'woff',
      'woff2',
      'mp4',
      'webm',
      'pdf',
    ]) {
      assert.ok(rules.includes(`*.${extension} binary`), `*.${extension} binary`);
    }
  });
});

describe('.editorconfig', () => {
  const text = read('.editorconfig');

  it('is the root config, so no editor setting from a parent folder leaks in', () => {
    assert.equal(code(text)[0], 'root = true');
  });

  it('writes UTF-8, LF, a final newline and no trailing spaces, indented with two spaces by default', () => {
    assert.deepEqual(
      section(text, '*'),
      new Map([
        ['charset', 'utf-8'],
        ['end_of_line', 'lf'],
        ['insert_final_newline', 'true'],
        ['trim_trailing_whitespace', 'true'],
        ['indent_style', 'space'],
        ['indent_size', '2'],
      ]),
    );
  });

  it('keeps the indentation the code already uses: four spaces in C#, tabs in shell scripts and the Caddyfile', () => {
    assert.equal(section(text, '*.cs')?.get('indent_size'), '4');
    assert.equal(section(text, '*.sh')?.get('indent_style'), 'tab');
    assert.equal(section(text, 'Caddyfile')?.get('indent_style'), 'tab');
  });

  it('keeps the trailing double space of Markdown hard line breaks', () => {
    assert.equal(section(text, '*.md')?.get('trim_trailing_whitespace'), 'false');
  });
});
