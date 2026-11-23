import {catalog} from './catalog.js';
import {discovery} from './discovery.js';
const $ = id => document.getElementById(id);
const entries = new Map(discovery.entries.map(e=>[e.target,e]));
$('ruleCount').textContent = '36 + '+discovery.entries.filter(e=>e.rule).length+' + 1';

const core = ['claude.ai','api.anthropic.com','bridge.claudeusercontent.com'];
const hosts = [...catalog.hosts].sort((a,b) => {
  const rank = h => core.includes(h.host) ? core.indexOf(h.host) : 3;
  return rank(a)-rank(b);
});
const states = new Map();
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
  target.append(element('div',h.host,'mono'),element('div',h.service+'　·　'+(h.rules.length?'覆盖规则 '+h.rules.map(n=>'#'+n).join(' / '):'附加对照 · 无同域规则'),'sub'));
  if (!h.rules.length && entries.get(h.host)?.rule) target.lastChild.textContent=h.service+'　·　新增生效规则';
  const [label,cls]=view(h.host), state=element('div',label,'state '+cls);
  if (rec?.ip) state.append(element('div',rec.ip+' · '+rec.colo,'mono'),element('small',rec.source+' · '+rec.time));
  const go=button(rec?.busy?'检测中':'检测','action',()=>check(h.host));
  go.disabled=Boolean(rec?.busy || batch);
  const manual=button('原始回显','link',()=>openManual(h.host));
  manual.disabled=Boolean(rec?.busy);
  row.append(target,state,go,manual);
  return row;
}
function ruleRow(r) {
  const row=element('div',undefined,'row rule'), cell=element('div',undefined,'target');
  const related=hosts.filter(h=>h.rules.includes(r.id));
  const coverage=related.length ? related.map(h=>h.host).join('、') :
    (r.id>=25 && r.id<=30 ? 'UDP / STUN，需查实际连接' : r.id>=34 ? '目的 IP 匹配，需查实际连接' : '暂无可用的同域 HTTPS 回显');
  cell.append(element('div',r.text,'mono'),element('div',coverage,'sub'));
  row.append(element('span','#'+String(r.id).padStart(2,'0'),'num'),cell);
  return row;
}
function discoveryRow(e) {
  const row=element('div',undefined,'row extended'), cell=element('div',undefined,'target');
  const status=e.pending?'待填写实际主机':e.rule?'新增生效':e.activeExtra?'已生效 · IP 补充':'原规则覆盖 '+e.covered.map(n=>'#'+n).join(' / ');
  cell.append(element('div',e.target,'mono'),element('div',e.group+' · '+status+' · '+e.note,'sub'));
  if (e.rule) cell.append(element('div',e.rule,'sub mono'));
  for (const [i,url] of (discovery.sources[e.group]||[]).entries()) {
    const link=element('a','来源 '+(i+1),'source'); link.href=url; link.rel='noopener noreferrer'; link.target='_blank'; cell.append(link);
  }
  row.append(cell); return row;
}
function render() {
  const query=$('search').value.trim().toLowerCase(), scope=$('scope').value;
  $('hostsTab').setAttribute('aria-pressed',tab==='hosts');
  $('rulesTab').setAttribute('aria-pressed',tab==='rules');
  $('scope').hidden=tab!=='hosts'; $('ruleScope').hidden=tab!=='rules';
  const selection=$('ruleScope').value;
  $('ingress').hidden=tab!=='rules' || !['all','new','ip'].includes(selection) || !($('ingress').textContent.toLowerCase().includes(query));
  const busy=batch || [...states.values()].some(record=>record.busy);
  $('run').disabled=busy; $('runAll').disabled=busy;
  $('stop').hidden=!batch; $('stop').disabled=stopRequested;
  $('expected').disabled=batch;
  const list=element('div',undefined,'list');
  if (tab==='hosts') {
    for (const h of hosts) {
      const active=h.rules.length || entries.get(h.host)?.rule;
      if ((scope==='covered'&&!active)||(scope==='candidate'&&active)) continue;
      if ([h.host,h.service,...h.rules.map(n=>'#'+n)].join(' ').toLowerCase().includes(query)) list.append(hostRow(h));
    }
  } else {
    for (const e of discovery.entries) {
      if (selection==='locked' || (selection==='new' && !e.rule) ||
          (selection==='domain' && e.kind.includes('CIDR')) || (selection==='ip' && !e.kind.includes('CIDR')) ||
          (selection==='pending' && !e.pending)) continue;
      if (![e.group,e.target,e.note,e.rule||'',e.kind,...e.covered.map(n=>'#'+n)].join(' ').toLowerCase().includes(query)) continue;
      list.append(discoveryRow(e));
    }
    if (['all','locked'].includes(selection)) for (const r of catalog.rules) {
      if ([r.text,'#'+r.id,...r.services,...hosts.filter(h=>h.rules.includes(r.id)).map(h=>h.host)].join(' ').toLowerCase().includes(query)) list.append(ruleRow(r));
    }
  }
  if (!list.childElementCount && $('ingress').hidden) list.append(element('p','没有匹配项','row'));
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
  batch=true; stopRequested=false; tab='hosts'; $('scope').value='all'; $('search').value='';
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
$('search').oninput=render; $('scope').onchange=render; $('ruleScope').onchange=render;
for (const key of ['hosts','rules']) $(key+'Tab').onclick=()=>{tab=key; render();};
render();
