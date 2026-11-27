import js from '@eslint/js';
import globals from 'globals';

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
];
