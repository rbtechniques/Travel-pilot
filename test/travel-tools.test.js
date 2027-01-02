import test from 'node:test';
import assert from 'node:assert/strict';
import { tripCountdown, forecastChanges, tripAlerts, convertCurrency, splitBill } from '../travel-tools.js';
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
test('calculators validate inputs and calculate conversions and equal shares',()=>{
  assert.equal(convertCurrency(100,0.92),92);
  assert.equal(convertCurrency(100,0),null);
  assert.equal(convertCurrency(Infinity,1),null);
  assert.deepEqual(splitBill(120,15,3),{total:138,perPerson:46});
  assert.equal(splitBill(120,15,0),null);
  assert.equal(splitBill(120,-1,3),null);
});
