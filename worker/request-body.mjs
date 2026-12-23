// A request's JSON body, read up to a size limit: the parsed value, or null when it is missing, too large, not valid
// UTF-8 JSON, or not sent as application/json. Requiring that type also makes a cross-site request ask first (CORS), so
// only the public read API may set `anyType`.
export async function readJsonBody(request,limit,{anyType=false}={}) {
  if (!anyType && request.headers.get('content-type')?.split(';')[0].trim()!=='application/json') return null;
  if (Number(request.headers.get('content-length'))>limit || !request.body) return null;
  const reader=request.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let text='', size=0;
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) return JSON.parse(text+decoder.decode());
      size+=value.byteLength;
      if (size>limit) { await reader.cancel(); return null; }
      text+=decoder.decode(value,{stream:true});
    }
  } catch { return null; }
}
