// The site's IP database, read ten addresses at a time through POST /api/ip/bulk, which neither logs nor stores them.
// A request reads only so much of the database (Workers' CPU and subrequest limits) and marks the addresses it did not
// reach as deferred; both readers here ask for those again. DOM-free (test/unit/ipdb-client.test.mjs).
const batchSize=10;
// A request settles at least its first two addresses. Deferred ones go to the front of the next, so five are enough.
const maxTries=5;
let version;
export const ipdbVersion=()=>version;

// {status, results}: results is null when the request was refused.
async function request(ips,signal) {
  const timeout=AbortSignal.timeout(9000);
  const response=await fetch('/api/ip/bulk',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
    referrerPolicy:'no-referrer',body:JSON.stringify({ips}),signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if (!response.ok) return {status:response.status,results:null};
  const body=await response.json();
  version=body?.build?.version || version;
  return {status:response.status,results:body?.results || null};
}

// One address. Lookups made within a short window are sent together, and a record is kept for the life of the page.
// Resolves to null when the database could not be read; an address it holds nothing about has a record of nulls.
const pending=[];
const records=new Map();
let timer=null;
let downUntil=0;
export function ipdbRecord(ip) {
  if (!records.has(ip)) {
    if (Date.now()<downUntil) return Promise.resolve(null);
    records.set(ip,new Promise(resolve=>{
      pending.push({ip,resolve,tries:0});
      schedule();
    }));
  }
  return records.get(ip);
}
function schedule() {
  if (pending.length>=batchSize) { clearTimeout(timer); timer=null; void flush(); }
  else if (!timer) timer=setTimeout(()=>{ timer=null; void flush(); },30);
}
async function flush() {
  const batch=pending.splice(0,batchSize);
  if (!batch.length) return;
  if (pending.length) schedule();
  let results=null;
  try {
    const answer=await request(batch.map(item=>item.ip));
    results=answer.results;
    if (answer.status===503) downUntil=Date.now()+60000;
  } catch {}
  const again=[];
  for (const item of batch) {
    const record=results?.[item.ip];
    if (record?.deferred && ++item.tries<maxTries) {
      again.push(item);
      continue;
    }
    const usable=record && !record.error && !record.deferred;
    if (!usable) records.delete(item.ip);
    item.resolve(usable?record:null);
  }
  if (again.length) {
    pending.unshift(...again);
    schedule();
  }
}

// A whole list, one request after another. `records` maps each address reached to its record (still `deferred` if the
// database never got to it, null without an answer); `failure` is the message key of what stopped the rest.
export async function ipdbRecords(ips,{signal,onProgress}={}) {
  const found=new Map();
  const queue=ips.map(ip=>({ip,tries:0}));
  let failure=null;
  while (queue.length) {
    onProgress?.(ips.length-queue.length);
    const batch=queue.splice(0,batchSize);
    let answer;
    try { answer=await request(batch.map(item=>item.ip),signal); }
    catch (error) {
      if (!signal?.aborted) console.warn('Bulk lookup failed',error.message);
      answer={status:0,results:null};
    }
    if (!answer.results) {
      failure=answer.status===429?'bulkRateLimit':'bulkUnavailable';
      break;
    }
    const again=[];
    for (const item of batch) {
      const record=answer.results[item.ip] ?? null;
      found.set(item.ip,record);
      if (record?.deferred && ++item.tries<maxTries) again.push(item);
    }
    queue.unshift(...again);
  }
  return {records:found,failure,version};
}
