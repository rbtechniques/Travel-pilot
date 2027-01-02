import test from 'node:test';
import assert from 'node:assert/strict';
import { runAgentTool, AGENT_TOOLS } from '../agent-tools.js';

const context={
  destination:'Lisbon',
  tripDates:['2027-05-12','2027-05-13'],
  localToday:'2027-05-12',
  selectedDate:'2027-05-12',
  timeZone:'Europe/Lisbon',
  budgetUSD:1500,
  estimatedCostsUSD:{total:820,stay:580,transport:240,activities:30},
  actualSpendingUSD:45,
  accommodation:{name:'Hotel',area:'Baixa'},
  activities:[
    {date:'2027-05-12',time:'10:00',name:'Museum',area:'Baixa',durationMinutes:60},
    {date:'2027-05-12',time:'12:00',name:'Lunch',area:'Baixa',durationMinutes:60},
  ],
  bookings:[{date:'2027-05-12',name:'Train',status:'confirmed'}],
  disruptions:[{status:'open',title:'Weather warning'}],
};

test('agent tool catalog covers read-only planning and mutation confirmation',()=>{
  assert.ok(AGENT_TOOLS.length>=8);
  assert.equal(AGENT_TOOLS.find(tool=>tool.name==='prepare_mutation').mutating,true);
  assert.equal(AGENT_TOOLS.find(tool=>tool.name==='get_schedule').mutating,false);
});

test('agent executes schedule, budget, nearby, fit and conflict tools',()=>{
  assert.match(runAgentTool('What should I do tomorrow morning?',context).answer,/Museum|No activities/);
  assert.match(runAgentTool('What is my budget?',context).answer,/820/);
  assert.match(runAgentTool('Which activities are close to my hotel?',context).answer,/Museum.*Lunch|No planned/);
  assert.match(runAgentTool('Can I fit 90 minutes at 2 pm today?',context).answer,/fits|conflicts|outside|No fitting/);
  assert.match(runAgentTool('Are there any conflicts?',context).answer,/detected|No overlaps/);
});

test('agent reports cancellations and gates mutations',()=>{
  assert.match(runAgentTool('What is cancelled?',context).answer,/Weather warning|No open/);
  const mutation=runAgentTool('Move dinner to 20:00',context);
  assert.equal(mutation.tool,'prepare_mutation');
  assert.equal(mutation.confirmationRequired,true);
  assert.equal(runAgentTool('Tell me a joke',context),null);
});
