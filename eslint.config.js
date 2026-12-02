import js from '@eslint/js';
import globals from 'globals';
import {languageIds} from './public/registry.js';

// Language is data, never a branch: code asks for "the string or name in this language" (translate(), localName(),
// cloudName(), the registry's per-language fields) instead of testing for one language. These selectors catch
// comparisons with, prefix checks for and properties named after a language code (docs/global-design.zh-CN.md, P1).
const code = languageIds.join('|');
const languageBranch = 'Write the language-specific part as data (i18n dictionaries, a names map, a field in public/registry.js) instead of testing for a language.';
const languageRules = ['error',
  {selector: `BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(${code})(-.*)?$/]`, message: languageBranch},
  {selector: `CallExpression[callee.property.name=/^(startsWith|includes)$/] > Literal.arguments[value=/^(${code})(-.*)?$/]`, message: languageBranch},
  {selector: `MemberExpression[computed=false][property.name=/^(${code})$/]`, message: languageBranch},
];

// Correctness-focused rules. The code base uses a compact house style, so formatting is not enforced here.
export default [
  {ignores: ['node_modules/', '.wrangler/', 'dist/', 'docs/', 'test-results/', 'playwright-report/', 'pipeline/target/']},
  js.configs.recommended,
  {
    files: ['public/**/*.js'],
    languageOptions: {ecmaVersion: 2025, sourceType: 'module', globals: {...globals.browser}},
  },
  {
    files: ['public/sw.js'],
    languageOptions: {sourceType: 'script', globals: {...globals.serviceworker}},
  },
  {
    files: ['worker/**/*.mjs'],
    languageOptions: {ecmaVersion: 2025, sourceType: 'module', globals: {...globals.serviceworker, HTMLRewriter: 'readonly'}},
  },
  {
    files: ['scripts/**/*.mjs', 'pipeline/**/*.mjs', 'test/**/*.{js,mjs}', '*.config.js'],
    languageOptions: {ecmaVersion: 2025, sourceType: 'module', globals: {...globals.node}},
  },
  {
    // Playwright specs run in Node but pass callbacks to page.evaluate() that run in the browser.
    files: ['test/e2e/**/*.js'],
    languageOptions: {globals: {...globals.node, ...globals.browser}},
  },
  {
    rules: {
      'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true}],
      'no-empty': ['error', {allowEmptyCatch: true}],
      eqeqeq: ['error', 'always', {null: 'ignore'}],
      'no-var': 'error',
      // Control characters are matched deliberately when sanitising untrusted text.
      'no-control-regex': 'off',
      // Errors carry a structured {traceReason} cause that the UI reads; that is intentional.
      'preserve-caught-error': 'off',
      'prefer-const': ['error', {destructuring: 'all'}],
    },
  },
  {
    files: ['public/**/*.js', 'worker/**/*.mjs'],
    rules: {'no-restricted-syntax': languageRules},
  },
];
