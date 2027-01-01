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
export const defaultTrip = { destination:'Lisbon, Portugal', start:'2027-05-12', end:'2027-05-16', budget:1500, interests:['Culture','Food & drink','Sightseeing'], hotel:'Memmo Alfama Hotel', hotelArea:'Alfama', hotelCost:145, transport:'Flight to Lisbon', transportCost:240, travelers:2, activities:[], excluded:[] };
export function daysBetween(start,end) { const a=Date.parse(`${start}T00:00:00Z`), b=Date.parse(`${end}T00:00:00Z`); return Number.isFinite(a)&&Number.isFinite(b) ? Math.round((b-a)/86400000)+1 : 0; }
export function dateAt(start, offset) { const d=new Date(`${start}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+offset); return d.toISOString().slice(0,10); }
export function minutes(time) { const [h,m]=time.split(':').map(Number); return h*60+m; }
export function timeString(value) { return `${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`; }
export function travelMinutes(a,b) { if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(b.x)) return 15; return Math.max(10, Math.round(Math.hypot(a.x-b.x,a.y-b.y)*7/5)*5); }
export function buildItinerary(trip) {
  const count=daysBetween(trip.start,trip.end); if (count<1 || count>31) return [];
  const lisbon=trip.destination.toLowerCase().includes('lisbon') || trip.destination.toLowerCase().includes('lisboa');
  const generic = [
    {id:'generic-culture',name:`Explore local culture in ${trip.destination}`,category:'Culture',description:'Discover a museum, landmark, or cultural space that interests you.',backup:'Take a self-guided neighborhood walk'},
    {id:'generic-food',name:'Try the local food scene',category:'Food & drink',description:'Find a local market or restaurant to sample regional favorites.',backup:'Visit a nearby café'},
    {id:'generic-sights',name:'Discover the city highlights',category:'Sightseeing',description:'Choose a landmark or viewpoint to explore at your own pace.',backup:'Explore a local park'},
    {id:'generic-experience',name:'Enjoy a local experience',category:'Experience',description:'Find a walk, workshop, or activity that suits your interests.',backup:'Take a leisurely neighborhood walk'}
  ].map(a=>({...a,area:'Confirm location',duration:90,cost:null,open:9,close:18}));
  const source=(lisbon ? catalog : generic).filter(a=>!trip.excluded?.includes(a.id));
  // Select preferred activities first within the money left after fixed costs, then group by area.
  let remaining=Math.max(0, Number(trip.budget)-Math.max(0,count-1)*Number(trip.hotelCost)-Number(trip.transportCost));
  const preferred=[...source].sort((a,b)=>Number(trip.interests.includes(b.category))-Number(trip.interests.includes(a.category)));
  const affordable=preferred.filter(a=>{ if(a.cost>remaining)return false; remaining-=a.cost; return true; });
  const sorted=affordable.sort((a,b)=>(a.x ?? 0)-(b.x ?? 0));
  const groups=Array.from({length:count},()=>[]);
  sorted.forEach((item,i)=>groups[Math.min(count-1,Math.floor(i/Math.ceil(sorted.length/count)))].push(item));
  return groups.flatMap((items,day)=>{ let cursor=9*60+30, previous=null; return items.map((item,index)=>{ cursor=Math.max(cursor+(previous?travelMinutes(previous,item):0),item.open*60); const entry={...item, key:`${day}-${item.id}`, day, time:timeString(cursor)}; cursor+=item.duration; previous=item; return entry; }).filter(a=>minutes(a.time)+a.duration<=a.close*60); });
}
export function conflicts(activities) { const found=[]; for(let i=0;i<activities.length;i++) for(let j=i+1;j<activities.length;j++){const a=activities[i],b=activities[j]; if(a.day!==b.day) continue; const [first,second]=minutes(a.time)<=minutes(b.time)?[a,b]:[b,a]; if(minutes(first.time)+first.duration+travelMinutes(first,second)>minutes(second.time)) found.push([first,second]); } return found; }
export function totals(trip) { const count=daysBetween(trip.start,trip.end); const activities=trip.activities.reduce((sum,a)=>sum+Number(a.cost||0),0); const stay=Math.max(0,count-1)*Number(trip.hotelCost||0); const transport=Number(trip.transportCost||0); return {activities,stay,transport,total:activities+stay+transport}; }
export function answerQuestion(question, trip, selectedDay=0) {
  const q=question.toLowerCase(), count=daysBetween(trip.start,trip.end), today=new Date().toISOString().slice(0,10); let day=selectedDay;
  const todayIndex=Math.round((Date.parse(`${today}T00:00:00Z`)-Date.parse(`${trip.start}T00:00:00Z`))/86400000);
  if(q.includes('tomorrow') || q.includes('today')) { day=todayIndex+(q.includes('tomorrow')?1:0); if(day<0||day>=count) return `That date is outside your trip. Select a trip day to explore its plans.`; }
  let items=trip.activities.filter(a=>a.day===day).sort((a,b)=>minutes(a.time)-minutes(b.time));
  if(q.includes('morning')) items=items.filter(a=>minutes(a.time)<720);
  if(q.includes('cancel')) return 'Use “Find alternative” on an activity to replace it in the same time slot. The schedule and budget will update, and any conflicts will be flagged.';
  if(q.includes('budget')||q.includes('cost')||q.includes('spend')) {const t=totals(trip); return `Your estimated trip total is $${t.total} of your $${trip.budget} budget, including $${t.stay} for accommodation, $${t.transport} for transportation, and $${t.activities} for activities.`;}
  if(q.includes('hotel')||q.includes('close')||q.includes('near')) {const near=trip.activities.filter(a=>a.area?.toLowerCase()===trip.hotelArea.toLowerCase()); return near.length?`Near ${trip.hotel} in ${trip.hotelArea}: ${near.map(a=>a.name).join(', ')}. Areas are approximate; check the route before leaving.`:`I don't have any activities tagged in ${trip.hotelArea}. Add an activity in that area to see it here.`;}
  if(q.includes('fit')||q.includes('conflict')) {const issues=conflicts(trip.activities); return issues.length?`There ${issues.length===1?'is':'are'} ${issues.length} schedule conflict${issues.length===1?'':'s'}. ${issues.map(([a,b])=>`${a.name} and ${b.name} need more time between them`).join('; ')}.`:'Your current activities have no detected overlaps, including estimated travel time. Add an activity with its time and duration to check whether it fits.';}
  if(q.includes('what')||q.includes('schedule')||q.includes('plan')||q.includes('morning')) return items.length?`For day ${day+1}: ${items.map(a=>`${a.time} ${a.name}`).join('; ')}.`:`There are no ${q.includes('morning')?'morning ':''}activities planned for that day yet.`;
  return 'I can help with your daily schedule, budget, nearby activities, conflicts, and cancellations. Try asking “What is planned for today?”';
}

// Assign transport to the first day and each night's lodging to its preceding day.
export function dailyTotals(trip, day) {
  const count = daysBetween(trip.start, trip.end);
  if (day < 0 || day >= count) return { activities: 0, stay: 0, transport: 0, total: 0, unknown: 0 };
  const items = trip.activities.filter(a => a.day === day);
  const activities = items.reduce((sum, a) => sum + Number(a.cost || 0), 0);
  const stay = day < count - 1 ? Number(trip.hotelCost || 0) : 0;
  const transport = day === 0 ? Number(trip.transportCost || 0) : 0;
  return { activities, stay, transport, total: activities + stay + transport, unknown: items.filter(a => a.cost == null).length };
}

export function itineraryText(trip) {
  const count = daysBetween(trip.start, trip.end);
  const lines = [`${trip.destination} | ${trip.start} – ${trip.end}`, `${trip.travelers} traveler(s)`, `Accommodation: ${trip.hotel} (${trip.hotelArea})`, `Transportation: ${trip.transport}`, `Estimated total: $${totals(trip).total} of $${trip.budget} budget`, ''];
  for (let day = 0; day < count; day++) {
    const daily = dailyTotals(trip, day);
    lines.push(`DAY ${day + 1} — ${dateAt(trip.start, day)} | Estimated: $${daily.total}${daily.unknown ? ' + unknown costs' : ''}`);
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
