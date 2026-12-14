// Fallback trigger for the daily IP database build. GitHub's own schedule (ipdb.yml, 02:17 UTC) can be delayed or
// dropped; once a day, an hour after that slot, the Worker starts the build through the GitHub API unless a run
// already succeeded in the last 20 hours. Needs the Worker secret GITHUB_DISPATCH_TOKEN: a fine-grained token for
// this repository with "Actions: read and write". A fork sets IPDB_REPO (owner/name) to its own repository.

const DEFAULT_REPO='qingforge/isup.today', WORKFLOW='ipdb.yml', RECENT_MS=20*3600*1000;
const repository=env=>/^[\w.-]+\/[\w.-]+$/.test(env.IPDB_REPO || '') ? env.IPDB_REPO : DEFAULT_REPO;
const STATUS_KEY='ipdb:dispatch:last';

// The */15 cron fires at :00, :15, :30, :45; dispatch on the 03:15 one.
export function dispatchDue(scheduledTime) {
  const at=new Date(scheduledTime);
  return at.getUTCHours()===3 && at.getUTCMinutes()>=15 && at.getUTCMinutes()<30;
}

export async function dispatchDailyBuild(env,now=Date.now()) {
  if (!env.GITHUB_DISPATCH_TOKEN) return {skipped:'no token'};
  const headers={Authorization:'Bearer '+env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json',
    'User-Agent':'isup-today-worker','X-GitHub-Api-Version':'2022-11-28'};
  const base=`https://api.github.com/repos/${repository(env)}/actions/workflows/${WORKFLOW}`;
  let outcome;
  try {
    const runs=await fetch(`${base}/runs?branch=main&per_page=10`,{headers});
    if (!runs.ok) throw Error('runs HTTP '+runs.status);
    const {workflow_runs:list=[]}=await runs.json();
    const recent=list.find(run=>run.event!=='pull_request' && now-Date.parse(run.created_at)<RECENT_MS
      && (run.status!=='completed' || run.conclusion==='success'));
    if (recent) outcome={skipped:'recent run',run:recent.id,event:recent.event};
    else {
      const started=await fetch(`${base}/dispatches`,{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({ref:'main'})});
      if (started.status!==204) throw Error('dispatch HTTP '+started.status);
      outcome={dispatched:true};
    }
  } catch (error) {
    outcome={error:String(error.message).slice(0,200)};
  }
  try { await env.SHARE_RESULTS?.put(STATUS_KEY,JSON.stringify({...outcome,at:new Date(now).toISOString()})); } catch {}
  return outcome;
}

export async function lastDispatch(env) {
  try { return JSON.parse(await env.SHARE_RESULTS?.get(STATUS_KEY) || 'null'); } catch { return null; }
}
