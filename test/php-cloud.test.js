import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import net from 'node:net';
import { createServer as createHttpsServer } from 'node:https';
import { createOps } from '../ops.js';
import { createInventory } from '../inventory.js';

const available=name=>spawnSync('sh',['-c',`command -v ${name}`],{stdio:'ignore'}).status===0;
const databaseServer=available('mariadbd')?'mariadbd':(existsSync('/usr/sbin/mariadbd')?'/usr/sbin/mariadbd':null);
const ready=async(fn,child)=>{for(let i=0;i<100;i++){if(child.exitCode!==null)throw new Error('fixture exited');try{if(await fn())return;}catch{}await new Promise(r=>setTimeout(r,100));}throw new Error('fixture timed out');};

test('PHP and MySQL store isolated workspaces and reject stale saves', {skip:!databaseServer || !['php','mariadb','mariadb-install-db'].every(available)}, async t=>{
  const root=await mkdtemp(join(tmpdir(),'travelpilot-php-')),data=join(root,'mysql'),socket=join(root,'mysql.sock');
  t.after(()=>rm(root,{recursive:true,force:true}));
  const init=spawnSync('mariadb-install-db',['--no-defaults',`--datadir=${data}`,'--auth-root-authentication-method=normal','--skip-test-db'],{stdio:'ignore'});
  assert.equal(init.status,0);
  const db=spawn(databaseServer,['--no-defaults',`--datadir=${data}`,`--socket=${socket}`,`--pid-file=${root}/mysql.pid`,'--skip-networking','--log-error=/dev/null'],{stdio:'ignore'});
  t.after(()=>{db.kill();});
  const sql=(query)=>spawnSync('mariadb',['--no-defaults','--protocol=SOCKET',`--socket=${socket}`,'-u','root','-e',query],{encoding:'utf8'});
  await ready(()=>sql('SELECT 1').status===0,db);
  assert.equal(sql('CREATE DATABASE travelpilot CHARACTER SET utf8mb4').status,0);
  const schema=await readFile(new URL('../php/schema.sql',import.meta.url),'utf8');
  assert.equal(sql('USE travelpilot; '+schema).status,0);assert.equal(sql('USE travelpilot; '+schema).status,0);
  const web=join(root,'htdocs');await cp(resolve('.'),web,{recursive:true,filter:source=>!source.includes('/.git')&&!source.includes('/test/')});
  const config=join(root,'travelpilot-config.php'), ca=join(root,'ca.pem');
  const phpConfig=`<?php return ['host'=>'localhost;unix_socket=${socket}','database'=>'travelpilot','username'=>'root','password'=>''`;
  await writeFile(config,phpConfig+'];');
  const port=await new Promise(resolvePort=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>resolvePort(port));});});
  const php=spawn('php',['-d',`curl.cainfo=${ca}`,'-S',`127.0.0.1:${port}`,'-t',web],{stdio:'ignore'});t.after(()=>php.kill());
  const base=`http://127.0.0.1:${port}`,endpoint=route=>`${base}/api.php?route=${route}`;
  await ready(async()=>(await fetch(base+'/index.php')).ok,php);
  const post=(route,body,cookie)=>fetch(endpoint(route),{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
  assert.match(await (await fetch(base+'/index.php')).text(),/window.TRAVELPILOT_PHP=true/);
  let unauth=await fetch(endpoint('destination-image')+'&destination=Kyoto');assert.equal(unauth.status,401);
  unauth=await post('assistant',{question:'Hello',context:{}});assert.equal(unauth.status,503);
  const credentials={email:'first@example.com',password:'correct password',provider:'unsplash',apiKey:'synthetic-image-key'};
  let response=await post('account/signup',credentials);assert.equal(response.status,200);const cookie=response.headers.get('set-cookie').split(';')[0];
  response=await post('account/signup',credentials);assert.equal(response.status,409);
  const stored=sql("SELECT email,password_hash FROM travelpilot.travelpilot_users").stdout;assert.ok(!stored.includes(credentials.password));assert.ok(!stored.includes(credentials.apiKey));
  response=await fetch(endpoint('workspace'),{headers:{Cookie:cookie}});assert.deepEqual(await response.json(),{revision:0,trip:null,profile:null});
  const trip=JSON.stringify({destination:'Kyoto',start:'2027-01-01',end:'2027-01-02',activities:[],interests:[]}), profile=JSON.stringify({name:'Traveler'});
  response=await post('workspace',{revision:0,trip,profile},cookie);assert.deepEqual(await response.json(),{revision:1});
  response=await post('workspace',{revision:0,trip,profile},cookie);assert.equal(response.status,409);
  response=await fetch(endpoint('workspace'),{headers:{Cookie:cookie}});assert.deepEqual(await response.json(),{revision:1,trip,profile});
  response=await post('account/signup',{...credentials,email:'second@example.com'});assert.equal(response.status,200);const second=response.headers.get('set-cookie').split(';')[0];
  response=await fetch(endpoint('workspace'),{headers:{Cookie:second}});assert.deepEqual(await response.json(),{revision:0,trip:null,profile:null});
  assert.equal((await fetch(endpoint('inventory'),{headers:{Cookie:cookie}})).status,503);
  await t.test('PHP inventory and ops proxy HTTPS using identities from their own sessions', {
    skip:!available('openssl') || spawnSync('php',['-r','exit(extension_loaded("curl") ? 0 : 1);']).status!==0,
  },async fixture=>{
    const key=join(root,'bridge.key');
    const certificate=spawnSync('openssl',['req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=localhost',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',ca],{stdio:'ignore'});
    assert.equal(certificate.status,0);
    const token='bridge-token-only-for-this-test-fixture';
    const now=Date.parse('2027-01-01T00:00:00Z');
    const inventory=createInventory({env:{TRAVELPILOT_INVENTORY_DIR:join(root,'inventory'),TRAVELPILOT_INVENTORY_BRIDGE_TOKEN:token,
      TRAVELPILOT_HOTEL_FEED_URL:'https://supplier.example/quotes'},clock:()=>now,
      fetchImpl:async()=>Response.json({observedAt:new Date(now).toISOString(),offers:[{title:'Fixture stay',amount:150,currency:'USD'}]})});
    const firstCode='PHP-first-fixture-code-000000000000000';
    const ops=createOps({env:{TRAVELPILOT_OPS_REGION:'region-a',TRAVELPILOT_OPS_DIR:join(root,'ops'),TRAVELPILOT_OPS_BRIDGE_TOKEN:token,
      TRAVELPILOT_OPS_MEMBERS:JSON.stringify({[credentials.email]:{role:'reviewer',code:firstCode}})},clock:()=>now});
    const worker=createHttpsServer({key:await readFile(key),cert:await readFile(ca)},async(req,res)=>{
      try {
        const reply=await (req.url.startsWith('/api/ops')?ops:inventory).handle(req,req.url);
        res.writeHead(reply.status,{'Content-Type':'application/json'});res.end(JSON.stringify(reply.body));
      } catch {res.writeHead(500);res.end();}
    });
    await new Promise(ready=>worker.listen(0,'127.0.0.1',ready));
    fixture.after(()=>new Promise(done=>worker.close(done)));
    await writeFile(config,phpConfig+`,'inventory_url'=>'https://127.0.0.1:${worker.address().port}','inventory_token'=>'${token}','inventory_site'=>'fixture','ops_url'=>'https://127.0.0.1:${worker.address().port}','ops_token'=>'${token}'];`);
    assert.equal((await fetch(endpoint('inventory'))).status,401);
    const query={category:'hotel',destination:'Kyoto',start:'2027-02-01',end:'2027-02-02',party:1,currency:'USD'};
    const creation=await post('inventory/create',{query,target:200,intervalHours:1},cookie);
    assert.equal(creation.status,200);
    await inventory.tick();
    const owner=await (await fetch(endpoint('inventory'),{headers:{Cookie:cookie}})).json();
    assert.equal(owner.watches.length,1);
    assert.equal(owner.alerts[0].quote.amount,150);
    const change={id:owner.watches[0].id,revision:owner.watches[0].revision,query:{...query,destination:'Osaka'},target:175,intervalHours:6};
    assert.equal((await post('inventory/update',change,second)).status,404);
    assert.equal((await post('inventory/update',change,cookie)).status,200);
    assert.equal((await post('inventory/update',change,cookie)).status,409);
    const updated=await (await fetch(endpoint('inventory'),{headers:{Cookie:cookie}})).json();
    assert.equal(updated.watches[0].query.destination,'Osaka');
    assert.equal(updated.alerts[0].query.destination,'Kyoto');
    const other=await (await fetch(endpoint('inventory'),{headers:{Cookie:second,'X-TravelPilot-Inventory-Owner':'fixture:1'}})).json();
    assert.deepEqual(other.watches,[]);
    assert.deepEqual(other.alerts,[]);
    assert.equal((await fetch(endpoint('ops'),{headers:{'X-TravelPilot-Ops-Code':firstCode}})).status,401);
    const opsHeaders={'X-TravelPilot-Ops-Code':firstCode};
    const staff=await fetch(endpoint('ops'),{headers:{...opsHeaders,Cookie:cookie}});
    assert.equal(staff.status,200);
    assert.equal((await staff.json()).role,'reviewer');
    assert.equal((await fetch(endpoint('ops'),{headers:{...opsHeaders,Cookie:second,'X-TravelPilot-Ops-Email':credentials.email}})).status,403);
    const gate=await fetch(endpoint('ops/gate'),{method:'POST',headers:{...opsHeaders,Cookie:cookie,'Content-Type':'application/json'},
      body:JSON.stringify({type:'refund',amount:150,currency:'USD',reason:'customer_request'})});
    assert.equal(gate.status,200);
    assert.equal((await gate.json()).item.state,'pending');
  });
  response=await post('account/logout',{},cookie);assert.equal(response.status,200);
  response=await fetch(endpoint('workspace'),{headers:{Cookie:cookie}});assert.equal(response.status,401);
  response=await post('account/login',credentials);assert.equal(response.status,200);
});
