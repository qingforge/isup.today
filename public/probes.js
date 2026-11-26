async function request(path, options) {
  const response = await fetch('/api/diagnostics/' + path, {
    cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(9000), ...options,
  });
  if (response.status === 429) throw Error('probeDnsRateLimited');
  if (!response.ok) throw Error('probeDnsUnavailable');
  return response.json();
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function probeDns() {
  const {id,hostnames} = await request('dns',{method:'POST'});
  if (!/^[a-z0-9]{8,32}$/.test(id || '') || !Array.isArray(hostnames)) throw Error('probeDnsInvalid');
  const validName = new RegExp('^' + id + '-[aq][0-9]{2}\\.t\\.dnsleak\\.dev$');
  if (!hostnames.length || hostnames.length>24 || !hostnames.every(host=>validName.test(host))) throw Error('probeDnsInvalid');

  // The browser only needs to start DNS resolution. Opaque requests must use the default redirect mode.
  void Promise.allSettled(hostnames.map(host => fetch('https://' + host + '/', {
    cache:'no-store', mode:'no-cors', credentials:'omit', referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(6500),
  })));
  let result;
  for (const delay of [1200,1400,2000]) {
    await wait(delay);
    result = await request('dns/' + id);
    if (result.lookups >= hostnames.length) break;
  }
  return {...result, expected:hostnames.length};
}

export async function probeWebRtc(normalize, isPublic) {
  if (typeof RTCPeerConnection !== 'function') throw Error('probeRtcUnsupported');
  const peer = new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]});
  const found = new Set();
  let timer;
  try {
    peer.createDataChannel('diagnostics');
    const gathered = new Promise(resolve => {
      timer = setTimeout(resolve, 7000);
      peer.onicecandidate = ({candidate}) => {
        if (!candidate) return resolve();
        const parts = candidate.candidate.split(/\s+/);
        if ((candidate.type || parts[7]) !== 'srflx') return;
        const ip = normalize(candidate.address || parts[4] || '');
        if (isPublic(ip)) found.add(ip);
      };
    });
    await peer.setLocalDescription(await peer.createOffer());
    await gathered;
    return [...found];
  } finally {
    clearTimeout(timer);
    peer.close();
  }
}
