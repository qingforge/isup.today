// Status pages sometimes publish a link as a component, e.g. "Visit www.githubstatus.com for more information".
const pseudoComponent=/^(visit|see|go to)\b.*\b(for more|more information|details)\b/i;
const statuses = new Set(['none','minor','major','critical','maintenance']);
const txt = value => typeof value === 'string' ? value.trim().slice(0,260) : '';

async function getJSON(fetcher, url) {
  const response = await fetcher(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.json();
}

const statusPage = (name,url,base=url) => ({
  name,url,
  async readIncidents(fetcher) {
    const body=await getJSON(fetcher,base+'api/v2/incidents.json');
    if (!body?.page?.id || !Array.isArray(body.incidents)) throw Error('Unexpected incident history');
    return body.incidents.slice(0,35).filter(item=>txt(item?.id) && txt(item?.name)).map(item=>({
      id:txt(item.id),title:txt(item.name),updatedAt:new Date(item.updated_at || item.created_at).toJSON(),
      startedAt:new Date(item.started_at || item.created_at).toJSON(),status:txt(item.status),
      active:!['resolved','postmortem','completed'].includes(item.status),
      kind:item.impact==='maintenance'?'maintenance':'incident',
      summary:txt(item.incident_updates?.[0]?.body),
      services:Array.isArray(item.components)?item.components.map(component=>txt(component?.name)).filter(Boolean).slice(0,20):[],
      url:new URL('incidents/'+encodeURIComponent(item.id),url).href,
    }));
  },
  async read(fetcher) {
    const body = await getJSON(fetcher,base + 'api/v2/summary.json');
    const indicator = body?.status?.indicator;
    if (!body?.page?.id || !statuses.has(indicator) || !Array.isArray(body.components)) throw Error('Unexpected statuspage response');
    const incident = Array.isArray(body.incidents) ? body.incidents.find(item=>txt(item?.name)) : undefined;
    return {
      state:indicator,
      description:txt(body.status.description),
      headline:txt(incident?.name),
      components:body.components.filter(component=>!component.group && txt(component?.name) && txt(component.status) &&
        !pseudoComponent.test(txt(component.name)))
        .slice(0,80).map(component=>({name:txt(component.name),status:txt(component.status)})),
    };
  },
});

function cloudNotice(name,url,source,match) {
  const forService=events=>events.filter(event=>event.services?.some(service=>match.test(service)));
  return {name,url,source,forService,fromEvents(events) {
    const active = forService(events).filter(event=>event.active);
    const outage = active.find(event=>event.kind !== 'maintenance');
    return {
      state:outage ? 'reported' : active.length ? 'maintenance' : 'noReports',
      headline:txt((outage || active[0])?.title),
      components:[],
    };
  }};
}

export const aiSources = {
  anthropic:statusPage('Anthropic','https://status.claude.com/'),
  openai:statusPage('OpenAI','https://status.openai.com/'),
  google:cloudNotice('Google AI / Vertex','https://status.cloud.google.com/','gcp',/vertex|gemini on agent platform|agent platform online inference/i),
  github:statusPage('GitHub','https://www.githubstatus.com/'),
  deepseek:statusPage('DeepSeek','https://status.deepseek.com/','https://deepseek.statuspage.io/'),
  bedrock:cloudNotice('Amazon Bedrock','https://health.aws.amazon.com/health/status','aws',/bedrock/i),
};

