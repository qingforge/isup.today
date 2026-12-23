// Shared readers for official status pages (worker/ai-status.mjs, worker/everyday-status.mjs): cleaned text, dates,
// bounded fetches, and component lists.
export const txt = value => typeof value === 'string' ? value.trim().slice(0,260) : '';
export const plain = value => typeof value === 'string' ? txt(value.replace(/<br\s*\/?>|<\/p>/gi,'\n').replace(/<[^>]+>/g,'')
  .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi,(_,key)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ','#39':"'"})[key.toLowerCase()])
  .replace(/\s+/g,' ')) : '';
export const iso = value => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toJSON() : null;
};
const componentRank = {operational:0,under_maintenance:1,degraded_performance:2,partial_outage:3,major_outage:4};
const componentLimit = 80;

async function request(fetcher, url, accept) {
  // Some pages (Heroku) answer requests without a User-Agent with an empty 202 challenge.
  const response = await fetcher(url,{headers:{Accept:accept,'User-Agent':'isup.today/1.0 (+https://isup.today/about)'},signal:AbortSignal.timeout(8000)});
  if (response.status!==200) throw Error('HTTP ' + response.status);
  return response;
}
export const getJSON = async (fetcher,url)=>(await request(fetcher,url,'application/json')).json();
export const getText = async (fetcher,url)=>(await request(fetcher,url,'application/xml, text/xml;q=0.9, */*;q=0.5')).text();

// Problems first, so the cap never hides a degraded component behind healthy ones.
export function components(list) {
  return list.map((item,index)=>({item,index}))
    .sort((a,b)=>(componentRank[b.item.status] ?? 0)-(componentRank[a.item.status] ?? 0) || a.index-b.index)
    .slice(0,componentLimit).map(({item})=>item);
}
export function worst(list) {
  return list.reduce((current,status)=>(componentRank[status] ?? -1)>(componentRank[current] ?? -1) ? status : current,'operational');
}
