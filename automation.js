import { makeBackupActivity } from './proposal.js';
import { createItineraryTransaction } from './itinerary-transactions.js';

export const AUTOMATION_MODES=[
  ['notify','Notify only'],
  ['suggest','Suggest replacements'],
  ['replace_free','Replace free activities automatically'],
  ['rebook_confirm','Rebook with confirmation'],
];

export function normalizeAutomation(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return {mode:'notify',spendingLimit:0};
  const mode=AUTOMATION_MODES.some(([id])=>id===value.mode)?value.mode:'notify';
  const spendingLimit=typeof value.spendingLimit==='number'&&Number.isFinite(value.spendingLimit)&&value.spendingLimit>=0&&value.spendingLimit<=100000000?value.spendingLimit:0;
  return {mode,spendingLimit};
}

export function automationCanReplaceFreeActivity(trip, activity) {
  const policy=normalizeAutomation(trip?.automation);
  if(policy.mode!=='replace_free'||!activity)return {allowed:false,reason:'policy'};
  if(activity.cost!==0&&activity.cost!==null&&activity.cost!==undefined)return {allowed:false,reason:'paid'};
  if((trip.bookings||[]).some(booking=>booking.activityKey===activity.key&&!['resolved','cancelled'].includes(booking.status)))return {allowed:false,reason:'linked_booking'};
  if(!activity.backup)return {allowed:false,reason:'no_backup'};
  return {allowed:true,reason:''};
}

export function previewAutomationReplacement(trip, activityKey) {
  const activity=(trip?.activities||[]).find(item=>item.key===activityKey);
  if(!activity)return {allowed:false,reason:'missing_activity'};
  const eligibility=automationCanReplaceFreeActivity(trip,activity);
  if(!eligibility.allowed)return eligibility;
  const replacement=makeBackupActivity(activity,`automation-${activity.key}`);
  const nextActivities=(trip.activities||[]).map(item=>item.key===activityKey?replacement:item);
  const transaction=createItineraryTransaction(trip,nextActivities,{kind:'automation',label:'Replace free activity'});
  return {allowed:true,reason:'',activity,replacement,transaction};
}
