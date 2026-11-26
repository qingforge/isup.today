const encoder=new TextEncoder();
const decoder=new TextDecoder();
const keyPattern=/^[0-9a-f]{64}$/i;
const base64=bytes=>btoa(String.fromCharCode(...bytes));
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');

export const storageKey=env=>env.ALERT_STORAGE_KEY || env.ALERT_WEBHOOK_KEY;
export const alertsReady=env=>env.ALERT_EVENT_COLLECTION==='true' && Boolean(env.ALERT_QUEUE) &&
  keyPattern.test(storageKey(env) || '');

export async function alertHash(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))));
}

function keyBytes(secret) {
  return Uint8Array.from(secret.match(/../g),pair=>parseInt(pair,16));
}

export async function destinationFingerprint(secret,kind,value) {
  const key=await crypto.subtle.importKey('raw',keyBytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,encoder.encode(kind+'\0'+value));
  return hex(new Uint8Array(digest));
}

async function encryptionKey(secret,operation) {
  return crypto.subtle.importKey('raw',keyBytes(secret),'AES-GCM',false,[operation]);
}

export async function sealDestination(secret,context,destination) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await encryptionKey(secret,'encrypt');
  const cipher=await crypto.subtle.encrypt(
    {name:'AES-GCM',iv,additionalData:encoder.encode(context)},key,encoder.encode(destination),
  );
  const encrypted=new Uint8Array(iv.length+cipher.byteLength);
  encrypted.set(iv);
  encrypted.set(new Uint8Array(cipher),iv.length);
  return base64(encrypted);
}

export async function unsealDestination(secret,context,encrypted) {
  const bytes=Uint8Array.from(atob(encrypted),character=>character.charCodeAt(0));
  const key=await encryptionKey(secret,'decrypt');
  const value=await crypto.subtle.decrypt(
    {name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(context)},key,bytes.slice(12),
  );
  return decoder.decode(value);
}
