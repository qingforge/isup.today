import {prepareShare,shareId,sharedTools} from '../public/share-model.js';

const lifetime=30*86400;
const maxBody=12288;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const json=(data,status=200,extra)=>Response.json(data,{status,headers:{...headers,...extra}});

async function readRequest(request) {
  if (request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
      Number(request.headers.get('content-length'))>maxBody || !request.body) return null;
  const stream=request.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let out='',size=0;
  try {
    for (;;) {
      const {done,value}=await stream.read();
      if (done) break;
      size+=value.byteLength;
      if (size>maxBody) {
        await stream.cancel();
        return null;
      }
      out+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(out+decoder.decode());
  } catch {return null;}
}

export async function shareRequest(request,env) {
  const url=new URL(request.url);
  const segment=url.pathname.slice('/api/shares'.length);
  const method=segment?'GET':'POST';
  if (request.method!==method) return new Response(null,{status:405,headers:{...headers,Allow:method}});
  try {
    if (segment) {
      const [id,extra]=segment.slice(1).split('/');
      if (extra!==undefined || !shareId.test(id)) return json({error:'shareMissing'},404);
      const record=await env.SHARE_RESULTS.get('share:v1:'+id,'json');
      if (!record || !(Date.parse(record.expiresAt)>Date.now())) return json({error:'shareMissing'},404);
      const report=prepareShare(record.report);
      if (!report) return json({error:'shareMissing'},404);
      return json({report,createdAt:record.createdAt,expiresAt:record.expiresAt});
    }
    if (request.headers.get('sec-fetch-site')==='cross-site' ||
      (request.headers.has('origin') && request.headers.get('origin')!==url.origin)) return json({error:'shareInvalid'},403);
    const key=request.headers.get('cf-connecting-ip') || 'local';
    if (!(await env.SHARE_CREATE.limit({key})).success) return json({error:'shareRateLimit'},429,{'Retry-After':'60'});
    const report=prepareShare(await readRequest(request));
    if (!report) return json({error:'shareInvalid'},400);
    const id=crypto.randomUUID().replaceAll('-','');
    const created=new Date();
    const expires=new Date(created.getTime()+lifetime*1000);
    const record={report,createdAt:created.toISOString(),expiresAt:expires.toISOString()};
    await env.SHARE_RESULTS.put('share:v1:'+id,JSON.stringify(record),{expirationTtl:lifetime});
    const path=report.kind==='egress'?'/r/'+id:'/t/'+report.tool+'/'+id;
    return json({path,expiresAt:record.expiresAt},201);
  } catch {
    return json({error:'shareUnavailable'},503);
  }
}

export function isSharePage(pathname) {
  if (pathname.startsWith('/r/')) return shareId.test(pathname.slice(3));
  if (!pathname.startsWith('/t/')) return false;
  const [tool,id,extra]=pathname.slice(3).split('/');
  return !extra && sharedTools.has(tool) && shareId.test(id || '');
}
