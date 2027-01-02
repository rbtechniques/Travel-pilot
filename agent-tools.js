export const AGENT_TOOLS = Object.freeze([
  Object.freeze({name:'get_schedule',mutating:false,description:'Read activities for a trip day or period.'}),
  Object.freeze({name:'get_budget',mutating:false,description:'Read estimated and actual trip costs.'}),
  Object.freeze({name:'fit_activity',mutating:false,description:'Check gaps and conflicts for a proposed activity.'}),
  Object.freeze({name:'get_nearby',mutating:false,description:'Find activities near the accommodation area.'}),
  Object.freeze({name:'get_conflicts',mutating:false,description:'Detect itinerary conflicts and opening issues.'}),
  Object.freeze({name:'get_cancellations',mutating:false,description:'Read cancelled bookings and active disruptions.'}),
  Object.freeze({name:'get_bookings',mutating:false,description:'Read tracked booking records.'}),
  Object.freeze({name:'prepare_mutation',mutating:true,description:'Prepare a change but require dashboard confirmation.'}),
]);

function minutes(time) {
  if(typeof time!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))return null;
  const [hour,minute]=time.split(':').map(Number);return hour*60+minute;
}
function timeString(value) {return `${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`;}
function dayIndex(context,question) {
  const named=question.match(/\bday\s+(\d+)\b/i);
  if(named)return Number(named[1])-1;
  const explicit=question.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if(explicit&&Array.isArray(context.tripDates)){
    const start=Date.parse(`${context.tripDates[0]}T00:00:00Z`),date=Date.parse(`${explicit[1]}T00:00:00Z`);
    if(Number.isFinite(start)&&Number.isFinite(date))return Math.round((date-start)/86400000);
  }
  if(/\btomorrow\b/i.test(question)&&context.localToday){
    const start=Date.parse(`${context.tripDates?.[0]}T00:00:00Z`),today=Date.parse(`${context.localToday}T00:00:00Z`);
    if(Number.isFinite(start)&&Number.isFinite(today))return Math.round((today-start)/86400000)+1;
  }
  if(/\btoday\b/i.test(question)&&context.localToday&&Array.isArray(context.tripDates)){
    const start=Date.parse(`${context.tripDates[0]}T00:00:00Z`),today=Date.parse(`${context.localToday}T00:00:00Z`);
    if(Number.isFinite(start)&&Number.isFinite(today))return Math.round((today-start)/86400000);
  }
  return null;
}
function tripCount(context) {
  if(!Array.isArray(context.tripDates)||context.tripDates.length!==2)return 0;
  const start=Date.parse(`${context.tripDates[0]}T00:00:00Z`),end=Date.parse(`${context.tripDates[1]}T00:00:00Z`);
  return Number.isFinite(start)&&Number.isFinite(end)?Math.round((end-start)/86400000)+1:0;
}

export function runAgentTool(question,context) {
  if(typeof question!=='string'||!context||typeof context!=='object'||Array.isArray(context))return null;
  const q=question.toLowerCase().trim();
  if(!q)return null;

  if(/\b(move|delay|cancel|remove|replace|rebuild|change|add|book)\b/.test(q)){
    const mutationNames={cancel:'cancel a booking',move:'move an activity',delay:'delay an activity',replace:'replace an activity',remove:'remove an activity',rebuild:'rebuild the itinerary',change:'change the itinerary',add:'add an activity',book:'make or change a booking'};
    const key=Object.keys(mutationNames).find(word=>q.includes(word));
    return {tool:'prepare_mutation',confirmationRequired:true,mutating:true,answer:`I can prepare to ${mutationNames[key]}. Apply it in the itinerary or booking dashboard and review the impact before confirmation. I will not make or cancel a provider booking directly.`};
  }
  if(/\bbudget\b|\bcost\b|\bspend\b/.test(q)){
    const estimated=context.estimatedCostsUSD||{},actual=context.actualSpendingUSD;
    return {tool:'get_budget',confirmationRequired:false,mutating:false,answer:`Estimated trip cost: $${estimated.total ?? 0} of $${context.budgetUSD ?? 0}, including $${estimated.stay ?? 0} accommodation, $${estimated.transport ?? 0} transportation, and $${estimated.activities ?? 0} activities.${actual!==undefined?` Actual spending recorded: $${actual}.`:''}`};
  }
  if(/\bfit\b/.test(q)){
    const durationMatch=q.match(/\b(\d+(?:\.\d+)?)\s*(?:-\s*)?hours?\b|\b(\d+)\s*minutes?\b/);
    let duration=null;
    if(durationMatch)duration=Math.round(durationMatch[1]?Number(durationMatch[1])*60:Number(durationMatch[2]));
    if(!duration||duration<15||duration>660)return {tool:'fit_activity',confirmationRequired:false,mutating:false,answer:'Tell me the activity duration and optionally a start time, for example “Can I fit 90 minutes at 2 pm tomorrow?”'};
    let day=dayIndex(context,q);
    if(day===null)day=0;
    if(!Number.isInteger(day)||day<0||day>=tripCount(context))return {tool:'fit_activity',confirmationRequired:false,mutating:false,answer:'That date is outside the trip.'};
    const timeMatch=q.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/);
    let requested=null;
    if(timeMatch){
      let hour=Number(timeMatch[1]),minute=Number(timeMatch[2]||0);
      const suffix=timeMatch[3]?.replaceAll('.','');
      if(suffix)hour=hour%12+(suffix==='pm'?12:0);
      if(!suffix&&!timeMatch[2]&&hour>=1&&hour<=12)return {tool:'fit_activity',confirmationRequired:false,mutating:false,answer:'Please specify am or pm, or use a 24-hour time such as 14:00.'};
      if(minute<60&&hour<24)requested=hour*60+minute;
    }
    const date=context.tripDates?.[0] ? new Date(`${context.tripDates[0]}T00:00:00Z`) : null;
    const targetDate=date&&Number.isFinite(date.getTime())?new Date(date.getTime()+day*86400000).toISOString().slice(0,10):null;
    const dayActivities=(context.activities||[]).filter(activity=>activity.date===targetDate).sort((a,b)=>minutes(a.time)-minutes(b.time));
    if(requested!==null){
      const clashes=dayActivities.filter(activity=>{
        const start=minutes(activity.time);
        return start!=null&&!(requested+duration+15<=start||start+activity.durationMinutes+15<=requested);
      });
      return {tool:'fit_activity',confirmationRequired:false,mutating:false,answer:clashes.length?`At ${timeString(requested)}, that ${duration}-minute activity conflicts with ${clashes.map(activity=>activity.name).join(', ')} including a 15-minute buffer.`:`A ${duration}-minute activity at ${timeString(requested)} fits around the planned activities on day ${day+1}, allowing a 15-minute buffer.`};
    }
    const slots=[];let cursor=540;
    for(const activity of dayActivities){
      const start=minutes(activity.time);
      if(start!=null&&cursor+duration<=start-15)slots.push(timeString(cursor));
      if(start!=null)cursor=Math.max(cursor,start+activity.durationMinutes+15);
      if(slots.length>=3)break;
    }
    if(slots.length<3&&cursor+duration<=1200)slots.push(timeString(cursor));
    return {tool:'fit_activity',confirmationRequired:false,mutating:false,answer:slots.length?`Possible starts on day ${day+1}: ${slots.slice(0,3).join(', ')} (${context.timeZone}). They include a 15-minute travel buffer; verify opening hours and routes.`:`No fitting gap was found on day ${day+1}, including a 15-minute travel buffer.`};
  }
  if(/\bcancelled|cancellation|disruption/.test(q)){
    const cancelled=(context.disruptions||[]).filter(item=>item.status==='open'||item.status==='acknowledged');
    const cancelledBookings=(context.bookings||[]).filter(item=>item.status==='cancelled');
    const names=[...new Set([...cancelled.map(item=>item.title),...cancelledBookings.map(item=>item.name)])];
    return {tool:'get_cancellations',confirmationRequired:false,mutating:false,answer:names.length?`Open disruptions: ${names.join('; ')}. Review the affected booking and linked activity before resolving anything.`:'No open cancellations or disruptions are recorded.'};
  }
  if(/\bnear\b|\bclose\b|\bhotel\b/.test(q)){
    const area=context.accommodation?.area;
    const day=dayIndex(context,q);
    const safeDay=day===null?0:day;
    const count=tripCount(context);
    if(!area||safeDay<0||safeDay>=count)return {tool:'get_nearby',confirmationRequired:false,mutating:false,answer:'No nearby plan is available for that trip day.'};
    let targetDate=context.tripDates?.[0];if(targetDate){const date=new Date(`${targetDate}T00:00:00Z`);targetDate=new Date(date.getTime()+safeDay*86400000).toISOString().slice(0,10);}
    const nearby=(context.activities||[]).filter(activity=>activity.date===targetDate&&typeof activity.area==='string'&&typeof area==='string'&&activity.area.toLowerCase()===area.toLowerCase());
    return {tool:'get_nearby',confirmationRequired:false,mutating:false,answer:nearby.length?`Near ${context.accommodation.name||'your accommodation'} in ${area}: ${nearby.map(activity=>activity.name).join(', ')}. Areas are approximate; verify the route.`:`No planned activities are tagged in ${area} on day ${safeDay+1}.`};
  }
  if(/\bconflicts?\b|\boverlaps?\b/.test(q)){
    const conflicts=[];
    const byDay=(context.activities||[]).reduce((map,activity)=>{(map[activity.date]||(map[activity.date]=[])).push(activity);return map;}, {});
    for(const [date,items] of Object.entries(byDay)){
      const sorted=items.sort((a,b)=>minutes(a.time)-minutes(b.time));
      for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length;j++){
        const first=sorted[i],second=sorted[j];
        const firstEnd=(minutes(first.time)||0)+first.durationMinutes;
        if(firstEnd+15>(minutes(second.time)||0))conflicts.push(`${first.name} and ${second.name} on ${date}`);
      }
    }
    return {tool:'get_conflicts',confirmationRequired:false,mutating:false,answer:conflicts.length?`Detected schedule conflicts: ${conflicts.join('; ')}. A 15-minute travel buffer is included.`:'No overlaps were detected with the 15-minute travel buffer.'};
  }
  if(/\bbooking\b|\breservation\b/.test(q)){
    const bookings=context.bookings||[];
    return {tool:'get_bookings',confirmationRequired:false,mutating:false,answer:bookings.length?`Tracked bookings: ${bookings.map(item=>`${item.name} (day ${item.date}, ${item.status})`).join('; ')}.`:'No bookings are tracked yet.'};
  }
  if(/\bschedule\b|\bplan\b|\bmorning\b|\bafternoon\b|\bevening\b|\btomorrow\b|\btoday\b/.test(q)){
    let day=dayIndex(context,q);
    if(day===null)day=context.selectedDate&&context.tripDates?.[0]?0:0;
    if(!Number.isInteger(day)||day<0||day>=tripCount(context))return {tool:'get_schedule',confirmationRequired:false,mutating:false,answer:'That date is outside the trip.'};
    const date=context.tripDates?.[0]?new Date(`${context.tripDates[0]}T00:00:00Z`) : null;
    const targetDate=date?new Date(date.getTime()+day*86400000).toISOString().slice(0,10):null;
    let items=(context.activities||[]).filter(activity=>activity.date===targetDate);
    if(/\bmorning\b/.test(q))items=items.filter(activity=>(minutes(activity.time)||0)<720);
    if(/\bafternoon\b/.test(q))items=items.filter(activity=>(minutes(activity.time)||0)>=720&&(minutes(activity.time)||0)<1020);
    if(/\bevening\b/.test(q))items=items.filter(activity=>(minutes(activity.time)||0)>=1020);
    items=items.sort((a,b)=>minutes(a.time)-minutes(b.time));
    return {tool:'get_schedule',confirmationRequired:false,mutating:false,answer:items.length?`Day ${day+1}: ${items.map(item=>`${item.time} ${item.name}`).join('; ')} (${context.timeZone}).`:`No activities are planned for that period on day ${day+1} (${context.timeZone}).`};
  }
  return null;
}
