export function httpTarget(value) {
  if (typeof value!=='string' || value.length>1024 || /[\u0000-\u0020\u007f\\]/u.test(value.trim())) return null;
  const input=value.trim();
  if (!input) return null;
  try {
    const url=new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input)?input:'https://'+input);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.port==='0') return null;
    url.hash='';
    return url;
  } catch {
    return null;
  }
}
