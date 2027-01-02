import test from 'node:test';
import assert from 'node:assert/strict';
import { tripCountdown, forecastChanges, tripAlerts, tripAlertDetails, convertCurrency, splitBill } from '../travel-tools.js';
import { defaultTrip } from '../planner.js';

const trip={...structuredClone(defaultTrip),start:'2027-05-12',end:'2027-05-13',activities:[],bookings:[]};
const day=(date,code,precipitationProbability=0,wind=0)=>({date,code,precipitationProbability,wind});
test('countdown follows destination calendar dates across midnight and trip boundaries',()=>{
  assert.equal(tripCountdown({...trip,timeZone:'Asia/Tokyo'},new Date('2027-05-10T16:00:00Z')),'1 day until departure');
  assert.equal(tripCountdown(trip,new Date('2027-05-12T12:00:00Z')),'Your trip is underway');
  assert.equal(tripCountdown(trip,new Date('2027-05-14T12:00:00Z')),'Trip completed');
});
test('alerts cover trip dates and saved travel issues; changes compare matching locations',()=>{
  const old={locationKey:'one',days:[day('2027-05-12',0),day('2027-05-14',0)]};
  const current={locationKey:'one',days:[day('2027-05-12',95,80),day('2027-05-14',95)]};
  assert.deepEqual(forecastChanges(old,current,trip),['2027-05-12: Thunderstorms forecast','2027-05-12: Precipitation likely']);
  assert.deepEqual(forecastChanges(old,{...current,locationKey:'two'},trip),[]);
  const withBooking={...trip,bookings:[{name:'Train',status:'cancelled'}]};
  assert.deepEqual(tripAlerts(withBooking,current),['Cancelled booking: Train','2027-05-12: Thunderstorms forecast','2027-05-12: Precipitation likely']);
});
test('alert details identify the booking and itinerary day without changing alert messages',()=>{
  const activities=[{key:'a',name:'Museum',day:1,time:'10:00',duration:90},{key:'b',name:'Lunch',day:1,time:'11:00',duration:60,close:11}];
  const planned={...trip,activities,bookings:[{key:'train',name:'Train',status:'cancelled',day:0},{key:'hotel',name:'Hotel',status:'confirmed',day:0,activityKey:'missing'}]};
  const forecast={days:[day('2027-05-13',95),day('2027-05-14',95)]};
  const details=tripAlertDetails(planned,forecast);
  assert.deepEqual(details.map(item=>item.message),tripAlerts(planned,forecast));
  assert.deepEqual(details.map(({group,date,bookingKey})=>({group,date,bookingKey})),[
    {group:'Bookings',date:'2027-05-12',bookingKey:'train'},
    {group:'Bookings',date:'2027-05-12',bookingKey:'hotel'},
    {group:'Itinerary',date:'2027-05-13',bookingKey:undefined},
    {group:'Itinerary',date:'2027-05-13',bookingKey:undefined},
    {group:'Weather',date:'2027-05-13',bookingKey:undefined}
  ]);
});
test('calculators validate inputs and calculate conversions and equal shares',()=>{
  assert.equal(convertCurrency(100,0.92),92);
  assert.equal(convertCurrency(100,0),null);
  assert.equal(convertCurrency(Infinity,1),null);
  assert.deepEqual(splitBill(120,15,3),{total:138,perPerson:46});
  assert.equal(splitBill(120,15,0),null);
  assert.equal(splitBill(120,-1,3),null);
});


test('alert details point to the affected booking or trip day without changing alert text',()=>{
  const activities=[
    {key:'a',name:'Museum',day:1,time:'09:00',duration:120,open:10},
    {key:'b',name:'Lunch',day:1,time:'10:30',duration:60}
  ];
  const bookings=[{key:'train',name:'Train',status:'cancelled'},
    {key:'tickets',name:'Tickets',status:'confirmed',day:0,activityKey:'a'}];
  const plan={...trip,activities,bookings},forecast={days:[day('2027-05-13',95),day('2027-05-14',95)]};
  const details=tripAlertDetails(plan,forecast);
  assert.deepEqual(details.map(item=>item.message),tripAlerts(plan,forecast));
  assert.deepEqual(details.map(({kind,bookingKey,day})=>({kind,...(bookingKey?{bookingKey}:{}),...(day===undefined?{}:{day})})),[
    {kind:'booking',bookingKey:'train'},{kind:'booking',bookingKey:'tickets'},
    {kind:'day',day:1},{kind:'day',day:1},{kind:'day',day:1}
  ]);
  assert.equal(details.at(-1).message,'2027-05-13: Thunderstorms forecast');
});


test('alerts explain the affected plans and forecast conditions',()=>{
  const activities=[
    {key:'museum',name:'Museum',day:0,time:'09:00',duration:120,open:10},
    {key:'lunch',name:'Lunch',day:0,time:'10:30',duration:60},
    {key:'late',name:'Late stop',day:1,time:'23:30',duration:60}
  ];
  const bookings=[{key:'missing',name:'Tickets',status:'confirmed',day:0,activityKey:'gone'},
    {key:'wrong-day',name:'Table',status:'confirmed',day:1,activityKey:'lunch'}];
  const details=tripAlertDetails({...trip,activities,bookings},{days:[day('2027-05-12',95,80,45)]});
  assert.match(details.find(item=>item.bookingKey==='missing').detail,/no longer in the itinerary/);
  assert.match(details.find(item=>item.bookingKey==='wrong-day').detail,/Lunch is on day 1; this booking is on day 2/);
  assert.match(details.find(item=>item.message.startsWith('Schedule conflict')).detail,/45 minutes too little between plans, allowing for 15 minutes estimated travel/);
  assert.match(details.find(item=>item.message==='Check opening hours: Museum').detail,/estimated 10:00 opening/);
  assert.match(details.find(item=>item.message==='Check opening hours: Late stop').detail,/after midnight/);
  assert.match(details.find(item=>item.message.endsWith('Precipitation likely')).detail,/80% chance/);
  assert.match(details.find(item=>item.message.endsWith('Strong winds forecast')).detail,/45 km\/h/);
});

test('new forecast warnings require comparable earlier observations',()=>{
  const old={locationKey:'one',days:[day('2027-05-12',null,null,0)]};
  const current={locationKey:'one',days:[day('2027-05-12',95,80,45)]};
  assert.deepEqual(forecastChanges(old,current,trip),['2027-05-12: Strong winds forecast']);
  assert.deepEqual(forecastChanges({...old,days:[]},current,trip),[]);
});
