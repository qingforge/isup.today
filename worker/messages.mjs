// Interface strings for what the Worker writes in a person's language (alert messages), from the same dictionaries
// as the site (public/i18n/<id>.json) and through the same translate() as the browser.
import {translate} from '../public/translate.js';
import {baseLanguage,defaultLanguage} from '../public/registry.js';
import en from '../public/i18n/en.json' with {type:'json'};
import es from '../public/i18n/es.json' with {type:'json'};
import zh from '../public/i18n/zh.json' with {type:'json'};

// One entry per language in public/registry.js (test/unit/messages.test.mjs checks that none is missing).
export const dictionaries = {en, es, zh};

export function message(lang, key, values) {
  const id = baseLanguage(lang) || defaultLanguage;
  return translate({dictionary: dictionaries[id], lang: id, fallback: dictionaries[defaultLanguage], fallbackLang: defaultLanguage}, key, values);
}
// "from Europe", "在欧洲": where an alert's region is, as it reads inside a sentence.
export const fromRegion = (lang, region) => message(lang, 'alertFrom' + region[0].toUpperCase() + region.slice(1));
