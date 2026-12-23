// What any website can read about this browser, set side by side: the HTTP exit, and each signal a site can compare
// with it. Every row names what it was compared with and stays "not checked" until its probe has run; nothing here is
// scored. Comparisons need one exit country; when IPv4 and IPv6 leave from different countries, they stay unknown.

const country = value => typeof value === 'string' && /^[A-Z]{2}$/.test(value) ? value : undefined;

export function exitCountry(profiles) {
  const countries = [...new Set(profiles.map(profile=>country(profile?.countryCode)).filter(Boolean))];
  return countries.length === 1 ? countries[0] : undefined;
}

function compare(choices, value) {
  if (!choices?.length || !value) return 'unknown';
  return choices.includes(value) ? 'match' : 'differs';
}

// exits: [{ip, countryCode}] for the default IPv4/IPv6 exits.
// dns: undefined until the resolver probe ran, then the resolvers [{ip, country, anycast}].
// rtc: undefined until the STUN probe ran, then the public addresses it returned. None returned is unknown, not safe:
//   blocked UDP looks the same as a browser that hides its address.
// zone: {name, countries} — the device time zone and the countries tzdb lists for it.
// language: {tag, base, countries, spoken} — navigator.language and the languages listed for the exit country.
export function siteViewRows({exits = [], dns, rtc, zone, language}) {
  const known = exits.filter(exit=>typeof exit?.ip === 'string');
  const exitCode = exitCountry(known);
  const countries = [...new Set(known.map(exit=>country(exit.countryCode)).filter(Boolean))];
  const rows = [{key:'exit', values:{ips:known.map(exit=>exit.ip), countries}, state:known.length ? 'reference' : 'unchecked'}];

  if (!dns) rows.push({key:'dns', values:{}, state:'unchecked'});
  else {
    const located = dns.filter(item=>!item.anycast && country(item.country)).map(item=>item.country);
    const anycast = dns.filter(item=>item.anycast).length;
    const resolverCountries = [...new Set(located)];
    rows.push({key:'dns', values:{countries:resolverCountries, anycast, total:dns.length},
      state:!dns.length || !resolverCountries.length || !exitCode ? 'unknown' :
        resolverCountries.every(code=>code === exitCode) ? 'match' : 'differs'});
  }

  if (!rtc) rows.push({key:'rtc', values:{}, state:'unchecked'});
  else {
    const exitIps = new Set(known.map(exit=>exit.ip));
    const families = new Set(known.map(exit=>exit.ip.includes(':')));
    const comparable = rtc.filter(ip=>families.has(ip.includes(':')));
    rows.push({key:'rtc', values:{ips:rtc, other:comparable.filter(ip=>!exitIps.has(ip))},
      state:!comparable.length ? 'unknown' : comparable.every(ip=>exitIps.has(ip)) ? 'match' : 'differs'});
  }

  rows.push({key:'zone', values:{name:zone?.name}, state:zone?.name ? compare(zone.countries, exitCode) : 'unknown'});
  rows.push({key:'language', values:{tag:language?.tag}, state:language?.tag ? compare(language.spoken, language.base) : 'unknown'});
  return {country:exitCode, rows};
}
