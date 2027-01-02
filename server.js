import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAccounts } from './accounts.js';
import { assistantInput, planInput, answerWithAI, DEFAULT_MODEL, ProviderError } from './ai.js';
import { createProviderAdapterRegistry, AdapterError } from './provider-adapters.js';
import { runAgentTool, AGENT_TOOLS } from './agent-tools.js';

const publicFiles = new Map([
  ['/','text/html; charset=utf-8'],
  ['/index.html','text/html; charset=utf-8'],
  ['/styles.css','text/css; charset=utf-8'],
  ...['app.js','planner.js','portability.js','assistant-context.js','proposal.js','weather.js','workspace.js','group-expenses.js','hero-image.js','travel-tools.js','disruption-model.js','disruption-impact.js','provider-adapters.js','itinerary-transactions.js','agent-tools.js','alert-notifications.js','automation.js','dashboard-export.js'].map(name=>['/'+name,'text/javascript; charset=utf-8']),
]);
const bodyLimit = 160 * 1024;

function json(res,status,body) {
  res.writeHead(status,{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'X-Frame-Options':'DENY',
    'Referrer-Policy':'no-referrer',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy':'same-origin',
  });
  res.end(JSON.stringify(body));
}
function authorized(header, secret) {
  if (typeof header !== 'string') return false;
  const candidate = Buffer.from(header);
  return candidate.length === secret.length && timingSafeEqual(candidate,secret);
}

export function createTravelServer({env=process.env,fetchImpl=fetch}={}) {
  const apiKey=env.OPENAI_API_KEY?.trim(), accessCode=env.TRAVELPILOT_AI_ACCESS_CODE?.trim();
  const secret=Buffer.from(`Bearer ${accessCode || ''}`);
  const enabled=Boolean(apiKey && /^[!-~]{16,128}$/.test(accessCode || ''));
  const model=env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  let inFlight=0, recent=[];
  const accounts=createAccounts({env,fetchImpl});
  const adapters=createProviderAdapterRegistry({
    fetchImpl,
    statusUrl:env.TRAVELPILOT_PROVIDER_STATUS_URL?.trim()||'',
    actionUrl:env.TRAVELPILOT_PROVIDER_ACTION_URL?.trim()||'',
    apiKey:env.TRAVELPILOT_PROVIDER_API_KEY?.trim()||'',
  });
  const server=createServer({requestTimeout:20000,headersTimeout:10000}, async (req,res) => {
    let pathname, url;
    try { url=new URL(req.url,'http://localhost');pathname=url.pathname; }
    catch { return json(res,400,{error:'invalid_request'}); }
    if (await accounts.handle(req,res,pathname,url)) return;
    if(pathname === '/api/health') {
      if(req.method !== 'GET') {
        res.setHeader('Allow','GET');
        return json(res,405,{error:'method_not_allowed'});
      }
      const statusUrl=env.TRAVELPILOT_PROVIDER_STATUS_URL?.trim()||'';
      const actionUrl=env.TRAVELPILOT_PROVIDER_ACTION_URL?.trim()||'';
      const secureUrl=value=>{try{return new URL(value).protocol==='https:';}catch{return false;}};
      return json(res,200,{
        status:'ok',
        aiConfigured:enabled,
        providerStatusConfigured:Boolean(statusUrl&&env.TRAVELPILOT_PROVIDER_API_KEY?.trim()&&secureUrl(statusUrl)),
        providerActionsConfigured:Boolean(actionUrl&&env.TRAVELPILOT_PROVIDER_API_KEY?.trim()&&secureUrl(actionUrl)),
        cloudMode:'node-or-php',
      });
    }
    if(pathname === '/api/adapters') {
      if(req.method==='GET')return json(res,200,{adapters:adapters.capabilities()});
      res.setHeader('Allow','GET');
      return json(res,405,{error:'method_not_allowed'});
    }
    if(pathname === '/api/adapters/refresh') {
      if(req.method !== 'POST') {
        res.setHeader('Allow','POST');
        return json(res,405,{error:'method_not_allowed'});
      }
      if(req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')return json(res,415,{error:'expected_json'});
      if(Number(req.headers['content-length'])>bodyLimit)return json(res,413,{error:'request_too_large'});
      try {
        const chunks=[];let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})) {
          size+=chunk.length;
          if(size>bodyLimit){res.setHeader('Connection','close');return json(res,413,{error:'request_too_large'});}
          chunks.push(chunk);
        }
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(body?.type==='weather'){
          if(body.action==='searchLocations'){
            if(typeof body.query!=='string'||body.query.length>100)return json(res,400,{error:'invalid_request'});
            try{return json(res,200,{locations:await adapters.searchLocations(body.query)});}
            catch(error){return json(res,502,{error:error instanceof AdapterError?error.code:'adapter_unavailable'});}
          }
          if(body.action==='forecast'){
            try{return json(res,200,{forecast:await adapters.fetchForecast(body.location)});}
            catch(error){return json(res,502,{error:error instanceof AdapterError?error.code:'adapter_unavailable'});}
          }
          return json(res,400,{error:'invalid_request'});
        }
        if(body?.type==='booking'){
          try{return json(res,200,{result:await adapters.refreshBooking(body.booking)});}
          catch(error){return json(res,400,{error:error instanceof AdapterError?error.code:'invalid_request'});}
        }
        return json(res,400,{error:'invalid_request'});
      } catch { return json(res,400,{error:'invalid_request'}); }
    }
    if(pathname === '/api/agent'){
      if(req.method==='GET')return json(res,200,{tools:AGENT_TOOLS});
      if(req.method !== 'POST') {
        res.setHeader('Allow','GET, POST');
        return json(res,405,{error:'method_not_allowed'});
      }
      if(req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')return json(res,415,{error:'expected_json'});
      if(Number(req.headers['content-length'])>bodyLimit)return json(res,413,{error:'request_too_large'});
      try {
        const chunks=[];let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})){
          size+=chunk.length;
          if(size>bodyLimit){res.setHeader('Connection','close');return json(res,413,{error:'request_too_large'});}
          chunks.push(chunk);
        }
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(typeof body?.question!=='string'||body.question.length<1||body.question.length>1500||!body.context||typeof body.context!=='object'||Array.isArray(body.context))return json(res,400,{error:'invalid_request'});
        const snapshot=JSON.stringify(body.context);
        if(snapshot.length>65000)return json(res,413,{error:'request_too_large'});
        const result=runAgentTool(body.question,body.context);
        return json(res,200,result?{answer:result.answer,tool:result.tool,confirmationRequired:result.confirmationRequired,mutating:result.mutating}:{answer:null,tool:null,confirmationRequired:false,mutating:false});
      } catch {return json(res,400,{error:'invalid_request'});}
    }
    if(pathname === '/api/adapters/action') {
      if(req.method !== 'POST') {
        res.setHeader('Allow','POST');
        return json(res,405,{error:'method_not_allowed'});
      }
      if(req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')return json(res,415,{error:'expected_json'});
      if(Number(req.headers['content-length'])>bodyLimit)return json(res,413,{error:'request_too_large'});
      try {
        const chunks=[];let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>bodyLimit){res.setHeader('Connection','close');return json(res,413,{error:'request_too_large'});}chunks.push(chunk);}
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(!body||typeof body!=='object'||!['cancel','rebook_confirm'].includes(body.action)||body.confirmed!==true)return json(res,400,{error:'confirmation_required'});
        const spendingLimit=body.spendingLimit==null?0:Number(body.spendingLimit);
        const result=await adapters.performAction(body.booking,body.action,{confirmed:true,spendingLimit});
        return json(res,200,{result});
      } catch(error){return json(res,502,{error:error instanceof AdapterError?error.code:'adapter_unavailable'});}
    }
    if (pathname === '/api/assistant') {
      if (req.method !== 'POST') {
        res.setHeader('Allow','POST');
        return json(res,405,{error:'method_not_allowed'});
      }
      const genericKey=req.headers['x-ai-api-key'], legacyKey=req.headers['x-openai-api-key'];
      if(genericKey!==undefined && legacyKey!==undefined)return json(res,400,{error:'invalid_request'});
      const suppliedKey=genericKey ?? legacyKey, provider=genericKey===undefined?'openai':req.headers['x-ai-provider'];
      if(suppliedKey!==undefined && (!['openai','anthropic','gemini'].includes(provider) || typeof suppliedKey!=='string' || !/^[!-~]{16,256}$/.test(suppliedKey) || (provider==='openai' && !/^sk-[A-Za-z0-9_-]{16,253}$/.test(suppliedKey)))) return json(res,400,{error:'invalid_api_key'});
      const suppliedModel=req.headers['x-ai-model'];
      if(suppliedModel!==undefined && (typeof suppliedModel!=='string' || !/^[A-Za-z0-9._:-]{1,100}$/.test(suppliedModel)))return json(res,400,{error:'invalid_model'});
      if (suppliedKey === undefined && !enabled) return json(res,503,{error:'ai_not_configured'});
      if (suppliedKey === undefined && !authorized(req.headers.authorization,secret)) return json(res,401,{error:'invalid_access_code'});
      const requestKey=suppliedKey || apiKey;
      const requestModel=suppliedModel || (provider==='anthropic'?'claude-sonnet-4-5':provider==='gemini'?'gemini-3.5-flash-lite':model);
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return json(res,415,{error:'expected_json'});
      if (Number(req.headers['content-length'])>bodyLimit) return json(res,413,{error:'request_too_large'});

      let input, planning=false, alternatives=false, tripSetup=false;
      try {
        const chunks=[];
        let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})) {
          size+=chunk.length;
          if (size>bodyLimit) {
            res.setHeader('Connection','close');
            return json(res,413,{error:'request_too_large'});
          }
          chunks.push(chunk);
        }
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if(body?.mode && !['plan','alternatives','trip-setup'].includes(body.mode))return json(res,400,{error:'invalid_request'});
        alternatives=body?.mode==='alternatives';
        tripSetup=body?.mode==='trip-setup';
        planning=body?.mode==='plan' || alternatives || tripSetup;
        input=planning?planInput(body):assistantInput(body);
      } catch { return json(res,400,{error:'invalid_request'}); }
      if (!input) return json(res,400,{error:'invalid_request'});

      const now=Date.now();
      recent=recent.filter(time=>time>now-60000);
      if (inFlight>=2 || recent.length>=15) return json(res,429,{error:'rate_limited'});
      inFlight++;
      recent.push(now);
      try {
        const answer=await answerWithAI({input,apiKey:requestKey,model:requestModel,provider,fetchImpl,planning,alternatives,tripSetup});
        if(tripSetup)return json(res,200,{proposal:answer.proposal,travelCosts:answer.travelCosts});
        return json(res,200,planning?{proposal:answer}:{answer});
      } catch(error) { return json(res,502,{error:error instanceof ProviderError?error.code:'ai_unavailable'}); }
      finally { inFlight--; }
    }
    const contentType=publicFiles.get(pathname);
    if (!contentType || !['GET','HEAD'].includes(req.method)) {
      res.writeHead(404);res.end('Not found');return;
    }
    try {
      const file=pathname==='/'?'index.html':pathname.slice(1);
      const body=await readFile(new URL(file,import.meta.url));
      res.writeHead(200,{
        'Content-Type':contentType,
        'X-Content-Type-Options':'nosniff',
        'X-Frame-Options':'DENY',
        'Referrer-Policy':'no-referrer',
        'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
        'Cross-Origin-Opener-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https://* data:; connect-src 'self' https://*; frame-ancestors 'none'",
      });
      res.end(req.method==='HEAD' ? undefined : body);
    } catch { res.writeHead(404);res.end('Not found'); }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.PORT) || 3000;
  createTravelServer().listen(port,'0.0.0.0',()=>console.log(`TravelPilot running on port ${port}`));
}
