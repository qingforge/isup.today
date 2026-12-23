import {byId,element as node} from './dom.js';
import {route} from './routes.js';
import {onRoute} from './navigation.js';
import {t} from './shell.js';
import {countryName,listSeparator} from './registry.js';
import {egressPool} from './egress-pools.js';
import {siteLogo,vendorMark} from './logos.js';

const groupsByKind={
  country:[
    // CN uses China-direct CORS JSON IP echoes; other regions use verified ccTLD/local sites with browser-readable /cdn-cgi/trace.
    // Major internet countries include 2-3 independent test endpoints.
    ['asia',[
      ['CN','myip.ipip.net'],['CN','api.mir6.com'],
      ['HK','www.price.com.hk'],['HK','www.discuss.com.hk'],
      ['TW','www.ithome.com.tw'],['TW','www.gamer.com.tw'],
      ['JP','www.conoha.jp'],['JP','www.pixiv.net'],
      ['KR','www.mk.co.kr'],['KR','www.namu.wiki'],
      ['SG','mothership.sg'],['SG','www.carousell.sg'],
      ['IN','www.groww.in'],['IN','www.scroll.in'],
      ['MY','www.mudah.my'],['PH','www.unbox.ph'],['VN','tinhte.vn'],['TH','www.ais.th'],['ID','www.kompas.id'],['PK','propakistani.pk'],
    ]],
    ['europe',[
      ['GB','www.ispreview.co.uk'],['GB','www.overclockers.co.uk'],
      ['DE','www.speedtest.de'],['DE','www.gamestar.de'],
      ['FR','www.20minutes.fr'],['FR','www.doctolib.fr'],
      ['NL','www.dumpert.nl'],['IT','www.hwupgrade.it'],['ES','www.pccomponentes.com'],['PL','www.x-kom.pl'],
      ['SE','www.inet.se'],['CH','www.nzz.ch'],['NO','www.prisjakt.no'],['FI','www.jimms.fi'],
      ['DK','www.proshop.dk'],['BE','www.standaard.be'],['AT','www.willhaben.at'],['IE','www.rte.ie'],
      ['PT','www.observador.pt'],['CZ','www.alza.cz'],['UA','dou.ua'],['RU','novayagazeta.ru'],['TR','www.ntv.com.tr'],
    ]],
    ['splitAmericas',[
      ['US','www.wired.com'],['US','www.cloudflare.com'],['US','techcrunch.com'],
      ['CA','www.cansumer.ca'],['CA','www.canadacomputers.com'],
      ['BR','www.olhardigital.com.br'],['BR','www.olx.com.br'],
      ['MX','www.eleconomista.com.mx'],['AR','www.tn.com.ar'],['CL','www.solotodo.cl'],['CO','www.enter.co'],
    ]],
    ['splitOtherRegions',[
      ['AU','www.ozbargain.com.au'],['AU','www.whirlpool.net.au'],
      ['NZ','www.geekzone.co.nz'],['AE','www.adnoc.ae'],['SA','www.okaz.com.sa'],
      ['IL','www.geektime.co.il'],['EG','www.ahram.org.eg'],['ZA','mybroadband.co.za'],['NG','www.thecable.ng'],
    ]],
  ],
  major:[
    ['splitAiSearch',[['Claude','claude.ai'],['ChatGPT','chatgpt.com'],['Perplexity','www.perplexity.ai'],['Quora','www.quora.com'],['Substack','substack.com']]],
    ['splitGaming',[['Epic Games','www.epicgames.com'],['Unreal Engine','www.unrealengine.com'],['SteamDB','steamdb.info'],
      ['Humble Bundle','www.humblebundle.com'],['itch.io','itch.io'],['Nexus Mods','www.nexusmods.com'],
      ['CurseForge','www.curseforge.com'],['FACEIT','www.faceit.com'],['HLTV','www.hltv.org'],['Bungie','www.bungie.net']]],
    ['splitMedia',[['Netflix','www.netflix.com',null,'openconnect.netflix.com'],['Spotify','open.spotify.com',null,'community.spotify.com'],
      ['Crunchyroll','www.crunchyroll.com'],['Vimeo','vimeo.com'],['Patreon','www.patreon.com']]],
    ['splitSocial',[['X','x.com'],['Discord','discord.com',null,'support.discord.com'],['Telegram Fragment','fragment.com'],
      ['LinkedIn','www.linkedin.com'],['Notion','www.notion.so'],['Medium','medium.com'],['Zoom','www.zoom.us']]],
    ['splitDev',[['GitLab','gitlab.com'],['Stack Overflow','stackoverflow.com'],['npm','registry.npmjs.org'],
      ['Docker Hub','hub.docker.com'],['Cloudflare','www.cloudflare.com'],['DigitalOcean','www.digitalocean.com'],['Linear','linear.app']]],
    ['splitShopping',[['PayPal','www.paypal.com',null,'newsroom.paypal-corp.com'],['Shopify','www.shopify.com'],
      ['SHEIN','www.shein.com'],['Wise','wise.com'],['Coinbase','www.coinbase.com'],['Canva','www.canva.com'],['Udemy','www.udemy.com']]],
    ['splitBaseline',[['splitCnDirect','myip.ipip.net','cn'],['splitCnMir6','api.mir6.com','cn']]],
  ],
};
// Responses observed on 2026-11-24. A browser may hide the status behind a CORS error.
const endpointAudit=new Map([
  ['www.google.com',404],['www.bing.com',404],['www.baidu.com',404],['www.youtube.com',404],
  ['www.tiktok.com',302],['www.bilibili.com',404],['telegram.org',200],['www.instagram.com',200],
  ['weixin.qq.com',404],['github.com',404],['gitee.com',404],['www.amazon.com',404],
  ['www.taobao.com',302],['www.alipay.com',302],
]);
const auditLabels={200:'splitAuditPage',302:'splitAuditRedirect',404:'splitAuditMissing'};
const businessEndpoints={
  'myip.ipip.net':{host:'myip.ipip.net',path:'/json',format:'ipipJson'},
  'api.mir6.com':{host:'api.mir6.com',path:'/api/ip_json',format:'mir6Json'},
  'www.youtube.com':{host:'redirector.googlevideo.com',path:'/report_mapping?di=no',format:'googleVideo'},
  'www.bilibili.com':{host:'api.live.bilibili.com',path:'/xlive/web-room/v1/index/getIpInfo',format:'bilibiliLive'},
};
const businessAudit={
  'www.baidu.com':'splitAuditBaidu',
  'www.tiktok.com':'splitAuditTikTok',
  'www.amazon.com':'splitAuditAmazon',
  'www.taobao.com':'splitAuditTaobao',
  'www.alipay.com':'splitAuditAlipay',
};
const namedRegions=new Set(['CN','HK','TW']);
const results={country:new Map(),major:new Map()};
const networkRecords={country:new Map(),major:new Map()};
export const majorServiceHosts=groupsByKind.major.flatMap(([,items])=>
  items.map(([,target,category])=>({target,domestic:category==='cn'})));
function renderConsistency(target,addresses) {
  const rows=[['IPv4',false],['IPv6',true]].flatMap(([version,ipv6])=>{
    const matching=addresses.filter(ip=>ip.includes(':')===ipv6);
    if (!matching.length) return [];
    const hosts=matching.length,ips=new Set(matching).size,pools=new Set(matching.map(egressPool)).size;
    const item=node('div');
    item.append(node('dt',version),node('dd',t(hosts===1?'splitFamilySingle':ips===1?'splitFamilySame':pools===1?'splitFamilyPool':'splitFamilyPools',{hosts,ips,pools})));
    return [item];
  });
  target.hidden=!rows.length;
  target.replaceChildren(...rows);
}

// One exit is one network: addresses that rotate inside a /24 or /48 (egress-pools.js) are the same exit, as on the
// service check pages. Returns [{pool, ips, items}], most used first.
function splitExits(kind) {
  const exits=new Map();
  for (const [,items] of groupsByKind[kind]) for (const [label,primary,category] of items) {
    const trace=results[kind].get(primary);
    if (!trace?.ip) continue;
    const pool=egressPool(trace.ip);
    if (!exits.has(pool)) exits.set(pool,{pool,ips:new Set(),items:[]});
    const exit=exits.get(pool);
    exit.ips.add(trace.ip);
    exit.items.push([label,trace.host,category,primary]);
  }
  return [...exits.values()].map(exit=>({...exit,ips:[...exit.ips]}))
    .sort((a,b)=>b.items.length-a.items.length || a.pool.localeCompare(b.pool));
}

export function mountSplit({readEcho,openManual,exitColor,egressMetadata}) {
  let running, stopped=false;
  function name(kind,[label]) {
    if (kind!=='country') return t(label);
    if (namedRegions.has(label)) return t('splitCountry_'+label);
    return countryName(label,document.documentElement.lang) || label;
  }
  const routeKind=()=>route().parts[1]==='major'?'major':'country';
  const isOpen=()=>route().parts[0]==='split';

  function render() {
    if (!isOpen()) return;
    const kind=routeKind();
    const country=kind==='country';
    const list=groupsByKind[kind];
    const allItems=list.flatMap(([,items])=>items);
    const autoItems=allItems.filter(item=>!item[4]);
    const records=results[kind];
    const local=networkRecords[kind];
    const exits=splitExits(kind);
    const names=new Map(exits.map(({pool},index)=>[pool,t('splitExit',{n:index+1})]));
    // Every address of an exit has the exit's colour.
    const colors=new Map(exits.flatMap(({ips})=>ips.map(ip=>[ip,exitColor(ips[0])])));
    const address=({pool,ips})=>ips.length>1?t('splitExitPool',{pool,n:ips.length}):ips[0];
    const verified=exits.reduce((n,{items})=>n+items.length,0);
    const manualVerified=allItems.filter(item=>item[4] && records.get(item[1])?.ip).length;
    const total=autoItems.length+manualVerified;
    const missing=[...records.values()].filter(record=>record.state==='failed').length;
    byId('splitTitle').textContent=t(country?'splitCountryTitle':'splitMajorTitle');
    document.title=byId('splitTitle').textContent+' · isup.today';
    byId('splitIntroText').textContent=t(country?'splitCountryIntro':'splitMajorIntro');
    byId('splitHeadline').textContent=t(running===kind?'splitRunning':!records.size?'splitWaiting':
      !verified?'splitUnverified':exits.length>1?'splitMultiple':verified===1?'splitOnlyOne':'splitSame',{n:exits.length});
    byId('splitCoverage').textContent=records.size?t('splitCoverage',{verified,missing,total}):t('splitWaitingHint',{total});
    byId('splitExplain').textContent=t(country?'splitExplain':'splitMajorExplain');
    const measuredIps=exits.flatMap(({items})=>items.map(([, , , primary])=>records.get(primary).ip));
    renderConsistency(byId('splitConsistency'),measuredIps);
    const supplemental=[...local].filter(([primary,evidence])=>{
      const current=records.get(primary);
      return !current?.ip && (!current?.host || current.host===evidence.host);
    }).map(([,evidence])=>evidence.ip);
    const networkCoverage=byId('splitNetworkCoverage');
    networkCoverage.hidden=!supplemental.length;
    networkCoverage.textContent=t('splitNetworkCoverage',{total,count:verified+supplemental.length,local:supplemental.length});
    renderConsistency(byId('splitNetworkConsistency'),supplemental.length?measuredIps.concat(supplemental):[]);
    byId('runSplit').disabled=Boolean(running) || !navigator.onLine;
    byId('stopSplit').hidden=running!==kind;
    byId('stopSplit').disabled=stopped;
    const exitCards=byId('splitExits');
    exitCards.hidden=!exits.length;
    exitCards.replaceChildren(...exits.map(exit=>{
      const {pool,ips:[ip],items}=exit;
      const card=node('div',null,'split-exit');
      card.style.setProperty('--exit-color',colors.get(ip));
      const identity=node('div');
      identity.append(node('strong',names.get(pool)),node('span',address(exit),'mono'));
      card.append(identity,node('strong',String(items.length),'split-exit-count'),
        egressMetadata(ip,items.map(([, , , primary])=>records.get(primary))));
      return card;
    }));
    byId('splitInference').hidden=!exits.length || running===kind;
    byId('splitRuleRows').replaceChildren(...exits.map(entry=>{
      const {pool,ips:[ip],items}=entry;
      const row=node('li');
      const exit=node('span',names.get(pool),'split-rule-exit');
      exit.style.setProperty('--exit-color',colors.get(ip));
      exit.append(node('code',address(entry)));
      const counts=new Map();
      for (const item of items) {
        const label=name(kind,item);
        counts.set(label,(counts.get(label)||0)+1);
      }
      const summary=[...counts].map(([label,n])=>n>1?label+' ×'+n:label).join(listSeparator(document.documentElement.lang));
      row.append(node('span',summary),
        node('span','→','split-arrow'),exit,node('small',t(items.length===1?'splitOneItem':'splitItems',{n:items.length})));
      return row;
    }));
    const focused=document.activeElement?.dataset.splitHost;
    byId('splitGroups').replaceChildren(...list.map(([heading,items])=>{
      const isManualGroup=heading==='splitManualOnly';
      const section=node(isManualGroup?'details':'section',null,isManualGroup?'split-group split-manual-group':'split-group');
      const cards=node('div',null,'split-grid');
      if (isManualGroup) {
        const summary=node('summary',null,'split-manual-summary');
        summary.append(node('strong',t(heading)+' ('+items.length+')'),node('small',t('splitManualOnlyHint')));
        section.append(summary,cards);
      } else {
        section.append(node('h2',t(heading)),cards);
      }
      for (const item of items) {
        const [label,primary,domestic,fallback,manualOnly]=item;
        const record=records.get(primary);
        const endpoint=businessEndpoints[primary];
        const host=record?.host || endpoint?.host || fallback || primary;
        const evidence=local.get(primary);
        const card=node('article',null,'split-card');
        card.dataset.state=record?.state || (manualOnly?'manual':'unchecked');
        if (record?.ip) card.style.setProperty('--exit-color',colors.get(record.ip));
        const caption=node('div',null,'split-caption');
        const title=node('strong',name(kind,item));
        // Every site gets a tile: its logo, or two letters of its domain if a site is ever added without an icon file.
        const domain=primary.replace(/^(www|api|myip|open|hub|registry)\./,'').split('.')[0];
        title.classList.add('split-title');
        title.prepend(vendorMark(siteLogo(primary) || 'site:'+primary,domain.slice(0,2).toUpperCase(),'split-logo'));
        caption.append(title,node('small',country?label:t(domestic?'splitDomestic':'splitOverseas')));
        const link=node('button',t('manualEcho'),'link split-trace');
        link.type='button';
        link.dataset.splitHost=host;
        link.setAttribute('aria-label',t('splitRawHost',{host}));
        link.disabled=running===kind;
        const update=()=>{
          render();
          byId('splitGroups').querySelector('[data-split-host="'+host+'"]')?.focus({preventScroll:true});
        };
        link.onclick=()=>openManual(host,trace=>{
          records.set(primary,{...trace,host,state:'ok',manual:true});
          update();
          document.dispatchEvent(new Event('isup-split-results'));
        },{primaryHost:primary,split:true,endpoint,networkEvidence:{
          ip:evidence?.host===host?evidence.ip:'',
          removable:Boolean(evidence),
          save(ip){
            if (ip) local.set(primary,{host,ip});
            else local.delete(primary);
            update();
          },
        }});
        const reading=node('div',null,'split-reading');
        const value=record?.ip || t(record?.reason || (record?.state==='checking'?'checkRunning':manualOnly?'splitManualRequired':'unchecked'),{status:record?.status});
        reading.append(node('strong',value,record?.ip?'mono':''));
        if (record?.ip) reading.append(node('small',record.manual?t(record.retained?'splitManualRetained':'splitManualResult'):Math.round(record.elapsed)+' ms'));
        const source=node('div',host,'split-domain mono');
        if (host!==primary) source.prepend(node('small',t(endpoint?'splitBusinessEndpoint':'splitAlternate'),'split-alternate'),' ');
        card.append(caption,source,reading);
        const audit=endpoint?'splitBusinessManual':businessAudit[primary] || auditLabels[endpointAudit.get(host)];
        if ((record?.reason==='splitFailureBlocked' || (manualOnly && !record?.ip)) && audit) card.append(node('p',t(audit),'split-audit'));
        if (evidence) {
          const summary=node('div',null,'split-network-record');
          summary.append(node('small',t('splitNetworkRecordLabel')),node('code',evidence.ip));
          if (evidence.host!==host) summary.append(node('small',evidence.host,'mono'));
          if (evidence.host===host && record?.ip && evidence.ip.includes(':')===record.ip.includes(':')) {
            summary.append(node('small',t(evidence.ip===record.ip?'splitNetworkMatches':'splitNetworkDiffers')));
          }
          card.append(summary);
        }
        const actions=node('div',null,'split-card-actions');
        actions.append(link);
        if (!manualOnly && (record?.state==='failed' || record?.retained)) {
          const retry=node('button',t('splitRetry'),'link split-trace');
          retry.type='button';
          retry.disabled=Boolean(running) || !navigator.onLine;
          retry.setAttribute('aria-label',t('splitRetryHost',{host}));
          retry.onclick=async()=>{
            await runChecks(kind,[item]);
            byId('splitGroups').querySelector('[data-split-primary="'+primary+'"]')?.querySelector('.split-trace')?.focus({preventScroll:true});
          };
          actions.append(retry);
        }
        card.dataset.splitPrimary=primary;
        card.append(actions);
        cards.append(card);
      }
      return section;
    }));
    if (focused) byId('splitGroups').querySelector('[data-split-host="'+focused+'"]')?.focus({preventScroll:true});
  }

  async function runChecks(kind,items,reset=false) {
    if (running || !navigator.onLine || !isOpen()) return;
    const records=results[kind];
    const priorManual=new Map([...records].filter(([,record])=>record.manual));
    running=kind; stopped=false;
    if (reset) for (const primary of records.keys()) if (!priorManual.has(primary)) records.delete(primary);
    document.dispatchEvent(new Event('isup-split-results'));
    let next=0;
    async function observe(host,endpoint) {
      try { return {...await readEcho(host,endpoint),host,state:'ok'}; }
      catch(error) {
        const reason=error.name==='AbortError'?'splitTimeout':error.cause?.traceReason || (navigator.onLine?'splitFailureBlocked':'splitFailureOffline');
        return {host,state:'failed',reason,status:error.cause?.status};
      }
    }
    async function checkNext() {
      while (!stopped && next<items.length) {
        const [,primary,,fallback]=items[next++];
        const endpoint=businessEndpoints[primary];
        const host=endpoint?.host || fallback || primary;
        records.set(primary,{host,state:'checking'});
        render();
        const observation=await observe(host,endpoint);
        const manual=priorManual.get(primary);
        records.set(primary,!observation.ip && manual?{...manual,retained:true}:observation);
        render();
      }
    }
    try { await Promise.all(Array.from({length:Math.min(items.length,6)},checkNext)); }
    finally {
      running=null; stopped=false;
      render();
      document.dispatchEvent(new Event('isup-split-results'));
    }
  }
  byId('runSplit').onclick=()=>{
    const kind=routeKind();
    return runChecks(kind,groupsByKind[kind].flatMap(([,entries])=>entries).filter(item=>!item[4]),true);
  };
  byId('stopSplit').onclick=()=>{stopped=true;render();};
  onRoute(render);
  for (const event of ['online','offline']) window.addEventListener(event,render);
  document.addEventListener('isup-settings',render);
  render();
}
