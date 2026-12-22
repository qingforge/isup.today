// Where each service says it may be used, set against the country the service sees this browser's exit in. The lists
// are the providers' own published policies, copied as ISO 3166 codes on the date in `checked`; a listed country says
// only that the policy covers it. Providers also judge the account's country, billing and organisation, which no web
// page can see, so the page shows the comparison with its source and never calls a service usable or blocked.
// Pure functions only (test/unit/service-regions.test.mjs).
const codes = text=>text.split(' ');

export const regionPolicies = {
  // "Territories and dependencies of a listed country are also supported"; Ukraine is listed without five regions.
  anthropic:{kind:'allow',name:'Anthropic',source:'https://www.anthropic.com/supported-countries',checked:'2026-12-21',
    effective:'2026-11-12',territories:true,partial:['UA'],caveat:'regionCaveatAnthropic',codes:codes('AD AE AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BZ CA CD CF CG CH CI CL CM CO CR CV CY CZ DE '+
    'DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IS IT JM JO '+
    'JP KE KG KH KI KM KN KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MN MR MT MU MV MW MX MY MZ NA NE '+
    'NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SZ TD '+
    'TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VN VU WS ZA ZM ZW')},
  // One list for ChatGPT and the API, territories named one by one; Ukraine "with certain exceptions".
  openai:{kind:'allow',name:'OpenAI',source:'https://help.openai.com/en/articles/7947663-chatgpt-supported-countries',
    checked:'2026-12-21',partial:['UA'],caveat:'regionCaveatOpenai',codes:codes('AD AE AF AG AL AM AO AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT BW BZ CA CD CF CG CH CI CL CM CO '+
    'CR CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GF GH GL GM GN GP GQ GR GT GW GY HN HR HT HU '+
    'ID IE IL IN IQ IS IT JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML '+
    'MM MN MQ MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PM PS PT PW PY QA RE RO RS RW SA '+
    'SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SZ TD TF TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VN '+
    'VU WF WS YE YT ZA ZM ZW')},
  // Antigravity's own list (it differs from the Gemini API's); Ukraine "supported territories" only.
  antigravity:{kind:'allow',name:'Google',source:'https://antigravity.google/docs/faq',checked:'2026-12-21',partial:['UA'],
    caveat:'regionCaveatGoogle',codes:codes('AE AG AI AL AM AO AQ AR AS AT AU AW AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BZ CA CC CD CF CG CH CI CK '+
    'CL CM CO CR CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GG GH GI GL GM GN GQ GR '+
    'GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR '+
    'LS LT LU LV LY MA ME MG MH MK ML MN MO MP MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PG PH '+
    'PK PL PM PN PR PS PT PW PY QA RO RS RW SA SB SC SD SE SG SH SI SK SL SN SO SR SS ST SV SZ TC TD TG TH TJ TK TL TM TN TO '+
    'TR TT TV TW TZ UA UG UM US UY UZ VC VE VG VI VN VU WF WS XK YE ZA ZM ZW')},
  // GitHub publishes the destinations Copilot may not be exported to, not a list of supported ones. Crimea/Sevastopol
  // and the separatist areas of Donetsk and Luhansk are named as regions of Ukraine.
  github:{kind:'deny',name:'GitHub',source:'https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls',
    checked:'2026-12-21',partial:['UA'],caveat:'regionCaveatGithub',codes:codes('BY CU IR KP RU')},
};

// Which policy a service check (service-profiles.js) is compared with. Bedrock and Vertex AI publish none by country.
export const servicePolicies = {claude:'anthropic',chatgpt:'openai',openai:'openai',antigravity:'antigravity',copilot:'github'};

// Dependencies that ISO 3166 codes separately, by the country they belong to. Used only where a policy says its
// territories follow the listed country; freely associated states (Cook Islands, Niue) and Hong Kong and Macao are not
// dependencies here.
const dependencies = {
  US:'AS GU MP PR UM VI',GB:'AI BM FK GG GI GS IM IO JE KY MS PN SH TC VG',
  FR:'BL GF GP MF MQ NC PF PM RE TF WF YT',NL:'AW BQ CW SX',DK:'FO GL',NO:'BV SJ',FI:'AX',AU:'CC CX HM NF',NZ:'TK',
};
const sovereignOf = new Map(Object.entries(dependencies).flatMap(([owner,list])=>codes(list).map(code=>[code,owner])));

// Cloudflare reports XX when it cannot place an address and T1 for Tor; neither is a country.
export const placeable = country=>typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX';

// One country against one policy: listed, territory (follows a listed country), partial (listed with regional
// exceptions the country alone cannot settle), unlisted, restricted (on a deny list), clear (not on it), or unknown.
export function countryPolicy(policy, country) {
  if (!placeable(country)) return {state:'unknown'};
  if (policy.partial?.includes(country)) return {state:'partial'};
  if (policy.kind === 'deny') return {state:policy.codes.includes(country) ? 'restricted' : 'clear'};
  if (policy.codes.includes(country)) return {state:'listed'};
  const owner = policy.territories && sovereignOf.get(country);
  return owner && policy.codes.includes(owner) ? {state:'territory',via:owner} : {state:'unlisted'};
}

// Every country the service saw the exits in. One unlisted or restricted country decides the summary, since the
// service may see any of them; unknown countries are listed but do not count towards it.
export function regionSupport(policy, countries) {
  const rows = [...new Set(countries)].map(country=>({country,...countryPolicy(policy,country)}));
  const known = rows.filter(row=>row.state !== 'unknown');
  const state = !known.length ? 'unknown' : known.some(row=>['unlisted','restricted'].includes(row.state)) ? 'outside' :
    known.some(row=>row.state === 'partial') ? 'partial' : 'covered';
  return {state,rows};
}

// Each exit IP a service saw, placed twice: by Cloudflare at the service's own edge (`edge`, trace loc), which is the
// placement the service itself acts on, and by the site's IP database (`ipdb`). IPs placed alike are grouped, so a
// rotating pool reads as one line. One IP placed outside the policy by either source puts the whole service outside:
// a service that sees several exits may act on any of them, and two geolocation sources disagreeing is no reason to
// trust the reassuring one. `outside` lists every such IP with the country and the source that placed it there.
const outsideStates = ['unlisted','restricted'];
export function exitRegions(policy, exits) {
  const groups = new Map();
  for (const {ip, edge, ipdb} of exits) {
    const at = placeable(edge) ? edge : undefined, db = placeable(ipdb) ? ipdb : undefined;
    const key = (at || '') + '|' + (db || '');
    if (!groups.has(key)) {
      const country = at || db;
      const decided = countryPolicy(policy, country);
      const other = at && db && db !== at ? countryPolicy(policy, db) : undefined;
      const conflict = Boolean(other && other.state !== decided.state);
      groups.set(key, {edge:at, ipdb:db, country, from:at ? 'edge' : db ? 'ipdb' : undefined, ...decided, ips:[], conflict,
        ipdbState:other?.state, outside:outsideStates.includes(decided.state) || outsideStates.includes(other?.state)});
    }
    if (!groups.get(key).ips.includes(ip)) groups.get(key).ips.push(ip);
  }
  const list = [...groups.values()].sort((a, b)=>b.ips.length - a.ips.length);
  const outside = list.flatMap(group=>group.ips.flatMap(ip=>[
    ...(outsideStates.includes(group.state) ? [{ip, country:group.country, from:group.from}] : []),
    ...(outsideStates.includes(group.ipdbState) ? [{ip, country:group.ipdb, from:'ipdb'}] : []),
  ]));
  const {state} = regionSupport(policy, list.flatMap(group=>group.country ? [group.country] : []));
  return {state:outside.length ? 'outside' : state, groups:list, outside};
}
