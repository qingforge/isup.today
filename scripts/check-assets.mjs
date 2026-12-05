#!/usr/bin/env node
// Static integrity checks for public/:
//  1. every relative ES module import resolves to a file;
//  2. the service worker precache list covers every module reachable from index.html and only lists existing files;
//  3. the service worker cache name equals a content hash of the precached files (run with --fix to update it);
//  4. every /data/*.json path written in a module exists;
//  5. every i18n dictionary has English's keys, no key twice, plural forms its language has, and every key referenced by
//     data-copy* attributes;
//  6. stylesheets: design tokens are declared only in theme.css, no gradient-clipped text, and animations stop for
//     readers who ask for reduced motion.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const fix = process.argv.includes('--fix');
const errors = [];
const read = file => readFileSync(join(root, file), 'utf8');

const importPattern = /(?:import|export)\s[^'"`]*?from\s*['"](\.\/[^'"]+)['"]|import\(\s*['"](\.\/[^'"]+)['"]\s*\)|import\s*['"](\.\/[^'"]+)['"]/g;
function imports(file) {
  const out = [];
  for (const match of read(file).matchAll(importPattern)) out.push(join(dirname(file), match[1] || match[2] || match[3]));
  return out;
}

// 1 + reachability from index.html
const html = read('index.html');
const entries = [...html.matchAll(/<script[^>]*src="\/([^"]+\.js)"/g)].map(match => match[1]);
const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="\/([^"]+\.css)"/g)].map(match => match[1]);
const reachable = new Set();
const queue = [...entries];
while (queue.length) {
  const file = queue.pop();
  if (reachable.has(file)) continue;
  if (!existsSync(join(root, file))) {
    errors.push(`missing module: ${file}`);
    continue;
  }
  reachable.add(file);
  queue.push(...imports(file));
}
for (const file of readdirSync(root).filter(name => name.endsWith('.js') && name !== 'sw.js')) {
  for (const target of imports(file)) if (!existsSync(join(root, target))) errors.push(`${file}: import ${target} does not exist`);
}

// Bundled data files fetched by literal path must exist (a fetch of a missing snapshot only fails at run time).
for (const file of readdirSync(root).filter(name => name.endsWith('.js'))) {
  for (const match of read(file).matchAll(/['"](\/data\/[\w.-]+\.json)['"]/g)) {
    if (!existsSync(join(root, match[1]))) errors.push(`${file}: references missing data file ${match[1]}`);
  }
}

// Module preloads: every module reachable from index.html is announced up front so the browser fetches the
// whole graph in parallel instead of discovering it one import level at a time.
const htmlPath = join(root, 'index.html');
const preloadPattern = /<!-- modulepreload:start -->[\s\S]*?<!-- modulepreload:end -->/;
const preloadBlock = '<!-- modulepreload:start -->' +
  [...reachable].filter(file => !entries.includes(file)).sort().map(file => `<link rel="modulepreload" href="/${file}">`).join('') +
  '<!-- modulepreload:end -->';
let indexHtml = readFileSync(htmlPath, 'utf8');
const currentBlock = preloadPattern.exec(indexHtml)?.[0];
if (currentBlock !== preloadBlock) {
  if (fix) {
    indexHtml = currentBlock ? indexHtml.replace(preloadPattern, preloadBlock) : indexHtml.replace('</head>', preloadBlock + '\n</head>');
    writeFileSync(htmlPath, indexHtml);
    console.log('updated index.html module preloads');
  } else {
    errors.push('index.html module preloads are out of date (run: npm run check:assets -- --fix)');
  }
}

// 2 + 3
const swPath = join(root, 'sw.js');
let sw = readFileSync(swPath, 'utf8');
const listMatch = /const shell = \[([\s\S]*?)\];/.exec(sw);
const precached = [...listMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
for (const path of precached) {
  if (path !== '/' && !existsSync(join(root, path))) errors.push(`sw.js precaches missing file ${path}`);
}
for (const file of [...reachable, ...styles]) {
  if (!precached.includes('/' + file)) errors.push(`sw.js does not precache /${file} (reachable from index.html)`);
}
const hash = createHash('sha256');
for (const path of precached) hash.update(path).update(readFileSync(join(root, path === '/' ? 'index.html' : path)));
const version = 'isup-shell-' + hash.digest('hex').slice(0, 12);
const current = /const shellCache = '([^']+)'/.exec(sw)?.[1];
if (current !== version) {
  if (fix) {
    sw = sw.replace(/const shellCache = '[^']+'/, `const shellCache = '${version}'`);
    writeFileSync(swPath, sw);
    console.log(`updated sw.js shellCache ${current} -> ${version}`);
  } else {
    errors.push(`sw.js shellCache is ${current}, expected ${version} (run: npm run check:assets -- --fix)`);
  }
}

// 4
// Every language in public/registry.js has a dictionary with English's keys (English, the default, is the reference).
const {defaultLanguage, languageIds} = await import(new URL('../public/registry.js', import.meta.url));
const dictionaries = Object.fromEntries(languageIds.map(id => [id, JSON.parse(read(`i18n/${id}.json`))]));
const en = dictionaries[defaultLanguage];
const pluralSuffix = /_(zero|one|two|few|many)$/;
// JSON.parse keeps the last of two equal keys, so a reused key silently replaces an existing string.
for (const id of languageIds) {
  const file = `i18n/${id}.json`;
  const seen = new Set();
  for (const [, key] of read(file).matchAll(/^\s*"((?:[^"\\]|\\.)+)"\s*:/gm)) {
    if (seen.has(key)) errors.push(`i18n: ${file} defines "${key}" twice`);
    seen.add(key);
  }
  if (id === defaultLanguage) continue;
  for (const key of Object.keys(dictionaries[id])) if (!Object.hasOwn(en, key)) errors.push(`i18n: ${defaultLanguage}.json missing "${key}"`);
  for (const key of Object.keys(en)) if (!pluralSuffix.test(key) && !Object.hasOwn(dictionaries[id], key)) errors.push(`i18n: ${id}.json missing "${key}"`);
}
// Plural variants ("key_one", "key_few"...) need their "other" form ("key"), and only categories the language has.
for (const id of languageIds) {
  const categories = new Intl.PluralRules(id).resolvedOptions().pluralCategories;
  for (const key of Object.keys(dictionaries[id])) {
    const match = pluralSuffix.exec(key);
    if (!match) continue;
    const base = key.slice(0, -match[0].length);
    if (!Object.hasOwn(dictionaries[id], base)) errors.push(`i18n: ${id}.json has "${key}" without "${base}"`);
    if (!categories.includes(match[1])) errors.push(`i18n: ${id}.json has "${key}", but ${id} has no "${match[1]}" plural form`);
  }
}
// The Worker translates the shell's text through these attributes (worker/pages.mjs), so any interface text written
// in index.html must carry one; otherwise readers of every other language get it untranslated on first paint.
const han = /\p{Script=Han}/u;
for (const [, tag, attributes, text] of html.replace(/<head>[\s\S]*?<\/head>/, '').matchAll(/<([a-z][\w-]*)([^>]*)>([^<]*)/g)) {
  const has = name => new RegExp(`data-copy(?:-initial)?${name}=`).test(attributes);
  if (han.test(text) && !has('')) errors.push(`index.html: <${tag}> text "${text.trim().slice(0, 30)}" has no data-copy key`);
  for (const [, name] of attributes.matchAll(/\s(aria-label|placeholder)="([^"]*)"/g)) {
    const value = new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)[1];
    if (han.test(value) && !has('-' + name)) errors.push(`index.html: <${tag}> ${name} "${value.slice(0, 30)}" has no data-copy-${name} key`);
  }
}
// Han text and Latin letters or digits are separated by a space ("Microsoft Teams 的", "共 3 项"), as every string
// already is; placeholders and markup are left out of the comparison.
for (const id of languageIds) {
  for (const [key, text] of Object.entries(dictionaries[id])) {
    if (typeof text !== 'string') continue;
    const plain = text.replace(/\{[^}]*\}/g, '{}').replace(/<[^>]+>/g, '');
    const tight = /\p{Script=Han}[A-Za-z0-9]|[A-Za-z0-9]\p{Script=Han}/u.exec(plain);
    if (tight) errors.push(`i18n: ${id}.json "${key}" needs a space between Han and Latin text at "${tight[0]}"`);
  }
}
for (const match of html.matchAll(/data-copy(?:-initial)?(?:-placeholder|-aria-label)?="([^"]+)"/g)) {
  if (!Object.hasOwn(en, match[1])) errors.push(`i18n: index.html uses unknown key "${match[1]}"`);
}

// 6. Stylesheets.
// Colors are tokens declared once, in theme.css (loaded last, light and dark side by side). Another stylesheet declaring
// the same custom property either does nothing or silently forks the palette, so it is refused.
const css = Object.fromEntries(styles.map(file => [file, read(file).replace(/\/\*[\s\S]*?\*\//g, '')]));
const declared = text => new Set([...text.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:/g)].map(match => match[1]));
const tokens = declared(css['theme.css'] ?? '');
if (!tokens.size) errors.push('theme.css declares no design tokens');
for (const [file, text] of Object.entries(css)) {
  if (file === 'theme.css') continue;
  for (const name of declared(text)) if (tokens.has(name)) errors.push(`${file}: redeclares design token ${name} (tokens live in theme.css)`);
}
for (const [file, text] of Object.entries(css)) {
  // Large numbers and titles are solid colour: gradient-clipped text fails contrast checks and forced-colours modes.
  if (/background-clip\s*:\s*text/i.test(text)) errors.push(`${file}: uses background-clip:text (use a solid colour)`);
}
const animated = Object.entries(css).filter(([, text]) => /(?:^|[{;\s])animation(?:-name)?\s*:\s*(?!none)/.test(text)).map(([file]) => file);
const calmed = Object.values(css).some(text => /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{[^{}]*\*[^{}]*\{[^}]*animation\s*:\s*none/.test(text));
if (animated.length && !calmed) errors.push(`${animated.join(', ')} animate, but no prefers-reduced-motion rule turns animation off for every element`);

if (errors.length) {
  console.error(errors.map(error => '✗ ' + error).join('\n'));
  console.error(`\n${errors.length} asset problem(s) in ${relative(process.cwd(), root)}`);
  process.exit(1);
}
console.log(`✓ assets ok: ${reachable.size} modules, ${precached.length} precached files, ${Object.keys(en).length} i18n keys × ${languageIds.length} languages`);
