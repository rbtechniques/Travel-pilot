import test from 'node:test';
import assert from 'node:assert/strict';
import { createItineraryTransaction, previewItineraryRebuild, applyItineraryTransaction, undoItineraryTransaction } from '../itinerary-transactions.js';
import { defaultTrip } from '../planner.js';

test('rebuild preview separates added, removed and moved stops',()=>{
  const trip={...structuredClone(defaultTrip),activities:[
    {key:'fixed',custom:true,name:'Fixed lunch',day:0,time:'12:00',duration:60,cost:20,area:'Baixa'},
    {key:'old-auto',custom:false,name:'Old stop',day:1,time:'10:00',duration:60,cost:10,area:'Alfama'},
  ]};
  const report={suggestions:[{key:'new-auto',custom:false,name:'New stop',day:0,time:'09:00',duration:90,cost:null,area:'Baixa'}],unplanned:[{name:'Could not fit',reason:'schedule'}],fixedCount:1};
  const preview=previewItineraryRebuild(trip,report);
  assert.equal(preview.changes.added.length,1);
  assert.equal(preview.changes.removed.length,1);
  assert.equal(preview.changes.moved.length,0);
  assert.equal(preview.impact.conflictCount,0);
  assert.equal(preview.report.fixedCount,1);
});

test('transactions reject stale trips and can be applied and undone',()=>{
  const trip={...structuredClone(defaultTrip),activities:[{key:'a',custom:true,name:'A',day:0,time:'10:00',duration:60,cost:0,area:'Baixa'}]};
  const next=[{key:'a',custom:true,name:'A',day:0,time:'11:00',duration:60,cost:0,area:'Baixa'}];
  const transaction=createItineraryTransaction(trip,next,{kind:'delay',label:'Move A'});
  assert.equal(transaction.changes.moved.length,1);
  assert.equal(applyItineraryTransaction({...trip,hotel:'Changed'},transaction).ok,false);
  const applied=applyItineraryTransaction(trip,transaction);
  assert.equal(applied.ok,true);
  assert.equal(applied.trip.activities[0].time,'11:00');
  const undone=undoItineraryTransaction(applied.trip,transaction);
  assert.equal(undone.ok,true);
  assert.equal(undone.trip.activities[0].time,'10:00');
});
