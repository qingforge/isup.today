// "Is it just me?": what the visitor's browser, DNS from the browser and Globalping probes on six continents saw for
// one URL at the same moment, and which follow-up measurements to spend on what failed. Pure and DOM-free
// (test/unit/reach-check.test.mjs). Every statement names where it was observed; nothing is inferred beyond that.

import {certificateError,certificateReason} from './certificate.js';

// A probe's answer: any HTTP status is an answer from the site. A certificate that fails verification comes first,
// because a browser stops there and never sees the status. 403 is told apart because a refusal of one region
// looks like this; 5xx means the site answered and failed; no status means no answer reached the probe.
export function probeOutcome(entry) {
  const probe=entry?.probe || {};
  const result=entry?.result || {};
  const code=Number.isInteger(result.statusCode)?result.statusCode:null;
  const total=Number.isFinite(result.timings?.total)?result.timings.total:null;
  const certificate=code===null?'':certificateError(result.tls);
  const state=code===null?'none':certificate?'certificate':code===403?'refused':code>=500?'server-error':'answered';
  return {state,code,certificate,ms:total,country:probe.country || '',city:probe.city || '',continent:probe.continent || '',
    network:probe.network || '',asn:Number.isInteger(probe.asn)?probe.asn:null};
}

export function placeName(outcome,countryName=code=>code) {
  return [outcome.city,countryName(outcome.country)].filter(Boolean).join(' · ') || outcome.continent || '?';
}

// Summary lines, each {key,values}: the caller translates them. `browser.state` is answered, failed, timeout or
// skipped (an https page cannot request an http:// address). `reasonName` names a certificate problem.
export function reachFindings({host,browser,probes,countryName,reasonName=key=>key}) {
  const outcomes=probes.map(probeOutcome);
  const answered=outcomes.filter(item=>item.state==='answered' || item.state==='refused');
  const none=outcomes.filter(item=>item.state==='none');
  const refused=outcomes.filter(item=>item.state==='refused');
  const failing=outcomes.filter(item=>item.state==='server-error');
  const certificates=outcomes.filter(item=>item.state==='certificate');
  const reason=[...new Set(certificates.map(item=>reasonName(certificateReason(item.certificate))))].join(', ');
  const places=list=>list.map(item=>placeName(item,countryName)).join(', ');
  const n=outcomes.length;
  const lines=[];
  const you=browser?.state;
  const youAnswered=you==='answered';
  const youFailed=you==='failed' || you==='timeout';
  let tone='unknown';
  if (!n) {
    lines.push({key:youAnswered?'reachBrowserOnlyNoProbes':youFailed?'reachBrowserFailedNoProbes':'reachNoData',values:{host}});
  } else if (certificates.length && certificates.length===n-none.length) {
    // Every probe that reached the site rejects its certificate: the fault is the site's, and it is reason enough for a
    // browser to fail on any network.
    tone=youAnswered?'caution':'bad';
    lines.push({key:'reachCertAll',values:{host,n:certificates.length,total:n,reason}});
    if (youFailed) lines.push({key:'reachCertBrowser',values:{host}});
    if (youAnswered) lines.push({key:'reachBrowserAnswered',values:{host}});
    if (none.length) lines.push({key:'reachSomeNone',values:{host,places:places(none),n:certificates.length,total:n}});
  } else if (none.length===0 && failing.length===0 && certificates.length===0) {
    tone=youFailed?'caution':'good';
    lines.push({key:youAnswered?'reachAllAnswered':youFailed?'reachOnlyYou':'reachProbesAnswered',values:{host,n}});
  } else if (none.length===n) {
    tone='bad';
    lines.push({key:youAnswered?'reachOnlyBrowser':youFailed?'reachNobody':'reachProbesNone',values:{host,n}});
  } else {
    tone='caution';
    if (none.length) lines.push({key:'reachSomeNone',values:{host,places:places(none),n:n-none.length,total:n}});
    if (certificates.length) lines.push({key:'reachCertSome',values:{places:places(certificates),reason}});
    if (youAnswered) lines.push({key:'reachBrowserAnswered',values:{host}});
    if (youFailed) lines.push({key:'reachBrowserFailed',values:{host}});
  }
  if (failing.length) lines.push({key:'reachServerErrors',values:{places:places(failing)}});
  if (refused.length) lines.push({key:'reachRefused',values:{places:places(refused)}});
  return {tone,lines,outcomes,counts:{total:n,answered:answered.length,none:none.length,serverErrors:failing.length,
    refused:refused.length,certificates:certificates.length}};
}

// Follow-up measurements, at most two (with the HTTP check, three of the four a visitor may start a minute):
// - probes that got no answer: a TCP connection and a route from the first such probe's country, to tell a closed
//   port from a path that ends early;
// - every probe answered but the browser did not: a route from a probe on the visitor's own continent (no scope).
// Server errors and refusals are answers; they need no network follow-up. Nor does a certificate that fails
// verification: it already explains why a browser got nothing.
export function followUps({browser,probes,port}) {
  const outcomes=probes.map(probeOutcome);
  const silent=outcomes.find(item=>item.state==='none' && /^[A-Z]{2}$/.test(item.country));
  if (silent) return [{kind:'port',scope:silent.country,port,from:silent},{kind:'trace',scope:silent.country,from:silent}];
  const youFailed=browser?.state==='failed' || browser?.state==='timeout';
  if (youFailed && outcomes.length && outcomes.every(item=>item.state!=='none' && item.state!=='certificate')) return [{kind:'trace',scope:'',from:null}];
  return [];
}

// DNS over HTTPS (application/dns-json) answers for A and AAAA, read into one line of facts.
export function dnsFacts(answers) {
  const statuses=answers.map(answer=>answer?.Status);
  if (answers.every(answer=>answer==null)) return {state:'failed',addresses:[]};
  const addresses=answers.flatMap(answer=>(answer?.Answer || []).filter(record=>record.type===1 || record.type===28)
    .map(record=>String(record.data)));
  if (addresses.length) return {state:'resolved',addresses};
  if (statuses.includes(3)) return {state:'nxdomain',addresses:[]};
  const code=statuses.find(status=>Number.isInteger(status) && status!==0);
  return code===undefined?{state:'empty',addresses:[]}:{state:'error',code,addresses:[]};
}
