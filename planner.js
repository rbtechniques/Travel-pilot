export const catalog = [
  { id:'alfama', name:'Explore Alfama', category:'Culture', area:'Alfama', description:'Wander the winding streets of Lisbon’s oldest neighborhood.', duration:120, cost:0, x:8, y:5, open:9, close:18, image:'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=600&q=80', backup:'Visit the Lisbon Story Centre' },
  { id:'miradouro', name:'Miradouro das Portas do Sol', category:'Sightseeing', area:'Alfama', description:'Take in the rooftops and river from this iconic viewpoint.', duration:60, cost:0, x:8, y:4, open:8, close:20, image:'https://images.unsplash.com/photo-1548707309-dcebeab9ea9b?auto=format&fit=crop&w=600&q=80', backup:'Visit Miradouro de Santa Luzia' },
  { id:'praca', name:'Praça do Comércio', category:'Sightseeing', area:'Baixa', description:'Soak up the atmosphere at Lisbon’s grand riverside square.', duration:75, cost:0, x:6, y:5, open:8, close:20, image:'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=600&q=80', backup:'Stroll along Ribeira das Naus' },
  { id:'market', name:'Lunch at Time Out Market', category:'Food & drink', area:'Cais do Sodré', description:'Sample local flavors and Portuguese favorites under one roof.', duration:90, cost:25, x:4, y:5, open:10, close:22, image:'https://images.unsplash.com/photo-1555939594-58d7cb561ad1?auto=format&fit=crop&w=600&q=80', backup:'Try a neighborhood café in Baixa' },
  { id:'belem', name:'Belém Tower & waterfront', category:'Sightseeing', area:'Belém', description:'Discover the historic riverfront and its beautiful landmarks.', duration:120, cost:8, x:0, y:5, open:10, close:17, image:'https://images.unsplash.com/photo-1525205005391-229c6c4a0c95?auto=format&fit=crop&w=600&q=80', backup:'Walk through the Belém gardens' },
  { id:'pasteis', name:'Pastéis de Belém', category:'Food & drink', area:'Belém', description:'Make time for a warm pastel de nata and a coffee.', duration:60, cost:10, x:1, y:5, open:9, close:19, image:'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?auto=format&fit=crop&w=600&q=80', backup:'Find a local pastelaria' },
  { id:'jeronimos', name:'Jerónimos Monastery', category:'Culture', area:'Belém', description:'Admire the intricate architecture of this historic monastery.', duration:120, cost:18, x:1, y:4, open:10, close:17, image:'https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=600&q=80', backup:'Explore the gardens of Praça do Império' },
  { id:'tram', name:'Ride the historic Tram 28', category:'Experience', area:'Graça', description:'See the city roll by on a classic yellow tram.', duration:75, cost:6, x:8, y:3, open:9, close:19, image:'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=600&q=80', backup:'Take a self-guided walk through Graça' },
  { id:'castle', name:'São Jorge Castle', category:'Culture', area:'Alfama', description:'Explore centuries of history with sweeping city views.', duration:120, cost:15, x:8, y:4, open:9, close:18, image:'https://images.unsplash.com/photo-1548707309-dcebeab9ea9b?auto=format&fit=crop&w=600&q=80', backup:'Visit the nearby viewpoints' },
];
export const defaultTrip = { destination:'Lisbon, Portugal', timeZone:'Europe/Lisbon', start:'2027-05-12', end:'2027-05-16', budget:1500, interests:['Culture','Food & drink','Sightseeing'], hotel:'Memmo Alfama Hotel', hotelArea:'Alfama', hotelCost:145, transport:'Flight to Lisbon', transportCost:240, travelers:2, activities:[], excluded:[], automation:{mode:'notify',spendingLimit:0} };
export function daysBetween(start,end) { const a=Date.parse(`${start}T00:00:00Z`), b=Date.parse(`${end}T00:00:00Z`); return Number.isFinite(a)&&Number.isFinite(b) ? Math.round((b-a)/86400000)+1 : 0; }
export function dateAt(start, offset) { const d=new Date(`${start}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+offset); return d.toISOString().slice(0,10); }
export function minutes(time) { const [h,m]=time.split(':').map(Number); return h*60+m; }
export function timeString(value) { return `${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`; }
export function travelMinutes(a,b) { if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(b.x)) return 15; return Math.max(10, Math.round(Math.hypot(a.x-b.x,a.y-b.y)*7/5)*5); }
export function validTimeZone(zone) {
  if (zone === '') return true;
  if (typeof zone !== 'string' || zone.length > 100) return false;
  try { new Intl.DateTimeFormat('en-US',{timeZone:zone}).format(new Date()); return true; } catch { return false; }
}
export function tripTimeZone(trip) { return trip.timeZone && validTimeZone(trip.timeZone) ? trip.timeZone : (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'); }
export function localDate(now, zone) {
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=type=>parts.find(part=>part.type===type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
// Find one starting point per gap; a hypothetical stop has unknown coordinates.
export function findOpenSlots(activities, day, duration, {start=540,end=1200,excludeKey='',limit=3}={}) {
  if(!Number.isInteger(day)||day<0||!Number.isInteger(duration)||duration<15||duration>660||start<0||end>1440||start>=end)return [];
  const items=activities.filter(a=>a.day===day && a.key!==excludeKey).sort((a,b)=>minutes(a.time)-minutes(b.time));
  let cursor=start; const slots=[];
  for(const item of items) {
    const other=minutes(item.time);
    if(cursor+duration<=Math.min(end,other-15))slots.push(timeString(cursor));
    if(slots.length>=limit)return slots;
    cursor=Math.max(cursor,other+Number(item.duration)+15);
    if(cursor>=end)return slots;
  }
  if(cursor+duration<=end)slots.push(timeString(cursor));
  return slots.slice(0,limit);
}
function requestedDuration(q) {
  const hours=q.match(/\b(\d+(?:\.\d+)?)\s*(?:-\s*)?hours?\b/), mins=q.match(/\b(\d+)\s*(?:-\s*)?minutes?\b/);
  if(!hours && !mins && !/\bhalf (?:an? )?hour\b/.test(q))return null;
  return Math.round((hours?Number(hours[1])*60:0)+(mins?Number(mins[1]):0)+(/\bhalf (?:an? )?hour\b/.test(q)?30:0));
}
function requestedTime(q) {
  const match=q.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/);
  if(!match)return {time:null};
  let hour=Number(match[1]);const minute=Number(match[2]||0),suffix=match[3]?.replaceAll('.','');
  if(minute>59 || (suffix && (hour<1||hour>12)) || (!suffix && hour>23))return {error:'Please use a valid time, such as 14:30 or 2:30 pm.'};
  if(!suffix && (!match[2] || match[1].length===1) && hour>=1 && hour<=12)return {error:'Please specify am or pm, or use a 24-hour time such as 14:00.'};
  if(suffix)hour=hour%12+(suffix==='pm'?12:0);
  return {time:hour*60+minute};
}
// Keep user-managed activities fixed and place suggestions around them.
export function planItinerary(trip) {
  const count=daysBetween(trip.start,trip.end);
  if(count<1 || count>31) return {suggestions:[],unplanned:[],fixedCount:0};
  const lisbon=trip.destination.toLowerCase().includes('lisbon') || trip.destination.toLowerCase().includes('lisboa');
  const generic = [
    {id:'generic-culture',name:`Explore local culture in ${trip.destination}`,category:'Culture',description:'Discover a museum, landmark, or cultural space that interests you.',backup:'Take a self-guided neighborhood walk'},
    {id:'generic-food',name:'Try the local food scene',category:'Food & drink',description:'Find a local market or restaurant to sample regional favorites.',backup:'Visit a nearby café'},
    {id:'generic-sights',name:'Discover the city highlights',category:'Sightseeing',description:'Choose a landmark or viewpoint to explore at your own pace.',backup:'Explore a local park'},
    {id:'generic-experience',name:'Enjoy a local experience',category:'Experience',description:'Find a walk, workshop, or activity that suits your interests.',backup:'Take a leisurely neighborhood walk'}
  ].map(a=>({...a,area:'Confirm location',duration:90,cost:null,open:9,close:18}));
  const fixed=(trip.activities || []).filter(a=>a.custom && a.day>=0 && a.day<count);
  const fixedIds=new Set(fixed.map(a=>a.id || /^\d+-(.+)$/.exec(a.key)?.[1]).filter(Boolean));
  const source=(lisbon?catalog:generic).filter(a=>!trip.excluded?.includes(a.id) && !fixedIds.has(a.id));
  const preferred=[...source].sort((a,b)=>Number(trip.interests.includes(b.category))-Number(trip.interests.includes(a.category)) || (a.x ?? 0)-(b.x ?? 0));
  let remaining=Math.max(0,Number(trip.budget)-totals(trip).stay-Number(trip.transportCost)-fixed.reduce((sum,a)=>sum+Number(a.cost||0),0));
  const groups=Array.from({length:count},(_,day)=>fixed.filter(a=>a.day===day));
  const suggestions=[],unplanned=[];
  for(const item of preferred) {
    if(Number(item.cost||0)>remaining) {unplanned.push({name:item.name,reason:'budget'});continue;}
    let best=null;
    for(let day=0;day<count;day++) {
      const scheduled=groups[day];
      const earliest=Math.max(570,item.open*60), latest=Math.min(1440,item.close*60)-item.duration;
      // Consider the opening time, gaps before fixed stops, and gaps after every stop.
      const starts=[earliest];
      for(const scheduledItem of scheduled){
        starts.push(minutes(scheduledItem.time)+scheduledItem.duration+travelMinutes(scheduledItem,item));
        starts.push(minutes(scheduledItem.time)-item.duration-travelMinutes(item,scheduledItem));
      }
      const uniqueStarts=[...new Set(starts)].filter(value=>value>=earliest&&value<=latest).sort((a,b)=>a-b);
      for(const start of uniqueStarts){
        if(!scheduled.every(a=>{
          const other=minutes(a.time), travel=travelMinutes(a,item);
          return start+item.duration+travel<=other || other+a.duration+travel<=start;
        }))continue;
        const sameArea=scheduled.filter(a=>a.area && item.area && a.area.toLowerCase()===item.area.toLowerCase()).length;
        const travelCost=scheduled.length?Math.min(...scheduled.map(a=>travelMinutes(a,item))):45;
        const clusterPenalty=sameArea?0:Math.round(travelCost/5);
        const routeCost=scheduled.length?scheduled.reduce((sum,a)=>sum+travelMinutes(a,item),0):0;
        const loadPenalty=groups[day].length*18;
        const balancePenalty=Math.abs(groups[day].length-(suggestions.length/count))*4;
        const score=routeCost+(sameArea?-35:clusterPenalty)+loadPenalty+balancePenalty;
        if(!best||score<best.score||(score===best.score&&start<best.start)||(score===best.score&&start===best.start&&day<best.day))best={day,start,score};
      }
    }
    if(!best){unplanned.push({name:item.name,reason:'schedule'});continue;}
    const entry={...item,key:`${best.day}-${item.id}`,day:best.day,time:timeString(best.start)};
    groups[best.day].push(entry);suggestions.push(entry);remaining-=Number(item.cost||0);
  }
  return {suggestions,unplanned,fixedCount:fixed.length};
}
export function buildItinerary(trip) { return planItinerary(trip).suggestions; }
export function optimizeItinerary(trip) { return planItinerary(trip); }

export function itineraryConstraintReport(trip) {
  const count=daysBetween(trip.start,trip.end);
  const activities=trip.activities||[];
  const fixed=activities.filter(activity=>activity.custom);
  const conflictPairs=conflicts(activities);
  const openingIssues=openingWarnings(activities);
  let estimatedTravelMinutes=0;
  for(let day=0;day<count;day++){
    const stops=activities.filter(activity=>activity.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
    for(let i=1;i<stops.length;i++)estimatedTravelMinutes+=travelMinutes(stops[i-1],stops[i]);
  }
  const knownActivityCost=activities.reduce((sum,activity)=>sum+Number(activity.cost||0),0);
  const budgetRemaining=Number(trip.budget)-totals(trip).total;
  return {
    tripDays:count,
    fixedActivities:fixed.length,
    paidFixedCost:fixed.reduce((sum,activity)=>sum+Number(activity.cost||0),0),
    knownActivityCost,
    budgetRemaining,
    estimatedTravelMinutes,
    conflictCount:conflictPairs.length,
    openingIssueCount:openingIssues.length,
  };
}

export function conflicts(activities) { const found=[]; for(let i=0;i<activities.length;i++) for(let j=i+1;j<activities.length;j++){const a=activities[i],b=activities[j]; if(a.day!==b.day) continue; const [first,second]=minutes(a.time)<=minutes(b.time)?[a,b]:[b,a]; if(minutes(first.time)+first.duration+travelMinutes(first,second)>minutes(second.time)) found.push([first,second]); } return found; }
export function stayForNight(trip, day) {
  const count=daysBetween(trip.start,trip.end);
  if(!Number.isInteger(day) || day<0 || day>=count-1)return null;
  const date=dateAt(trip.start,day);
  return (trip.stays || []).find(stay=>stay.date===date) || {date,name:trip.hotel,area:trip.hotelArea,cost:Number(trip.hotelCost||0)};
}
export function totals(trip) { const count=daysBetween(trip.start,trip.end); const activities=trip.activities.reduce((sum,a)=>sum+Number(a.cost||0),0); const stay=Array.from({length:Math.max(0,count-1)},(_,day)=>stayForNight(trip,day).cost).reduce((sum,cost)=>sum+Number(cost),0); const transport=Number(trip.transportCost||0); return {activities,stay,transport,total:activities+stay+transport}; }
export function answerQuestion(question, trip, selectedDay=0, now=new Date()) {
  const q=question.toLowerCase(), count=daysBetween(trip.start,trip.end), zone=tripTimeZone(trip);
  if(q.includes('cancel')) {const cancelled=bookingAlerts(trip);return cancelled.length?`Cancelled bookings needing review: ${cancelled.map(b=>b.name).join(', ')}. Review each booking to adjust any linked activity or travel details, then mark it resolved.`:'Use Change plan to replace or remove an unavailable activity. Mark a booking as cancelled in the booking hub to review its impact.';}
  if((q.includes('booking') || q.includes('reservation')) && !q.includes('conflict') && !q.includes('fit')) {const bookings=trip.bookings||[];return bookings.length?`Your bookings: ${bookings.map(b=>`${b.name} (day ${b.day+1}, ${b.status})`).join('; ')}. Status is updated manually.`:'No bookings have been added yet. Add one in the booking hub.';}
  if(q.includes('delay')) return 'Use “Delay” on an activity to preview changes to later stops, then apply them if the revised times work.';
  if(q.includes('spent') || q.includes('actual spending')) return `You have recorded $${expenseTotal(trip)} in actual spending against your $${trip.budget} budget. This is tracked separately from estimated costs.`;
  if((q.includes('budget')||q.includes('cost')||q.includes('spend')) && !q.includes('fit')) {const t=totals(trip); return `Your estimated trip total is $${t.total} of your $${trip.budget} budget, including $${t.stay} for accommodation, $${t.transport} for transportation, and $${t.activities} for activities.`;}
  let day=selectedDay;
  const namedDay=q.match(/\bday\s+(\d+)\b/), explicitDate=q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if(namedDay) day=Number(namedDay[1])-1;
  else if(explicitDate) {const parsed=new Date(`${explicitDate[1]}T00:00:00Z`);if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==explicitDate[1])return 'Please use a valid date in YYYY-MM-DD format.';day=daysBetween(trip.start,explicitDate[1])-1;}
  else if(/\btomorrow\b/.test(q)||/\btoday\b/.test(q)) {const today=localDate(now,zone);day=daysBetween(trip.start,today)-1+(/\btomorrow\b/.test(q)?1:0);}
  if(day<0||day>=count) return `That date is outside your trip (${zone}). Select a trip day to explore its plans.`;
  if((q.includes('hotel')||q.includes('close')||q.includes('near')) && !q.includes('fit')) {
    const stay=stayForNight(trip,Math.min(day,count-2)) || {name:trip.hotel,area:trip.hotelArea};
    const near=trip.activities.filter(a=>a.day===day && a.area?.toLowerCase()===stay.area.toLowerCase());
    return near.length?`Near ${stay.name} in ${stay.area} on day ${day+1}: ${near.map(a=>a.name).join(', ')}. Areas are approximate; check the route before leaving.`:`I don't have any activities tagged in ${stay.area} on day ${day+1}.`;
  }
  let items=trip.activities.filter(a=>a.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
  const period=q.includes('morning')?[540,720]:q.includes('afternoon')?[720,1020]:q.includes('evening')?[1020,1200]:[540,1200];
  if(q.includes('fit')) {
    const length=requestedDuration(q), clock=requestedTime(q);
    if(clock.error)return clock.error;
    if(length!==null) {
      if(length<15||length>660)return 'Please give a duration between 15 minutes and 11 hours.';
      if(clock.time!==null) {
        if(clock.time+length>1440)return 'That activity would end after midnight. Try an earlier time.';
        const requestedPeriod=q.includes('morning')?[0,720]:q.includes('afternoon')?[720,1020]:q.includes('evening')?[1020,1440]:null;
        if(requestedPeriod && (clock.time<requestedPeriod[0] || clock.time+length>requestedPeriod[1]))return 'That time and duration do not fit within the requested part of the day.';
        const clashes=items.filter(a=>!(clock.time+length+15<=minutes(a.time) || minutes(a.time)+a.duration+15<=clock.time));
        return clashes.length?`At ${timeString(clock.time)} on day ${day+1}, that ${length}-minute activity conflicts with ${clashes.map(a=>a.name).join(', ')} including a 15-minute travel buffer.`:`A ${length}-minute activity at ${timeString(clock.time)} fits around your planned activities on day ${day+1}, allowing a 15-minute travel buffer. Verify the route and opening hours.`;
      }
      const slots=findOpenSlots(trip.activities,day,length,{start:period[0],end:period[1]});
      return slots.length?`Possible ${length}-minute starts on day ${day+1}: ${slots.join(', ')} (${zone}). These include a 15-minute travel buffer; verify opening hours and routes.`:`I couldn't find a ${length}-minute gap in that time period on day ${day+1}, including a 15-minute travel buffer.`;
    }
  }
  if(q.includes('fit')||q.includes('conflict')) {const issues=conflicts(trip.activities), hours=openingWarnings(trip.activities), bookings=[...bookingAlerts(trip),...bookingMismatches(trip)]; if(issues.length || hours.length || bookings.length) return [issues.length?`${issues.length} schedule conflict${issues.length===1?'':'s'}: ${issues.map(([a,b])=>`${a.name} and ${b.name} need more time between them`).join('; ')}.`:'',hours.length?`Check the opening hours for ${hours.map(a=>a.name).join(', ')}.`:'',bookings.length?`Review bookings: ${bookings.map(b=>b.name).join(', ')}.`:'',q.includes('fit')?'Give me a duration and optionally a start time to check a new activity.':''].filter(Boolean).join(' '); return q.includes('fit')?'Tell me the activity duration and optionally a start time so I can check it.':'Your current activities have no detected overlaps, including estimated travel time. Opening hours may be unknown; verify them before you go.';}
  if(q.includes('morning')) items=items.filter(a=>minutes(a.time)<720);
  else if(q.includes('afternoon')||q.includes('evening')) items=items.filter(a=>minutes(a.time)>=period[0] && minutes(a.time)<period[1]);
  if(q.includes('what')||q.includes('schedule')||q.includes('plan')||q.includes('morning')||q.includes('afternoon')||q.includes('evening')) return items.length?`For day ${day+1} (${dateAt(trip.start,day)}, ${zone}): ${items.map(a=>`${a.time} ${a.name}`).join('; ')}.`:`There are no activities planned for that time on day ${day+1} (${dateAt(trip.start,day)}, ${zone}).`;
  return 'I can help with your daily schedule, budget, nearby activities, conflicts, and cancellations. Try asking “Can I fit 90 minutes tomorrow morning?”';
}

// Assign transport to the first day and each night's lodging to its preceding day.
export function dailyTotals(trip, day) {
  const count = daysBetween(trip.start, trip.end);
  if (day < 0 || day >= count) return { activities: 0, stay: 0, transport: 0, total: 0, unknown: 0 };
  const items = trip.activities.filter(a => a.day === day);
  const activities = items.reduce((sum, a) => sum + Number(a.cost || 0), 0);
  const stay = day < count - 1 ? Number(stayForNight(trip,day).cost) : 0;
  const transport = day === 0 ? Number(trip.transportCost || 0) : 0;
  return { activities, stay, transport, total: activities + stay + transport, unknown: items.filter(a => a.cost == null).length+(day===0?Number(trip.transportUnknown||0):0) };
}

export function itineraryText(trip) {
  const count = daysBetween(trip.start, trip.end);
  const lines = [`${trip.destination} | ${trip.start} – ${trip.end}`, `${trip.travelers} traveler(s)`, `Timezone: ${tripTimeZone(trip)}${trip.timeZone ? '' : ' (device)'}`, `Accommodation: ${trip.hotel} (${trip.hotelArea})`, `Transportation: ${trip.transport}`, `Estimated total: $${totals(trip).total} of $${trip.budget} budget`, ''];
  if ((trip.travelerDetails || []).length) {
    lines.push('TRAVELLERS');
    for (const person of trip.travelerDetails) {
      const details=[person.relationship,person.nationality,person.dateOfBirth?`born ${person.dateOfBirth}`:''].filter(Boolean).join(' · ');
      lines.push(`  ${person.name}${details?` — ${details}`:''}`);
    }
    lines.push('');
  }
  if ((trip.bookings || []).length) {
    lines.push('BOOKINGS (manually tracked; references and notes omitted)');
    for (const booking of trip.bookings) lines.push(`  Day ${booking.day+1}${booking.time ? ` ${booking.time}` : ''} — ${booking.name} (${booking.status})`);
    lines.push('');
  }
  for (let day = 0; day < count; day++) {
    const daily = dailyTotals(trip, day);
    lines.push(`DAY ${day + 1} — ${dateAt(trip.start, day)} | Estimated: $${daily.total}${daily.unknown ? ' + unknown costs' : ''}`);
    const stay=stayForNight(trip,day);
    if(stay)lines.push(`  Stay: ${stay.name} (${stay.area}) — $${stay.cost} / night`);
    const items = trip.activities.filter(a => a.day === day).sort((a, b) => minutes(a.time) - minutes(b.time));
    if (!items.length) lines.push('  No activities planned');
    for (const item of items) {
      lines.push(`  ${item.time}  ${item.name} (${item.duration} min) — ${item.area || 'Location TBD'} — ${item.cost == null ? 'Cost TBD' : `$${item.cost}`}`);
      if (item.backup) lines.push(`    Backup: ${item.backup}`);
    }
    lines.push('');
  }
  lines.push('Estimates in USD. Confirm availability, hours, and travel times before booking.');
  return lines.join('\n');
}

// Opening hours are estimates when present. Missing hours remain unknown.
export function openingWarnings(activities) {
  return activities.filter(a => {
    const start = minutes(a.time), end = start + Number(a.duration);
    return end > 1440 || (Number.isFinite(a.open) && start < a.open * 60) || (Number.isFinite(a.close) && end > a.close * 60);
  });
}

// Preview a delay without mutating the trip. Later stops move only as much as needed.
export function previewDelay(activities, key, delay) {
  if (!Number.isInteger(delay) || delay < 1 || delay > 720) return { error: 'Enter a delay between 1 and 720 minutes.' };
  const target = activities.find(a => a.key === key);
  if (!target) return { error: 'This activity no longer exists.' };
  const day = activities.filter(a => a.day === target.day).sort((a,b) => minutes(a.time) - minutes(b.time));
  const index = day.findIndex(a => a.key === key);
  if (conflicts(day.slice(0,index)).length) return { error: 'Resolve earlier conflicts before adjusting this schedule.' };
  const proposed = day.map(a => ({...a}));
  const changes = [];
  for (let i = index; i < proposed.length; i++) {
    const item = proposed[i];
    let start = minutes(item.time) + (i === index ? delay : 0);
    for (let j = 0; j < i; j++) start = Math.max(start, minutes(proposed[j].time) + proposed[j].duration + travelMinutes(proposed[j], item));
    if (Number.isFinite(item.open)) start = Math.max(start,item.open*60);
    if (start + item.duration > 1440 || (Number.isFinite(item.close) && start + item.duration > item.close * 60)) {
      return { error: `${item.name} would finish after its known closing time or midnight. Edit or move an activity first.` };
    }
    const time = timeString(start);
    if (time !== item.time) changes.push({key:item.key,name:item.name,from:item.time,to:time});
    item.time = time;
  }
  return { changes };
}

export function expenseTotal(trip, day = null) {
  return Math.round((trip.expenses || []).filter(item => day === null || item.day === day).reduce((sum,item) => sum + item.amount,0) * 100) / 100;
}

export function bookingAlerts(trip) { return (trip.bookings || []).filter(booking=>booking.status==='cancelled'); }
export function bookingMismatches(trip) { return (trip.bookings || []).filter(booking=>{const activity=(trip.activities||[]).find(a=>a.key===booking.activityKey);return Boolean(booking.activityKey) && (!activity || activity.day!==booking.day) && !['cancelled','resolved'].includes(booking.status);}); }
