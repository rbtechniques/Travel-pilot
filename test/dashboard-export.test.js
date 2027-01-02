import test from 'node:test';
import assert from 'node:assert/strict';
import { finalTripSummary, offlineDashboardHtml } from '../dashboard-export.js';
import { defaultTrip, buildItinerary } from '../planner.js';

test('final trip summary includes real itinerary, costs, bookings and caveats',()=>{
  const trip={...structuredClone(defaultTrip),activities:buildItinerary(structuredClone(defaultTrip)),bookings:[{key:'train',name:'Train ticket',status:'confirmed',day:0,time:'09:30'}]};
  const summary=finalTripSummary(trip);
  assert.match(summary,/Lisbon, Portugal/);
  assert.match(summary,/Estimated total: \$902/);
  assert.match(summary,/Day 1/);
  assert.match(summary,/Train ticket \(confirmed\)/);
  assert.match(summary,/Confirm availability/);
});

test('offline dashboard escapes untrusted text and includes day and backup sections',()=>{
  const trip={...structuredClone(defaultTrip),activities:[{key:'a',name:'<Gallery>',area:'Baixa & <Center>',day:0,time:'10:00',duration:60,cost:12,backup:'<Café>'}],bookings:[{key:'b',name:'<Train>',status:'confirmed',day:0,time:'09:30',reference:'R<1'}]};
  const html=offlineDashboardHtml(trip);
  assert.match(html,/<!doctype html>/);
  assert.match(html,/&lt;Gallery&gt;/);
  assert.doesNotMatch(html,/name='*<Gallery>/);
  assert.match(html,/Baixa &amp; &lt;Center&gt;/);
  assert.match(html,/&lt;Café&gt;/);
  assert.match(html,/&lt;Train&gt;/);
  assert.match(html,/Reference: R&lt;1/);
  assert.match(html,/Backup options/);
});
