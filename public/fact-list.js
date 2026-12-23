// A list of labelled facts: [label, value or node, optional badge].
import {element} from './dom.js';
import {t} from './shell.js';

// "ASN · RIPEstat" -> <dt>ASN <span class="source-tag">RIPEstat</span></dt>: the source is metadata, not part of the name.
function factLabel(label) {
  const term=element('dt');
  const [name,...source]=String(label).split(' · ');
  term.append(name);
  if (source.length) term.append(element('span',source.join(' · '),'source-tag'));
  return term;
}
export function responseDetails(rows) {
  const list=element('dl',undefined,'detail-metrics');
  for(const [label,value,badge] of rows) {
    const item=element('div');
    const detail=element('dd');
    if (value instanceof Node) detail.append(value);
    else detail.textContent=value || t('fieldUnavailable');
    if (!value) detail.classList.add('fact-missing');
    if (badge) detail.append(' ',badge);
    item.append(factLabel(label),detail);
    list.append(item);
  }
  return list;
}
