const encoder=new TextEncoder();
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=value=>Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0));
const publicKeyPattern=/^[A-Za-z0-9_-]{87}$/;
const privateKeyPattern=/^[A-Za-z0-9_-]{43}$/;
const authPattern=/^[A-Za-z0-9_-]{22}$/;

export function pushConfigured(env) {
  const pub=env.ALERT_PUSH_PUBLIC_KEY || '';
  const contact=env.ALERT_PUSH_CONTACT || '';
  return publicKeyPattern.test(pub) && decode(pub)[0]===4 &&
    privateKeyPattern.test(env.ALERT_PUSH_PRIVATE_KEY || '') &&
    /^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(contact) && contact.length<=250;
}

function acceptedEndpoint(url) {
  const {hostname,pathname,search}=url;
  if (hostname==='fcm.googleapis.com') return /^\/(?:fcm\/send|wp)\/[\w:.-]{20,1100}$/.test(pathname) && !search;
  if (hostname==='updates.push.services.mozilla.com') return /^\/wpush\/v[12]\/[\w-]{20,1100}={0,2}$/.test(pathname) && !search;
  if (hostname==='web.push.apple.com' || hostname.endsWith('.push.apple.com')) {
    return /^\/[\w-]{20,1100}$/.test(pathname) && !search;
  }
  if (hostname.endsWith('.notify.windows.com')) {
    const params=[...url.searchParams];
    return pathname==='/w/' && params.length===1 && params[0][0]==='token' && /^[A-Za-z0-9_+\/=-]{20,1400}$/.test(params[0][1]);
  }
  return false;
}

const curve={name:'ECDH',namedCurve:'P-256'};
const importSubscriberKey=bytes=>crypto.subtle.importKey('raw',bytes,curve,false,[]);

export async function parsePushSubscription(input) {
  const {endpoint,keys,expirationTime}=input || {};
  if (typeof endpoint!=='string' || endpoint.length>2000 ||
      typeof keys?.p256dh!=='string' || typeof keys.auth!=='string' ||
      !publicKeyPattern.test(keys.p256dh) || !authPattern.test(keys.auth) ||
      (expirationTime!=null && (!Number.isSafeInteger(expirationTime) || expirationTime<=Date.now()))) return null;
  try {
    const url=new URL(endpoint);
    if (url.protocol!=='https:' || url.port || url.username || url.password || url.hash || !acceptedEndpoint(url)) return null;
    const raw=decode(keys.p256dh);
    if (raw[0]!==4 || encode(raw)!==keys.p256dh || encode(decode(keys.auth))!==keys.auth) return null;
    await importSubscriberKey(raw);
    return {endpoint:url.href,keys:{p256dh:keys.p256dh,auth:keys.auth}};
  } catch { return null; }
}

function concat(...parts) {
  const result=new Uint8Array(parts.reduce((size,part)=>size+part.length,0));
  let offset=0;
  for (const part of parts) {
    result.set(part,offset);
    offset+=part.length;
  }
  return result;
}

async function hkdf(input,salt,info,length) {
  const key=await crypto.subtle.importKey('raw',input,'HKDF',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,length*8));
}

// RFC 8291 uses a fresh application-server ECDH key and a single RFC 8188 record.
async function encrypt(subscription,text) {
  const subscriber=decode(subscription.keys.p256dh);
  const auth=decode(subscription.keys.auth);
  const ephemeral=await crypto.subtle.generateKey(curve,true,['deriveBits']);
  const sender=new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey));
  const publicKey=await importSubscriberKey(subscriber);
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},ephemeral.privateKey,256));
  const input=await hkdf(shared,auth,concat(encoder.encode('WebPush: info\0'),subscriber,sender),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const [key,iv]=await Promise.all([
    hkdf(input,salt,encoder.encode('Content-Encoding: aes128gcm\0'),16),
    hkdf(input,salt,encoder.encode('Content-Encoding: nonce\0'),12),
  ]);
  const record=concat(encoder.encode(text),Uint8Array.of(2));
  const header=new Uint8Array(5);
  new DataView(header.buffer).setUint32(0,4096);
  header[4]=sender.length;
  const aes=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,record);
  return concat(salt,header,sender,new Uint8Array(ciphertext));
}

async function authorization(env,endpoint) {
  const publicKey=env.ALERT_PUSH_PUBLIC_KEY;
  const raw=decode(publicKey);
  const key=await crypto.subtle.importKey('jwk',{
    kty:'EC',crv:'P-256',x:encode(raw.slice(1,33)),y:encode(raw.slice(33)),d:env.ALERT_PUSH_PRIVATE_KEY,
  },{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const claims={aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:env.ALERT_PUSH_CONTACT};
  const jwt=[{typ:'JWT',alg:'ES256'},claims].map(value=>encode(encoder.encode(JSON.stringify(value)))).join('.');
  const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,encoder.encode(jwt));
  return 'vapid t='+jwt+'.'+encode(new Uint8Array(signature))+', k='+publicKey;
}

export async function deliverPush(env,stored,notification,fetcher) {
  const subscription=await parsePushSubscription(JSON.parse(stored));
  if (!subscription) return {ok:false,expired:true};
  const [body,auth]=await Promise.all([
    encrypt(subscription,JSON.stringify(notification)),authorization(env,subscription.endpoint),
  ]);
  try {
    const response=await fetcher(subscription.endpoint,{method:'POST',body,redirect:'manual',
      signal:AbortSignal.timeout(8000),headers:{
        Authorization:auth,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600',
      }});
    await response.body?.cancel();
    return {ok:response.ok,retry:response.status===429 || response.status>=500,
      expired:response.status===404 || response.status===410};
  } catch { return {ok:false,retry:true}; }
}
