import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTrip, buildItinerary, daysBetween, conflicts, totals, answerQuestion } from '../planner.js';

test('builds area-grouped schedules within the dates and opening windows', () => {
  const trip=structuredClone(defaultTrip); const activities=buildItinerary(trip);
  assert.ok(activities.length > 0);
  assert.ok(activities.every(a=>a.day>=0 && a.day<5 && Number(a.time.slice(0,2))>=a.open && Number(a.time.slice(0,2))*60+Number(a.time.slice(3))+a.duration<=a.close*60));
  assert.deepEqual(conflicts(activities), []);
  const belem=activities.filter(a=>a.area==='Belém');
  assert.ok(new Set(belem.map(a=>a.day)).size<belem.length);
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

test('daily totals reconcile with the trip and expose unknown costs', async () => {
  const { dailyTotals } = await import('../planner.js');
  const trip={...structuredClone(defaultTrip), activities:[{day:0,cost:20},{day:1,cost:null},{day:4,cost:15}]};
  const daily=Array.from({length:5},(_,day)=>dailyTotals(trip,day));
  assert.equal(daily.reduce((sum,entry)=>sum+entry.total,0),totals(trip).total);
  assert.equal(daily[0].transport,240);
  assert.equal(daily[4].stay,0);
  assert.equal(daily[1].unknown,1);
});

test('exports days, backup options and unknown costs', async () => {
  const { itineraryText } = await import('../planner.js');
  const trip={...structuredClone(defaultTrip), activities:[{day:0,time:'10:30',name:'A walk',duration:60,area:'Alfama',cost:null,backup:'Museum'}]};
  const text=itineraryText(trip);
  assert.match(text,/DAY 1 — 2027-05-12/);
  assert.match(text,/A walk.*Cost TBD/);
  assert.match(text,/Backup: Museum/);
  assert.match(text,/DAY 5 — 2027-05-16/);
});

test('previews a delay with travel buffers without changing the original schedule', async () => {
  const {previewDelay} = await import('../planner.js');
  const activities=[{key:'a',name:'First',day:0,time:'09:00',duration:60,x:0,y:0,open:8,close:18},{key:'b',name:'Second',day:0,time:'10:15',duration:60,x:1,y:0,open:8,close:18},{key:'c',name:'Another day',day:1,time:'10:00',duration:60}];
  const result=previewDelay(activities,'a',30);
  assert.deepEqual(result.changes.map(c=>[c.key,c.from,c.to]),[['a','09:00','09:30'],['b','10:15','10:40']]);
  assert.equal(activities[0].time,'09:00');
  assert.equal(previewDelay(activities,'a',600).error.includes('closing time'),true);
  assert.match(previewDelay(activities,'missing',30).error,/no longer exists/);
});

test('warns for known opening hours and keeps actual spending separate from estimates', async () => {
  const {openingWarnings,expenseTotal}=await import('../planner.js');
  const activities=[{name:'Late',day:0,time:'17:30',duration:60,open:9,close:18},{name:'Unknown hours',day:0,time:'10:00',duration:60}];
  assert.deepEqual(openingWarnings(activities).map(a=>a.name),['Late']);
  assert.match(answerQuestion('Are there any conflicts?',{...structuredClone(defaultTrip),activities}),/opening hours for Late/);
  const trip={...structuredClone(defaultTrip),activities:[],expenses:[{day:0,amount:10.25},{day:1,amount:5.10}]};
  assert.equal(expenseTotal(trip),15.35);
  assert.equal(expenseTotal(trip,0),10.25);
  assert.equal(totals(trip).total,820);
  assert.match(answerQuestion('How much have I spent?',trip),/15.35/);
});

test('rebuilding fits suggestions around saved activities without spending their budget', async () => {
  const {planItinerary,minutes} = await import('../planner.js');
  const fixed={key:'custom-fixed',custom:true,name:'Reservation',day:0,time:'10:00',duration:240,area:'Belém',x:0,y:5,cost:35};
  const trip={...structuredClone(defaultTrip),end:defaultTrip.start,budget:45,hotelCost:0,transportCost:0,activities:[fixed]};
  const before=structuredClone(trip);
  const plan=planItinerary(trip);
  assert.deepEqual(trip,before);
  assert.equal(plan.fixedCount,1);
  assert.ok(plan.suggestions.length>0);
  assert.ok(plan.suggestions.reduce((sum,a)=>sum+Number(a.cost||0),0)<=10);
  assert.deepEqual(conflicts([fixed,...plan.suggestions]),[]);
  assert.ok(plan.suggestions.every(a=>minutes(a.time)>=a.open*60 && minutes(a.time)+a.duration<=a.close*60));
  assert.ok(plan.unplanned.some(a=>a.reason==='budget'));
});

test('rebuild reports schedule limits and leaves existing conflicts untouched', async () => {
  const {planItinerary} = await import('../planner.js');
  const fixed=[{key:'a',custom:true,name:'A',day:0,time:'08:00',duration:720,cost:0},{key:'b',custom:true,name:'B',day:0,time:'12:00',duration:60,cost:0}];
  const trip={...structuredClone(defaultTrip),end:defaultTrip.start,budget:1000,hotelCost:0,transportCost:0,activities:fixed};
  const plan=planItinerary(trip);
  assert.ok(plan.unplanned.some(a=>a.reason==='schedule'));
  assert.equal(conflicts(fixed).length,1);
  assert.ok(conflicts([...fixed,...plan.suggestions]).every(pair=>pair.every(a=>a.custom)));
  assert.equal(fixed[0].time,'08:00');
});

test('fixed plans over budget remain in place without adding paid suggestions', async () => {
  const {planItinerary} = await import('../planner.js');
  const fixed={key:'custom',custom:true,name:'Booking',day:0,time:'10:00',duration:60,cost:500};
  const trip={...structuredClone(defaultTrip),end:defaultTrip.start,budget:100,hotelCost:0,transportCost:0,activities:[fixed]};
  const plan=planItinerary(trip);
  assert.equal(plan.fixedCount,1);
  assert.ok(plan.suggestions.every(a=>!a.cost));
  assert.ok(plan.unplanned.some(a=>a.reason==='budget'));
});

test('booking alerts, assistant answers and text export reflect tracked reservations', async () => {
  const {bookingAlerts,bookingMismatches,itineraryText}=await import('../planner.js');
  const trip={...structuredClone(defaultTrip),activities:[{key:'walk',name:'Walk',day:1,time:'10:00',duration:60,area:'Alfama',cost:0}],bookings:[{key:'b',name:'Gallery tickets',kind:'activity',status:'cancelled',day:1,time:'10:00',reference:'SECRET',notes:'private note',activityKey:'walk'}]};
  assert.equal(bookingAlerts(trip).length,1);
  assert.match(answerQuestion('What happens if my booking is cancelled?',trip),/Gallery tickets/);
  const text=itineraryText(trip);
  assert.match(text,/Gallery tickets \(cancelled\)/);
  assert.doesNotMatch(text,/SECRET|private note/);
  trip.bookings[0].status='confirmed';trip.bookings[0].day=0;
  assert.equal(bookingMismatches(trip).length,1);
  assert.match(answerQuestion('Are there any conflicts?',trip),/Review bookings: Gallery tickets/);
  trip.bookings[0].activityKey='missing';
  assert.equal(bookingMismatches(trip).length,1);
  assert.match(answerQuestion('What are my bookings?',trip),/Gallery tickets/);
  trip.bookings[0].status='resolved';
  assert.equal(bookingAlerts(trip).length,0);
  assert.equal(bookingMismatches(trip).length,0);
});


test('rebuilding does not duplicate a saved suggestion after exclusions are reset', async () => {
  const {planItinerary}=await import('../planner.js');
  const trip={...structuredClone(defaultTrip),excluded:[],activities:[{key:'0-belem',id:null,custom:true,name:'Belém Tower & waterfront',day:0,time:'10:00',duration:120,cost:8,x:0,y:5}]};
  const plan=planItinerary(trip);
  assert.ok(!plan.suggestions.some(item=>item.id==='belem'));
});

test('today and tomorrow follow the trip timezone across date and DST boundaries', async () => {
  const {localDate,validTimeZone}=await import('../planner.js');
  const trip={...structuredClone(defaultTrip),start:'2027-03-13',end:'2027-03-15',timeZone:'America/Los_Angeles',activities:[{name:'Early walk',day:1,time:'08:00',duration:60},{name:'Afternoon visit',day:1,time:'14:00',duration:60}]};
  const now=new Date('2027-03-14T06:30:00Z');
  assert.match(answerQuestion('What should I do tomorrow morning?',trip,0,now),/Early walk/);
  assert.doesNotMatch(answerQuestion('What should I do tomorrow morning?',trip,0,now),/Afternoon visit/);
  assert.equal(localDate(new Date('2027-03-14T09:59:00Z'),'America/Los_Angeles'),'2027-03-14');
  assert.equal(localDate(new Date('2027-03-14T10:01:00Z'),'America/Los_Angeles'),'2027-03-14');
  assert.equal(localDate(now,'Asia/Tokyo'),'2027-03-14');
  assert.equal(validTimeZone('Not/A_Zone'),false);
  assert.equal(validTimeZone(''),true);
});

test('assistant checks proposed durations and exact times with a travel buffer',()=>{
  const trip={...structuredClone(defaultTrip),start:'2027-05-12',end:'2027-05-13',activities:[{name:'Museum',day:0,time:'10:00',duration:60},{name:'Dinner',day:0,time:'18:00',duration:60}]};
  assert.match(answerQuestion('Can I fit 1 hour at 11:00 on day 1?',trip),/conflicts with Museum/);
  assert.match(answerQuestion('Can I fit 90 minutes at 2 pm on day 1?',trip),/fits around/);
  assert.match(answerQuestion('Can I fit 1 hour 30 minutes on day 1 afternoon?',trip),/90-minute starts.*12:00/);
  assert.match(answerQuestion('Can I fit 30 minutes at 2 on day 1?',trip),/specify am or pm/);
  assert.match(answerQuestion('Can I fit 30 minutes at 2:30 on day 1?',trip),/specify am or pm/);
  assert.match(answerQuestion('Can I fit 90-minute walk at 14:00 on day 1?',trip),/fits around/);
  assert.match(answerQuestion('Can I fit 2 hours at 11:00 in the morning on day 1?',trip),/requested part of the day/);
  assert.match(answerQuestion('Can I fit 90 minutes on 2027-05-14?',trip),/outside your trip/);
  assert.match(answerQuestion('Can I fit this activity on day 1?',trip),/duration/);
});

test('nightly stay overrides feed daily budgets, text exports, and nearby answers',async()=>{
  const {dailyTotals,totals,itineraryText,answerQuestion}=await import('../planner.js');
  const trip=structuredClone(defaultTrip);trip.activities=[{key:'a',name:'Local cafe',area:'Baixa',day:1,time:'10:00',duration:60,cost:10}];
  trip.stays=[{date:'2027-05-13',name:'Riverside',area:'Baixa',cost:90}];
  assert.equal(dailyTotals(trip,0).stay,145);assert.equal(dailyTotals(trip,1).stay,90);
  assert.equal(totals(trip).stay,525);
  assert.equal(Array.from({length:5},(_,day)=>dailyTotals(trip,day).total).reduce((a,b)=>a+b,0),totals(trip).total);
  assert.match(itineraryText(trip),/Stay: Riverside \(Baixa\) — \$90/);
  assert.match(answerQuestion('What is near my hotel on day 2?',trip,0),/Riverside.*Local cafe/);
});

test('rebuilding reserves the cost of custom nightly accommodation',async()=>{
  const {planItinerary}=await import('../planner.js');
  const trip={...structuredClone(defaultTrip),budget:100,hotelCost:0,transportCost:0,activities:[],stays:[{date:'2027-05-13',name:'Riverside',area:'Baixa',cost:100}]};
  const report=planItinerary(trip);
  assert.ok(report.suggestions.every(item=>!item.cost));
  assert.ok(report.unplanned.some(item=>item.reason==='budget'));
});

test('constraint optimization fits suggestions before and after fixed commitments',async()=>{
  const {planItinerary,itineraryConstraintReport,conflicts}=await import('../planner.js');
  const fixed={key:'fixed-lunch',custom:true,name:'Lunch',day:0,time:'12:30',duration:90,area:'Baixa',cost:20,x:6,y:5};
  const trip={...structuredClone(defaultTrip),budget:1000,hotelCost:0,transportCost:0,activities:[fixed]};
  const report=planItinerary(trip);
  assert.ok(report.suggestions.length>0);
  assert.ok(report.fixedCount===1);
  assert.deepEqual(conflicts([fixed,...report.suggestions]),[]);
  const constraintReport=itineraryConstraintReport({...trip,activities:[fixed,...report.suggestions]});
  assert.equal(constraintReport.fixedActivities,1);
  assert.equal(constraintReport.conflictCount,0);
  assert.ok(constraintReport.estimatedTravelMinutes>=0);
  assert.ok(constraintReport.budgetRemaining<=1000);
});
