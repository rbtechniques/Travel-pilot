import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAutomation, AUTOMATION_MODES, automationCanReplaceFreeActivity, previewAutomationReplacement } from '../automation.js';
import { defaultTrip } from '../planner.js';

test('automation policy defaults and validates modes',()=>{
  assert.deepEqual(normalizeAutomation(null),{mode:'notify',spendingLimit:0});
  assert.deepEqual(normalizeAutomation({mode:'replace_free',spendingLimit:25}),{mode:'replace_free',spendingLimit:25});
  assert.deepEqual(normalizeAutomation({mode:'unknown',spendingLimit:-5}),{mode:'notify',spendingLimit:0});
  assert.equal(AUTOMATION_MODES.length,4);
});

test('only free activities with backups and no active linked booking can be replaced',()=>{
  const trip={...structuredClone(defaultTrip),automation:{mode:'replace_free',spendingLimit:0},activities:[
    {key:'free',custom:false,name:'Free stop',day:0,time:'10:00',duration:60,cost:0,backup:'Free backup'},
    {key:'paid',custom:false,name:'Paid stop',day:0,time:'12:00',duration:60,cost:20,backup:'Paid backup'},
  ],bookings:[{key:'linked',activityKey:'paid',status:'confirmed'}]};
  assert.equal(automationCanReplaceFreeActivity(trip,trip.activities[0]).allowed,true);
  assert.equal(automationCanReplaceFreeActivity(trip,trip.activities[1]).reason,'paid');
  trip.automation.mode='suggest';
  assert.equal(automationCanReplaceFreeActivity(trip,trip.activities[0]).reason,'policy');
  trip.automation.mode='replace_free';
  trip.bookings.push({key:'free-link',activityKey:'free',status:'confirmed'});
  assert.equal(automationCanReplaceFreeActivity(trip,trip.activities[0]).reason,'linked_booking');
});

test('automation preview creates a transaction without applying it',()=>{
  const trip={...structuredClone(defaultTrip),automation:{mode:'replace_free',spendingLimit:0},activities:[
    {key:'free',custom:false,name:'Free stop',day:0,time:'10:00',duration:60,cost:0,backup:'Visit the garden'},
  ],bookings:[]};
  const preview=previewAutomationReplacement(trip,'free');
  assert.equal(preview.allowed,true);
  assert.equal(preview.replacement.name,'Visit the garden');
  assert.equal(preview.transaction.afterActivities[0].name,'Visit the garden');
  assert.equal(trip.activities[0].name,'Free stop');
  assert.equal(previewAutomationReplacement(trip,'missing').allowed,false);
});
