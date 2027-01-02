import { searchLocations, fetchForecast } from './weather.js';
import { createDisruption } from './disruption-model.js';

export const ADAPTER_CAPABILITIES = Object.freeze({
  open_meteo: Object.freeze({kind:'weather',search:true,forecast:true,bookingStatus:false,liveActions:false}),
  manual: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:true,liveActions:false}),
  airline: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
  rail: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
  hotel: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
  activity: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
  booking_platform: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
  other: Object.freeze({kind:'booking',search:false,forecast:false,bookingStatus:false,liveActions:false}),
});

export class AdapterError extends Error {
  constructor(code,message){super(message);this.name='AdapterError';this.code=code;}
}

function isoNow(now) {
  const value=typeof now==='function'?now():now;
  const date=value instanceof Date?value:new Date(value);
  if(!Number.isFinite(date.getTime()))throw new AdapterError('invalid_time','Adapter time is invalid.');
  return date.toISOString();
}

export function createProviderAdapterRegistry({fetchImpl=fetch,now=()=>Date.now(),statusUrl='',actionUrl='',apiKey=''}={}) {
  return {
    capabilities() {
      return Object.fromEntries(Object.entries(ADAPTER_CAPABILITIES).map(([id,capability])=>[id,{...capability}]));
    },
    get(id) {
      return Object.hasOwn(ADAPTER_CAPABILITIES,id)?{id,...ADAPTER_CAPABILITIES[id]}:null;
    },
    async searchLocations(query,options={}) {
      return searchLocations(query,{fetchImpl,signal:options.signal});
    },
    async fetchForecast(location,options={}) {
      return fetchForecast(location,{fetchImpl,signal:options.signal,now:typeof options.now==='number'?options.now:undefined});
    },
    async refreshBooking(booking) {
      if(!booking||typeof booking!=='object'||Array.isArray(booking)||typeof booking.key!=='string'||!booking.key)throw new AdapterError('invalid_booking','A valid booking is required.');
      const provider=typeof booking.provider==='string'?booking.provider:'manual';
      const checkedAt=isoNow(now);
      if(provider==='manual'||provider==='') {
        return {ok:true,adapter:'manual',checkedAt,status:booking.status||'pending',bookingStatusKnown:true,live:false,disruption:null};
      }
      const capability=ADAPTER_CAPABILITIES[provider];
      if(!capability)throw new AdapterError('unknown_adapter','The booking provider is not supported.');
      if(!capability.bookingStatus) {
        if(!statusUrl||!apiKey)return {ok:false,adapter:provider,checkedAt,status:booking.status||'pending',bookingStatusKnown:false,live:false,error:'live_status_unavailable'};
        let url;
        try{url=new URL(statusUrl);if(!['https:','http:'].includes(url.protocol))throw new Error();}catch{throw new AdapterError('invalid_adapter_url','The provider status endpoint is invalid.');}
        const response=await fetchImpl(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`},body:JSON.stringify({provider,booking}),signal:AbortSignal.timeout(15000),redirect:'error'});
        if(!response.ok)throw new AdapterError('adapter_unavailable','The provider status endpoint is unavailable.');
        const data=await response.json();
        const status=['pending','confirmed','cancelled','resolved'].includes(data?.status)?data.status:booking.status||'pending';
        const delayMinutes=Number.isInteger(data?.delayMinutes)&&data.delayMinutes>=0&&data.delayMinutes<=10080?data.delayMinutes:0;
        const updatedTime=typeof data?.updatedTime==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.updatedTime)?data.updatedTime:null;
        return {ok:true,adapter:provider,checkedAt,status,bookingStatusKnown:true,live:true,delayMinutes,updatedTime,disruption:data?.disruption&&typeof data.disruption==='object'?data.disruption:null};
      }
      throw new AdapterError('live_status_unavailable','Live booking status is not configured.');
    },
    async performAction(booking,action,{confirmed=false,spendingLimit=0}={}) {
      if(!booking||typeof booking!=='object'||!['cancel','rebook_confirm'].includes(action))throw new AdapterError('invalid_action','A valid provider action is required.');
      if(!confirmed)throw new AdapterError('confirmation_required','Provider actions require confirmation.');
      if(action==='rebook_confirm'&&!Number.isFinite(spendingLimit)||action==='rebook_confirm'&&(spendingLimit<0||spendingLimit>100000000))throw new AdapterError('invalid_spending_limit','A valid spending limit is required.');
      if(!actionUrl||!apiKey)throw new AdapterError('live_actions_unavailable','Live booking actions are not configured.');
      let url;try{url=new URL(actionUrl);if(!['https:','http:'].includes(url.protocol))throw new Error();}catch{throw new AdapterError('invalid_adapter_url','The provider action endpoint is invalid.');}
      const response=await fetchImpl(url,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${apiKey}`},body:JSON.stringify({action,confirmed:true,spendingLimit,booking}),signal:AbortSignal.timeout(15000),redirect:'error'});
      if(!response.ok)throw new AdapterError('adapter_unavailable','The provider action endpoint is unavailable.');
      const data=await response.json();
      return {ok:true,adapter:booking.provider||'manual',action,confirmed:true,requestedAt:isoNow(now),result:data?.result&&typeof data.result==='object'?data.result:{status:'pending'}};
    },
  };
}

export function applyBookingRefresh(trip, bookingKey, result, now=()=>new Date()) {
  if(!trip||typeof trip!=='object'||typeof bookingKey!=='string'||!result||typeof result!=='object')return null;
  const booking=(trip.bookings||[]).find(item=>item.key===bookingKey);
  if(!booking)return null;
  const checkedAt=typeof result.checkedAt==='string'?result.checkedAt:isoNow(now);
  const updated={...booking,lastCheckedAt:checkedAt};
  let disruption=null;
  if(result.status==='cancelled'&&booking.status!== 'cancelled'){
    disruption=createDisruption({
      key:`disruption-${crypto.randomUUID()}`,
      kind:'cancellation',
      status:'open',
      severity:'critical',
      source:result.live?'provider':'manual',
      bookingKey:booking.key,
      activityKey:booking.activityKey,
      day:booking.day,
      detectedAt:checkedAt,
      title:`Cancelled booking: ${booking.name}`,
      detail:'Provider or manual status indicates cancellation. Review linked plans.',
      previous:{status:booking.status},
      next:{status:'cancelled'},
    });
    updated.status='cancelled';
  } else if(Number.isInteger(result.delayMinutes)&&result.delayMinutes>0){
    disruption=createDisruption({
      key:`disruption-${crypto.randomUUID()}`,
      kind:'delay',
      status:'open',
      severity:'warning',
      source:result.live?'provider':'manual',
      bookingKey:booking.key,
      activityKey:booking.activityKey,
      day:booking.day,
      detectedAt:checkedAt,
      title:`Delayed booking: ${booking.name}`,
      detail:`Provider status reports a ${result.delayMinutes}-minute delay. Review downstream itinerary times.`,
      previous:{time:booking.time},
      next:{delayMinutes:result.delayMinutes},
    });
  } else if(typeof result.updatedTime==='string'&&result.updatedTime!==booking.time){
    disruption=createDisruption({
      key:`disruption-${crypto.randomUUID()}`,
      kind:'schedule_change',
      status:'open',
      severity:'warning',
      source:result.live?'provider':'manual',
      bookingKey:booking.key,
      activityKey:booking.activityKey,
      day:booking.day,
      detectedAt:checkedAt,
      title:`Schedule changed: ${booking.name}`,
      detail:`Provider time changed from ${booking.time||'unspecified'} to ${result.updatedTime}.`,
      previous:{time:booking.time},
      next:{time:result.updatedTime},
    });
    updated.time=result.updatedTime;
  }
  return {booking:updated,disruption};
}
