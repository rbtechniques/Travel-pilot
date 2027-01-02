import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createInventory } from '../inventory.js';
import { createInventoryFeeds, inventoryQuery } from '../inventory-feeds.js';
import { createTravelServer } from '../server.js';

const alice='alice@example.test', bob='bob@example.test';
const start=Date.parse('2027-01-02T10:00:00Z');
const hour=3600000;
const query={category:'hotel',destination:'Lisbon',start:'2027-01-04',end:'2027-01-06',party:2,currency:'USD'};
const quote=(time,amount)=>({observedAt:new Date(time).toISOString(),offers:[{title:'Walkable hotel',amount,currency:'USD'}]});
async function temp(t) {
  const directory=await mkdtemp(join(tmpdir(),'travelpilot-inventory-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  return directory;
}
function call(inventory,action='',body={},email=alice,headers={}) {
  const req=Readable.from([Buffer.from(JSON.stringify(body))]);
  req.method=action?'POST':'GET';
  req.headers={'content-type':'application/json',...headers};
  return inventory.handle(req,'/api/inventory'+(action?'/'+action:''),email);
}

test('feed queries validate dates, normalize product criteria, and require a currency',()=>{
  assert.equal(inventoryQuery({...query,end:'2027-01-04'},start),null);
  assert.equal(inventoryQuery({...query,start:'2027-02-31'},start),null);
  assert.equal(inventoryQuery({...query,start:'2027-01-01'},start),null);
  assert.equal(inventoryQuery({...query,currency:'US'},start),null);
  assert.equal(inventoryQuery({...query,category:'flight',origin:'JFK',destination:'LIS',end:undefined},start).origin,'JFK');
  assert.equal(inventoryQuery({...query,category:'transfer',origin:'Airport',pickupTime:'13:25'},start).pickupTime,'13:25');
  assert.equal(inventoryQuery({...query,category:'activity',detail:'Museum pass'},start).detail,'Museum pass');
  assert.equal(inventoryQuery({...query,category:'visa',destination:'PT',nationality:'US'},start).nationality,'US');
  assert.equal(inventoryQuery({...query,category:'visa',destination:'PT',nationality:'Lisbon'},start),null);
});

test('connected feeds only return fresh, unexpired offers in the requested currency',async()=>{
  let payload={observedAt:new Date(start).toISOString(),offers:[
    {title:'Higher',amount:360,currency:'USD'},
    {title:'Other currency',amount:100,currency:'EUR'},
    {title:'Expired',amount:150,currency:'USD',expiresAt:new Date(start-1).toISOString()},
    {title:'Cheaper',amount:260,currency:'USD',url:'javascript:alert(1)'},
  ]};
  const env={TRAVELPILOT_HOTEL_FEED_URL:'https://hotel.example/quotes',TRAVELPILOT_HOTEL_FEED_TOKEN:'fixture-auth'};
  const feeds=createInventoryFeeds({env,clock:()=>start,fetchImpl:async (url,options)=>{
    assert.equal(url,'https://hotel.example/quotes');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer fixture-auth');
    assert.deepEqual(JSON.parse(options.body),query);
    return Response.json(payload);
  }});
  const result=await feeds.lookup(query);
  assert.deepEqual(result.offers.map(({title,amount})=>[title,amount]),[['Cheaper',260],['Higher',360]]);
  assert.equal(result.offers[0].url,undefined);
  payload={observedAt:new Date(start).toISOString(),offers:[]};
  assert.equal((await feeds.lookup(query)).status,'no_offers');
  payload=quote(start-16*60000,180);
  await assert.rejects(feeds.lookup(query),/fresh inventory/);
  payload=quote(start,NaN);
  await assert.rejects(feeds.lookup(query),/invalid feed offer/);
});

test('Duffel lookups use live economy fares for all travelers and return only live responses',async()=>{
  let live=true;
  const flight={category:'flight',destination:'LIS',origin:'JFK',party:2,currency:'USD',start:'2027-01-04',end:'2027-01-10'};
  const feeds=createInventoryFeeds({env:{TRAVELPILOT_DUFFEL_TOKEN:'duffel_fixture'},clock:()=>start,fetchImpl:async (url,options)=>{
    assert.equal(new URL(url).origin,'https://api.duffel.com');
    assert.equal(new URL(url).pathname,'/air/offer_requests');
    assert.equal(options.headers['Duffel-Version'],'v2');
    assert.deepEqual(JSON.parse(options.body).data,{cabin_class:'economy',passengers:[{type:'adult'},{type:'adult'}],
      slices:[{origin:'JFK',destination:'LIS',departure_date:'2027-01-04'},{origin:'LIS',destination:'JFK',departure_date:'2027-01-10'}]});
    return Response.json({data:{live_mode:live,offers:[{owner:{name:'Fixture Air'},total_amount:'317.80',total_currency:'USD',expires_at:new Date(start+hour).toISOString(),
      slices:[{segments:[{departing_at:'2027-01-04T13:30:00'}]}]}]}});
  }});
  const {offers}=await feeds.lookup(flight);
  assert.equal(offers[0].amount,317.8);
  assert.equal(offers[0].detail,'2027-01-04 13:30 · Nonstop');
  live=false;
  await assert.rejects(feeds.lookup(flight),/expected live offers/);
});

test('scheduled checks persist across restart, isolate account data, and rearm only after a higher quote',async t=>{
  let now=start, amount=340, requests=0, failing=false, empty=false;
  const options={env:{TRAVELPILOT_INVENTORY_DIR:await temp(t),TRAVELPILOT_HOTEL_FEED_URL:'https://hotel.example/quotes'},
    clock:()=>now,fetchImpl:async ()=>{requests++;return failing?new Response(null,{status:503}):Response.json(empty?{...quote(now,amount),offers:[]}:quote(now,amount));}};
  let inventory=createInventory(options);
  const {body:{watch}}=await call(inventory,'create',{query,target:300,intervalHours:1});
  const id=watch.id;
  assert.equal((await call(inventory,'create',{query,target:300,intervalHours:6})).status,409);
  assert.equal((await call(inventory,'remove',{id},bob)).status,404);
  assert.equal((await call(inventory,'read',{},bob)).status,200);
  await inventory.tick();
  assert.equal(requests,1);
  assert.equal((await call(inventory)).body.alerts.length,0);
  assert.equal((await call(inventory,'check',{id})).status,429);

  inventory=createInventory(options);
  now+=hour-1;
  await inventory.tick();
  assert.equal(requests,1);
  now+=1;
  amount=300;
  await inventory.tick();
  assert.equal((await call(inventory)).body.alerts[0].quote.amount,300);
  assert.deepEqual((await call(inventory,'',{},bob)).body.watches,[]);
  assert.deepEqual((await call(inventory,'',{},bob)).body.alerts,[]);
  await call(inventory,'read');
  now+=hour;failing=true;
  await inventory.tick();
  assert.equal((await call(inventory)).body.watches[0].status,'provider_unavailable');
  now+=hour;failing=false;empty=true;
  await inventory.tick();
  assert.equal((await call(inventory)).body.watches[0].status,'no_offers');
  now+=hour;empty=false;amount=250;
  await inventory.tick();
  assert.deepEqual((await call(inventory)).body.alerts.map(a=>a.read),[true]);
  now+=hour;amount=310;
  await inventory.tick();
  now+=hour;amount=290;
  await inventory.tick();
  assert.deepEqual((await call(inventory)).body.alerts.map(a=>a.quote.amount),[290,300]);

  await call(inventory,'pause',{id});
  const previous=requests;
  now+=hour;await inventory.tick();
  assert.equal(requests,previous);
  assert.equal((await call(inventory,'check',{id})).status,409);
  await call(inventory,'resume',{id});await inventory.tick();
  assert.equal(requests,previous+1);
  now+=4*24*hour;
  assert.equal((await call(inventory)).body.watches[0].expired,true);
  await inventory.tick();
  assert.equal(requests,previous+1);
  await call(inventory,'remove',{id});
  assert.equal((await call(inventory)).body.alerts.length,0);
  const stored=JSON.parse(await readFile(join(options.env.TRAVELPILOT_INVENTORY_DIR,'inventory.json'),'utf8'));
  assert.deepEqual(stored,{version:1,watches:[],alerts:[]});
});

test('pausing or removing a watch while a request is running discards the in-flight quote',async t=>{
  let release, pending, requested;
  const makeRequest=()=>new Promise(resolve=>{requested=resolve;});
  pending=makeRequest();
  const inventory=createInventory({env:{TRAVELPILOT_INVENTORY_DIR:await temp(t),TRAVELPILOT_HOTEL_FEED_URL:'https://hotel.example/quotes'},clock:()=>start,
    fetchImpl:()=>{requested();return new Promise(resolve=>{release=()=>resolve(Response.json(quote(start,250)));});}});
  const {body:{watch:{id}}}=await call(inventory,'create',{query,target:300,intervalHours:1});
  const ticking=inventory.tick();await pending;
  assert.equal((await call(inventory,'check',{id})).status,429);
  await call(inventory,'pause',{id});
  release();await ticking;
  assert.equal((await call(inventory)).body.alerts.length,0);
  await call(inventory,'resume',{id});
  pending=makeRequest();
  const check=call(inventory,'check',{id});await pending;
  await call(inventory,'remove',{id});
  release();
  assert.equal((await check).status,409);
  assert.equal((await call(inventory)).body.alerts.length,0);
});

test('the HTTP API derives ownership from the session or authenticated PHP bridge',async t=>{
  const directory=await temp(t), token='test-fixture-for-travelpilot-bridge-auth';
  const server=createTravelServer({scheduleInventory:false,inventoryClock:()=>start,
    env:{TRAVELPILOT_ACCOUNT_DIR:join(directory,'accounts'),TRAVELPILOT_INVENTORY_DIR:directory,TRAVELPILOT_INVENTORY_BRIDGE_TOKEN:token,
      TRAVELPILOT_HOTEL_FEED_URL:'https://hotel.example/quotes'}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url=`http://127.0.0.1:${server.address().port}/api`;
  const request=(route,headers={},body)=>fetch(url+route,body===undefined?{headers}:{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await request('/inventory')).status,401);
  const session=await request('/account/signup',{}, {email:alice,password:'synthetic password',apiKey:'fixture'});
  assert.equal(session.status,200);
  const cookie=session.headers.get('set-cookie').split(';')[0];
  const php={'X-TravelPilot-Inventory-Owner':'sandbox:1',Authorization:'Bearer '+token};
  assert.equal((await request('/inventory',{Cookie:cookie,'X-TravelPilot-Inventory-Owner':'sandbox:1'})).status,401);
  const creation=await request('/inventory/create',php,{query,target:300,intervalHours:24});
  assert.equal(creation.status,200);
  assert.equal((await (await request('/inventory',php)).json()).watches.length,1);
  assert.deepEqual((await (await request('/inventory',{Cookie:cookie})).json()).watches,[]);
  assert.deepEqual((await (await request('/inventory',{...php,'X-TravelPilot-Inventory-Owner':'sandbox:2'})).json()).watches,[]);
  assert.equal((await request('/inventory/create',php,{query,target:300,intervalHours:2})).status,400);
  assert.equal((await request('/inventory/create',php,{query,extra:'x'.repeat(5000)})).status,413);
  const script=await fetch(url.replace('/api','/inventory-ui.js'));
  assert.equal(script.status,200);
  assert.match(script.headers.get('content-type'),/javascript/);
});

test('starting the server checks due watches without a browser request',async t=>{
  const directory=await temp(t), token='test-fixture-for-travelpilot-bridge-auth';
  const env={TRAVELPILOT_INVENTORY_DIR:directory,TRAVELPILOT_INVENTORY_BRIDGE_TOKEN:token,TRAVELPILOT_HOTEL_FEED_URL:'https://hotel.example/quotes'};
  const headers={'x-travelpilot-inventory-owner':'sandbox:1',authorization:'Bearer '+token};
  const inventory=createInventory({env,clock:()=>start});
  assert.equal((await call(inventory,'create',{query,target:300,intervalHours:1},null,headers)).status,200);
  let checked;
  const supplierCalled=new Promise(resolve=>{checked=resolve;});
  const server=createTravelServer({env,inventoryClock:()=>start,fetchImpl:async ()=>{
    checked();return Response.json(quote(start,230));
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await Promise.race([supplierCalled,new Promise((_,reject)=>setTimeout(()=>reject(Error('startup check did not run')),1000).unref())]);
  const url=`http://127.0.0.1:${server.address().port}/api/inventory`;
  for(let i=0;i<20;i++) {
    const report=await (await fetch(url,{headers})).json();
    if(report.alerts.length) {
      assert.equal(report.alerts[0].quote.amount,230);
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('startup check did not record an alert');
});
