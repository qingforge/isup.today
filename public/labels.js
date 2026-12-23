// Names in the page's language.
import {countryName,listSeparator,withNote} from './registry.js';

// Joins names the way the language does.
export const joinNames = names => names.join(listSeparator(document.documentElement.lang));

export function countryLabel(country) {
  const lang=document.documentElement.lang;
  const name=countryName(country,lang);
  return name ? withNote(name,country,lang) : '';
}
export const countryList = codes => joinNames((codes || []).map(countryLabel));
