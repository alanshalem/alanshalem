import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { gridIndex } from '../src/components/rovingGrid.ts';
import { editorActions, toolbarLabels } from '../src/editor/actions.ts';
import { rovingIndex } from '../src/editor/roving.ts';
import { ariaKeyShortcut, rememberKey, tabLeavesEditor, type KeyLike } from '../src/editor/shortcuts.ts';
import { i18nFor, uiLangButtonName } from '../src/i18n/i18n.ts';
import { langCode, LANGS } from '../src/languages.ts';
import { pageTitle, type PageView } from '../src/navigation/pageTitle.ts';

/* Accessibility by construction: pure rules the UI uses as they are. */

const key = (k: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

describe('WCAG 2.5.3: the accessible name starts with the visible text', () => {
  for (const ui of LANGS) {
    const i18n = i18nFor(ui);

    it(`UI language selector (${ui}): "ES – Español"`, () => {
      for (const lang of LANGS) {
        const name = uiLangButtonName(lang, i18n.t);
        assert.ok(name.startsWith(`${langCode(lang)} – `), name);
        assert.ok(name.endsWith(i18n.t(`lang.label.${lang}`)), name);
      }
    });

    it(`editor toolbar buttons (${ui}): name = the visible text, then the description`, () => {
      for (const action of editorActions('es').filter((candidate) => candidate.toolbar)) {
        const { face, name } = toolbarLabels(action, i18n.t);
        assert.ok(name.startsWith(face), `${action.id}: "${name}" does not start with "${face}"`);
        assert.ok(name.includes(i18n.t(action.label)), `${action.id}: the description is missing in "${name}"`);
      }
    });
  }

  it('examples: H2, 1. and a face that already is the start of the name', () => {
    const { t } = i18nFor('es');
    const byId = (id: string) => editorActions('es').find((action) => action.id === id)!;
    assert.deepEqual(toolbarLabels(byId('heading'), t), { face: 'H2', name: 'H2 – Título' });
    assert.deepEqual(toolbarLabels(byId('numberedList'), t), { face: '1.', name: '1. – Lista numerada' });
    assert.deepEqual(toolbarLabels(byId('figure'), t), { face: 'Figura', name: 'Figura con epígrafe' });
  });
});

describe('the shortcut, apart from the name: aria-keyshortcuts', () => {
  it('Control on Windows/Linux, Meta on Mac; the letter in uppercase', () => {
    assert.equal(ariaKeyShortcut({ key: 'x', mod: true, shift: true }, false), 'Control+Shift+X');
    assert.equal(ariaKeyShortcut({ key: 'b', mod: true }, true), 'Meta+B');
    assert.equal(ariaKeyShortcut({ key: 'Enter', mod: true, shift: true }, false), 'Control+Shift+Enter');
  });
});

describe('editor toolbar: a single Tab stop (roving tabindex) with arrows, Home and End', () => {
  it('arrows move forward and back, wrapping around', () => {
    assert.equal(rovingIndex(key('ArrowRight'), 0, 5), 1);
    assert.equal(rovingIndex(key('ArrowRight'), 4, 5), 0);
    assert.equal(rovingIndex(key('ArrowLeft'), 0, 5), 4);
    assert.equal(rovingIndex(key('ArrowLeft'), 3, 5), 2);
  });

  it('Home and End go to the first and the last', () => {
    assert.equal(rovingIndex(key('Home'), 3, 5), 0);
    assert.equal(rovingIndex(key('End'), 1, 5), 4);
  });

  it('other keys and modifier combinations do not move (they are left to the shortcuts)', () => {
    assert.equal(rovingIndex(key('Tab'), 1, 5), null);
    assert.equal(rovingIndex(key('a'), 1, 5), null);
    assert.equal(rovingIndex(key('ArrowRight', { ctrlKey: true }), 1, 5), null);
    assert.equal(rovingIndex(key('Home', { altKey: true }), 1, 5), null);
  });

  it('without buttons there is nowhere to go', () => {
    assert.equal(rovingIndex(key('ArrowRight'), 0, 0), null);
  });
});

describe('hero thumbnail grid: one Tab stop and two-dimensional arrows', () => {
  // 7 thumbnails in 3 columns:  0 1 2 / 3 4 5 / 6
  it('left, right, Home and End: same as the editor toolbar (roving.ts)', () => {
    for (const [k, from] of [
      ['ArrowRight', 2],
      ['ArrowRight', 6],
      ['ArrowLeft', 0],
      ['Home', 4],
      ['End', 1],
    ] as const) {
      assert.equal(gridIndex(key(k), from, 7, 3), rovingIndex(key(k), from, 7), `${k} from ${from}`);
    }
  });

  it('down and up jump one row', () => {
    assert.equal(gridIndex(key('ArrowDown'), 1, 7, 3), 4);
    assert.equal(gridIndex(key('ArrowUp'), 4, 7, 3), 1);
  });

  it('down into an incomplete row goes to the last thumbnail', () => {
    assert.equal(gridIndex(key('ArrowDown'), 5, 7, 3), 6);
    assert.equal(gridIndex(key('ArrowDown'), 3, 7, 3), 6);
  });

  it('at the top or bottom edge it stays (the key is still consumed: the page does not scroll)', () => {
    assert.equal(gridIndex(key('ArrowUp'), 2, 7, 3), 2);
    assert.equal(gridIndex(key('ArrowDown'), 6, 7, 3), 6);
    assert.equal(gridIndex(key('ArrowDown'), 4, 6, 3), 4);
  });

  it('a single column (narrow screen): down and up move one at a time', () => {
    assert.equal(gridIndex(key('ArrowDown'), 0, 3, 1), 1);
    assert.equal(gridIndex(key('ArrowUp'), 2, 3, 1), 1);
    assert.equal(gridIndex(key('ArrowDown'), 0, 3, 0), 1);
  });

  it('other keys, modifiers or no thumbnails: untouched', () => {
    assert.equal(gridIndex(key('Enter'), 1, 7, 3), null);
    assert.equal(gridIndex(key('ArrowDown', { ctrlKey: true }), 1, 7, 3), null);
    assert.equal(gridIndex(key('ArrowUp', { altKey: true }), 4, 7, 3), null);
    assert.equal(gridIndex(key('ArrowDown'), 0, 0, 3), null);
  });
});

describe('WCAG 2.1.2: Esc and then Tab leaves the editor (even with the caret in a list)', () => {
  it('Tab or Shift+Tab right after Esc lets focus out', () => {
    assert.equal(tabLeavesEditor(key('Tab'), 'Escape'), true);
    assert.equal(tabLeavesEditor(key('Tab', { shiftKey: true }), 'Escape'), true);
  });

  it('pressing Shift (for Shift+Tab) does not erase the Esc; any other key does', () => {
    assert.equal(rememberKey('Escape', 'Shift'), 'Escape');
    assert.equal(rememberKey('Escape', 'Control'), 'Escape');
    assert.equal(rememberKey('Escape', 'a'), 'a');
    assert.equal(rememberKey(null, 'Escape'), 'Escape');
  });

  it('Tab without a previous Esc still nests the list', () => {
    assert.equal(tabLeavesEditor(key('Tab'), null), false);
    assert.equal(tabLeavesEditor(key('Tab'), 'a'), false);
    assert.equal(tabLeavesEditor(key('a'), 'Escape'), false);
  });
});

describe('WCAG 2.4.2: a different document title per view', () => {
  const views: PageView[] = [
    { name: 'posts' },
    { name: 'new' },
    { name: 'edit', title: 'Hola mundo' },
    { name: 'settings' },
    { name: 'publish' },
    { name: 'reads' },
    { name: 'audit' },
    { name: 'system' },
    { name: 'login' },
  ];

  it('in Spanish', () => {
    const { t } = i18nFor('es');
    assert.deepEqual(
      views.map((view) => pageTitle(view, t)),
      [
        'Posts · Admin',
        'Nuevo post · Admin',
        'Editar: Hola mundo · Admin',
        'Ajustes · Admin',
        'Publicación · Admin',
        'Lecturas · Admin',
        'Registro de acciones · Admin',
        'Sistema · Admin',
        'Entrar · Admin',
      ],
    );
  });

  it('in English', () => {
    const { t } = i18nFor('en');
    assert.equal(pageTitle({ name: 'edit', title: 'Hello' }, t), 'Edit: Hello · Admin');
    assert.equal(pageTitle({ name: 'settings' }, t), 'Settings · Admin');
    assert.equal(pageTitle({ name: 'reads' }, t), 'Reads · Admin');
    assert.equal(pageTitle({ name: 'audit' }, t), 'Audit log · Admin');
  });

  it('a post without a title uses "(sin título)" and extra spaces do not count', () => {
    const { t } = i18nFor('es');
    assert.equal(pageTitle({ name: 'edit', title: '   ' }, t), 'Editar: (sin título) · Admin');
    assert.equal(pageTitle({ name: 'edit', title: ' Hola ' }, t), 'Editar: Hola · Admin');
  });

  it('all different from each other', () => {
    const { t } = i18nFor('es');
    const titles = views.map((view) => pageTitle(view, t));
    assert.equal(new Set(titles).size, titles.length);
  });
});

/* Contrast computed with the real tokens (tokens.css + admin.css). */
const css = ['../../../packages/tokens/src/tokens.css', '../src/admin.css']
  .map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))
  .join('\n');
const variables = new Map<string, string>();
for (const [, name = '', value = ''] of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
  if (!variables.has(name)) variables.set(name, value.trim());
}
const resolve = (value: string): string => {
  const reference = /^var\((--[\w-]+)\)$/.exec(value.trim());
  return reference?.[1] ? resolve(variables.get(reference[1]) ?? '') : value.trim();
};
const luminance = (hex: string): number => {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const channel = parseInt(full.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [high, low] = [luminance(resolve(a)), luminance(resolve(b))].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};
/**
 * The top-level rules (not indented inside an at-rule), as [selector list, declaration block]. The selector list is
 * whitespace-normalized, so a list split over several lines reads `a, b, c` as when it fits on one.
 */
const rules: Array<[string, string]> = [];
for (const [, raw = '', body = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const lines = (raw.split(';').at(-1) ?? '').split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0 || /^\s/.test(lines[0]!)) continue;
  rules.push([lines.join(' ').replace(/\s+/g, ' ').trim(), body]);
}
/** The declaration block of the first top-level rule whose whole selector list is exactly `selector`. */
const ruleBody = (selector: string): string => rules.find(([list]) => list === selector)?.[1] ?? '';

/** The declarations of an admin.css rule by its exact selector (`.hero-tile-mark`). */
const declarations = (selector: string): Map<string, string> => {
  const body = ruleBody(selector);
  return new Map(
    [...body.matchAll(/([\w-]+):\s*([^;]+);/g)].map(([, property = '', value = '']) => [property, value.trim()]),
  );
};

/* WCAG 1.4.3: the hero thumbnail marks sit over the photo, so they carry their own solid background. */
describe('WCAG 1.4.3: marks over the hero thumbnails ≥ 4.5:1 (solid background, not the photo)', () => {
  const base = declarations('.hero-tile-mark');

  it('the marks background is a solid token color', () => {
    assert.match(base.get('background') ?? '', /^var\(--[\w-]+\)$/);
    assert.match(resolve(base.get('background') ?? ''), /^#[0-9a-f]{3,6}$/i);
  });

  for (const selector of ['.hero-tile-mark', '.hero-tile-mark-warning']) {
    it(`${selector}: text against the mark background`, () => {
      const color = declarations(selector).get('color') ?? '';
      assert.notEqual(color, '', `${selector} without color`);
      const ratio = contrast(color, base.get('background') ?? '');
      assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
    });
  }
});

/* WCAG 1.4.11: field borders are computed with the real tokens (tokens.css + admin.css). */
describe('WCAG 1.4.11: input/select/textarea borders ≥ 3:1', () => {
  it('the fields rule uses --field-border', () => {
    const rule = ruleBody("input:not([type='file']), textarea, select");
    assert.match(rule, /border: var\(--border-hairline\) solid var\(--field-border\)/);
  });

  for (const background of ['--bg-surface', '--bg-surface-alt', '--bg-page']) {
    it(`--field-border against ${background}`, () => {
      const ratio = contrast('var(--field-border)', `var(${background})`);
      assert.ok(ratio >= 3, `${ratio.toFixed(2)}:1`);
    });
  }

  it('on focus the border changes (and differs from the resting one) over the focused background', () => {
    const focus = ruleBody('input:focus, textarea:focus, select:focus');
    const border = /border-color: (var\([\w-]+\))/.exec(focus)?.[1] ?? '';
    assert.ok(border !== '' && resolve(border) !== resolve('var(--field-border)'), focus);
    assert.ok(contrast(border, 'var(--bg-surface-alt)') >= 3);
    assert.ok(contrast(border, 'var(--field-border)') >= 1.5);
  });
});

/* WCAG 1.4.3 and 1.4.11 on the new screens: the status chips are text, the chart bars and the legend are graphics. */
describe('contrast of the audit, system, publish and reads screens', () => {
  for (const color of ['--ok', '--danger', '--link-accent', '--text-tertiary', '--text-secondary']) {
    it(`${color} as text over the page background ≥ 4.5:1 (chips, facts, dates)`, () => {
      const ratio = contrast(`var(${color})`, 'var(--bg-page)');
      assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
    });
  }

  it('the chips use those same colors and no other', () => {
    assert.equal(declarations('.chip.tone-ok').get('color'), 'var(--ok)');
    assert.equal(declarations('.chip.tone-bad').get('color'), 'var(--danger)');
    assert.equal(declarations('.chip.tone-busy').get('color'), 'var(--link-accent)');
  });

  it('the chart bars (Spanish solid, English hatched) and the axis are ≥ 3:1 over the page', () => {
    assert.equal(declarations('.reads-bar-es').get('fill'), 'var(--dataviz-blue)');
    for (const color of ['--dataviz-blue', '--dataviz-green', '--text-tertiary']) {
      const ratio = contrast(`var(${color})`, 'var(--bg-page)');
      assert.ok(ratio >= 3, `${color} ${ratio.toFixed(2)}:1`);
    }
  });

  it('the two languages differ by pattern too, not only by color (WCAG 1.4.1)', () => {
    assert.match(
      readFileSync(new URL('../src/reads/ReadsChart.tsx', import.meta.url), 'utf8'),
      /<pattern\s+id="reads-en-pattern"/,
    );
    assert.match(ruleBody('.reads-swatch-en'), /repeating-linear-gradient/);
  });

  it('the publish badge keeps its 44 px target', () => {
    assert.equal(declarations('.publish-badge').get('min-height'), '2.75rem');
    assert.equal(declarations('.publish-badge').get('min-width'), '2.75rem');
  });
});
