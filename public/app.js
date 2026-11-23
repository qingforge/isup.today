import {catalog} from './catalog.js';
import {discovery} from './discovery.js';
const $ = id => document.getElementById(id);
const core = ['claude.ai','api.anthropic.com','bridge.claudeusercontent.com'];
const hosts = [...catalog.hosts].sort((a,b) => {
  const rank = h => core.includes(h.host) ? core.indexOf(h.host) : 3;
  return rank(a)-rank(b);
});
const states = new Map();
let page = 1;
const pageSize = 8;
let tab = 'hosts', manualHost = '', batch = false, stopRequested = false;

function address(raw) {
  const s = raw.trim();
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(s)) {
    return s.split('.').every(x=>Number(x)<=255) ? s : null;
  }
  if (!s.includes(':') || !/^[\da-f:.]+$/i.test(s)) return null;
  try { return new URL('http://['+s+']/').hostname.slice(1,-1); }
  catch { return null; }
}
function publicAddress(s) {
  if (!s) return false;
  if (s.includes(':')) return /^[23]/.test(s) && !/^2001:(db8|2|10|20):/.test(s) && !s.startsWith('3fff:');
  const [a,b,c] = s.split('.').map(Number);
  return !(a===0 || a===10 || a===127 || a>=224 || (a===100 && b>=64 && b<128) ||
    (a===169 && b===254) || (a===172 && b>=16 && b<=31) || (a===192 && (b===168 || (b===0 && (c===0 || c===2)))) ||
    (a===198 && (b===18 || b===19 || (b===51 && c===100))) || (a===203 && b===0 && c===113));
}
function parseTrace(text, host) {
  const keys = new Map();
  if (text.length>8192) throw Error('回显过长');
  for (const line of text.trim().split(/\r?\n/)) {
    const pos=line.indexOf('='), key=line.slice(0,pos);
    if (pos<1 || !['h','ip','colo'].includes(key)) continue;
    if (keys.has(key)) throw Error('回显字段重复');
    keys.set(key,line.slice(pos+1).trim());
  }
  const ip=address(keys.get('ip') || '');
  if (keys.get('h')?.toLowerCase()!==host || !publicAddress(ip) || !/^[A-Z]{3}$/.test(keys.get('colo') || '')) {
    throw Error('请核对主机名、公网 IP 和 colo 字段');
  }
  return {ip,colo:keys.get('colo')};
}
function expected() {
  const field=$('expected'), value=field.value.trim(), ip=address(value);
  field.setCustomValidity(value && !publicAddress(ip) ? '请输入有效的公网 IPv4 或 IPv6 地址' : '');
  return value ? (publicAddress(ip) ? ip : null) : '';
}
function element(tag, text, cls) {
  const el=document.createElement(tag);
  if (text!==undefined) el.textContent=text;
  if (cls) el.className=cls;
  return el;
}
function button(label,cls,handler) {
  const el=element('button',label,cls);
  el.addEventListener('click',handler);
  return el;
}
function view(host) {
  const r=states.get(host);
  if (!r) return ['待检测',''];
  if (!r.ip) return [r.message,''];
  const wanted=expected();
  if (!wanted) return ['已取得 · 未比对',''];
  return r.ip===wanted ? ['出口一致','good'] : ['出口不符','bad'];
}
function hostRow(h) {
  const row=element('div',undefined,'row');
  const target=element('div',undefined,'target'), rec=states.get(h.host);
  const icon=element('span',h.service==='Anthropic'?'✳':h.service.slice(0,1),'service-icon');
  icon.setAttribute('aria-hidden','true');
  icon.dataset.color=h.service==='Anthropic'?'clay':h.service==='WorkOS'?'violet':'blue';
  target.append(element('div',h.host,'mono'),element('div',h.service+(core.includes(h.host)?' · 核心主机':''),'sub'));
  const [label,cls]=view(h.host), state=element('div',label,'state '+cls);
  if (rec?.ip) state.append(element('div',rec.ip+' · '+rec.colo,'mono'),element('small',rec.source+' · '+rec.time));
  const go=button(rec?.busy?'检测中':'检测','action',()=>check(h.host));
  go.disabled=Boolean(rec?.busy || batch);
  const manual=button('原始回显','link',()=>openManual(h.host));
  manual.disabled=Boolean(rec?.busy);
  const actions=element('div',undefined,'row-actions'); actions.append(go,manual);
  row.append(icon,target,state,actions);
  return row;
}
function discoveryRow(e) {
  const row=element('article',undefined,'entry');
  const title=element('div',undefined,'entry-heading');
  title.append(element('strong',e.target,'mono'),element('small',e.kind,'kind'));
  const sources=element('div',undefined,'sources');
  for (const [i,url] of (discovery.sources[e.group]||[]).entries()) {
    const link=element('a',(i===0?'来源 · ':'')+new URL(url).hostname,'source');
    link.href=url; link.rel='noopener noreferrer'; link.target='_blank'; sources.append(link);
  }
  row.append(title,element('div',e.group+' · '+e.note,'sub'),sources);
  return row;
}
function render() {
  const testing=tab==='hosts', query=$('search').value.trim().toLowerCase();
  $('hostsTab').setAttribute('aria-pressed',testing);
  $('rulesTab').setAttribute('aria-pressed',!testing);
  $('scope').hidden=!testing; $('ruleScope').hidden=testing;
  $('sectionName').textContent=testing?'检测主机':'公开服务目录';
  $('sectionDesc').textContent=testing?'选择主机单独检测，或打开该主机的原始回显。':'查阅域名、匹配类型和目的网段，并追溯供应商资料。';
  const busy=batch || [...states.values()].some(record=>record.busy);
  $('run').disabled=busy; $('runAll').disabled=busy;
  $('stop').hidden=!batch; $('stop').disabled=stopRequested; $('expected').disabled=batch;
  const obtained=[...states.values()].filter(r=>r.ip).length;
  $('obtained').textContent=obtained; $('meter').max=hosts.length; $('meter').value=obtained;
  const scope=$('scope').value, kind=$('ruleScope').value;
  const rows=testing ? hosts.filter(h=>
    (scope!=='core'||core.includes(h.host)) && (scope!=='done'||states.get(h.host)?.ip) &&
    (h.host+' '+h.service).toLowerCase().includes(query)) : discovery.entries.filter(e=>{
      const ip=e.kind.includes('CIDR');
      return (kind==='all'||(kind==='domain'&&!ip)||(kind==='ip'&&ip)||(kind==='template'&&e.kind==='模板')) &&
        [e.target,e.group,e.kind,e.note].join(' ').toLowerCase().includes(query);
    });
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));
  page=Math.min(page,pages);
  const start=(page-1)*pageSize, end=Math.min(start+pageSize,rows.length);
  $('count').textContent=rows.length;
  $('range').textContent=rows.length?'显示 '+(start+1)+'–'+end+'，共 '+rows.length+' 项':'共 0 项';
  $('pageNum').textContent=page+' / '+pages;
  $('prev').disabled=page===1; $('next').disabled=page===pages;
  const list=element('div',undefined,'list');
  for (const item of rows.slice(start,end)) list.append(testing?hostRow(item):discoveryRow(item));
  if (!rows.length) list.append(element('p',scope==='done'&&testing&&!obtained?'完成检测后可在这里查看回显。':'没有匹配项，请调整搜索或筛选条件。','empty'));
  $('results').replaceChildren(list);
}
function save(host, fields, source) {
  states.set(host,{...fields,source,time:new Date().toLocaleTimeString('zh-CN',{hour12:false})});
}
async function check(host) {
  if (states.get(host)?.busy) return;
  if (expected()===null) { $('expected').reportValidity(); return; }
  states.set(host,{busy:true,message:'正在请求…'}); render();
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),8000);
  try {
    const response=await fetch('https://'+host+'/cdn-cgi/trace?ipcheck='+Date.now(),
      {cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
    if (response.status!==200) throw Error('HTTP '+response.status);
    save(host,parseTrace(await response.text(),host),'浏览器直测');
  } catch (error) {
    const message=error.name==='AbortError'?'请求超时，可打开原始回显':error instanceof TypeError?'浏览器未读到回显（跨域或网络）':error.message;
    states.set(host,{message});
  } finally {clearTimeout(timer); render();}
}
function openManual(host) {
  manualHost=host; $('manualHost').textContent=host;
  $('raw').href='https://'+host+'/cdn-cgi/trace?ipcheck='+Date.now();
  $('paste').value=''; $('manualError').textContent=''; $('manual').showModal();
}
$('read').onclick=()=>{
  try {
    const result=parseTrace($('paste').value,manualHost);
    save(manualHost,result,'手动录入'); $('manual').close(); render();
  } catch (error) { $('manualError').textContent=error.message; }
};
async function runBatch(targets, label) {
  if (batch || [...states.values()].some(r=>r.busy)) return;
  if (expected()===null) { $('expected').reportValidity(); return; }
  batch=true; stopRequested=false; tab='hosts'; page=1; $('scope').value='all'; $('search').value='';
  let done=0, echoes=0;
  try {
    for (const host of targets) {
      if (stopRequested) break;
      $('progress').textContent='正在检测 '+(done+1)+' / '+targets.length+' · '+host;
      await check(host);
      done++;
      if (states.get(host)?.ip) echoes++;
    }
    const status=done===targets.length?'完成':'已停止';
    $('progress').textContent=label+status+'，检查 '+done+' / '+targets.length+' 站，取得 '+echoes+' / '+done+' 份回显';
  } finally { batch=false; stopRequested=false; render(); }
}
$('run').onclick=()=>runBatch(core,'核心检测');
$('runAll').onclick=()=>runBatch(hosts.map(h=>h.host),'完整检测');
$('stop').onclick=()=>{stopRequested=true; render();};
$('manual').addEventListener('close',()=>{$('paste').value='';});
$('expected').oninput=()=>{expected();render();};
function resetList(){page=1; render();}
$('search').oninput=resetList; $('scope').onchange=resetList; $('ruleScope').onchange=resetList;
$('prev').onclick=()=>{page--; render();}; $('next').onclick=()=>{page++; render();};
for (const key of ['hosts','rules']) $(key+'Tab').onclick=()=>{
  tab=key; $('search').value=''; resetList();
  if (window.matchMedia('(max-width: 780px)').matches) $('directory').scrollIntoView({block:'start'});
};
$('runAll').textContent='检测全部 '+hosts.length+' 站';
$('info').onclick=()=>$('guide').showModal();
render();
