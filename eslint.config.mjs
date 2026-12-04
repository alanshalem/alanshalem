// ESLint for the TypeScript and JavaScript of every workspace: the typescript-eslint recommended rules, without type
// information (fast enough for the pre-commit hook). Formatting is Prettier's job. Astro components are formatted by
// Prettier but not linted (no Astro ESLint plugin yet). The pre-commit hook lints the staged files (lint-staged); CI and
// `pnpm ci:local` lint the whole repo (`pnpm lint`).
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/node_modules/', '**/dist/', '**/.astro/', 'apps/api/', 'assets/', '.claude/', '.github/skills/'],
  },
  {
    files: ['**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    extends: [tseslint.configs.recommended],
    rules: {
      // An underscore marks a value dropped on purpose, e.g. a key removed with a rest destructuring.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Astro's generated type entry point references its types with a triple-slash directive.
    files: ['**/*.d.ts'],
    rules: { '@typescript-eslint/triple-slash-reference': 'off' },
  },
  {
    // Test fakes walk their own DOM-like trees starting from `this`.
    files: ['**/test/**'],
    rules: { '@typescript-eslint/no-this-alias': 'off' },
  },
);
