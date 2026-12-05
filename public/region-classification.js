import {subRegions} from './registry.js';

const patterns = {
  na: /\b(?:us(?:-gov)?-(?:east|west|central)-?\d|ca-(?:central|west)-\d|mx-central-\d|northamerica-[a-z]+\d|us-(?:east|west|central|south)[a-z]*\d|na-[a-z]+|north america|united states|canada|mexico|east us(?: 2)?|west us(?: [23])?|central us|canada (?:east|central)|virginia|oregon|iowa|ohio|california|montreal|toronto|ashburn|silicon valley|us (?:east|west|central|south|north|mid ?west)|new york|new jersey|newark|chicago|dallas|atlanta|miami|seattle|los angeles|san francisco|san jose|fremont|phoenix|columbus|salt lake city|boardman|quincy|des moines|richmond|shawnee|vancouver|queretaro|quer[eé]taro|mexico city|honolulu)\b/i,
  sa: /\b(?:sa-east-\d|sa-[a-z]+|southamerica-[a-z]+\d|south america|latin america|brazil|brasil|chile|colombia|argentina|s[aã]o paulo|santiago|peru|lima|bogot[aá]|buenos aires|ecuador|quito|uruguay|montevideo|rio de janeiro|vinhedo)\b/i,
  eu: /\b(?:(?:eu|europe)-(?:[a-z]+-?)\d|eu-[a-z]+|europe|united kingdom|ireland|germany|france|spain|italy|sweden|finland|norway|denmark|poland|switzerland|netherlands|belgium|portugal|austria|london|frankfurt|paris|milan|stockholm|dublin|amsterdam|uk (?:south|west)|madrid|marseille|zurich|vienna|brussels|warsaw|manchester|hamburg|berlin|munich|cardiff|turin|serbia|belgrade|jovanovac|turkey|t[uü]rkiye|istanbul|greece|athens|czechia|czech republic|prague|romania|bucharest|hungary|budapest|luxembourg|gravelines|roubaix|strasbourg|limburg|erith)\b/i,
  mea: /\b(?:(?:af|me|il|africa|middleeast)-(?:[a-z]+-?)\d|(?:me|af)-[a-z]+|middle east|africa|uae|united arab emirates|bahrain|qatar|israel|saudi arabia|south africa|oman|dubai|abu dhabi|doha|tel aviv|cape town|johannesburg)\b/i,
  asia: /\b(?:ap-(?!southeast-[246]\b)(?:[a-z]+-?)\d|ap-(?!sydney\b|melbourne\b|auckland\b)[a-z]+|cn-[a-z0-9-]+|asia(?:-[a-z]+\d)?|china|hong kong|taiwan|japan|india|south korea|korea|singapore|malaysia|indonesia|thailand|vietnam|philippines|beijing|shanghai|guangzhou|shenzhen|tokyo|osaka|seoul|jakarta|mumbai|bangkok)\b/i,
  oc: /\b(?:ap-southeast-[246]|ap-(?:sydney|melbourne|auckland)|australia(?:-[a-z]+\d)?|oceania|new zealand|sydney|melbourne|auckland)\b/i,
};

// Sub-regions (public/registry.js subRegions), matched on the same labels: provider region codes (AWS, Google Cloud,
// Alibaba Cloud, Tencent Cloud, Azure), Cloudflare data-centre names and place names. A sub-region match also places the
// event in its parent region.
const chinaCities = 'beijing|shanghai|guangzhou|shenzhen|hangzhou|chengdu|chongqing|nanjing|qingdao|zhangjiako[uw]|hohhot|huhhot|' +
  'huhehaote|ulanqab|wulanchabu|heyuan|zhengzhou|zhongwei|wuhan|tianjin|ningxia|fuzhou|jinan|hefei|changsha|guiyang|xi\'an';
const subPatterns = {
  cn: new RegExp('\\b(?:cn-[a-z0-9-]+|ap-(?:beijing|shanghai|guangzhou|chengdu|chongqing|nanjing|shenzhen)[a-z0-9-]*|' +
    'mainland china|china|' + chinaCities + ')\\b','i'),
  eastasia: /\b(?:hong ?kong|macao|macau|taiwan|taipei|japan|tokyo|osaka|korea|seoul|busan|east asia|eastasia|ap-northeast-\d|ap-east-\d|asia-east\d|asia-northeast\d|ap-(?:hongkong|taipei|tokyo|seoul)|japan ?(?:east|west)|korea ?(?:central|south))\b/i,
  southasia: /\b(?:india|mumbai|hyderabad|(?:new )?delhi|chennai|pune|bangalore|bengaluru|kolkata|ahmedabad|jaipur|pakistan|karachi|lahore|bangladesh|dhaka|sri lanka|colombo|nepal|kathmandu|ap-south-\d|asia-south\d|ap-mumbai|(?:central|south|west) ?india)\b/i,
  seasia: /\b(?:singapore|malaysia|kuala lumpur|johor|indonesia|jakarta|batam|thailand|bangkok|vietnam|viet nam|hanoi|ho chi minh|philippines|manila|cambodia|myanmar|southeast ?asia|ap-southeast-[1357]|asia-southeast\d|ap-(?:singapore|bangkok|jakarta))\b/i,
  me: /\b(?:middle ?east|uae|united arab emirates|dubai|abu dhabi|bahrain|qatar|doha|israel|tel aviv|saudi arabia|riyadh|jeddah|dammam|oman|muscat|kuwait|jordan|amman|me-(?:central|south|east|west)-?\d|il-central-\d|uae ?(?:north|central)|qatar ?central|israel ?central)\b/i,
  africa: /\b(?:africa|cape town|johannesburg|nigeria|lagos|kenya|nairobi|egypt|cairo|morocco|casablanca|ghana|accra|af-south-\d|africa-south\d|southafrica(?:north|west))\b/i,
};
// Hong Kong, Macao and Taiwan are East Asia even where a provider names them "China (Hong Kong)" or "cn-hongkong".
const notMainland = /hong ?kong|macao|macau|taiwan|taipei/i;
function subAreas(label,exact) {
  return subRegions.filter(({id})=>{
    const match = subPatterns[id].exec(label);
    if (!match || exact && match[0]!==label) return false;
    return id!=='cn' || !notMainland.test(label);
  });
}

export function areas(values,{exact=false}={}) {
  const labels = [...new Set(values.filter(Boolean).map(String))];
  const ids = new Set();
  const subIds = new Set();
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
    // An Oceania code or place inside an "Asia Pacific" label ("ap-southeast-2", "Asia Pacific (Sydney)") is Oceania only.
    const exactOceania = /\bap-southeast-[246]\b|\b(?:sydney|melbourne|auckland|australia|new zealand)\b/i.test(label);
    for (const [id] of matches) {
      if (!(id === 'asia' && exactOceania)) ids.add(id);
    }
    const subs = exactOceania ? [] : subAreas(label,exact);
    for (const {id,parent} of subs) {
      subIds.add(id);
      ids.add(parent);
    }
    if (!matches.length && !subs.length) unspecified = true;
  }
  return {regions: [...ids], subregions: [...subIds], global, unspecified: !global && (unspecified || !labels.length), locations: labels};
}
