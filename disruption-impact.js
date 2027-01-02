import { previewDelay } from './planner.js';
import { makeBackupActivity } from './proposal.js';
import { createItineraryTransaction } from './itinerary-transactions.js';

export function getDisruptionImpact(trip, disruptionKey) {
  const disruption=(trip?.disruptions||[]).find(item=>item.key===disruptionKey);
  if(!disruption)return null;
  const booking=(trip.bookings||[]).find(item=>item.key===disruption.bookingKey);
  const activityKey=disruption.next?.appliedActivityKey||disruption.activityKey||booking?.activityKey;
  const activity=(trip.activities||[]).find(item=>item.key===activityKey);
  const relatedActivityKeys=new Set([activity?.key,disruption.activityKey,booking?.activityKey].filter(Boolean));
  const linkedBookings=[...new Map([
    ...(booking?[booking]:[]),
    ...(relatedActivityKeys.size?(trip.bookings||[]).filter(item=>relatedActivityKeys.has(item.activityKey)):[]),
  ].map(item=>[item.key,item])).values()];
  return {
    disruption,
    booking,
    activity,
    linkedBookings,
    day:disruption.day ?? booking?.day ?? activity?.day ?? null,
  };
}

function catalogId(activity) {
  return activity.id || /^\d+-(.+)$/.exec(activity.key)?.[1] || '';
}

function disruptionTransaction(trip, activities, affected, {kind,label}={}) {
  const excluded=new Set(trip.excluded||[]);
  for(const activity of affected) {
    const id=catalogId(activity);
    if(id)excluded.add(id);
  }
  const transaction=createItineraryTransaction(trip,activities,{kind,label});
  transaction.afterTrip.excluded=[...excluded];
  return transaction;
}

export function previewDisruptionPlan(trip, disruptionKey, strategy) {
  const impact=getDisruptionImpact(trip,disruptionKey);
  if(!impact?.activity)return {ok:false,error:'missing_activity'};
  if(strategy==='backup') {
    if(typeof impact.activity.backup!=='string'||!impact.activity.backup.trim())return {ok:false,error:'no_backup'};
    const replacement=makeBackupActivity(impact.activity,`disruption-backup-${impact.disruption.key}`);
    const activities=(trip.activities||[]).map(item=>item.key===impact.activity.key?replacement:item);
    return {
      ok:true,
      transaction:disruptionTransaction(trip,activities,[impact.activity],{kind:'disruption-backup',label:'Use saved backup'}),
      replacement,
      unknownCost:replacement.cost===null,
    };
  }
  if(strategy==='delay') {
    const delayMinutes=impact.disruption.next?.delayMinutes;
    if(impact.disruption.kind!=='delay'||!Number.isInteger(delayMinutes)||delayMinutes<1||delayMinutes>720)return {ok:false,error:'invalid_delay'};
    const preview=previewDelay(trip.activities,impact.activity.key,delayMinutes);
    if(preview.error)return {ok:false,error:preview.error};
    if(!preview.changes.length)return {ok:false,error:'no_changes'};
    const changed=new Map(preview.changes.map(change=>[change.key,change]));
    const activities=trip.activities.map(item=>{
      const change=changed.get(item.key);
      return change?{...item,id:null,custom:true,time:change.to}:item;
    });
    const affected=trip.activities.filter(item=>changed.has(item.key));
    return {
      ok:true,
      transaction:disruptionTransaction(trip,activities,affected,{kind:'disruption-delay',label:'Adjust itinerary for delay'}),
      changes:preview.changes,
      unknownCost:false,
    };
  }
  return {ok:false,error:'unsupported_plan'};
}
