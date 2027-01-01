import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTravelServer } from '../server.js';

async function start(directory, fetchImpl) {
  const server=createTravelServer({env:{TRAVELPILOT_ACCOUNT_DIR:directory},fetchImpl});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,base:`http://127.0.0.1:${server.address().port}`};
}
const post=(base,path,data,cookie)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(data)});

test('signup, login, image search and logout keep the key out of account storage',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'travelpilot-accounts-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const calls=[];
  const mock=async (url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({results:[{urls:{regular:'https://images.unsplash.com/photo-fixture'},user:{name:'Photographer',links:{html:'https://unsplash.com/@photographer'}}}]})};};
  const {server,base}=await start(directory,mock);t.after(()=>new Promise(resolve=>server.close(resolve)));
  const credentials={email:'Traveler@example.com',password:'correct horse battery',apiKey:'test-image-key'};
  let response=await post(base,'/api/account/signup',credentials);
  assert.equal(response.status,200);
  const cookie=response.headers.get('set-cookie').split(';')[0];
  assert.match(response.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
  assert.deepEqual(await response.json(),{email:'traveler@example.com'});
  const file=await readFile(join(directory,(await readdir(directory))[0]),'utf8');
  assert.ok(!file.includes(credentials.password));assert.ok(!file.includes(credentials.apiKey));
  response=await post(base,'/api/account/signup',credentials);assert.equal(response.status,409);
  response=await fetch(base+'/api/destination-image?destination=Kyoto%2C%20Japan',{headers:{Cookie:cookie}});
  assert.equal(response.status,200);const image=await response.json();
  assert.equal(image.image.name,'Photographer');
  assert.equal(new URL(calls[0].url).searchParams.get('query'),'Kyoto, Japan');
  assert.equal(calls[0].options.headers.Authorization,'Client-ID test-image-key');
  assert.ok(!JSON.stringify(image).includes(credentials.apiKey));
  response=await post(base,'/api/account/logout',{},cookie);assert.equal(response.status,200);
  response=await fetch(base+'/api/destination-image?destination=Kyoto',{headers:{Cookie:cookie}});assert.equal(response.status,401);
  response=await post(base,'/api/account/login',{...credentials,password:'incorrect password'});assert.equal(response.status,401);
  response=await post(base,'/api/account/login',credentials);assert.equal(response.status,200);
  const loginCookie=response.headers.get('set-cookie').split(';')[0];
  response=await fetch(base+'/api/account/session',{headers:{Cookie:loginCookie}});assert.deepEqual(await response.json(),{email:'traveler@example.com'});
  const restarted=await start(directory,mock);t.after(()=>new Promise(resolve=>restarted.server.close(resolve)));
  response=await post(restarted.base,'/api/account/login',credentials);assert.equal(response.status,200);
  response=await fetch(restarted.base+'/api/account/session',{headers:{Cookie:loginCookie}});assert.deepEqual(await response.json(),{email:null});
});

test('invalid input and provider errors are handled without leaking keys',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'travelpilot-accounts-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const {server,base}=await start(directory,async()=>({ok:false}));t.after(()=>new Promise(resolve=>server.close(resolve)));
  let response=await post(base,'/api/account/signup',{email:'invalid',password:'short',apiKey:'key'});assert.equal(response.status,400);
  response=await post(base,'/api/account/signup',{email:'test@example.com',password:'long password',apiKey:'private-key'});
  const cookie=response.headers.get('set-cookie').split(';')[0];
  response=await fetch(base+'/api/destination-image?destination=Paris',{headers:{Cookie:cookie}});
  assert.equal(response.status,502);assert.ok(!(await response.text()).includes('private-key'));
});

test('AI provider keys identify destinations before fetching Wikimedia photos',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'travelpilot-ai-images-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const calls=[];
  const mock=async(url,options)=>{
    calls.push({url,options});
    if(url.startsWith('https://en.wikipedia.org/'))return {ok:true,json:async()=>({query:{pages:{1:{title:'Kyoto',thumbnail:{source:'https://upload.wikimedia.org/kyoto.jpg'},pageimage:'Kyoto.jpg',coordinates:[{globe:'earth'}]}}}})};
    if(url.startsWith('https://api.openai.com/'))return {ok:true,json:async()=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'{"title":"Kyoto"}'}]}]})};
    if(url.startsWith('https://api.anthropic.com/'))return {ok:true,json:async()=>({stop_reason:'end_turn',content:[{type:'text',text:'```json\n{"title":"Kyoto"}\n```'}]})};
    return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"title":"Kyoto"}'}]}}]})};
  };
  const {server,base}=await start(directory,mock);t.after(()=>new Promise(resolve=>server.close(resolve)));
  for(const [provider,key,endpoint,header] of [['openai','sk-abcdefghijklmnop1234','https://api.openai.com/','Authorization'],['anthropic','anthropic-test-key-12345','https://api.anthropic.com/','x-api-key'],['gemini','gemini-test-key-123456','https://generativelanguage.googleapis.com/','x-goog-api-key']]) {
    const response=await post(base,'/api/account/signup',{email:provider+'@example.com',password:'long password',provider,apiKey:key});
    assert.equal(response.status,200);const cookie=response.headers.get('set-cookie').split(';')[0];
    const startIndex=calls.length;
    const get=()=>fetch(base+'/api/destination-image?destination=Kyoto%2C%20Japan',{headers:{Cookie:cookie}});
    const imageResponse=await get();assert.equal(imageResponse.status,200);const result=await imageResponse.json();
    assert.equal(result.image.url,'https://upload.wikimedia.org/kyoto.jpg');assert.equal(result.image.title,'Kyoto');assert.ok(!JSON.stringify(result).includes(key));
    assert.ok(calls[startIndex].url.startsWith(endpoint));assert.ok(calls[startIndex].options.headers[header].includes(key));
    assert.equal(new URL(calls[startIndex+1].url).searchParams.get('titles'),'Kyoto');assert.ok(!JSON.stringify(calls[startIndex+1]).includes(key));
    await get();assert.equal(calls.length,startIndex+2,'repeat image requests use the session cache');
  }
});

test('AI image lookup rejects malformed answers and does not send their URLs anywhere',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'travelpilot-ai-bad-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  let calls=0;
  const mock=async()=>{calls++;return {ok:true,json:async()=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'https://example.com/unsafe.jpg'}]}]})};};
  const {server,base}=await start(directory,mock);t.after(()=>new Promise(resolve=>server.close(resolve)));
  let response=await post(base,'/api/account/signup',{email:'test@example.com',password:'long password',provider:'openai',apiKey:'sk-abcdefghijklmnop1234'});
  const cookie=response.headers.get('set-cookie').split(';')[0];
  response=await fetch(base+'/api/destination-image?destination=Paris',{headers:{Cookie:cookie}});
  assert.equal(response.status,502);assert.equal(calls,1);
});
