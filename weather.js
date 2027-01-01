import { validTimeZone } from './planner.js';

const geocoding='https://geocoding-api.open-meteo.com/v1/search';
const forecast='https://api.open-meteo.com/v1/forecast';
const commonsApi='https://commons.wikimedia.org/w/api.php';
const imageHosts=new Set(['thumb.wikimedia.org','upload.wikimedia.org']);
const landmarkTerms=['landmark','iconic','famous','monument','tower','bridge','palace','castle','temple','shrine','cathedral','basilica','mosque','pagoda','opera house','gate','arch','square','plaza','fortress','colosseum','pantheon','acropolis','pyramid','falls','waterfall','statue','memorial','museum','mausoleum','citadel','historic','world heritage'];
const destinationImageProfiles=[
  {aliases:['paris'],query:'Eiffel Tower Paris',locationTokens:['paris'],subject:/eiffel\s+tower/},
  {aliases:['new york','new york city','nyc'],query:'New York City skyline',locationTokens:['new','york'],subject:/\b(skyline|cityscape|skyscrapers?)\b/},
  {aliases:['goa'],query:'Goa beach',locationTokens:['goa'],subject:/\b(beach|shore|coast|seaside|ocean|sea|bay)\b/},
];
const unrelatedImageTerms=[/\bbinoculars?\b/,/\btelescopes?\b/,/\bbooks?\b/,/\bpages?\b/,/\bposters?\b/,/\bmaps?\b/,/\bmodels?\b/,/\bminiatures?\b/,/\btoys?\b/,/\bsouvenirs?\b/,/\binteriors?\b/,/\bdetails?\b/,/\bdiagrams?\b/,/\billustrations?\b/,/\bdrawings?\b/,/\bblueprints?\b/];
const clip=(value,max=100)=>typeof value==='string'?value.slice(0,max):'';
const inRange=(value,min,max)=>typeof value==='number' && Number.isFinite(value) && value>=min && value<=max;
const optionalNumber=(value,min,max)=>inRange(value,min,max)?value:null;

export function validWeatherLocation(location) {
  return Boolean(location && typeof location==='object' && typeof location.name==='string' && location.name.trim() && location.name.length<=100 && typeof location.admin==='string' && location.admin.length<=100 && typeof location.country==='string' && location.country.length<=100 && inRange(location.latitude,-90,90) && inRange(location.longitude,-180,180) && typeof location.timeZone==='string' && location.timeZone.length<=100 && validTimeZone(location.timeZone));
}
export function locationKey(location) { return location ? JSON.stringify([location.name,location.admin,location.country,location.latitude,location.longitude,location.timeZone]) : ''; }

export async function fetchLocationImage(destination,{fetchImpl=fetch,signal}={}) {
  const query=String(destination ?? '').trim();
  if(!query || query.length>200)return null;
  const place=query.split(',')[0].trim() || query;
  const normalize=value=>String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const normalizedPlace=normalize(place);
  const profile=destinationImageProfiles.find(item=>item.aliases.some(alias=>normalizedPlace===alias || normalizedPlace.startsWith(`${alias} `)));
  const placeTokens=profile?.locationTokens || normalizedPlace.split(/[^a-z0-9]+/).filter(token=>token.length>2);
  const searchParams=new URLSearchParams({
    action:'query',generator:'search',gsrsearch:profile?.query || `${place} landmarks`,gsrnamespace:'6',gsrlimit:'12',
    prop:'imageinfo',iiprop:'url|extmetadata|mime',iiurlwidth:'1800',format:'json',origin:'*',
  });
  const response=await fetchImpl(`${commonsApi}?${searchParams}`,{signal,credentials:'omit'});
  if(!response.ok)throw new Error('Location image search is unavailable.');
  const result=await response.json();
  const candidates=Object.values(result?.query?.pages || {}).map(page=>{
    const info=page?.imageinfo?.[0], metadata=info?.extmetadata || {};
    const searchable=normalize(`${page?.title || ''} ${metadata.ImageDescription?.value || ''}`);
    const locationMatches=placeTokens.filter(token=>searchable.includes(token)).length;
    const landmarkScore=landmarkTerms.reduce((score,term)=>score+(searchable.includes(term)?1:0),0);
    const unrelated=unrelatedImageTerms.some(term=>term.test(searchable));
    const subjectMatches=profile?profile.subject.test(searchable):landmarkScore>0;
    return {page,info,metadata,locationMatches,landmarkScore,unrelated,subjectMatches};
  }).filter(candidate=>candidate.info && candidate.locationMatches===placeTokens.length && !candidate.unrelated && candidate.subjectMatches)
    .sort((a,b)=>b.locationMatches-a.locationMatches || b.landmarkScore-a.landmarkScore || (a.page.index ?? Number.MAX_SAFE_INTEGER)-(b.page.index ?? Number.MAX_SAFE_INTEGER));
  const candidate=candidates.find(item=>/^image\/(?:jpeg|png|webp|gif)$/i.test(item.info.mime || ''));
  if(!candidate)return null;
  const {info,metadata}=candidate;
  const artistHtml=typeof metadata.Artist?.value==='string'?metadata.Artist.value:'';
  const artistLink=/<a\b[^>]*href=["']([^"']+)["'][^>]*>/i.exec(artistHtml);
  const attribution=artistHtml.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&#x27;/g,"'").replace(/\s+/g,' ').trim();
  const license=typeof metadata.LicenseShortName?.value==='string'?metadata.LicenseShortName.value.trim():'';
  const licenseSource=typeof metadata.LicenseUrl?.value==='string'?metadata.LicenseUrl.value:'';
  const descriptionSource=typeof info.descriptionurl==='string'?info.descriptionurl:'';
  const imageSource=typeof info.thumburl==='string'?info.thumburl:'';
  const validHttpsUrl=(source,hosts)=>{
    if(typeof source!=='string' || !source.trim())return null;
    try{const url=new URL(source,'https://commons.wikimedia.org');return url.protocol==='https:' && (!hosts || hosts.has(url.hostname))?url:null;}catch{return null;}
  };
  const image=validHttpsUrl(imageSource,imageHosts), descriptionUrl=validHttpsUrl(descriptionSource,new Set(['commons.wikimedia.org']));
  const licenseUrl=validHttpsUrl(licenseSource) || (/^http:\/\/(?:www\.)?creativecommons\.org\//i.test(licenseSource)?validHttpsUrl(licenseSource.replace(/^http:/i,'https:')):null);
  const attributionUrl=validHttpsUrl(artistLink?.[1],null) || descriptionUrl;
  if(!image || !descriptionUrl || !attribution || !license)return null;
  return {url:image.href,descriptionUrl:descriptionUrl.href,attribution,attributionUrl:attributionUrl.href,license,licenseUrl:(licenseUrl || descriptionUrl).href};
}

export async function searchLocations(query,{fetchImpl=fetch,signal}={}) {
  const name=String(query).trim();
  if(name.length<2 || name.length>100)throw new Error('Enter a location with 2–100 characters.');
  const url=new URL(geocoding);url.search=new URLSearchParams({name,count:'8',language:'en',format:'json'}).toString();
  const response=await fetchImpl(url,{signal,credentials:'omit',cache:'no-store'});
  if(!response.ok)throw new Error('Location search is unavailable.');
  const body=await response.json();
  if(body.results!=null && !Array.isArray(body.results))throw new Error('Location search is unavailable.');
  return (body.results||[]).slice(0,8).map(item=>({name:clip(item?.name),admin:clip(item?.admin1),country:clip(item?.country),latitude:item?.latitude,longitude:item?.longitude,timeZone:clip(item?.timezone)})).filter(validWeatherLocation);
}

export async function fetchForecast(location,{fetchImpl=fetch,signal,now=Date.now()}={}) {
  if(!validWeatherLocation(location))throw new Error('Choose a valid location.');
  const url=new URL(forecast);url.search=new URLSearchParams({latitude:String(location.latitude),longitude:String(location.longitude),daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',forecast_days:'16',timezone:'auto',temperature_unit:'celsius',wind_speed_unit:'kmh',precipitation_unit:'mm'}).toString();
  const response=await fetchImpl(url,{signal,credentials:'omit',cache:'no-store'});
  if(!response.ok)throw new Error('Forecast is unavailable.');
  const body=await response.json(), daily=body.daily;
  if(!daily || !Array.isArray(daily.time) || !daily.time.length || typeof body.timezone!=='string' || !body.timezone || !validTimeZone(body.timezone))throw new Error('Forecast is unavailable.');
  const days=daily.time.slice(0,16).map((date,index)=>{
    const parsed=new Date(`${date}T00:00:00Z`);
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return null;
    return {date,code:optionalNumber(daily.weather_code?.[index],0,99),high:optionalNumber(daily.temperature_2m_max?.[index],-100,70),low:optionalNumber(daily.temperature_2m_min?.[index],-100,70),precipitationProbability:optionalNumber(daily.precipitation_probability_max?.[index],0,100),precipitation:optionalNumber(daily.precipitation_sum?.[index],0,2000),wind:optionalNumber(daily.wind_speed_10m_max?.[index],0,500)};
  }).filter(Boolean);
  if(!days.length)throw new Error('Forecast is unavailable.');
  return {timeZone:body.timezone,days,fetchedAt:now,locationKey:locationKey(location)};
}
export function weatherDescription(code) {
  if(code===0)return 'Clear';if(code===1||code===2)return 'Partly cloudy';if(code===3)return 'Cloudy';
  if(code===45||code===48)return 'Fog';if([51,53,55,56,57].includes(code))return 'Drizzle';
  if([61,63,65,66,67].includes(code))return 'Rain';if([71,73,75,77].includes(code))return 'Snow';
  if([80,81,82].includes(code))return 'Rain showers';if([85,86].includes(code))return 'Snow showers';
  if([95,96,99].includes(code))return 'Thunderstorms';return 'Conditions unavailable';
}
export function weatherAdvisories(day) {
  const alerts=[];
  if([95,96,99].includes(day.code))alerts.push('Thunderstorms forecast');
  if(day.precipitationProbability!==null && day.precipitationProbability>=70)alerts.push('Precipitation likely');
  if(day.wind!==null && day.wind>=40)alerts.push('Strong winds forecast');
  return alerts;
}
export function freshForecast(state,location,now=Date.now()) {
  return Boolean(state && location && state.locationKey===locationKey(location) && Number.isFinite(state.fetchedAt) && now>=state.fetchedAt && now-state.fetchedAt<=30*60*1000);
}
