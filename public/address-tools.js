// Two address tools that need no probe: the subnet calculator (in the browser, nothing sent) and bulk IP lookup
// (the site's IP database, ten addresses a request, not logged or stored). toolbox.js shows the panel for its mode.
import {viewHref} from './routes.js';
import {setAddress} from './navigation.js';
import {t} from './shell.js';
import {publicAddress} from './ip-address.js';
import {describePrefix,parsePrefix,prefixContains,splitPrefix} from './cidr.js';
import {batches,bulkCsv,bulkLimit,bulkRow,parseAddressList} from './bulk-ip.js';

const $=id=>document.getElementById(id);
function node(tag,text,className) {
  const value=document.createElement(tag);
  if (text!=null) value.textContent=text;
  if (className) value.className=className;
  return value;
}
const number=value=>BigInt(value).toLocaleString(document.documentElement.lang);
function rows(items) {
  const list=node('dl',null,'registry-rows');
  for (const [label,value] of items) {
    const item=node('div');
    const cell=node('dd',null,'mono');
    cell.append(value);
    item.append(node('dt',label),cell);
    list.append(item);
  }
  return list;
}
function field(labelKey,input) {
  const label=node('label');
  label.append(node('span',t(labelKey)),input);
  return label;
}
function input(id,value,placeholder) {
  const control=node('input');
  Object.assign(control,{id,value:value || '',placeholder,autocomplete:'off',spellcheck:false});
  control.setAttribute('autocapitalize','none');
  return control;
}
// Each panel has its own status line under its form (the shared one sits below the probe tools' results).
function status(text) {
  const line=$('addressStatus');
  if (line) line.textContent=text;
}
function statusLine() {
  const line=node('p',null,'address-status');
  line.id='addressStatus';
  line.setAttribute('role','status');
  return line;
}

let current=null;
let bulkState=null;
let csvUrl=null;

export function renderAddressTool(mode,params) {
  const panel=$('addressTool');
  panel.hidden=!['cidr','bulk'].includes(mode);
  if (panel.hidden) { current=null; panel.replaceChildren(); return; }
  current={mode,params};
  if (mode==='cidr') cidrPanel(panel,params);
  else bulkPanel(panel,params);
}
document.addEventListener('isup-settings',()=>{ if (current) renderAddressTool(current.mode,current.params); });

// ---- Subnet calculator -------------------------------------------------------------------------------------------
function cidrPanel(panel,params) {
  const form=node('form',null,'tool-form');
  const target=input('cidrTarget',params.get('target'),'192.0.2.0/24');
  target.maxLength=64;
  const submit=node('button',t('cidrRun'),'primary');
  form.append(field('cidrTarget',target),submit);
  const result=node('div',null,'cidr-result');
  panel.replaceChildren(form,node('p',t('cidrLocal'),'tool-result-note'),statusLine(),result);
  const run=()=>{
    const prefix=parsePrefix(target.value);
    target.setCustomValidity(prefix || !target.value.trim()?'':t('cidrInvalid'));
    if (!prefix) {
      result.replaceChildren();
      status(target.value.trim()?t('cidrInvalid'):'');
      return;
    }
    const value=target.value.trim();
    if (value!==(current.params.get('target') || '')) {
      current.params=new URLSearchParams({target:value});
      setAddress(viewHref('tools/cidr',current.params),{replace:true});
    }
    status('');
    result.replaceChildren(...cidrResult(prefix,current.params));
  };
  form.addEventListener('submit',event=>{ event.preventDefault(); run(); });
  target.addEventListener('input',()=>target.setCustomValidity(''));
  if (target.value) run();
}

function cidrResult(prefix,params) {
  const info=describePrefix(prefix);
  const out=[];
  const heading=node('div',null,'registry-heading');
  heading.append(node('h3',info.cidr,'mono'),
    node('span',t(publicAddress(info.network)?'cidrPublic':'cidrReserved'),'service-status unknown'));
  out.push(heading);
  if (info.hostSet) out.push(node('p',t('cidrHostSet',{input:info.input,cidr:info.cidr}),'tool-result-note'));
  const items=[[t('cidrNetwork'),info.network],[t('cidrRange'),info.first+' – '+info.last],[t('cidrSize'),number(info.size)]];
  if (!info.v6) {
    items.push([t('cidrNetmask'),info.netmask],[t('cidrWildcard'),info.wildcard]);
    if (info.broadcast) items.push([t('cidrBroadcast'),info.broadcast]);
    items.push([t('cidrHosts'),number(info.hosts)+(info.hosts>0n?' · '+info.firstHost+' – '+info.lastHost:'')]);
  }
  out.push(rows(items));

  // Split into equal subnets: up to eight bits longer for IPv4, and down to /64s (or 16 bits longer) for IPv6.
  const width=info.v6?128:32;
  if (prefix.bits<width) {
    const box=node('div',null,'cidr-split');
    const select=node('select');
    select.id='cidrSplit';
    const top=Math.min(width,info.v6?Math.max(prefix.bits+16,64):prefix.bits+8);
    const wanted=Number(params.get('split'));
    for (let length=prefix.bits+1;length<=top;length++) {
      const option=node('option','/'+length);
      option.value=String(length);
      select.append(option);
    }
    // Default: /64s for an IPv6 prefix shorter than that, otherwise two bits longer (a /24 into /26s).
    const fallback=Math.min(top,info.v6 && prefix.bits<64?64:prefix.bits+2);
    select.value=String(wanted>prefix.bits && wanted<=top?wanted:fallback);
    const list=node('div');
    const show=()=>{
      const split=splitPrefix(prefix,Number(select.value));
      const items=node('ul',null,'cidr-subnets mono');
      items.append(...split.subnets.map(subnet=>node('li',subnet)));
      list.replaceChildren(items);
      if (split.total>BigInt(split.subnets.length)) {
        list.append(node('p',t('cidrSplitMore',{n:number(split.total),shown:split.subnets.length}),'tool-result-note'));
      }
    };
    select.addEventListener('change',show);
    box.append(field('cidrSplit',select),list);
    show();
    out.push(box);
  }

  // Whether an address is inside the prefix.
  const check=node('form',null,'cidr-contains');
  const address=input('cidrContains','', info.v6?'2001:db8::1':'192.0.2.10');
  address.maxLength=64;
  const answer=node('p',null,'tool-result-note');
  answer.setAttribute('role','status');
  const test=()=>{
    const value=address.value.trim();
    answer.textContent=value?t(prefixContains(prefix,value)?'cidrContainsYes':'cidrContainsNo',{ip:value,cidr:info.cidr}):'';
  };
  address.addEventListener('input',test);
  check.addEventListener('submit',event=>{ event.preventDefault(); test(); });
  check.append(field('cidrContains',address));
  out.push(check,answer);

  if (publicAddress(info.network)) {
    const link=node('a',t('cidrBgp')+' →','egress-more');
    link.href=viewHref('tools/bgp',{target:info.cidr});
    out.push(link);
  }
  return out;
}

// ---- Bulk IP lookup ----------------------------------------------------------------------------------------------
function bulkPanel(panel) {
  const form=node('form',null,'tool-form bulk-form');
  const area=node('textarea');
  Object.assign(area,{id:'bulkTarget',rows:6,spellcheck:false,placeholder:'1.1.1.1\n8.8.8.8\n2606:4700:4700::1111'});
  area.setAttribute('autocapitalize','none');
  const submit=node('button',t('bulkRun'),'primary');
  submit.id='bulkSubmit';
  form.append(field('bulkTarget',area),submit);
  const result=node('div',null,'bulk-result');
  panel.replaceChildren(form,node('p',t('bulkNote',{n:bulkLimit}),'tool-result-note'),statusLine(),result);
  if (bulkState) {
    area.value=bulkState.text;
    if (bulkState.rows) {
      status(bulkState.failure?t(bulkState.failure):t('bulkDone',{n:bulkState.rows.length}));
      result.replaceChildren(...bulkResult(bulkState));
    }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    void runBulk(area.value,submit,result);
  });
}

async function runBulk(text,submit,result) {
  bulkState?.controller?.abort();
  const parsed=parseAddressList(text);
  const controller=new AbortController();
  bulkState={text,parsed,rows:null,controller,build:null};
  const state=bulkState;
  if (!parsed.addresses.length) {
    status(t('bulkEmpty'));
    result.replaceChildren(...skipped(parsed));
    return;
  }
  submit.disabled=true;
  const records=new Map();
  const groups=batches(parsed.addresses);
  let failure=null;
  try {
    for (const [index,group] of groups.entries()) {
      status(t('bulkProgress',{done:index*10,total:parsed.addresses.length}));
      const response=await fetch('/api/ip/bulk',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
        referrerPolicy:'no-referrer',body:JSON.stringify({ips:group}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
      if (!response.ok) {
        failure=response.status===429?'bulkRateLimit':'bulkUnavailable';
        break;
      }
      const body=await response.json();
      state.build=body?.build?.version || state.build;
      for (const ip of group) records.set(ip,body?.results?.[ip] ?? null);
    }
  } catch (error) {
    if (controller.signal.aborted && state!==bulkState) return;
    failure='bulkUnavailable';
    console.warn('Bulk lookup failed',error.message);
  } finally {
    submit.disabled=false;
  }
  if (state!==bulkState) return;
  state.rows=parsed.addresses.filter(ip=>records.has(ip)).map(ip=>bulkRow(ip,records.get(ip)));
  state.failure=failure;
  status(failure?t(failure):t('bulkDone',{n:state.rows.length}));
  result.replaceChildren(...bulkResult(state));
}

function skipped(parsed) {
  const out=[];
  if (parsed.over) out.push(node('p',t('bulkOver',{limit:bulkLimit,n:parsed.over}),'tool-result-note'));
  if (parsed.reserved.length) out.push(node('p',t('bulkReserved',{list:parsed.reserved.join(', ')}),'tool-result-note'));
  if (parsed.invalid.length) out.push(node('p',t('bulkInvalid',{list:parsed.invalid.slice(0,20).join(', ')}),'tool-result-note'));
  return out;
}

function bulkResult(state) {
  const regions=new Intl.DisplayNames([document.documentElement.lang],{type:'region',fallback:'code'});
  const country=code=>/^[A-Z]{2}$/i.test(code || '')?regions.of(code.toUpperCase()):'';
  const wrap=node('div',null,'probe-table-scroll');
  const table=node('table',null,'probe-table bulk-table');
  const header=table.createTHead().insertRow();
  for (const key of ['bulkColAddress','bulkColNetwork','bulkColLocation','bulkColCloud']) {
    const cell=node('th',t(key));
    cell.scope='col';
    header.append(cell);
  }
  const body=table.createTBody();
  for (const row of state.rows) {
    const line=body.insertRow();
    const ipCell=line.insertCell();
    const link=node('a',row.ip,'mono');
    link.href=viewHref('tools/ip',{target:row.ip});
    ipCell.append(link);
    if (row.state!=='found') {
      const cell=line.insertCell();
      cell.colSpan=3;
      cell.textContent=t(row.state==='deferred'?'bulkDeferred':'bulkNoRecord');
      continue;
    }
    line.insertCell().textContent=[row.asn,row.operator].filter(Boolean).join(' · ') || '—';
    line.insertCell().textContent=row.anycast?t('bulkAnycast'):[row.city,country(row.country)].filter(Boolean).join(' · ') || '—';
    line.insertCell().textContent=row.cloud || '—';
  }
  wrap.append(table);
  const out=[wrap];
  if (state.rows.length) {
    const download=node('a',t('bulkCsv'),'quiet-action');
    download.id='bulkCsv';
    if (csvUrl) URL.revokeObjectURL(csvUrl);
    csvUrl=URL.createObjectURL(new Blob([bulkCsv(state.rows)],{type:'text/csv'}));
    download.href=csvUrl;
    download.download='isup-ip-lookup.csv';
    out.push(download);
  }
  if (state.build) out.push(node('p',t('bulkSource',{version:state.build}),'tool-result-note'));
  out.push(...skipped(state.parsed));
  return out;
}
