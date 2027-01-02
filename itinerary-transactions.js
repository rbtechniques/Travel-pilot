import { conflicts, openingWarnings, totals, travelMinutes, minutes } from './planner.js';

function clone(value) {
  return typeof structuredClone==='function'?structuredClone(value):JSON.parse(JSON.stringify(value));
}

function activityKey(activity) {
  return activity?.key || activity?.id || `${activity?.day ?? ''}-${activity?.time || ''}-${activity?.name || ''}`;
}

export function estimateInterStopTravel(activities) {
  let total=0;
  for(const day of new Set((activities||[]).map(activity=>activity.day))){
    const stops=(activities||[]).filter(activity=>activity.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
    for(let i=1;i<stops.length;i++)total+=travelMinutes(stops[i-1],stops[i]);
  }
  return total;
}

export function createItineraryTransaction(trip, nextActivities, {kind='rebuild',label='Rebuild itinerary'}={}) {
  if(!trip||typeof trip!=='object'||!Array.isArray(trip.activities)||!Array.isArray(nextActivities))throw new Error('A valid itinerary transaction is required.');
  const before=clone(trip.activities),after=clone(nextActivities);
  const beforeKeys=new Map(before.map(activity=>[activityKey(activity),activity]));
  const afterKeys=new Map(after.map(activity=>[activityKey(activity),activity]));
  const added=[...afterKeys.entries()].filter(([key])=>!beforeKeys.has(key)).map(([,activity])=>activity);
  const removed=[...beforeKeys.entries()].filter(([key])=>!afterKeys.has(key)).map(([,activity])=>activity);
  const moved=[...afterKeys.entries()].flatMap(([key,activity])=>{
    const previous=beforeKeys.get(key);
    if(previous&&(previous.day!==activity.day||previous.time!==activity.time))return [{activity,from:{day:previous.day,time:previous.time},to:{day:activity.day,time:activity.time}}];
    return [];
  });
  const beforeTrip={...clone(trip),activities:before};
  const afterTrip={...clone(trip),activities:after};
  const beforeTotals=totals(beforeTrip),afterTotals=totals(afterTrip);
  return {
    kind,
    label,
    tripSignature:JSON.stringify(trip),
    beforeSignature:JSON.stringify(before),
    beforeTrip,
    afterTrip,
    beforeActivities:before,
    afterActivities:after,
    changes:{added,removed,moved},
    impact:{
      costBefore:beforeTotals.total,
      costAfter:afterTotals.total,
      costDelta:afterTotals.total-beforeTotals.total,
      conflictCount:conflicts(after).length,
      openingIssueCount:openingWarnings(after).length,
      estimatedTravelMinutes:estimateInterStopTravel(after),
    },
  };
}

export function previewItineraryRebuild(trip, report) {
  if(!trip||typeof trip!=='object'||!report||!Array.isArray(report.suggestions))throw new Error('A valid rebuild preview is required.');
  const fixed=(trip.activities||[]).filter(activity=>activity.custom);
  const nextActivities=[...report.suggestions,...fixed];
  const transaction=createItineraryTransaction(trip,nextActivities,{kind:'rebuild',label:'Rebuild suggestions'});
  return {...transaction,report:clone(report)};
}

export function applyItineraryTransaction(trip, transaction) {
  if(!transaction||JSON.stringify(trip)!==transaction.tripSignature||JSON.stringify(trip?.activities||[])!==transaction.beforeSignature)return {ok:false,error:'trip_changed'};
  return {ok:true,trip:clone(transaction.afterTrip)};
}

export function undoItineraryTransaction(trip, transaction) {
  if(!transaction||JSON.stringify(trip?.activities||[])!==JSON.stringify(transaction.afterActivities))return {ok:false,error:'transaction_no_longer_applies'};
  return {ok:true,trip:clone(transaction.beforeTrip)};
}
