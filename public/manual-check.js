// The dialog for a host whose answer the page cannot read: the visitor opens it and pastes what it says, or records the
// address a proxy or gateway log shows.
import {byId as $} from './dom.js';
import {t} from './shell.js';
import {address,publicAddress} from './ip-address.js';
import {parseBusinessIp,parseTrace} from './echo.js';

let parseManual, onManual, onNetworkEvidence;

export function openManual(host,callback,{primaryHost=host,split=false,endpoint,networkEvidence,recordOnly=false}={}) {
  $('manualHost').textContent=host;
  $('manualIntro').textContent=t(recordOnly?'manualRecordOnlyIntro':'manualIntro');
  $('manualSteps').hidden=recordOnly;
  $('manualVerifyForm').hidden=recordOnly;
  parseManual=text=>endpoint?parseBusinessIp(text,endpoint.format):parseTrace(text,host);
  onManual=callback;
  const url=new URL(endpoint?.path || '/cdn-cgi/trace','https://'+host);
  $('raw').textContent=url.href;
  url.searchParams.set('ipcheck',Date.now());
  $('raw').href=url.href;
  $('manualTraceSteps').hidden=Boolean(endpoint);
  $('manualTraceRequire').hidden=Boolean(endpoint);
  $('manualBusinessSteps').hidden=!endpoint;
  $('paste').placeholder=endpoint?'':$('paste').dataset.tracePlaceholder;
  $('targetSite').href='https://'+primaryHost+'/';
  $('manualSplitHelp').hidden=!split;
  const network=$('manualNetworkEvidence');
  network.hidden=!networkEvidence;
  network.open=recordOnly || Boolean(networkEvidence?.ip);
  $('manualNetworkHost').textContent=host;
  $('manualNetworkIp').value=networkEvidence?.ip || '';
  $('manualNetworkError').textContent='';
  $('manualNetworkIp').removeAttribute('aria-invalid');
  $('removeManualNetworkIp').hidden=!networkEvidence?.removable;
  onNetworkEvidence=networkEvidence?.save;
  $('paste').value='';
  $('paste').removeAttribute('aria-invalid');
  $('manualError').textContent='';
  $('manual').showModal();
  (recordOnly?$('manualNetworkIp'):$('paste')).focus();
}
$('paste').oninput=()=>{
  $('paste').removeAttribute('aria-invalid');
  $('manualError').textContent='';
};
$('manualNetworkForm').onsubmit=event=>{
  event.preventDefault();
  if (!onNetworkEvidence) return;
  const input=$('manualNetworkIp');
  const ip=address(input.value);
  if (!publicAddress(ip)) {
    input.setAttribute('aria-invalid','true');
    $('manualNetworkError').textContent=t('splitNetworkInvalid');
    input.focus();
    return;
  }
  $('manual').close();
  onNetworkEvidence(ip);
};
$('manualNetworkIp').oninput=()=>{
  $('manualNetworkIp').removeAttribute('aria-invalid');
  $('manualNetworkError').textContent='';
};
$('removeManualNetworkIp').onclick=()=>{
  if (!onNetworkEvidence) return;
  $('manual').close();
  onNetworkEvidence(null);
};
$('manualVerifyForm').onsubmit=event=>{
  event.preventDefault();
  try {
    const result=parseManual($('paste').value);
    $('manual').close();
    onManual(result);
  } catch (error) {
    $('paste').setAttribute('aria-invalid','true');
    $('manualError').textContent=error instanceof SyntaxError?t('splitBusinessInvalid'):error.message;
    $('paste').focus();
  }
};
$('manual').addEventListener('close',()=>{$('paste').value='';});
