const patterns = {
  na: /\b(?:us(?:-gov)?-(?:east|west|central)-?\d|ca-(?:central|west)-\d|mx-central-\d|northamerica-[a-z]+\d|us-(?:east|west|central|south)[a-z]*\d|na-[a-z]+|north america|united states|canada|mexico|east us(?: 2)?|west us(?: [23])?|central us|canada (?:east|central)|virginia|oregon|iowa|ohio|california|montreal|toronto|ashburn|silicon valley)\b/i,
  sa: /\b(?:sa-east-\d|sa-[a-z]+|southamerica-[a-z]+\d|south america|latin america|brazil|brasil|chile|colombia|argentina|s[aã]o paulo|santiago)\b/i,
  eu: /\b(?:(?:eu|europe)-(?:[a-z]+-?)\d|eu-[a-z]+|europe|united kingdom|ireland|germany|france|spain|italy|sweden|finland|norway|denmark|poland|switzerland|netherlands|belgium|portugal|austria|london|frankfurt|paris|milan|stockholm|dublin|amsterdam|uk (?:south|west))\b/i,
  mea: /\b(?:(?:af|me|il|africa|middleeast)-(?:[a-z]+-?)\d|(?:me|af)-[a-z]+|middle east|africa|uae|united arab emirates|bahrain|qatar|israel|saudi arabia|south africa|oman|dubai|abu dhabi|doha|tel aviv|cape town|johannesburg)\b/i,
  asia: /\b(?:ap-(?!southeast-[4567]\b)(?:[a-z]+-?)\d|ap-(?!sydney\b|melbourne\b|auckland\b)[a-z]+|cn-[a-z0-9-]+|asia(?:-[a-z]+\d)?|china|hong kong|taiwan|japan|india|south korea|korea|singapore|malaysia|indonesia|thailand|vietnam|philippines|beijing|shanghai|guangzhou|shenzhen|tokyo|osaka|seoul|jakarta|mumbai|bangkok)\b/i,
  oc: /\b(?:ap-southeast-[246]|ap-(?:sydney|melbourne|auckland)|australia(?:-[a-z]+\d)?|oceania|new zealand|sydney|melbourne|auckland)\b/i,
};

export function areas(values,{exact=false}={}) {
  const labels = [...new Set(values.filter(Boolean).map(String))];
  const ids = new Set();
  let global = false;
  let unspecified = false;
  for (const label of labels) {
    if (/^(?:global|worldwide|all regions)$/i.test(label.trim())) {
      global = true;
      continue;
    }
    const matches = Object.entries(patterns).filter(([, pattern]) => {
      const match=pattern.exec(label);
      return match && (!exact || match[0]===label);
    });
    // The AWS Sydney code must not also match the generic AWS Asia rule.
    const exactOceania = /\bap-southeast-[246]\b/i.test(label);
    for (const [id] of matches) {
      if (!(id === 'asia' && exactOceania)) ids.add(id);
    }
    if (!matches.length) unspecified = true;
  }
  return {regions: [...ids], global, unspecified: !global && (unspecified || !labels.length), locations: labels};
}
