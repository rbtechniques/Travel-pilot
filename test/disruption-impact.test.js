import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip } from '../planner.js';
import { getDisruptionImpact, previewDisruptionPlan } from '../disruption-impact.js';
import { applyItineraryTransaction } from '../itinerary-transactions.js';

test('disruption impact resolves a linked activity and booking without mutating trip data',()=>{
  const trip={...structuredClone(defaultTrip),
    activities:[{key:'0-gallery',id:'gallery',custom:false,name:'Gallery',day:0,time:'10:00',duration:60,cost:18,backup:'Visit the garden'}],
    bookings:[{key:'ticket',name:'Gallery ticket',kind:'activity',status:'confirmed',day:0,activityKey:'0-gallery'}],
    disruptions:[{key:'closed',kind:'closure',status:'open',bookingKey:'ticket',day:0,title:'Gallery closed'}],
  };
  const impact=getDisruptionImpact(trip,'closed');
  assert.equal(impact.activity.name,'Gallery');
  assert.equal(impact.booking.name,'Gallery ticket');
  assert.deepEqual(impact.linkedBookings.map(item=>item.key),['ticket']);

  const preview=previewDisruptionPlan(trip,'closed','backup');
  assert.equal(preview.ok,true);
  assert.equal(preview.transaction.afterTrip.activities[0].name,'Visit the garden');
  assert.equal(preview.transaction.afterTrip.activities[0].cost,null);
  assert.deepEqual(preview.transaction.afterTrip.excluded,['gallery']);
  assert.equal(preview.transaction.afterTrip.bookings[0].activityKey,'0-gallery');
  assert.equal(trip.activities[0].name,'Gallery');
  assert.equal(applyItineraryTransaction(trip,preview.transaction).ok,true);
});

test('delay preview shifts later activities but does not apply the proposed schedule',()=>{
  const trip={...structuredClone(defaultTrip),
    activities:[
      {key:'train-stop',custom:true,name:'Train arrival',day:0,time:'10:00',duration:30,cost:0},
      {key:'museum',custom:true,name:'Museum',day:0,time:'11:00',duration:60,cost:12},
    ],
    bookings:[{key:'train',name:'Train',kind:'transport',status:'confirmed',day:0,activityKey:'train-stop'}],
    disruptions:[{key:'late',kind:'delay',status:'open',bookingKey:'train',activityKey:'train-stop',day:0,title:'Train delayed',next:{delayMinutes:30}}],
  };
  const preview=previewDisruptionPlan(trip,'late','delay');
  assert.equal(preview.ok,true);
  assert.deepEqual(preview.changes.map(item=>item.to),['10:30','11:15']);
  assert.deepEqual(preview.transaction.afterTrip.activities.map(item=>item.time),['10:30','11:15']);
  assert.equal(trip.activities[0].time,'10:00');
  assert.equal(preview.transaction.afterTrip.bookings[0].status,'confirmed');
});

test('impact reports missing alternatives and refuses stale or unsupported delays',()=>{
  const trip={...structuredClone(defaultTrip),
    activities:[{key:'activity',custom:true,name:'Walk',day:0,time:'10:00',duration:60,cost:0,backup:''}],
    disruptions:[{key:'closed',kind:'closure',status:'open',activityKey:'activity',title:'Closed'}],
  };
  assert.equal(previewDisruptionPlan(trip,'closed','backup').error,'no_backup');
  assert.equal(previewDisruptionPlan(trip,'closed','delay').error,'invalid_delay');
  assert.equal(getDisruptionImpact(trip,'missing'),null);
});
