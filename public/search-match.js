// How well a search entry answers what was typed. Pure and DOM-free (test/unit/search-match.test.mjs): shell.js passes
// the entry's texts and lists the best matches first.
const letter=/[\p{L}\p{N}]/u;
// Scripts written without spaces: any character can start a word.
const unspaced=/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u;

function startsWord(text,query) {
  if (unspaced.test(query[0])) return text.includes(query);
  for (let at=text.indexOf(query); at>=0; at=text.indexOf(query,at+1)) {
    if (!at || !letter.test(text[at-1]) || unspaced.test(text[at-1])) return true;
  }
  return false;
}

// 0 for no match, up to 5 for the entry's own name. A name and the words listed for the entry count wherever the query
// is in them ("hub" finds GitHub). What only surrounds it, its description and its group's title, counts from the start
// of a word, or "ping" would find every shop under "Payments & shopping".
export function relevance(query,{names=[],words=[],about=[]}) {
  const typed=query.toLowerCase();
  const [own,listed,around]=[names,words,about].map(list=>list.filter(Boolean).map(text=>text.toLowerCase()));
  if (own.includes(typed)) return 5;
  if (own.some(text=>startsWord(text,typed))) return 4;
  if (listed.some(text=>startsWord(text,typed))) return 3;
  if ([...own,...listed].some(text=>text.includes(typed))) return 2;
  return around.some(text=>startsWord(text,typed))?1:0;
}

// What a question is about: "is github down?", "github status" and "github 挂了吗" ask about "github". '' for a search that
// asks nothing.
export function askedAbout(query) {
  const subject=query.replace(/[?？!！¿¡]+/g,' ').trim()
    .replace(/^(?:(?:is|are|está)\s+(?:caíd[oa]\s+)?|estado de\s+)/i,'')
    .replace(/\s+(?:(?:is\s+)?(?:down|up|working|offline)|outage|status|(?:está\s+)?caíd[oa])(?:\s+(?:right now|now|today|ahora|hoy))?$/i,'')
    .replace(/\s*(?:是不是|是否)?(?:挂|崩|宕机|故障|状态|打不开|用不了)了?[吗么]?$/,'').trim();
  return subject===query?'':subject;
}
