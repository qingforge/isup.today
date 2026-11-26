import {route} from './routes.js';
import {t,formatTime,isFollowed,toggleFollow} from './shell.js';
import {serviceProfiles} from './service-profiles.js';

const $ = id=>document.getElementById(id);
const initials = {anthropic:'A',openai:'O',google:'G',github:'GH',deepseek:'DS',bedrock:'BR'};
const names = {anthropic:'Anthropic',openai:'OpenAI',google:'Google AI / Vertex',github:'GitHub',deepseek:'DeepSeek',bedrock:'Amazon Bedrock'};
const stateKeys = {none:'aiOperational',minor:'aiMinor',major:'aiMajor',critical:'aiCritical',maintenance:'aiMaintenance',reported:'aiReported',noReports:'aiNoReports',
  operational:'aiOperational',degraded_performance:'aiMinor',partial_outage:'aiMajor',major_outage:'aiCritical',under_maintenance:'aiMaintenance'};
let sources;
let request;
let lastRequest = 0;

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function providerText(tag,text,className) {
  const element=node(tag,text,className);
  if (text) {
    element.lang=/\p{Script=Han}/u.test(text)?'zh-CN':'en';
    element.dataset.providerText='';
  }
  return element;
}
function badge(source) {
  const key = !source ? (request ? 'loading' : 'unavailable') :
    source.availability === 'stale' ? 'stale' : source.availability === 'unavailable' ? 'unavailable' : stateKeys[source.state] || 'scoreUnknown';
  const tone = key === 'aiOperational' || key === 'aiNoReports' ? 'operational' :
    ['aiMinor','aiMajor','aiCritical','aiReported'].includes(key) ? 'degraded' : 'unknown';
  return node('span',t(key),'service-status '+tone);
}
function official(source) {
  const link = node('a',new URL(source.url).hostname+' ↗','ai-external');
  link.setAttribute('aria-label',t('aiOfficialLink'));
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}
function buildGrid() {
  return Object.entries(names).map(([id,name])=>{
    const source = sources?.get(id);
    const card = node('article',null,'reading ai-card');
    card.id = 'ai-provider-'+id;
    card.tabIndex = -1;
    const header = node('div',null,'ai-card-header');
    const mark = node('span',initials[id],'ai-mark');
    mark.setAttribute('aria-hidden','true');
    mark.dataset.vendor = id;
    const identity = node('div',null,'ai-identity');
    identity.append(node('h2',name));
    if (source?.url) identity.append(official(source));
    header.append(mark,identity,badge(source));
    card.append(header);
    if (source?.headline || source?.description && source.state !== 'none') {
      card.append(providerText('p',source.headline || source.description,'ai-notice'));
    }
    function componentRow(component) {
      const row = node('div',null,'ai-component');
      const bilingual=component.name.match(/^(.+?)\s*\(([^()]+)\)$/u);
      const localized=bilingual && /\p{Script=Han}/u.test(bilingual[1]) && /^[\p{Script=Latin}\d]/u.test(bilingual[2]) &&
        !/\p{Script=Han}/u.test(bilingual[2]);
      const name=localized?bilingual[document.documentElement.lang==='en'?2:1]:component.name;
      const label=providerText('span',name);
      if (localized) label.title=component.name;
      row.append(label,badge({availability:source.availability,state:component.status}));
      return row;
    }
    if (source?.components?.length) {
      const components = [...source.components].sort((a,b)=>Number(a.status==='operational')-Number(b.status==='operational'));
      card.append(...components.slice(0,4).map(componentRow));
      if (components.length > 4) {
        const details = node('details');
        details.append(node('summary',t('aiComponents',{n:components.length-4})),...components.slice(4).map(componentRow));
        card.append(details);
      }
    } else if (source?.fetchedAt) {
      card.append(node('small',t('aiChecked',{time:formatTime(source.fetchedAt,{dateStyle:'medium',timeStyle:'short'})})));
    }
    const links = node('div',null,'ai-links');
    for (const [slug,profile] of Object.entries(serviceProfiles).filter(([,profile])=>profile.provider===id)) {
      const link = node('a',profile.name+' →');
      link.href = '#network/'+slug;
      links.append(link);
    }
    const follow = node('button',null,'quiet-action ai-follow');
    follow.type = 'button';
    const key = 'ai:'+id;
    const showFollow = ()=> {
      const active = isFollowed(key);
      follow.textContent = (active?'★ ':'☆ ') + t(active?'following':'follow');
      follow.setAttribute('aria-pressed',String(active));
      follow.setAttribute('aria-label',t(active?'following':'follow')+' '+name);
    };
    follow.onclick = ()=>{toggleFollow(key);showFollow();};
    showFollow();
    links.append(follow);
    card.append(links);
    return card;
  });
}
function render() {
  if (sources) document.dispatchEvent(new CustomEvent('isup-ai-data',{detail:[...sources.values()]}));
  const active=document.activeElement;
  const focused=active?.closest('#aiStatusGrid .ai-card');
  const href=active?.getAttribute('href');
  const selector=active?.matches('summary')?'summary':active?.matches('.ai-follow')?'.ai-follow':null;
  const opened = new Set([...$('aiStatusGrid').querySelectorAll('details[open]')].map(details=>details.closest('article').querySelector('h2').textContent));
  const cards = buildGrid();
  for (const card of cards) {
    const details = card.querySelector('details');
    if (details && opened.has(card.querySelector('h2').textContent)) details.open = true;
  }
  $('aiStatusGrid').replaceChildren(...cards);
  if (focused) {
    const card=$(focused.id);
    const target=selector?card?.querySelector(selector):href?
      [...(card?.querySelectorAll('a') || [])].find(link=>link.getAttribute('href')===href):card;
    target?.focus({preventScroll:true});
  }
  $('cloudAiList').replaceChildren(...Object.entries(names).map(([id,name])=>{
    const source = sources?.get(id);
    const item = node('div',null,'ai-component');
    item.append(node('span',name),badge(source));
    return item;
  }));
  const [page,service] = route().parts;
  const strip = $('serviceOfficial');
  const assessment=$('assessmentOfficial');
  const profile=page==='network' && Object.hasOwn(serviceProfiles,service)?serviceProfiles[service]:null;
  const provider=profile?.provider;
  strip.hidden = !provider;
  if (!provider) {
    assessment.replaceChildren(node('span',t('aiOfficialLabel')),node('span',t('scoreUnknown'),'service-status unknown'));
    return;
  }
  const source = sources?.get(provider);
  const scoped=profile.component;
  const component=scoped && source?.components?.find(item=>item.name===scoped);
  const status=scoped && source ? {...source,state:component?.status} : source;
  const text = providerText('span',scoped?'':source?.headline || source?.description || '', 'service-official-note');
  strip.replaceChildren(node('strong',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status),text);
  assessment.replaceChildren(node('span',(scoped?profile.name:names[provider])+' · '+t('aiOfficialLabel')),badge(status));
  if (source?.url) strip.append(official(source));
}
function relevant() {
  const [page,service] = route().parts;
  return ['cloud','ai','region','watch'].includes(page) || (page==='network' && Object.hasOwn(serviceProfiles,service) && serviceProfiles[service].provider);
}
async function refresh() {
  if (!navigator.onLine || !relevant() || request || Date.now()-lastRequest<55000) return;
  const controller=new AbortController();
  request=controller;
  lastRequest = Date.now();
  if (!sources) render();
  try {
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(22000)]);
    const response = await fetch('/api/ai-status',{signal});
    if (!response.ok) throw Error('Unavailable');
    const body = await response.json();
    if (!Array.isArray(body.services) || !Object.keys(names).every(id=>body.services.some(service=>service.id===id))) throw Error('Invalid response');
    if (request!==controller || !navigator.onLine) return;
    sources = new Map(body.services.map(source=>[source.id,source]));
  } catch {
    if (request===controller) retainSources();
  } finally {
    if (request===controller) {request=null;render();}
  }
}
function retainSources() {
  if (sources) sources=new Map([...sources].map(([id,source])=>[id,{...source,availability:source.fetchedAt?'stale':'unavailable'}]));
}
function renderRoute() {
  render();
  void refresh();
  const {parts:[page],params} = route();
  const provider = params.get('provider');
  if (page === 'ai' && Object.hasOwn(names,provider)) {
    requestAnimationFrame(()=>{
      const card = $('ai-provider-'+provider);
      card?.focus({preventScroll:true});
      card?.scrollIntoView({block:'nearest'});
    });
  }
}
window.addEventListener('hashchange',renderRoute);
window.addEventListener('offline',()=>{
  request?.abort();
  request=null;
  retainSources();
  render();
});
window.addEventListener('online',()=>{lastRequest=0;void refresh();});
document.addEventListener('isup-settings',render);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) void refresh();});
setInterval(()=>{if (!document.hidden) void refresh();},60000);
renderRoute();
