import js from '@eslint/js';
import globals from 'globals';
import {languageIds} from './public/registry.js';

// Language is data, never a branch: code asks for "the string or name in this language" (translate(), localName(),
// cloudName(), the registry's per-language fields) instead of testing for one language. These selectors catch
// comparisons with, prefix checks for and properties named after a language code.
const code = languageIds.join('|');
const languageBranch = 'Write the language-specific part as data (i18n dictionaries, a names map, a field in public/registry.js) instead of testing for a language.';
const languageRules = ['error',
  {selector: `BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(${code})(-.*)?$/]`, message: languageBranch},
  {selector: `CallExpression[callee.property.name=/^(startsWith|includes)$/] > Literal.arguments[value=/^(${code})(-.*)?$/]`, message: languageBranch},
  {selector: `MemberExpression[computed=false][property.name=/^(${code})$/]`, message: languageBranch},
];
// The visitor's location never chooses their language or their default view (a VPN user, or an engineer abroad, would
// be misjudged); language comes from ?lang=, the saved setting or Accept-Language, and the home page is the global view.
const visitorLocation = [
  {selector: 'MemberExpression[property.name=/^(country|city|region|regionCode|continent|latitude|longitude|postalCode|timezone)$/][object.property.name="cf"]',
    message: 'Do not read the visitor\'s location from request.cf: language and default views never follow where a visitor is.'},
  {selector: 'Literal[value=/^cf-ipcountry$/i]', message: 'Do not read the visitor\'s country: language and default views never follow where a visitor is.'},
];
// Egress checks run in the visitor's browser against each service; a Worker fetching an echo would report Cloudflare's
// address instead of the visitor's exit.
const egressEcho = [
  {selector: 'Literal[value=/\\/cdn-cgi\\/trace/]', message: 'The Worker must not fetch /cdn-cgi/trace echoes: egress checks run in the visitor\'s browser.'},
  {selector: 'TemplateElement[value.raw=/\\/cdn-cgi\\/trace/]', message: 'The Worker must not fetch /cdn-cgi/trace echoes: egress checks run in the visitor\'s browser.'},
];

// Browsers throw on storage access when it is disabled (private modes, blocked cookies); every read and write sits in a
// try block so the page keeps working with session-only state.
const storageInTry = {
  meta: {type: 'problem', messages: {bare: '{{name}} throws when storage is disabled; access it inside a try block.'}},
  create(context) {
    return {
      'MemberExpression[object.name=/^(localStorage|sessionStorage)$/]'(node) {
        for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
          if (parent.type === 'TryStatement' && parent.block === child) return;
          if (/Function/.test(parent.type)) break;
        }
        context.report({node, messageId: 'bare', data: {name: node.object.name}});
      },
    };
  },
};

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
    files: ['scripts/**/*.mjs', 'pipeline/**/*.mjs', 'test/**/*.{js,mjs}', 'eval/**/*.mjs', '*.config.js'],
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
    files: ['public/**/*.js'],
    plugins: {local: {rules: {'storage-in-try': storageInTry}}},
    rules: {'no-restricted-syntax': [...languageRules, ...visitorLocation], 'local/storage-in-try': 'error'},
  },
  {
    files: ['worker/**/*.mjs'],
    rules: {'no-restricted-syntax': [...languageRules, ...visitorLocation, ...egressEcho]},
  },
];
