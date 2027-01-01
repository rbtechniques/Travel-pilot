import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, buildItinerary } from '../planner.js';

test('activity edits and packing list changes persist across a rebuild', async () => {
  const initial=structuredClone(defaultTrip);
  initial.activities=buildItinerary(initial);
  const key=initial.activities[0].key, originalId=initial.activities[0].id;
  const storage=new Map([['travelpilot-trip',JSON.stringify(initial)]]);
  const handlers={};
  const nodes={app:{innerHTML:''},'modal-root':{innerHTML:''},error:{textContent:''}};
  globalThis.localStorage={getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value)};
  globalThis.document={
    querySelector(selector){return ({'#app':nodes.app,'#modal-root':nodes['modal-root'],'.form-error':nodes.error})[selector] || null;},
    addEventListener(type,handler){handlers[type]=handler;}
  };
  globalThis.FormData=class { constructor(form){this.values=form.values;} get(key){return this.values[key] ?? null;} getAll(key){return this.values[key] ?? [];} };
  await import('../app.js');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  click('[data-edit-activity]',{editActivity:key});
  assert.match(nodes['modal-root'].innerHTML,/Edit activity/);
  submit('activity-form',{key,name:'A revised stop',day:'1',time:'13:00',duration:'90',cost:'',area:'New area',backup:'Coffee'});
  let saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.ok(saved.excluded.includes(originalId));
  assert.equal(saved.activities.find(a=>a.key===key).cost,null);
  assert.equal(saved.activities.find(a=>a.key===key).x,undefined);
  submit('packing-form',{item:'Passport'});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.packing[0].name,'Passport');
  handlers.change({target:{matches:selector=>selector==='[data-pack-toggle]',dataset:{packToggle:saved.packing[0].key},checked:true}});
  submit('trip-form',{start:initial.start,end:initial.end,destination:initial.destination,budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.activities.filter(a=>a.key===key).length,1);
  assert.equal(saved.activities.find(a=>a.key===key).name,'A revised stop');
  assert.equal(saved.packing[0].done,true);
  const before=storage.get('travelpilot-trip');
  submit('trip-form',{start:initial.start,end:initial.start,destination:initial.destination,budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  assert.match(nodes.error.textContent,/Move or remove/);
  assert.equal(storage.get('travelpilot-trip'),before);
});
