import {t} from './shell.js';

// Visual verdict for a network profile (see network-profile.js): category chip, operator, confidence meter,
// one-line analysis, practical impact and the evidence behind it. Shared by egress checks and the IP tool.
function element(tag, text, className) {
  const node=document.createElement(tag);
  if (text!==undefined) node.textContent=text;
  if (className) node.className=className;
  return node;
}
const confidenceLevels={high:3,medium:2,low:1};
// Verdict for one egress address: category, operator, confidence, analysis, practical impact and evidence.
export function networkVerdict(profile) {
  const box=element('section',undefined,'network-verdict');
  if (!profile) {
    box.dataset.category='pending';
    box.append(element('div',t('profileAnalyzing'),'verdict-pending'));
    return box;
  }
  const {category,name,confidence,evidence}=profile;
  box.dataset.category=category;
  const head=element('div',undefined,'verdict-head');
  const chip=element('span',t('profileCat_'+category),'category-chip');
  const meter=element('span',undefined,'confidence');
  meter.dataset.level=confidence;
  meter.setAttribute('aria-label',t('profileConfidence_'+confidence));
  meter.title=t('profileConfidence_'+confidence);
  for (let index=1;index<=3;index++) meter.append(element('i',undefined,index<=confidenceLevels[confidence]?'on':''));
  meter.append(element('small',t('profileConfidence_'+confidence)));
  head.append(chip);
  if (name) head.append(element('strong',name,'verdict-name'));
  head.append(meter);
  box.append(head);
  if (profile.location) box.append(element('p',t('profileLocation_'+profile.location.kind,{place:profile.location.place}),'verdict-location'));
  // The headline and its practical impact stay visible; the reasoning and evidence are one click away.
  box.append(element('p',t('profileImpact_'+category),'verdict-impact'));
  const analysis=element('p',t('profileAnalysis_'+category,{name:profile.source || name || t('profileThisNetwork')}),'verdict-analysis');
  if (evidence.length) {
    const details=element('details',undefined,'verdict-evidence');
    details.append(element('summary',t('profileEvidence',{n:evidence.length})),analysis);
    const list=element('ul');
    for (const [key,values] of evidence) {
      const shown=key==='profileEvidenceAsnClass'?{...values,kind:t('asnClass_'+values.kind)}:values;
      list.append(element('li',t(key,shown)));
    }
    details.append(list);
    box.append(details);
  }
  return box;
}
