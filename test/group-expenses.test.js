import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, expenseTotal } from '../planner.js';
import { backupText, parseBackup } from '../portability.js';
import { groupLedger, memberInUse, validSplit } from '../group-expenses.js';
import { assistantContext } from '../assistant-context.js';

const groupMembers=[{key:'a',name:'Nora'},{key:'b',name:'Sam'},{key:'c',name:'Private group name'}];
const expenses=[
  {key:'x',name:'Dinner',amount:10,day:0,split:{payer:'a',participants:['a','b','c']}},
  {key:'y',name:'Shared tickets',amount:6.25,day:1,split:{payer:'b',participants:['a','c']}},
  {key:'z',name:'Unsplit snack',amount:3.75,day:1},
];

test('group balances reconcile uneven cents and a payer outside the split',()=>{
  const trip={...defaultTrip,groupMembers,expenses};
  const ledger=groupLedger(trip);
  assert.equal(ledger.sharedCents,1625);
  assert.equal(ledger.sharedCount,2);
  assert.deepEqual(ledger.rows.map(row=>[row.paid,row.share,row.balance]),[[1000,647,353],[625,333,292],[0,645,-645]]);
  assert.deepEqual(ledger.transfers,[{from:'c',to:'a',cents:353},{from:'c',to:'b',cents:292}]);
  assert.equal(expenseTotal(trip),20);
  assert.equal(expenseTotal(trip,1),10);
  assert.ok(!validSplit('b',['a','a'],groupMembers));
  assert.ok(!validSplit('b',['unknown'],groupMembers));
});

test('recorded payments settle balances without adding to expenses',()=>{
  const trip={...defaultTrip,groupMembers,expenses};
  const transfers=groupLedger(trip).transfers;
  const paid={...trip,groupPayments:transfers.map((item,index)=>({...item,key:'payment-'+index}))};
  assert.deepEqual(groupLedger(paid).transfers,[]);
  assert.ok(groupLedger(paid).rows.every(row=>row.balance===0));
  assert.equal(expenseTotal(paid),expenseTotal(trip));
  assert.equal(memberInUse({...paid,expenses:[]},'c'),true);
  assert.deepEqual(groupLedger({...paid,groupPayments:paid.groupPayments.slice(1)}).transfers,[transfers[0]]);
});

test('backups preserve split records and reject duplicate or dangling travelers',()=>{
  const trip={...defaultTrip,groupMembers,expenses,groupPayments:[{key:'pay',from:'c',to:'a',cents:353}]};
  const restored=parseBackup(backupText(trip));
  assert.deepEqual(restored.groupMembers,groupMembers);
  assert.deepEqual(restored.expenses,expenses);
  assert.deepEqual(restored.groupPayments,trip.groupPayments);
  assert.deepEqual(parseBackup(backupText({...defaultTrip,expenses:[expenses[2]]})).expenses,[expenses[2]]);
  assert.throws(()=>parseBackup(backupText({...trip,groupMembers:groupMembers.slice(1)})),/valid TravelPilot backup/);
  assert.throws(()=>parseBackup(backupText({...trip,expenses:[{...expenses[0],split:{payer:'a',participants:['b','b']}}]})),/valid TravelPilot backup/);
  assert.throws(()=>parseBackup(backupText({...trip,groupPayments:[{...trip.groupPayments[0],cents:1.5}]})),/valid TravelPilot backup/);
  assert.doesNotMatch(JSON.stringify(assistantContext(trip,0)),/Private group name|participants|groupPayments|Shared tickets/);
});
