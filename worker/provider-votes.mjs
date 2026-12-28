import {candidates,voterFormat} from '../public/provider-candidates.js';
import {readJsonBody} from './request-body.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status=200,extra)=>Response.json(body,{status,headers:{...headers,...extra}});
const cookieName='isup-vote';
async function countVotes(db,voter,update) {
  const results=await db.batch([
    ...(update?[update]:[]),
    db.prepare('SELECT vendor, COUNT(*) AS count FROM provider_votes GROUP BY vendor'),
    db.prepare('SELECT vendor FROM provider_votes WHERE voter=?').bind(voter),
  ]);
  const [counts,own]=results.slice(-2);
  const totals=Object.fromEntries(Object.keys(candidates).map(id=>[id,0]));
  for (const {vendor,count} of counts.results) if (Object.hasOwn(candidates,vendor)) totals[vendor]=count;
  // A provider that has left the list keeps its rows, but the page knows nothing of it any more.
  return {totals,selected:own.results.map(item=>item.vendor).filter(id=>Object.hasOwn(candidates,id))};
}
export async function providerVotes(request,env) {
  const method=request.method;
  const url=new URL(request.url);
  const cookie=request.headers.get('cookie')?.match(/(?:^|;\s*)isup-vote=([a-f0-9]{32})(?=;|$)/)?.[1] || '';
  const header=request.headers.get('x-isup-voter') || '';
  const voter=cookie || header;
  if (!['GET','POST'].includes(method)) return new Response(null,{status:405,headers:{...headers,Allow:'GET, POST'}});
  if (header && !voterFormat.test(header)) return json({error:'cloudVoteInvalid'},400);
  const db=env.OBSERVATIONS;
  try {
    let update;
    if (method==='POST') {
      const origin=request.headers.get('origin');
      if (request.headers.get('sec-fetch-site')==='cross-site' || origin && origin!==url.origin) return json({error:'cloudVoteInvalid'},403);
      if (!voter) return json({error:'cloudVoteInvalid'},400);
      const key=request.headers.get('cf-connecting-ip') || 'local';
      if (!(await env.VOTE_WRITE.limit({key})).success) return json({error:'cloudVoteLimited'},429);
      const input=await readJsonBody(request,512);
      if (!Object.hasOwn(candidates,input?.vendor) || typeof input.selected!=='boolean') return json({error:'cloudVoteInvalid'},400);
      const query=input.selected?'INSERT INTO provider_votes(voter,vendor) VALUES (?,?) ON CONFLICT DO NOTHING':
        'DELETE FROM provider_votes WHERE voter=? AND vendor=?';
      update=db.prepare(query).bind(voter,input.vendor);
    }
    const payload=await countVotes(db,voter,update);
    const sessionHeaders=!cookie && voter ? {'Set-Cookie':cookieName+'='+voter+
      '; Path=/api/provider-votes; HttpOnly; SameSite=Strict; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'')} : undefined;
    return json({...payload,session:Boolean(cookie)},200,sessionHeaders);
  } catch {
    return json({error:'cloudVoteUnavailable'},503);
  }
}
