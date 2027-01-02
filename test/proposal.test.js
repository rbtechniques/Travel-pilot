import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultTrip,dailyTotals} from '../planner.js';
import {parseProposal,evaluateProposal} from '../proposal.js';

const idea={date:'2027-05-12',time:'10:00',durationMinutes:60,estimatedCostUSD:40,name:'Gallery',area:'Baixa',description:'Explore art',backup:'Visit a cafe'};
const proposal={summary:'A relaxed visit',activities:[idea]};

test('proposal review finds conflicts and costs without mutating the existing plan',()=>{
  const trip={...structuredClone(defaultTrip),budget:50,hotelCost:0,transportCost:0,activities:[{key:'booked',custom:true,day:0,time:'09:00',duration:60,cost:20,name:'Booked activity'}]};
  const before=structuredClone(trip);
  const preview=evaluateProposal(trip,proposal,[0]);
  assert.equal(preview.issues.length,1);
  assert.equal(preview.total,60);
  assert.deepEqual(trip,before);
  assert.equal(evaluateProposal(trip,proposal,[]).issues.length,0);
  assert.equal(evaluateProposal(trip,{summary:'',activities:[{...idea,estimatedCostUSD:null}]},[0]).unknown,1);
  const unknownTravel={...trip,transportUnknown:2};
  assert.equal(evaluateProposal(unknownTravel,proposal,[]).unknown,2);
  assert.equal(dailyTotals(unknownTravel,0).unknown,2);
});

test('proposal categories are preserved and untrusted categories are rejected',()=>{
  assert.equal(parseProposal({summary:'',activities:[{...idea,category:'Food & drink'}]}).activities[0].category,'Food & drink');
  assert.equal(parseProposal(proposal).activities[0].category,'Experience');
  assert.throws(()=>parseProposal({summary:'',activities:[{...idea,category:'Hotel'}]}),/category/);
});

test('invalid or out-of-trip model output cannot become a proposed plan',()=>{
  assert.throws(()=>parseProposal({summary:'',activities:[{...idea,time:'25:00'}]}));
  assert.throws(()=>parseProposal({summary:'',activities:[{...idea,estimatedCostUSD:-1}]}));
  assert.throws(()=>parseProposal({summary:'',activities:[{...idea,durationMinutes:2000}]}));
  assert.throws(()=>parseProposal({summary:'',activities:Array(32).fill(idea)}));
  assert.throws(()=>evaluateProposal({...structuredClone(defaultTrip),activities:[]},{summary:'',activities:[{...idea,date:'2027-06-01'}]},[0]),/outside/);
});

test('alternative review removes only the unavailable stop from conflict and cost calculations',async()=>{
  const {evaluateAlternative,makeBackupActivity}=await import('../proposal.js');
  const old={key:'0-museum',id:'museum',name:'Museum',day:0,time:'10:00',duration:60,cost:35,area:'Old',backup:'New',x:1,y:2,open:9,close:17};
  const other={key:'other',name:'Lunch',day:0,time:'12:00',duration:60,cost:15};
  const trip={...structuredClone(defaultTrip),end:defaultTrip.start,hotelCost:0,transportCost:0,activities:[old,other],bookings:[{key:'booking',activityKey:old.key}]};
  const proposed={summary:'Options',activities:[{...idea,time:'10:00',estimatedCostUSD:10},{...idea,name:'Conflict',time:'12:00',estimatedCostUSD:20}]};
  const first=evaluateAlternative(trip,proposed,[0],old.key);
  assert.equal(first.issues.length,0);
  assert.equal(first.total,25);
  assert.equal(first.linkedBookings.length,1);
  assert.equal(evaluateAlternative(trip,proposed,[1],old.key).issues.length,1);
  assert.equal(evaluateAlternative(trip,proposed,[],old.key).total,50);
  assert.throws(()=>evaluateAlternative(trip,proposed,[0,1],old.key),/one alternative/);
  assert.throws(()=>evaluateAlternative(trip,proposed,[0],'missing'),/no longer/);
  const backup=makeBackupActivity(old,'new');
  assert.equal(backup.area,'Confirm location');
  assert.equal(backup.time,old.time);
  assert.equal(backup.cost,null);
  assert.equal(backup.x,undefined);
  assert.equal(backup.close,undefined);
  assert.equal(trip.activities[0],old);
});
