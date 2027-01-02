export const categories=['flight','hotel','transfer','activity','visa'];
export const dateKey=time=>new Date(time).toISOString().slice(0,10);
const currencyCode=/^[A-Z]{3}$/;
const specificCode=(value,size)=>typeof value==='string' && value.length===size && /^[A-Z]+$/.test(value);
const clean=(value,max)=>typeof value==='string' && value.trim().length<=max && !/[\x00-\x1f\x7f]/.test(value)?value.trim():'';
const validDate=value=>typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && dateKey(Date.parse(value))===value;
const timePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const pricePattern=/^\d{1,8}(?:\.\d{1,3})?$/;
export const validPrice=amount=>typeof amount==='number' && Number.isFinite(amount) && pricePattern.test(String(amount));

export function inventoryQuery(input,now) {
  const {category,start,end,currency,party}=input ?? {};
  if(!categories.includes(category) || typeof currency!=='string' || !currencyCode.test(currency)
      || !validDate(start) || start<dateKey(now) || start>dateKey(now+730*86400000)
      || !Number.isInteger(party) || party<1 || party>9)return null;
  const destination=clean(input.destination,100), origin=clean(input.origin,100);
  const query={category,start,currency,party,destination};
  if(!destination)return null;
  if(category==='flight') {
    if(!specificCode(origin,3) || !specificCode(destination,3) || origin===destination)return null;
    query.origin=origin;
  }
  if(category==='hotel' || (category==='flight' && end)) {
    if(!validDate(end) || end<start || end>dateKey(now+730*86400000) || (category==='hotel' && end===start))return null;
    query.end=end;
  }
  if(category==='transfer') {
    if(!origin || origin===destination || typeof input.pickupTime!=='string' || !timePattern.test(input.pickupTime))return null;
    Object.assign(query,{origin,pickupTime:input.pickupTime});
  }
  if(category==='activity' && input.detail) {
    const detail=clean(input.detail,100);if(!detail)return null;
    query.detail=detail;
  }
  if(category==='visa') {
    if(!specificCode(destination,2) || !specificCode(input.nationality,2))return null;
    query.nationality=input.nationality;
  }
  return query;
}

async function readJson(response) {
  if(!response.ok || !response.body) {
    await response.body?.cancel();
    throw Error('feed request failed');
  }
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>5*1024*1024)throw Error('feed response too large');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    if(size>5*1024*1024)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
const isoTime=value=>typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) ? Date.parse(value) : NaN;
function safeLink(link) {
  if(typeof link!=='string' || link.length>1000 || !link.startsWith('https://'))return undefined;
  try {
    const url=new URL(link);
    if(!url.username && !url.password)return url.href;
  } catch {}
}
function normalizeOffer(raw,now) {
  const title=clean(raw?.title,160);
  if(!title || !validPrice(raw.amount) || typeof raw.currency!=='string' || !currencyCode.test(raw.currency))throw Error('invalid feed offer');
  const expiry=raw.expiresAt==null?null:isoTime(raw.expiresAt);
  if(Number.isNaN(expiry))throw Error('invalid feed offer expiry');
  if(expiry!==null && expiry<=now)return null;
  return {title,amount:raw.amount,currency:raw.currency,detail:clean(raw.detail,240),expiresAt:expiry===null?null:new Date(expiry).toISOString(),url:safeLink(raw.url)};
}
function endpoint(value) {
  if(!value)return null;
  try {
    const url=new URL(value);
    if(url.protocol==='https:' && !url.username && !url.password && !url.hash)return url.href;
  } catch {}
  return null;
}
const token=value=>typeof value==='string' && /^[!-~]{1,1000}$/.test(value.trim())?value.trim():'';

export function createInventoryFeeds({env,fetchImpl,clock}) {
  const feeds=new Map();
  for(const category of categories) {
    const prefix='TRAVELPILOT_'+category.toUpperCase()+'_FEED';
    const url=endpoint(env[prefix+'_URL']);
    if(url)feeds.set(category,{url,source:clean(env[prefix+'_NAME'],60) || 'Connected travel feed',token:token(env[prefix+'_TOKEN'])});
  }
  const duffelToken=token(env.TRAVELPILOT_DUFFEL_TOKEN);
  const duffelCurrency=env.TRAVELPILOT_DUFFEL_CURRENCY || 'USD';
  if(!feeds.has('flight') && duffelToken && currencyCode.test(duffelCurrency)) {
    feeds.set('flight',{url:'https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=6000',
      token:duffelToken,source:'Duffel',native:true,currency:duffelCurrency});
  }
  const config=Object.fromEntries(Array.from(feeds,([category,{source,currency}])=>[category,{source,currency}]));
  async function lookup(query) {
    const feed=feeds.get(query.category);
    if(!feed || (feed.currency && feed.currency!==query.currency))throw Error('feed not configured for search');
    const headers={'Content-Type':'application/json','Accept':'application/json'};
    if(feed.token)headers.Authorization='Bearer '+feed.token;
    let body=query;
    if(feed.native) {
      headers['Duffel-Version']='v2';
      const {origin,destination,start,end,party}=query;
      const slices=[{origin,destination,departure_date:start}];
      if(end)slices.push({origin:destination,destination:origin,departure_date:end});
      body={data:{slices,passengers:Array.from({length:party},()=>({type:'adult'})),cabin_class:'economy'}};
    }
    const payload=await readJson(await fetchImpl(feed.url,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(9000)}));
    const now=clock();
    let observedAt=now, raw;
    if(feed.native) {
      if(payload?.data?.live_mode!==true || !Array.isArray(payload.data.offers))throw Error('expected live offers');
      raw=payload.data.offers.map(offer=>{
        const {total_amount,total_currency,expires_at,owner,slices}=offer ?? {};
        if(typeof total_amount!=='string' || !pricePattern.test(total_amount) || !expires_at)throw Error('invalid flight offer');
        return {title:owner?.name || 'Flight offer',amount:Number(total_amount),currency:total_currency,expiresAt:expires_at,
          detail:Array.isArray(slices)?slices.map(slice=>{
            const segments=Array.isArray(slice?.segments)?slice.segments:[];
            const departure=segments[0]?.departing_at;
            const stops=Math.max(0,segments.length-1);
            const localTime=typeof departure==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(departure)?departure.slice(0,16).replace('T',' '):'';
            return [localTime,segments.length?(stops?stops+' stop'+(stops===1?'':'s'):'Nonstop'):''].filter(Boolean).join(' · ');
          }).filter(Boolean).join(' / '):''};
      });
    } else {
      observedAt=isoTime(payload?.observedAt);
      if(!Number.isFinite(observedAt) || observedAt<now-15*60000 || observedAt>now+60000 || !Array.isArray(payload.offers))throw Error('expected fresh inventory');
      raw=payload.offers;
    }
    if(raw.length>5000)throw Error('too many offers');
    const offers=raw.map(offer=>normalizeOffer(offer,now)).filter(Boolean);
    const matches=offers.filter(offer=>offer.currency===query.currency).sort((a,b)=>a.amount-b.amount).slice(0,8);
    return {source:feed.source,observedAt:new Date(observedAt).toISOString(),offers:matches,status:matches.length?'quoted':offers.length?'currency_unavailable':'no_offers'};
  }
  return {config,lookup};
}
