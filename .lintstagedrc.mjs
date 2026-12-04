// Pre-commit: format and lint only the staged files, so the hook stays fast (well under 10 s). Prettier skips what
// .prettierignore lists; ESLint only lints, it never rewrites code. C# goes through `dotnet format whitespace` on the
// API folder (no build needed), limited to the staged files.
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const api = fileURLToPath(new URL('apps/api', import.meta.url));
const quote = (file) => `"${file}"`;

export default {
  '*.{ts,tsx,mts,cts,js,mjs,cjs}': ['eslint --max-warnings 0 --no-warn-ignored', 'prettier --write --ignore-unknown'],
  '*.{json,yml,yaml,html,md,css}': 'prettier --write --ignore-unknown',
  'apps/api/**/*.cs': (files) =>
    `dotnet format whitespace "${api}" --folder --include ${files.map((file) => quote(relative(api, file))).join(' ')}`,
};
