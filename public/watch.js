import {route,viewHref} from './routes.js';
import {onRoute,setAddress} from './navigation.js';
import {baseLanguage,cloudName,defaultLanguage} from './registry.js';
import {followedKeys,isFollowed,t,toggleFollow} from './shell.js';
import {feedFilterLimit,feedTokenLimit,targetForKey,watchBadgeStyles,watchServices,watchState,watchTargets} from './watch-targets.js';
import {mountWatchAlerts} from './watch-alerts.js';

const byId=id=>document.getElementById(id);
const badgeTarget=byId('badgeTarget');
const preview=byId('badgePreview');
const conditions=['new','change','resolved','region','observe','quiet'];
const preferencesKey='isup-alert-options-v1';
const feedUrlLimit=7000;
const defaultPreferences={new:true,change:true,resolved:true,region:false,observe:false,quiet:false,start:'23:00',end:'08:00'};
const preferences={...defaultPreferences};
try { Object.assign(preferences,JSON.parse(localStorage.getItem(preferencesKey) || '{}')); } catch {}
let cloud=[];
let ai=[];
let style='flat';
const labels={v:'vendor',r:'watchTypeRegion',s:'watchTypeService',a:'aiOfficialLabel',i:'watchTypeIncident'};
const good=new Set(['normal','noReports','resolved']);
const bad=new Set(['active','major','critical','unreachable']);
const alerts=mountWatchAlerts(()=>({
  targets:followedTargets().map(target=>target.key),
  conditions:preferences,
  zone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  // Alerts are written in the interface language.
  lang:baseLanguage(document.documentElement.lang) || defaultLanguage,
}));

function node(tag,content,className) {
  const element=document.createElement(tag);
  if (content) element.textContent=content;
  if (className) element.className=className;
  return element;
}
function targetName(target) {
  if (target.type==='i') return cloud.find(source=>source.id===target.provider)?.incidents.find(event=>event.id===target.id)?.title || t('watchTypeIncident')+' · '+target.provider.toUpperCase();
  if (target.type==='v') return cloudName(target.id,document.documentElement.lang);
  return target.label?t(target.label):target.name;
}

function followedTargets() {return followedKeys().map(targetForKey).filter(Boolean);}

function targetStatus(target) {
  const {code,count}=watchState(target,cloud,ai);
  const pending=target.ai?!ai.length:!cloud.length;
  return node('span',t(pending?'getting':'watchState_'+code,{n:count}),
    'service-status '+(!pending && good.has(code)?'operational':!pending && bad.has(code)?'degraded':'unknown'));
}

function renderCloudList(targets) {
  const rows=targets.slice(0,4).map(target=>{
    const link=node('a',null,'ai-component');
    link.href=target.href;
    link.append(node('span',targetName(target)),targetStatus(target));
    return link;
  });
  byId('cloudWatchList').replaceChildren(...(rows.length?rows:[node('p',t('noWatch'),'watch-empty')]));
}

function renderList(targets) {
  const list=byId('watchList');
  const focused=document.activeElement;
  const focusedKey=focused?.dataset.followKey;
  const focusedLink=focused?.dataset.watchKey;
  byId('watchListTitle').textContent=t('watchListCount',{n:targets.length});
  const rows=targets.map(target=>{
    const row=node('li',null,'watch-row');
    row.dataset.type=target.type;
    const link=node('a',targetName(target));
    link.href=target.href;
    link.dataset.watchKey=target.key;
    link.append(node('small',t(labels[target.type])));
    const remove=node('button','×','quiet-action');
    remove.type='button';
    remove.dataset.followKey=target.key;
    remove.setAttribute('aria-label',t('watchRemove',{name:targetName(target)}));
    remove.onclick=()=>toggleFollow(target.key);
    row.append(link,targetStatus(target),remove);
    return row;
  });
  list.replaceChildren(...(rows.length?rows:[node('li',t('noWatch'),'watch-empty')]));
  const suggestions=watchTargets.filter(target=>!isFollowed(target.key));
  const recommended=[...suggestions.filter(target=>target.type==='v').slice(0,4),
    ...suggestions.filter(target=>target.type==='r').slice(0,3),...suggestions.filter(target=>['s','a'].includes(target.type)).slice(0,3)];
  const add=recommended.map(target=>{
    const button=node('button','+ '+targetName(target),'quiet-action');
    button.type='button';
    button.dataset.followKey=target.key;
    button.append(node('small',t(labels[target.type])));
    button.onclick=()=>toggleFollow(target.key);
    return button;
  });
  byId('watchSuggestions').replaceChildren(...(add.length?[node('span',t('watchSuggestions')),...add]:[]));
  if (focusedLink || focusedKey) {
    const controls=byId('watchView').querySelectorAll('[data-watch-key],[data-follow-key]');
    const replacement=[...controls].find(control=>focusedLink?control.dataset.watchKey===focusedLink:control.dataset.followKey===focusedKey);
    (replacement || controls[0])?.focus({preventScroll:true});
  }
}

function savePreferences() {
  try { localStorage.setItem(preferencesKey,JSON.stringify(preferences)); } catch {}
  alerts.sync();
}
function renderConditions() {
  const rows=conditions.map(key=>{
    const label=node('label',null,'watch-condition');
    const checkbox=node('input');
    checkbox.type='checkbox';
    checkbox.checked=preferences[key]===true;
    checkbox.onchange=()=>{preferences[key]=checkbox.checked;savePreferences();};
    const words=node('span');
    words.append(node('strong',t('watchCondition_'+key)),node('small',t('watchConditionHelp_'+key)));
    label.append(checkbox,words);
    return label;
  });
  const times=node('div',null,'watch-times');
  for (const key of ['start','end']) {
    const label=node('label',t('watchQuiet_'+key));
    const input=node('input');
    input.type='time';
    input.value=preferences[key] || defaultPreferences[key];
    input.onchange=()=>{if (input.value) {preferences[key]=input.value;savePreferences();}};
    label.append(input);
    times.append(label);
  }
  byId('watchConditions').replaceChildren(...rows,times);
}

const htmlEscape=text=>text.replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[character]);
function updateBadge() {
  const target=targetForKey(badgeTarget.value);
  if (!target) return;
  const title=t('watchBadgeAlt',{name:targetName(target)});
  const href=new URL(target.href,location.origin);
  const url=new URL('/badge/'+target.type+'/'+encodeURIComponent(target.id)+'.svg',location.origin);
  url.searchParams.set('style',style);
  url.searchParams.set('lang',baseLanguage(document.documentElement.lang) || defaultLanguage);
  preview.alt=title+' · '+targetStatus(target).textContent;
  const imageUrl=new URL(url);
  imageUrl.searchParams.set('preview',String(Math.floor(Date.now()/60000)));
  if (preview.getAttribute('src')!==imageUrl.href) preview.src=imageUrl.href;
  const markdown='[!['+title.replace(/[\\[\]]/g,'\\$&')+']('+url.href+')](<'+href.href+'>)';
  const html='<a href="'+htmlEscape(href.href)+'"><img src="'+htmlEscape(url.href)+'" alt="'+htmlEscape(title)+'"></a>';
  for (const [id,code] of [['badgeMarkdown',markdown],['badgeHtml',html]]) {
    const output=byId(id);
    if (output.textContent!==code) output.textContent=code;
  }
  for (const button of byId('badgeStyles').children) {
    button.setAttribute('aria-pressed',String(button.dataset.style===style));
  }
}
function feedUrls(targets) {
  const groups=[[]];
  let length=0;
  let urlLength=0;
  for (const target of targets) {
    const token=(target.type+'-'+target.id).replace(/[%,]/g,encodeURIComponent);
    const encodedLength=new URLSearchParams({w:token}).toString().length-2;
    let group=groups.at(-1);
    if (group.length===feedTokenLimit || length+1+token.length>feedFilterLimit || urlLength+3+encodedLength>feedUrlLimit) {
      group=[];
      groups.push(group);
      length=0;
      urlLength=0;
    }
    length+=token.length+Number(group.length>0);
    urlLength+=encodedLength+(group.length?3:0);
    group.push(token);
  }
  return groups.map(group=>{
    const feed=new URL('/feed.xml',location.origin);
    if (group.length) feed.searchParams.set('w',group.join(','));
    return feed.href;
  });
}
function renderFeeds(targets) {
  const [main,...extra]=feedUrls(targets);
  const primary=byId('watchRss');
  const additional=byId('watchAdditionalFeeds');
  if (primary.href!==main) {
    primary.href=main;
    primary.textContent=main;
  }
  if (extra.join('\n')===additional.dataset.urls) {
    for (const button of additional.querySelectorAll('button')) button.textContent=t('copy');
    return;
  }
  additional.dataset.urls=extra.join('\n');
  additional.replaceChildren(...extra.map((url,index)=>{
    const row=node('div',null,'watch-code');
    const link=node('a',url);
    link.id='watchRss-'+(index+2);
    link.href=url;
    const button=node('button',t('copy'),'quiet-action');
    button.type='button';
    button.dataset.watchCopy=link.id;
    row.append(link,button);
    return row;
  }));
}
function renderSubscription(targets) {
  renderFeeds(targets);
  const {params}=route();
  const requested=targetForKey(params.get('target') || '');
  const available=[...targets,...watchTargets];
  if (requested) available.push(requested);
  const options=new Map(available.map(target=>[target.key,target]));
  const keys=[...options.keys()];
  const selection=requested?.key || badgeTarget.value;
  if (badgeTarget.options.length!==keys.length || [...badgeTarget.options].some((option,index)=>option.value!==keys[index])) {
    badgeTarget.replaceChildren(...keys.map(key=>new Option('',key)));
  }
  for (const option of badgeTarget.options) {
    const target=options.get(option.value);
    const label=targetName(target)+' · '+t(labels[target.type]);
    if (option.textContent!==label) option.textContent=label;
  }
  const selected=options.has(selection)?selection:(targets[0]?.key || 'cloudflare');
  if (badgeTarget.value!==selected) badgeTarget.value=selected;
  const appearance=params.get('style');
  style=watchBadgeStyles.has(appearance)?appearance:'flat';
  updateBadge();
}
function renderFollowed() {
  const [page,service]=route().parts;
  const button=byId('serviceFollow');
  const key='service:'+service;
  button.hidden=page!=='network' || !Object.hasOwn(watchServices,service);
  button.onclick=()=>toggleFollow(key);
  button.setAttribute('aria-pressed',String(isFollowed(key)));
  button.textContent=isFollowed(key)?'★ '+t('following'):'☆ '+t('follow');
  const targets=followedTargets();
  if (page==='cloud' || page==='region') renderCloudList(targets);
  if (page!=='watch') return;
  renderList(targets);
  renderSubscription(targets);
}

function updateBadgeLink() {
  const {params}=route();
  params.set('tab','badge');
  params.set('target',badgeTarget.value);
  params.set('style',style);
  setAddress(viewHref('watch',params),{replace:true});
  updateBadge();
}
badgeTarget.addEventListener('change',updateBadgeLink);
byId('badgeStyles').addEventListener('click',event=>{
  const button=event.target.closest('button[data-style]');
  if (!button) return;
  style=button.dataset.style;
  updateBadgeLink();
});
byId('watchView').addEventListener('click',async event=>{
  const button=event.target.closest('button[data-watch-copy]');
  if (!button) return;
  const source=byId(button.dataset.watchCopy);
  try {
    await navigator.clipboard.writeText(source.textContent);
    byId('watchFeedback').textContent=t('watchCopied');
  } catch {
    const selection=window.getSelection();
    const range=document.createRange();
    range.selectNodeContents(source);
    selection.removeAllRanges();
    selection.addRange(range);
    byId('watchFeedback').textContent=t('watchCopyUnavailable');
  }
});
function renderRoute() {
  renderFollowed();
  const current=route();
  if (current.parts[0]==='watch') void alerts.load();
  if (current.parts[0]==='watch' && current.params.get('tab')==='badge') {
    requestAnimationFrame(()=>byId('statusBadges').scrollIntoView({block:'start'}));
  }
}
document.addEventListener('isup-cloud-data',event=>{cloud=event.detail;renderFollowed();});
document.addEventListener('isup-ai-data',event=>{ai=event.detail;renderFollowed();});
document.addEventListener('isup-settings',()=>{renderConditions();renderFollowed();alerts.render();alerts.sync();});
document.addEventListener('isup-watch',()=>{renderFollowed();alerts.sync();});
onRoute(renderRoute);
renderConditions();
renderRoute();
