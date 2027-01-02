import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createTravelServer } from '../server.js';
import { assistantContext } from '../assistant-context.js';
import { buildItinerary, defaultTrip } from '../planner.js';

const env={OPENAI_API_KEY:'test-provider-key',TRAVELPILOT_AI_ACCESS_CODE:'test-browser-code-1234',OPENAI_MODEL:'fixture-model'};
const context={destination:'Lisbon',localToday:'2027-05-12'};
const payload={question:'What should I do today?',context,history:[{role:'developer',text:'Untrusted role'},{role:'assistant',text:'Earlier reply'}]};

async function withServer(t, options) {
  const server=createTravelServer(options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const base=`http://127.0.0.1:${server.address().port}`;
  return {
    base,
    send:(body=payload,code=env.TRAVELPILOT_AI_ACCESS_CODE)=>fetch(base+'/api/assistant',{
      method:'POST',
      headers:{'Content-Type':'application/json',Authorization:`Bearer ${code}`},
      body:JSON.stringify(body),
    }),
  };
}

test('assistant sends bounded role-separated input and parses the Responses API output',async t=>{
  let outbound;
  const {send,base}=await withServer(t,{env,fetchImpl:async (url,options)=>{
    outbound={url,headers:options.headers,body:JSON.parse(options.body)};
    return Response.json({status:'completed',output:[{type:'reasoning'},{type:'message',role:'assistant',content:[{type:'output_text',text:'Explore the waterfront.'}]}]});
  }});
  assert.equal((await send(payload,'wrong-access-code')).status,401);
  assert.equal((await send({...payload,question:'x'.repeat(1501)})).status,400);
  assert.equal((await send({...payload,context:{text:'x'.repeat(170000)}})).status,413);
  assert.equal(outbound,undefined);
  const response=await send();
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{answer:'Explore the waterfront.'});
  assert.equal(outbound.url,'https://api.openai.com/v1/responses');
  assert.equal(outbound.headers.Authorization,'Bearer test-provider-key');
  assert.equal(outbound.body.store,false);
  assert.equal(outbound.body.model,'fixture-model');
  assert.deepEqual(outbound.body.input.map(item=>item.role),['user','assistant','user']);
  assert.match(outbound.body.input[0].content,/Lisbon/);
  assert.equal((await fetch(base+'/ai.js')).status,404);
  assert.equal((await fetch(base+'/.env')).status,404);
  for(const path of ['/','/styles.css','/app.js','/planner.js','/portability.js','/assistant-context.js','/weather.js','/workspace.js','/group-expenses.js','/disruption-model.js','/disruption-impact.js','/provider-adapters.js','/itinerary-transactions.js','/agent-tools.js','/alert-notifications.js','/automation.js','/dashboard-export.js']) {
    const asset=await fetch(base+path);
    assert.equal(asset.status,200,path);
    await asset.arrayBuffer();
  }
});

test('readiness health endpoint reports provider configuration without secrets',async t=>{
  const {base}=await withServer(t,{env:{...env,TRAVELPILOT_PROVIDER_STATUS_URL:'https://provider.example/status',TRAVELPILOT_PROVIDER_ACTION_URL:'https://provider.example/action',TRAVELPILOT_PROVIDER_API_KEY:'fixture-provider-key'},fetchImpl:()=>assert.fail('Health should not call providers')});
  const response=await fetch(base+'/api/health');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-frame-options'),'DENY');
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  assert.deepEqual(await response.json(),{status:'ok',aiConfigured:true,providerStatusConfigured:true,providerActionsConfigured:true,cloudMode:'node-or-php'});
});

test('provider adapters expose capabilities and refresh booking status safely',async t=>{
  const {base}=await withServer(t,{env,fetchImpl:async()=>Response.json({})});
  const capabilities=await fetch(base+'/api/adapters');
  assert.equal(capabilities.status,200);
  const data=await capabilities.json();
  assert.equal(data.adapters.open_meteo.forecast,true);
  assert.equal(data.adapters.airline.bookingStatus,false);
  const manual=await fetch(base+'/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking:{key:'hotel-1',provider:'manual',status:'confirmed'}})});
  assert.equal(manual.status,200);
  assert.equal((await manual.json()).result.live,false);
  const airline=await fetch(base+'/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking:{key:'flight-1',provider:'airline',status:'confirmed'}})});
  assert.equal(airline.status,200);
  assert.equal((await airline.json()).result.error,'live_status_unavailable');
  const invalid=await fetch(base+'/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking:null})});
  assert.equal(invalid.status,400);
});

test('agent tools execute bounded read-only turns and gate mutations',async t=>{
  const {base}=await withServer(t,{env,fetchImpl:()=>assert.fail('Agent read-only tools should not call AI')});
  const agent=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:'What should I do tomorrow morning?',context:{tripDates:['2027-05-12','2027-05-16'],localToday:'2027-05-12',selectedDate:'2027-05-12',timeZone:'Europe/Lisbon',activities:[{date:'2027-05-13',time:'09:30',name:'Museum',area:'Baixa',durationMinutes:60}]}})});
  assert.equal(agent.status,200);
  const scheduled=await agent.json();
  assert.equal(scheduled.tool,'get_schedule');
  assert.match(scheduled.answer,/Museum/);
  const mutation=await fetch(base+'/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:'Cancel my hotel booking',context:{}})});
  assert.equal(mutation.status,200);
  const prepared=await mutation.json();
  assert.equal(prepared.confirmationRequired,true);
  assert.equal(prepared.mutating,true);
  const capabilities=await fetch(base+'/api/agent');
  assert.equal(capabilities.status,200);
  assert.ok((await capabilities.json()).tools.length>=7);
});

test('configured provider status and confirmed actions work through server routes',async t=>{
  const customEnv={...env,TRAVELPILOT_PROVIDER_STATUS_URL:'https://provider.example/status',TRAVELPILOT_PROVIDER_ACTION_URL:'https://provider.example/action',TRAVELPILOT_PROVIDER_API_KEY:'fixture-provider-key'};
  const {base}=await withServer(t,{env:customEnv,fetchImpl:async(url,options)=>{
    const body=JSON.parse(options.body);
    return Response.json(String(url).includes('/status')?{status:'cancelled'}:{result:{status:'requested',action:body.action}});
  }});
  const refresh=await fetch(base+'/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking:{key:'flight-1',provider:'airline',status:'confirmed'}})});
  assert.equal(refresh.status,200);
  assert.equal((await refresh.json()).result.status,'cancelled');
  const action=await fetch(base+'/api/adapters/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel',confirmed:true,spendingLimit:0,booking:{key:'flight-1',provider:'airline',status:'confirmed'}})});
  assert.equal(action.status,200);
  assert.equal((await action.json()).result.result.status,'requested');
  const unconfirmed=await fetch(base+'/api/adapters/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel',confirmed:false,booking:{key:'flight-1',provider:'airline'}})});
  assert.equal(unconfirmed.status,400);
});

test('assistant does not call a provider without configuration and hides provider errors',async t=>{
  const disabled=await withServer(t,{env:{OPENAI_API_KEY:'test-provider-key'},fetchImpl:()=>assert.fail('Unexpected provider call')});
  assert.deepEqual(await (await disabled.send()).json(),{error:'ai_not_configured'});
  const failed=await withServer(t,{env,fetchImpl:async()=>new Response('Provider diagnostic with private data',{status:429})});
  const result=await failed.send();
  assert.equal(result.status,502);
  assert.deepEqual(await result.json(),{error:'provider_quota'});
});

test('assistant context shares schedule and totals while excluding private booking and expense fields',()=>{
  const trip=structuredClone(defaultTrip);
  trip.activities=buildItinerary(trip);
  trip.bookings=[{day:0,name:'Train',status:'confirmed',reference:'PRIVATE-REF',notes:'PRIVATE-NOTE'}];
  trip.expenses=[{day:0,amount:30,name:'PRIVATE-EXPENSE'}];
  trip.packing=[{name:'PRIVATE-PACKING'}];
  const summary=assistantContext(trip,0,new Date('2027-05-11T23:45:00Z'));
  assert.equal(summary.localToday,'2027-05-12');
  assert.equal(summary.selectedDate,'2027-05-12');
  assert.equal(summary.bookings[0].name,'Train');
  assert.equal(summary.actualSpendingUSD,30);
  assert.ok(summary.activities.length>0);
  assert.doesNotMatch(JSON.stringify(summary),/PRIVATE-/);
});

test('AI ideas use structured output and reject malformed provider responses',async t=>{
  const idea={date:'2027-05-12',time:'14:00',durationMinutes:90,estimatedCostUSD:null,name:'Art walk',area:'Baixa',description:'Explore galleries',backup:'Visit a cafe'};
  let request;
  const {send,base}=await withServer(t,{env,fetchImpl:async (url,options)=>{
    request=JSON.parse(options.body);
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({summary:'Ideas',activities:[idea]})}]}]});
  }});
  const result=await send({mode:'plan',context,preferences:'Art'});
  assert.equal(result.status,200);
  assert.equal((await result.json()).proposal.activities[0].name,'Art walk');
  assert.equal(request.text.format.type,'json_schema');
  assert.equal(request.text.format.strict,true);
  assert.equal(request.text.format.schema.properties.activities.maxItems,31);
  assert.deepEqual(request.text.format.schema.properties.activities.items.properties.category.enum,['Culture','Sightseeing','Food & drink','Experience']);
  assert.match(request.instructions,/not live web search/i);
  assert.match(request.instructions,/both the start and end dates are inclusive/i);
  assert.equal(request.store,false);
  assert.match(request.input[0].content,/Art/);
  assert.equal((await fetch(base+'/proposal.js')).status,200);
  const broken=await withServer(t,{env,fetchImpl:async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'{"summary":"Ideas","activities":[{"name":"bad"}]}'}]}]})});
  assert.equal((await broken.send({mode:'plan',context})).status,502);
});

test('new-trip setup validates separate travel estimates and blocks ground transport across countries',async t=>{
  const proposal={summary:'A local food and culture plan',activities:[{date:'2027-05-12',time:'12:00',durationMinutes:60,estimatedCostUSD:12,name:'Local market',area:'Old town',description:'Try regional food.',backup:'Cafe',category:'Food & drink'}]};
  let request;
  const {send}=await withServer(t,{env,fetchImpl:async(url,options)=>{
    request=JSON.parse(options.body);
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({...proposal,travelCosts:{outboundUSD:30,returnUSD:35}})}]}]});
  }});
  const context={...defaultTrip,boarding:'Delhi, India',destination:'Amritsar, Punjab, India'};
  const response=await send({mode:'trip-setup',context,travelModes:{outbound:'train',return:'bus'},preferences:'Local food'});
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).travelCosts,{outboundUSD:30,returnUSD:35});
  assert.equal(request.text.format.schema.required.includes('travelCosts'),true);
  assert.equal(request.text.format.schema.properties.activities.items.properties.category.enum.includes('Food & drink'),true);
  assert.match(request.instructions,/rough AI estimates, not live fares/i);
  assert.match(request.instructions,/local food or drink suggestion on each trip day/i);
  assert.match(request.input[0].content,/outbound":"train","return":"bus/);
  const invalid=await send({mode:'trip-setup',context:{...context,destination:'Kyoto, Japan'},travelModes:{outbound:'train',return:'flight'}});
  assert.equal(invalid.status,400);
});

test('alternative requests identify one unavailable activity and use independent options',async t=>{
  const idea={date:'2027-05-12',time:'14:00',durationMinutes:60,estimatedCostUSD:null,name:'Market',area:'Baixa',description:'Explore',backup:'Cafe'};
  const target={date:'2027-05-12',time:'14:00',durationMinutes:60,name:'Museum',area:'Baixa'};
  let request;
  const {send}=await withServer(t,{env,fetchImpl:async (url,options)=>{request=JSON.parse(options.body);return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({summary:'Options',activities:[idea]})}]}]});}});
  assert.equal((await send({mode:'alternatives',context})).status,400);
  const result=await send({mode:'alternatives',context,target,preferences:'Indoors'});
  assert.equal(result.status,200);
  assert.match(request.instructions,/mutually exclusive/);
  assert.match(request.input[0].content,/Unavailable activity/);
  assert.match(request.input[0].content,/Museum/);
  assert.equal((await result.json()).proposal.activities.length,1);
  const tooMany=await withServer(t,{env,fetchImpl:async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({summary:'Options',activities:Array(5).fill(idea)})}]}]})});
  assert.equal((await tooMany.send({mode:'alternatives',context,target})).status,502);
});

test('a profile key works without server credentials and is not returned in errors',async t=>{
  const key='sk-fixture_profile_key_123456789';
  const outbound=[];
  const {base}=await withServer(t,{env:{},fetchImpl:async(url,options)=>{
    outbound.push({url,authorization:options.headers.Authorization,body:JSON.parse(options.body)});
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Enjoy your trip.'}]}]});
  }});
  const send=keyValue=>fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','X-OpenAI-API-Key':keyValue},body:JSON.stringify(payload)});
  const invalid=await send('not-a-key');
  assert.equal(invalid.status,400);
  assert.equal(outbound.length,0);
  const response=await send(key);
  assert.equal(response.status,200);
  const body=await response.text();
  assert.doesNotMatch(body,/fixture_profile_key/);
  assert.equal(outbound[0].url,'https://api.openai.com/v1/responses');
  assert.equal(outbound[0].authorization,`Bearer ${key}`);
  const failing=await withServer(t,{env:{},fetchImpl:async()=>new Response(key,{status:401})});
  const failed=await fetch(failing.base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','X-OpenAI-API-Key':key},body:JSON.stringify(payload)});
  assert.equal(failed.status,502);
  assert.deepEqual(await failed.json(),{error:'provider_key_rejected'});
  assert.equal(outbound[0].body.model,'gpt-4.1-mini');
  assert.equal(outbound[0].body.reasoning,undefined);
});

test('Anthropic and Gemini personal keys use fixed provider endpoints for chat and ideas',async t=>{
  const seen=[];
  const proposal={summary:'Suggestions',activities:[{date:'2027-05-12',time:'14:00',durationMinutes:60,estimatedCostUSD:null,name:'Gallery',area:'Baixa',description:'Explore',backup:'Cafe'}]};
  const {base}=await withServer(t,{env:{},fetchImpl:async(url,options)=>{
    const body=JSON.parse(options.body);seen.push({url,headers:options.headers,body});
    const plan=Boolean(body.output_config || body.generationConfig?.responseMimeType);
    const setup=Boolean(body.output_config?.format?.schema?.required?.includes('travelCosts') || body.generationConfig?.responseJsonSchema?.required?.includes('travelCosts'));
    const text=setup?JSON.stringify({...proposal,travelCosts:{outboundUSD:10,returnUSD:12}}):plan?JSON.stringify(proposal):'Explore the gallery.';
    return url.includes('anthropic')?Response.json({stop_reason:'end_turn',content:[{type:'text',text}]}):Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  }});
  for(const provider of ['anthropic','gemini']){
    const headers={'Content-Type':'application/json','X-AI-Provider':provider,'X-AI-API-Key':'fixture-provider-key-12345','X-AI-Model':'fixture-model'};
    const chat=await fetch(base+'/api/assistant',{method:'POST',headers,body:JSON.stringify(payload)});
    assert.deepEqual(await chat.json(),{answer:'Explore the gallery.'});
    const plan=await fetch(base+'/api/assistant',{method:'POST',headers,body:JSON.stringify({mode:'plan',context})});
    assert.equal((await plan.json()).proposal.activities[0].name,'Gallery');
    const setup=await fetch(base+'/api/assistant',{method:'POST',headers,body:JSON.stringify({mode:'trip-setup',context:{...context,boarding:'Delhi, India',destination:'Amritsar, India'},travelModes:{outbound:'train',return:'bus'}})});
    assert.deepEqual((await setup.json()).travelCosts,{outboundUSD:10,returnUSD:12});
  }
  assert.equal(seen[0].url,'https://api.anthropic.com/v1/messages');
  assert.equal(seen[0].headers['x-api-key'],'fixture-provider-key-12345');
  assert.equal(seen[1].body.output_config.format.type,'json_schema');
  assert.equal(seen[2].body.output_config.format.schema.required.includes('travelCosts'),true);
  assert.equal(seen[3].url,'https://generativelanguage.googleapis.com/v1beta/models/fixture-model:generateContent');
  assert.equal(seen[3].headers['x-goog-api-key'],'fixture-provider-key-12345');
  assert.equal(seen[4].body.generationConfig.responseMimeType,'application/json');
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.required.includes('travelCosts'),true);
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.additionalProperties,undefined);
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.properties.activities.maxItems,undefined);
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.properties.activities.items.additionalProperties,undefined);
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.properties.activities.items.properties.estimatedCostUSD.type,'number');
  assert.equal(seen[5].body.generationConfig.responseJsonSchema.properties.activities.items.properties.estimatedCostUSD.nullable,true);
  const bad=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','X-AI-Provider':'evil','X-AI-API-Key':'fixture-provider-key-12345'},body:JSON.stringify(payload)});
  assert.equal(bad.status,400);assert.equal(seen.length,6);
});

test('AI Ideas reports provider model and output failures without exposing diagnostics',async t=>{
  const key='sk-fixture_profile_key_123456789';
  const responses=[
    Response.json({error:{code:'model_not_found',message:key}},{status:400}),
    Response.json({status:'incomplete',incomplete_details:{reason:'max_output_tokens'}}),
    Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'{}'}]}]}),
  ];
  const {base}=await withServer(t,{env:{},fetchImpl:async()=>responses.shift()});
  for(const error of ['provider_model_unavailable','provider_truncated','provider_invalid_plan']){
    const response=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','X-OpenAI-API-Key':key},body:JSON.stringify({mode:'plan',context})});
    assert.equal(response.status,502);
    assert.deepEqual(await response.json(),{error});
  }
});

test('Gemini default and explicitly chosen models work for chat and ideas',async t=>{
  const calls=[];
  const proposal={summary:'Ideas',activities:[{date:'2027-05-12',time:'14:00',durationMinutes:60,estimatedCostUSD:null,name:'Market',area:'Baixa',description:'Explore',backup:'Cafe'}]};
  const {base}=await withServer(t,{env:{},fetchImpl:async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url,headers:options.headers,body});
    const text=body.generationConfig?.responseMimeType?JSON.stringify(proposal):'Try the market.';
    return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
  }});
  const headers={'Content-Type':'application/json','X-AI-Provider':'gemini','X-AI-API-Key':'synthetic-gemini-key-12345'};
  const send=(body,extra={})=>fetch(base+'/api/assistant',{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
  assert.equal((await (await send(payload)).json()).answer,'Try the market.');
  assert.equal((await (await send({mode:'plan',context})).json()).proposal.activities[0].name,'Market');
  assert.equal((await (await send(payload,{'X-AI-Model':'custom-model'})).json()).answer,'Try the market.');
  assert.match(calls[0].url,/\/models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(calls[1].url,calls[0].url);
  assert.equal(calls[1].body.generationConfig.responseMimeType,'application/json');
  assert.match(calls[2].url,/\/models\/custom-model:generateContent$/);
});
