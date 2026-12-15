// Regional endpoints for browser-side latency to cloud regions (/me/cloud). Pure and DOM-free
// (test/unit/cloud-endpoints.test.mjs).
//
// A host is listed only when it answers from inside its region. On 2026-12-15 each one resolved to an address the
// site's IP database places there: AWS and Oracle hosts inside the provider's published range for that region,
// Alibaba Cloud's mainland hosts in that city under Alibaba's own ASN. Hosts that did not are left out: Google's
// regional API names resolve to Google's front ends near the visitor, and Alibaba's overseas and Tencent's storage
// hosts are not placed by the database, so a latency to them would not be a latency to the region.
const aws=[
  ['us-east-1','Ashburn','US'],['us-west-1','San Jose','US'],['us-west-2','Boardman','US'],['ca-central-1','Montreal','CA'],
  ['sa-east-1','São Paulo','BR'],['eu-west-1','Dublin','IE'],['eu-west-2','London','GB'],['eu-central-1','Frankfurt','DE'],
  ['eu-north-1','Stockholm','SE'],['me-central-1','Dubai','AE'],['af-south-1','Cape Town','ZA'],['ap-south-1','Mumbai','IN'],
  ['ap-southeast-1','Singapore','SG'],['ap-east-1','Hong Kong','HK'],['ap-northeast-1','Tokyo','JP'],['ap-northeast-2','Seoul','KR'],
  ['ap-southeast-2','Sydney','AU'],
].map(([region,city,country])=>({provider:'aws',region,city,country,url:'https://dynamodb.'+region+'.amazonaws.com/ping'}));
const oracle=[
  ['us-ashburn-1','Ashburn','US'],['sa-saopaulo-1','São Paulo','BR'],['eu-frankfurt-1','Frankfurt','DE'],
  ['ap-singapore-1','Singapore','SG'],['ap-tokyo-1','Tokyo','JP'],
].map(([region,city,country])=>({provider:'oracle',region,city,country,url:'https://objectstorage.'+region+'.oraclecloud.com/'}));
const alibaba=[
  ['cn-beijing','Beijing','CN'],['cn-hangzhou','Hangzhou','CN'],['cn-shanghai','Shanghai','CN'],['cn-shenzhen','Shenzhen','CN'],
].map(([region,city,country])=>({provider:'alibaba',region,city,country,url:'https://oss-'+region+'.aliyuncs.com/'}));

export const cloudEndpoints=[...aws,...oracle,...alibaba];

// Per endpoint: one request to open the connection, then three timed on it; the fastest of the three is the
// closest to one network round trip. Four endpoints at a time.
export const cloudLatencyPlan={warmups:1,samples:3,concurrency:4,timeout:5000};
export const requestsPerRun=cloudEndpoints.length*(cloudLatencyPlan.warmups+cloudLatencyPlan.samples);

export function fastest(samples) {
  const values=samples.filter(value=>Number.isFinite(value) && value>=0);
  return values.length?Math.round(Math.min(...values)):null;
}

// Results in order, fastest first; endpoints without a timing last, in list order.
export function rankLatencies(results) {
  return [...results].sort((a,b)=>(a.ms ?? Infinity)-(b.ms ?? Infinity));
}
