const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const invalid=()=>Response.json({error:'requestServiceInvalid'},{status:400,headers});

async function readSuggestion(body) {
  const reader=body.getReader();
  const decoder=new TextDecoder();
  let raw='', size=0;
  for (;;) {
    const {value,done}=await reader.read();
    if (done) break;
    size+=value.byteLength;
    if (size>4096) {
      await reader.cancel();
      return null;
    }
    raw+=decoder.decode(value,{stream:true});
  }

  const input=JSON.parse(raw+decoder.decode());
  if (!input || !['id','name','url','notes','email'].every(key=>typeof input[key]==='string')) return null;
  const id=input.id;
  const name=input.name.trim(), notes=input.notes.trim(), email=input.email.trim();
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id) ||
      !name || name.length>100 || input.url.length>512 || notes.length>500 ||
      email.length>254 || email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const url=new URL(input.url);
  if (url.protocol!=='https:' || url.username || url.password || url.href.length>512) return null;
  return {id,name,url:url.href,notes,email};
}

export async function serviceSuggestion(request,env) {
  if (request.method!=='POST') return new Response(null,{status:405,headers:{...headers,Allow:'POST'}});
  const origin=request.headers.get('origin');
  if (request.headers.get('sec-fetch-site')==='cross-site' || origin && origin!==new URL(request.url).origin) {
    return new Response(null,{status:403,headers});
  }
  if (request.headers.get('Content-Type')?.split(';')[0]!=='application/json' ||
      Number(request.headers.get('Content-Length'))>4096 || !request.body) return invalid();
  try {
    const key=request.headers.get('cf-connecting-ip') || 'local';
    if (!(await env.SERVICE_SUGGEST_WRITE.limit({key})).success) {
      return Response.json({error:'requestServiceLimited'},{status:429,headers});
    }
    const item=await readSuggestion(request.body).catch(()=>null);
    if (!item) return invalid();
    await env.OBSERVATIONS.prepare(
      'INSERT INTO service_suggestions (id,name,url,notes,email,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
    ).bind(item.id,item.name,item.url,item.notes || null,item.email || null,new Date().toISOString()).run();
    return Response.json({accepted:true},{status:202,headers});
  } catch {
    return Response.json({error:'requestServiceUnavailable'},{status:503,headers});
  }
}
