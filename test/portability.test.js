import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultTrip,buildItinerary,conflicts} from '../planner.js';
import {availableSlots,calendarText,backupText,parseBackup} from '../portability.js';

function sample() {
  const trip=structuredClone(defaultTrip);
  trip.activities=buildItinerary(trip);
  trip.packing=[{key:'pack-1',name:'Passport',done:true}];
  trip.expenses=[{key:'expense-1',name:'Lunch',day:1,amount:18.5}];
  trip.travelerDetails=[{key:'traveler-1',name:'Alex Morgan',relationship:'Partner',dateOfBirth:'1990-04-12',nationality:'Canadian',email:'alex@example.com',phone:'+1 416 555 0100',notes:'Vegetarian'}];
  return trip;
}

test('suggests distinct gaps with travel buffers and excludes an edited activity',()=>{
  const events=[{key:'a',name:'A',day:0,time:'10:30',duration:60},{key:'b',name:'B',day:0,time:'13:00',duration:60}];
  const slots=availableSlots(events,0,60);
  assert.deepEqual(slots,['09:00','11:45','14:15']);
  for(const time of slots) assert.deepEqual(conflicts([...events,{key:'new',name:'New',day:0,time,duration:60}]),[]);
  assert.deepEqual(availableSlots(events,0,60,'a'),['09:00','14:15']);
  assert.deepEqual(availableSlots(events,0,0),[]);
});

test('calendar exports floating local times, escapes text, folds UTF-8 lines and rolls over midnight',()=>{
  const trip=sample();trip.activities=[{key:'a',name:'Museum, café; '+ 'é'.repeat(50),day:0,time:'23:30',duration:60,area:'A, B',description:'Line one\nLine two',backup:'Plan B'}];
  const calendar=calendarText(trip,new Date('2027-01-01T01:02:03Z'));
  assert.match(calendar,/DTSTAMP:20270101T010203Z/);
  assert.match(calendar,/DTSTART:20270512T233000\r\n/);
  assert.match(calendar,/DTEND:20270513T003000\r\n/);
  assert.match(calendar,/SUMMARY:Museum\\, café\\;/);
  assert.match(calendar.replace(/\r\n /g,''),/Line one\\nLine two/);
  assert.ok(calendar.split('\r\n').every(line=>new TextEncoder().encode(line).length<=75));
});

test('backup round trips trip details and rejects unsafe or invalid data',()=>{
  const trip=sample(), restored=parseBackup(backupText(trip));
  assert.equal(restored.destination,trip.destination);
  assert.deepEqual(restored.packing,trip.packing);
  assert.deepEqual(restored.expenses,trip.expenses);
  assert.deepEqual(restored.travelerDetails,trip.travelerDetails);
  assert.equal(restored.activities[0].name,trip.activities[0].name);
  assert.throws(()=>parseBackup('{bad'));
  const invalid=JSON.parse(backupText(trip));invalid.trip.activities[0].day=500;
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
  invalid.trip.activities[0].day=0;invalid.trip.activities[0].duration='<img src=x>';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
  invalid.trip.activities[0].duration=60;invalid.trip.activities[0].image='javascript:alert(1)';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
});

test('backups preserve boarding details and bounded outbound and return estimates',()=>{
  const trip={...sample(),boarding:'Delhi, India',transport:'Train outbound · Bus return',transportCost:18,transportUnknown:1,travelCosts:{outbound:{mode:'train',costUSD:18},return:{mode:'bus',costUSD:null}}};
  const restored=parseBackup(backupText(trip));
  assert.equal(restored.boarding,trip.boarding);
  assert.deepEqual(restored.travelCosts,trip.travelCosts);
  assert.equal(restored.transportUnknown,1);
  const invalid=JSON.parse(backupText(trip));invalid.trip.travelCosts.return.mode='teleport';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)),/valid TravelPilot backup/);
});

test('backups retain bookings and accept older backups without them',()=>{
  const trip=sample();
  trip.bookings=[{key:'booking-1',name:'Rail ticket',kind:'transport',status:'cancelled',day:0,time:'09:30',reference:'ABC',notes:'Platform TBD',activityKey:''}];
  assert.deepEqual(parseBackup(backupText(trip)).bookings,trip.bookings);
  const older=sample();
  assert.deepEqual(parseBackup(backupText(older)).bookings,[]);
  const invalid=JSON.parse(backupText(trip));invalid.trip.bookings[0].status='unknown';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
  invalid.trip.bookings[0].status='confirmed';invalid.trip.bookings[0].day=100;
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
});

test('backups preserve provider-neutral booking and disruption models',()=>{
  const trip=sample();
  trip.bookings=[{key:'booking-1',name:'Rail ticket',kind:'transport',status:'cancelled',day:0,time:'09:30',reference:'ABC',externalId:'provider-123',provider:'rail',lastCheckedAt:'2027-01-01T10:00:00.000Z',cancellationPolicy:'Refundable before departure.',price:{amount:42,currency:'USD',confirmed:true},notes:'Platform TBD',activityKey:''}];
  trip.disruptions=[{key:'disruption-1',kind:'cancellation',status:'open',severity:'critical',source:'provider',bookingKey:'booking-1',activityKey:'',day:0,detectedAt:'2027-01-01T10:05:00.000Z',resolvedAt:null,title:'Rail ticket cancelled',detail:'Review onward travel.',previous:{status:'confirmed'},next:{status:'cancelled'}}];
  const restored=parseBackup(backupText(trip));
  assert.deepEqual(restored.bookings,trip.bookings);
  assert.deepEqual(restored.disruptions,trip.disruptions);
  const invalid=JSON.parse(backupText(trip));
  invalid.trip.bookings[0].provider='unknown';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
  invalid.trip.bookings[0].provider='rail';
  invalid.trip.disruptions[0].kind='unknown';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
});

test('backup preserves timezone and old backups default to device timezone',()=>{
  const trip=sample();trip.timeZone='Asia/Tokyo';
  assert.equal(parseBackup(backupText(trip)).timeZone,'Asia/Tokyo');
  const old=JSON.parse(backupText(trip));delete old.trip.timeZone;
  assert.equal(parseBackup(JSON.stringify(old)).timeZone,'');
  old.trip.timeZone='Invalid/Timezone';
  assert.throws(()=>parseBackup(JSON.stringify(old)));
});

test('backups preserve automation policy and reject unknown modes',()=>{
  const trip=sample();trip.automation={mode:'replace_free',spendingLimit:40};
  const restored=parseBackup(backupText(trip));
  assert.deepEqual(restored.automation,trip.automation);
  const invalid=JSON.parse(backupText(trip));invalid.trip.automation.mode='unknown';
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
});

test('nightly stay overrides survive backups and reject duplicate or out-of-range dates',()=>{
  const trip=sample();trip.stays=[{date:'2027-05-13',name:'Riverside',area:'Baixa',cost:90}];
  assert.deepEqual(parseBackup(backupText(trip)).stays,trip.stays);
  const data=JSON.parse(backupText(trip));data.trip.stays.push({...trip.stays[0]});
  assert.throws(()=>parseBackup(JSON.stringify(data)));
  data.trip.stays.pop();data.trip.stays[0].date=trip.end;
  assert.throws(()=>parseBackup(JSON.stringify(data)));
});
