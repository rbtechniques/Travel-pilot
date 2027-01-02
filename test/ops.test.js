import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createOps } from '../ops.js';
import { createTravelServer } from '../server.js';
import { briefText, contractHighlights, documentChecks, extractQuote, preferredOfferIndex } from '../ops-local.js';

const first='first@example.test', second='second@example.test', outsider='outside@example.test';
const firstCode='fixture-first-staff-code-00000000000000', secondCode='fixture-second-staff-code-000000000000';
const time=Date.parse('2027-01-02T10:00:00Z'), minute=60000;
const flight={flight:'TP123',origin:'LIS',destination:'BOS',start:'2027-01-03',party:4,currency:'USD',originalAmount:260};
const query={category:'flight',destination:'BOS',origin:'LIS',start:'2027-01-03',party:4,currency:'USD'};
const entry={topic:'entry',destination:'US',nationality:'PT',start:'2027-01-03'};
const iso=value=>new Date(value).toISOString();

async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'travelpilot-ops-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const env={TRAVELPILOT_OPS_DIR:dir,TRAVELPILOT_ACCOUNT_DIR:join(dir,'accounts'),TRAVELPILOT_OPS_REGION:'region-a',
    TRAVELPILOT_OPS_MEMBERS:JSON.stringify({[first]:{role:'reviewer',code:firstCode},[second]:{role:'reviewer',code:secondCode}}),
    TRAVELPILOT_OPS_APPROVED_SUPPLIERS:'approved-air'};
  for(const service of ['STATUS','INVENTORY','RULES']) {
    env['TRAVELPILOT_OPS_'+service+'_URL']='https://adapter.example/'+service;
    env['TRAVELPILOT_OPS_'+service+'_REGION']='region-a';
    env['TRAVELPILOT_OPS_'+service+'_CITATION_ORIGINS']='https://approved.example';
  }
  let now=time;
  const requests=[];
  const state={flightStatus:'cancelled',modify:value=>value};
  const options={env,clock:()=>now,fetchImpl:async(url,request)=>{
    const route=new URL(url).pathname.slice(1);
    const criteria=JSON.parse(request.body);
    requests.push({route,criteria});
    assert.equal(request.redirect,'error');
    const common={criteria,observedAt:iso(now),citation:'https://approved.example/source'};
    const offer={supplier:'approved-air',availability:'firm',amount:300,currency:'USD',expiresAt:iso(now+12*minute),
      departsAt:'2027-01-03T13:00:00Z',flights:['TP456'],citation:'https://approved.example/supplier'};
    const payload=route==='STATUS'?{...common,status:state.flightStatus,delayMinutes:20}:
      route==='RULES'?{...common,summary:'Synthetic authority statement for fixture only.'}:
      {...common,offers:[{...offer,supplier:'unapproved',amount:1},{...offer,flights:['TP123'],amount:220},{...offer,amount:280,availability:'indicative',expiresAt:iso(now+minute)},offer]};
    return Response.json(state.modify(payload,route));
  }};
  return {options,dir,state,requests,move:minutes=>{now+=minutes*minute;}};
}

function request(ops,action='',body={},email=first,code=firstCode,other={}) {
  const req=Readable.from([Buffer.from(JSON.stringify(body))]);
  req.socket={remoteAddress:'127.0.0.1'};
  req.method=action?'POST':'GET';
  req.headers={'content-type':'application/json','x-travelpilot-ops-code':code,...other};
  return ops.handle(req,'/api/ops'+(action?'/'+action:''),email);
}

test('disruption scans flag travelers, filter alternatives and persist two-person approval and measurements',async t=>{
  const {options,requests,dir}=await setup(t);
  let ops=createOps(options);
  assert.equal((await request(ops,'',{},null)).status,401);
  assert.equal((await request(ops,'',{},outsider)).status,403);
  assert.equal((await request(ops,'',{},second)).status,403);
  const jira={...flight,ticketName:'Do not retain me',passport:'PII fixture'};
  const {body:{item}}=await request(ops,'disruption',jira);
  assert.equal(item.state,'pending');
  assert.equal(item.party,4);
  assert.equal(item.flightStatus.state,'cancelled');
  assert.deepEqual(item.offers.map(offer=>[offer.amount,offer.confidence]),[[280,80],[300,100]]);
  assert.deepEqual(requests,[{route:'STATUS',criteria:{flight:'TP123',origin:'LIS',destination:'BOS',start:'2027-01-03'}},
    {route:'INVENTORY',criteria:{...query,excludeFlight:'TP123'}}]);
  const decision={id:item.id,decision:'approved',offer:1,verified:true};
  assert.equal((await request(ops,'decide',decision)).body.error,'independent_review_required');
  assert.equal((await request(ops,'decide',{...decision,verified:false},second,secondCode)).body.error,'verification_required');
  assert.equal((await request(ops,'decide',{...decision,offer:0},second,secondCode)).body.error,'confidence_too_low');
  const concurrent=await Promise.all([request(ops,'decide',decision,second,secondCode),request(ops,'decide',decision,second,secondCode)]);
  assert.deepEqual(concurrent.map(result=>result.status).sort(),[200,409]);
  await request(ops,'baseline',{handleSeconds:180,rebookingSeconds:600,accurate:false,unsupported:false,escalated:false});
  await request(ops,'outcome',{id:item.id,handleSeconds:95,unsupported:false,escalated:false,rebooked:true});
  ops=createOps(options);
  const {body:queue}=await request(ops,'',{},second,secondCode);
  assert.equal(queue.items[0].selected,1);
  assert.equal(queue.items[0].own,false);
  assert.deepEqual(queue.metrics.baseline.handleSeconds,{count:1,value:180});
  assert.deepEqual(queue.metrics.pilot.handleSeconds,{count:1,value:95});
  assert.deepEqual(queue.metrics.pilot.rebookingSeconds,{count:1,value:0});
  const tools=queue.audit.filter(event=>event.callId);
  assert.equal(tools.length,4);
  for(const {callId} of tools)assert.equal(tools.filter(event=>event.callId===callId).length,2);
  const stored=await readFile(join(dir,'ops.json'),'utf8');
  for(const hidden of [first,second,firstCode,secondCode,jira.ticketName,jira.passport])assert.ok(!stored.includes(hidden));
});

test('freshness, query match, approved citations and residency fail closed',async t=>{
  const {options,state,requests,move}=await setup(t);
  const ops=createOps(options);
  const {body:{item}}=await request(ops,'quote',query);
  move(15);
  assert.equal((await request(ops,'decide',{id:item.id,decision:'approved',offer:0,verified:true},second,secondCode)).body.error,'evidence_expired');
  for(const override of [
    payload=>({...payload,observedAt:iso(time-120*minute)}),
    payload=>({...payload,citation:'https://approved.example.evil.test/source'}),
    payload=>({...payload,criteria:{...payload.criteria,nationality:'CA'}}),
  ]) {
    state.modify=override;
    assert.equal((await request(ops,'rules',entry)).body.item.state,'escalated');
  }
  state.modify=value=>value;
  const {body:{item:rule}}=await request(ops,'rules',entry);
  assert.equal(rule.state,'reference');
  assert.equal(rule.rule.citation,'https://approved.example/source');
  assert.match(briefText({title:'Fixture group',now:time+15*minute,caseItems:[rule]}),/Synthetic authority statement/);
  assert.doesNotMatch(briefText({title:'Fixture group',now:time+76*minute,caseItems:[rule]}),/Synthetic authority statement/);
  const before=requests.length;
  const incompatible=createOps({...options,env:{...options.env,TRAVELPILOT_OPS_RULES_REGION:'region-b'}});
  assert.equal((await request(incompatible,'rules',entry)).body.item.state,'escalated');
  assert.equal(requests.length,before);
});

test('monitor keeps checking with the browser closed and creates one case per status change',async t=>{
  const {options,state,move}=await setup(t);
  let ops=createOps(options);
  state.flightStatus='on_time';
  const {body:{id}}=await request(ops,'monitor',flight);
  await ops.tick();
  assert.deepEqual((await request(ops)).body.items,[]);
  state.flightStatus='delayed';
  move(15);
  ops=createOps(options);
  await ops.tick();
  move(15);
  await ops.tick();
  assert.equal((await request(ops)).body.items.length,1);
  state.flightStatus='cancelled';
  move(15);
  await ops.tick();
  const {body:queue}=await request(ops);
  assert.deepEqual(queue.items.map(item=>item.flightStatus.state),['cancelled','delayed']);
  assert.ok(queue.items.every(item=>item.party===4));
  await request(ops,'unmonitor',{id});
  assert.deepEqual((await request(ops)).body.monitors,[]);
});

test('a quote records exact final price independently from approval and gates never execute actions',async t=>{
  const {options,requests}=await setup(t);
  const ops=createOps(options);
  const {body:{item:quote}}=await request(ops,'quote',query);
  const offer=quote.offers.findIndex(offer=>offer.amount===300);
  await request(ops,'decide',{id:quote.id,decision:'approved',offer,verified:true},second,secondCode);
  await request(ops,'outcome',{id:quote.id,handleSeconds:60,actualAmount:301,unsupported:true,escalated:false,rebooked:false});
  const before=requests.length;
  for(const type of ['price_change','payment','refund','policy_exception']) {
    const {body:{item}}=await request(ops,'gate',{type,currency:'USD',amount:150,previousAmount:155,reason:'policy_review',relatedCase:quote.id});
    assert.equal(item.state,'pending');
    assert.equal((await request(ops,'decide',{id:item.id,decision:'approved',verified:true})).status,403);
    assert.equal((await request(ops,'decide',{id:item.id,decision:'approved',verified:true},second,secondCode)).body.item.state,'approved');
  }
  assert.equal(requests.length,before);
  const {body:{metrics}}=await request(ops);
  assert.deepEqual(metrics.pilot.quoteAccuracy,{count:1,value:0});
  assert.deepEqual(metrics.pilot.unsupportedRate,{count:1,value:1});
});

test('Node route requires a real session and serves only the browser OCR assets',async t=>{
  const {options}=await setup(t);
  const server=createTravelServer({env:options.env,fetchImpl:options.fetchImpl,opsClock:options.clock,scheduleInventory:false,scheduleOps:false});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const headers={'x-travelpilot-ops-code':firstCode};
  assert.equal((await fetch(base+'/api/ops',{headers})).status,401);
  assert.equal((await fetch(base+'/api/ops',{headers:{...headers,'x-travelpilot-ops-email':first}})).status,403);
  const signup=await fetch(base+'/api/account/signup',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({email:first,password:'fixture-password',apiKey:'fixture-key'})});
  assert.equal(signup.status,200);
  const cookie=signup.headers.get('set-cookie').split(';')[0];
  const response=await fetch(base+'/api/ops',{headers:{...headers,cookie}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal((await response.json()).role,'reviewer');
  const ocr=await fetch(base+'/ops-ocr-assets/eng.traineddata.gz');
  assert.equal(ocr.status,200);
  const bytes=new Uint8Array(await ocr.arrayBuffer());
  assert.deepEqual([...bytes.slice(0,2)],[31,139]);
  assert.equal((await fetch(base+'/ops.js')).status,404);
  assert.equal((await fetch(base+'/ops-ocr-assets/package.json')).status,404);
});

test('email and contract extraction keep uncertainty visible and document checks mask identifiers',()=>{
  const text='Subject: Flight LIS to BOS 2027-01-03 for 4 in USD\nDestination: JFK\nPassenger: Confidential Person';
  const {values,conflicts}=extractQuote(text);
  assert.deepEqual(values,{category:'flight',origin:'LIS',start:'2027-01-03',party:'4',currency:'USD'});
  assert.deepEqual(conflicts,['destination']);
  const excerpts=contractHighlights('Amended rates in annex.\nRefunds require written approval.\nRoom release deadline is 1 June.');
  assert.deepEqual(excerpts[0].matches,[{line:2,text:'Refunds require written approval.'}]);
  const mrz='P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10';
  const checks=documentChecks({kind:'passport',text:mrz,ticketName:'Anna María Eriksson',travelDate:'2027-05-01',today:'2027-01-02'});
  assert.match(checks.join(' '),/checksums match.*Name matches.*Expired on 2012-04-15/);
  assert.doesNotMatch(checks.join(' '),/L898902C3|Eriksson|740812/);
  assert.match(documentChecks({kind:'passport',text:mrz.replace('1204159','1204169'),ticketName:'Anna',travelDate:'2027-05-01',today:'2027-01-02'}).join(' '),
    /checksums fail.*Name differs.*could not be verified/);
  assert.match(documentChecks({kind:'visa',text:'Name: Fixture Person\nValid until: 2027-04-01',ticketName:'Fixture Person',travelDate:'2027-04-01',today:'2027-01-02'}).join(' '),/on or before the trip date/);
  assert.match(documentChecks({kind:'booking',text:'Passenger: Other Person',ticketName:'Fixture Person',travelDate:'2027-04-01',today:'2027-01-02'}).join(' '),/Name differs/);
});

test('bundled OCR exports the worker factory and the local language model reads an image',async ()=>{
  const bundle=await readFile(new URL('../node_modules/tesseract.js/dist/tesseract.esm.min.js',import.meta.url));
  const esm=Buffer.concat([Buffer.from('const self=globalThis;\n'),bundle]).toString('base64');
  const {default:browserBundle}=await import('data:text/javascript;base64,'+esm);
  assert.equal(typeof browserBundle.createWorker,'function');
  const {createWorker}=await import('tesseract.js');
  const trainedData=new URL('../node_modules/@tesseract.js-data/eng/4.0.0_best_int',import.meta.url);
  const {fileURLToPath}=await import('node:url');
  const image=await readFile(new URL('./fixtures/ops-ocr.png',import.meta.url));
  const worker=await createWorker('eng',1,{langPath:fileURLToPath(trainedData),cacheMethod:'none'});
  try {
    await worker.setParameters({tessedit_pageseg_mode:'7'});
    const result=await worker.recognize(image);
    assert.match(result.data.text,/VISA/i);
  } finally {await worker.terminate();}
});

test('review selects the first offer that meets the threshold and is still fresh',()=>{
  const offers=[{confidence:80,freshUntil:time+minute},{confidence:100,freshUntil:time},
    {confidence:90,freshUntil:time+minute},{confidence:100,freshUntil:time+minute}];
  assert.equal(preferredOfferIndex(offers,90,time),2);
  assert.equal(preferredOfferIndex(offers,100,time),3);
  assert.equal(preferredOfferIndex(offers,90,time+minute),-1);
  assert.equal(preferredOfferIndex(undefined,90,time),-1);
});
