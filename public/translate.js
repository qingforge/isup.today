// The one translation function, shared by the browser (public/shell.js) and the Worker (alert messages,
// worker/messages.mjs), so both follow the same plural and fallback rules.
//
// Plural forms follow each language's own rules (Intl.PluralRules: zero, one, two, few, many, other). A string with
// {n} may have variants such as "key_one" or "key_few"; "key" itself is the "other" form. Forms are only taken from
// the dictionary that supplies the string, so a language without a "one" form (Chinese) never borrows English's.
const pluralRules = new Map();
export function pluralCategory(lang, n) {
  if (!pluralRules.has(lang)) pluralRules.set(lang, new Intl.PluralRules(lang));
  return pluralRules.get(lang).select(n);
}
// dictionary/lang: the wanted language; fallback/fallbackLang: the default language, which fills any key it lacks.
export function translate({dictionary, lang, fallback, fallbackLang}, key, values = {}) {
  const [source, sourceLang] = dictionary && Object.hasOwn(dictionary, key) ? [dictionary, lang] : [fallback || {}, fallbackLang];
  const category = typeof values.n === 'number' && Number.isFinite(values.n) ? pluralCategory(sourceLang, values.n) : 'other';
  const template = (category !== 'other' && source[key + '_' + category]) || source[key] || key;
  return template.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}
