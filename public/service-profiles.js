const regions=['us','europe','apac'];

function regionalEndpoints(codes,hostname) {
  return codes.map((region,index)=>({host:hostname(region),region,scope:regions[index]}));
}

const bedrock=regionalEndpoints(['us-east-1','eu-central-1','ap-northeast-1'],region=>'bedrock-runtime.'+region+'.amazonaws.com');
const vertex=regionalEndpoints(['us-central1','europe-west4','asia-northeast1'],region=>region+'-aiplatform.googleapis.com');
export const serviceProfiles={
  claude:{name:'Claude',category:'assistant',logo:'claude',provider:'anthropic',core:['claude.ai','api.anthropic.com','bridge.claudeusercontent.com']},
  chatgpt:{name:'ChatGPT',category:'assistant',logo:'openai',provider:'openai',core:['chatgpt.com','cdn.oaistatic.com','files.oaiusercontent.com']},
  openai:{name:'OpenAI API',category:'api',logo:'openai',provider:'openai',core:['api.openai.com','platform.openai.com']},
  antigravity:{name:'Google Antigravity',category:'dev',logo:'google',core:['antigravity.google']},
  bedrock:{name:'Amazon Bedrock',category:'cloud',logo:'aws',provider:'bedrock',core:[bedrock[0].host],endpoints:bedrock,
    docs:'https://docs.aws.amazon.com/general/latest/gr/bedrock.html'},
  vertex:{name:'Vertex AI',category:'cloud',logo:'google',provider:'google',core:[vertex[0].host],endpoints:vertex,
    docs:'https://docs.cloud.google.com/gemini-enterprise-agent-platform/machine-learning/general/locations'},
  copilot:{name:'GitHub Copilot',category:'dev',logo:'activity',provider:'github',component:'Copilot',core:['api.githubcopilot.com'],
    docs:'https://docs.github.com/en/copilot/reference/copilot-allowlist-reference'},
};

export function matchesServiceIncident(profile,event) {
  return !profile?.component || (event.services || []).includes(profile.component) ||
    (profile.component==='Copilot' && /\bcopilot\b/i.test(event.title || ''));
}
