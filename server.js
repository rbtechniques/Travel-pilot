import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createAccounts } from './accounts.js';
import { createOps } from './ops.js';
import { ocrAssets } from './ops-assets.js';
import { createInventory } from './inventory.js';
import { assistantInput, planInput, answerWithAI, DEFAULT_MODEL, ProviderError } from './ai.js';

const publicFiles = new Map([
  ['/','text/html; charset=utf-8'],
  ['/index.html','text/html; charset=utf-8'],
  ['/styles.css','text/css; charset=utf-8'],
  ...Array.from(ocrAssets,([name,[,type]])=>['/ops-ocr-assets/'+name,type]),
  ...['app.js','planner.js','portability.js','assistant-context.js','proposal.js','weather.js','workspace.js','group-expenses.js','hero-image.js','travel-tools.js','inventory-ui.js','ops-ui.js','ops-local.js'].map(name=>['/'+name,'text/javascript; charset=utf-8']),
]);
const bodyLimit = 160 * 1024;

function json(res,status,body) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(body));
}
function authorized(header, secret) {
  if (typeof header !== 'string') return false;
  const candidate = Buffer.from(header);
  return candidate.length === secret.length && timingSafeEqual(candidate,secret);
}

export function createTravelServer({env=process.env,fetchImpl=fetch,inventoryClock=Date.now,scheduleInventory=true,opsClock=Date.now,scheduleOps=true}={}) {
  const apiKey=env.OPENAI_API_KEY?.trim(), accessCode=env.TRAVELPILOT_AI_ACCESS_CODE?.trim();
  const secret=Buffer.from(`Bearer ${accessCode || ''}`);
  const enabled=Boolean(apiKey && /^[!-~]{16,128}$/.test(accessCode || ''));
  const model=env.OPENAI_MODEL?.trim() || DEFAULT_MODEL;
  let inFlight=0, recent=[];
  const accounts=createAccounts({env,fetchImpl});
  const inventory=createInventory({env,fetchImpl,clock:inventoryClock});
  const ops=createOps({env,fetchImpl,clock:opsClock});
  let opsTimer;
  let timer, schedulerRunning=false, schedulerPending=false, schedulerActive=false;
  async function wakeScheduler() {
    if(!schedulerActive)return;
    schedulerPending=true;
    if(schedulerRunning)return;
    schedulerRunning=true;
    try {
      while(schedulerPending && schedulerActive) {
        schedulerPending=false;
        try {await inventory.tick();}
        catch {console.error('TravelPilot could not check due inventory watches.');}
      }
    } finally {schedulerRunning=false;}
  }
  const server=createServer({requestTimeout:20000,headersTimeout:10000}, async (req,res) => {
    let pathname, url;
    try { url=new URL(req.url,'http://localhost');pathname=url.pathname; }
    catch { return json(res,400,{error:'invalid_request'}); }
    if (await accounts.handle(req,res,pathname,url)) return;
    if (pathname === '/api/inventory' || pathname.startsWith('/api/inventory/')) {
      try {
        const response=await inventory.handle(req,pathname,accounts.getEmail(req));
        if(response.status===413)res.setHeader('Connection','close');
        if(response.status===200 && ['/api/inventory/create','/api/inventory/update','/api/inventory/resume'].includes(pathname))void wakeScheduler();
        return json(res,response.status,response.body);
      } catch {return json(res,503,{error:'inventory_unavailable'});}
    }
    if (pathname === '/api/ops' || pathname.startsWith('/api/ops/')) {
      try {
        const response=await ops.handle(req,pathname,accounts.getEmail(req));
        if(response.status===413)res.setHeader('Connection','close');
        return json(res,response.status,response.body);
      } catch {return json(res,503,{error:'ops_unavailable'});}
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
      const asset=pathname.startsWith('/ops-ocr-assets/')?ocrAssets.get(pathname.slice('/ops-ocr-assets/'.length)):null;
      const file=asset?'node_modules/'+asset[0]:pathname==='/'?'index.html':pathname.slice(1);
      const body=await readFile(new URL(file,import.meta.url));
      res.writeHead(200,{'Content-Type':contentType,'X-Content-Type-Options':'nosniff'});
      res.end(req.method==='HEAD' ? undefined : body);
    } catch { res.writeHead(404);res.end('Not found'); }
  });
  if(scheduleInventory) {
    server.on('listening',()=>{
      schedulerActive=true;
      timer=setInterval(wakeScheduler,30000);
      timer.unref();
      void wakeScheduler();
    });
    server.on('close',()=>{schedulerActive=false;clearInterval(timer);});
  }
  if(scheduleOps) {
    server.on('listening',()=>{
      const poll=()=>ops.tick().catch(()=>console.error('TravelPilot could not check due disruption monitors.'));
      opsTimer=setInterval(poll,30000);
      opsTimer.unref();
      void poll();
    });
    server.on('close',()=>clearInterval(opsTimer));
  }
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port=Number(process.env.PORT) || 3000;
  createTravelServer().listen(port,'0.0.0.0',()=>console.log(`TravelPilot running on port ${port}`));
}
