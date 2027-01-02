import { GROUP_LIMIT, PAYMENT_LIMIT, MAX_EXPENSE_USD, MAX_GROUP_CENTS, validSplit } from './group-expenses.js';
import { validWeatherLocation } from './weather.js';
import { dateAt, daysBetween, minutes, timeString, findOpenSlots, validTimeZone, tripTimeZone } from './planner.js';
import { BOOKING_KINDS, BOOKING_STATUSES, BOOKING_PROVIDERS, DISRUPTION_KINDS, DISRUPTION_STATUSES, DISRUPTION_SEVERITIES } from './disruption-model.js';
import { AUTOMATION_MODES, normalizeAutomation } from './automation.js';

const TRAVELER_LIMIT=20;

// Offer up to three distinct gaps, with a 15-minute buffer to adjacent stops.
export function availableSlots(activities, day, duration, excludeKey = '') { return findOpenSlots(activities,day,duration,{excludeKey}); }

const encoder = new TextEncoder();
function foldLine(line) {
  let output = '', part = '', length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) { output += `${part}\r\n`; part = ' '; length = 1; }
    part += char; length += bytes;
  }
  return output + part;
}
const calendarUid = value => Array.from(encoder.encode(value), byte => byte.toString(16).padStart(2,'0')).join('');
const calendarEscape = value => String(value ?? '').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
function calendarDate(date, mins) {
  const offset = Math.floor(mins / 1440), normalized = mins % 1440;
  return `${dateAt(date,offset).replaceAll('-','')}T${timeString(normalized).replace(':','')}00`;
}
export function calendarText(trip, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//TravelPilot//Trip itinerary//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH'];
  for (const activity of trip.activities) {
    const date = dateAt(trip.start,activity.day), start = minutes(activity.time);
    const description = [activity.description,activity.backup ? `Backup: ${activity.backup}` : '', `Floating times; trip timezone: ${tripTimeZone(trip)}${trip.timeZone ? '' : ' (device)'}. Confirm availability and travel times.`].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${calendarUid(`${trip.destination}-${trip.start}-${activity.key}`)}@travelpilot.local`, `DTSTAMP:${stamp}`, `DTSTART:${calendarDate(date,start)}`, `DTEND:${calendarDate(date,start+activity.duration)}`, `SUMMARY:${calendarEscape(activity.name)}`, `LOCATION:${calendarEscape(activity.area || '')}`, `DESCRIPTION:${calendarEscape(description)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export function backupText(trip) { return JSON.stringify({format:'travelpilot-trip',version:1,trip},null,2); }

// Treat imports as untrusted input and construct a bounded, known trip shape.
export function parseBackup(text) {
  const fail = () => { throw new Error('This is not a valid TravelPilot backup.'); };
  let data;
  try { data = JSON.parse(text); } catch { fail(); }
  if (!data || data.format !== 'travelpilot-trip' || data.version !== 1 || !data.trip || typeof data.trip !== 'object' || Array.isArray(data.trip)) fail();
  const source=data.trip;
  const str=(v,max=160,empty=false)=>{if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))fail();return v;};
  const number=(v,min,max,integer=false)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))fail();return v;};
  const arr=(v,max)=>{if(!Array.isArray(v)||v.length>max)fail();return v;};
  const date=v=>{str(v,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){fail();}const parsed=new Date(`${v}T00:00:00Z`);if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==v)fail();return v;};
  const start=date(source.start),end=date(source.end),count=daysBetween(start,end);
  if(count<1||count>31)fail();
  const itemKeys=new Set(), packKeys=new Set(), expenseKeys=new Set(), bookingKeys=new Set();
  const key=(v,keys)=>{str(v,200);if(keys.has(v))fail();keys.add(v);return v;};
  const activities=arr(source.activities,1000).map(a=>{
    if(!a||typeof a!=='object'||Array.isArray(a))fail();
    const time=str(a.time,5);if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))fail();
    const item={key:key(a.key,itemKeys),name:str(a.name,200,true),day:number(a.day,0,count-1,true),time,duration:number(a.duration,1,1440,true),cost:a.cost==null?null:number(a.cost,0,100000000),area:str(a.area ?? '',200,true),category:str(a.category ?? '',100,true),description:str(a.description ?? '',2000,true),backup:str(a.backup ?? '',2000,true)};
    if(a.id!=null)item.id=str(a.id,200); else item.id=null;
    if(a.custom!=null){if(typeof a.custom!=='boolean')fail();item.custom=a.custom;}
    for(const field of ['x','y']) if(a[field]!=null)item[field]=number(a[field],-10000,10000);
    for(const field of ['open','close']) if(a[field]!=null)item[field]=number(a[field],0,24);
    if(a.image!=null){const image=str(a.image,2048);try{if(new URL(image).protocol!=='https:')fail();}catch{fail();}item.image=image;}
    return item;
  });
  const packing=arr(source.packing ?? [],1000).map(item=>{if(!item||typeof item!=='object'||typeof item.done!=='boolean')fail();return {key:key(item.key,packKeys),name:str(item.name,200),done:item.done};});
  const travelerKeys=new Set();
  const travelerDetails=arr(source.travelerDetails ?? [],TRAVELER_LIMIT).map(item=>{
    if(!item||typeof item!=='object')fail();
    const dateOfBirth=str(item.dateOfBirth ?? '',10,true);
    if(dateOfBirth){
      const parsed=new Date(`${dateOfBirth}T00:00:00Z`);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==dateOfBirth)fail();
    }
    return {key:key(item.key,travelerKeys),name:str(item.name,80),relationship:str(item.relationship ?? '',80,true),dateOfBirth,nationality:str(item.nationality ?? '',80,true),email:str(item.email ?? '',254,true),phone:str(item.phone ?? '',40,true),notes:str(item.notes ?? '',500,true)};
  });
  const memberKeys=new Set(), paymentKeys=new Set();
  const groupMembers=arr(source.groupMembers ?? [],GROUP_LIMIT).map(item=>{
    if(!item||typeof item!=='object')fail();
    return {key:key(item.key,memberKeys),name:str(item.name,80)};
  });
  const expenses=arr(source.expenses ?? [],1000).map(item=>{
    if(!item||typeof item!=='object')fail();
    const expense={key:key(item.key,expenseKeys),name:str(item.name,200),amount:number(item.amount,0,MAX_EXPENSE_USD),day:number(item.day,0,count-1,true)};
    if(item.split!=null){
      const {payer,participants}=item.split;
      if(!validSplit(payer,participants,groupMembers) || expense.amount<0.01)fail();
      expense.split={payer,participants:[...participants]};
    }
    return expense;
  });
  const groupPayments=arr(source.groupPayments ?? [],PAYMENT_LIMIT).map(item=>{
    if(!item||typeof item!=='object'||item.from===item.to||!memberKeys.has(item.from)||!memberKeys.has(item.to))fail();
    return {key:key(item.key,paymentKeys),from:item.from,to:item.to,cents:number(item.cents,1,MAX_GROUP_CENTS,true)};
  });
  if(groupPayments.reduce((sum,item)=>sum+item.cents,0)>MAX_GROUP_CENTS)fail();
  const bookings=arr(source.bookings ?? [],1000).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))fail();
    const kind=str(item.kind,20),status=str(item.status,20),time=str(item.time ?? '',5,true);
    if(!BOOKING_KINDS.includes(kind)||!BOOKING_STATUSES.includes(status)||(time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)))fail();
    const booking={key:key(item.key,bookingKeys),name:str(item.name,200),kind,status,day:number(item.day,0,count-1,true),time,reference:str(item.reference ?? '',100,true),notes:str(item.notes ?? '',500,true),activityKey:str(item.activityKey ?? '',200,true)};
    if(item.provider!==undefined){
      const provider=str(item.provider,100);
      if(!BOOKING_PROVIDERS.includes(provider))fail();
      booking.provider=provider;
    }
    if(item.externalId!==undefined)booking.externalId=str(item.externalId,200,true);
    if(item.lastCheckedAt!==undefined){
      booking.lastCheckedAt=str(item.lastCheckedAt,40,true);
      if(booking.lastCheckedAt){
        const checked=new Date(booking.lastCheckedAt);
        if(!Number.isFinite(checked.getTime()))fail();
      }
    }
    if(item.cancellationPolicy!==undefined)booking.cancellationPolicy=str(item.cancellationPolicy,1000,true);
    if(item.price!==undefined){
      if(!item.price||typeof item.price!=='object'||Array.isArray(item.price)||typeof item.price.confirmed!=='boolean')fail();
      const amount=item.price.amount===null?null:(typeof item.price.amount==='number'?number(item.price.amount,0,100000000):fail());
      const currency=str(item.price.currency ?? 'USD',12);
      booking.price={amount,currency,confirmed:item.price.confirmed};
    }
    return booking;
  });
  const disruptionKeys=new Set();
  const disruptions=arr(source.disruptions ?? [],1000).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))fail();
    const kind=str(item.kind,30),status=str(item.status,30),severity=str(item.severity,30);
    if(!DISRUPTION_KINDS.includes(kind)||!DISRUPTION_STATUSES.includes(status)||!DISRUPTION_SEVERITIES.includes(severity))fail();
    const detectedAt=str(item.detectedAt ?? '',40,true),resolvedAt=str(item.resolvedAt ?? '',40,true);
    if(detectedAt&&!Number.isFinite(new Date(detectedAt).getTime()))fail();
    if(resolvedAt&&!Number.isFinite(new Date(resolvedAt).getTime()))fail();
    if(status==='resolved'&&!resolvedAt)fail();
    const disruption={key:key(item.key,disruptionKeys),kind,status,severity,source:str(item.source ?? 'manual',100,true),bookingKey:str(item.bookingKey ?? '',200,true),activityKey:str(item.activityKey ?? '',200,true),day:item.day==null?null:number(item.day,0,count-1,true),detectedAt,title:str(item.title,200),detail:str(item.detail ?? '',1000,true),previous:item.previous==null?null:item.previous,next:item.next==null?null:item.next,resolvedAt:resolvedAt||null};
    if(disruption.previous!=null&&(typeof disruption.previous!=='object'||Array.isArray(disruption.previous)))fail();
    if(disruption.next!=null&&(typeof disruption.next!=='object'||Array.isArray(disruption.next)))fail();
    return disruption;
  });
  const stayDates=new Set();
  const stays=arr(source.stays ?? [],30).map(item=>{
    if(!item || typeof item!=='object' || Array.isArray(item))fail();
    const day=date(item.date);
    if(day<start || day>=end || stayDates.has(day))fail();
    stayDates.add(day);
    return {date:day,name:str(item.name,80),area:str(item.area,80),cost:number(item.cost,0,100000000)};
  });
  const timeZone=str(source.timeZone ?? '',100,true);if(!validTimeZone(timeZone))fail();
  let weatherLocation=null;
  if(source.weatherLocation!=null){const loc=source.weatherLocation;if(!validWeatherLocation(loc))fail();weatherLocation={name:loc.name,admin:loc.admin,country:loc.country,latitude:loc.latitude,longitude:loc.longitude,timeZone:loc.timeZone};}
  let travelCosts;
  if(source.travelCosts!=null) {
    const leg=value=>{if(!value||typeof value!=='object'||Array.isArray(value)||!['flight','train','bus'].includes(value.mode))fail();return {mode:value.mode,costUSD:value.costUSD===null?null:number(value.costUSD,0,100000)};};
    travelCosts={outbound:leg(source.travelCosts.outbound),return:leg(source.travelCosts.return)};
  }
  const transportUnknown=source.transportUnknown===undefined?Number(Boolean(travelCosts?.outbound.costUSD===null))+Number(Boolean(travelCosts?.return.costUSD===null)):number(source.transportUnknown,0,2,true);
  let automation={mode:'notify',spendingLimit:0};
  if(source.automation!==undefined){
    if(!source.automation||typeof source.automation!=='object'||Array.isArray(source.automation))fail();
    const mode=str(source.automation.mode,30);
    if(!AUTOMATION_MODES.some(([value])=>value===mode))fail();
    automation=normalizeAutomation({mode,spendingLimit:source.automation.spendingLimit==null?0:number(source.automation.spendingLimit,0,100000000)});
  }
  return {boarding:str(source.boarding ?? '',200,true),destination:str(source.destination,200,true),timeZone,weatherLocation,start,end,budget:number(source.budget,0,100000000),interests:arr(source.interests,30).map(v=>str(v,100)),hotel:str(source.hotel,200,true),hotelArea:str(source.hotelArea,200,true),hotelCost:number(source.hotelCost,0,100000000),stays,transport:str(source.transport,200,true),transportCost:number(source.transportCost,0,100000000),transportUnknown,...(travelCosts?{travelCosts}:{}),travelers:number(source.travelers,1,20,true),travelerDetails,activities,excluded:arr(source.excluded ?? [],1000).map(v=>str(v,200)),packing,expenses,bookings,disruptions,automation,...(source.groupMembers==null?{}:{groupMembers}),...(source.groupPayments==null?{}:{groupPayments})};
}
