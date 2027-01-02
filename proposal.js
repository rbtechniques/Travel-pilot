import { conflicts, daysBetween, minutes, totals } from './planner.js';

// Model output is untrusted, even when generated with a JSON schema.
export function parseProposal(raw) {
  const data=typeof raw==='string'?JSON.parse(raw):raw;
  const text=(value,max,empty=false)=>{
    if(typeof value!=='string'||value.length>max||(!empty&&!value.trim()))throw new Error('Invalid suggestion text');
    return value.trim();
  };
  if(!data || typeof data!=='object' || Array.isArray(data) || !Array.isArray(data.activities) || data.activities.length>31)throw new Error('Invalid proposal');
  const summary=text(data.summary,600,true);
  const activities=data.activities.map(item=>{
    if(!item || typeof item!=='object' || Array.isArray(item))throw new Error('Invalid suggestion');
    const category=item.category===undefined?'Experience':text(item.category,30);
    if(!['Culture','Sightseeing','Food & drink','Experience'].includes(category))throw new Error('Invalid suggestion category');
    const date=text(item.date,10), time=text(item.time,5);
    const parsed=new Date(`${date}T00:00:00Z`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Invalid date or time');
    if(!Number.isInteger(item.durationMinutes)||item.durationMinutes<15||item.durationMinutes>600||minutes(time)+item.durationMinutes>1440)throw new Error('Invalid duration');
    if(item.estimatedCostUSD!==null && (typeof item.estimatedCostUSD!=='number'||!Number.isFinite(item.estimatedCostUSD)||item.estimatedCostUSD<0||item.estimatedCostUSD>100000))throw new Error('Invalid cost');
    return {date,time,durationMinutes:item.durationMinutes,estimatedCostUSD:item.estimatedCostUSD,name:text(item.name,80),area:text(item.area,80),description:text(item.description,300,true),backup:text(item.backup,100,true),category};
  });
  return {summary,activities};
}

export function evaluateProposal(trip, proposal, selected) {
  const parsed=parseProposal(proposal), count=daysBetween(trip.start,trip.end);
  const mapped=parsed.activities.map((item,index)=>{
    const day=daysBetween(trip.start,item.date)-1;
    if(day<0||day>=count)throw new Error('An activity is outside your trip dates.');
    return {key:`ai-preview-${index}`,custom:true,id:null,day,time:item.time,duration:item.durationMinutes,cost:item.estimatedCostUSD,area:item.area,name:item.name,description:item.description,backup:item.backup,category:item.category};
  });
  const activities=mapped.filter((_,index)=>selected.includes(index));
  const selectedSet=new Set(activities);
  const issues=conflicts([...trip.activities,...activities]).filter(pair=>pair.some(item=>selectedSet.has(item)));
  const addedCost=activities.reduce((sum,item)=>sum+Number(item.cost||0),0);
  return {activities,issues,total:totals(trip).total+addedCost,unknown:activities.filter(item=>item.cost==null).length+Number(trip.transportUnknown||0)};
}

export function evaluateAlternative(trip, proposal, selected, targetKey) {
  const target=trip.activities.find(item=>item.key===targetKey);
  if(!target)throw new Error('The original activity is no longer in the itinerary.');
  if(selected.length>1)throw new Error('Choose one alternative.');
  const remaining={...trip,activities:trip.activities.filter(item=>item.key!==targetKey)};
  const preview=evaluateProposal(remaining,proposal,selected);
  if(!selected.length)preview.total=totals(trip).total;
  return {...preview,target,linkedBookings:(trip.bookings||[]).filter(item=>item.activityKey===targetKey)};
}

// A backup is a separate place; the original venue's location and hours are unknown.
export function makeBackupActivity(item,key) {
  return {key,custom:true,id:null,day:item.day,time:item.time,duration:item.duration,cost:null,area:'Confirm location',name:item.backup,description:'Your backup plan. Confirm availability and details before visiting.',backup:'',category:'Backup option'};
}
