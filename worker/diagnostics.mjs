import {placeGoogleResolvers} from './google-resolvers.mjs';

const dnsOrigin = 'https://dnsleak.dev';
const token = /^[a-z0-9]{8,32}$/;
const noCache = {headers: {'Cache-Control': 'no-store'}};
const plausibleIP = value => typeof value === 'string' && /^[0-9a-f:.]+$/i.test(value) && value.length <= 45;

async function upstream(url, accept = 'application/json') {
  return fetch(url, {headers: {Accept:accept}, redirect:'manual', signal:AbortSignal.timeout(6500)});
}

export async function dnsProbe(request, id) {
  const method = id === undefined ? 'POST' : 'GET';
  if (request.method !== method) return new Response(null,{status:405,headers:{Allow:method}});
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return new Response(null,{status:403});
  if (id !== undefined && !token.test(id)) return new Response(null,{status:400});

  try {
    const response = await upstream(dnsOrigin + (id ? '/api/result/' + id : '/api/new'));
    if (!response.ok) return Response.json({error:'DNS observer unavailable'}, {...noCache,status:response.status===429?429:502});
    const data = await response.json();
    if (!id) {
      if (!token.test(data.testId || '') || !Array.isArray(data.hostnames)) throw Error('Unexpected session');
      const names = new RegExp('^' + data.testId + '-[aq][0-9]{2}\\.t\\.dnsleak\\.dev$');
      const hostnames = data.hostnames.filter(host=>typeof host==='string' && names.test(host));
      if (!hostnames.length || hostnames.length>24 || hostnames.length!==data.hostnames.length) throw Error('Unexpected probe hostnames');
      return Response.json({id:data.testId,hostnames},noCache);
    }
    if (!Array.isArray(data.resolvers)) throw Error('Unexpected resolver response');
    const records = data.resolvers.filter(item=>item.role==='resolver' && plausibleIP(item.ip)).slice(0,40).map(item=>({
      ip:item.ip, operator:String(item.operator || item.org || '').slice(0,160),
      asn: /^\d+$/.test(String(item.asn)) ? Number(item.asn) : null,
      city:String(item.city || '').slice(0,100), country:String(item.countryCode || '').slice(0,2),
      hostname:String(item.hostname || '').slice(0,253), anycast:item.anycast===true,
    }));
    await placeGoogleResolvers(records);
    return Response.json({records,lookups:Number(data.lookups)||0,truncated:data.truncated===true},noCache);
  } catch {
    return Response.json({error:'DNS observer unavailable'},{...noCache,status:502});
  }
}

export function connectionDetails(request) {
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin'};
  if (request.method!=='GET') return new Response(null,{status:405,headers:{...headers,Allow:'GET'}});
  // Wrangler populates sample cf fields for local requests.
  if (new URL(request.url).protocol!=='https:' || !/^[a-f\d]{16,32}(?:-[A-Z\d]{3,5})?$/i.test(request.headers.get('cf-ray') || '') || !request.cf) {
    return Response.json({}, {headers});
  }
  const {tlsVersion,tlsCipher,httpProtocol,tlsClientCiphersSha1,tlsClientExtensionsSha1,botManagement}=request.cf;
  const values={tlsVersion,tlsCipher,httpProtocol,tlsClientCiphersSha1,tlsClientExtensionsSha1,
    ja3:botManagement?.ja3Hash,ja4:botManagement?.ja4};
  const formats={
    tlsVersion:/^TLSv1(?:\.[0-3])?$/,
    tlsCipher:/^[A-Z0-9_-]{3,96}$/,
    httpProtocol:/^HTTP\/(?:1\.0|1\.1|2(?:\.0)?|3(?:\.0)?)$/,
    tlsClientCiphersSha1:/^[a-z\d+/=-]{20,64}$/i,
    tlsClientExtensionsSha1:/^[a-z\d+/=-]{20,64}$/i,
    ja3:/^[a-f\d]{32}$/i,
    ja4:/^[tqd][a-z\d]{9}_[a-f\d]{12}_[a-f\d]{12}$/i,
  };
  return Response.json(Object.fromEntries(Object.entries(values).filter(([key,value])=>
    typeof value==='string' && formats[key].test(value))),{headers});
}
