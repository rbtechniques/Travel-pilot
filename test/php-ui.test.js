import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, buildItinerary } from '../planner.js';

test('PHP cloud controls confirm replacement and preserve local changes on conflicts',async t=>{
  const original={fetch:globalThis.fetch,php:globalThis.TRAVELPILOT_PHP};t.after(()=>{globalThis.fetch=original.fetch;if(original.php===undefined)delete globalThis.TRAVELPILOT_PHP;else globalThis.TRAVELPILOT_PHP=original.php;});
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]), handlers={},app={innerHTML:''},modal={innerHTML:''},error={textContent:''};
  globalThis.TRAVELPILOT_PHP=true;
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  globalThis.document={querySelector:s=>({'#app':app,'#modal-root':modal,'#modal-root .form-error':error}[s]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  let cloud={revision:0,trip:null,profile:null},failConflict=false;
  globalThis.fetch=async(url,options={})=>{
    if(String(url).includes('account%2Fsignup'))return {ok:true,json:async()=>({email:'test@example.com'})};
    if(String(url).includes('route=workspace')) {
      if(options.method==='POST') {const data=JSON.parse(options.body);if(failConflict || data.revision!==cloud.revision)return {ok:false,status:409};cloud={revision:data.revision+1,trip:data.trip,profile:data.profile};return {ok:true,json:async()=>({revision:cloud.revision})};}
      return {ok:true,json:async()=>({...cloud})};
    }
    throw new Error('unexpected request');
  };
  await import('../app.js?php-cloud-ui');
  const click=action=>handlers.click({target:{closest:q=>q==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  const button={disabled:false};await handlers.submit({target:{id:'account-form',values:{mode:'signup',email:'test@example.com',password:'password123',provider:'unsplash',apiKey:'synthetic'},querySelector:()=>button},preventDefault(){}});
  click('account');assert.match(modal.innerHTML,/Save to cloud/);
  await click('cloud-save');assert.match(modal.innerHTML,/replaces the previous cloud copy/i);await click('cloud-confirm');
  assert.equal(cloud.revision,1);assert.equal(JSON.parse(cloud.trip).destination,initial.destination);
  handlers.submit({target:{id:'packing-form',values:{item:'Passport'}},preventDefault(){}});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).packing.length,1);
  await click('cloud-load');assert.match(modal.innerHTML,/Replace this device/);await click('cloud-confirm');
  assert.equal(JSON.parse(store.get('travelpilot-trip')).packing.length,(initial.packing?.length || 0));
  await click('cloud-save');failConflict=true;await click('cloud-confirm');assert.match(error.textContent,/changed elsewhere/);
});
