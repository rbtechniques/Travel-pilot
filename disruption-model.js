export const BOOKING_KINDS=['transport','stay','activity','other'];
export const BOOKING_STATUSES=['pending','confirmed','cancelled','resolved'];
export const BOOKING_PROVIDERS=['manual','airline','rail','hotel','activity','booking_platform','other'];
export const DISRUPTION_KINDS=['cancellation','delay','closure','availability','schedule_change','weather','price_change','booking_mismatch','other'];
export const DISRUPTION_STATUSES=['open','acknowledged','resolved'];
export const DISRUPTION_SEVERITIES=['info','warning','critical'];

export function createDisruption({
  key,
  kind='other',
  status='open',
  severity='warning',
  source='manual',
  bookingKey='',
  activityKey='',
  day=null,
  detectedAt,
  resolvedAt=null,
  title,
  detail='',
  previous=null,
  next=null,
} = {}) {
  if(typeof key!=='string'||!key.trim())throw new Error('A disruption key is required.');
  if(!DISRUPTION_KINDS.includes(kind))throw new Error('Invalid disruption kind.');
  if(!DISRUPTION_STATUSES.includes(status))throw new Error('Invalid disruption status.');
  if(!DISRUPTION_SEVERITIES.includes(severity))throw new Error('Invalid disruption severity.');
  if(typeof title!=='string'||!title.trim())throw new Error('A disruption title is required.');
  return {
    key,
    kind,
    status,
    severity,
    source,
    bookingKey,
    activityKey,
    day:Number.isInteger(day)&&day>=0?day:null,
    detectedAt:detectedAt || new Date().toISOString(),
    resolvedAt,
    title:title.trim(),
    detail:typeof detail==='string'?detail:'',
    previous:previous && typeof previous==='object'?structuredClone(previous):null,
    next:next && typeof next==='object'?structuredClone(next):null,
  };
}

export function normalizeDisruption(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  if(typeof value.key!=='string'||!value.key||typeof value.title!=='string'||!value.title)return null;
  return {
    key:value.key,
    kind:DISRUPTION_KINDS.includes(value.kind)?value.kind:'other',
    status:DISRUPTION_STATUSES.includes(value.status)?value.status:'open',
    severity:DISRUPTION_SEVERITIES.includes(value.severity)?value.severity:'warning',
    source:typeof value.source==='string'?value.source.slice(0,100):'manual',
    bookingKey:typeof value.bookingKey==='string'?value.bookingKey:'',
    activityKey:typeof value.activityKey==='string'?value.activityKey:'',
    day:Number.isInteger(value.day)&&value.day>=0?value.day:null,
    detectedAt:typeof value.detectedAt==='string'?value.detectedAt:'',
    resolvedAt:typeof value.resolvedAt==='string'?value.resolvedAt:null,
    title:value.title.slice(0,200),
    detail:typeof value.detail==='string'?value.detail.slice(0,1000):'',
    previous:value.previous&&typeof value.previous==='object'&&!Array.isArray(value.previous)?value.previous:null,
    next:value.next&&typeof value.next==='object'&&!Array.isArray(value.next)?value.next:null,
  };
}

export function normalizeBooking(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  if(typeof value.key!=='string'||typeof value.name!=='string'||!BOOKING_KINDS.includes(value.kind)||!BOOKING_STATUSES.includes(value.status))return null;
  const normalized={...value};
  if(typeof value.provider==='string'){
    if(BOOKING_PROVIDERS.includes(value.provider))normalized.provider=value.provider;
    else delete normalized.provider;
  }
  if(typeof value.externalId==='string')normalized.externalId=value.externalId.slice(0,200);
  else delete normalized.externalId;
  if(typeof value.lastCheckedAt==='string')normalized.lastCheckedAt=value.lastCheckedAt.slice(0,40);
  else delete normalized.lastCheckedAt;
  if(typeof value.cancellationPolicy==='string')normalized.cancellationPolicy=value.cancellationPolicy.slice(0,1000);
  else delete normalized.cancellationPolicy;
  if(value.price&&typeof value.price==='object'&&!Array.isArray(value.price)){
    const amount=typeof value.price.amount==='number'&&Number.isFinite(value.price.amount)&&value.price.amount>=0?value.price.amount:null;
    const currency=typeof value.price.currency==='string'?value.price.currency.slice(0,12):'USD';
    const confirmed=value.price.confirmed===true;
    normalized.price={amount,currency,confirmed};
  }else delete normalized.price;
  return normalized;
}

export function activeDisruptions(trip) {
  return (Array.isArray(trip?.disruptions)?trip.disruptions:[]).filter(item=>item.status!=='resolved');
}

export function disruptionAlerts(trip) {
  const count=Array.isArray(trip?.activities)?trip.activities:null;
  return activeDisruptions(trip).map(item=>{
    const booking=(trip.bookings||[]).find(value=>value.key===item.bookingKey);
    const activity=(count||[]).find(value=>value.key===item.activityKey);
    const day=item.day ?? booking?.day ?? activity?.day ?? null;
    return {
      key:item.key,
      kind:'disruption',
      disruptionKind:item.kind,
      severity:item.severity,
      group:'Disruptions',
      message:item.title,
      detail:item.detail,
      bookingKey:booking?.key,
      activityKey:activity?.key,
      day,
      date:Number.isInteger(day)?undefined:undefined,
    };
  });
}
