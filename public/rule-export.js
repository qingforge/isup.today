import {discovery} from './discovery.js';
import {route} from './routes.js';
import {t} from './shell.js';
import {majorServiceHosts,splitExits} from './split.js';

const extensions = {clash:'yaml', singbox:'json', surge:'conf', quantumult:'conf', domains:'txt'};
const claudeGroups = new Set(['Anthropic','Anthropic 入站','Anthropic 规则集','Claude 客户端','Artifact 资源','云端沙箱']);
const quantumultTypes = {DOMAIN:'host','DOMAIN-SUFFIX':'host-suffix','IP-CIDR':'ip-cidr','IP-CIDR6':'ip6-cidr'};
const singBoxFields = {DOMAIN:'domain','DOMAIN-SUFFIX':'domain_suffix','IP-CIDR':'ip_cidr','IP-CIDR6':'ip_cidr'};
const $ = id => document.getElementById(id);

export function buildRules(hosts, selected, format, policy, includeIps, measured=[], major=[]) {
  const picked = new Set(selected);
  const source = hosts.filter(host=>picked.has(host.profile)).map(host=>({kind:'DOMAIN',target:host.host}));
  if (picked.has('claude')) source.push(...discovery.entries.filter(item=>claudeGroups.has(item.group)));
  const unique = new Map();
  const add = (kind,target,outbound,group)=>{
    const key=kind+','+target;
    if (!unique.has(key)) unique.set(key,{kind,target,policy:outbound,group});
  };
  for (const {target,policy:outbound} of measured) add('DOMAIN',target,outbound,'measured');
  let excluded = 0;
  for (const {kind,target} of source) {
    if (!Object.hasOwn(singBoxFields,kind)) { excluded++; continue; }
    if (kind.startsWith('IP-') && (!includeIps || format === 'domains')) continue;
    add(kind,target,policy,'catalog');
  }
  for (const {target,policy:outbound,domestic} of major) add('DOMAIN',target,outbound,domestic?'domestic':'overseas');
  const rules = [...unique.values()];
  const grouped = new Map();
  for (const rule of rules) {
    const key=JSON.stringify([rule.group,format==='domains'?'':rule.policy]);
    if (!grouped.has(key)) grouped.set(key,{id:rule.group,policy:format==='domains'?'':rule.policy,entries:[]});
    grouped.get(key).entries.push(rule);
  }
  const groups=[...grouped.values()];
  const summary={count:rules.length,excluded,groups:groups.map(({id,policy,entries})=>({id,policy,count:entries.length}))};
  if (format === 'singbox') {
    const entries=groups.map(({policy:outbound,entries})=>{
      const fields=new Map();
      for (const {kind,target} of entries) {
        const field=singBoxFields[kind];
        if (!fields.has(field)) fields.set(field,[]);
        fields.get(field).push(target);
      }
      return {...Object.fromEntries(fields),action:'route',outbound};
    });
    return {...summary,output:JSON.stringify({route:{rules:entries}},null,2)+'\n'};
  }
  const lines = rules.map(({kind,target,policy})=>{
    if (format === 'domains') return kind === 'DOMAIN-SUFFIX' ? '.'+target : target;
    if (format === 'quantumult') return [quantumultTypes[kind],target,policy].join(', ');
    const line = [kind,target,policy,...(kind.startsWith('IP-') ? ['no-resolve'] : [])].join(',');
    return format === 'clash' ? '  - '+JSON.stringify(line) : line;
  });
  const header = {clash:lines.length ? 'rules:' : 'rules: []',surge:'[Rule]',quantumult:'[filter_local]'};
  return {...summary,output:[header[format],...lines].filter(Boolean).join('\n')+'\n'};
}

export function mountRuleExport(hosts, profiles) {
  const form = $('ruleOptions');
  const services = $('ruleServices');
  const status = $('ruleActionStatus');
  for (const [id,{name}] of Object.entries(profiles)) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = id;
    input.name = 'service';
    input.checked = true;
    label.append(input,name);
    services.append(label);
  }
  const formats = [...$('ruleFormat').querySelectorAll('input')];
  const selectedFormat = ()=>formats.find(input=>input.checked);
  const split = $('ruleSplit');
  const policies = $('ruleSplitPolicies');
  const splitNotice = $('ruleSplitNotice');
  const editedPolicies=new Map();
  const policyField = $('rulePolicy');
  const majorOption = $('ruleMajorCatalog');
  const overseasField = $('ruleOverseasPolicy');
  const domesticField = $('ruleDomesticPolicy');
  const rangeOption = $('ruleIncludeIps');
  const inputs = [...services.querySelectorAll('input')];
  let output = '';
  const validPolicy=value=>Boolean(value) && !/[,\r\n\u0000-\u001f\u007f]/.test(value);

  function renderSplitOptions() {
    const focused=policies.contains(document.activeElement)?document.activeElement:null;
    const selection=focused?[focused.selectionStart,focused.selectionEnd]:null;
    for (const input of policies.querySelectorAll('input')) editedPolicies.set(input.dataset.ip,input.value);
    const exits=split.value?splitExits(split.value):[];
    splitNotice.hidden=!split.value;
    if (split.value) {
      splitNotice.textContent=t(exits.length?'ruleSplitHint':'ruleSplitEmpty');
      if (!exits.length) {
        const link=document.createElement('a');
        link.href='#split/'+split.value;
        link.textContent=t('splitRun');
        splitNotice.append(' ',link);
      }
    }
    policies.replaceChildren(...exits.map(([ip],index)=>{
      const label=document.createElement('label');
      label.className='rule-field';
      const name=document.createElement('span');
      name.textContent=t('ruleSplitPolicy',{ip});
      const input=document.createElement('input');
      input.dataset.ip=ip;
      input.maxLength=64;
      input.value=editedPolicies.get(ip) ?? ('EXIT-'+(index+1));
      label.append(name,input);
      return label;
    }));
    if (focused) {
      const replacement=[...policies.querySelectorAll('input')].find(input=>input.dataset.ip===focused.dataset.ip);
      replacement?.focus({preventScroll:true});
      replacement?.setSelectionRange(...selection);
    }
  }

  function render() {
    const format = selectedFormat().value;
    const pick = inputs.filter(input=>input.checked).map(input=>input.value);
    const domainsOnly=format==='domains';
    rangeOption.disabled = domainsOnly;
    policyField.disabled = domainsOnly;
    $('ruleMajorPolicies').hidden=domainsOnly || !majorOption.checked;
    overseasField.disabled=domesticField.disabled=$('ruleMajorPolicies').hidden;
    const policy = policyField.value.trim();
    const baseInvalid = !policyField.disabled && pick.length && !validPolicy(policy);
    policyField.setCustomValidity(baseInvalid ? t('rulePolicyError') : '');
    const majorPolicies=[domesticField,overseasField];
    for (const input of majorPolicies) {
      input.setCustomValidity(!input.disabled && !validPolicy(input.value.trim())?t('rulePolicyError'):'');
    }
    const splitPolicies=[...policies.querySelectorAll('input')];
    const measuredPolicies=new Map(splitPolicies.map(input=>[input.dataset.ip,input.value.trim()]));
    for (const input of splitPolicies) {
      input.disabled=domainsOnly;
      input.setCustomValidity(!input.disabled && !validPolicy(input.value.trim())?t('rulePolicyError'):'');
    }
    const invalid=baseInvalid || [...majorPolicies,...splitPolicies].some(input=>!input.disabled && !input.validity.valid);
    const measured=split.value ? splitExits(split.value).flatMap(([ip,items])=>
      items.map(([,target])=>({target,policy:measuredPolicies.get(ip)}))) : [];
    const major=majorOption.checked?majorServiceHosts.map(({target,domestic})=>({
      target,domestic,policy:(domestic?domesticField:overseasField).value.trim(),
    })):[];
    const rules = buildRules(hosts,pick,format,policy,rangeOption.checked,measured,major);
    output = invalid ? '' : rules.output;
    $('ruleOutput').textContent = output || t('rulePolicyError');
    $('ruleFormatName').textContent=selectedFormat().closest('label').querySelector('strong').textContent;
    $('ruleCount').textContent = t('ruleCount',{n:rules.count});
    $('ruleGroups').replaceChildren(...(invalid?[]:rules.groups.map(({id,policy,count})=>{
      const item=document.createElement('li');
      const outbound=document.createElement('strong');
      outbound.textContent=policy;
      item.append(t('ruleGroup_'+id));
      if (policy) item.append(' → ',outbound);
      item.append(' · '+count);
      return item;
    })));
    $('ruleExclusions').textContent = rules.excluded ? t('ruleExclusions',{n:rules.excluded}) : '';
    $('copyRules').disabled = $('downloadRules').disabled = invalid || rules.count === 0;
  }
  function applyLink() {
    const {parts:[view,pane],params} = route();
    if (view !== 'network' || pane !== 'rules') return;
    const format = params.get('fmt');
    const chosen = Object.hasOwn(extensions,format)?format:'clash';
    for (const input of formats) input.checked=input.value===chosen;
    const ids = params.has('svc')?new Set(params.get('svc').split(',')):null;
    for (const input of inputs) input.checked=!ids || ids.has(input.value);
    majorOption.checked=params.get('major')==='1';
    rangeOption.checked=params.get('cidr')==='1';
    split.value=['major','country'].includes(params.get('split'))?params.get('split'):'';
    renderSplitOptions();
    render();
  }
  form.addEventListener('submit',event=>event.preventDefault());
  form.addEventListener('input',event=>{
    status.textContent = '';
    if (event.target===split) renderSplitOptions();
    render();
    const params = new URLSearchParams({fmt:selectedFormat().value,svc:inputs.filter(input=>input.checked).map(input=>input.value).join(',')});
    if (majorOption.checked) params.set('major','1');
    if (rangeOption.checked) params.set('cidr','1');
    if (split.value) params.set('split',split.value);
    history.replaceState(null,'','#network/rules?'+params);
  });
  $('copyRules').onclick = async ()=>{
    try { await navigator.clipboard.writeText(output); status.textContent = t('rulesCopied'); }
    catch { status.textContent = t('rulesCopyFailed'); }
  };
  $('downloadRules').onclick = ()=>{
    const url = URL.createObjectURL(new Blob([output],{type:'text/plain;charset=utf-8'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'isup-rules.'+extensions[selectedFormat().value];
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),0);
  };
  window.addEventListener('hashchange',applyLink);
  for (const event of ['isup-settings','isup-split-results']) document.addEventListener(event,()=>{renderSplitOptions();render();});
  applyLink();
  render();
}
