import { dateKey, validPrice } from './inventory-feeds.js';

export const minute=60_000, day=86_400_000;
export const currency=value=>typeof value==='string' && /^[A-Z]{3}$/.test(value);
const code=(value,size)=>typeof value==='string' && value.length===size && /^[A-Z]+$/.test(value);
const date=value=>typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && dateKey(Date.parse(value))===value;
const travelDate=(value,now)=>date(value) && value>=dateKey(now) && value<=dateKey(now+730*day);
const party=value=>Number.isInteger(value) && value>=1 && value<=99;
const instant=value=>typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)
  && new Date(Date.parse(value)+0).toJSON()?.slice(0,19)===value.slice(0,19) ? Date.parse(value) : NaN;
const flight=value=>typeof value==='string' && /^(?:[A-Z]{2}|[A-Z][0-9]|[0-9][A-Z])[1-9][0-9]{0,3}[A-Z]?$/.test(value);
const boundedText=(value,size)=>typeof value==='string' && value.trim().length<=size && !/[\x00-\x1f\x7f]/.test(value)?value.trim():'';
const validCategories=['flight','hotel','transfer','activity','visa'];
const safeUrl=value=>{
  if(typeof value!=='string' || value.length>1000 || !value.startsWith('https://'))return null;
  try {
    const url=new URL(value);
    return !url.username && !url.password && !url.hash?url:null;
  } catch {return null;}
};
const approvedOrigins=raw=>new Set((raw || '').split(',').map(value=>safeUrl(value.trim()))
  .filter(url=>url?.pathname==='/' && !url.search).map(url=>url.origin));

export function quoteQuery(input,now) {
  const {category,origin,destination,start,end,currency:ccy,party:count,nationality,pickupTime}=input ?? {};
  if(!validCategories.includes(category) || !travelDate(start,now) || !currency(ccy) || !party(count))return null;
  // Send coded locations only; free text pasted from email never goes to a supplier.
  const query={category,destination,start,party:count,currency:ccy};
  if(category==='visa') {
    if(!code(destination,2) || !code(nationality,2))return null;
    query.nationality=nationality;
  } else if(!code(destination,3))return null;
  if(['flight','transfer'].includes(category)) {
    if(!code(origin,3) || origin===destination)return null;
    query.origin=origin;
  }
  if(category==='transfer') {
    if(typeof pickupTime!=='string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(pickupTime))return null;
    query.pickupTime=pickupTime;
  }
  if(category==='hotel' || (category==='flight' && end)) {
    if(!travelDate(end,now) || end<=start)return null;
    query.end=end;
  }
  return query;
}
export function disruptionQuery(input,now) {
  const quote=quoteQuery({...input,category:'flight',end:undefined},now);
  if(!quote || !flight(input.flight) || (input.originalAmount!=null && !validPrice(input.originalAmount)))return null;
  const {origin,destination,start}=quote;
  return {criteria:{flight:input.flight,origin,destination,start},quote,originalAmount:input.originalAmount ?? null};
}
export function rulesQuery(input,now) {
  const {topic,destination,nationality,start}=input ?? {};
  if(!['entry','closures'].includes(topic) || !code(destination,2) || !travelDate(start,now))return null;
  if(topic==='entry' && !code(nationality,2))return null;
  return {topic,destination,start,...(topic==='entry'?{nationality}:{})};
}

async function readJson(response) {
  if(!response.ok || !response.body) {
    await response.body?.cancel();
    throw Error('source unavailable');
  }
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>512*1024)throw Error('source response too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    if(size>512*1024)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

export function createOpsConnectors({env,fetchImpl,clock}) {
  const region=env.TRAVELPILOT_OPS_REGION;
  const regionValid=typeof region==='string' && /^[a-z0-9][a-z0-9-]{1,31}$/.test(region);
  const suppliers=new Set((env.TRAVELPILOT_OPS_APPROVED_SUPPLIERS || '').split(',').map(value=>value.trim())
    .filter(value=>/^[a-z0-9][a-z0-9_-]{0,39}$/.test(value)));
  const connectors={};
  const age={status:10*minute,inventory:15*minute,rules:60*minute};
  for(const key of Object.keys(age)) {
    const prefix='TRAVELPILOT_OPS_'+key.toUpperCase();
    const url=safeUrl(env[prefix+'_URL']);
    const token=env[prefix+'_TOKEN'];
    const origins=approvedOrigins(env[prefix+'_CITATION_ORIGINS']);
    if(regionValid && env[prefix+'_REGION']===region && url && origins.size
      && (!token || /^[!-~]{1,1000}$/.test(token)) && (key!=='inventory' || suppliers.size)) {
      connectors[key]={url,token,origins};
    }
  }
  async function lookup(key,query) {
    const connector=connectors[key];
    if(!connector)return {status:'not_configured'};
    const {url,token,origins}=connector;
    const payload=await readJson(await fetchImpl(url.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
      headers:{'Content-Type':'application/json','Accept':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(query)}));
    const now=clock(), observedAt=instant(payload?.observedAt);
    if(!Number.isFinite(observedAt) || observedAt>now+minute || observedAt+age[key]<=now
      || Object.entries(query).some(([name,value])=>payload.criteria?.[name]!==value))throw Error('unverified source response');
    const freshUntil=observedAt+age[key];
    const cite=value=>{
      const parsed=safeUrl(value);
      if(!parsed || !origins.has(parsed.origin))throw Error('unapproved citation');
      return parsed.href;
    };
    if(key==='status') {
      if(!['scheduled','on_time','delayed','cancelled','departed','arrived'].includes(payload.status)
        || (payload.status==='delayed' && (!Number.isInteger(payload.delayMinutes) || payload.delayMinutes<1 || payload.delayMinutes>10080)))throw Error('unknown flight status');
      return {status:'verified',value:{state:payload.status,delayMinutes:payload.status==='delayed'?payload.delayMinutes:null,
        citation:cite(payload.citation),observedAt,freshUntil}};
    }
    if(key==='rules') {
      const summary=boundedText(payload.summary,600);
      if(!summary)throw Error('missing source summary');
      return {status:'verified',value:{summary,citation:cite(payload.citation),observedAt,freshUntil}};
    }
    if(!Array.isArray(payload.offers) || payload.offers.length>100)throw Error('invalid offers');
    const offers=[];
    for(const offer of payload.offers) {
      if(!suppliers.has(offer?.supplier))continue;
      if(!['firm','indicative'].includes(offer.availability) || !currency(offer.currency) || !validPrice(offer.amount))throw Error('invalid quote');
      const expiry=instant(offer.expiresAt);
      if(!Number.isFinite(expiry))throw Error('missing quote expiry');
      if(expiry<=now || offer.currency!==query.currency)continue;
      let departure=null, flights=null;
      if(query.category==='flight') {
        departure=instant(offer.departsAt);
        flights=Array.isArray(offer.flights) && offer.flights.length>0 && offer.flights.length<=12 && offer.flights.every(flight)?offer.flights:null;
        if(!Number.isFinite(departure) || !flights)throw Error('flight details missing');
        if(departure<=now || flights.includes(query.excludeFlight))continue;
      }
      const usableUntil=Math.min(freshUntil,expiry,departure ?? Infinity);
      offers.push({supplier:offer.supplier,amount:offer.amount,currency:offer.currency,departure,flights,availability:offer.availability,
        citation:cite(offer.citation),observedAt,freshUntil:usableUntil,
        confidence:80+(offer.availability==='firm'?10:0)+(usableUntil-now>=5*minute?10:0)});
    }
    return {status:offers.length?'verified':'no_verified_offers',value:offers.sort((a,b)=>a.amount-b.amount).slice(0,5)};
  }
  return {lookup,region:regionValid?region:null,capabilities:Object.keys(connectors)};
}
