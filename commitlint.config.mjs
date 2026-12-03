// Commit messages follow Conventional Commits (type(scope): summary), checked by the commit-msg hook. The scopes in
// use are listed in AGENTS.md; any scope is accepted. Two rules of the shared config are off to match the history:
// summaries may start with a proper noun ("English comments...", "TeX formulas...") and body bullets are not wrapped
// at 100 characters.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'subject-case': [0],
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
};
