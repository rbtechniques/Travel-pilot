import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, buildItinerary, daysBetween, conflicts, totals, answerQuestion } from '../planner.js';

test('builds area-grouped schedules within the dates and opening windows', () => {
  const trip=structuredClone(defaultTrip); const activities=buildItinerary(trip);
  assert.ok(activities.length > 0);
  assert.ok(activities.every(a=>a.day>=0 && a.day<5 && Number(a.time.slice(0,2))>=a.open && Number(a.time.slice(0,2))*60+Number(a.time.slice(3))+a.duration<=a.close*60));
  assert.deepEqual(conflicts(activities), []);
  assert.equal(daysBetween('2028-02-28','2028-03-01'),3);
});

test('prioritizes interests within available activity budget and excludes cancelled items', () => {
  const trip={...structuredClone(defaultTrip), budget:250, hotelCost:0, transportCost:240, interests:['Food & drink'], excluded:['pasteis']};
  const activities=buildItinerary(trip);
  assert.ok(activities.reduce((n,a)=>n+a.cost,0)<=10);
  assert.ok(!activities.some(a=>a.id==='pasteis'));
});

test('flags insufficient travel time and calculates costs', () => {
  const trip={...structuredClone(defaultTrip),activities:[{name:'A',day:0,time:'10:00',duration:60,cost:10,x:0,y:0},{name:'B',day:0,time:'11:05',duration:60,cost:20,x:1,y:0}]};
  assert.equal(conflicts(trip.activities).length,1);
  assert.deepEqual(totals(trip),{activities:30,stay:580,transport:240,total:850});
  assert.match(answerQuestion('Can I fit this activity?',trip,0),/conflict/);
});

test('creates editable generic suggestions for other destinations', () => {
  const trip={...structuredClone(defaultTrip),destination:'Kyoto, Japan',excluded:[]};
  const activities=buildItinerary(trip);
  assert.ok(activities.some(a=>a.name.includes('Kyoto')));
  assert.ok(activities.every(a=>a.area==='Confirm location'));
});
