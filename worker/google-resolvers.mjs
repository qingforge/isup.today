// Where Google Public DNS's resolvers stand. The observer reports them as anycast, but only 8.8.8.8 and its siblings
// are: the addresses that ask authoritative servers belong to one site each, and Google publishes which
// (https://developers.google.com/speed/public-dns/faq#locations). The whole list is fetched; no address is sent.
import {address,ipBits} from '../public/ip-address.js';

const source='https://www.gstatic.com/ipranges/publicdns.json';
const googleAsn=15169;
const keepMs=6*3600*1000;
// Google names a site by a nearby airport. City and country of each, checked against OurAirports. Left out: hdf, which
// could not be tied to a place. Without a city: auz, for the same reason.
const sites={ama:'Amarillo US',arn:'Stockholm SE',atl:'Atlanta US',aus:'Austin US',auz:' US',ber:'Berlin DE',bkk:'Bangkok TH',
  bll:'Billund DK',bom:'Mumbai IN',bru:'Brussels BE',cbf:'Council Bluffs US',cgk:'Jakarta ID',chs:'Charleston US',cid:'Cedar Rapids US',
  ckv:'Clarksville US',cmh:'Columbus US',del:'New Delhi IN',dfw:'Dallas US',dhr:'Den Helder NL',dia:'Doha QA',dls:'The Dalles US',
  dmm:'Dammam SA',dub:'Dublin IE',fra:'Frankfurt DE',fwa:'Fort Wayne US',grq:'Groningen NL',gru:'São Paulo BR',hkg:'Hong Kong HK',
  hou:'Houston US',iad:'Dulles US',icn:'Seoul KR',jnb:'Johannesburg ZA',kix:'Osaka JP',kul:'Kuala Lumpur MY',las:'Las Vegas US',
  lax:'Los Angeles US',lbg:'Paris FR',lhr:'London GB',lnk:'Lincoln US',lpp:'Lappeenranta FI',mad:'Madrid ES',mci:'Kansas City US',
  mel:'Melbourne AU',mil:'Milan IT',mrn:'Morganton US',mvd:'Montevideo UY',nrt:'Tokyo JP',osl:'Oslo NO',phx:'Phoenix US',
  qro:'Querétaro MX',rno:'Reno US',scl:'Santiago CL',sin:'Singapore SG',ske:'Skien NO',slc:'Salt Lake City US',syd:'Sydney AU',
  tlv:'Tel Aviv IL',tpe:'Taoyuan TW',trn:'Turin IT',tul:'Tulsa US',uos:'Sewanee US',waw:'Warsaw PL',yul:'Montréal CA',
  yyz:'Toronto CA',zrh:'Zurich CH'};

let memo={at:0,prefixes:null};
async function published() {
  if (memo.prefixes && Date.now()-memo.at<keepMs) return memo.prefixes;
  const response=await fetch(source,{signal:AbortSignal.timeout(3000),cf:{cacheTtl:21600,cacheEverything:true}});
  if (!response.ok) throw Error('HTTP '+response.status);
  const prefixes=((await response.json()).prefixes || []).flatMap(({ipv4Prefix,ipv6Prefix,scope})=>{
    const [ip,length]=String(ipv4Prefix || ipv6Prefix || '').split('/');
    if (!address(ip) || typeof scope!=='string') return [];
    const v6=ip.includes(':');
    const shift=BigInt((v6?128:32)-Number(length));
    return [{v6,shift,network:ipBits(ip)>>shift,scope}];
  });
  if (!prefixes.length) throw Error('Empty list');
  memo={at:Date.now(),prefixes};
  return prefixes;
}

// Replaces the observer's place on each record Google publishes a site for: {country, city, site}, and not anycast.
// One subrequest at most, and none unless a Google resolver was seen. Without the list the records stay as they are.
export async function placeGoogleResolvers(records) {
  const google=records.filter(record=>record.asn===googleAsn && address(record.ip));
  if (!google.length) return;
  let prefixes;
  try { prefixes=await published(); }
  catch (error) { console.warn('Google resolver locations unavailable',error.message); return; }
  for (const record of google) {
    const v6=record.ip.includes(':');
    const bits=ipBits(address(record.ip));
    const scope=prefixes.find(prefix=>prefix.v6===v6 && bits>>prefix.shift===prefix.network)?.scope;
    if (!Object.hasOwn(sites,scope || '')) continue;
    Object.assign(record,{anycast:false,country:sites[scope].slice(-2),city:sites[scope].slice(0,-3),site:scope.toUpperCase()});
  }
}
