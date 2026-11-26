const encoder = new TextEncoder();

async function digest(sample, context = '') {
  if (!globalThis.crypto?.subtle) return '';
  const metadata = encoder.encode(context);
  const bytes = new Uint8Array(metadata.length + sample.length);
  bytes.set(metadata);
  bytes.set(sample,metadata.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return [...hash.slice(0,8)].map(byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
}
function canvasSample() {
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 42;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#4b8bdb';
  context.fillRect(4,6,37,22);
  context.font = '16px system-ui, sans-serif';
  context.fillStyle = '#f37548';
  context.fillText('isup.today · Aa 0123',11,30);
  return context.getImageData(0,0,canvas.width,canvas.height).data;
}
function graphicsSample() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const gl = canvas.getContext('webgl',{antialias:false});
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const vendor = info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  const version = gl.getParameter(gl.VERSION);
  gl.clearColor(.18,.44,.76,1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const pixels = new Uint8Array(16*16*4);
  gl.readPixels(0,0,16,16,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return {renderer,context:[vendor,renderer,version].join('\n'),pixels};
}

let localSamples;
export function displayFingerprints() {
  if (!localSamples) {
    const canvas = Promise.resolve().then(canvasSample).then(sample=>sample?digest(sample):'').catch(()=>'');
    const graphics = Promise.resolve().then(graphicsSample).then(async sample=>sample ? {
      renderer:sample.renderer,webgl:await digest(sample.pixels,sample.context),
    } : {}).catch(()=>({}));
    localSamples = Promise.all([canvas,graphics]).then(([fingerprint,info])=>({canvas:fingerprint,...info}));
  }
  return localSamples;
}
export async function readConnectionDetails() {
  if (!navigator.onLine) return {};
  try {
    const response=await fetch('/api/diagnostics/connection',{
      cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(7000),
    });
    if (response.ok) return await response.json();
  } catch { /* Browsers and static previews may be unable to read edge metadata. */ }
  return {};
}
export function browserEnvironment() {
  const hints = navigator.userAgentData;
  const brands = (hints?.brands || []).filter(brand=>!/^not[\W_]*a[\W_]*(?:brand)?$/i.test(brand.brand))
    .map(brand=>brand.brand+' '+brand.version).join(' / ');
  const browser = !brands && (navigator.userAgent.match(/(?:Edg(?:A|iOS)?|OPR|Firefox|FxiOS)\/[\d.]+/) ||
    navigator.userAgent.match(/(?:Chrome|CriOS)\/[\d.]+/))?.[0];
  const safari = !brands && !browser && navigator.userAgent.includes('Safari/') &&
    navigator.userAgent.match(/Version\/([\d.]+)/)?.[1];
  return {
    zone:Intl.DateTimeFormat().resolvedOptions().timeZone,
    language:navigator.language,
    platform:hints?.platform || navigator.platform,
    browser:brands || browser || (safari ? 'Safari '+safari : ''),
    cookies:navigator.cookieEnabled,
  };
}
