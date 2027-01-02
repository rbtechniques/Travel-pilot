import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, buildItinerary, previewDelay, conflicts } from '../planner.js';
import { backupText, parseBackup } from '../portability.js';

test('empty workspace shows a trip creation homepage and preserves account profile access', async () => {
  const storage=new Map(),handlers={},app={innerHTML:''},modal={innerHTML:''};
  globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  globalThis.document={
    querySelector(selector){return ({'#app':app,'#modal-root':modal,'.form-error':{textContent:''}})[selector]||null;},
    addEventListener(type,handler){handlers[type]=handler;}
  };
  globalThis.FormData=class{
    constructor(form){this.values=form.values;}
    get(key){return this.values[key]??null;}
    getAll(key){return this.values[key]?[...this.values[key]]:[];}
  };
  await import('../app.js?empty-homepage-test');
  assert.match(app.innerHTML,/Where will your next/);
  assert.match(app.innerHTML,/Boarding city/);
  assert.match(app.innerHTML,/Traveller profile/);
  assert.match(app.innerHTML,/Log in \/ Sign up/);
  assert.doesNotMatch(app.innerHTML,/Nothing planned just yet/);
  handlers.submit({
    target:{id:'homepage-trip-form',values:{boarding:'Toronto, Canada',destination:'Kyoto, Japan'}},
    preventDefault(){}
  });
  assert.match(modal.innerHTML,/Trip details/);
  assert.match(modal.innerHTML,/name="outboundCost"/);
  assert.doesNotMatch(app.innerHTML,/Trip budget/);
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'close-modal'}}:null,classList:{contains:()=>false}}});
  assert.equal(storage.has('travelpilot-trip'),false);
  handlers.submit({
    target:{id:'homepage-trip-form',values:{boarding:'Toronto, Canada',destination:'Kyoto, Japan'}},
    preventDefault(){}
  });
  handlers.submit({
    target:{id:'new-trip-form',values:{start:'2027-06-01',days:'4',budget:'1800',travelers:'2',timeZone:'',outboundMode:'flight',returnMode:'flight',outboundCost:'230',returnCost:'180',interests:[]}},
    preventDefault(){}
  });
  const saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.destination,'Kyoto, Japan');
  assert.equal(saved.boarding,'Toronto, Canada');
  assert.equal(saved.travelCosts.outbound.costUSD,230);
  assert.equal(saved.travelCosts.return.costUSD,180);
  assert.equal(saved.transportCost,410);
  assert.equal(saved.transportUnknown,0);
  assert.equal(saved._workspace,undefined);
  assert.match(app.innerHTML,/Kyoto, Japan/);
  assert.match(app.innerHTML,/class="activity-art" aria-hidden="true"><svg width="32"/);
  assert.match(app.innerHTML,/M3,3A1,1 0 0,0 2,4V8/);
  assert.match(app.innerHTML,/path d="m22 2-/);
  assert.doesNotMatch(app.innerHTML,/images\.unsplash\.com/);
  assert.match(app.innerHTML,/id="traveller-details"/);
  handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action:'manage-travelers'}}:null,classList:{contains:()=>false}}});
  assert.match(modal.innerHTML,/Traveller details/);
  handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action:'add-traveler'}}:null,classList:{contains:()=>false}}});
  assert.match(modal.innerHTML,/Add traveller/);
  handlers.submit({target:{id:'traveler-form',values:{key:'',name:'Alex Morgan',relationship:'Partner',dateOfBirth:'1990-04-12',nationality:'Canadian',email:'alex@example.com',phone:'+1 416 555 0100',notes:'Vegetarian'}},preventDefault(){}});
  const withTraveler=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(withTraveler.travelerDetails.length,1);
  assert.equal(withTraveler.travelerDetails[0].name,'Alex Morgan');
  assert.equal(withTraveler.travelerDetails[0].nationality,'Canadian');
});

test('activity edits and packing list changes persist across a rebuild', async () => {
  const initial=structuredClone(defaultTrip);
  initial.activities=buildItinerary(initial);
  const key=initial.activities[0].key, originalId=initial.activities[0].id;
  const storage=new Map([['travelpilot-trip',JSON.stringify(initial)]]);
  const handlers={};
  const nodes={app:{innerHTML:''},'modal-root':{innerHTML:''},error:{textContent:''},'backup-file':null,'import-status':{innerHTML:'',textContent:''},'activity-form':{values:{day:'0',duration:'60',key:''}},'slot-results':{innerHTML:''},'time-input':{value:''}};
  globalThis.localStorage={getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value)};
  globalThis.document={
    querySelector(selector){return ({'#app':nodes.app,'#modal-root':nodes['modal-root'],'.form-error':nodes.error,'#backup-file':nodes['backup-file'],'#import-status':nodes['import-status'],'#activity-form':nodes['activity-form'],'#slot-results':nodes['slot-results'],'#activity-form [name=time]':nodes['time-input']})[selector] || null;},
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
  const beforeRebuild=structuredClone(saved.activities);
  click('[data-action]',{action:'rebuild-plan'});
  assert.match(nodes['modal-root'].innerHTML,/Review rebuilt itinerary/);
  click('[data-action]',{action:'apply-rebuild'});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.match(nodes.app.innerHTML,/Suggestions rebuilt/);
  assert.equal(saved.activities.find(a=>a.key===key).time,'13:00');
  click('[data-action]',{action:'undo-rebuild'});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.deepEqual(saved.activities,beforeRebuild);
  const before=storage.get('travelpilot-trip');
  submit('trip-form',{start:initial.start,end:initial.start,destination:initial.destination,budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  assert.match(nodes.error.textContent,/Move or remove/);
  assert.equal(storage.get('travelpilot-trip'),before);
  submit('expense-form',{name:'Lunch',amount:'18.50',day:'0'});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.expenses[0].amount,18.5);
  const expenseKey=saved.expenses[0].key;
  assert.match(nodes.app.innerHTML,/Lunch/);
  click('[data-expense-remove]',{expenseRemove:expenseKey});
  assert.equal(JSON.parse(storage.get('travelpilot-trip')).expenses.length,0);
  saved=JSON.parse(storage.get('travelpilot-trip'));
  const target=saved.activities.find(a=>a.day===0 && a.id);
  const changes=previewDelay(saved.activities,target.key,10).changes;
  assert.ok(changes.length);
  const original=storage.get('travelpilot-trip');
  submit('delay-form',{key:target.key,delay:'10'});
  assert.equal(storage.get('travelpilot-trip'),original);
  assert.match(nodes['modal-root'].innerHTML,/PROPOSED CHANGES/);
  click('[data-apply-delay]',{applyDelay:target.key,delay:'10'});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.activities.find(a=>a.key===target.key).time,changes[0].to);
  assert.ok(saved.excluded.includes(target.id));
  submit('trip-form',{start:initial.start,end:initial.end,destination:initial.destination,budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.activities.find(a=>a.key===target.key).time,changes[0].to);
  click('[data-find-slots]',{});
  assert.match(nodes['slot-results'].innerHTML,/data-use-slot/);
  click('[data-use-slot]',{useSlot:'15:00'});
  assert.equal(nodes['time-input'].value,'15:00');
  click('[data-action]',{action:'export-trip'});
  const beforeImport=storage.get('travelpilot-trip');
  const bad={matches:selector=>selector==='#backup-file',files:[{size:5,text:async()=>'{bad'}]};
  nodes['backup-file']=bad;
  await handlers.change({target:bad});
  assert.match(nodes['import-status'].textContent,/not a valid/);
  assert.equal(storage.get('travelpilot-trip'),beforeImport);
  const restored={...initial,destination:'<Lisbon>',packing:[],expenses:[]};
  const good={matches:selector=>selector==='#backup-file',files:[{size:100,text:async()=>backupText(restored)}]};
  nodes['backup-file']=good;
  await handlers.change({target:good});
  assert.match(nodes['import-status'].innerHTML,/&lt;Lisbon&gt;/);
  assert.equal(storage.get('travelpilot-trip'),beforeImport);
  click('[data-action]',{action:'apply-import'});
  assert.equal(JSON.parse(storage.get('travelpilot-trip')).destination,'<Lisbon>');
  saved=JSON.parse(storage.get('travelpilot-trip'));
  const linked=saved.activities.find(a=>a.day===0);
  const linkedId=linked.id;
  submit('booking-form',{key:'',name:'Museum reservation',kind:'activity',status:'cancelled',day:'0',time:'10:00',reference:'ABC',notes:'Call ahead',activityKey:linked.key});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.bookings[0].status,'cancelled');
  assert.equal(saved.activities.find(a=>a.key===linked.key).custom,true);
  assert.ok(saved.excluded.includes(linkedId));
  assert.match(nodes.app.innerHTML,/Booking cancelled/);
  assert.match(nodes.app.innerHTML,/Review activity/);
  const bookingKey=saved.bookings[0].key;
  submit('trip-form',{start:'2027-05-11',end:initial.end,destination:'<Lisbon>',budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  saved=JSON.parse(storage.get('travelpilot-trip'));
  assert.equal(saved.bookings[0].day,1);
  assert.equal(saved.activities.find(a=>a.key===linked.key).day,1);
  assert.equal(conflicts(saved.activities).filter(pair=>pair.some(a=>a.key===linked.key)).length,0);
  const beforeShorten=storage.get('travelpilot-trip');
  submit('trip-form',{start:'2027-05-11',end:'2027-05-11',destination:'<Lisbon>',budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  assert.equal(storage.get('travelpilot-trip'),beforeShorten);
  assert.match(nodes.error.textContent,/bookings/);
  click('[data-booking-resolve]',{bookingResolve:bookingKey});
  assert.equal(JSON.parse(storage.get('travelpilot-trip')).bookings[0].status,'resolved');
  click('[data-booking-edit]',{bookingEdit:bookingKey});
  assert.match(nodes['modal-root'].innerHTML,/Edit booking/);
  click('[data-booking-remove]',{bookingRemove:bookingKey});
  assert.equal(JSON.parse(storage.get('travelpilot-trip')).bookings.length,0);
  const beforeZone=storage.get('travelpilot-trip');
  const zoneForm={start:'2027-05-11',end:initial.end,destination:'<Lisbon>',budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests,timeZone:'Invalid/Zone'};
  submit('trip-form',zoneForm);
  assert.match(nodes.error.textContent,/valid timezone/);
  assert.equal(storage.get('travelpilot-trip'),beforeZone);
  submit('trip-form',{...zoneForm,timeZone:'Asia/Tokyo'});
  assert.equal(JSON.parse(storage.get('travelpilot-trip')).timeZone,'Asia/Tokyo');
  assert.match(nodes.app.innerHTML,/Asia\/Tokyo/);
});

test('AI chat uses the Profile key and falls back with a provider error', async t => {
  const app={innerHTML:''}, card={innerHTML:'',querySelector:()=>null}, modal={innerHTML:''};
  const handlers={};
  const requests=[];
  const originalFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=originalFetch;});
  globalThis.localStorage={getItem:()=>null,setItem:()=>assert.fail('Chat must not save its credentials or history')};
  globalThis.document={
    querySelector:selector=>({'#app':app,'#modal-root':modal,'.assistant-card':card}[selector] || null),
    addEventListener:(type,handler)=>{handlers[type]=handler;},
  };
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  globalThis.fetch=async (url,options)=>{
    requests.push({url,options});
    return requests.length===1 ? Response.json({answer:'<b>Take a walk</b>'}) : Response.json({error:'provider_key_rejected'},{status:502});
  };
  await import('../app.js?assistant-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  await submit('chat-form',{question:'What is planned for this day?'});
  assert.equal(requests.length,0);
  assert.match(card.innerHTML,/Local assistant/);
  const click=action=>handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  click('enable-ai');
  assert.match(modal.innerHTML,/Your profile/);
  submit('profile-key-form',{provider:'openai',apiKey:'sk-fixture_openai_key_123456789'});
  assert.match(card.innerHTML,/OpenAI mode/);
  await submit('chat-form',{question:'What else can I walk to?'});
  assert.equal(requests[0].url,'/api/assistant');
  assert.equal(requests[0].options.headers['X-OpenAI-API-Key'],'sk-fixture_openai_key_123456789');
  assert.equal(JSON.parse(requests[0].options.body).context.destination,'Lisbon, Portugal');
  assert.match(card.innerHTML,/OpenAI/);
  assert.match(card.innerHTML,/&lt;b&gt;Take a walk&lt;\/b&gt;/);
  await submit('chat-form',{question:'Give me a recommendation for dinner'});
  assert.match(card.innerHTML,/OpenAI rejected the API key.*Local answer/);
  assert.match(card.innerHTML,/I can help with your daily schedule/);
  assert.match(card.innerHTML,/OpenAI mode/);
});

test('AI activation uses the profile provider automatically and opens Profile when no key is set',async t=>{
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const app={innerHTML:''},modal={innerHTML:''},card={innerHTML:'',querySelector:()=>null},handlers={};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?profile-provider-default-test');
  const click=action=>handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  click('enable-ai');
  assert.match(modal.innerHTML,/Your profile/);
  assert.match(modal.innerHTML,/id="profile-key-form"/);
  assert.doesNotMatch(modal.innerHTML,/Use AI for this trip|TravelPilot AI access code/);
  submit('profile-key-form',{provider:'gemini',apiKey:'fixture-gemini-key-123456',model:''});
  assert.match(card.innerHTML,/Gemini mode/);
  assert.equal(modal.innerHTML,'');
  click('local-assistant');
  click('enable-ai');
  assert.match(card.innerHTML,/Gemini mode/);
  assert.equal(modal.innerHTML,'');
});

test('AI itinerary ideas require review and reject a stale trip snapshot',async t=>{
  const list={scrollTop:0},dialog={scrollTop:0},choice={focus(){this.focused=true;}},app={innerHTML:''},modal={_html:'',get innerHTML(){return this._html;},set innerHTML(value){this._html=value;list.scrollTop=0;dialog.scrollTop=0;}},card={innerHTML:'',querySelector:()=>null};
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.activities.push({key:'existing-noon',custom:true,name:'Existing lunch',day:0,time:'12:30',duration:60,cost:0,area:'Baixa'});initial.bookings=[{key:'booked',name:'Train',kind:'transport',status:'confirmed',day:0,time:'',reference:'PRIVATE',notes:'',activityKey:''}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]), handlers={};
  const originalFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=originalFetch;});
  globalThis.localStorage={getItem:key=>store.get(key) ?? null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>{
    if(selector==='#plan-progress')return modal.innerHTML.includes('id="plan-progress"')?{}:null;
    return ({'#app':app,'#modal-root':modal,'.assistant-card':card,'#modal-root .ai-ideas-list':list,'#modal-root .modal':dialog,'[data-ai-choice="0"]':choice}[selector] || null);
  },addEventListener:(type,handler)=>{handlers[type]=handler;}};
  const idea={date:'2027-05-12',time:'10:00',durationMinutes:60,estimatedCostUSD:50,name:'<Gallery>',area:'Baixa',description:'Art',backup:'Cafe'};
  globalThis.fetch=async()=>Response.json({proposal:{summary:'Ideas',activities:[idea,{...idea,name:'Walk',time:'12:30',estimatedCostUSD:null}]}});
  await import('../app.js?proposal-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  submit('ai-form',{accessCode:'fixture-access-code'});
  await submit('ideas-form',{preferences:'Art'});
  assert.deepEqual(JSON.parse(store.get('travelpilot-trip')),initial);
  assert.match(modal.innerHTML,/&lt;Gallery&gt;/);
  assert.doesNotMatch(modal.innerHTML,/data-ai-choice="\d+" checked/);
  list.scrollTop=120;dialog.scrollTop=40;
  await handlers.change({target:{matches:selector=>selector==='[data-ai-choice]',dataset:{aiChoice:'0'},checked:false,closest:selector=>selector==='.modal'?dialog:list}});
  assert.equal(list.scrollTop,120);assert.equal(dialog.scrollTop,40);assert.equal(choice.focused,true);
  await handlers.change({target:{matches:selector=>selector==='[data-ai-choice]',dataset:{aiChoice:'1'},checked:true,closest:selector=>selector==='.modal'?dialog:list}});
  assert.match(modal.innerHTML,/Timing conflict/);
  click('[data-action]',{action:'apply-ai-ideas'});
  let saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.activities.filter(a=>a.name==='Walk').length,1);
  assert.equal(saved.activities.filter(a=>a.name==='<Gallery>').length,0);
  assert.equal(saved.activities.find(a=>a.name==='Walk').custom,true);
  assert.deepEqual(saved.bookings,initial.bookings);
  assert.ok(initial.activities.every(a=>saved.activities.some(b=>b.key===a.key && b.time===a.time)));
  await submit('ideas-form',{preferences:''});
  const externallyChanged={...saved,destination:'Another trip'};
  store.set('travelpilot-trip',JSON.stringify(externallyChanged));
  click('[data-action]',{action:'apply-ai-ideas'});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).destination,'Another trip');
  assert.match(modal.innerHTML,/Trip changed/);
  let complete;
  globalThis.fetch=()=>new Promise(resolve=>{complete=resolve;});
  const pending=submit('ideas-form',{preferences:''});
  click('[data-action]',{action:'close-modal'});
  complete(Response.json({proposal:{summary:'Late',activities:[idea]}}));
  await pending;
  assert.equal(modal.innerHTML,'');
  assert.equal(JSON.parse(store.get('travelpilot-trip')).destination,'Another trip');
  globalThis.fetch=async()=>Response.json({error:'provider_model_unavailable'},{status:502});
  await submit('ideas-form',{preferences:''});
  assert.match(modal.innerHTML,/OpenAI could not find or access the model/);
  assert.match(modal.innerHTML,/data-action="profile">AI settings/);
  globalThis.fetch=async()=>new Response('Not found',{status:404});
  await submit('ideas-form',{preferences:''});
  assert.match(modal.innerHTML,/Open the app through the TravelPilot server/);
});

test('creating a trip with AI enabled automatically drafts and reviews a day-by-day plan',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[];initial.packing=[];initial.expenses=[];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},handlers={};
  const originalFetch=globalThis.fetch,originalWindow=globalThis.window;
  t.after(()=>{globalThis.fetch=originalFetch;globalThis.window=originalWindow;});
  globalThis.window=undefined;
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){const value=this.values[key];return Array.isArray(value)?value:value===null?[]:[value];}};
  globalThis.document={querySelector:selector=>{
    if(selector==='#plan-progress')return modal.innerHTML.includes('id="plan-progress"')?{}:null;
    return {'#app':app,'#modal-root':modal}[selector]||null;
  },addEventListener:(type,handler)=>{handlers[type]=handler;}};
  const ideas={summary:'A balanced starter plan',activities:[
    {date:'2027-06-01',time:'10:00',durationMinutes:90,estimatedCostUSD:40,name:'City museum',area:'Old town',description:'Explore local culture.',backup:'Walk the historic streets.',category:'Culture'},
    {date:'2027-06-02',time:'12:00',durationMinutes:60,estimatedCostUSD:50,name:'Local food market',area:'City center',description:'Try regional dishes.',backup:'Visit a nearby cafe.',category:'Food & drink'},
  ]};
  let request;
  globalThis.fetch=async(url,options)=>{request={url,body:JSON.parse(options.body)};return Response.json({proposal:ideas,travelCosts:{outboundUSD:2,returnUSD:35}});};
  await import('../app.js?automatic-trip-draft-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  submit('ai-form',{accessCode:'fixture-access-code'});
  submit('new-trip-form',{boarding:'Toronto, Canada',destination:'Kyoto, Japan'});
  assert.doesNotMatch(modal.innerHTML,/value="train"|value="bus"/);
  submit('new-trip-form',{start:'2027-06-01',days:'3',budget:'100',travelers:'2',timeZone:'Asia/Tokyo',outboundMode:'flight',returnMode:'flight',interests:['Culture','Food & drink']});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(request.body.mode,'trip-setup');
  assert.deepEqual(request.body.travelModes,{outbound:'flight',return:'flight'});
  assert.deepEqual(request.body.context.tripDates,['2027-06-01','2027-06-03']);
  assert.equal(request.body.context.travelers,2);
  assert.equal(request.body.context.budgetUSD,100);
  assert.match(modal.innerHTML,/Review suggestions/);
  assert.match(modal.innerHTML,/class="modal ai-ideas-modal"/);
  assert.match(modal.innerHTML,/Day 1/);
  assert.match(modal.innerHTML,/Day 2/);
  assert.match(modal.innerHTML,/AI estimate/);
  assert.match(modal.innerHTML,/Estimates only; confirm details before booking/);
  assert.match(modal.innerHTML,/Estimated trip total <strong>\$40<\/strong>/);
  assert.match(modal.innerHTML,/Outbound · flight<\/span><strong>\$5<\/strong>/);
  assert.match(modal.innerHTML,/Outbound · flight/);
  assert.match(modal.innerHTML,/Return · flight/);
  assert.match(modal.innerHTML,/Trip budget <strong>\$100<\/strong>/);
  assert.match(modal.innerHTML,/Suggestions/);
  assert.match(modal.innerHTML,/class="ai-idea-image" aria-hidden="true"><svg/);
  assert.match(modal.innerHTML,/path d="m22 2-/);
  assert.match(modal.innerHTML,/M3,3A1,1 0 0,0 2,4V8/);
  assert.doesNotMatch(modal.innerHTML,/data-ai-image|Photo credits|Photo:/);
  assert.doesNotMatch(modal.innerHTML,/data-ai-choice="\d+" checked/);
  await handlers.change({target:{matches:selector=>selector==='[data-ai-choice]',dataset:{aiChoice:'0'},checked:true,closest:()=>null}});
  assert.match(modal.innerHTML,/Estimated trip total <strong>\$80<\/strong>/);
  assert.match(modal.innerHTML,/aria-valuenow="80"/);
  await handlers.change({target:{matches:selector=>selector==='[data-ai-choice]',dataset:{aiChoice:'1'},checked:true,closest:()=>null}});
  assert.match(modal.innerHTML,/Estimated trip total <strong>\$130<\/strong>/);
  assert.match(modal.innerHTML,/class="ai-budget-track is-over"/);
  assert.match(modal.innerHTML,/aria-valuenow="100"/);
  assert.match(modal.innerHTML,/class="ai-budget-remaining is-over">Budget overloaded/);
  assert.ok(JSON.parse(store.get('travelpilot-trip')).activities.length>0);
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'apply-ai-ideas'}}:null,classList:{contains:()=>false}}});
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.deepEqual(saved.activities.map(item=>item.name),['City museum','Local food market']);
  assert.deepEqual(saved.activities.map(item=>item.category),['Culture','Food & drink']);
  assert.equal(saved.activities.reduce((sum,item)=>sum+(item.cost||0),0),90);
  assert.equal(saved.transportCost,40);
  assert.equal(saved.travelCosts.outbound.costUSD,5);
});

test('closing trip setup suggestions keeps fare estimation running in the background',async t=>{
  const store=new Map(),app={innerHTML:''},modal={innerHTML:'',addEventListener:(type,handler)=>{modalHandlers[type]=handler;}},status={textContent:''},handlers={},modalHandlers={};
  const original={fetch:globalThis.fetch,document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData,window:globalThis.window};
  t.after(()=>Object.assign(globalThis,original));
  globalThis.window=undefined;
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){const value=this.values[key];return Array.isArray(value)?value:value===null?[]:[value];}};
  globalThis.document={querySelector:selector=>{
    if(selector==='#plan-progress')return modal.innerHTML.includes('id="plan-progress"')?{}:null;
    return {'#app':app,'#modal-root':modal,'#app-announcement':status}[selector]||null;
  },addEventListener:(type,handler)=>{handlers[type]=handler;}};
  let finishRequest;
  globalThis.fetch=()=>new Promise(resolve=>{finishRequest=resolve;});
  await import('../app.js?trip-setup-background-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  submit('ai-form',{accessCode:'fixture-access-code'});
  submit('new-trip-form',{boarding:'Toronto, Canada',destination:'Kyoto, Japan'});
  submit('new-trip-form',{start:'2027-06-01',days:'3',budget:'1000',travelers:'1',timeZone:'Asia/Tokyo',outboundMode:'flight',returnMode:'flight',interests:[]});
  assert.match(modal.innerHTML,/up to two minutes/);
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'close-modal'}}:null,classList:{contains:()=>false}}});
  assert.equal(modal.innerHTML,'');
  finishRequest(Response.json({proposal:{summary:'A starter plan',activities:[{date:'2027-06-01',time:'10:00',durationMinutes:60,estimatedCostUSD:15,name:'City museum',area:'Center',description:'Visit the museum.',backup:'Walk nearby',category:'Culture'}]},travelCosts:{outboundUSD:120,returnUSD:140}}));
  await new Promise(resolve=>setImmediate(resolve));
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.travelCosts.outbound.costUSD,120);
  assert.equal(saved.travelCosts.return.costUSD,140);
  assert.equal(saved.transportCost,260);
  assert.equal(saved.transportUnknown,0);
  assert.match(status.textContent,/Travel estimates updated/);
  assert.equal(modal.innerHTML,'');
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'ai-ideas'}}:null,classList:{contains:()=>false}}});
  assert.match(modal.innerHTML,/Review suggestions/);
});

test('a failed automatic draft offers starter-plan fallback and retries the same request',async t=>{
  const store=new Map(),app={innerHTML:''},modal={innerHTML:'',addEventListener:(type,handler)=>{modalHandlers[type]=handler;}},card={innerHTML:'',querySelector:()=>null},handlers={},modalHandlers={},requests=[];
  const original={fetch:globalThis.fetch,document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){const value=this.values[key];return Array.isArray(value)?value:value===null?[]:[value];}};
  globalThis.document={activeElement:null,querySelector:selector=>{
    if(selector==='#plan-progress')return modal.innerHTML.includes('id="plan-progress"')?{}:null;
    return {'#app':app,'#modal-root':modal,'.assistant-card':card}[selector]||null;
  },addEventListener:(type,handler)=>{handlers[type]=handler;}};
  let finishFirst;
  globalThis.fetch=(url,options)=>{
    requests.push({url,body:JSON.parse(options.body)});
    return requests.length===1?new Promise(resolve=>{finishFirst=resolve;}):Promise.resolve(Response.json({error:'ai_unavailable'},{status:502}));
  };
  await import('../app.js?automatic-draft-fallback-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  submit('new-trip-form',{boarding:'Delhi, India',destination:'Amritsar, Punjab, India'});
  assert.match(modal.innerHTML,/value="train"/);
  assert.match(modal.innerHTML,/value="bus"/);
  submit('new-trip-form',{start:'2027-01-02',days:'4',budget:'1500',travelers:'1',timeZone:'',outboundMode:'train',returnMode:'bus',interests:[]});
  assert.match(modal.innerHTML,/Your profile/);
  submit('profile-key-form',{provider:'gemini',apiKey:'fixture-gemini-key-123456'});
  assert.match(modal.innerHTML,/Loading recommendations for each day/);
  finishFirst(Response.json({error:'ai_unavailable'},{status:502}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,1);
  assert.match(modal.innerHTML,/Recommendations unavailable/);
  assert.match(modal.innerHTML,/Go with starter plan/);
  assert.match(modal.innerHTML,/Try again/);
  assert.equal((modal.innerHTML.match(/class="button /g)||[]).length,2);
  const clickAction=action=>modalHandlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action}}:null}});
  clickAction('retry-ai-draft');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,2);
  assert.equal(requests[0].body.mode,'trip-setup');
  assert.deepEqual(requests[1].body,requests[0].body);
  clickAction('keep-starter-plan');
  assert.equal(modal.innerHTML,'');
  assert.ok(JSON.parse(store.get('travelpilot-trip')).activities.length>0);
});

test('AI replacement reviews independent options and preserves linked booking records',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const target=initial.activities[0], originalId=target.id;target.custom=true;target.id=null;initial.excluded=[originalId];
  initial.bookings=[{key:'booking',name:'Tickets',kind:'activity',status:'cancelled',day:target.day,time:'',reference:'PRIVATE',notes:'PRIVATE-NOTE',activityKey:target.key}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]), app={innerHTML:''}, modal={innerHTML:''}, card={innerHTML:'',querySelector:()=>null},handlers={},requests=[];
  const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>selector==='#plan-progress'?(modal.innerHTML.includes('id="plan-progress"')?{}:null):({'#app':app,'#modal-root':modal,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  const idea={date:initial.start,time:target.time,durationMinutes:60,estimatedCostUSD:10,name:'New gallery',area:'Baixa',description:'Art',backup:'Cafe'};
  globalThis.fetch=async(url,options)=>{requests.push(JSON.parse(options.body));return Response.json({proposal:{summary:'Alternatives',activities:[idea,{...idea,name:'Garden',estimatedCostUSD:null}]}});};
  await import('../app.js?alternative-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  submit('ai-form',{accessCode:'fixture-access-code'});
  click('[data-ai-alternatives]',{aiAlternatives:target.key});
  assert.match(modal.innerHTML,/Find AI alternatives/);
  await submit('ideas-form',{preferences:'Indoors',targetKey:target.key});
  assert.equal(requests[0].mode,'alternatives');
  assert.equal(requests[0].target.name,target.name);
  assert.ok(!requests[0].context.activities.some(a=>a.name===target.name));
  assert.doesNotMatch(JSON.stringify(requests[0]),/PRIVATE/);
  assert.deepEqual(JSON.parse(store.get('travelpilot-trip')),initial);
  assert.match(modal.innerHTML,/linked booking/);
  assert.match(modal.innerHTML,/type="radio"/);
  await handlers.change({target:{matches:selector=>selector==='[data-ai-choice]',dataset:{aiChoice:'1'},checked:true}});
  click('[data-action]',{action:'apply-ai-ideas'});
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.ok(!saved.activities.some(a=>a.key===target.key));
  assert.equal(saved.activities.filter(a=>a.name==='Garden').length,1);
  assert.ok(!saved.activities.some(a=>a.name==='New gallery'));
  assert.deepEqual(saved.bookings,initial.bookings);
  assert.ok(saved.excluded.includes(originalId));
});

test('saved backup does not inherit the unavailable venue details',async()=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[];
  const target=initial.activities.find(a=>a.backup && a.x!==undefined);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},handlers={};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?backup-test');
  handlers.click({target:{closest:query=>query==='[data-replace]'?{dataset:{replace:target.key}}:null,classList:{contains:()=>false}}});
  const saved=JSON.parse(store.get('travelpilot-trip')),backup=saved.activities.find(a=>a.name===target.backup);
  assert.equal(backup.time,target.time);
  assert.equal(backup.area,'Confirm location');
  assert.equal(backup.cost,null);
  assert.equal(backup.x,undefined);
  assert.equal(backup.open,undefined);
});

test('weather requires a location choice, shows trip-day alerts, and clears on destination change',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[];initial.packing=[];initial.expenses=[];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},card={innerHTML:'',querySelector:()=>null},panel={innerHTML:''},alert={innerHTML:''},handlers={},requests=[];
  const oldFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=oldFetch;});
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.assistant-card':card,'#weather-panel':panel,'#weather-day-alert':alert}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.fetch=async(url,options)=>{
    requests.push({url:String(url),options});
    if(String(url).includes('geocoding-api'))return Response.json({results:[{name:'Lisbon',admin1:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timezone:'Europe/Lisbon'}]});
    if(String(url).includes('api.open-meteo.com'))return Response.json({timezone:'Europe/Lisbon',daily:{time:[initial.start],weather_code:[95],temperature_2m_max:[20],temperature_2m_min:[12],precipitation_probability_max:[80],precipitation_sum:[5],wind_speed_10m_max:[45]}});
    if(url==='/api/assistant')return Response.json({answer:'Rain is likely.'});
    throw new Error('Unexpected URL');
  };
  await import('../app.js?weather-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  assert.equal(requests.length,0);
  await submit('weather-form',{place:'Lisbon'});
  assert.equal(requests.length,1);
  assert.match(panel.innerHTML,/Lisbon, Lisbon, Portugal/);
  click('[data-weather-select]',{weatherSelect:'0'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(requests.length,2);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).weatherLocation.name,'Lisbon');
  assert.match(panel.innerHTML,/Thunderstorms/);
  assert.match(alert.innerHTML,/Review outdoor plans/);
  submit('ai-form',{accessCode:'fixture-access-code'});
  await submit('chat-form',{question:'What is the forecast?'});
  const context=JSON.parse(requests[2].options.body).context;
  assert.equal(context.weatherForecast.days[0].code,95);
  assert.equal(context.weatherForecast.location,'Lisbon, Lisbon, Portugal');
  const changed={start:initial.start,end:initial.end,destination:'Tokyo, Japan',timeZone:'Asia/Tokyo',budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests};
  submit('trip-form',changed);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).weatherLocation,null);
  assert.doesNotMatch(app.innerHTML,/Thunderstorms forecast/);
});

test('late forecast results are ignored after the trip destination changes',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[];initial.expenses=[];initial.packing=[];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},panel={innerHTML:''},alert={innerHTML:''},handlers={};
  const oldFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=oldFetch;});
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#weather-panel':panel,'#weather-day-alert':alert}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  let finish;
  globalThis.fetch=async url=>String(url).includes('geocoding-api')?Response.json({results:[{name:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timezone:'Europe/Lisbon'}]}):new Promise(resolve=>{finish=resolve;});
  await import('../app.js?weather-race-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  await submit('weather-form',{place:'Lisbon'});
  handlers.click({target:{closest:query=>query==='[data-weather-select]'?{dataset:{weatherSelect:'0'}}:null,classList:{contains:()=>false}}});
  assert.ok(finish);
  submit('trip-form',{start:initial.start,end:initial.end,destination:'Kyoto, Japan',timeZone:'Asia/Tokyo',budget:'1500',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145',transport:initial.transport,transportCost:'240',interests:initial.interests});
  finish(Response.json({timezone:'Europe/Lisbon',daily:{time:[initial.start],weather_code:[95],temperature_2m_max:[20],temperature_2m_min:[12],precipitation_probability_max:[80],precipitation_sum:[5],wind_speed_10m_max:[45]}}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(JSON.parse(store.get('travelpilot-trip')).weatherLocation,null);
  assert.doesNotMatch(app.innerHTML,/Thunderstorms forecast/);
  assert.doesNotMatch(alert.innerHTML,/Thunderstorms forecast/);
});

test('multiple trips retain data, isolate chat, and reject stale writes',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[{key:'booking',name:'Tickets',kind:'activity',status:'confirmed',day:0,time:'',reference:'PRIVATE',notes:'',activityKey:''}];initial.packing=[{key:'pack',name:'Passport',done:true}];initial.expenses=[];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},card={innerHTML:'',querySelector:()=>null},handlers={};
  const originalFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=originalFetch;});
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  let complete, sent;globalThis.fetch=(url,options)=>{sent=JSON.parse(options.body);return new Promise(resolve=>{complete=resolve;});};
  await import('../app.js?multiple-trip-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-action]',{action:'manage-trips'});
  assert.match(modal.innerHTML,/Lisbon/);
  click('[data-action]',{action:'new-trip'});
  submit('new-trip-form',{boarding:'Toronto, Canada',destination:'Kyoto, Japan'});
  submit('new-trip-form',{start:'2027-06-01',days:'3',budget:'1000',travelers:'2',timeZone:'Asia/Tokyo',outboundMode:'flight',returnMode:'flight',interests:['Culture']});
  let saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,'Kyoto, Japan');
  assert.equal(saved._workspace.others[0].trip.bookings[0].reference,'PRIVATE');
  assert.equal(saved._workspace.others[0].trip.packing[0].name,'Passport');
  assert.equal(saved.bookings.length,0);
  const oldId=saved._workspace.others[0].id,newId=saved._workspace.activeId;
  submit('ai-form',{accessCode:'fixture-access-code'});
  const pending=submit('chat-form',{question:'What is next?'});
  assert.equal(sent.context.destination,'Kyoto, Japan');
  assert.doesNotMatch(JSON.stringify(sent.context),/PRIVATE|Passport|Lisbon, Portugal/);
  click('[data-trip-select]',{tripSelect:oldId});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,initial.destination);
  assert.equal(saved._workspace.others[0].id,newId);
  complete(Response.json({answer:'This belongs to another trip.'}));
  await pending;
  assert.doesNotMatch(app.innerHTML,/This belongs to another trip/);
  assert.match(app.innerHTML,/Local mode/);
  submit('packing-form',{item:'Camera'});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.ok(saved.packing.some(item=>item.name==='Camera'));
  click('[data-trip-select]',{tripSelect:newId});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,'Kyoto, Japan');
  assert.ok(saved._workspace.others[0].trip.packing.some(item=>item.name==='Camera'));
  const external={...saved,destination:'Changed in another tab'};store.set('travelpilot-trip',JSON.stringify(external));
  submit('packing-form',{item:'Not saved'});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).destination,'Changed in another tab');
  assert.match(modal.innerHTML,/another tab/);
});

test('deleting a trip keeps the remaining trip intact',async()=>{
  const a=structuredClone(defaultTrip);a.activities=buildItinerary(a);a.bookings=[];a.packing=[];a.expenses=[];
  const b={...structuredClone(a),destination:'Kyoto, Japan'};
  const initial={...a,_workspace:{version:1,activeId:'a',others:[{id:'b',trip:b}]}},store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},handlers={};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?delete-trip-test');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-action]',{action:'manage-trips'});
  assert.match(modal.innerHTML,/data-trip-delete="a"[^>]*aria-label="Delete Lisbon, Portugal"/);
  assert.match(modal.innerHTML,/data-trip-delete="b"[^>]*aria-label="Delete Kyoto, Japan"/);
  click('[data-trip-delete]',{tripDelete:'a'});
  assert.match(modal.innerHTML,/Delete trip/);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).destination,a.destination);
  click('[data-confirm-trip-delete]',{confirmTripDelete:'a'});
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,b.destination);
  assert.equal(saved._workspace.others.length,0);
  assert.equal(saved._workspace.activeId,'b');
});

test('selecting and deleting multiple trips preserves unselected trips and confirms first',async()=>{
  const a=structuredClone(defaultTrip);a.activities=buildItinerary(a);a.bookings=[];a.packing=[];a.expenses=[];
  const b={...structuredClone(a),destination:'Kyoto, Japan'},c={...structuredClone(a),destination:'Lisbon, Portugal'},d={...structuredClone(a),destination:'Reykjavik, Iceland'};
  const initial={...a,_workspace:{version:1,activeId:'a',others:[{id:'b',trip:b},{id:'c',trip:c},{id:'d',trip:d}]}};
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:'',addEventListener(type,handler){if(type==='click')this.clickHandler=handler;}},handlers={};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?multi-trip-delete-test');
  const target=(selector,dataset={})=>({closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}});
  const clickDocument=(selector,dataset)=>handlers.click({target:target(selector,dataset)});
  const clickModal=(selector,dataset)=>modal.clickHandler({target:target(selector,dataset)});
  clickDocument('[data-action]',{action:'manage-trips'});
  assert.match(modal.innerHTML,/Select multiple trips/);
  clickModal('[data-action]',{action:'start-trip-selection'});
  assert.match(modal.innerHTML,/type="checkbox"[^>]+data-trip-multi-select="a"/);
  assert.match(modal.innerHTML,/disabled title="Summary is not available yet">Summary/);
  clickModal('[data-trip-multi-select]',{tripMultiSelect:'a'});
  clickModal('[data-trip-multi-select]',{tripMultiSelect:'b'});
  assert.match(modal.innerHTML,/Delete trips \(2\)/);
  clickModal('[data-action]',{action:'delete-selected-trips'});
  assert.match(modal.innerHTML,/Delete 2 selected trips/);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).destination,a.destination);
  clickModal('[data-action]',{action:'cancel-selected-trip-delete'});
  assert.match(modal.innerHTML,/data-trip-multi-select="a"[^>]+checked/);
  clickModal('[data-action]',{action:'delete-selected-trips'});
  clickModal('[data-confirm-selected-trip-delete]');
  let saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,c.destination);
  assert.equal(saved._workspace.activeId,'c');
  assert.deepEqual(saved._workspace.others.map(entry=>entry.id),['d']);
  clickModal('[data-action]',{action:'start-trip-selection'});
  clickModal('[data-trip-multi-select]',{tripMultiSelect:'c'});
  clickModal('[data-trip-multi-select]',{tripMultiSelect:'d'});
  assert.match(modal.innerHTML,/Delete trips \(2\)/);
  clickModal('[data-action]',{action:'delete-selected-trips'});
  clickModal('[data-confirm-selected-trip-delete]');
  assert.equal(store.get('travelpilot-trip'),null);
  assert.match(app.innerHTML,/Where will your next/);
});

test('restoring a backup replaces only the selected trip',async()=>{
  const a=structuredClone(defaultTrip);a.activities=buildItinerary(a);a.bookings=[];a.packing=[];a.expenses=[];
  const b={...structuredClone(a),destination:'Kyoto, Japan'},initial={...a,_workspace:{version:1,activeId:'a',others:[{id:'b',trip:b}]}};
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},status={innerHTML:'',textContent:''},handlers={};let input=null;
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#backup-file':input,'#import-status':status}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?workspace-import-test');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-action]',{action:'export-trip'});
  input={matches:selector=>selector==='#backup-file',files:[{size:100,text:async()=>backupText({...a,destination:'Rome, Italy'})}]};
  await handlers.change({target:input});
  click('[data-action]',{action:'apply-import'});
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.destination,'Rome, Italy');
  assert.deepEqual(saved._workspace.others,[{id:'b',trip:b}]);
  assert.equal(saved._workspace.activeId,'a');
});

test('a failed new-trip save leaves the existing trip intact',async()=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.bookings=[];initial.packing=[];initial.expenses=[];
  const original=JSON.stringify(initial),app={innerHTML:''},modal={innerHTML:''},handlers={};
  globalThis.localStorage={getItem:()=>original,setItem:()=>{throw new Error('quota');}};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?workspace-quota-test');
  handlers.submit({target:{id:'new-trip-form',values:{boarding:'Delhi, India',destination:'Kyoto, Japan'}},preventDefault(){}});
  handlers.submit({target:{id:'new-trip-form',values:{start:'2027-06-01',days:'3',budget:'1000',travelers:'2',timeZone:'Asia/Tokyo',outboundMode:'flight',returnMode:'flight',interests:[]}},preventDefault(){}});
  assert.equal(globalThis.localStorage.getItem('travelpilot-trip'),original);
  assert.match(modal.innerHTML,/could not be saved/);
});

test('shared expenses, participant edits, and reimbursements persist without double counting',async()=>{
  const initial={...structuredClone(defaultTrip),expenses:[{key:'dinner',name:'Dinner',amount:45,day:0}]};
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},error={textContent:''},handlers={};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.form-error':error}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?group-expenses-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const saved=()=>JSON.parse(store.get('travelpilot-trip'));
  click('[data-action]',{action:'group-expenses'});
  assert.match(modal.innerHTML,/No travelers added/);
  submit('group-member-form',{name:'Nora'});
  submit('group-member-form',{name:'<Sam>'});
  const [nora,sam]=saved().groupMembers;
  click('[data-expense-edit]',{expenseEdit:'dinner'});
  assert.match(modal.innerHTML,/&lt;Sam&gt;/);
  submit('expense-form',{key:'dinner',name:'Dinner',amount:'45',day:'0',payer:nora.key,participants:[]});
  assert.match(error.textContent,/at least one traveler/);
  assert.equal(saved().expenses[0].split,undefined);
  submit('expense-form',{key:'dinner',name:'Dinner',amount:'45',day:'0',payer:nora.key,participants:[nora.key,sam.key]});
  assert.equal(saved().expenses.length,1);
  assert.equal(saved().expenses[0].amount,45);
  click('[data-action]',{action:'group-expenses'});
  assert.match(modal.innerHTML,/&lt;Sam&gt; pays Nora/);
  assert.match(modal.innerHTML,/\$22\.50/);
  click('[data-group-member-remove]',{groupMemberRemove:sam.key});
  assert.equal(saved().groupMembers.length,2);
  click('[data-group-pay]',{groupPay:'0'});
  assert.equal(saved().groupPayments[0].cents,2250);
  assert.match(modal.innerHTML,/No reimbursements due/);
  assert.equal(saved().expenses.length,1);
  assert.equal(saved().expenses[0].amount,45);
  click('[data-group-payment-remove]',{groupPaymentRemove:saved().groupPayments[0].key});
  assert.equal(saved().groupPayments.length,0);
  assert.match(modal.innerHTML,/&lt;Sam&gt; pays Nora/);
});

test('profile defaults persist independently and the OpenAI key stays in page memory',async t=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const storage=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},modal={innerHTML:''},card={innerHTML:'',querySelector:()=>null},profileError={textContent:''},keyError={textContent:''};
  const oldFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=oldFetch;});
  globalThis.localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
  globalThis.document={querySelector:selector=>{
    if(selector==='#plan-progress')return modal.innerHTML.includes('id="plan-progress"')?{}:null;
    return {'#app':app,'#modal-root':modal,'.assistant-card':card,'.profile-error':profileError,'.key-error':keyError}[selector]||null;
  },addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class {constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  const requests=[];
  globalThis.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);requests.push({url,options,body});
    return body.mode==='trip-setup'
      ?Response.json({proposal:{summary:'A day-by-day draft',activities:[{date:body.context.tripDates[0],time:'10:00',durationMinutes:60,estimatedCostUSD:null,name:'Market',area:'Center',description:'Browse local food.',backup:'Visit a cafe.',category:'Food & drink'}]},travelCosts:{outboundUSD:20,returnUSD:25}})
      :Response.json({answer:'Try the market.'});
  };
  await import('../app.js?profile-test');
  const click=action=>handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  click('profile');
  assert.match(modal.innerHTML,/Your profile/);
  submit('profile-form',{name:'<Alex>',homeCity:'Paris',timeZone:'Europe/Paris',interests:['Food & drink'],aiPreferences:'Quiet <art>'});
  assert.match(app.innerHTML,/&lt;Alex&gt;/);
  assert.equal(JSON.parse(storage.get('travelpilot-profile-v1')).homeCity,'Paris');
  click('new-trip');
  assert.doesNotMatch(modal.innerHTML,/name="budget"/);
  submit('new-trip-form',{boarding:'Paris, France',destination:'Kyoto, Japan'});
  assert.match(modal.innerHTML,/value="Europe\/Paris"/);
  assert.match(modal.innerHTML,/value="Food & drink" checked/);
  click('profile');
  const key='sk-fixture_profile_key_123456789';
  submit('profile-key-form',{apiKey:key});
  assert.match(card.innerHTML,/OpenAI mode/);
  await submit('chat-form',{question:'What is planned?'});
  assert.equal(requests[0].options.headers['X-OpenAI-API-Key'],key);
  assert.doesNotMatch(requests[0].options.body,/fixture_profile_key|Quiet <art>|Paris/);
  assert.ok([...storage.values()].every(value=>!value.includes(key)));
  click('ai-ideas');
  assert.match(modal.innerHTML,/Quiet &lt;art&gt;/);
  await submit('ideas-form',{targetKey:'',preferences:'Quiet art'});
  assert.equal(requests[1].options.headers['X-OpenAI-API-Key'],key);
  assert.equal(JSON.parse(requests[1].options.body).preferences,'Quiet art');
  click('local-assistant');
  click('enable-ai');
  assert.equal(modal.innerHTML,'');
  assert.match(card.innerHTML,/OpenAI mode/);
  submit('new-trip-form',{boarding:'Paris, France',destination:'Kyoto, Japan'});
  submit('new-trip-form',{start:'2027-06-01',days:'3',budget:'1000',travelers:'1',timeZone:'Asia/Tokyo',outboundMode:'flight',returnMode:'flight',interests:['Food & drink']});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(app.innerHTML,/OpenAI mode/);
  assert.match(modal.innerHTML,/Review suggestions/);
  assert.equal(requests[2].options.headers['X-OpenAI-API-Key'],key);
  assert.doesNotMatch(requests[2].options.body,/fixture_profile_key/);
  click('enable-ai');
  assert.equal(modal.innerHTML,'');
  assert.match(card.innerHTML,/OpenAI mode/);
  let finish;
  globalThis.fetch=()=>new Promise(resolve=>{finish=resolve;});
  const pending=submit('chat-form',{question:'What next?'});
  click('profile');
  click('clear-profile-key');
  finish(Response.json({answer:'Late private response'}));
  await pending;
  assert.doesNotMatch(card.innerHTML,/Late private response/);
  assert.match(card.innerHTML,/Local mode/);
  click('enable-ai');
  assert.match(modal.innerHTML,/Your profile/);
  assert.doesNotMatch(modal.innerHTML,/Use AI for this trip|TravelPilot AI access code/);
  const before=storage.get('travelpilot-profile-v1');
  storage.set('travelpilot-profile-v1','changed elsewhere');
  submit('profile-form',{name:'Other',homeCity:'',timeZone:'',interests:[],aiPreferences:''});
  assert.match(profileError.textContent,/another tab/);
  assert.notEqual(storage.get('travelpilot-profile-v1'),before);
  const providerRequests=[];
  globalThis.fetch=async(url,options)=>{providerRequests.push(options);return Response.json({answer:'A nearby gallery.'});};
  click('profile');
  submit('profile-key-form',{apiKey:'fixture-gemini-key-123456',provider:'gemini',model:'fixture-model'});
  assert.match(card.innerHTML,/Gemini mode/);
  await submit('chat-form',{question:'What is nearby?'});
  assert.equal(providerRequests[0].headers['X-AI-Provider'],'gemini');
  assert.equal(providerRequests[0].headers['X-AI-Model'],'fixture-model');
  assert.ok([...storage.values()].every(value=>!value.includes('fixture-gemini-key')));
});

test('nightly stays can be edited, restored to default, and protected when trip dates change',async()=>{
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.expenses=[{key:'dinner',name:'Dinner',day:1,amount:20}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),app={innerHTML:''},modal={innerHTML:''},error={textContent:''},handlers={};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.form-error':error}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?nightly-stays');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  click('[data-action]',{action:'manage-stays'});assert.match(modal.innerHTML,/Nightly stays/);
  click('[data-stay-edit]',{stayEdit:'1'});assert.match(modal.innerHTML,/May 13/);
  submit('stay-form',{date:'2027-05-13',name:'<Riverside>',area:'Baixa',cost:'90'});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).stays[0].cost,90);
  assert.match(modal.innerHTML,/&lt;Riverside&gt;/);
  const original=store.get('travelpilot-trip');
  submit('trip-form',{start:'2027-05-14',end:initial.end,timeZone:'Europe/Lisbon'});
  assert.match(error.textContent,/nightly stays/);assert.equal(store.get('travelpilot-trip'),original);
  click('[data-stay-reset]',{stayReset:'1'});
  assert.deepEqual(JSON.parse(store.get('travelpilot-trip')).stays,[]);
});

test('sidebar navigation tracks sections and mobile menu can be opened and closed',async t=>{
  const previousWindow=globalThis.window;t.after(()=>{if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;});
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},events={},clickHandlers=[],app={innerHTML:''},modal={innerHTML:''};
  const classes=()=>({values:new Set(),toggle(name,value){if(value)this.values.add(name);else this.values.delete(name);}});
  const collapseToggle={attributes:{},setAttribute(name,value){this.attributes[name]=value;},focus(){this.focused=true;}};
  const sidebar={classList:classes(),querySelector:selector=>selector==='.sidebar-collapse-toggle'?collapseToggle:null},toggle={attributes:{},setAttribute(name,value){this.attributes[name]=value;},focus(){this.focused=true;}},close={focus(){this.focused=true;}},backdrop={hidden:true},main={inert:false};
  const ids=['overview','itinerary','travel-plans','money-spending','get-ready','travel-toolkit'];
  const links=ids.map(id=>({dataset:{nav:id},classList:classes(),attributes:{},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];}}));
  const rects={itinerary:-350,'travel-plans':500,'money-spending':500,'get-ready':900,'travel-toolkit':1300};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#primary-sidebar':sidebar,'#sidebar-toggle':toggle,'#sidebar-close':close,'#sidebar-backdrop':backdrop,'#overview':main}[selector] || (Object.hasOwn(rects,selector.slice(1))?{getBoundingClientRect:()=>({top:rects[selector.slice(1)]})}:null)),querySelectorAll:()=>links,addEventListener:(type,handler)=>{handlers[type]=handler;if(type==='click')clickHandlers.push(handler);}};
  globalThis.window={location:{hash:''},innerWidth:400,scrollY:500,addEventListener:(type,handler)=>{events[type]=handler;},requestAnimationFrame:callback=>callback()};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?sidebar-navigation');
  assert.match(app.innerHTML,/data-nav="overview"[^>]*aria-current="location"/);
  assert.doesNotMatch(app.innerHTML,/data-nav="(?:bookings|packing|weather-panel)"/);
  const click=(selector,dataset)=>{const event={target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}};clickHandlers[1](event);handlers.click(event);};
  window.innerWidth=1200;
  const collapseClick={target:{closest:selector=>selector==='[data-action="toggle-sidebar-collapse"]'?{}:null},preventDefault(){}};
  clickHandlers[0](collapseClick);
  assert.ok(sidebar.classList.values.has('is-collapsed'));
  assert.equal(collapseToggle.attributes['aria-label'],'Expand navigation');
  assert.equal(collapseToggle.attributes['aria-expanded'],'false');
  assert.equal(collapseToggle.focused,true);
  clickHandlers[0](collapseClick);
  assert.equal(sidebar.classList.values.has('is-collapsed'),false);
  assert.equal(collapseToggle.attributes['aria-label'],'Collapse navigation');
  assert.equal(collapseToggle.attributes['aria-expanded'],'true');
  window.innerWidth=400;
  click('[data-action]',{action:'toggle-sidebar'});
  assert.equal(toggle.attributes['aria-expanded'],'true');assert.equal(backdrop.hidden,false);assert.equal(main.inert,true);assert.equal(close.focused,true);
  window.scrollY=0;events.scroll();window.scrollY=500;
  click('[data-nav]',{nav:'travel-plans'});
  assert.equal(toggle.attributes['aria-expanded'],'false');assert.equal(main.inert,false);assert.equal(toggle.focused,true);
  assert.equal(links[0].attributes['aria-current'],'location');assert.equal(links[2].attributes['aria-current'],undefined);
  events.hashchange();
  assert.equal(links[0].attributes['aria-current'],'location');
  rects['travel-plans']=100;
  events.scroll();
  assert.equal(links[2].attributes['aria-current'],'location');assert.equal(links[0].attributes['aria-current'],undefined);
  handlers.submit({target:{id:'packing-form',values:{item:'Passport'}},preventDefault(){}});
  assert.match(app.innerHTML,/data-nav="travel-plans"[^>]*aria-current="location"/);
  click('[data-action]',{action:'toggle-sidebar'});handlers.keydown({key:'Escape'});
  assert.equal(backdrop.hidden,true);assert.equal(toggle.attributes['aria-expanded'],'false');
  click('[data-action]',{action:'toggle-sidebar'});window.innerWidth=900;events.resize();
  assert.equal(main.inert,false);assert.equal(toggle.attributes['aria-expanded'],'false');
});

test('account forms submit credentials and show the signed in state without saving the image key',async t=>{
  const previousFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=previousFetch;});
  const store=new Map(),handlers={},app={innerHTML:''},modal={innerHTML:''},requests=[];
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  globalThis.fetch=async(url,options)=>{requests.push({url,options});return {ok:true,json:async()=>({email:'traveler@example.com'})};};
  await import('../app.js?account-ui');
  const click=action=>handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  click('account');assert.match(modal.innerHTML,/Log in/);assert.match(modal.innerHTML,/Provider API key/);assert.match(modal.innerHTML,/Claude \(Anthropic\)/);
  click('signup');assert.match(modal.innerHTML,/Create an account/);
  const error={textContent:''},button={disabled:false};
  await handlers.submit({target:{id:'account-form',values:{mode:'signup',email:'traveler@example.com',password:'long password',provider:'gemini',apiKey:'my-image-key'},querySelector:selector=>selector==='.form-error'?error:button},preventDefault(){}});
  assert.equal(requests[0].url,'/api/account/signup');assert.equal(JSON.parse(requests[0].options.body).apiKey,'my-image-key');assert.equal(JSON.parse(requests[0].options.body).provider,'gemini');
  assert.match(app.innerHTML,/>Account<\/button>/);assert.equal([...store.values()].some(value=>value.includes('my-image-key')),false);
  click('account');assert.match(modal.innerHTML,/traveler@example.com/);
  await click('sign-out');assert.equal(requests[1].url,'/api/account/logout');assert.match(app.innerHTML,/Log in \/ Sign up/);
});

test('login and signup make AI provider keys available in profile without persisting them',async t=>{
  const previousFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=previousFetch;});
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},modal={innerHTML:''},card={innerHTML:'',querySelector:()=>null},requests=[];
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  let fail=false;
  globalThis.fetch=async(url,options)=>{requests.push({url,options});if(String(url).includes('/account/'))return fail?Response.json({error:'invalid_credentials'},{status:401}):Response.json({email:'traveler@example.com'});return Response.json({answer:'A nearby gallery.'});};
  await import('../app.js?account-profile-keys');
  const click=action=>handlers.click({target:{closest:query=>query==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  const error={textContent:''},button={disabled:false};
  const account=(mode,provider,apiKey)=>handlers.submit({target:{id:'account-form',values:{mode,email:'traveler@example.com',password:'long password',provider,apiKey},querySelector:selector=>selector==='.form-error'?error:button},preventDefault(){}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  for(const [mode,provider,key,label] of [
    ['signup','openai','sk-fixture_openai_key_123456789','OpenAI'],
    ['login','anthropic','fixture-anthropic-key-123456','Anthropic'],
    ['login','gemini','fixture-gemini-key-123456','Gemini'],
  ]) {
    await account(mode,provider,` ${key} `);
    assert.match(app.innerHTML,/Local mode/);
    click('profile');assert.match(modal.innerHTML,new RegExp(`${label} key is set for this page`));
    assert.match(modal.innerHTML,new RegExp(`value="${provider}" selected`));assert.ok(!modal.innerHTML.includes(key));
    click('enable-ai');assert.equal(modal.innerHTML,'');assert.match(card.innerHTML,new RegExp(`${label} mode`));
    await submit('chat-form',{question:'What is nearby?'});
    const headers=requests.at(-1).options.headers;
    assert.equal(headers[provider==='openai'?'X-OpenAI-API-Key':'X-AI-API-Key'],key);
    if(provider!=='openai')assert.equal(headers['X-AI-Provider'],provider);
    assert.ok([...store.values()].every(value=>!value.includes(key)));
    await click('sign-out');click('enable-ai');assert.match(modal.innerHTML,/Your profile/);
  }
  fail=true;await account('login','gemini','fixture-failed-key-123456');assert.match(error.textContent,/Incorrect email or password/);
  click('enable-ai');assert.match(modal.innerHTML,/Your profile/);
  fail=false;await account('login','unsplash','photo-key');click('enable-ai');assert.match(modal.innerHTML,/Your profile/);
  await click('sign-out');
  await account('login','gemini','fixture-account-key-123456');
  submit('profile-key-form',{provider:'anthropic',apiKey:'fixture-manual-key-123456',model:''});
  await click('sign-out');click('profile');assert.match(modal.innerHTML,/Anthropic key is set for this page/);
});

test('travel tools show calculator results and surface new weather warnings',async t=>{
  const initial={...structuredClone(defaultTrip),activities:[],bookings:[],packing:[],expenses:[]};
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]), handlers={}, app={innerHTML:''}, panel={innerHTML:''}, center={innerHTML:''}, currency={textContent:''}, split={textContent:''};
  const oldFetch=globalThis.fetch;t.after(()=>{globalThis.fetch=oldFetch;});
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':{innerHTML:''},'#weather-panel':panel,'#trip-alerts':center,'#currency-result':currency,'#split-result':split}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  let forecasts=0;
  globalThis.fetch=async url=>{
    if(String(url).includes('geocoding-api'))return Response.json({results:[{name:'Lisbon',admin1:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timezone:'Europe/Lisbon'}]});
    if(String(url).includes('api.open-meteo.com'))return Response.json({timezone:'Europe/Lisbon',daily:{time:[initial.start],weather_code:[forecasts++?95:0],temperature_2m_max:[20],temperature_2m_min:[12],precipitation_probability_max:[0],precipitation_sum:[0],wind_speed_10m_max:[null]}});
    throw new Error('Unexpected URL');
  };
  await import('../app.js?travel-tools-test');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  submit('currency-form',{amount:'100',rate:'0.92'});assert.match(currency.textContent,/92 target units/);
  submit('split-form',{amount:'120',tip:'15',people:'3'});assert.match(split.textContent,/138\.00.*46\.00.*Tip: 18\.00/);
  await submit('weather-form',{place:'Lisbon'});click('[data-weather-select]',{weatherSelect:'0'});await new Promise(resolve=>setImmediate(resolve));
  assert.match(center.innerHTML,/1 of 5 trip days/);assert.match(center.innerHTML,/forecast for Lisbon, Lisbon, Portugal/);assert.match(center.innerHTML,/Check the forecast for uncovered days when available/);assert.match(center.innerHTML,/weather alerts may be incomplete/);
  click('[data-action]',{action:'refresh-weather'});await new Promise(resolve=>setImmediate(resolve));
  assert.match(center.innerHTML,/New since your last refresh/);assert.match(center.innerHTML,/Thunderstorms forecast/);assert.match(center.innerHTML,/data-alert-day="0"/);assert.match(center.innerHTML,/Europe\/Lisbon/);assert.match(center.innerHTML,/View forecast/);
});

test('day selection keeps keyboard focus and dialogs contain and restore focus', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage};
  t.after(()=>{globalThis.document=original.document;globalThis.localStorage=original.localStorage;});
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]);
  const handlers={},app={innerHTML:''},root={innerHTML:''};
  const focusable=()=>({isConnected:true,focus(){document.activeElement=this;},getClientRects(){return [1];}});
  const opener=focusable(),first=focusable(),last=focusable(),day=focusable();
  const dialog={querySelectorAll:()=>[first,last]};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={activeElement:opener,querySelector:selector=>({
    '#app':app,'#modal-root':root,'#modal-root .modal':root.innerHTML?dialog:null,
    '#modal-root input:not([type=hidden]), #modal-root select, #modal-root textarea, #modal-root button':first,
    '[data-day="1"]':day
  })[selector] || null,addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?keyboard-usability');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-day]',{day:'1'});
  assert.equal(document.activeElement,day);
  assert.match(app.innerHTML,/aria-pressed="true" class="day-tab selected" data-day="1"/);
  document.activeElement=opener;
  click('[data-action]',{action:'edit-trip'});
  assert.equal(document.activeElement,first);
  let prevented=false;
  handlers.keydown({key:'Tab',shiftKey:true,preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(document.activeElement,last);
  prevented=false;
  handlers.keydown({key:'Tab',shiftKey:false,preventDefault(){prevented=true;}});
  assert.equal(prevented,true);assert.equal(document.activeElement,first);
  handlers.keydown({key:'Escape'});
  assert.equal(root.innerHTML,'');assert.equal(document.activeElement,opener);
});

test('dashboard drafts survive updates but are cleared when starting another trip', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>{Object.assign(globalThis,original);});
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const handlers={},store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),modal={innerHTML:''};
  let nodes={};
  const fields=['#packing-form input[name=item]','#weather-form input[name=place]','#chat-form input[name=question]',
    '#currency-form input[name=amount]','#currency-form input[name=rate]',
    '#split-form input[name=amount]','#split-form input[name=tip]','#split-form input[name=people]'];
  const makeInput=()=>({value:'',selectionStart:null,selectionEnd:null,focus(){document.activeElement=this;}});
  const app={_html:'',get innerHTML(){return this._html;},set innerHTML(value){
    this._html=value;nodes=Object.fromEntries(fields.map(selector=>[selector,makeInput()]));
    nodes['#currency-result']={textContent:''};nodes['#split-result']={textContent:''};
  }};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={activeElement:null,querySelector:selector=>({'#app':app,'#modal-root':modal}[selector] || nodes[selector] || null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?dashboard-drafts');
  nodes[fields[0]].value='Passport';nodes[fields[1]].value='Kyoto';nodes[fields[2]].value='Where can we eat?';
  nodes[fields[3]].value='100';nodes[fields[4]].value='0.92';nodes['#currency-result'].textContent='Converted amount: 92';
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-day]',{day:'1'});
  assert.equal(nodes[fields[0]].value,'Passport');assert.equal(nodes[fields[1]].value,'Kyoto');assert.equal(nodes[fields[2]].value,'Where can we eat?');
  assert.equal(nodes[fields[3]].value,'100');assert.equal(nodes['#currency-result'].textContent,'Converted amount: 92');
  handlers.submit({target:{id:'packing-form',values:{item:'Passport'}},preventDefault(){}});
  assert.equal(nodes[fields[0]].value,'');assert.equal(document.activeElement,nodes[fields[0]]);
  assert.match(app.innerHTML,/Packing progress/);
  nodes[fields[0]].value='Sunglasses';
  handlers.submit({target:{id:'new-trip-form',values:{boarding:'Paris, France',destination:'Tokyo, Japan'}},preventDefault(){}});
  handlers.submit({target:{id:'new-trip-form',values:{start:'2027-05-12',days:'3',budget:'1000',travelers:'1',timeZone:'',outboundMode:'flight',returnMode:'flight',interests:[]}},preventDefault(){}});
  assert.equal(nodes[fields[0]].value,'');assert.equal(nodes[fields[1]].value,'');assert.equal(nodes[fields[2]].value,'');assert.equal(nodes['#currency-result'].textContent,'');
});

test('assistant keeps an unfinished question when using a suggested prompt', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>{Object.assign(globalThis,original);});
  const handlers={},app={innerHTML:''},root={innerHTML:''};
  const makeInput=()=>({value:'',focus(){}});
  const card={input:makeInput(),_html:'',get innerHTML(){return this._html;},set innerHTML(value){this._html=value;this.input=makeInput();},querySelector(selector){return selector==='#chat-form input'?this.input:null;}};
  globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':root,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  await import('../app.js?assistant-draft');
  card.input.value='My unfinished question';
  handlers.click({target:{closest:selector=>selector==='[data-question]'?{dataset:{question:'What is planned for this day?'}}:null,classList:{contains:()=>false}}});
  assert.equal(card.input.value,'My unfinished question');
  handlers.submit({target:{id:'chat-form',values:{question:'My unfinished question'}},preventDefault(){}});
  assert.equal(card.input.value,'');
});

test('itinerary navigation keeps the selected day visible and budget identifies unknown costs', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.activities[0].cost=null;initial.expenses=[{key:'meal',name:'Meal',amount:18.5,day:0}];
  const handlers={},app={innerHTML:''},root={innerHTML:''},tabs={scrollLeft:0,getBoundingClientRect:()=>({left:0,right:100})};
  const tab={getBoundingClientRect:()=>({left:130,right:180}),focus(){this.focused=true;}};
  const next={disabled:false,focus(){this.focused=true;}};
  globalThis.localStorage={getItem:key=>key==='travelpilot-trip'?JSON.stringify(initial):null,setItem:()=>{}};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':root,'.day-tabs':tabs,'[data-day="1"]':tab,'[data-day-step="1"]':next}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?day-navigation-budget');
  assert.match(app.innerHTML,/activities or travel legs have an unknown cost/);
  assert.match(app.innerHTML,/\$18\.50/);
  assert.match(app.innerHTML,/data-day-step="-1" disabled/);
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-day-step]',{dayStep:'1'});
  assert.match(app.innerHTML,/Day 2 of 5/);assert.match(app.innerHTML,/aria-pressed="true" class="day-tab selected" data-day="1"/);
  assert.equal(tabs.scrollLeft,80);assert.equal(next.focused,true);
  click('[data-day-step]',{dayStep:'-1'});
  assert.match(app.innerHTML,/Day 1 of 5/);
});

test('editing a delay clears the preview before changes can be applied', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const handlers={},app={innerHTML:''},root={innerHTML:''},store=new Map([['travelpilot-trip',JSON.stringify(initial)]]);
  const preview={innerHTML:'<button>Apply changes</button>',set textContent(value){this.message=value;this.innerHTML='';}};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':root,'#delay-preview':preview}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  await import('../app.js?delay-preview-update');
  const key=initial.activities[0].key;
  handlers.submit({target:{id:'delay-form',values:{key,delay:'10'}},preventDefault(){}});
  assert.match(root.innerHTML,/id="delay-preview"/);assert.match(root.innerHTML,/Apply changes/);
  handlers.input({target:{matches:selector=>selector==='#delay-form [name=delay]'}});
  assert.equal(preview.innerHTML,'');assert.match(preview.message,/Preview changes again/);
  assert.equal(store.get('travelpilot-trip'),JSON.stringify(initial));
});

test('an empty zero budget does not display as fully spent', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage};
  t.after(()=>Object.assign(globalThis,original));
  const initial={...structuredClone(defaultTrip),activities:[],stays:[],expenses:[],packing:[],bookings:[],budget:0,hotelCost:0,transportCost:0};
  const app={innerHTML:''};
  globalThis.localStorage={getItem:key=>key==='travelpilot-trip'?JSON.stringify(initial):null,setItem:()=>{}};
  globalThis.document={querySelector:selector=>selector==='#app'?app:selector==='#modal-root'?{innerHTML:''}:null,addEventListener:()=>{}};
  await import('../app.js?empty-budget');
  assert.match(app.innerHTML,/<div class="progress [^"]*"><span style="width:0%">/);
});

test('removed bookings and split expenses can be undone until another trip change', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.packing=[];
  initial.groupMembers=[{key:'a',name:'Alex'},{key:'b',name:'Blair'}];
  initial.expenses=[{key:'meal',name:'<Dinner>',amount:24,day:0,split:{payer:'a',participants:['a','b']}}];
  initial.bookings=[{key:'booking',name:'Train',kind:'transport',status:'confirmed',day:0,time:'10:00',reference:'ABC',notes:'Seats',activityKey:''}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},modal={innerHTML:''};
  let removedNotices=0;const undoButton={focus(){},closest:()=>({remove(){removedNotices++;}})};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#undo-removal':undoButton}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?undo-record-removal');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const saved=()=>JSON.parse(store.get('travelpilot-trip'));
  click('[data-expense-remove]',{expenseRemove:'meal'});
  assert.equal(saved().expenses.length,0);assert.match(app.innerHTML,/&lt;Dinner&gt; removed/);
  click('[data-action]',{action:'undo-removal'});assert.deepEqual(saved().expenses,initial.expenses);
  click('[data-booking-remove]',{bookingRemove:'booking'});
  assert.equal(saved().bookings.length,0);assert.match(app.innerHTML,/Train removed/);
  click('[data-action]',{action:'undo-removal'});assert.deepEqual(saved().bookings,initial.bookings);
  click('[data-expense-remove]',{expenseRemove:'meal'});
  const previousNotices=removedNotices;
  handlers.submit({target:{id:'packing-form',values:{item:'Passport'}},preventDefault(){}});
  assert.equal(removedNotices,previousNotices+1);assert.doesNotMatch(app.innerHTML,/Dinner.*removed/);
  click('[data-action]',{action:'undo-removal'});assert.equal(saved().expenses.length,0);
  click('[data-booking-remove]',{bookingRemove:'booking'});
  const external={...saved(),destination:'Changed elsewhere'};store.set('travelpilot-trip',JSON.stringify(external));
  click('[data-action]',{action:'undo-removal'});
  assert.deepEqual(saved(),external);assert.match(modal.innerHTML,/another tab/);
});

test('expense split controls follow the selected payer', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.groupMembers=[{key:'a',name:'Alex'},{key:'b',name:'Blair'}];
  const handlers={},app={innerHTML:''},modal={innerHTML:''},participants={disabled:true},help={textContent:''};
  globalThis.localStorage={getItem:key=>key==='travelpilot-trip'?JSON.stringify(initial):null,setItem:()=>{}};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#split-participants':participants,'#split-help':help}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?expense-payer-controls');
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'add-expense'}}:null,classList:{contains:()=>false}}});
  assert.match(modal.innerHTML,/id="split-participants" disabled/);
  const change=value=>handlers.change({target:{value,matches:selector=>selector==='#expense-form [name=payer]'}});
  await change('a');assert.equal(participants.disabled,false);assert.match(help.textContent,/Select the travelers/);
  await change('');assert.equal(participants.disabled,true);assert.match(help.textContent,/Choose a payer/);
});

test('saving activities, bookings and expenses restores useful focus and announces success', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.expenses=[];initial.bookings=[];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},root={innerHTML:'open'},status={textContent:''};
  const focused=[];const target=name=>({focus(){focused.push(name);}});
  const nodes={'#app':app,'#modal-root':root,'#app-announcement':status,'[data-day="1"]':target('day'),'#bookings [data-action="add-booking"]':target('booking'),'[data-action="add-expense"]':target('expense')};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>nodes[selector]||null,addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?save-focus-feedback');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  submit('activity-form',{key:'',name:'Museum',day:'1',time:'10:00',duration:'60',cost:'',area:'Old town',backup:''});
  assert.equal(focused.at(-1),'day');assert.equal(status.textContent,'Activity saved.');
  submit('booking-form',{key:'',name:'Train',kind:'transport',status:'confirmed',day:'0',time:'',reference:'',notes:'',activityKey:''});
  assert.equal(focused.at(-1),'booking');assert.equal(status.textContent,'Booking saved.');
  submit('expense-form',{key:'',name:'Lunch',amount:'12.50',day:'0'});
  assert.equal(focused.at(-1),'expense');assert.equal(status.textContent,'Expense saved.');
});

test('closing nightly stays restores focus after the dashboard is rebuilt', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData,getComputedStyle:globalThis.getComputedStyle};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},root={innerHTML:''};
  const old={dataset:{action:'manage-stays'},isConnected:true,getClientRects:()=>[1]},hidden={dataset:{action:'manage-stays'},isConnected:true,visibility:'hidden',getClientRects:()=>[1],focus(){this.focused=true;}},replacement={dataset:{action:'manage-stays'},isConnected:true,getClientRects:()=>[1],focus(){this.focused=true;}};
  const app={set innerHTML(value){this.value=value;old.isConnected=false;},get innerHTML(){return this.value;}};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={activeElement:null,querySelector:selector=>({'#app':app,'#modal-root':root}[selector]||null),querySelectorAll:()=>[hidden,replacement],addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  globalThis.getComputedStyle=node=>({visibility:node.visibility||'visible'});
  await import('../app.js?modal-opener-restoration');
  old.isConnected=true;document.activeElement=old;
  const click=action=>handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  click('manage-stays');
  handlers.submit({target:{id:'stay-form',values:{date:initial.start,name:'Guesthouse',area:'Center',cost:'100'}},preventDefault(){}});
  assert.equal(old.isConnected,false);assert.match(root.innerHTML,/Nightly stays/);
  click('close-modal');assert.equal(hidden.focused,undefined);assert.equal(replacement.focused,true);
});

test('planning forms show date and end-time guidance and accept fractional costs', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},root={innerHTML:''},error={textContent:''},hint={textContent:''},dates={textContent:''},feedback={textContent:''},slots={innerHTML:''};
  const time={value:'23:30'},durationInput={value:'30'},activityForm={values:{day:'0',duration:'700',key:''}};
  const nodes={'#app':app,'#modal-root':root,'.form-error':error,'#activity-end-hint':hint,'#trip-dates-hint':dates,'#packing-feedback':feedback,'#slot-results':slots,'#activity-form':activityForm,'#activity-form [name=time]':time,'#activity-form [name=duration]':durationInput};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>nodes[selector]||null,addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?planning-form-guidance');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  click('[data-action]',{action:'add-activity'});
  assert.match(root.innerHTML,/Ends at 11:00/);assert.match(root.innerHTML,/name="cost" min="0" step="any"/);
  const activitySelector='#activity-form [name=day], #activity-form [name=duration], #activity-form [name=time]';
  handlers.input({target:{matches:selector=>selector===activitySelector}});
  assert.match(hint.textContent,/00:00 \(next day\)/);
  durationInput.value='31';handlers.input({target:{matches:selector=>selector===activitySelector}});
  assert.match(hint.textContent,/end after midnight/);
  click('[data-find-slots]',{});assert.match(slots.innerHTML,/Try a shorter duration/);
  durationInput.value='60';click('[data-use-slot]',{useSlot:'10:30'});assert.match(hint.textContent,/Ends at 11:30/);
  const before=store.get('travelpilot-trip');
  submit('activity-form',{key:'',name:'   ',day:'0',time:'10:00',duration:'60',cost:'12.50',area:'Center',backup:''});
  assert.match(error.textContent,/activity name and area/);assert.equal(store.get('travelpilot-trip'),before);
  submit('activity-form',{key:'',name:'Gallery',day:'0',time:'10:00',duration:'60',cost:'12.50',area:'Center',backup:''});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).activities.find(item=>item.name==='Gallery').cost,12.5);
  click('[data-action]',{action:'edit-trip'});assert.match(root.innerHTML,/5 days · 4 nights/);assert.match(root.innerHTML,/step="any" name="hotelCost"/);
  const dateSelector='#trip-form [name=start], #trip-form [name=end], #new-trip-form [name=start], #new-trip-form [name=end]';
  const fields={start:{value:'2027-05-12'},end:{value:'2027-05-12'}},dateForm={elements:{namedItem:name=>fields[name]}};
  handlers.input({target:{form:dateForm,matches:selector=>selector===dateSelector}});assert.equal(dates.textContent,'1 day · 0 nights');
  fields.end.value='2027-05-10';handlers.input({target:{form:dateForm,matches:selector=>selector===dateSelector}});assert.match(dates.textContent,/on or after/);
  fields.end.value='2027-07-01';handlers.input({target:{form:dateForm,matches:selector=>selector===dateSelector}});assert.match(dates.textContent,/31 days/);
  submit('trip-form',{start:initial.start,end:initial.end,destination:initial.destination,budget:'1500.50',travelers:'2',hotel:initial.hotel,hotelArea:initial.hotelArea,hotelCost:'145.25',transport:initial.transport,transportCost:'240.75',interests:initial.interests,timeZone:initial.timeZone});
  const saved=JSON.parse(store.get('travelpilot-trip')),restored=parseBackup(backupText(saved));
  assert.equal(restored.budget,1500.5);assert.equal(restored.hotelCost,145.25);assert.equal(restored.transportCost,240.75);
  const unchanged=store.get('travelpilot-trip');submit('packing-form',{item:'   '});assert.equal(store.get('travelpilot-trip'),unchanged);assert.match(feedback.textContent,/Enter an item/);
  handlers.input({target:{matches:selector=>selector==='#packing-form [name=item]'}});assert.equal(feedback.textContent,'');
});

test('assistant can clear pending chat without stealing focus or reusing cleared history', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData,fetch:globalThis.fetch};
  t.after(()=>Object.assign(globalThis,original));
  const handlers={},app={innerHTML:''},root={innerHTML:''},status={textContent:''},requests=[];
  const body={},outside={};
  const node=action=>({dataset:action?{action}:{},value:'',focus(){document.activeElement=this;}});
  const card={_html:'',input:node(),clear:node('clear-chat'),toggle:node('toggle-assistant-prompts'),
    get innerHTML(){return this._html;},set innerHTML(value){
      if(this.contains(document.activeElement))document.activeElement=body;
      this._html=value;this.input=node();this.clear=node('clear-chat');this.toggle=node('toggle-assistant-prompts');
    },
    contains(item){return [this.input,this.clear,this.toggle].includes(item);},
    querySelector(selector){return selector==='#chat-form input'?this.input:selector==='[data-action="clear-chat"]'&&this._html.includes('data-action="clear-chat"')?this.clear:selector==='[data-action="toggle-assistant-prompts"]'?this.toggle:null;}
  };
  globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
  globalThis.document={activeElement:body,querySelector:selector=>({'#app':app,'#modal-root':root,'#app-announcement':status,'.assistant-card':card}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  globalThis.fetch=(url,options)=>new Promise(resolve=>requests.push({body:JSON.parse(options.body),signal:options.signal,resolve}));
  await import('../app.js?assistant-clear-and-focus');
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const click=action=>handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action}}:null,classList:{contains:()=>false}}});
  submit('ai-form',{accessCode:'fixture-access-code'});
  const first=submit('chat-form',{question:'First question'});
  assert.equal(requests.length,1);assert.equal(document.activeElement,card.clear);assert.match(card.innerHTML,/Stop &amp; clear/);
  assert.match(card.innerHTML,/Selected day: May 12/);assert.match(card.innerHTML,/aria-expanded="false"/);
  click('toggle-assistant-prompts');assert.equal(document.activeElement,card.toggle);assert.match(card.innerHTML,/aria-expanded="true"/);
  click('clear-chat');assert.equal(requests[0].signal.aborted,true);assert.equal(status.textContent,'Chat cleared.');assert.doesNotMatch(card.innerHTML,/First question/);
  requests[0].resolve(Response.json({answer:'Late answer'}));await first;assert.doesNotMatch(card.innerHTML,/Late answer/);
  const second=submit('chat-form',{question:'New question'});assert.deepEqual(requests[1].body.history,[]);
  document.activeElement=outside;requests[1].resolve(Response.json({answer:'New answer'}));await second;
  assert.equal(document.activeElement,outside);assert.match(card.innerHTML,/New answer/);
  click('clear-chat');assert.doesNotMatch(card.innerHTML,/New answer/);assert.match(card.innerHTML,/aria-expanded="true"/);
});

test('travel alert automation settings use clear policy rows and persist a choice', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.automation={mode:'suggest',spendingLimit:25};
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]);
  const handlers={},app={innerHTML:''},root={innerHTML:''};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':root,'.form-error':{textContent:''}})[selector]||null,addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?automation-settings-ui');
  handlers.click({target:{closest:selector=>selector==='[data-action]'?{dataset:{action:'automation-settings'}}:null,classList:{contains:()=>false}}});
  assert.match(root.innerHTML,/Response level/);
  assert.match(root.innerHTML,/Replace free activities/);
  assert.match(root.innerHTML,/Maximum rebooking spend/);
  handlers.submit({target:{id:'automation-form',values:{mode:'replace_free',spendingLimit:'40'}},preventDefault(){}});
  const saved=JSON.parse(store.get('travelpilot-trip'));
  assert.deepEqual(saved.automation,{mode:'replace_free',spendingLimit:40});
});

test('travel alert actions open the right booking or itinerary day', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);
  initial.activities=[{key:'a',name:'<Gallery>',day:1,time:'09:00',duration:120,cost:0,area:'Center',category:'Culture'},
    {key:'b',name:'Lunch',day:1,time:'10:30',duration:60,cost:0,area:'Center',category:'Food'}];
  initial.bookings=[{key:'booking"<>&',name:'Train',kind:'transport',status:'cancelled',day:0,time:'',reference:'ABC',notes:'',activityKey:''}];
  const saved=JSON.stringify(initial),handlers={},app={innerHTML:''},modal={innerHTML:''},itinerary={scrollIntoView(){this.scrolled=true;}},day={focus(){this.focused=true;}};
  globalThis.localStorage={getItem:key=>key==='travelpilot-trip'?saved:null,setItem:()=>assert.fail('Reviewing an alert must not save changes')};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':modal,'#itinerary':itinerary,'[data-day="1"]':day}[selector]||null),querySelectorAll:()=>[],addEventListener:(type,handler)=>{handlers[type]=handler;}};
  await import('../app.js?actionable-travel-alerts');
  assert.match(app.innerHTML,/Cancelled booking: Train/);assert.match(app.innerHTML,/data-booking-edit="booking&amp;quot;|data-booking-edit="booking&quot;&lt;&gt;&amp;/);
  assert.match(app.innerHTML,/Schedule conflict: &lt;Gallery&gt; and Lunch/);assert.match(app.innerHTML,/45 minutes too little between plans, allowing for 15 minutes estimated travel/);assert.match(app.innerHTML,/data-alert-day="1"/);
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  click('[data-alert-day], [data-booking-day]',{alertDay:'1'});
  assert.match(app.innerHTML,/aria-pressed="true" class="day-tab selected" data-day="1"/);assert.equal(itinerary.scrolled,true);assert.equal(day.focused,true);
  click('[data-booking-edit]',{bookingEdit:'booking"<>&'});assert.match(modal.innerHTML,/Edit booking/);assert.match(modal.innerHTML,/value="Train"/);
});

test('forecast refresh preserves alert focus or falls back to the alert center', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData,fetch:globalThis.fetch};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);
  const app={innerHTML:''},root={innerHTML:''},handlers={},requests=[],outside={},body={};
  const button=()=>({tagName:'BUTTON',getAttribute:name=>({'aria-label':'Review day 2: Schedule conflict','data-alert-day':'1'}[name]??null),focus(){document.activeElement=this;}});
  const center={_html:'',current:button(),include:true,get innerHTML(){return this._html;},set innerHTML(value){
    if(document.activeElement===this.current)document.activeElement=body;
    this._html=value;this.current=button();
  },contains(node){return node===this.current;},querySelectorAll(){return this.include?[this.current]:[];},focus(){document.activeElement=this;}};
  globalThis.localStorage={getItem:key=>key==='travelpilot-trip'?JSON.stringify(initial):null,setItem:()=>{}};
  globalThis.document={activeElement:body,querySelector:selector=>({'#app':app,'#modal-root':root,'#trip-alerts':center}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}};
  globalThis.fetch=()=>new Promise(resolve=>requests.push(resolve));
  await import('../app.js?alert-refresh-focus');
  document.activeElement=center.current;
  const request=handlers.submit({target:{id:'weather-form',values:{place:'Lisbon'}},preventDefault(){}});
  assert.equal(document.activeElement,center.current);
  center.include=false;requests[0](Response.json({results:[]}));await request;
  assert.equal(document.activeElement,center);
  document.activeElement=outside;
  const next=handlers.submit({target:{id:'weather-form',values:{place:'Porto'}},preventDefault(){}});
  requests[1](Response.json({results:[]}));await next;assert.equal(document.activeElement,outside);
});

test('booking and expense day filters preserve totals and reveal records saved on other days', async t => {
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial=structuredClone(defaultTrip);initial.activities=buildItinerary(initial);initial.packing=[];
  initial.bookings=[{key:'train',name:'Train',kind:'transport',status:'confirmed',day:0,time:'',reference:'',notes:'',activityKey:''},
    {key:'hotel',name:'Hotel',kind:'stay',status:'confirmed',day:1,time:'',reference:'',notes:'',activityKey:''}];
  initial.expenses=[{key:'meal',name:'Lunch',amount:10,day:0},{key:'taxi',name:'Taxi',amount:22.5,day:1}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},root={innerHTML:''},status={textContent:''};
  const filterFocus={focus(){this.focused=true;}};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={querySelector:selector=>({'#app':app,'#modal-root':root,'#app-announcement':status,'[data-record-filter="bookings"]':filterFocus,'[data-record-filter="expenses"]':filterFocus}[selector]||null),addEventListener:(type,handler)=>{handlers[type]=handler;}};
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?record-day-filters');
  const section=name=>app.innerHTML.match(new RegExp(`<section class="${name}-card"[^>]*>([\\s\\S]*?)<\\/section>`))[1];
  const change=(kind,value)=>handlers.change({target:{value,dataset:{recordFilter:kind},matches:selector=>selector==='[data-record-filter]'}});
  const clickDay=day=>handlers.click({target:{closest:selector=>selector==='[data-day]'?{dataset:{day:String(day)}}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});
  const before=store.get('travelpilot-trip');
  await change('bookings','day');await change('expenses','day');
  assert.equal(store.get('travelpilot-trip'),before);assert.equal(filterFocus.focused,true);
  assert.match(section('bookings'),/Showing 1 of 2/);assert.match(section('bookings'),/Train/);assert.doesNotMatch(section('bookings'),/Hotel/);
  assert.match(section('expense'),/\$32\.50.*recorded across the trip/);assert.match(section('expense'),/Day 1 spending: <strong>\$10/);
  assert.match(section('expense'),/Lunch/);assert.doesNotMatch(section('expense'),/Taxi/);
  clickDay(1);assert.match(section('bookings'),/Hotel/);assert.doesNotMatch(section('bookings'),/Train/);
  assert.match(section('expense'),/Day 2 spending: <strong>\$22\.50/);assert.match(section('expense'),/Taxi/);
  clickDay(2);assert.match(section('bookings'),/No bookings on day 3/);assert.match(section('expense'),/No expenses on day 3/);
  submit('expense-form',{key:'',name:'Snack',amount:'3.50',day:'0'});
  assert.match(section('expense'),/Snack/);assert.match(status.textContent,/Showing all trip days/);
  assert.match(section('bookings'),/No bookings on day 3/);
  submit('booking-form',{key:'',name:'Ferry',kind:'transport',status:'confirmed',day:'0',time:'',reference:'',notes:'',activityKey:''});
  assert.match(section('bookings'),/Ferry/);assert.match(status.textContent,/Showing all trip days/);
  await change('bookings','day');await change('expenses','day');
  submit('new-trip-form',{boarding:'Paris, France',destination:'Kyoto, Japan'});
  submit('new-trip-form',{start:'2027-06-01',days:'3',budget:'1000',travelers:'1',timeZone:'',outboundMode:'flight',returnMode:'flight',interests:[]});
  assert.match(section('bookings'),/value="all" selected/);assert.match(section('expense'),/value="all" selected/);
});

test('manual disruption reports preview impact and require confirmation before changing the itinerary',async t=>{
  const original={document:globalThis.document,localStorage:globalThis.localStorage,FormData:globalThis.FormData};
  t.after(()=>Object.assign(globalThis,original));
  const initial={...structuredClone(defaultTrip),packing:[],expenses:[],bookings:[],disruptions:[],
    activities:[{key:'0-gallery',id:'gallery',custom:false,name:'Gallery',day:0,time:'10:00',duration:60,cost:18,area:'Alfama',backup:'Visit the garden'}],
  };
  initial.bookings=[{key:'gallery-ticket',name:'Gallery ticket',kind:'activity',status:'confirmed',day:0,activityKey:'0-gallery'}];
  const store=new Map([['travelpilot-trip',JSON.stringify(initial)]]),handlers={},app={innerHTML:''},root={innerHTML:''};
  globalThis.localStorage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)};
  globalThis.document={
    querySelector:selector=>({'#app':app,'#modal-root':root,'.form-error':{textContent:''}}[selector]||null),
    addEventListener:(type,handler)=>{handlers[type]=handler;},
  };
  globalThis.FormData=class{constructor(form){this.values=form.values;}get(key){return this.values[key]??null;}getAll(key){return this.values[key]??[];}};
  await import('../app.js?disruption-workflow-test');
  const click=(selector,dataset)=>handlers.click({target:{closest:query=>query===selector?{dataset}:null,classList:{contains:()=>false}}});
  const submit=(id,values)=>handlers.submit({target:{id,values},preventDefault(){}});

  click('[data-action="report-disruption"]',{action:'report-disruption'});
  assert.match(root.innerHTML,/Report a trip disruption/);
  assert.match(root.innerHTML,/<option value="other" selected>Other<\/option>/);
  submit('disruption-form',{kind:'closure',severity:'critical',affected:'activity:0-gallery',day:'0',delayMinutes:'',title:'Gallery closed',detail:'Closure notice'});
  let saved=JSON.parse(store.get('travelpilot-trip'));
  const eventKey=saved.disruptions[0].key;
  assert.equal(saved.disruptions[0].activityKey,'0-gallery');
  assert.equal(saved.activities[0].name,'Gallery');
  assert.match(root.innerHTML,/Review disruption impact/);
  assert.match(root.innerHTML,/Saved backup preview/);
  assert.match(root.innerHTML,/Replacement cost is TBD and excluded/);

  click('[data-disruption-plan]',{disruptionPlan:'backup',disruptionKey:eventKey});
  assert.match(root.innerHTML,/Confirm saved backup/);
  assert.match(root.innerHTML,/Apply reviewed plan/);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).activities[0].name,'Gallery');

  click('[data-action="apply-disruption-plan"]',{action:'apply-disruption-plan'});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.activities[0].name,'Visit the garden');
  assert.equal(saved.activities[0].cost,null);
  assert.ok(saved.excluded.includes('gallery'));
  assert.equal(saved.disruptions[0].status,'acknowledged');
  assert.equal(saved.disruptions[0].activityKey,'0-gallery');
  assert.equal(saved.disruptions[0].next.appliedActivityKey,saved.activities[0].key);
  assert.equal(saved.bookings[0].status,'confirmed');
  assert.equal(saved.bookings[0].activityKey,'0-gallery');
  assert.match(root.innerHTML,/The disruption report remains open/);

  click('[data-disruption-resolve]',{disruptionResolve:eventKey});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).disruptions[0].status,'resolved');

  const replacementKey=`disruption-backup-${eventKey}`;
  click('[data-action="report-disruption"]',{action:'report-disruption'});
  submit('disruption-form',{kind:'delay',severity:'warning',affected:`activity:${replacementKey}`,day:'0',delayMinutes:'30',title:'Activity starts late',detail:'Updated schedule'});
  saved=JSON.parse(store.get('travelpilot-trip'));
  const delayKey=saved.disruptions.find(item=>item.title==='Activity starts late').key;
  assert.match(root.innerHTML,/Delay adjustment preview/);
  click('[data-disruption-plan]',{disruptionPlan:'delay',disruptionKey:delayKey});
  assert.match(root.innerHTML,/Confirm delay adjustment/);
  assert.equal(JSON.parse(store.get('travelpilot-trip')).activities[0].time,'10:00');
  click('[data-action="apply-disruption-plan"]',{action:'apply-disruption-plan'});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.activities[0].time,'10:30');
  assert.equal(saved.disruptions.find(item=>item.key===delayKey).status,'acknowledged');
  click('[data-disruption-resolve]',{disruptionResolve:delayKey});
  assert.equal(JSON.parse(store.get('travelpilot-trip')).disruptions.find(item=>item.key===delayKey).status,'resolved');

  click('[data-action="report-disruption"]',{action:'report-disruption'});
  submit('disruption-form',{kind:'cancellation',severity:'critical',affected:'booking:gallery-ticket',day:'0',delayMinutes:'',title:'Ticket cancelled',detail:'Provider email'});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.bookings[0].status,'cancelled');
  const cancellationKey=saved.disruptions.find(item=>item.title==='Ticket cancelled').key;
  click('[data-disruption-resolve]',{disruptionResolve:cancellationKey});
  saved=JSON.parse(store.get('travelpilot-trip'));
  assert.equal(saved.bookings[0].status,'resolved');
  assert.equal(saved.disruptions.find(item=>item.key===cancellationKey).status,'resolved');
});
