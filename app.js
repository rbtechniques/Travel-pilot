import { tripCountdown, forecastChanges, tripAlertDetails, convertCurrency, splitBill } from './travel-tools.js';
import { groupLedger, validSplit, memberInUse, GROUP_LIMIT, PAYMENT_LIMIT, MAX_EXPENSE_USD, MAX_GROUP_CENTS } from './group-expenses.js';
import { TRIP_STORAGE_KEY, TRIP_LIMIT, TripStorageError, decodeTripStorage, encodeTripStorage, writeTripStorage } from './workspace.js';
import { searchLocations, fetchForecast, weatherDescription, weatherAdvisories, freshForecast, locationKey } from './weather.js';
import { parseProposal, evaluateProposal, evaluateAlternative, makeBackupActivity } from './proposal.js';
import { assistantContext } from './assistant-context.js';
import { createHeroImageController } from './hero-image.js';
import { availableSlots, calendarText, backupText, parseBackup } from './portability.js';
import { defaultTrip, buildItinerary, planItinerary, itineraryConstraintReport, daysBetween, dateAt, minutes, timeString, travelMinutes, conflicts, totals, dailyTotals, itineraryText, answerQuestion, openingWarnings, previewDelay, expenseTotal, bookingAlerts, bookingMismatches, stayForNight, validTimeZone, tripTimeZone, localDate } from './planner.js';
import { createDisruption, normalizeBooking, normalizeDisruption, DISRUPTION_KINDS, DISRUPTION_SEVERITIES } from './disruption-model.js';
import { getDisruptionImpact, previewDisruptionPlan } from './disruption-impact.js';
import { applyBookingRefresh } from './provider-adapters.js';
import { previewItineraryRebuild, applyItineraryTransaction } from './itinerary-transactions.js';
import { runAgentTool } from './agent-tools.js';
import { alertIdentity, newAlertNotifications, notificationSupported, notificationPermission, requestNotificationPermission, sendTravelNotification } from './alert-notifications.js';
import { AUTOMATION_MODES, normalizeAutomation, previewAutomationReplacement } from './automation.js';
import { finalTripSummary, offlineDashboardHtml } from './dashboard-export.js';

const $ = (selector, root=document) => root.querySelector(selector);
const phpMode=globalThis.TRAVELPILOT_PHP===true;
const apiUrl=path=>phpMode?`./api.php?route=${encodeURIComponent(path.slice(5))}`:path;
let accountEmail=null, accountSequence=0, tripSelectionMode=false, autoDraftAfterAISetup=false, pendingTripRoute=null;
const selectedTripIds=new Set();
let visibleDestinationBackground=null, destinationBackgroundSequence=0, destinationBackgroundTimer=null;
function setDestinationBackground(url,{preserve=false}={}) {
  const layers=[$('#destination-background'),$('#destination-background-next')].filter(Boolean);
  if(!layers.length)return;
  if(destinationBackgroundTimer){clearTimeout(destinationBackgroundTimer);destinationBackgroundTimer=null;}
  const sequence=++destinationBackgroundSequence;
  if(preserve) {
    layers.forEach(layer=>{
      if(layer===visibleDestinationBackground){layer.hidden=false;layer.classList.add('is-visible');return;}
      layer.onload=null;layer.onerror=null;layer.hidden=true;layer.classList.remove('is-visible');layer.removeAttribute('src');
    });
    return;
  }
  if(!url) {
    layers.forEach(layer=>layer.classList.remove('is-visible'));
    destinationBackgroundTimer=setTimeout(()=>{
      if(sequence!==destinationBackgroundSequence)return;
      layers.forEach(layer=>{layer.onload=null;layer.onerror=null;layer.hidden=true;layer.removeAttribute('src');});
      visibleDestinationBackground=null;destinationBackgroundTimer=null;
    },650);
    return;
  }
  if(visibleDestinationBackground?.src===url) {
    visibleDestinationBackground.hidden=false;
    visibleDestinationBackground.classList.add('is-visible');
    return;
  }
  const next=layers.find(layer=>layer!==visibleDestinationBackground) || layers[0];
  next.hidden=false;
  next.classList.remove('is-visible');
  next.onload=()=>{
    if(sequence!==destinationBackgroundSequence)return;
    window.requestAnimationFrame(()=>{
      if(sequence!==destinationBackgroundSequence)return;
      const previous=visibleDestinationBackground;
      visibleDestinationBackground=next;
      next.classList.add('is-visible');
      if(previous)previous.classList.remove('is-visible');
      destinationBackgroundTimer=setTimeout(()=>{
        if(sequence!==destinationBackgroundSequence || visibleDestinationBackground!==next)return;
        if(previous){previous.onload=null;previous.onerror=null;previous.hidden=true;previous.removeAttribute('src');}
        destinationBackgroundTimer=null;
      },650);
    });
  };
  next.onerror=()=>{if(sequence===destinationBackgroundSequence)setDestinationBackground(null);};
  next.src=url;
}
const updateHeroImage=createHeroImageController({getHero:()=>$('.hero'),setBackground:setDestinationBackground});
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = value => {const amount=Number(value || 0);return `$${amount.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(amount)?0:2,maximumFractionDigits:3})}`;};
const icon = (name, size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${({grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6ZM9 3v15M15 6v15"/>',wallet:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M16 15h2"/>',spark:'<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',chevron:'<path d="m9 18 6-6-6-6"/>',down:'<path d="m7 10 5 5 5-5"/>',plus:'<path d="M12 5v14M5 12h14"/>',plane:'<path d="m22 2-7 20-4-9-9-4 20-7ZM11 13l11-11"/>',fork:'<path d="M3 3v6M6 3v6M9 3v6M3 8h6M6 8v3l7 8M12 3v6M15 3v6M18 3v6M12 8h6M15 8v3l-7 8M20 3h3l-.5 7h-2L20 3ZM21.5 10v10M20 20h3"/>',pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',arrow:'<path d="M5 12h14M14 7l5 5-5 5"/>',edit:'<path d="m4 20 4-.8L19 8l-3-3L5 16l-1 4ZM14 7l3 3"/>',close:'<path d="M18 6 6 18M6 6l12 12"/>',check:'<path d="m5 12 4 4L19 6"/>',coffee:'<path d="M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8ZM17 9h2a2 2 0 0 1 0 4h-2M7 3v2M12 3v2M3 21h16"/>',bed:'<path d="M3 18V7M3 15h18v3M5 15v-5h5a3 3 0 0 1 3 3v2M13 11h5a3 3 0 0 1 3 3v1"/>',alert:'<path d="M12 3 2 21h20L12 3ZM12 9v5M12 17h.01"/>',route:'<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h6a4 4 0 0 1 0 8H9a4 4 0 0 0-4 4h12"/>',send:'<path d="m22 2-7 20-4-9-9-4 20-7ZM11 13l11-11"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'})[name] || ''}</svg>`;
// Food-and-drink glyph from Pictogrammers Material Design Icons (Apache-2.0).
const foodDrinkIcon = (size=18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3,3A1,1 0 0,0 2,4V8L2,9.5C2,11.19 3.03,12.63 4.5,13.22V19.5A1.5,1.5 0 0,0 6,21A1.5,1.5 0 0,0 7.5,19.5V13.22C8.97,12.63 10,11.19 10,9.5V8L10,4A1,1 0 0,0 9,3A1,1 0 0,0 8,4V8A0.5,0.5 0 0,1 7.5,8.5A0.5,0.5 0 0,1 7,8V4A1,1 0 0,0 6,3A1,1 0 0,0 5,4V8A0.5,0.5 0 0,1 4.5,8.5A0.5,0.5 0 0,1 4,8V4A1,1 0 0,0 3,3M19.88,3C19.75,3 19.62,3.09 19.5,3.16L16,5.25V9H12V11H13L14,21H20L21,11H22V9H18V6.34L20.5,4.84C21,4.56 21.13,4 20.84,3.5C20.63,3.14 20.26,2.95 19.88,3Z"/></svg>`;
let trip, workspace=null, savedRaw=null, lastGoodTrip, lastGoodWorkspace=null, storageProblem='';
try {
  savedRaw=localStorage.getItem(TRIP_STORAGE_KEY);
  const stored=decodeTripStorage(savedRaw);trip=stored.trip;workspace=stored.workspace;
} catch(error) { storageProblem=error.message || 'Saved trip data could not be read.'; }
let hasTrip=Boolean(trip);
if (!trip) { trip=structuredClone(defaultTrip); trip.activities=buildItinerary(trip); }
function normalizeTrip(value) { if(!Array.isArray(value.packing))value.packing=[];if(!Array.isArray(value.expenses))value.expenses=[];if(!Array.isArray(value.bookings))value.bookings=[];if(!Array.isArray(value.disruptions))value.disruptions=[];value.automation=normalizeAutomation(value.automation);value.bookings=value.bookings.map(normalizeBooking).filter(Boolean);value.disruptions=value.disruptions.map(normalizeDisruption).filter(Boolean);if(!Array.isArray(value.travelerDetails))value.travelerDetails=[];return value; }
normalizeTrip(trip);
lastGoodTrip=structuredClone(trip);lastGoodWorkspace=workspace?structuredClone(workspace):null;
let selectedDay=0, renderedDay=null, messages=[], assistantPromptsOpen=true, pendingImport=null, pendingRebuild=null, pendingAutomation=null, pendingProviderAction=null, pendingDisruptionTransaction=null, importSequence=0, latestRebuildReport=null, undoActivities=null, undoRemoval=null;
const NAV_ITEMS=[['overview','Overview','grid'],['itinerary','Your itinerary','calendar'],['travel-plans','Your travel plans','map'],['traveller-details','Travellers','plane'],['money-spending','Money & spending','wallet'],['get-ready','Get ready','check'],['travel-toolkit','Travel toolkit','spark']];
let bookingDayFilter='all', expenseDayFilter='all';
let sidebarOpen=false, sidebarCollapsed=false, pendingNavTarget=null, activeNav=(typeof window!=='undefined' && NAV_ITEMS.some(([id])=>`#${id}`===window.location?.hash))?window.location.hash.slice(1):'overview';
function setActiveNav(id) {
  if(!NAV_ITEMS.some(([value])=>value===id))return;
  if(pendingNavTarget===id)return;
  if(pendingNavTarget)pendingNavTarget=null;
  activeNav=id;
  for(const link of document.querySelectorAll?.('[data-nav]') || []) {
    const selected=link.dataset.nav===id;link.classList.toggle('active',selected);
    if(selected)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');
  }
}
function setSidebarOpen(open,{restoreFocus=false}={}) {
  sidebarOpen=open;
  $('#primary-sidebar')?.classList.toggle('is-open',open);
  $('#sidebar-toggle')?.setAttribute('aria-expanded',String(open));
  const backdrop=$('#sidebar-backdrop');if(backdrop)backdrop.hidden=!open;
  const main=$('#overview');if(main)main.inert=open;
  if(open)$('#sidebar-close')?.focus();else if(restoreFocus)$('#sidebar-toggle')?.focus();
}
function setSidebarCollapsed(collapsed,{restoreFocus=false}={}) {
  sidebarCollapsed=collapsed;
  const sidebar=$('#primary-sidebar'),toggle=sidebar?.querySelector?.('.sidebar-collapse-toggle');
  sidebar?.classList.toggle('is-collapsed',collapsed);
  toggle?.setAttribute('aria-label',`${collapsed?'Expand':'Collapse'} navigation`);
  toggle?.setAttribute('title',`${collapsed?'Expand':'Collapse'} navigation`);
  toggle?.setAttribute('aria-expanded',String(!collapsed));
  if(restoreFocus)toggle?.focus({preventScroll:true});
}
function updateNavFromScroll() {
  if(typeof window==='undefined')return;
  if(pendingNavTarget) {
    const top=$(`#${pendingNavTarget}`)?.getBoundingClientRect?.().top;
    if(top!==undefined && top>=-120 && top<=160) {
      const target=pendingNavTarget;pendingNavTarget=null;setActiveNav(target);
    }
    return;
  }
  if(window.scrollY<100){setActiveNav('overview');return;}
  let best='overview',bestTop=-Infinity;
  for(const [id] of NAV_ITEMS.slice(1)) {
    const top=$(`#${id}`)?.getBoundingClientRect?.().top;
    if(top===undefined || top>160)continue;
    if(top>bestTop+2 || (Math.abs(top-bestTop)<=2 && id===activeNav)){best=id;bestTop=top;}
  }
  setActiveNav(best);
}
if(typeof window!=='undefined' && typeof window.addEventListener==='function') {
  let scheduled=false;
  window.addEventListener('scroll',()=>{if(scheduled)return;scheduled=true;window.requestAnimationFrame(()=>{scheduled=false;updateNavFromScroll();});},{passive:true});
  window.addEventListener('hashchange',()=>setActiveNav(window.location.hash.slice(1)));
  window.addEventListener('scrollend',()=>{if(!pendingNavTarget)return;const target=pendingNavTarget;pendingNavTarget=null;setActiveNav(target);});
  window.addEventListener('wheel',()=>{pendingNavTarget=null;},{passive:true});
  window.addEventListener('touchstart',()=>{pendingNavTarget=null;},{passive:true});
  window.addEventListener('resize',()=>{if(sidebarOpen && window.innerWidth>600)setSidebarOpen(false);});
}
document.addEventListener('click',e=>{
  const toggle=e.target.closest('[data-action="toggle-sidebar-collapse"]');
  if(!toggle || typeof window==='undefined' || window.innerWidth<=900)return;
  e.preventDefault();
  setSidebarCollapsed(!sidebarCollapsed,{restoreFocus:true});
});
document.addEventListener('click',e=>{
  const nav=e.target.closest?.('[data-nav]');
  if(!nav)return;
  pendingNavTarget=nav.dataset.nav;
  updateNavFromScroll();
},true);

let aiAccessCode='', profileApiKey='', profileProvider='openai', profileModel='', profileKeyFromAccount=false, aiUseProfile=false, pendingAnswer=null, pendingPlan=null, pendingProposal=null, pendingPlanTripSetup=false, pendingPlanReviewClosed=false;
const PROFILE_KEY='travelpilot-profile-v1', PROFILE_INTERESTS=['Culture','Food & drink','Sightseeing','Experience'];
const defaultProfile={name:'Traveler',homeCity:'',timeZone:'',interests:['Culture','Sightseeing'],aiPreferences:''};
let profile=structuredClone(defaultProfile), profileRaw=null, profileProblem='';
try {
  profileRaw=localStorage.getItem(PROFILE_KEY);
  if(profileRaw!==null){
    const saved=JSON.parse(profileRaw);
    if(!saved || typeof saved!=='object' || Array.isArray(saved) || typeof saved.name!=='string' || !saved.name.trim() || saved.name.length>80 || typeof saved.homeCity!=='string' || saved.homeCity.length>80 || typeof saved.timeZone!=='string' || saved.timeZone.length>100 || !validTimeZone(saved.timeZone) || !Array.isArray(saved.interests) || saved.interests.some(value=>!PROFILE_INTERESTS.includes(value)) || typeof saved.aiPreferences!=='string' || saved.aiPreferences.length>500)throw new Error();
    profile={name:saved.name,homeCity:saved.homeCity,timeZone:saved.timeZone,interests:[...new Set(saved.interests)],aiPreferences:saved.aiPreferences};
  }
} catch { profileProblem='Profile data could not be read. Reload before saving changes.'; }
const aiEnabled=()=>Boolean(aiAccessCode || (aiUseProfile && profileApiKey));
const providerName=()=>aiUseProfile?({openai:'OpenAI',anthropic:'Anthropic',gemini:'Gemini'}[profileProvider]):'OpenAI';
const aiHeaders=()=>({'Content-Type':'application/json',...(aiUseProfile?(profileProvider==='openai'&&!profileModel?{'X-OpenAI-API-Key':profileApiKey}:{'X-AI-API-Key':profileApiKey,'X-AI-Provider':profileProvider,...(profileModel?{'X-AI-Model':profileModel}:{})}):{Authorization:`Bearer ${aiAccessCode}`})});

let weatherSearch={query:'',results:[],loading:false,error:''}, weatherData=null, weatherSearchRequest=null, weatherForecastRequest=null, weatherLoading=false, weatherError='', weatherExpiryTimer=null, weatherChanges=[];
const ALERT_NOTIFICATION_KEY='travelpilot-alert-notifications';
let alertNotificationsEnabled=false, knownAlertNotifications=null, alertNotificationTimer=null;
try{alertNotificationsEnabled=localStorage.getItem(ALERT_NOTIFICATION_KEY)==='1';}catch{}
const routePlaceIndex=[
  ['Lisbon, Portugal','Lisbon','Portugal'],['Paris, France','Paris','France'],['London, United Kingdom','London','United Kingdom'],
  ['Rome, Italy','Rome','Italy'],['Madrid, Spain','Madrid','Spain'],['Barcelona, Spain','Barcelona','Spain'],
  ['Berlin, Germany','Berlin','Germany'],['Amsterdam, Netherlands','Amsterdam','Netherlands'],['Vienna, Austria','Vienna','Austria'],
  ['Prague, Czechia','Prague','Czechia'],['Budapest, Hungary','Budapest','Hungary'],['Athens, Greece','Athens','Greece'],
  ['Istanbul, Turkiye','Istanbul','Turkiye'],['Dubai, United Arab Emirates','Dubai','United Arab Emirates'],
  ['Tokyo, Japan','Tokyo','Japan'],['Kyoto, Japan','Kyoto','Japan'],['Osaka, Japan','Osaka','Japan'],
  ['Seoul, South Korea','Seoul','South Korea'],['Singapore, Singapore','Singapore','Singapore'],['Bangkok, Thailand','Bangkok','Thailand'],
  ['Bali, Indonesia','Bali','Indonesia'],['Mumbai, India','Mumbai','India'],['Delhi, India','Delhi','India'],
  ['Sydney, Australia','Sydney','Australia'],['Melbourne, Australia','Melbourne','Australia'],['Auckland, New Zealand','Auckland','New Zealand'],
  ['Toronto, Canada','Toronto','Canada'],['Vancouver, Canada','Vancouver','Canada'],['Montreal, Canada','Montreal','Canada'],
  ['New York, United States','New York','United States'],['Los Angeles, United States','Los Angeles','United States'],
  ['San Francisco, United States','San Francisco','United States'],['Mexico City, Mexico','Mexico City','Mexico'],
  ['Cape Town, South Africa','Cape Town','South Africa'],['Rio de Janeiro, Brazil','Rio de Janeiro','Brazil'],
  ['Buenos Aires, Argentina','Buenos Aires','Argentina'],['Sao Paulo, Brazil','Sao Paulo','Brazil']
];
function persistTrip(next,nextWorkspace=workspace) {
  if(storageProblem)throw new TripStorageError(storageProblem);
  savedRaw=writeTripStorage(localStorage,savedRaw,next,nextWorkspace);
  if(undoRemoval)$('#undo-removal')?.closest('.removal-notice')?.remove();
  undoRemoval=null;
  trip=next;workspace=nextWorkspace;lastGoodTrip=structuredClone(next);lastGoodWorkspace=nextWorkspace?structuredClone(nextWorkspace):null;
  syncTravelNotifications(true);
}
const save=()=>{if(trip.travelCosts && lastGoodTrip && (trip.boarding!==lastGoodTrip.boarding || trip.destination!==lastGoodTrip.destination || trip.transport!==lastGoodTrip.transport || trip.transportCost!==lastGoodTrip.transportCost))trip={...trip,travelCosts:null,transportUnknown:0};latestRebuildReport=null;undoActivities=null;persistTrip(trip);};
function storageGuard(fn) { return (...args)=>{ try{const result=fn(...args);return result && typeof result.then==='function'?result.catch(handleStorageError):result;}catch(error){return handleStorageError(error);} }; }
function handleStorageError(error) {
  if(!(error instanceof TripStorageError))throw error;
  trip=structuredClone(lastGoodTrip);workspace=lastGoodWorkspace?structuredClone(lastGoodWorkspace):null;
  clearWeatherState();latestRebuildReport=null;undoActivities=null;undoRemoval=null;pendingRebuild=null;pendingAutomation=null;
  modal('Could not save', `<p class="modal-subtitle">${escape(error.message)} Your latest change was not saved. Reload to use the latest saved data.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>`);
}

const fmtDate = (date,options) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US',{...options,timeZone:'UTC'});
const duration = mins => mins%60 ? `${Math.floor(mins/60)?Math.floor(mins/60)+'h ':''}${mins%60}m` : `${mins/60}h`;
const dateRange=()=>`${fmtDate(trip.start,{month:'short',day:'numeric'})} – ${fmtDate(trip.end,{month:'short',day:'numeric',year:'numeric'})}`;
const selectedItems=()=>trip.activities.filter(a=>a.day===selectedDay).sort((a,b)=>minutes(a.time)-minutes(b.time));
function validCalendarDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}
function tripLengthHint(start,end) {
  if(!validCalendarDate(start) || !validCalendarDate(end))return 'Choose a start and end date.';
  const count=daysBetween(start,end);
  if(count<1)return 'End date must be on or after the start date.';
  if(count>31)return 'Trips can be up to 31 days long.';
  return `${count} day${count===1?'':'s'} · ${count-1} night${count===2?'':'s'}`;
}
function activityEndHint(time,durationValue) {
  const length=Number(durationValue);
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(length) || length<15 || length>1440)return 'Choose a start time and duration to see when the activity ends.';
  const end=minutes(time)+length;
  if(end>1440)return 'This activity would end after midnight. Adjust the time or duration.';
  return `Ends at ${end===1440?'00:00 (next day)':timeString(end)}.`;
}

const dashboardFields=['#packing-form input[name=item]','#weather-form input[name=place]','#chat-form input[name=question]',
  '#currency-form input[name=amount]','#currency-form input[name=rate]',
  '#split-form input[name=amount]','#split-form input[name=tip]','#split-form input[name=people]'];
const dashboardOutputs=['#currency-result','#split-result'];
let discardDashboardDrafts=false, discardWeatherDraft=false;
const routeSearchControllers={boarding:null,destination:null,tripBoarding:null,tripDestination:null};
const routeSearchTimers={boarding:null,destination:null,tripBoarding:null,tripDestination:null};
function normalizedPlace(value) {
  return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
}
function staticRouteMatches(query) {
  const normalized=normalizedPlace(query);
  if(normalized.length<1)return [];
  return routePlaceIndex.filter(([label,city,country])=>
    normalizedPlace(label).includes(normalized) ||
    normalizedPlace(city).includes(normalized) ||
    normalizedPlace(country).includes(normalized)
  ).slice(0,6).map(([label])=>({label}));
}
function renderRouteSuggestions(field,query,remoteResults=[]) {
  const host=$(`#${field}-suggestions`);
  if(!host)return;
  const staticResults=staticRouteMatches(query);
  const merged=[...staticResults];
  const seen=new Set(merged.map(item=>normalizedPlace(item.label)));
  for(const location of remoteResults){
    const label=[location.name,location.admin,location.country].filter((value,index,array)=>value && array.indexOf(value)===index).join(', ');
    if(!label || seen.has(normalizedPlace(label)))continue;
    seen.add(normalizedPlace(label));
    merged.push({label});
  }
  host.innerHTML=merged.slice(0,8).map((item,index)=>`<button type="button" role="option" data-route-location="${field}" data-route-label="${escape(item.label)}">${escape(item.label)}</button>`).join('');
  host.hidden=!merged.length;
}
async function updateRouteSuggestions(field,query) {
  const normalized=normalizedPlace(query);
  renderRouteSuggestions(field,query,[]);
  if(normalized.length<2)return;
  routeSearchControllers[field]?.abort();
  const controller=new AbortController();
  routeSearchControllers[field]=controller;
  try{
    const results=await searchLocations(query,{signal:controller.signal});
    if(routeSearchControllers[field]!==controller)return;
    renderRouteSuggestions(field,query,results.map(location=>({
      name:location.name,
      admin:location.admin,
      country:location.country
    })));
  }catch{
    if(routeSearchControllers[field]===controller)routeSearchControllers[field]=null;
  }
}
function captureDashboardDrafts() {
  return {
    fields:dashboardFields.map(selector=>({selector,node:$(selector)})).filter(item=>item.node).map(({selector,node})=>({selector,value:node.value,focused:document.activeElement===node, start:node.selectionStart, end:node.selectionEnd})),
    outputs:dashboardOutputs.map(selector=>({selector,node:$(selector)})).filter(item=>item.node).map(({selector,node})=>({selector,text:node.textContent}))
  };
}
function restoreDashboardDrafts(drafts) {
  for(const item of drafts.fields) {
    if(discardWeatherDraft && item.selector==='#weather-form input[name=place]')continue;
    const node=$(item.selector);if(!node)continue;
    node.value=item.value;
    if(item.focused && !node.disabled) {node.focus({preventScroll:true});if(item.start!=null && item.end!=null)node.setSelectionRange(item.start,item.end);}
  }
  for(const item of drafts.outputs){const node=$(item.selector);if(node)node.textContent=item.text;}
}
function render() {
  const drafts=discardDashboardDrafts?null:captureDashboardDrafts(), dayScroll=discardDashboardDrafts?0:$('.day-tabs')?.scrollLeft;
  const count=daysBetween(trip.start,trip.end), summary=totals(trip), issues=conflicts(trip.activities), hours=openingWarnings(trip.activities), bookingsNeedingReview=bookingAlerts(trip), mismatchedBookings=bookingMismatches(trip);
  selectedDay=Math.min(selectedDay,count-1);
  const activities=selectedItems(), unknownCosts=trip.activities.filter(item=>item.cost==null).length+Number(trip.transportUnknown||0);
  if(storageProblem){$('#app').innerHTML=`<main class="storage-error"><h1>Could not load saved trips</h1><p>${escape(storageProblem)} Existing data has not been replaced.</p></main>`;return;}
  if(!hasTrip){
    $('#app').innerHTML=`<div class="landing-shell">
      <header class="landing-header"><button class="landing-brand" type="button" data-action="home" aria-label="TravelPilot home"><span class="landing-brand-mark">${icon('plane',20)}</span><span>travelpilot<span>.</span></span></button><nav class="landing-nav" aria-label="Account"><button class="landing-nav-link" type="button" data-action="profile">${icon('plane',16)} Traveller profile</button><button class="landing-account" type="button" data-action="account">${accountEmail?'Account':'Log in / Sign up'}</button></nav></header>
      <main class="landing-main">
        <section class="landing-hero" aria-labelledby="landing-title">
          <div class="landing-copy"><p class="landing-kicker">PLAN LESS. EXPERIENCE MORE.</p><h1 id="landing-title">Where will your next<br><span>story begin?</span></h1><p class="landing-intro">Choose your route and build a trip that feels considered, flexible, and completely yours.</p></div>
          <form id="homepage-trip-form" class="trip-route-form">
            <div class="route-fields">
              <label><span>Boarding city</span><span class="route-field">${icon('plane',18)}<input class="landing-location-input" name="boarding" data-location-field="boarding" required maxlength="80" autocomplete="off" aria-autocomplete="list" aria-controls="boarding-suggestions" placeholder="Where will you leave from?" value="${escape(profile.homeCity)}"><input type="hidden" name="boardingSelected"></span><div class="landing-location-results" id="boarding-suggestions" role="listbox" hidden></div></label>
              <button class="route-switch" type="button" tabindex="-1" aria-hidden="true">${icon('arrow',17)}</button>
              <label><span>Destination</span><span class="route-field">${icon('pin',18)}<input class="landing-location-input" name="destination" data-location-field="destination" required maxlength="80" autocomplete="off" aria-autocomplete="list" aria-controls="destination-suggestions" placeholder="Where are you going?"><input type="hidden" name="destinationSelected"></span><div class="landing-location-results" id="destination-suggestions" role="listbox" hidden></div></label>
            </div>
            <p class="route-next-step">Next: set your dates, budget, travelers, and travel modes.</p>
            <div class="form-error landing-form-error" aria-live="polite"></div>
            <button class="landing-create" type="submit">Continue ${icon('arrow',18)}</button>
          </form>
        </section>
        <section class="landing-features" aria-labelledby="feature-title"><div class="landing-section-heading"><p>EVERYTHING IN ONE PLACE</p><h2 id="feature-title">A calmer way to travel</h2></div><div class="landing-feature-grid">
          <article><span>${icon('calendar',22)}</span><h3>Itinerary builder</h3><p>Turn ideas into a day-by-day plan with timing and travel buffers.</p></article>
          <article><span>${icon('wallet',22)}</span><h3>Clear budgets</h3><p>Track estimates and real spending without losing the big picture.</p></article>
          <article><span>${icon('map',22)}</span><h3>Travel details</h3><p>Keep stays, transport, and bookings connected to each trip day.</p></article>
          <article><span>${icon('check',22)}</span><h3>Ready-to-go checklist</h3><p>Follow forecasts and build a packing list for the journey ahead.</p></article>
          <article><span>${icon('spark',22)}</span><h3>Travel assistant</h3><p>Ask questions and review thoughtful suggestions as plans evolve.</p></article>
        </div></section>
      </main>
      <footer class="landing-footer"><span>travelpilot.</span><p>Made for the moments that matter.</p></footer>
    </div>`;
    discardDashboardDrafts=false;
    setDestinationBackground(null);
    return;
  }
  $('#app').innerHTML=`<div class="shell">
    <aside class="sidebar ${sidebarOpen?'is-open':''} ${sidebarCollapsed?'is-collapsed':''}" id="primary-sidebar" aria-label="Main navigation"><div class="sidebar-top"><div class="brand"><button class="brand-mark sidebar-collapse-toggle" data-action="toggle-sidebar-collapse" aria-label="${sidebarCollapsed?'Expand':'Collapse'} navigation" aria-controls="primary-sidebar" aria-expanded="${!sidebarCollapsed}" title="${sidebarCollapsed?'Expand':'Collapse'} navigation">${icon('plane',20)}</button><span class="brand-name">travelpilot<span class="brand-dot">.</span></span></div><button class="sidebar-close" id="sidebar-close" data-action="close-sidebar" aria-label="Close navigation">${icon('close',19)}</button></div>
      <button class="workspace" data-action="manage-trips" aria-label="Manage trips" title="Manage trips"><span class="workspace-icon">${icon('map',17)}</span><span><b>CURRENT TRIP</b><strong>${escape(trip.destination || 'Untitled trip')}</strong></span>${icon('down',15)}</button>
      <div class="nav-label">EXPLORE</div><nav aria-label="Trip sections">${NAV_ITEMS.map(([id,label,image])=>`<a class="nav-link ${activeNav===id?'active':''}" href="#${id}" data-nav="${id}" aria-label="${label}" title="${label}" ${activeNav===id?'aria-current="location"':''}>${icon(image)}<span class="nav-text">${label}</span></a>`).join('')}</nav>
      <div class="sidebar-bottom"><button class="sidebar-assistant" data-action="focus-chat" aria-label="Ask your travel assistant"><span class="sidebar-assistant-icon">${icon('spark',18)}</span><span class="sidebar-assistant-copy"><strong>Need a hand?</strong><small>Ask your assistant</small></span>${icon('arrow',16)}</button><button class="profile" data-action="profile" aria-label="Open profile" title="Open profile"><span class="avatar">${escape(Array.from(profile.name.trim())[0] || 'T')}</span><span class="profile-copy"><strong>${escape(profile.name)}</strong><small>${escape(profile.homeCity || 'Your profile')}</small></span>${icon('more')}</button></div>
    </aside><button class="sidebar-backdrop" id="sidebar-backdrop" data-action="close-sidebar" aria-label="Close navigation" ${sidebarOpen?'':'hidden'}></button>
    <main class="main" id="overview" tabindex="-1" ${sidebarOpen?'inert':''}><header class="topbar"><div class="topbar-start"><button class="sidebar-toggle" id="sidebar-toggle" data-action="toggle-sidebar" aria-label="Open navigation" aria-controls="primary-sidebar" aria-expanded="${sidebarOpen}">${icon('grid',20)}</button><div class="breadcrumbs">My workspace <span>/</span> <strong>Trip overview</strong></div></div><div class="top-actions"><span class="saved-dot"></span><span>Trips stay on this device</span><button class="button button-outline account-button" data-action="account">${accountEmail?'Account':'Log in / Sign up'}</button><button class="top-avatar" data-action="profile" aria-label="Open profile">${escape(Array.from(profile.name.trim())[0] || 'T')}</button></div></header>
      <div class="page"><div class="page-heading"><div class="welcome-panel"><div class="eyebrow">YOUR TRAVEL DASHBOARD <span>✳</span></div><h1>Every trip has a story.<br><span>Let’s make yours a good one.</span></h1><p>Your plans, beautifully in sync.</p></div><div class="heading-actions"><button class="button button-outline" data-action="manage-trips" aria-label="Manage trips">${icon('map',16)} My trips</button><button class="button button-outline" data-action="export-trip">${icon('arrow',16)} Trip files</button><button class="button button-primary" data-action="edit-trip">${icon('edit',16)} Edit trip</button></div></div>
      <section class="hero"><img class="hero-image" alt="" hidden><div class="hero-content"><div class="hero-tag"><span>✦</span> YOUR UPCOMING ADVENTURE</div><h2>${escape(trip.destination)}</h2><div class="hero-meta"><span>${icon('calendar',16)} ${dateRange()}</span><span>${icon('pin',16)} ${count} days</span><span>${icon('plane',16)} ${trip.travelers} traveler${trip.travelers===1?'':'s'}</span><span>${icon('clock',16)} ${escape(tripTimeZone(trip))}${trip.timeZone?'':' (device)'}</span></div></div><div class="hero-caption">A LITTLE SOMETHING TO LOOK FORWARD TO ✳</div><div class="hero-attribution"><a class="hero-credit" target="_blank" rel="noopener noreferrer" hidden>Photo credits</a><a class="hero-source" href="https://unsplash.com/?utm_source=travelpilot&amp;utm_medium=referral" target="_blank" rel="noopener noreferrer" hidden> on Unsplash</a></div><span class="hero-status" role="status"></span></section>
      <section class="metrics" aria-label="Trip summary">
        <div class="metric"><span class="metric-icon">${icon('calendar',20)}</span><div><small>TRIP DURATION</small><strong>${count} day${count===1?'':'s'}</strong> <em>/ ${count-1} night${count===2?'':'s'}</em></div></div>
        <div class="metric"><span class="metric-icon">${icon('wallet',20)}</span><div><small>ESTIMATED BUDGET</small><strong>${money(summary.total)}${unknownCosts?' + TBD':''}</strong> <em>/ ${money(trip.budget)}</em></div></div>
        <div class="metric"><span class="metric-icon">${icon('map',20)}</span><div><small>ACTIVITIES PLANNED</small><strong>${trip.activities.length}</strong> <em>experience${trip.activities.length===1?'':'s'}</em></div></div>
        <div class="metric"><span class="metric-icon">${icon('spark',20)}</span><div><small>YOUR ITINERARY</small><strong>${issues.length || hours.length ? 'Needs review' : 'Looking good'}</strong> <em>${issues.length || hours.length ? '· check your plan' : '· no timing issues'}</em></div></div>
      </section><div class="content-grid"><section class="itinerary-section" id="itinerary"><div class="section-title"><div><div class="eyebrow">THE GOOD PART</div><h2>Your itinerary <span>✳</span></h2><p>Every moment, thoughtfully mapped out.</p></div><div class="itinerary-actions"><button class="button button-primary" data-action="ai-ideas">${icon('spark',16)} AI ideas</button><button class="button button-outline" data-action="rebuild-plan">${icon('route',16)} Rebuild suggestions</button><button class="button button-outline" data-action="add-activity">${icon('plus',16)} Add activity</button></div></div>
        ${latestRebuildReport ? `<div class="rebuild-report"><div>${icon('spark',16)} <strong>Suggestions rebuilt</strong> <span>· ${latestRebuildReport.fixedCount} saved activit${latestRebuildReport.fixedCount===1?'y':'ies'} kept in place</span>${undoActivities?'<button class="undo-rebuild" data-action="undo-rebuild">Undo</button>':''}</div>${latestRebuildReport.constraints?`<p>${latestRebuildReport.constraints.estimatedTravelMinutes} minutes of estimated between-stop travel · ${latestRebuildReport.constraints.conflictCount} timing conflict${latestRebuildReport.constraints.conflictCount===1?'':'s'} · ${latestRebuildReport.constraints.openingIssueCount} opening-hour issue${latestRebuildReport.constraints.openingIssueCount===1?'':'s'}.</p>`:''}${latestRebuildReport.unplanned.length?`<details><summary>${latestRebuildReport.unplanned.length} suggestion${latestRebuildReport.unplanned.length===1?'':'s'} could not be added</summary><ul>${latestRebuildReport.unplanned.map(item=>`<li>${escape(item.name)} <span>— ${item.reason==='budget'?'over remaining estimated budget':'no fitting time with travel and opening hours'}</span></li>`).join('')}</ul></details>`:'<p>All available suggestions fit the current plan.</p>'}</div>`:''}
        <div class="day-navigation"><span>Day ${selectedDay+1} of ${count}</span><div><button type="button" class="button button-outline" data-day-step="-1" ${selectedDay===0?'disabled':''}>Previous day</button><button type="button" class="button button-outline" data-day-step="1" ${selectedDay===count-1?'disabled':''}>Next day</button></div></div><div class="day-tabs" id="itinerary-days" role="group" aria-label="Choose a trip day">${Array.from({length:count},(_,i)=>`<button type="button" aria-pressed="${i===selectedDay}" class="day-tab ${i===selectedDay?'selected':''}" data-day="${i}"><span>DAY ${String(i+1).padStart(2,'0')}</span><strong>${fmtDate(dateAt(trip.start,i),{weekday:'short'})}, ${fmtDate(dateAt(trip.start,i),{month:'short',day:'numeric'})}</strong></button>`).join('')}</div>
        <div class="day-heading"><div><h3 aria-live="polite">Day ${selectedDay+1} <span>·</span> ${fmtDate(dateAt(trip.start,selectedDay),{weekday:'long',month:'long',day:'numeric'})}</h3><p>${activities.length ? 'A thoughtfully planned day, just for you.' : 'A clean slate for your next adventure.'}</p></div><div class="day-stats"><span class="day-count">${activities.length} planned</span><span class="day-count day-cost">${money(dailyTotals(trip, selectedDay).total)} estimated${dailyTotals(trip, selectedDay).unknown ? ' + TBD' : ''}</span></div></div>
        ${issues.filter(pair=>pair[0].day===selectedDay).map(([a,b])=>`<div class="conflict">${icon('alert',17)} <span><strong>Timing conflict:</strong> ${escape(a.name)} and ${escape(b.name)} need more time between them.</span></div>`).join('')}
        ${hours.filter(a=>a.day===selectedDay).map(a=>`<div class="conflict">${icon('alert',17)} <span><strong>Check opening hours:</strong> ${escape(a.name)} falls outside its known hours or ends after midnight.</span></div>`).join('')}
        ${bookingsNeedingReview.filter(b=>trip.activities.some(a=>a.key===b.activityKey && a.day===selectedDay)).map(b=>`<div class="conflict booking-alert">${icon('alert',17)} <span><strong>Booking cancelled:</strong> ${escape(b.name)}. Review the linked activity.</span><button data-alternative="${escape(b.activityKey)}">Review</button></div>`).join('')}
        <div id="weather-day-alert">${weatherDayAlert()}</div>
        <div class="timeline">${activities.length ? activities.map((a,i)=>activityCard(a,i,activities)).join('') : `<div class="empty-state">${icon('map',25)}<strong>Nothing planned just yet</strong><p>Add an activity and make this day your own.</p><button class="text-button" data-action="add-activity">+ Add an activity</button></div>`}</div>
        <div class="daily-breakdown"><span>DAY ${selectedDay+1} ESTIMATE</span><strong>${money(dailyTotals(trip,selectedDay).total)}${dailyTotals(trip,selectedDay).unknown ? ' + TBD' : ''}</strong><small>Activities ${money(dailyTotals(trip,selectedDay).activities)} · Stay ${money(dailyTotals(trip,selectedDay).stay)} · Transport ${money(dailyTotals(trip,selectedDay).transport)}</small><small>Actual spending logged: ${money((trip.expenses || []).filter(item=>item.day===selectedDay).reduce((sum,item)=>sum+Number(item.amount||0),0))}</small></div><div class="route-note">${icon('route',16)} <span>Estimates in USD. Stay is assigned per night and transport to day 1. Confirm availability, hours, and travel times. TBD costs are excluded.</span></div>
      </section><aside class="right-column" aria-label="Travel assistant"><section class="assistant-card">${assistantMarkup()}</section></aside></div>
      <section class="alert-center" id="trip-alerts" tabindex="-1" aria-live="polite">${alertMarkup()}</section><div class="dashboard-sections">
        <section class="dashboard-group" id="travel-plans" aria-labelledby="travel-group-title">
          <div class="dashboard-group-heading"><h2 id="travel-group-title">Your travel plans</h2><p>Keep your stays, transport and reservations together.</p></div>
          <div class="dashboard-cards">
            <section class="details-card" id="travel"><div class="card-heading"><div><h3>Travel details</h3></div><button class="icon-button" data-action="edit-trip" aria-label="Edit travel details">${icon('edit',16)}</button></div><div class="detail-row"><span class="detail-icon">${icon('bed',17)}</span><div><small>${selectedDay<count-1?`STAYING AT · NIGHT ${selectedDay+1}`:'LAST STAY'}</small><strong>${escape((stayForNight(trip,selectedDay) || stayForNight(trip,selectedDay-1) || {name:trip.hotel}).name)}</strong><p>${selectedDay<count-1 ? `${escape(stayForNight(trip,selectedDay).area)} · ${money(stayForNight(trip,selectedDay).cost)} / night` : 'Checkout day'}</p><button class="text-button stay-manage" data-action="manage-stays">Manage nightly stays</button></div></div><div class="detail-row"><span class="detail-icon">${icon('plane',17)}</span><div><small>GETTING THERE</small><strong>${escape(trip.transport)}</strong><p>${money(trip.transportCost)} estimated${trip.transportUnknown?` + ${trip.transportUnknown} TBD`:''}</p>${trip.travelCosts?`<small>Outbound ${escape(trip.travelCosts.outbound.mode)} · ${trip.travelCosts.outbound.costUSD===null?'TBD':money(trip.travelCosts.outbound.costUSD)} · Return ${escape(trip.travelCosts.return.mode)} · ${trip.travelCosts.return.costUSD===null?'TBD':money(trip.travelCosts.return.costUSD)}</small>`:''}</div></div></section>
            <section class="bookings-card" id="bookings">${bookingMarkup()}</section>
          </div>
        </section>
        <section class="dashboard-group" id="traveller-details" aria-labelledby="traveller-group-title">
          <div class="dashboard-group-heading"><h2 id="traveller-group-title">Travellers</h2><p>Names and useful details for everyone on this trip.</p></div>
          <section class="traveler-card" aria-label="Trip travellers">
            <div class="traveler-card-toolbar"><div><strong>${(trip.travelerDetails||[]).length} of ${trip.travelers} listed</strong><p>${(trip.travelerDetails||[]).length===0?'Start with the lead traveller, then add everyone else.':'Keep names, contact details and accessibility notes together.'}</p></div><button class="button button-primary" data-action="manage-travelers">${icon('edit',15)} Manage travellers</button></div>
            ${(trip.travelerDetails||[]).length?`<div class="traveler-list">${(trip.travelerDetails||[]).map(person=>`<div class="traveler-row"><div class="traveler-name"><strong>${escape(person.name)}</strong><span>${escape([person.relationship,person.nationality].filter(Boolean).join(' · ') || 'Traveller')}</span></div><div class="traveler-meta">${person.dateOfBirth?`<span>Born ${escape(person.dateOfBirth)}</span>`:''}${person.email?`<span>${escape(person.email)}</span>`:''}${person.phone?`<span>${escape(person.phone)}</span>`:''}${person.notes?`<span>${escape(person.notes)}</span>`:''}</div><button class="text-button" data-traveler-edit="${escape(person.key)}" aria-label="Edit ${escape(person.name)}">${icon('edit',15)} Edit</button></div>`).join('')}</div>`:`<div class="traveler-empty">${icon('plane',22)}<div><strong>No traveller details yet</strong><p>Add names and details for all people travelling.</p></div><button class="button button-outline" data-action="manage-travelers">${icon('plus',15)} Add traveller</button></div>`}
          </section>
        </section>
        <section class="dashboard-group" id="money-spending" aria-labelledby="budget-group-title">
          <div class="dashboard-group-heading"><h2 id="budget-group-title">Money &amp; spending</h2><p>See your estimated costs alongside what you have spent.</p></div>
          <div class="dashboard-cards">
            <section class="budget-card" id="budget"><div class="card-heading"><div><h3>Budget overview</h3></div><span class="round-icon">${icon('wallet',17)}</span></div><div class="budget-main"><strong>${money(summary.total)}</strong><span>of ${money(trip.budget)} estimated</span></div><div class="progress ${summary.total>trip.budget?'is-over':''}"><span style="width:${trip.budget?Math.min(100,summary.total/trip.budget*100):(summary.total>0?100:0)}%"></span></div><div class="budget-status">${summary.total<=trip.budget?`${money(trip.budget-summary.total)} remaining from known estimates`:'Budget overloaded'}</div>${unknownCosts?'<p class="budget-unknown">Some activities or travel legs have an unknown cost and are excluded from this estimate. <a href="#itinerary">Review itinerary</a></p>':''}<div class="budget-rows"><div><span><i class="dot purple"></i>Accommodation</span><strong>${money(summary.stay)}</strong></div><div><span><i class="dot orange"></i>Transportation</span><strong>${money(summary.transport)}</strong></div><div><span><i class="dot green"></i>Activities</span><strong>${money(summary.activities)}</strong></div></div></section>
            <section class="expense-card">${expenseMarkup()}</section>
          </div>
        </section>
        <section class="dashboard-group" id="get-ready" aria-labelledby="ready-group-title">
          <div class="dashboard-group-heading"><h2 id="ready-group-title">Get ready</h2><p>Check the forecast and keep track of your essentials.</p></div>
          <div class="dashboard-cards">
            <section class="weather-card" id="weather-panel">${weatherMarkup()}</section>
            <section class="packing-card" id="packing"><div class="card-heading"><div><h3>Packing list</h3></div><span class="round-icon">${icon('check',17)}</span></div><p class="packing-subtitle">${trip.packing.filter(item=>item.done).length} of ${trip.packing.length} packed</p>${trip.packing.length?`<progress class="packing-progress" value="${trip.packing.filter(item=>item.done).length}" max="${trip.packing.length}" aria-label="Packing progress"></progress>`:''}<div class="packing-list">${trip.packing.map(item=>`<div class="packing-item"><label><input type="checkbox" data-pack-toggle="${escape(item.key)}" ${item.done?'checked':''}><span>${escape(item.name)}</span></label><button data-pack-remove="${escape(item.key)}" aria-label="Remove ${escape(item.name)}">${icon('close',14)}</button></div>`).join('') || '<p class="expense-empty">Add the essentials you want to remember.</p>'}</div><form id="packing-form" class="packing-form"><input name="item" maxlength="80" required placeholder="Add an essential..." aria-label="Packing item"><button aria-label="Add packing item">${icon('plus',16)}</button></form><p class="packing-feedback" id="packing-feedback" aria-live="polite"></p></section>
          </div>
        </section>
        <section class="dashboard-group" id="travel-toolkit" aria-labelledby="toolkit-title">
          <div class="dashboard-group-heading"><h2 id="toolkit-title">Travel toolkit</h2><p>Useful little helpers for your journey.</p></div>
          <div class="dashboard-cards">
            <section class="tool-card"><div class="card-heading"><div><h3>Trip countdown</h3></div><span class="round-icon">${icon('calendar',17)}</span></div><p class="tool-value" id="trip-countdown">${escape(tripCountdown(trip))}</p><p>Based on the date in ${escape(tripTimeZone(trip))}${trip.timeZone?'':' (device timezone)'}.</p></section>
            <section class="tool-card"><div class="card-heading"><div><h3>Destination clock</h3></div><span class="round-icon">${icon('clock',17)}</span></div><p class="tool-value" id="destination-clock">${escape(destinationTime())}</p><p>${escape(tripTimeZone(trip))}${trip.timeZone?'':' (device timezone; set a destination timezone in Edit trip)'}</p></section>
            <section class="tool-card"><div class="card-heading"><div><h3>Currency calculator</h3></div><span class="round-icon">${icon('wallet',17)}</span></div><p>Enter target currency units for one unit of your starting currency. For example, a rate of 0.92 means 1 starting unit equals 0.92 target units.</p><form id="currency-form" class="tool-form"><label>Amount<input name="amount" type="number" min="0" max="1000000000" step="any" required></label><label>Exchange rate<input name="rate" type="number" min="0.000001" max="1000000" step="any" required></label><button class="button button-outline">Calculate</button><output id="currency-result" aria-live="polite"></output></form><p>Rate entered by you; this is not a live quote.</p></section>
            <section class="tool-card"><div class="card-heading"><div><h3>Tip &amp; bill splitter</h3></div><span class="round-icon">${icon('wallet',17)}</span></div><p>Estimate a tip and split the total equally in your chosen currency.</p><form id="split-form" class="tool-form"><label>Bill amount<input name="amount" type="number" min="0" max="1000000000" step="any" required></label><label>Tip %<input name="tip" type="number" min="0" max="1000" step="any" value="15" required></label><label>People<input name="people" type="number" min="1" max="100" step="1" value="${trip.travelers}" required></label><button class="button button-outline">Calculate</button><output id="split-result" aria-live="polite"></output></form></section>
          </div>
        </section>
      </div><footer>Made for the moments that matter <span>✳</span> <b>travelpilot.</b></footer></div></main></div>`;
  if(drafts)restoreDashboardDrafts(drafts);
  const dayTabs=$('.day-tabs');if(dayTabs && dayScroll!=null)dayTabs.scrollLeft=dayScroll;
  if(renderedDay!==selectedDay)revealSelectedDay();renderedDay=selectedDay;
  discardDashboardDrafts=false;discardWeatherDraft=false;
  updateHeroImage(trip.destination,accountEmail?'unsplash':'wikipedia');
}
function revealSelectedDay() {
  const tabs=$('.day-tabs'),day=$(`[data-day="${selectedDay}"]`);
  if(!tabs?.getBoundingClientRect || !day?.getBoundingClientRect)return;
  const container=tabs.getBoundingClientRect(), item=day.getBoundingClientRect();
  if(item.left<container.left)tabs.scrollLeft-=container.left-item.left;
  else if(item.right>container.right)tabs.scrollLeft+=item.right-container.right;
}
function destinationTime(now=new Date()) { return new Intl.DateTimeFormat('en-US',{timeZone:tripTimeZone(trip),weekday:'short',hour:'numeric',minute:'2-digit'}).format(now); }
function updateTravelTime() { const clock=$('#destination-clock'),countdown=$('#trip-countdown');if(clock)clock.textContent=destinationTime();if(countdown)countdown.textContent=tripCountdown(trip); }
if(typeof window!=='undefined') {
  const timer=setInterval(updateTravelTime,60000);timer.unref?.();
  const alertTimer=setInterval(()=>{if(typeof document==='undefined'||document.visibilityState==='visible'){if(alertNotificationsEnabled&&trip.weatherLocation&&!weatherLoading)loadWeather();void refreshConfiguredBookings();}},30*60*1000);alertTimer.unref?.();
}
function automationForm() {
  const automation=normalizeAutomation(trip.automation);
  const descriptions={
    notify:'Keep alerts in the dashboard and trip notifications.',
    suggest:'Create replacement options for review.',
    replace_free:'Replace only free stops that have a backup and no linked booking.',
    rebook_confirm:'Prepare provider rebooking requests and require confirmation.',
  };
  modal('Automation settings', `<p class="modal-subtitle">Choose how TravelPilot responds when a booking or activity changes. Nothing is changed or booked without the policy you select.</p><form id="automation-form">
    <fieldset class="automation-options"><legend>Response level</legend>${AUTOMATION_MODES.map(([value,label])=>`<label class="automation-option"><input type="radio" name="mode" value="${value}" ${value===automation.mode?'checked':''}><span><strong>${escape(label)}</strong><small>${escape(descriptions[value])}</small></span></label>`).join('')}</fieldset>
    <div class="automation-limit ${automation.mode==='rebook_confirm'?'is-active':''}" id="automation-limit"><label for="automation-spending-limit">Maximum rebooking spend ($)<input id="automation-spending-limit" type="number" name="spendingLimit" min="0" max="100000000" step="any" value="${automation.spendingLimit}" ${automation.mode==='rebook_confirm'?'':'disabled'}></label><p>Used only as a guard for confirmed paid rebooking requests. Leave at $0 for no paid rebooking.</p></div>
    <p class="automation-safety"><strong>Safety:</strong> Replacements keep linked booking records unchanged. Provider actions still require your confirmation.</p>
    <div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">Save settings</button></div>
  </form>`);
}
function previewAutomationModal(activityKey) {
  const preview=previewAutomationReplacement(trip,activityKey);
  if(!preview.allowed){
    const reason=({policy:'The policy is not set to replace free activities.',paid:'The affected activity is not free.',linked_booking:'The affected activity has a linked active booking.',no_backup:'No backup is saved for this activity.',missing_activity:'The affected activity is no longer in the itinerary.'})[preview.reason]||'This activity cannot be replaced automatically.';
    modal('Automation preview unavailable',`<p class="modal-subtitle">${escape(reason)}</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Close</button></div>`);
    return;
  }
  pendingAutomation=preview;
  modal('Review automatic replacement',`<p class="modal-subtitle">Replace <strong>${escape(preview.activity.name)}</strong> with <strong>${escape(preview.replacement.name)}</strong>? The linked booking records are not changed or cancelled.</p><p class="expense-note">${preview.transaction.impact.conflictCount} timing conflicts · ${preview.transaction.impact.openingIssueCount} opening-hour issues · ${money(preview.transaction.impact.costDelta)} estimated cost change.</p><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button type="button" class="button button-primary" data-action="apply-automation">Apply replacement</button></div>`);
}
function applyAutomationReplacement() {
  if(!pendingAutomation)return;
  const result=applyItineraryTransaction(trip,pendingAutomation.transaction);
  if(!result.ok){pendingAutomation=null;modal('Trip changed','<p class="modal-subtitle">The itinerary changed before replacement could be applied.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Close</button></div>');return;}
  const previous=structuredClone(trip.activities);
  persistTrip(result.trip);
  trip=result.trip;pendingAutomation=null;undoActivities=previous;$('#modal-root').innerHTML='';render();const status=$('#app-announcement');if(status)status.textContent='Free activity replacement applied.';
}
function alertMarkup() {
  const forecast=activeForecast(), alerts=tripAlertDetails(trip,forecast), changes=weatherChanges.filter(item=>item.slice(0,10)>=trip.start && item.slice(0,10)<=trip.end);
  const forecastDays=forecast?.days.filter(day=>day.date>=trip.start && day.date<=trip.end) || [];
  const covered=new Set(forecastDays.map(day=>day.date)).size;
  const incomplete=forecastDays.some(day=>day.code===null || day.precipitationProbability===null || day.wind===null);
  const coverage=forecast ? `${covered} of ${daysBetween(trip.start,trip.end)} trip days have a forecast for ${locationLabel(trip.weatherLocation)}, fetched ${new Date(forecast.fetchedAt).toLocaleString()}.${covered<daysBetween(trip.start,trip.end)?' Check the forecast for uncovered days when available.':''}` : trip.weatherLocation?'No fresh forecast. Refresh the forecast to check weather.':'No fresh forecast. Choose a location and refresh the forecast to check weather.';
  const groups=['Bookings','Itinerary','Weather'].map(group=>{
    const items=alerts.filter(item=>item.group===group).sort((a,b)=>(a.date || '').localeCompare(b.date || ''));
    if(!items.length)return '';
    return `<section class="alert-group"><h3>${group} <span>${items.length}</span></h3><ul class="alert-list">${items.map(item=>{
      const message=escape(item.message), label=item.group==='Weather'?item.message.slice(12):item.message;
      const validDay=Number.isInteger(item.day) && item.day>=0 && item.day<daysBetween(trip.start,trip.end);
      const booking=item.kind==='booking'&&item.bookingKey?trip.bookings.find(value=>value.key===item.bookingKey):null;
      const action=item.kind==='booking'&&item.bookingKey?`<button type="button" data-booking-edit="${escape(item.bookingKey)}" aria-label="Review booking: ${message}">Review booking</button>${booking?.activityKey&&normalizeAutomation(trip.automation).mode==='replace_free'?`<button type="button" data-automation-preview="${escape(booking.activityKey)}">Preview replacement</button>`:''}${booking?.provider&&booking.provider!=='manual'?`<button type="button" data-provider-action="${escape(booking.key)}" data-provider-action-type="cancel">Request cancellation</button><button type="button" data-provider-action="${escape(booking.key)}" data-provider-action-type="rebook_confirm">Request rebooking</button>`:''}`:item.kind==='day'&&validDay?`<button type="button" data-alert-day="${item.day}" aria-label="Review day ${item.day+1}: ${message}">Review day ${item.day+1}</button>`:'';
      return `<li><div class="alert-detail"><strong>${escape(label)}</strong>${item.date?`<small>${escape(fmtDate(item.date,{weekday:'short',month:'short',day:'numeric',year:'numeric'}))}${item.group==='Weather'?` · ${escape(forecast.timeZone)}`:''}</small>`:''}${item.detail?`<small>${escape(item.detail)}</small>`:''}${changes.includes(item.message) && forecast?'<small class="alert-new">New since last refresh</small>':''}</div><div class="alert-actions">${action}${item.group==='Weather'?'<a href="#weather-panel">View forecast</a>':''}</div></li>`;
    }).join('')}</ul></section>`;
  }).join('');
  const automation=normalizeAutomation(trip.automation);
  const automationLabel=({notify:'Notify only',suggest:'Suggest replacements',replace_free:'Replace free activities',rebook_confirm:'Rebook with confirmation'})[automation.mode];
  return `<div class="card-heading"><div><h2>Travel alerts</h2></div><span class="round-icon">${icon('alert',17)}</span></div>${changes.length && forecast?`<p class="alert-change"><strong>New since your last refresh:</strong> ${escape(changes.join(' · '))}</p>`:''}${weatherError?'<p class="alert-change">The latest forecast request failed. Check the forecast panel for details.</p>':''}${alerts.length?groups:'<p>No issues detected in the available trip details.</p>'}${disruptionRecordsMarkup()}<p>${escape(coverage)} ${incomplete?'Some forecast details are unavailable, so weather alerts may be incomplete. ':''}Forecast warnings are estimates. Booking issues come from your saved entries; live transport disruptions are not monitored.</p><div class="automation-policy-summary"><div><span>Automation</span><strong>${escape(automationLabel)}</strong><small>${automation.mode==='rebook_confirm'?`$${automation.spendingLimit} rebooking limit`:'No automatic booking actions'}</small></div><button type="button" class="button button-outline" data-action="automation-settings">Change settings</button></div><div class="alert-actions"><a href="#weather-panel">Check forecast</a><a href="#bookings">Review bookings</a></div>`;
}
function activeForecast() { return freshForecast(weatherData,trip.weatherLocation)?weatherData:null; }
function locationLabel(loc) { return [loc.name,loc.admin,loc.country].filter(Boolean).join(', '); }
function weatherDayAlert() {
  const data=activeForecast(), day=data?.days.find(item=>item.date===dateAt(trip.start,selectedDay));
  const alerts=day?weatherAdvisories(day):[];
  return alerts.length?`<div class="conflict">${icon('alert',17)} <span><strong>Forecast:</strong> ${escape(alerts.join(' · '))}. Review outdoor plans. Weather dates use ${escape(data.timeZone)}.</span></div>`:'';
}
function weatherMarkup() {
  const loc=trip.weatherLocation, fresh=activeForecast();
  const matching=fresh?.days.filter(day=>day.date>=trip.start && day.date<=trip.end) || [];
  const dateRange=fresh?.days.length?`${fresh.days[0].date} – ${fresh.days.at(-1).date}`:'';
  const rows=matching.map(day=>{const alerts=weatherAdvisories(day);return `<div class="weather-row"><div><strong>${escape(fmtDate(day.date,{weekday:'short',month:'short',day:'numeric'}))}</strong><small>${escape(weatherDescription(day.code))}${alerts.length?` · ${escape(alerts.join(', '))}`:''}</small></div><span>${day.high===null?'–':`${Math.round(day.high)}°`} / ${day.low===null?'–':`${Math.round(day.low)}°`}</span><small>${day.precipitationProbability===null?'Rain chance unavailable':`${Math.round(day.precipitationProbability)}% precip.`}${day.wind===null?'':` · ${Math.round(day.wind)} km/h`}</small></div>`;}).join('');
  const notificationStatus=!notificationSupported(globalThis)?'Browser notifications unavailable':notificationPermission(globalThis)==='denied'?'Notifications blocked':alertNotificationsEnabled?'Notifications enabled':'Notifications off';
  const notificationControl=alertNotificationsEnabled?`<button class="button button-outline" data-action="disable-alert-notifications">Turn off notifications</button>`:`<button class="button button-outline" data-action="enable-alert-notifications" ${notificationPermission(globalThis)==='denied'?'disabled':''}>Enable notifications</button>`;
  return `<div class="card-heading"><div><h3>Trip forecast</h3></div><span class="round-icon">${icon('spark',17)}</span></div><p class="weather-note">Search sends a place name to Open-Meteo. Selecting a result sends its coordinates. A fresh forecast is included in AI trip summaries.</p><form id="weather-form" class="weather-search"><input name="place" aria-label="Search forecast location" minlength="2" maxlength="100" required placeholder="Search city or town" value="${escape(weatherSearch.query)}"><button ${weatherSearch.loading?'disabled':''}>${weatherSearch.loading?'Searching…':'Search'}</button></form><p class="weather-search-status" role="status">${weatherSearch.loading?'Searching for locations…':weatherSearch.results.length?`${weatherSearch.results.length} location${weatherSearch.results.length===1?'':'s'} found for ${escape(weatherSearch.query)}. Choose one to see the forecast.`:''}</p>${weatherSearch.error?`<p class="weather-error" role="status">${escape(weatherSearch.error)}</p>`:''}${weatherSearch.results.length?`<div class="weather-results">${weatherSearch.results.map((item,index)=>`<button data-weather-select="${index}">${escape(locationLabel(item))}</button>`).join('')}</div>`:''}${loc?`<div class="weather-location"><div><strong>${escape(locationLabel(loc))}</strong><small>${fresh?`Fetched ${escape(new Date(fresh.fetchedAt).toLocaleString())} · ${escape(fresh.timeZone)}`:weatherData?'Forecast expired; refresh to update.':'Location saved · request a forecast'}</small></div><button data-action="clear-weather" aria-label="Clear forecast location">${icon('close',14)}</button></div><div class="weather-actions"><button class="button button-outline" data-action="refresh-weather" ${weatherLoading?'disabled':''}>${weatherLoading?'Loading…':'Refresh forecast'}</button></div>`:''}<div class="weather-actions"><span class="weather-note">${escape(notificationStatus)}</span>${notificationControl}</div>${weatherError?`<p class="weather-error" role="status">${escape(weatherError)}</p>`:''}${fresh?`<div class="weather-range">Forecast dates: ${escape(dateRange)} · °C · km/h</div>${fresh.timeZone!==tripTimeZone(trip)?`<p class="weather-note">Forecast dates use ${escape(fresh.timeZone)}; your trip uses ${escape(tripTimeZone(trip))}.</p>`:''}<div class="weather-days">${rows||'<p class="weather-note">Your trip dates are outside the available forecast. Check again closer to departure.</p>'}</div>`:''}<p class="weather-source">Forecast by <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · free API for non-commercial use.</p>`;
}
function renderWeather() {
  const input=$('#weather-form input[name=place]'),draft=input?.value,focused=input && document.activeElement===input;
  const panel=$('#weather-panel'),alert=$('#weather-day-alert');
  if(panel)panel.innerHTML=weatherMarkup();
  const replacement=$('#weather-form input[name=place]');if(replacement && draft!==undefined){replacement.value=draft;if(focused)replacement.focus({preventScroll:true});}
  if(alert)alert.innerHTML=weatherDayAlert();
  const center=$('#trip-alerts'),active=document.activeElement;
  if(center){
    const wasFocused=Boolean(center.contains?.(active));
    const attributes=wasFocused?['aria-label','href','data-booking-edit','data-alert-day','data-disruption-review','data-disruption-resolve','data-action'].map(name=>active.getAttribute(name)):null;
    const tag=active?.tagName;
    center.innerHTML=alertMarkup();
    if(wasFocused){
      const match=[...(center.querySelectorAll?.('a, button') || [])].find(node=>node.tagName===tag && ['aria-label','href','data-booking-edit','data-alert-day','data-disruption-review','data-disruption-resolve','data-action'].every((name,index)=>node.getAttribute(name)===attributes[index]));
      (match || center).focus?.({preventScroll:true});
    }
  }
}
function syncTravelNotifications(announce=false) {
  const current=tripAlertDetails(trip,activeForecast());
  if(knownAlertNotifications===null){knownAlertNotifications=current.map(alert=>({...alert}));return;}
  if(!announce||!alertNotificationsEnabled)return;
  for(const alert of newAlertNotifications(knownAlertNotifications,current)){
    sendTravelNotification(alert,globalThis);
  }
  knownAlertNotifications=current.map(alert=>({...alert}));
}
async function enableTravelNotifications() {
  if(!notificationSupported(globalThis)){
    modal('Notifications unavailable','<p class="modal-subtitle">This browser does not support TravelPilot notifications. Weather and booking alerts will still appear on the dashboard.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Close</button></div>');
    return;
  }
  const permission=await requestNotificationPermission(globalThis);
  if(permission==='granted'){
    alertNotificationsEnabled=true;
    try{localStorage.setItem(ALERT_NOTIFICATION_KEY,'1');}catch{}
    syncTravelNotifications(false);
    render();
    syncTravelNotifications(false);
  }else{
    alertNotificationsEnabled=false;
    try{localStorage.removeItem(ALERT_NOTIFICATION_KEY);}catch{}
    modal('Notifications not enabled','<p class="modal-subtitle">Notification permission was not granted. Travel alerts remain available in the dashboard.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Close</button></div>');
  }
}
function disableTravelNotifications() {
  alertNotificationsEnabled=false;
  try{localStorage.removeItem(ALERT_NOTIFICATION_KEY);}catch{}
  render();
}
function clearWeatherState() { weatherSearchRequest?.abort();weatherForecastRequest?.abort();weatherSearchRequest=null;weatherForecastRequest=null;weatherData=null;weatherChanges=[];weatherLoading=false;weatherError='';weatherSearch={query:'',results:[],loading:false,error:''};if(weatherExpiryTimer)clearTimeout(weatherExpiryTimer);weatherExpiryTimer=null; }
async function searchWeather(query) {
  const name=String(query).trim(); if(name.length<2||name.length>100){weatherSearch.error='Enter a location with 2–100 characters.';renderWeather();return;}
  weatherSearchRequest?.abort();const request=new AbortController();weatherSearchRequest=request;weatherSearch={query:name,results:[],loading:true,error:''};renderWeather();
  const timeout=setTimeout(()=>request.abort(),12000);
  try { const results=await searchLocations(name,{signal:request.signal});if(weatherSearchRequest!==request)return;weatherSearch.results=results;weatherSearch.error=results.length?'':'No matching locations found.'; }
  catch { if(weatherSearchRequest!==request)return;weatherSearch.error='Location search is unavailable. Try again.'; }
  finally {clearTimeout(timeout);if(weatherSearchRequest===request){weatherSearchRequest=null;weatherSearch.loading=false;renderWeather();}}
}
async function loadWeather() {
  const loc=trip.weatherLocation;if(!loc)return;
  weatherForecastRequest?.abort();const request=new AbortController(), key=locationKey(loc);weatherForecastRequest=request;weatherLoading=true;weatherError='';renderWeather();
  const timeout=setTimeout(()=>request.abort(),12000);
  try {const data=await fetchForecast(loc,{signal:request.signal});if(weatherForecastRequest!==request || locationKey(trip.weatherLocation)!==key)return;weatherChanges=forecastChanges(weatherData,data,trip);weatherData=data;syncTravelNotifications(true);if(weatherExpiryTimer)clearTimeout(weatherExpiryTimer);weatherExpiryTimer=setTimeout(()=>{weatherExpiryTimer=null;renderWeather();},Math.max(0,data.fetchedAt+30*60*1000-Date.now()+1));weatherExpiryTimer.unref?.();}
  catch {if(weatherForecastRequest!==request)return;weatherError='Forecast is unavailable. Try again.';}
  finally {clearTimeout(timeout);if(weatherForecastRequest===request){weatherForecastRequest=null;weatherLoading=false;renderWeather();}}
}
function chooseWeather(index) {
  const loc=weatherSearch.results[index];if(!loc)return;
  const next={...trip,weatherLocation:loc};
  try{persistTrip(next);}catch{weatherError='Could not save the location on this device.';renderWeather();return;}
  clearWeatherState();trip=next;latestRebuildReport=null;undoActivities=null;discardWeatherDraft=true;render();loadWeather();
}
function removeWeather() {
  const next={...trip,weatherLocation:null};
  try{persistTrip(next);}catch{weatherError='Could not remove the location on this device.';renderWeather();return;}
  clearWeatherState();trip=next;latestRebuildReport=null;undoActivities=null;discardWeatherDraft=true;render();
}

function removalMarkup(kind) {
  if(undoRemoval?.kind!==kind)return '';
  return `<div class="removal-notice"><span role="status">${escape(undoRemoval.item.name)} removed. Undo is available until the next trip change or reload.</span><button type="button" id="undo-removal" class="button button-outline" data-action="undo-removal">Undo</button></div>`;
}
function removeRecord(kind,key) {
  const field=kind==='booking'?'bookings':'expenses', index=trip[field].findIndex(item=>item.key===key);
  if(index<0)return;
  const item=structuredClone(trip[field][index]);
  const next={...trip,[field]:trip[field].filter(record=>record.key!==key)};
  if(kind==='booking')next.disruptions=(trip.disruptions||[]).filter(disruption=>disruption.bookingKey!==key);
  persistTrip(next);
  latestRebuildReport=null;undoActivities=null;undoRemoval={kind,item,index};
  if(kind==='booking'){if(bookingDayFilter==='day' && item.day!==selectedDay)bookingDayFilter='all';$('#modal-root').innerHTML='';}
  render();$('#undo-removal')?.focus({preventScroll:true});
}
function undoRecordRemoval() {
  if(!undoRemoval)return;
  const {kind,item,index}=undoRemoval,field=kind==='booking'?'bookings':'expenses';
  if(trip[field].some(record=>record.key===item.key))return;
  const records=[...trip[field]];records.splice(index,0,item);
  persistTrip({...trip,[field]:records});
  render();$(`[data-action="${kind==='booking'?'add-booking':'add-expense'}"]`)?.focus({preventScroll:true});
}
function recordFilter(kind,selected,visible,total) {
  const label=kind==='bookings'?'bookings':'expenses';
  return `<div class="record-filter"><label>Show ${label}<select data-record-filter="${kind}" aria-controls="${kind}-list"><option value="all" ${selected==='all'?'selected':''}>All trip days</option><option value="day" ${selected==='day'?'selected':''}>Day ${selectedDay+1} · ${fmtDate(dateAt(trip.start,selectedDay),{month:'short',day:'numeric'})}</option></select></label><span>Showing ${visible} of ${total}</span></div>`;
}
function bookingMarkup() {
  const items=trip.bookings.filter(item=>bookingDayFilter==='all' || item.day===selectedDay).sort((a,b)=>a.day-b.day || (a.time||'').localeCompare(b.time||''));
  const empty=trip.bookings.length?`<p class="expense-empty">No bookings on day ${selectedDay+1}. Choose all trip days to see the rest.</p>`:'<p class="expense-empty">No bookings added yet.</p>';
  return `<div class="card-heading"><div><h3>Booking hub</h3></div><span class="round-icon">${icon('check',17)}</span></div><p class="booking-intro">Track reservations and changes manually. Booking details do not change your budget estimates.</p>${removalMarkup('booking')}${recordFilter('bookings',bookingDayFilter,items.length,trip.bookings.length)}<div class="booking-list" id="bookings-list">${items.length?items.map(bookingCard).join(''):empty}</div><button class="button button-outline expense-add" data-action="add-booking">${icon('plus',16)} Add booking</button>`;
}
function bookingCard(booking) {
  const linked=trip.activities.find(a=>a.key===booking.activityKey);
  const status=({pending:'Pending',confirmed:'Confirmed',cancelled:'Cancelled',resolved:'Cancellation resolved'})[booking.status] || booking.status;
  const providerLabel=({manual:'Manual',airline:'Airline',rail:'Rail',hotel:'Hotel',activity:'Activity provider',booking_platform:'Booking platform',other:'Other'})[booking.provider||'manual']||'Manual';
  const disruption=(trip.disruptions||[]).find(item=>item.bookingKey===booking.key&&item.status!== 'resolved');
  return `<article class="booking-item"><div class="booking-line"><strong>${escape(booking.name)}</strong><span class="booking-status status-${escape(booking.status)}">${escape(status)}</span><button data-booking-edit="${escape(booking.key)}" aria-label="Edit ${escape(booking.name)}">${icon('edit',15)}</button></div><div class="booking-meta">${escape(booking.kind)} · ${escape(providerLabel)} · Day ${booking.day+1} · ${fmtDate(dateAt(trip.start,booking.day),{month:'short',day:'numeric'})}${booking.time?` · ${escape(booking.time)}`:''}</div>${booking.reference?`<div class="booking-reference">Reference: ${escape(booking.reference)}</div>`:''}${booking.externalId&&booking.externalId!==booking.reference?`<div class="booking-reference">External ID: ${escape(booking.externalId)}</div>`:''}${booking.price?`<div class="booking-reference">${booking.price.confirmed?'Confirmed':'Estimated'} price: ${escape(booking.price.currency)} ${booking.price.amount===null?'TBD':booking.price.amount.toLocaleString('en-US',{maximumFractionDigits:2})}</div>`:''}${booking.lastCheckedAt?`<div class="booking-reference">Last checked: ${escape(booking.lastCheckedAt)}</div>`:''}${booking.cancellationPolicy?`<p class="booking-notes">Cancellation policy: ${escape(booking.cancellationPolicy)}</p>`:''}${booking.notes?`<p class="booking-notes">${escape(booking.notes)}</p>`:''}<button type="button" class="text-button" data-booking-refresh="${escape(booking.key)}">Refresh status</button>${booking.activityKey?`<div class="booking-link">${linked?`Linked: ${escape(linked.name)} · Day ${linked.day+1}`:'Linked activity is no longer on the itinerary'}</div>`:''}${disruption?`<div class="booking-mismatch">${escape(disruption.title)}${disruption.detail?` · ${escape(disruption.detail)}`:''}</div>`:''}${booking.activityKey && !['cancelled','resolved'].includes(booking.status) && (!linked || linked.day!==booking.day)?`<div class="booking-mismatch">${linked?'Booking and activity are on different days. Review the dates.':'Review or update the missing linked activity.'}</div>`:''}${booking.status==='cancelled'?`<div class="booking-review"><span>Needs review</span>${linked?`<button data-alternative="${escape(linked.key)}">Review activity</button>`:['transport','stay'].includes(booking.kind)?'<button data-action="edit-trip">Review trip details</button>':`<button data-booking-day="${booking.day}">Review day</button>`}<button data-booking-resolve="${escape(booking.key)}">Mark resolved</button></div>`:''}</article>`;
}

function disruptionRecordsMarkup() {
  const records=(trip.disruptions||[]).filter(item=>item.status!=='resolved');
  const kindLabels={cancellation:'Cancellation',delay:'Delay',closure:'Closure',availability:'Availability',schedule_change:'Schedule change',weather:'Weather',price_change:'Price change',booking_mismatch:'Booking mismatch',other:'Other'};
  const rows=records.map(record=>{
    const impact=getDisruptionImpact(trip,record.key),day=impact?.day;
    const validDay=Number.isInteger(day)&&day>=0&&day<daysBetween(trip.start,trip.end);
    const affected=impact?.activity?`Activity: ${impact.activity.name} · Day ${impact.activity.day+1} · ${impact.activity.time}`:
      impact?.booking?`Booking: ${impact.booking.name} · Day ${impact.booking.day+1}`:'No linked activity or booking';
    const estimate=impact?.activity?`Current activity estimate: ${impact.activity.cost==null?'TBD':money(impact.activity.cost)}${impact.activity.backup?' · Saved backup available':''}`:'No activity cost estimate to update.';
    return `<li><div class="alert-detail"><strong>${escape(record.title)}</strong><small>${escape(kindLabels[record.kind]||'Disruption')} · ${record.status==='acknowledged'?'Acknowledged':'Open'}${validDay?` · ${escape(fmtDate(dateAt(trip.start,day),{weekday:'short',month:'short',day:'numeric'}))}`:''}</small><small>${escape(affected)}</small><small>${escape(estimate)}</small>${record.detail?`<small>${escape(record.detail)}</small>`:''}</div><div class="alert-actions"><button type="button" data-disruption-review="${escape(record.key)}">Review impact</button><button type="button" data-disruption-resolve="${escape(record.key)}">Mark resolved</button></div></li>`;
  }).join('');
  return `<section class="alert-group disruption-records"><div class="disruption-records-heading"><h3>Disruption reports <span>${records.length}</span></h3><button type="button" class="button button-outline" data-action="report-disruption">${icon('plus',15)} Report a change</button></div>${records.length?`<ul class="alert-list">${rows}</ul>`:'<p>No open disruption reports. Add a closure, delay, or other trip change when you learn about one.</p>'}</section>`;
}

function disruptionPlanImpactMarkup(plan,title) {
  const impact=plan.transaction.impact;
  const change=impact.costDelta===0?'No change':`${impact.costDelta>0?'+':'−'}${money(Math.abs(impact.costDelta))}`;
  const changes=[
    ...plan.transaction.changes.removed.map(item=>`Remove ${item.name}`),
    ...plan.transaction.changes.added.map(item=>`Add ${item.name} · Day ${item.day+1} · ${item.time}`),
    ...plan.transaction.changes.moved.map(item=>`Move ${item.activity.name}: Day ${item.from.day+1} ${item.from.time} → Day ${item.to.day+1} ${item.to.time}`),
  ];
  return `<section class="disruption-plan-impact"><h3>${escape(title)}</h3><p>Estimated trip total: ${money(impact.costBefore)} → ${money(impact.costAfter)} (${change} known costs).</p>${plan.unknownCost?'<p>Replacement cost is TBD and excluded from the estimate.</p>':''}<p>${impact.conflictCount} timing conflict${impact.conflictCount===1?'':'s'} · ${impact.openingIssueCount} opening-hour issue${impact.openingIssueCount===1?'':'s'} · ${impact.estimatedTravelMinutes} estimated travel minutes.</p>${changes.length?`<ul>${changes.map(item=>`<li>${escape(item)}</li>`).join('')}</ul>`:''}</section>`;
}

function disruptionImpactModal(key) {
  const impact=getDisruptionImpact(trip,key);
  if(!impact){modal('Disruption no longer available','<p class="modal-subtitle">This report was removed or the trip changed. Review the current trip alerts.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Close</button></div>');return;}
  const {disruption,booking,activity,linkedBookings,day}=impact;
  const validDay=Number.isInteger(day)&&day>=0&&day<daysBetween(trip.start,trip.end);
  const backup=activity?previewDisruptionPlan(trip,key,'backup'):null;
  const delayed=activity&&disruption.kind==='delay'?previewDisruptionPlan(trip,key,'delay'):null;
  const activityDetails=activity
    ?`<p><strong>Current activity:</strong> ${escape(activity.name)} · Day ${activity.day+1}, ${escape(fmtDate(dateAt(trip.start,activity.day),{month:'short',day:'numeric'}))} at ${escape(activity.time)} · ${activity.cost==null?'Cost TBD':`${money(activity.cost)} estimated`}</p>`
    :'<p>No activity is linked to this report. TravelPilot will not change other activities automatically.</p>';
  const bookingDetails=booking?`<p><strong>Related booking:</strong> ${escape(booking.name)} · ${escape(booking.status)}${booking.time?` · ${escape(booking.time)}`:''}</p>`:'';
  const linkedNote=linkedBookings.length?`<p class="expense-note">${linkedBookings.length} linked booking${linkedBookings.length===1?'':'s'} will remain unchanged by an itinerary replacement. Review booking details separately.</p>`:'';
  const backupAction=backup?.ok
    ?`<button type="button" class="button button-primary" data-disruption-plan="backup" data-disruption-key="${escape(key)}">Review saved backup</button>`
    :activity?.backup?`<p class="expense-note">A backup is saved, but it is no longer available as a replacement for this report.</p>`:'';
  const delayAction=delayed?.ok
    ?`<button type="button" class="button button-primary" data-disruption-plan="delay" data-disruption-key="${escape(key)}">Review delay adjustment</button>`
    :disruption.kind==='delay'?`<p class="expense-note">${escape(delayed?.error==='no_changes'?'No schedule changes are needed for this delay.':delayed?.error||'No linked activity can be rescheduled.')}</p>`:'';
  modal('Review disruption impact', `<p class="modal-subtitle">${escape(disruption.title)}${validDay?` · Day ${day+1}, ${escape(fmtDate(dateAt(trip.start,day),{month:'short',day:'numeric'}))}`:''}</p>${bookingDetails}${activityDetails}<p>Current estimated trip total: ${money(totals(trip).total)} of ${money(trip.budget)}. Estimates do not include unknown costs.</p>${backup?.ok?disruptionPlanImpactMarkup(backup,'Saved backup preview'):''}${delayed?.ok?disruptionPlanImpactMarkup(delayed,'Delay adjustment preview'):''}${linkedNote}<p class="expense-note">No itinerary changes are applied until you review and confirm a proposed plan. This report does not contact a booking provider.</p><div class="modal-actions">${backupAction}${delayAction}${activity?`<button type="button" class="button button-outline" data-ai-alternatives="${escape(activity.key)}">${icon('spark',15)} Find AI alternatives</button>`:''}<button type="button" class="button button-outline" data-disruption-resolve="${escape(key)}">Mark resolved</button><button type="button" class="button button-outline" data-action="close-modal">Close</button></div>`);
}

function disruptionPlanModal(key,strategy) {
  const result=previewDisruptionPlan(trip,key,strategy);
  if(!result.ok){
    const message=result.error==='no_backup'?'No saved backup is available. Add one to the activity or find an alternative.':result.error==='no_changes'?'The delay does not require any schedule changes.':result.error==='invalid_delay'?'This report has no valid delay amount to apply.':result.error==='missing_activity'?'The affected activity is no longer in the itinerary.':result.error;
    modal('Plan preview unavailable',`<p class="modal-subtitle">${escape(message)}</p><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Close</button><button type="button" class="button button-primary" data-disruption-review="${escape(key)}">Back to impact</button></div>`);
    return;
  }
  pendingDisruptionTransaction={key,strategy,transaction:result.transaction};
  const isBackup=strategy==='backup';
  modal(isBackup?'Confirm saved backup':'Confirm delay adjustment', `<p class="modal-subtitle">Review the proposed itinerary change. Nothing has been applied yet.</p>${disruptionPlanImpactMarkup(result,isBackup?'Proposed replacement':'Proposed schedule')}${result.unknownCost?'<p class="expense-note">The replacement has an unknown cost. Confirm its price and availability before travel.</p>':''}${getDisruptionImpact(trip,key)?.linkedBookings.length?'<p class="expense-note">Linked booking records will not be changed or cancelled. Review them separately.</p>':''}<div class="modal-actions"><button type="button" class="button button-outline" data-disruption-review="${escape(key)}">Back</button><button type="button" class="button button-primary" data-action="apply-disruption-plan">Apply reviewed plan</button></div>`);
}

function applyDisruptionPlan() {
  if(!pendingDisruptionTransaction)return;
  const {key,strategy,transaction}=pendingDisruptionTransaction;
  const result=applyItineraryTransaction(trip,transaction);
  if(!result.ok){
    pendingDisruptionTransaction=null;
    modal('Trip changed','<p class="modal-subtitle">The trip changed while this plan was being reviewed. Nothing was applied; review the disruption impact again.</p><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Close</button><button type="button" class="button button-primary" data-disruption-review="'+escape(key)+'">Review again</button></div>');
    return;
  }
  const replacement=result.trip.activities.find(item=>item.key===`disruption-backup-${key}`);
  const disruptions=result.trip.disruptions.map(item=>item.key===key?{
    ...item,
    status:'acknowledged',
    next:{...(item.next||{}),appliedPlan:strategy,...(replacement?{appliedActivityKey:replacement.key}:{})},
  }:item);
  const nextTrip={...result.trip,disruptions};
  persistTrip(nextTrip);
  trip=nextTrip;pendingDisruptionTransaction=null;latestRebuildReport=null;undoActivities=null;
  render();
  modal('Itinerary updated',`<p class="modal-subtitle">${strategy==='backup'?`The saved backup “${escape(replacement?.name||'activity')}” is now in the itinerary.`:'The revised schedule is now in the itinerary.'} The disruption report remains open until you mark it resolved. Review any linked bookings separately.</p><div class="modal-actions"><button type="button" class="button button-primary" data-action="close-modal">Done</button><button type="button" class="button button-outline" data-disruption-review="${escape(key)}">Review report</button></div>`);
}

function resolveDisruption(key) {
  const disruption=(trip.disruptions||[]).find(item=>item.key===key);
  if(!disruption||disruption.status==='resolved')return;
  const resolvedAt=new Date().toISOString();
  const disruptions=trip.disruptions.map(item=>item.key===key?{...item,status:'resolved',resolvedAt}:item);
  const bookings=disruption.bookingKey?trip.bookings.map(item=>item.key===disruption.bookingKey&&item.status==='cancelled'?{...item,status:'resolved'}:item):trip.bookings;
  persistTrip({...trip,disruptions,bookings});
  trip={...trip,disruptions,bookings};pendingDisruptionTransaction=null;render();
  modal('Disruption resolved','<p class="modal-subtitle">The report is marked resolved. No provider action was sent.</p><div class="modal-actions"><button type="button" class="button button-primary" data-action="close-modal">Done</button></div>');
}

function activityCard(a,i,items) { const next=items[i+1],activityIcon=a.category==='Food & drink'?'fork':'plane'; return `<article class="timeline-item"><div class="time-column"><strong>${escape(a.time)}</strong><span>${duration(a.duration)}</span><i></i></div><div class="activity-wrap"><div class="activity-card"><span class="activity-art" aria-hidden="true">${activityIcon==='fork'?foodDrinkIcon(32):icon('plane',32)}</span><div class="activity-info"><div class="activity-top"><span class="category">${escape(a.category)}</span><span class="activity-cost">${a.cost == null ? 'Cost TBD' : Number(a.cost) ? money(a.cost) : 'Free'}</span></div><h4>${escape(a.name)}</h4><p>${escape(a.description || 'A little time set aside for your trip.')}</p><div class="activity-meta">${icon('pin',14)} ${escape(a.area || 'Location not set')} <span>·</span> ${icon('clock',14)} ${duration(a.duration)}</div></div><button class="activity-menu" data-edit-activity="${escape(a.key)}" aria-label="Edit ${escape(a.name)}">${icon('edit',17)}</button></div><div class="backup">${icon('spark',13)} ${a.backup ? `Backup: ${escape(a.backup)}` : 'No backup added'} <button data-delay-activity="${escape(a.key)}">Delay</button><button data-alternative="${escape(a.key)}">Change plan</button></div>${next?`<div class="travel-time">${icon('route',14)} About ${travelMinutes(a,next)} min travel to next stop</div>`:''}</div></article>`; }
let modalOpener=null, modalOpenerIdentity=null;
function modal(title, content, {focus=true, variant='', initialFocus=''}={}) {
  const root=$('#modal-root');
  if(!root.innerHTML){
    modalOpener=document.activeElement;
    const data=modalOpener?.dataset || {};
    const name=['action','editActivity','delayActivity','alternative','expenseEdit','bookingEdit','disruptionReview','disruptionResolve'].find(key=>data[key]!==undefined);
    modalOpenerIdentity=name?{name,value:data[name]}:null;
  }
  root.innerHTML=`<div class="modal-backdrop"><div class="modal ${variant}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-heading"><h2 id="modal-title">${title}</h2><button class="icon-button" data-action="close-modal" aria-label="Close">${icon('close')}</button></div>${content}</div></div>`;
  if(focus)((initialFocus && $(initialFocus)) || $('#modal-root input:not([type=hidden]), #modal-root select, #modal-root textarea, #modal-root button'))?.focus();
}
function finishModalUpdate(selector,message) {
  $('#modal-root').innerHTML='';modalOpener=null;modalOpenerIdentity=null;render();
  $(selector)?.focus({preventScroll:true});
  const status=$('#app-announcement');if(status)status.textContent=message;
}
function editTrip() {
  modal('Make this trip yours', `<p class="modal-subtitle">Update your plans and rebuild suggestions. Bookings and linked activities keep their calendar dates when the start date changes. Changing destination clears the forecast location.</p><form id="trip-form"><div class="form-grid">
    <label class="wide place-suggestion-field">Destination<input class="place-name-input" name="destination" data-location-field="tripDestination" required maxlength="80" autocomplete="off" aria-autocomplete="list" aria-controls="tripDestination-suggestions" value="${escape(trip.destination)}"><input type="hidden" name="destinationSelected" value="${escape(trip.destination)}"><div class="place-suggestion-results" id="tripDestination-suggestions" role="listbox" hidden></div></label>
    <label class="wide">Trip timezone <span class="optional">IANA name, blank uses device timezone</span><input name="timeZone" maxlength="100" placeholder="e.g. Europe/Lisbon" value="${escape(trip.timeZone || '')}"><small class="timezone-help">Set this for your destination; existing clock times stay as entered.</small></label>
    <label>Start date<input type="date" name="start" required value="${trip.start}"></label><label>End date<input type="date" name="end" required value="${trip.end}"></label>
    <output class="form-hint wide" id="trip-dates-hint" aria-live="polite">${tripLengthHint(trip.start,trip.end)}</output>
    <label>Trip budget ($)<input type="number" min="0" step="any" name="budget" required value="${trip.budget}"></label><label>Travelers<input type="number" min="1" max="20" name="travelers" required value="${trip.travelers}"></label>
    <div class="traveler-details-summary wide"><div><strong>Traveller details</strong><small>${(trip.travelerDetails||[]).length} of ${trip.travelers} travelers have details</small></div><button type="button" class="button button-outline" data-action="manage-travelers">${icon('edit',15)} Manage</button></div>
    <label>Default accommodation<input name="hotel" required maxlength="80" value="${escape(trip.hotel)}"></label><label>Default hotel area<input name="hotelArea" required maxlength="80" value="${escape(trip.hotelArea)}"></label>
    <label>Default stay cost per night ($)<input type="number" min="0" step="any" name="hotelCost" required value="${trip.hotelCost}"></label><label>Transport cost ($)<input type="number" min="0" step="any" name="transportCost" required value="${trip.transportCost}"></label>
    <label class="wide">Transportation<input name="transport" required maxlength="80" value="${escape(trip.transport)}"></label>
    <fieldset class="wide"><legend>What are you interested in?</legend><div class="check-options">${['Culture','Food & drink','Sightseeing','Experience'].map(v=>`<label><input type="checkbox" name="interests" value="${v}" ${trip.interests.includes(v)?'checked':''}> ${v}</label>`).join('')}</div></fieldset>
    </div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">Save & rebuild ${icon('arrow',16)}</button></div></form>`);
}
function addActivity(a = null) { const editing=Boolean(a); modal(editing ? 'Edit activity' : 'Add an activity', `<p class="modal-subtitle">${editing ? 'Adjust the details and we’ll check your schedule again.' : 'Add something special to your itinerary. We’ll check how it fits.'}</p><form id="activity-form"><input type="hidden" name="key" value="${escape(a?.key || '')}"><div class="form-grid"><label class="wide">Activity name<input name="name" required maxlength="80" placeholder="e.g. Visit a local gallery" value="${escape(a?.name || '')}"></label><label>Day<select name="day">${Array.from({length:daysBetween(trip.start,trip.end)},(_,i)=>`<option value="${i}" ${i===(a?.day ?? selectedDay)?'selected':''}>Day ${i+1} · ${fmtDate(dateAt(trip.start,i),{month:'short',day:'numeric'})}</option>`).join('')}</select></label><label>Start time<input type="time" name="time" required value="${escape(a?.time || '10:00')}"></label><label>Duration (minutes)<input type="number" name="duration" min="15" max="1440" required value="${a?.duration ?? 60}"></label><output class="form-hint wide" id="activity-end-hint" aria-live="polite">${activityEndHint(a?.time || '10:00',a?.duration ?? 60)} Times use ${escape(tripTimeZone(trip))}${trip.timeZone?'':' (device timezone)'}.</output><label>Estimated cost ($) <span class="optional">leave blank if unknown</span><input type="number" name="cost" min="0" step="any" value="${a ? (a.cost ?? '') : ''}"></label><label class="wide">Area or neighborhood<input name="area" required maxlength="80" placeholder="e.g. Alfama" value="${escape(a?.area || '')}"></label><label class="wide">Backup option <span class="optional">optional</span><input name="backup" maxlength="80" placeholder="e.g. Visit a nearby café" value="${escape(a?.backup || '')}"></label></div><div class="slot-finder"><button type="button" class="text-button" data-find-slots>${icon('clock',14)} Find available times</button><div id="slot-results" aria-live="polite"></div></div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">${editing ? 'Save changes' : 'Add to itinerary'} ${icon('arrow',16)}</button></div></form>`); }
function downloadFile(contents, type, filename) { const url=URL.createObjectURL(new Blob([contents],{type}));const link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
async function shareTripSummary() {
  const text=finalTripSummary(trip);
  try {
    if(navigator.share){await navigator.share({title:`${trip.destination} — TravelPilot`,text});return;}
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);modal('Trip summary copied','<p class="modal-subtitle">The final trip summary is on your clipboard.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Done</button></div>');return;}
  } catch(error) {
    if(error?.name==='AbortError')return;
  }
  modal('Share trip summary','<p class="modal-subtitle">Copy this text to share it:</p><textarea class="share-summary" readonly style="width:100%;min-height:220px" onclick="this.select()">'+escape(text)+'</textarea><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Done</button></div>');
}
function tripFiles() {
  pendingImport=null;importSequence++;
  modal('Trip files', `<p class="modal-subtitle">Take the final dashboard with you or restore a saved trip on this device.</p><div class="file-options">
    <button class="file-option" data-action="print-trip"><strong>Print / save PDF</strong><span>Print the dashboard or use your browser’s Save as PDF option.</span></button>
    <button class="file-option" data-action="share-trip"><strong>Share trip summary</strong><span>Use your device share sheet or copy the summary.</span></button>
    <button class="file-option" data-action="download-offline"><strong>Offline dashboard (.html)</strong><span>A standalone file with the itinerary, bookings, costs, and backups.</span></button>
    <button class="file-option" data-action="download-text"><strong>Text itinerary</strong><span>Daily plans, booking names, and backup options; excludes private booking details.</span></button>
    <button class="file-option" data-action="download-calendar"><strong>Calendar file (.ics)</strong><span>Activities use floating destination-local times.</span></button>
    <button class="file-option" data-action="download-backup"><strong>Back up trip (.json)</strong><span>Includes trip, bookings, expenses, packing, and automation settings.</span></button>
  </div><div class="restore-box"><strong>Restore a backup</strong><p>Select a TravelPilot JSON backup. You can review it before replacing this trip.</p><label class="file-label">Choose backup<input id="backup-file" type="file" accept=".json,application/json"></label><div id="import-status" aria-live="polite"></div></div>`);
}


function showProfile() {
  const initial=Array.from(profile.name.trim())[0] || 'T';
  const providerLabel={openai:'OpenAI',anthropic:'Anthropic',gemini:'Gemini'};
  modal('Your profile', `
    <header class="profile-banner">
      <span class="profile-monogram" aria-hidden="true">${escape(initial)}</span>
      <div><div class="identity-kicker">YOUR TRAVEL DEFAULTS</div><strong>${escape(profile.name)}</strong>
        <p>${profile.homeCity?`${icon('pin',15)} ${escape(profile.homeCity)}`:'No home city set'}</p></div>
      <span class="identity-badge">On this device</span>
    </header>
    <div class="profile-layout">
      <form id="profile-form" class="identity-panel" aria-labelledby="trip-defaults-title">
        <h3 id="trip-defaults-title">Make new trips feel like yours</h3>
        <p class="identity-note">These defaults apply when you create a trip. Existing trips stay as they are.</p>
        <div class="form-grid">
          <label>Display name<input name="name" maxlength="80" required value="${escape(profile.name)}"></label>
          <label>Home city <span class="optional">Optional</span><input name="homeCity" maxlength="80" placeholder="e.g. Toronto" value="${escape(profile.homeCity)}"></label>
          <label class="wide">Default trip timezone <span class="optional">Optional</span><input name="timeZone" maxlength="100" placeholder="e.g. Europe/Lisbon" value="${escape(profile.timeZone)}"><small class="timezone-help">Check that this matches the destination when you plan a trip.</small></label>
          <fieldset class="wide"><legend>Travel interests</legend><div class="check-options profile-interests">${PROFILE_INTERESTS.map(v=>`<label><input type="checkbox" name="interests" value="${v}" ${profile.interests.includes(v)?'checked':''}> ${v}</label>`).join('')}</div></fieldset>
          <label class="wide">Preferences for AI ideas <span class="optional">Optional</span><textarea name="aiPreferences" maxlength="500" rows="2" placeholder="e.g. Quiet museums and vegetarian food">${escape(profile.aiPreferences)}</textarea><small class="timezone-help">You can edit these before sending an AI idea request.</small></label>
        </div>
        <div class="form-error profile-error" role="status">${escape(profileProblem)}</div>
        <div class="modal-actions"><button type="submit" class="button button-primary">${icon('check',16)} Save profile</button></div>
      </form>
      <section class="identity-panel profile-ai" aria-labelledby="profile-ai-title">
        <div class="identity-kicker">${icon('spark',16)} TRAVEL ASSISTANT</div>
        <h3 id="profile-ai-title">AI connection</h3>
        <span class="identity-badge">${profileApiKey?`${escape(providerLabel[profileProvider])} key is set for this page`:'No provider key set'}</span>
        <p class="identity-note">Your key stays in this page until you clear it or reload. It is sent to this server with AI requests. Use HTTPS on remote servers.</p>
        <form id="profile-key-form">
          <div class="form-grid">
            <label>Provider<select name="provider">${Object.entries(providerLabel).map(([value,label])=>`<option value="${value}" ${profileProvider===value?'selected':''}>${label}</option>`).join('')}</select></label>
            <label>Model <span class="optional">Optional</span><input name="model" maxlength="100" value="${escape(profileModel)}" placeholder="Provider default"></label>
            <label>${profileApiKey?'Replace key':'API key'}<input type="password" name="apiKey" autocomplete="off" spellcheck="false" maxlength="256" placeholder="Provider API key" required></label>
          </div>
          <div class="key-error form-error" aria-live="polite"></div>
          <div class="modal-actions"><button type="submit" class="button button-primary">Save key &amp; enable AI</button>${profileApiKey?'<button type="button" class="button button-outline" data-action="clear-profile-key">Clear key</button>':''}</div>
        </form>
        <p class="identity-note">When AI is enabled, the selected provider receives your questions, recent chat, a reduced trip summary, and any preferences you submit for AI ideas.</p>
      </section>
    </div>`, {variant:'identity-modal profile-dialog'});
}
function saveProfile(data) {
  const next={name:String(data.get('name')||'').trim(),homeCity:String(data.get('homeCity')||'').trim(),timeZone:String(data.get('timeZone')||'').trim(),interests:[...new Set(data.getAll('interests'))],aiPreferences:String(data.get('aiPreferences')||'').trim()};
  if(!next.name || next.name.length>80 || next.homeCity.length>80 || next.timeZone.length>100 || !validTimeZone(next.timeZone) || next.aiPreferences.length>500 || next.interests.some(value=>!PROFILE_INTERESTS.includes(value))){$('.profile-error').textContent='Enter a name and a valid timezone, and check the field lengths.';return;}
  if(profileProblem){$('.profile-error').textContent=profileProblem;return;}
  try {
    if(localStorage.getItem(PROFILE_KEY)!==profileRaw){$('.profile-error').textContent='Profile changed in another tab. Reload before saving.';return;}
    const raw=JSON.stringify(next);localStorage.setItem(PROFILE_KEY,raw);profileRaw=raw;profile=next;
  } catch { $('.profile-error').textContent='Profile could not be saved on this device.';return; }
  render();showProfile();$('.profile-error').textContent='Profile saved.';
}
function setProfileKey(data) {
  const key=String(data.get('apiKey')||'').trim(), provider=String(data.get('provider')||'openai'), model=String(data.get('model')||'').trim();
  if(!['openai','anthropic','gemini'].includes(provider) || !/^[!-~]{16,256}$/.test(key) || (provider==='openai' && !/^sk-[A-Za-z0-9_-]{16,253}$/.test(key)) || (model && !/^[A-Za-z0-9._:-]{1,100}$/.test(model))){$('.key-error').textContent='Enter a valid provider key and model name.';return;}
  profileProvider=provider;profileModel=model;
  pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;
  profileApiKey=key;profileKeyFromAccount=false;aiAccessCode='';aiUseProfile=true;$('#modal-root').innerHTML='';updateAssistant();startAutoDraftAfterAISetup();
}

function manageStays() {
  const count=daysBetween(trip.start,trip.end);
  modal('Nightly stays', `<p class="modal-subtitle">Each night uses your default accommodation unless you set a different place or price. Edit the default in trip details.</p><div class="trip-list">${Array.from({length:Math.max(0,count-1)},(_,day)=>{const stay=stayForNight(trip,day),custom=(trip.stays||[]).some(item=>item.date===stay.date);return `<div class="trip-list-item"><div><strong>${escape(fmtDate(stay.date,{month:'short',day:'numeric'}))} · ${escape(stay.name)}</strong><small>${escape(stay.area)} · ${money(stay.cost)} / night${custom?' · Custom':' · Default'}</small></div><button class="button button-outline" data-stay-edit="${day}">Edit</button></div>`;}).join('') || '<p class="modal-subtitle">This trip has no overnight stays.</p>'}</div><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>`);
}
function stayForm(day) {
  const stay=stayForNight(trip,day);if(!stay)return;
  const custom=(trip.stays||[]).some(item=>item.date===stay.date);
  modal('Edit nightly stay', `<p class="modal-subtitle">Accommodation for the night of ${escape(fmtDate(stay.date,{month:'long',day:'numeric',year:'numeric'}))}.</p><form id="stay-form"><input type="hidden" name="date" value="${stay.date}"><div class="form-grid"><label class="wide">Place<input name="name" maxlength="80" required value="${escape(stay.name)}"></label><label>Area<input name="area" maxlength="80" required value="${escape(stay.area)}"></label><label>Nightly cost ($)<input type="number" name="cost" min="0" max="100000000" step="0.01" required value="${stay.cost}"></label></div><div class="form-error" aria-live="polite"></div><div class="modal-actions">${custom?`<button type="button" class="button button-outline" data-stay-reset="${day}">Use default</button>`:''}<button type="button" class="button button-outline" data-action="manage-stays">Back</button><button class="button button-primary">Save night</button></div></form>`);
}
function changeStay(data, reset=false) {
  const date=String(data.get('date')||''),name=String(data.get('name')||'').trim(),area=String(data.get('area')||'').trim(),raw=String(data.get('cost')||''),cost=Number(raw);
  if(date<trip.start || date>=trip.end || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10)!==date || (!reset && (!name || name.length>80 || !area || area.length>80 || !raw || !Number.isFinite(cost) || cost<0 || cost>100000000))){$('.form-error').textContent='Enter a valid place, area, and nightly cost.';return;}
  trip.stays=(trip.stays||[]).filter(item=>item.date!==date);
  if(!reset)trip.stays.push({date,name,area,cost});
  const previous=structuredClone(trip.activities),report=planItinerary(trip);trip.activities=[...report.suggestions,...trip.activities.filter(a=>a.custom)];save();latestRebuildReport={...report,constraints:itineraryConstraintReport(trip)};undoActivities=previous;render();manageStays();
}

function resetTripSession() {
  discardDashboardDrafts=true;undoRemoval=null;bookingDayFilter='all';expenseDayFilter='all';
  pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;
  pendingPlanTripSetup=false;pendingPlanReviewClosed=false;
  pendingImport=null;pendingRebuild=null;pendingAutomation=null;importSequence++;messages=[];assistantPromptsOpen=true;aiAccessCode='';aiUseProfile=false;autoDraftAfterAISetup=false;pendingTripRoute=null;selectedDay=0;latestRebuildReport=null;undoActivities=null;clearWeatherState();
}
function tripList() {
  if(!hasTrip)return [];
  return [{id:workspace?.activeId || 'current',trip,active:true},...(workspace?.others || []).map(entry=>({...entry,active:false}))];
}
let modalActionEventsBound=false;
function startAutoDraftAfterAISetup() {
  if(!autoDraftAfterAISetup || !aiEnabled())return;
  autoDraftAfterAISetup=false;
  void generateIdeas(profile.aiPreferences,'',{replacePlan:true,tripSetup:true});
}
function handleModalActionClick(e) {
  const checkbox=e.target.closest('[data-trip-multi-select]');
  if(checkbox) {
    const id=checkbox.dataset.tripMultiSelect;
    if(selectedTripIds.has(id))selectedTripIds.delete(id);else selectedTripIds.add(id);
    manageTrips({focusTripId:id});
    return;
  }
  const action=e.target.closest('[data-action]')?.dataset.action;
  if(action==='setup-ai-trip-draft'){autoDraftAfterAISetup=true;enableAI();return;}
  if(action==='use-profile-key' && autoDraftAfterAISetup){setTimeout(startAutoDraftAfterAISetup,0);return;}
  if(action==='keep-starter-plan'){closeModal();return;}
  if(action==='retry-ai-draft'){
    if(!aiEnabled()){autoDraftAfterAISetup=true;enableAI();return;}
    void generateIdeas(profile.aiPreferences,'',{replacePlan:true,tripSetup:Boolean(trip.travelCosts)});return;
  }
  if(action==='back-trip-route'){newTripForm();return;}
  if(action==='start-trip-selection') {
    if(tripList().length<2)return;
    tripSelectionMode=true;selectedTripIds.clear();manageTrips();return;
  }
  if(action==='cancel-trip-selection'){tripSelectionMode=false;selectedTripIds.clear();manageTrips();return;}
  if(action==='delete-selected-trips'){confirmSelectedTripDelete();return;}
  if(action==='cancel-selected-trip-delete'){manageTrips();return;}
  if(e.target.closest('[data-confirm-selected-trip-delete]'))deleteSelectedTrips();
}
function bindModalActionEvents() {
  const root=$('#modal-root');
  if(!modalActionEventsBound && root?.addEventListener) {
    root.addEventListener('click',storageGuard(handleModalActionClick));
    root.addEventListener('submit',storageGuard(e=>{if(e.target.id==='ai-form')setTimeout(startAutoDraftAfterAISetup,0);}));
    modalActionEventsBound=true;
  }
}
function manageTrips({focusTripId=null}={}) {
  bindModalActionEvents();
  const trips=tripList();
  const selectedCount=trips.filter(entry=>selectedTripIds.has(entry.id)).length;
  const rows=trips.map(entry=>`<div class="trip-list-item"><div><strong>${escape(entry.trip.destination || 'Untitled trip')}</strong><small>${escape(entry.trip.start)} – ${escape(entry.trip.end)}${entry.active?' · Current':''}</small></div>${tripSelectionMode?`<input class="trip-selection-checkbox" type="checkbox" data-trip-multi-select="${escape(entry.id)}" aria-label="Select ${escape(entry.trip.destination || 'trip')}" ${selectedTripIds.has(entry.id)?'checked':''}>`:entry.active?'<span class="trip-current">Current</span>':`<button class="button button-outline" data-trip-select="${escape(entry.id)}">Open</button>`}${!tripSelectionMode?`<button class="trip-delete" type="button" data-trip-delete="${escape(entry.id)}" aria-label="Delete ${escape(entry.trip.destination || 'trip')}" title="Delete trip">${icon('close',15)}</button>`:''}</div>`).join('');
  const actions=tripSelectionMode
    ? `<div class="modal-actions trip-selection-actions"><button class="button button-outline" data-action="cancel-trip-selection">Cancel</button><button class="button button-outline" disabled title="Summary is not available yet">Summary</button><button class="button button-primary" data-action="delete-selected-trips" ${selectedCount===0?'disabled':''}>Delete trips${selectedCount?` (${selectedCount})`:''}</button></div>`
    : `<div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button><button class="button button-outline trip-select-action" data-action="start-trip-selection" ${trips.length<2?'disabled title="Add another trip to select multiple trips"':''}>${icon('edit',15)} Select multiple trips</button><button class="button button-primary" data-action="new-trip" ${trips.length>=TRIP_LIMIT?'disabled':''}>${icon('plus',16)} New trip</button></div>${trips.length>=TRIP_LIMIT?`<p class="form-error">This device can store up to ${TRIP_LIMIT} trips.</p>`:''}`;
  modal(tripSelectionMode?'Select multiple trips':'My trips', `<p class="modal-subtitle">Trips are stored on this device. Export a backup from each trip to move it elsewhere.</p><div class="trip-list">${rows}</div>${actions}`,{focus:!focusTripId});
  if(focusTripId) [...(document.querySelectorAll?.('[data-trip-multi-select]') || [])].find(input=>input.dataset.tripMultiSelect===focusTripId)?.focus();
}
function newTripForm() {
  const boarding=pendingTripRoute?.boarding || profile.homeCity,destination=pendingTripRoute?.destination || '';
  modal('Plan a new trip', `<p class="modal-subtitle">Start with your route. Your current trip stays on this device. Reload any other open TravelPilot tabs first.</p><form id="new-trip-form"><div class="form-grid"><label class="place-suggestion-field">Boarding city<input class="place-name-input" name="boarding" data-location-field="tripBoarding" required maxlength="80" autocomplete="off" aria-autocomplete="list" aria-controls="tripBoarding-suggestions" placeholder="e.g. Toronto, Canada" value="${escape(boarding)}"><input type="hidden" name="boardingSelected" value="${escape(boarding)}"><div class="place-suggestion-results" id="tripBoarding-suggestions" role="listbox" hidden></div></label><label class="place-suggestion-field">Destination<input class="place-name-input" name="destination" data-location-field="tripDestination" required maxlength="80" autocomplete="off" aria-autocomplete="list" aria-controls="tripDestination-suggestions" placeholder="e.g. Kyoto, Japan" value="${escape(destination)}"><input type="hidden" name="destinationSelected" value="${escape(destination)}"><div class="place-suggestion-results" id="tripDestination-suggestions" role="listbox" hidden></div></label><p class="expense-note wide">Include the country name so TravelPilot can show appropriate transport options.</p></div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="manage-trips">Back</button><button class="button button-primary">Continue ${icon('arrow',16)}</button></div></form>`);
}
function sameRouteCountry(boarding,destination) {
  const country=value=>String(value||'').split(',').map(part=>part.trim()).filter(Boolean).pop()?.toLowerCase()||'';
  return Boolean(country(boarding) && country(boarding)===country(destination));
}
function tripModeOptions(boarding,destination) {
  return sameRouteCountry(boarding,destination)?[['flight','Airplane'],['train','Train'],['bus','Bus']]:[['flight','Airplane']];
}
function tripDetailsForm() {
  if(!pendingTripRoute)return;
  const {boarding,destination}=pendingTripRoute,today=localDate(new Date(),Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),modes=tripModeOptions(boarding,destination);
  const options=modes.map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
  modal('Trip details', `<p class="modal-subtitle">${escape(boarding)} → ${escape(destination)}. Add the trip details and choose transport for each direction.</p><form id="new-trip-form"><div class="form-grid"><label>Start date<input type="date" name="start" required value="${today}"></label><label>Days away<input type="number" name="days" min="1" max="31" value="4" required></label><label>Trip budget ($)<input type="number" name="budget" min="0" max="100000000" step="any" value="1500" required></label><label>Travelers<input type="number" name="travelers" min="1" max="20" value="1" required></label><fieldset class="wide transport-choice"><legend>How will you travel?</legend><p class="expense-note">Choose each direction separately. International or unclear country pairs show airplane only.</p><label>Outbound<select name="outboundMode">${options}</select></label><label>Return<select name="returnMode">${options}</select></label></fieldset><label>Outbound cost estimate ($) <span class="optional">optional</span><input type="number" name="outboundCost" min="0" max="100000" step="0.01" placeholder="AI may estimate if left blank"></label><label>Return cost estimate ($) <span class="optional">optional</span><input type="number" name="returnCost" min="0" max="100000" step="0.01" placeholder="AI may estimate if left blank"></label><p class="expense-note wide">Enter a quoted or personal estimate if you know it. AI estimates are not live fares; without an estimate, that leg remains TBD.</p><label class="wide">Trip timezone <span class="optional">optional, blank uses device timezone</span><input name="timeZone" maxlength="100" placeholder="e.g. Asia/Tokyo" value="${escape(profile.timeZone)}"></label><fieldset class="wide"><legend>Interests</legend><div class="check-options">${PROFILE_INTERESTS.map(v=>`<label><input type="checkbox" name="interests" value="${v}" ${profile.interests.includes(v)?'checked':''}> ${v}</label>`).join('')}</div></fieldset></div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="back-trip-route">Back</button><button class="button button-primary">Build my trip ${icon('arrow',16)}</button></div></form>`);
}
function createTrip(data) {
  if(data.get('days')!==null)return finishNewTrip(data);
  if(tripList().length>=TRIP_LIMIT){$('.form-error').textContent='The trip limit has been reached.';return;}
  const boarding=String(data.get('boardingSelected')||data.get('boarding')||data.get('origin')||data.get('boardingCity')||profile.homeCity||'').trim(),destination=String(data.get('destinationSelected')||data.get('destination')||'').trim();
  if(!boarding || boarding.length>80 || !destination || destination.length>80){const error=$('.form-error');if(error)error.textContent='Enter a boarding city and destination.';return;}
  pendingTripRoute={boarding,destination};tripDetailsForm();
}
function finishNewTrip(data) {
  if(!pendingTripRoute){newTripForm();return;}
  if(tripList().length>=TRIP_LIMIT){$('.form-error').textContent='The trip limit has been reached.';return;}
  const {boarding,destination}=pendingTripRoute,start=String(data.get('start')||''),days=Number(data.get('days')),end=validCalendarDate(start)&&Number.isInteger(days)&&days>=1&&days<=31?dateAt(start,days-1):'',budgetValue=data.get('budget'),budget=Number(budgetValue),travelers=Number(data.get('travelers')),timeZone=String(data.get('timeZone')||'').trim(),outboundMode=String(data.get('outboundMode')||''),returnMode=String(data.get('returnMode')||''),modes=tripModeOptions(boarding,destination).map(([mode])=>mode),readCost=name=>{const value=data.get(name);if(value===null || String(value).trim()==='')return null;const amount=Number(value);return Number.isFinite(amount)&&amount>=0&&amount<=100000?amount:NaN;},outboundCost=readCost('outboundCost'),returnCost=readCost('returnCost');
  if(!validCalendarDate(start) || !validCalendarDate(end) || !Number.isInteger(days) || days<1 || days>31 || budgetValue===null || String(budgetValue).trim()==='' || !Number.isFinite(budget) || budget<0 || budget>100000000 || !Number.isInteger(travelers) || travelers<1 || travelers>20 || !validTimeZone(timeZone) || !modes.includes(outboundMode) || !modes.includes(returnMode) || Number.isNaN(outboundCost) || Number.isNaN(returnCost)){const error=$('.form-error');if(error)error.textContent='Enter valid trip details and transport estimates up to $100,000 per leg.';return;}
  const interests=data.getAll('interests').filter(value=>['Culture','Food & drink','Sightseeing','Experience'].includes(value));
  const modeName=mode=>({flight:'Airplane',train:'Train',bus:'Bus'}[mode]||'Airplane');
  const travelCosts={outbound:{mode:outboundMode,costUSD:outboundCost},return:{mode:returnMode,costUSD:returnCost}};
  const knownCosts=[outboundCost,returnCost].filter(value=>value!==null);
  const next={boarding,destination,start,end,budget,travelers,timeZone,interests,hotel:'Not added yet',hotelArea:'Not set',hotelCost:0,transport:`${modeName(outboundMode)} outbound · ${modeName(returnMode)} return`,transportCost:knownCosts.reduce((sum,value)=>sum+value,0),transportUnknown:2-knownCosts.length,travelCosts,travelerDetails:[],activities:[],excluded:[],packing:[],expenses:[],bookings:[],weatherLocation:null};
  next.activities=buildItinerary(next);
  const nextWorkspace=hasTrip?{version:1,activeId:`trip-${crypto.randomUUID()}`,others:[...(workspace?.others || []),{id:workspace?.activeId || 'current',trip:structuredClone(trip)}]}:null;
  const autoDraft=aiEnabled()||Boolean(profileApiKey),autoDraftAccessCode=aiAccessCode,autoDraftUsesProfile=Boolean(profileApiKey)||aiUseProfile;
  persistTrip(next,nextWorkspace);hasTrip=true;resetTripSession();
  pendingTripRoute=null;
  if(autoDraft){aiAccessCode=autoDraftUsesProfile?'':autoDraftAccessCode;aiUseProfile=autoDraftUsesProfile;}
  $('#modal-root').innerHTML='';render();
  if(autoDraft)void generateIdeas(profile.aiPreferences,'',{replacePlan:true,tripSetup:true});
  else {
    autoDraftAfterAISetup=true;enableAI();
  }
}
function switchTrip(id) {
  const entry=workspace?.others.find(item=>item.id===id);if(!entry)return;
  const nextWorkspace={...workspace,activeId:entry.id,others:[...workspace.others.filter(item=>item.id!==id),{id:workspace.activeId,trip:structuredClone(trip)}]};
  persistTrip(normalizeTrip(structuredClone(entry.trip)),nextWorkspace);hasTrip=true;resetTripSession();$('#modal-root').innerHTML='';render();
}
let tripDeleteToastTimer=null;
function showTripDeleteToast(message) {
  if(typeof document==='undefined' || !document.createElement)return;
  document.querySelector('#trip-delete-toast')?.remove();
  if(tripDeleteToastTimer)clearTimeout(tripDeleteToastTimer);
  const toast=document.createElement('div');
  toast.id='trip-delete-toast';
  toast.className='trip-delete-toast';
  toast.setAttribute('role','status');
  toast.setAttribute('aria-live','polite');
  toast.innerHTML=`<div class="trip-delete-toast-row"><span>${icon('check',18)}</span><div><strong>${escape(message)}</strong><small>Trip deleted</small></div><button type="button" aria-label="Dismiss notification">${icon('close',16)}</button></div><div class="trip-delete-toast-progress"><span></span></div>`;
  toast.querySelector('button')?.addEventListener('click',()=>toast.remove());
  (document.body || document.querySelector('body'))?.append(toast);
  tripDeleteToastTimer=setTimeout(()=>toast.remove(),5000);
}
function confirmTripDelete(id) {
  const entry=tripList().find(item=>item.id===id);if(!entry)return;
  modal('Delete trip?', `<p class="modal-subtitle">Delete ${escape(entry.trip.destination || 'this trip')} and its saved itinerary, bookings, and expenses from this device? Export a backup first if you want a copy.</p><div class="modal-actions"><button class="button button-outline" data-action="manage-trips">Cancel</button><button class="button button-primary" data-confirm-trip-delete="${escape(id)}">Delete trip</button></div>`);
}
function deleteTrip(id) {
  const entry=tripList().find(item=>item.id===id);
  const destination=entry?.trip.destination || 'Trip';
  if(tripList().length===1){
    if(typeof localStorage.removeItem==='function')localStorage.removeItem(TRIP_STORAGE_KEY);
    else localStorage.setItem(TRIP_STORAGE_KEY,null);
    savedRaw=null;workspace=null;trip=structuredClone(defaultTrip);trip.activities=buildItinerary(trip);hasTrip=false;lastGoodTrip=structuredClone(trip);lastGoodWorkspace=null;
    resetTripSession();$('#modal-root').innerHTML='';render();showTripDeleteToast(destination);return;
  }
  if(!workspace || tripList().length<2)return;
  if(id===workspace.activeId){const next=workspace.others[0];const nextWorkspace={...workspace,activeId:next.id,others:workspace.others.slice(1)};persistTrip(normalizeTrip(structuredClone(next.trip)),nextWorkspace);resetTripSession();$('#modal-root').innerHTML='';render();showTripDeleteToast(destination);return;}
  if(!workspace.others.some(item=>item.id===id))return;
  persistTrip(trip,{...workspace,others:workspace.others.filter(item=>item.id!==id)});manageTrips();showTripDeleteToast(destination);
}
function confirmSelectedTripDelete() {
  const count=tripList().filter(entry=>selectedTripIds.has(entry.id)).length;
  if(!workspace || count===0)return;
  modal('Delete selected trips?', `<p class="modal-subtitle">Delete ${count} selected trip${count===1?'':'s'} and all saved itineraries, bookings, and expenses from this device? This cannot be undone. Export backups first if you want to keep copies.</p><div class="modal-actions"><button class="button button-outline" data-action="cancel-selected-trip-delete">Cancel</button><button class="button button-primary" data-confirm-selected-trip-delete>Delete trips</button></div>`);
}
function deleteSelectedTrips() {
  const trips=tripList(), selected=new Set(trips.filter(entry=>selectedTripIds.has(entry.id)).map(entry=>entry.id));
  const remaining=trips.filter(entry=>!selected.has(entry.id));
  if(!workspace || !selected.size)return;
  selectedTripIds.clear();tripSelectionMode=false;
  if(!remaining.length){
    if(typeof localStorage.removeItem==='function')localStorage.removeItem(TRIP_STORAGE_KEY);
    else localStorage.setItem(TRIP_STORAGE_KEY,null);
    savedRaw=null;workspace=null;trip=structuredClone(defaultTrip);trip.activities=buildItinerary(trip);hasTrip=false;lastGoodTrip=structuredClone(trip);lastGoodWorkspace=null;
    resetTripSession();$('#modal-root').innerHTML='';modalOpener=null;modalOpenerIdentity=null;render();showTripDeleteToast(selected.size===1?'Trip deleted':`${selected.size} trips deleted`);return;
  }
  const current=remaining.find(entry=>entry.active);
  if(current) {
    persistTrip(trip,{...workspace,others:workspace.others.filter(entry=>!selected.has(entry.id))});
    manageTrips();
    return;
  }
  const next=remaining[0];
  const nextWorkspace={...workspace,activeId:next.id,others:remaining.slice(1).map(entry=>({id:entry.id,trip:structuredClone(entry.trip)}))};
  persistTrip(normalizeTrip(structuredClone(next.trip)),nextWorkspace);
  resetTripSession();
  $('#modal-root').innerHTML='';
  modalOpener=null;modalOpenerIdentity=null;
  render();
}

function disruptionForm() {
  const kindLabels={cancellation:'Cancellation',delay:'Delay',closure:'Venue closure',availability:'Unavailable activity',schedule_change:'Schedule change',weather:'Weather',price_change:'Price change',booking_mismatch:'Booking mismatch',other:'Other'};
  const affected=[
    '<option value="">General trip disruption</option>',
    ...trip.activities.map(item=>`<option value="activity:${escape(item.key)}">Activity · Day ${item.day+1} · ${escape(item.time)} · ${escape(item.name)}</option>`),
    ...trip.bookings.map(item=>`<option value="booking:${escape(item.key)}">Booking · Day ${item.day+1} · ${escape(item.name)}</option>`),
  ].join('');
  modal('Report a trip disruption', `<p class="modal-subtitle">Record information you received from a traveler or provider. This saves a local report; it does not contact a provider or change the itinerary.</p><form id="disruption-form"><div class="form-grid"><label>Type<select name="kind">${DISRUPTION_KINDS.map(kind=>`<option value="${kind}" ${kind==='other'?'selected':''}>${kindLabels[kind]||kind}</option>`).join('')}</select></label><label>Severity<select name="severity">${DISRUPTION_SEVERITIES.map(value=>`<option value="${value}" ${value==='warning'?'selected':''}>${value[0].toUpperCase()+value.slice(1)}</option>`).join('')}</select></label><label class="wide">Affected booking or activity<select name="affected">${affected}</select></label><label>Trip day<select name="day">${Array.from({length:daysBetween(trip.start,trip.end)},(_,i)=>`<option value="${i}" ${i===selectedDay?'selected':''}>Day ${i+1} · ${fmtDate(dateAt(trip.start,i),{month:'short',day:'numeric'})}</option>`).join('')}</select></label><label>Delay (minutes) <span class="optional">required for delays</span><input type="number" name="delayMinutes" min="1" max="720" step="1" placeholder="e.g. 30"></label><label class="wide">What happened?<input name="title" required maxlength="200" placeholder="e.g. Museum closed today"></label><label class="wide">Details <span class="optional">optional</span><textarea name="detail" maxlength="1000" rows="3" placeholder="Add the source or any useful context"></textarea></label></div><p class="expense-note">A cancellation report updates a selected booking’s local status only. It never sends a cancellation request.</p><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button type="submit" class="button button-primary">Save report &amp; review impact</button></div></form>`);
}

function saveDisruption(data) {
  const kind=String(data.get('kind')||''),severity=String(data.get('severity')||''),title=String(data.get('title')||'').trim(),detail=String(data.get('detail')||'').trim(),affected=String(data.get('affected')||''),day=Number(data.get('day')),delayText=String(data.get('delayMinutes')||'').trim(),delayMinutes=delayText===''?null:Number(delayText);
  if(!DISRUPTION_KINDS.includes(kind)||!DISRUPTION_SEVERITIES.includes(severity)||!title||title.length>200||detail.length>1000||!Number.isInteger(day)||day<0||day>=daysBetween(trip.start,trip.end)||(kind==='delay'&&(!Number.isInteger(delayMinutes)||delayMinutes<1||delayMinutes>720))){
    $('.form-error').textContent=kind==='delay'?'Enter a valid disruption, trip day, and delay from 1 to 720 minutes.':'Enter a valid disruption title and trip day.';
    return;
  }
  const separator=affected.indexOf(':'),targetType=separator<0?'':affected.slice(0,separator),targetKey=separator<0?'':affected.slice(separator+1);
  const booking=targetType==='booking'?trip.bookings.find(item=>item.key===targetKey):null;
  const activity=targetType==='activity'?trip.activities.find(item=>item.key===targetKey):null;
  if(affected&&!(booking||activity)){$('.form-error').textContent='That booking or activity is no longer in the trip.';return;}
  const eventDay=booking?.day??activity?.day??day;
  const disruption=createDisruption({
    key:`disruption-${crypto.randomUUID()}`,kind,severity,source:'manual',
    bookingKey:booking?.key||'',activityKey:activity?.key||booking?.activityKey||'',
    day:eventDay,title,detail,
    next:kind==='delay'?{delayMinutes}:null,
  });
  const bookings=booking&&kind==='cancellation'?trip.bookings.map(item=>item.key===booking.key?{...item,status:'cancelled'}:item):trip.bookings;
  const next={...trip,bookings,disruptions:[...(trip.disruptions||[]),disruption]};
  persistTrip(next);trip=next;render();disruptionImpactModal(disruption.key);
}

function bookingForm(booking=null) {
  const edit=Boolean(booking), linked=booking?.activityKey || '', missing=linked && !trip.activities.some(a=>a.key===linked);
  modal(edit?'Edit booking':'Add booking', `<p class="modal-subtitle">Keep reservation details and provider state in one place. Linking an activity keeps it in place during rebuilds. Provider data shown here must be refreshed or entered manually.</p><form id="booking-form"><input type="hidden" name="key" value="${escape(booking?.key || '')}"><div class="form-grid"><label class="wide">Booking name<input name="name" maxlength="80" required placeholder="e.g. Train to Lisbon" value="${escape(booking?.name || '')}"></label><label>Type<select name="kind">${[['transport','Transport'],['stay','Stay'],['activity','Activity'],['other','Other']].map(([value,label])=>`<option value="${value}" ${value===(booking?.kind || 'transport')?'selected':''}>${label}</option>`).join('')}</select></label><label>Status<select name="status">${[['pending','Pending'],['confirmed','Confirmed'],['cancelled','Cancelled'],['resolved','Cancellation resolved']].map(([value,label])=>`<option value="${value}" ${value===(booking?.status || 'pending')?'selected':''}>${label}</option>`).join('')}</select></label><label>Provider<select name="provider">${[['manual','Manual / no provider'],['airline','Airline'],['rail','Rail'],['hotel','Hotel'],['activity','Activity provider'],['booking_platform','Booking platform'],['other','Other']].map(([value,label])=>`<option value="${value}" ${value===(booking?.provider || 'manual')?'selected':''}>${label}</option>`).join('')}</select></label><label>Trip day<select name="day">${Array.from({length:daysBetween(trip.start,trip.end)},(_,i)=>`<option value="${i}" ${i=== (booking?.day ?? selectedDay)?'selected':''}>Day ${i+1} · ${fmtDate(dateAt(trip.start,i),{month:'short',day:'numeric'})}</option>`).join('')}</select></label><label>Time <span class="optional">optional</span><input type="time" name="time" value="${escape(booking?.time || '')}"></label><label class="wide">Confirmation / external booking ID <span class="optional">optional</span><input name="reference" maxlength="100" value="${escape(booking?.reference || '')}"><input type="hidden" name="externalId" value="${escape(booking?.externalId || booking?.reference || '')}"></label><label>Confirmed price <span class="optional">USD, optional</span><input type="number" name="price" min="0" max="100000000" step="any" value="${booking?.price?.amount==null?'':escape(String(booking.price.amount))}"></label><label class="wide">Cancellation policy <span class="optional">optional</span><textarea name="cancellationPolicy" maxlength="1000" rows="2">${escape(booking?.cancellationPolicy || '')}</textarea></label><label class="wide">Link to activity <span class="optional">optional</span><select name="activityKey"><option value="">No linked activity</option>${missing?`<option value="${escape(linked)}" selected>Previously linked activity (no longer planned)</option>`:''}${trip.activities.map(a=>`<option value="${escape(a.key)}" ${a.key===linked?'selected':''}>Day ${a.day+1} · ${escape(a.name)}</option>`).join('')}</select></label><label class="wide">Notes <span class="optional">optional</span><textarea name="notes" maxlength="500" rows="3">${escape(booking?.notes || '')}</textarea></label></div><div class="form-error" aria-live="polite"></div><div class="modal-actions">${edit?`<button type="button" class="button button-outline" data-booking-remove="${escape(booking.key)}">Remove booking</button>`:''}<button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">Save booking ${icon('arrow',16)}</button></div></form>`);
}

function accountForm(mode='login') {
  if(accountEmail) {
    modal('Your account', `
      <div class="identity-panel account-session">
        <span class="identity-badge">Signed in</span>
        <strong>${escape(accountEmail)}</strong>
        <p class="modal-subtitle">Your photo provider key is held for this session. ${phpMode?'Use cloud storage to save or restore your trips and profile.':'Trips and profile stay on this device.'}</p>
        <div class="modal-actions">${phpMode?'<button class="button button-primary" data-action="cloud-save">Save to cloud</button><button class="button button-outline" data-action="cloud-load">Load from cloud</button>':''}<button class="button button-outline" data-action="sign-out">Sign out</button></div>
      </div>`, {variant:'identity-modal'});
    return;
  }
  const signup=mode==='signup', email=$('#account-form [name=email]')?.value || '';
  modal(signup?'Create an account':'Welcome back', `
    <div class="account-layout">
      <aside class="account-boarding">
        <div class="identity-kicker">${icon('plane',18)} TRAVELPILOT</div>
        <svg class="boarding-route" viewBox="0 0 240 140" aria-hidden="true" fill="none">
          <path class="boarding-grid" d="M20 0v140M70 0v140M120 0v140M170 0v140M220 0v140M0 20h240M0 70h240M0 120h240"/>
          <path class="boarding-path" d="M20 109C67 109 67 37 120 37S148 97 183 97s27-48 37-66"/>
          <circle cx="20" cy="109" r="5"/><circle cx="120" cy="37" r="5"/><circle cx="220" cy="31" r="7"/>
        </svg>
        <p class="boarding-title">Every trip starts somewhere.</p>
        <p>Connect a photo provider to bring your destination to life. Your trip plans and traveller profile stay on this device unless you save them to the cloud, where available.</p>
      </aside>
      <form id="account-form">
        <div class="account-switch" role="group" aria-label="Account mode">
          <button type="button" data-action="login" aria-current="${signup?'false':'true'}">Log in</button>
          <button type="button" data-action="signup" aria-current="${signup?'true':'false'}">Sign up</button>
        </div>
        <input type="hidden" name="mode" value="${signup?'signup':'login'}">
        <div class="form-grid account-credentials">
          <label>Email address<input type="email" name="email" maxlength="254" autocomplete="email" placeholder="you@example.com" value="${escape(email)}" required></label>
          <label>Password<input type="password" name="password" minlength="8" maxlength="256" autocomplete="${signup?'new-password':'current-password'}" ${signup?'aria-describedby="account-password-hint"':''} required>${signup?`<small class="timezone-help" id="account-password-hint">At least 8 characters${phpMode?', up to 72 bytes':''}.</small>`:''}</label>
        </div>
        <fieldset class="account-provider">
          <legend>${icon('map',16)} Destination photos</legend>
          <div class="form-grid">
            <label>Provider<select name="provider"><option value="openai">OpenAI</option><option value="anthropic">Claude (Anthropic)</option><option value="gemini">Gemini</option><option value="unsplash">Unsplash</option></select></label>
            <label>Provider API key<input type="password" name="apiKey" maxlength="256" autocomplete="off" spellcheck="false" required></label>
          </div>
          <p class="identity-note">Your key is kept for this session. AI providers look up photos from Wikimedia and may charge for requests. Check the destination in the photo credit. Use HTTPS on remote servers.</p>
          <p class="identity-note">When you enter an AI provider key here, you can also use it in your profile until you sign out or reload.</p>
        </fieldset>
        <div class="form-error" role="alert"></div>
        <div class="modal-actions"><button type="submit" class="button button-primary">${signup?'Create account':'Log in'} ${icon('arrow',16)}</button></div>
      </form>
    </div>`, {variant:'identity-modal account-dialog', initialFocus:'#account-form [name=email]'});
}
async function submitAccount(data,form) {
  const mode=data.get('mode')==='signup'?'signup':'login', button=form.querySelector('button[type=submit], button:not([type])');
  if(button)button.disabled=true;
  try {
    const response=await fetch(apiUrl(`/api/account/${mode}`),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:data.get('email'),password:data.get('password'),provider:data.get('provider'),apiKey:data.get('apiKey')})});
    const result=await response.json();
    if(!response.ok)throw new Error(({invalid_input:`Enter a valid email, a password of at least 8 characters${phpMode?' (maximum 72 bytes)':''}, and a valid key for the selected provider.`,account_exists:'An account with this email already exists. Log in instead.',invalid_credentials:'Incorrect email or password.',rate_limited:'Too many attempts. Try again in a minute.'})[result.error] || 'Could not sign in. Please try again.');
    const provider=String(data.get('provider')||'');
    if(['openai','anthropic','gemini'].includes(provider)) {
      if(aiUseProfile){pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;aiUseProfile=false;}
      profileProvider=provider;profileModel='';profileApiKey=String(data.get('apiKey')||'').trim();profileKeyFromAccount=true;
    }
    accountSequence++;updateHeroImage.reset();accountEmail=result.email;$('#modal-root').innerHTML='';render();
  } catch(error) {const errorNode=form.querySelector('.form-error');if(errorNode)errorNode.textContent=error.message || 'Could not connect to the server.';}
  finally {if(button)button.disabled=false;}
}
async function signOut() {
  try {const response=await fetch(apiUrl('/api/account/logout'),{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!response.ok)throw Error();if(profileKeyFromAccount){profileApiKey='';profileKeyFromAccount=false;if(aiUseProfile){aiUseProfile=false;pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;}}accountSequence++;updateHeroImage.reset();accountEmail=null;$('#modal-root').innerHTML='';render();}
  catch {const node=$('#modal-root .modal-subtitle');if(node)node.textContent='Could not sign out. Please try again.';}
}
let pendingCloud=null;
async function prepareCloud(action) {
  if(!phpMode || !accountEmail)return;
  const sequence=accountSequence, beforeTrip=savedRaw, beforeProfile=profileRaw;
  modal('Cloud storage', '<p class="modal-subtitle">Checking cloud data…</p>');
  try {
    const response=await fetch(apiUrl('/api/workspace'));if(!response.ok)throw Error('Could not read cloud data. Please try again.');
    const data=await response.json();if(sequence!==accountSequence)return;
    if(!Number.isSafeInteger(data.revision) || data.revision<0)throw Error('Cloud data could not be read.');
    if(action==='load' && !data.revision)throw Error('There is no saved cloud data for this account.');
    pendingCloud={action,data,sequence,beforeTrip,beforeProfile};
    const audit=Array.isArray(data.audit)?data.audit.slice(0,5).map(item=>`<li>${escape(item.action)} · revision ${Number(item.revision)||0}${item.createdAt?` · ${escape(item.createdAt)}`:''}</li>`).join(''):'';
    modal(action==='save'?'Save to cloud?':'Load from cloud?', `<p class="modal-subtitle">${action==='save'?'Save this device’s trips and profile to your account. This replaces the previous cloud copy.':'Replace this device’s trips and profile with the saved cloud copy. Export a backup first if needed.'}</p>${audit?`<details><summary>Recent sync activity</summary><ul>${audit}</ul></details>`:''}<div class="form-error" role="alert"></div><div class="modal-actions"><button class="button button-outline" data-action="account">Cancel</button><button class="button button-primary" data-action="cloud-confirm">${action==='save'?'Save':'Load'}</button></div>`);
  } catch(error) {modal('Cloud storage', `<p class="modal-subtitle">${escape(error.message || 'Cloud storage is unavailable.')}</p><div class="modal-actions"><button class="button button-outline" data-action="account">Back</button></div>`);}
}
async function confirmCloud() {
  const pending=pendingCloud;if(!pending || pending.sequence!==accountSequence)return;
  try {
    if(localStorage.getItem(TRIP_STORAGE_KEY)!==pending.beforeTrip || localStorage.getItem(PROFILE_KEY)!==pending.beforeProfile || savedRaw!==pending.beforeTrip || profileRaw!==pending.beforeProfile)throw Error('Data changed on this device. Open cloud storage again.');
    if(pending.action==='save') {
      const response=await fetch(apiUrl('/api/workspace'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:pending.data.revision,trip:encodeTripStorage(trip,workspace),profile:profileRaw})});
      if(response.status===409)throw Error('Cloud data changed elsewhere. Open cloud storage again.');
      if(!response.ok)throw Error('Could not save to the cloud.');
      pendingCloud=null;modal('Cloud storage','<p class="modal-subtitle">Trips and profile saved to your account.</p><div class="modal-actions"><button class="button button-outline" data-action="account">Close</button></div>');return;
    }
    const restored=decodeTripStorage(pending.data.trip);
    if(!restored.trip)throw Error('Cloud trip data could not be read.');
    let restoredProfile=structuredClone(defaultProfile);
    if(pending.data.profile!==null) {
      restoredProfile=JSON.parse(pending.data.profile);
      if(!restoredProfile || typeof restoredProfile.name!=='string' || !restoredProfile.name.trim() || restoredProfile.name.length>80 || typeof restoredProfile.homeCity!=='string' || restoredProfile.homeCity.length>80 || typeof restoredProfile.timeZone!=='string' || restoredProfile.timeZone.length>100 || !validTimeZone(restoredProfile.timeZone) || !Array.isArray(restoredProfile.interests) || restoredProfile.interests.some(value=>!PROFILE_INTERESTS.includes(value)) || typeof restoredProfile.aiPreferences!=='string' || restoredProfile.aiPreferences.length>500)throw Error('Cloud profile could not be read.');
    }
    try {localStorage.setItem(TRIP_STORAGE_KEY,pending.data.trip);if(pending.data.profile===null)localStorage.removeItem(PROFILE_KEY);else localStorage.setItem(PROFILE_KEY,pending.data.profile);}
    catch(error){try{if(pending.beforeTrip===null)localStorage.removeItem(TRIP_STORAGE_KEY);else localStorage.setItem(TRIP_STORAGE_KEY,pending.beforeTrip);if(pending.beforeProfile===null)localStorage.removeItem(PROFILE_KEY);else localStorage.setItem(PROFILE_KEY,pending.beforeProfile);}catch{}throw Error('Could not restore data on this device.');}
    savedRaw=pending.data.trip;profileRaw=pending.data.profile;trip=normalizeTrip(restored.trip);workspace=restored.workspace;profile=restoredProfile;storageProblem='';profileProblem='';lastGoodTrip=structuredClone(trip);lastGoodWorkspace=workspace?structuredClone(workspace):null;resetTripSession();pendingCloud=null;try{await fetch(apiUrl('/api/workspace/audit'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'load',revision:pending.data.revision})});}catch{}$('#modal-root').innerHTML='';render();
  } catch(error){const node=$('#modal-root .form-error');if(node)node.textContent=error.message || 'Cloud storage is unavailable.';}
}
function providerActionModal(key,action) {
  const booking=trip.bookings.find(item=>item.key===key);
  if(!booking)return;
  pendingProviderAction={bookingKey:key,action};
  const label=action==='cancel'?'cancel this booking':'request a rebooking';
  modal(action==='cancel'?'Confirm cancellation':'Confirm rebooking',`<p class="modal-subtitle">Send a confirmation to the configured provider to ${label}: <strong>${escape(booking.name)}</strong>? This is not a local status-only change.</p>${action==='rebook_confirm'?`<label>Maximum rebooking cost ($)<input id="provider-action-limit" type="number" min="0" max="100000000" step="any" value="${trip.automation?.spendingLimit||0}"></label>`:''}<div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button type="button" class="button button-primary" data-action="confirm-provider-action">${action==='cancel'?'Send cancellation':'Request rebooking'}</button></div>`);
}
async function confirmProviderAction() {
  if(!pendingProviderAction)return;
  const booking=trip.bookings.find(item=>item.key===pendingProviderAction.bookingKey);
  if(!booking)return;
  const limit=Number($('#provider-action-limit')?.value||trip.automation?.spendingLimit||0);
  try {
    const response=await fetch('/api/adapters/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:pendingProviderAction.action,confirmed:true,spendingLimit:limit,booking})});
    const body=await response.json();
    if(!response.ok)throw Error(body.error==='live_actions_unavailable'? 'Live provider actions are not configured on this server.':body.error==='confirmation_required'?'Confirmation is required.':'The provider action could not be sent.');
    pendingProviderAction=null;
    modal('Provider action sent','<p class="modal-subtitle">The provider received the confirmation request. Refresh status after the provider confirms the change; no itinerary activity was changed automatically.</p><div class="modal-actions"><button type="button" class="button button-primary" data-action="close-modal">Done</button></div>');
  } catch(error) {const node=$('#modal-root .form-error');if(node)node.textContent=error.message||'The provider action could not be sent.';}
}
function previewRebuildModal() {
  const report=planItinerary(trip);
  const preview=previewItineraryRebuild(trip,report);
  pendingRebuild={snapshot:JSON.stringify(trip),before:structuredClone(trip.activities),report,preview};
  const {changes,impact}=preview;
  const costDirection=impact.costDelta>0?'increase':impact.costDelta<0?'decrease':'change';
  const costText=impact.costDelta===0?'No estimated cost change':`${money(Math.abs(impact.costDelta))} ${costDirection}`;
  modal('Review rebuilt itinerary', `<p class="modal-subtitle">Review the changes before replacing automatic suggestions. Your fixed activities and bookings stay in place.</p><div class="form-grid"><div><small>ADDED</small><strong>${changes.added.length}</strong></div><div><small>REMOVED</small><strong>${changes.removed.length}</strong></div><div><small>MOVED</small><strong>${changes.moved.length}</strong></div><div><small>ESTIMATED COST</small><strong>${escape(costText)}</strong></div></div><p class="expense-note">${impact.conflictCount} timing conflict${impact.conflictCount===1?'':'s'} · ${impact.openingIssueCount} opening-hour issue${impact.openingIssueCount===1?'':'s'} · ${impact.estimatedTravelMinutes} minutes estimated between-stop travel.</p>${report.unplanned.length?`<div class="conflict"><span>${report.unplanned.length} suggestion${report.unplanned.length===1?'':'s'} could not fit the remaining budget or schedule.</span></div>`:''}<div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button type="button" class="button button-primary" data-action="apply-rebuild">Apply rebuilt itinerary</button></div>`);
}
function applyRebuildTransaction() {
  if(!pendingRebuild||pendingRebuild.snapshot!==JSON.stringify(trip)){pendingRebuild=null;modal('Trip changed','<p class="modal-subtitle">The itinerary changed before the rebuild could be applied. Review and generate it again.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>');return;}
  const result=applyItineraryTransaction(trip,pendingRebuild.preview);
  if(!result.ok){pendingRebuild=null;modal('Trip changed','<p class="modal-subtitle">The itinerary changed during review. The rebuild was not applied.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>');return;}
  persistTrip(result.trip);
  trip=result.trip;undoActivities=pendingRebuild.before;latestRebuildReport={...pendingRebuild.report,constraints:itineraryConstraintReport(trip)};pendingRebuild=null;$('#modal-root').innerHTML='';render();const status=$('#app-announcement');if(status)status.textContent='Rebuilt itinerary applied.';
}
async function refreshConfiguredBookings() {
  for(const booking of [...trip.bookings].filter(item=>item.provider&&item.provider!=='manual')){
    try {
      const response=await fetch('/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking})});
      const body=await response.json();
      if(!response.ok||!body.result?.ok)continue;
      const refreshed=applyBookingRefresh(trip,booking.key,body.result);
      if(!refreshed)continue;
      const bookings=trip.bookings.map(item=>item.key===booking.key?refreshed.booking:item);
      const disruptions=refreshed.disruption?[...(trip.disruptions||[]),refreshed.disruption]:[...(trip.disruptions||[])];
      persistTrip({...trip,bookings,disruptions});
      trip={...trip,bookings,disruptions};
    } catch {}
  }
  render();
}
async function refreshBookingStatus(key) {
  const booking=trip.bookings.find(item=>item.key===key);
  if(!booking)return;
  modal('Refresh booking status','<p class="modal-subtitle">Checking the configured provider adapter…</p>');
  try {
    const response=await fetch('/api/adapters/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'booking',booking})});
    const body=await response.json();
    if(!response.ok)throw Error(body.error==='invalid_booking'?'A valid booking is required.':'The adapter could not refresh this booking.');
    const result=body.result;
    if(!result.ok) {
      modal('Live status unavailable','<p class="modal-subtitle">This provider is not connected yet. No status was changed or invented. Use manual status and provider details until an integration is configured.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button><button class="button button-primary" data-booking-edit="'+escape(key)+'">Edit booking</button></div>');
      return;
    }
    const refreshed=applyBookingRefresh(trip,key,result);
    if(!refreshed)return;
    const nextBookings=trip.bookings.map(item=>item.key===key?refreshed.booking:item);
    const disruptions=refreshed.disruption?[...(trip.disruptions||[]),refreshed.disruption]:[...(trip.disruptions||[])];
    persistTrip({...trip,bookings:nextBookings,disruptions});
    trip={...trip,bookings:nextBookings,disruptions};
    render();
    modal('Booking status refreshed','<p class="modal-subtitle">The manual status was checked and the refresh time was recorded. No live provider status was claimed.</p><div class="modal-actions"><button class="button button-primary" data-action="close-modal">Done</button></div>');
  } catch(error) {
    modal('Refresh unavailable','<p class="modal-subtitle">'+escape(error.message||'The adapter could not refresh this booking.')+'</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>');
  }
}
function closeModal() {
  if(pendingPlan && pendingPlanTripSetup)pendingPlanReviewClosed=true;
  else if(pendingPlan){pendingPlan.abort();pendingPlan=null;}
  pendingRebuild=null;pendingAutomation=null;pendingProviderAction=null;pendingDisruptionTransaction=null;
  pendingProposal=null;const root=$('#modal-root');if(!root.innerHTML)return;root.innerHTML='';
  tripSelectionMode=false;selectedTripIds.clear();autoDraftAfterAISetup=false;
  const visible=node=>node?.isConnected && !node.disabled && !node.closest?.('[inert]') && (!node.getClientRects || node.getClientRects().length) && (typeof getComputedStyle!=='function' || getComputedStyle(node).visibility!=='hidden');
  const fallback=modalOpenerIdentity && [...(document.querySelectorAll?.('[data-action], [data-edit-activity], [data-delay-activity], [data-alternative], [data-expense-edit], [data-booking-edit], [data-disruption-review], [data-disruption-resolve]') || [])].find(node=>node.dataset[modalOpenerIdentity.name]===modalOpenerIdentity.value && visible(node));
  (visible(modalOpener)?modalOpener:fallback)?.focus({preventScroll:true});
  modalOpener=null;modalOpenerIdentity=null;
}
function aiIdeas(targetKey='') {
  const target=targetKey?trip.activities.find(item=>item.key===targetKey):null;
  if(targetKey && !target)return;
  if(!targetKey && pendingProposal) {
    if(pendingProposal.snapshot===JSON.stringify(trip) && pendingProposal.storedSnapshot===localStorage.getItem(TRIP_STORAGE_KEY)){renderIdeasReview();return;}
    pendingProposal=null;
  }
  if(!aiEnabled()){enableAI();return;}
  modal(target?'Find AI alternatives':'AI itinerary ideas', `<p class="modal-subtitle">${target?`Find alternatives for ${escape(target.name)}. Choose one after review. Linked bookings will need your attention.`:'Suggestions are added only after you review them. Existing activities and bookings stay in place.'} ${escape(providerName())} receives your trip summary and preferences.</p><form id="ideas-form"><input type="hidden" name="targetKey" value="${escape(targetKey)}"><div class="form-grid"><label class="wide">${target?'What would you prefer?':'What would you like to add?'} <span class="optional">optional</span><input name="preferences" maxlength="500" placeholder="e.g. Relaxed food and art experiences" value="${escape(profile.aiPreferences)}"></label></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">${target?'Find alternatives':'Generate ideas'} ${icon('spark',16)}</button></div></form>`);
}
function aiFailureMessage(code, fallback) {
  const provider=providerName();
  const settings=aiUseProfile?'Check Profile → AI provider & key.':'Check the server AI configuration.';
  return ({
    ai_not_configured:'AI is not configured on this server. You can enter a personal key in Profile.',
    invalid_access_code:'The AI access code was rejected. Enable AI again.',
    invalid_api_key:'The key format does not match the selected provider. '+settings,
    invalid_model:'The model name is invalid. '+settings,
    rate_limited:'AI is busy. Try again shortly.',
    provider_key_rejected:provider+' rejected the API key. '+settings,
    provider_permission:provider+' denied access. Check your key permissions and model access.',
    provider_model_unavailable:provider+' could not find or access the model. '+settings,
    provider_quota:provider+' reported a quota or billing limit. Check your provider account or try again shortly.',
    provider_request_rejected:provider+' rejected the request. For ideas, choose a model that supports structured JSON output. '+settings,
    provider_truncated:provider+' stopped before finishing. Try a narrower request, such as ideas for one day.',
    provider_invalid_plan:provider+' returned an unusable itinerary. Try a narrower request or a different model.',
  })[code] || fallback;
}
async function generateIdeas(preferences, targetKey='',{replacePlan=false,tripSetup=false}={}) {
  if(pendingPlan || !aiEnabled())return;
  const target=targetKey?trip.activities.find(item=>item.key===targetKey):null;
  if(targetKey && !target)return;
  let snapshot=JSON.stringify(trip), storedSnapshot=localStorage.getItem(TRIP_STORAGE_KEY);
  const request=new AbortController();
  pendingPlan=request;pendingPlanTripSetup=tripSetup;pendingPlanReviewClosed=false;pendingProposal=null;
  const timeout=setTimeout(()=>request.abort(),125000);
  bindModalActionEvents();
  modal(replacePlan?'Loading recommendations':'AI itinerary ideas', `<div id="plan-progress" class="plan-loading" role="status" aria-live="polite">${replacePlan?'Loading recommendations for each day of your trip…':'Creating ideas for your trip…'}${tripSetup?'<p class="expense-note">This can take up to two minutes. You can close this window; fare estimates will continue in the background.</p>':''}</div>`);
  try {
    const contextTrip=target?{...trip,activities:trip.activities.filter(item=>item.key!==targetKey)}:replacePlan?{...trip,activities:[]}:trip;
    const targetData=target?{name:String(target.name||'').trim().slice(0,100) || 'Unnamed activity',area:String(target.area||'').trim().slice(0,100) || 'Location to confirm',date:dateAt(trip.start,target.day),time:target.time,durationMinutes:target.duration}:undefined;
    const response=await fetch(apiUrl('/api/assistant'),{method:'POST',headers:aiHeaders(),body:JSON.stringify({mode:target?'alternatives':tripSetup?'trip-setup':'plan',preferences,target:targetData,...(tripSetup?{travelModes:{outbound:trip.travelCosts?.outbound?.mode,return:trip.travelCosts?.return?.mode}}:{}),context:assistantContext(contextTrip,target?target.day:selectedDay,new Date(),activeForecast())}),signal:request.signal});
    const body=await response.json().catch(()=>null);
    if(pendingPlan!==request || (!$('#plan-progress') && !(tripSetup&&pendingPlanReviewClosed)))return;
    if(!response.ok) {
      if(response.status===401)aiAccessCode='';
      throw new Error(aiFailureMessage(body?.error,body?'AI ideas are temporarily unavailable. Try again.':'TravelPilot could not reach its AI service. Open the app through the TravelPilot server and try again.'));
    }
    if(!body)throw new Error('TravelPilot received an unexpected response from its AI service.');
    const proposal=parseProposal(body.proposal);
    if(target && proposal.activities.length>4)throw new Error('Too many alternatives were returned.');
    if(snapshot!==JSON.stringify(trip) || storedSnapshot!==localStorage.getItem(TRIP_STORAGE_KEY)) throw new Error('The trip changed while ideas were generated. Please try again.');
    if(tripSetup) {
      const costs=body.travelCosts,valid=value=>value===null || (typeof value==='number' && Number.isFinite(value) && value>=0 && value<=100000);
      if(!costs || !valid(costs.outboundUSD) || !valid(costs.returnUSD))throw new Error('Travel cost estimates were not available.');
      const travelCosts={
        outbound:{...trip.travelCosts.outbound,costUSD:trip.travelCosts.outbound.costUSD??(costs.outboundUSD===null?null:Math.max(5,costs.outboundUSD))},
        return:{...trip.travelCosts.return,costUSD:trip.travelCosts.return.costUSD??(costs.returnUSD===null?null:Math.max(5,costs.returnUSD))},
      };
      const knownCosts=[travelCosts.outbound.costUSD,travelCosts.return.costUSD].filter(value=>value!==null);
      const next={...trip,travelCosts,transportCost:knownCosts.reduce((sum,value)=>sum+value,0),transportUnknown:2-knownCosts.length};
      persistTrip(next);trip=next;snapshot=JSON.stringify(trip);storedSnapshot=localStorage.getItem(TRIP_STORAGE_KEY);
    }
    if(replacePlan && !proposal.activities.length)throw new Error('No recommendations were returned for this trip.');
    if(target)evaluateAlternative(trip,proposal,[],targetKey);else evaluateProposal(replacePlan?{...trip,activities:[]}:trip,proposal,[]);
    pendingProposal={proposal,snapshot,storedSnapshot,targetKey,replacePlan,selected:target?(proposal.activities.length?[0]:[]):[]};
    const closedInBackground=pendingPlanReviewClosed;
    pendingPlan=null;pendingPlanTripSetup=false;pendingPlanReviewClosed=false;
    if(closedInBackground){render();const status=$('#app-announcement');if(status)status.textContent='Travel estimates updated. Open AI ideas when you are ready to review the suggestions.';return;}
    renderIdeasReview();
  } catch(error) {
    if(pendingPlan!==request || (!$('#plan-progress') && !(tripSetup&&pendingPlanReviewClosed)))return;
    const closedInBackground=pendingPlanReviewClosed;
    pendingPlan=null;
    pendingPlanTripSetup=false;pendingPlanReviewClosed=false;
    const message=error.name==='AbortError'?'AI suggestions timed out.':error.message || 'Could not load recommendations.';
    if(closedInBackground){render();const status=$('#app-announcement');if(status)status.textContent='AI suggestions could not finish. Any travel costs without an estimate remain TBD; retry AI ideas or enter the fare estimates in trip setup next time.';return;}
    if(replacePlan)modal('Recommendations unavailable', `<p class="modal-subtitle">${escape(message)} ${tripSetup&&trip.transportUnknown?'Travel costs are still unknown and are not included in the estimate.':''} You can keep the starter itinerary or retry the same recommendation request.</p><div class="modal-actions"><button class="button button-outline" data-action="keep-starter-plan">Go with starter plan</button><button class="button button-primary" data-action="retry-ai-draft">Try again</button></div>`);
    else modal('AI itinerary ideas', `<div class="conflict">${icon('alert',17)} <span>${escape(message)}</span></div><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button><button class="button button-outline" data-action="profile">AI settings</button>${targetKey?`<button class="button button-primary" data-ai-alternatives="${escape(targetKey)}">Try again</button>`:`<button class="button button-primary" data-action="ai-ideas">Try again</button>`}</div>`);
  } finally { clearTimeout(timeout); }
}
function renderIdeasReview({focusIndex=null,scrollTop=null,modalScrollTop=null}={}) {
  if(!pendingProposal)return;
  const {proposal,selected,targetKey,replacePlan=false}=pendingProposal, replacing=Boolean(targetKey);
  const baseTrip=replacePlan&&!replacing?{...trip,activities:[]}:trip;
  const preview=replacing?evaluateAlternative(trip,proposal,selected,targetKey):evaluateProposal(baseTrip,proposal,selected);
  const ideaMarkup=(item,index)=>{
    const isSelected=selected.includes(index),amount=item.estimatedCostUSD===null?'TBD':money(item.estimatedCostUSD);
    const suggestionIcon=item.category==='Food & drink'?'fork':'plane';
    return `<label class="ai-idea ${isSelected?'is-selected':''}"><input class="ai-idea-toggle" type="${replacing?'radio':'checkbox'}" ${replacing?'name="alternative"':''} data-ai-choice="${index}" aria-label="${isSelected?'Remove':'Add'} ${escape(item.name)}${item.estimatedCostUSD===null?', cost unknown':`, estimated ${amount}`}" ${isSelected?'checked':''}><span class="ai-idea-image" aria-hidden="true">${suggestionIcon==='fork'?foodDrinkIcon(24):icon('plane',24)}</span><span class="ai-idea-copy"><small class="category">${escape(item.category)}</small><strong>${escape(item.name)}</strong><small>${escape(item.time)} · ${duration(item.durationMinutes)} · ${escape(item.area)} · ${item.estimatedCostUSD===null?'Cost unknown':`AI estimate ${amount}`}</small><span>${escape(item.description)}</span>${item.backup?`<small>Backup: ${escape(item.backup)}</small>`:''}</span><span class="ai-idea-add" aria-hidden="true">${isSelected?'−':'+'} ${amount}</span></label>`;
  };
  const ideaList=replacing
    ? proposal.activities.map(ideaMarkup).join('')
    : Array.from({length:daysBetween(trip.start,trip.end)},(_,day)=>{
      const entries=proposal.activities.map((item,index)=>({item,index})).filter(({item})=>daysBetween(trip.start,item.date)-1===day).sort((a,b)=>a.item.time.localeCompare(b.item.time));
      return `<section class="ai-idea-day"><h3>Day ${day+1} · ${escape(fmtDate(dateAt(trip.start,day),{weekday:'short',month:'short',day:'numeric'}))}</h3>${entries.length?entries.map(({item,index})=>ideaMarkup(item,index)).join(''):'<p class="expense-note">No recommendations were returned for this day.</p>'}</section>`;
    }).join('');
  const guidance=replacing?`Choose one replacement for ${escape(preview.target.name)}.`:replacePlan?'Choose which recommendations to use instead of the starter suggestions.':'Select the recommendations to add.';
  const budgetFill=trip.budget>0?Math.min(100,Math.max(0,preview.total/trip.budget*100)):preview.total>0?100:0;
  const remaining=Math.max(0,trip.budget-preview.total),overBudget=preview.total>trip.budget;
  const travelSummary=trip.travelCosts?`<div class="ai-travel-estimate"><span>Outbound · ${escape(trip.travelCosts.outbound.mode)}</span><strong>${trip.travelCosts.outbound.costUSD===null?'TBD':money(trip.travelCosts.outbound.costUSD)}</strong><span>Return · ${escape(trip.travelCosts.return.mode)}</span><strong>${trip.travelCosts.return.costUSD===null?'TBD':money(trip.travelCosts.return.costUSD)}</strong></div>`:'';
  const reviewFooter=`<div class="ai-review-footer"><div class="ai-budget-meter" aria-live="polite"><div class="ai-budget-labels"><span>Estimated trip total <strong>${money(preview.total)}${preview.unknown?' + TBD':''}</strong></span><span>Trip budget <strong>${money(trip.budget)}</strong></span></div>${travelSummary}<div class="ai-budget-track ${overBudget?'is-over':''}" role="progressbar" aria-label="Estimated trip budget used" aria-valuemin="0" aria-valuemax="${Math.max(1,trip.budget)}" aria-valuenow="${Math.min(Math.max(0,preview.total),Math.max(1,trip.budget))}" aria-valuetext="${money(preview.total)} of ${money(trip.budget)}"><span style="width:${budgetFill}%"></span></div><div class="ai-budget-remaining ${overBudget?'is-over':''}">${overBudget?'Budget overloaded':`${money(remaining)} remaining`}${preview.unknown?` · ${preview.unknown} cost${preview.unknown===1?'':'s'} TBD`:''}</div></div><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary" data-action="apply-ai-ideas" ${selected.length?'':'disabled'}>${replacing?'Replace activity':replacePlan?`Use ${selected.length} selected`: `Add ${selected.length} activit${selected.length===1?'y':'ies'}`}</button></div></div>`;
  modal(replacing?'Review alternatives':replacePlan?'Review suggestions':'Review AI ideas', `<p class="modal-subtitle">${escape(proposal.summary)} ${guidance} Estimates only; confirm details before booking.</p><div class="ai-suggestions-heading"><span>Suggestions</span><small>Culture, local food, and experiences</small></div><div class="ai-ideas-list">${ideaList || '<p class="expense-note">No recommendations were suggested. Try again with different preferences.</p>'}</div>${replacing && preview.linkedBookings.length?`<div class="conflict">${icon('alert',17)} <span>${preview.linkedBookings.length} linked booking${preview.linkedBookings.length===1?'':'s'} will still refer to the removed activity. Review and update booking details manually.</span></div>`:''}${preview.issues.map(([a,b])=>`<div class="conflict">${icon('alert',17)} <span><strong>Timing conflict:</strong> ${escape(a.name)} and ${escape(b.name)} need more time between them.</span></div>`).join('')}${reviewFooter}`,{focus:focusIndex===null,variant:'ai-ideas-modal'});
  const list=$('#modal-root .ai-ideas-list'),dialog=$('#modal-root .modal');
  if(list && scrollTop!==null)list.scrollTop=scrollTop;
  if(dialog && modalScrollTop!==null)dialog.scrollTop=modalScrollTop;
  if(focusIndex!==null)$(`[data-ai-choice="${focusIndex}"]`)?.focus({preventScroll:true});
}
function applyIdeas() {
  if(!pendingProposal)return;
  if(pendingProposal.snapshot!==JSON.stringify(trip) || pendingProposal.storedSnapshot!==localStorage.getItem(TRIP_STORAGE_KEY)){modal('Trip changed', `<p class="modal-subtitle">Your trip changed since these ideas were requested. Generate new ideas before adding them.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>`);pendingProposal=null;return;}
  try {
    const {targetKey,proposal,selected,replacePlan=false}=pendingProposal;
    const preview=targetKey?evaluateAlternative(trip,proposal,selected,targetKey):evaluateProposal(replacePlan?{...trip,activities:[]}:trip,proposal,selected);
    if(!preview.activities.length || (targetKey && preview.activities.length!==1))return;
    const additions=preview.activities.map(item=>({...item,key:`custom-${crypto.randomUUID()}`}));
    const originalId=targetKey?(preview.target.id || /^\d+-(.+)$/.exec(preview.target.key)?.[1]):null;
    const excluded=originalId?[...new Set([...(trip.excluded||[]),originalId])]:trip.excluded;
    const existing=targetKey?trip.activities.filter(item=>item.key!==targetKey):replacePlan?[]:trip.activities;
    const next={...trip,excluded,activities:[...existing,...additions]};
    persistTrip(next);
    trip=next;latestRebuildReport=null;undoActivities=null;pendingProposal=null;if(targetKey)selectedDay=additions[0].day;finishModalUpdate(`[data-day="${selectedDay}"]`,targetKey?'Activity replaced.':'Ideas added to your itinerary.');
  } catch { modal('Could not add ideas', `<p class="modal-subtitle">The ideas could not be saved. Your trip has not changed.</p><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button></div>`);pendingProposal=null; }
}

const centsMoney = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const groupMembers = () => trip.groupMembers ?? [];
const memberName = id => groupMembers().find(member=>member.key===id)?.name || 'Unknown traveler';
function expenseMarkup() {
  const splitCount=trip.expenses.filter(item=>item.split).length;
  const items=trip.expenses.filter(item=>expenseDayFilter==='all' || item.day===selectedDay);
  return `<div class="card-heading"><div><h3>Spending log</h3></div><span class="round-icon">${icon('wallet',17)}</span></div>
    <div class="expense-summary"><strong>${money(expenseTotal(trip))}</strong><span>recorded across the trip · ${money(trip.budget)} budget</span></div>
    <p class="expense-note">Actual spending is tracked separately from trip estimates.</p>
    ${removalMarkup('expense')}${recordFilter('expenses',expenseDayFilter,items.length,trip.expenses.length)}${expenseDayFilter==='day'?`<p class="record-subtotal">Day ${selectedDay+1} spending: <strong>${money(expenseTotal(trip,selectedDay))}</strong></p>`:''}<div class="expense-list" id="expenses-list">${items.length ? items.map(item=>`<div class="expense-item"><div><strong>${escape(item.name)}</strong><small>Day ${item.day+1}${item.split?` · ${escape(memberName(item.split.payer))} paid · Split ${item.split.participants.length} ways`:''}</small></div><b>${money(item.amount)}</b><button data-expense-edit="${escape(item.key)}" aria-label="Edit ${escape(item.name)}">${icon('edit',15)}</button><button data-expense-remove="${escape(item.key)}" aria-label="Remove ${escape(item.name)}">${icon('close',14)}</button></div>`).join('') : trip.expenses.length?`<p class="expense-empty">No expenses on day ${selectedDay+1}. Choose all trip days to see the rest.</p>`:'<p class="expense-empty">No expenses logged yet.</p>'}</div>
    <div class="expense-actions"><button class="button button-outline" data-action="add-expense">${icon('plus',16)} Log an expense</button><button class="button button-outline" data-action="group-expenses">Split expenses${splitCount?` (${splitCount})`:''}</button></div>`;
}
function addExpense(expense=null) {
  const members=groupMembers(), split=expense?.split;
  modal(expense?'Edit expense':'Log an expense', `<p class="modal-subtitle">Record what you spent in USD. Split expenses count once in your spending total.</p>
    <form id="expense-form"><input type="hidden" name="key" value="${escape(expense?.key || '')}">
    <div class="form-grid">
    <label class="wide">What was it?<input name="name" required maxlength="200" placeholder="e.g. Dinner" value="${escape(expense?.name || '')}"></label>
    <label>Amount (USD)<input name="amount" type="number" min="0.01" max="${MAX_EXPENSE_USD}" step="0.01" required placeholder="0.00" value="${expense?escape(expense.amount):''}"></label>
    <label>Day<select name="day">${Array.from({length:daysBetween(trip.start,trip.end)},(_,i)=>`<option value="${i}" ${i===(expense?.day ?? selectedDay)?'selected':''}>Day ${i+1} · ${fmtDate(dateAt(trip.start,i),{month:'short',day:'numeric'})}</option>`).join('')}</select></label>
    ${members.length?`<label class="wide">Paid by<select name="payer" aria-controls="split-participants" aria-describedby="split-help"><option value="">No split</option>${members.map(member=>`<option value="${escape(member.key)}" ${member.key===split?.payer?'selected':''}>${escape(member.name)}</option>`).join('')}</select></label>
    <fieldset class="wide" id="split-participants" ${split?'':'disabled'}><legend>Share equally among</legend><div class="check-options">${members.map(member=>`<label><input type="checkbox" name="participants" value="${escape(member.key)}" ${!split||split.participants.includes(member.key)?'checked':''}> ${escape(member.name)}</label>`).join('')}</div></fieldset><p class="expense-note wide" id="split-help" aria-live="polite">${split?'Select the travelers who share this expense.':'Choose a payer to enable the split.'}</p>`:'<p class="expense-note wide">To split an expense, first add travelers in Split expenses.</p>'}</div>
    <div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Cancel</button><button class="button button-primary">Save expense ${icon('arrow',16)}</button></div></form>`);
}
function saveExpense(data) {
  const key=String(data.get('key')||''), name=String(data.get('name')||'').trim(), amount=Number(data.get('amount')), day=Number(data.get('day'));
  const payer=String(data.get('payer')||''), participants=data.getAll('participants');
  const current=key && trip.expenses.find(item=>item.key===key);
  if((key&&!current)||!name||name.length>200||!Number.isFinite(amount)||amount<0.01||amount>MAX_EXPENSE_USD||!Number.isInteger(day)||day<0||day>=daysBetween(trip.start,trip.end)){
    $('.form-error').textContent='Enter a description, valid amount, and trip day.';return;
  }
  if(payer&&!validSplit(payer,participants,groupMembers())){$('.form-error').textContent='Choose a payer and at least one traveler to share the expense.';return;}
  const item={key:current?current.key:crypto.randomUUID(),name,amount:Math.round(amount*100)/100,day,...(payer?{split:{payer,participants}}:{})};
  persistTrip({...trip,expenses:current?trip.expenses.map(expense=>expense.key===key?item:expense):[...trip.expenses,item]});
  const showAll=expenseDayFilter==='day' && day!==selectedDay;if(showAll)expenseDayFilter='all';
  latestRebuildReport=null;undoActivities=null;finishModalUpdate('[data-action="add-expense"]',showAll?'Expense saved. Showing all trip days.':'Expense saved.');
}
function showGroupExpenses() {
  const {rows,transfers,sharedCount,sharedCents}=groupLedger(trip), payments=trip.groupPayments ?? [];
  const paymentLimit=payments.length>=PAYMENT_LIMIT;
  modal('Split expenses', `<p class="modal-subtitle">Add travelers, then choose a payer and who shares each expense. Record reimbursements here after paying them outside TravelPilot.</p>
    <section><h3>Travelers</h3><div class="group-rows">${rows.map(row=>`<div class="expense-item"><div><strong>${escape(row.name)}</strong><small>Paid ${centsMoney(row.paid)} · Share ${centsMoney(row.share)}</small></div><b>${row.balance>0?`Gets back ${centsMoney(row.balance)}`:row.balance<0?`Owes ${centsMoney(-row.balance)}`:'Settled'}</b><button data-group-member-edit="${escape(row.key)}" aria-label="Edit ${escape(row.name)}">${icon('edit',15)}</button><button data-group-member-remove="${escape(row.key)}" aria-label="Remove ${escape(row.name)}" ${memberInUse(trip,row.key)?'disabled title="Used in a split or reimbursement"':''}>${icon('close',14)}</button></div>`).join('')||'<p class="expense-empty">No travelers added.</p>'}</div>
    <p class="expense-note">Travelers used in a split or reimbursement can be renamed. Clear those records before removing the traveler.</p>
    <button class="button button-outline" data-action="add-group-member" ${rows.length>=GROUP_LIMIT?'disabled':''}>${icon('plus',16)} Add traveler</button></section>
    <section><h3>Suggested reimbursements</h3><p class="expense-note">${sharedCount} split expense${sharedCount===1?'':'s'} · ${centsMoney(sharedCents)} shared. Expenses without a split are excluded.</p><div class="group-rows">
    ${transfers.map((item,index)=>`<div class="expense-item"><div><strong>${escape(memberName(item.from))} pays ${escape(memberName(item.to))}</strong><small>${centsMoney(item.cents)}</small></div><button data-group-pay="${index}" ${paymentLimit?'disabled':''}>Record as paid</button></div>`).join('') || '<p class="expense-empty">No reimbursements due.</p>'}</div>${paymentLimit?'<p class="form-error">The reimbursement history is full.</p>':''}</section>
    ${payments.length?`<section><h3>Recorded reimbursements</h3><div class="group-rows">${[...payments].reverse().map(item=>`<div class="expense-item"><div><strong>${escape(memberName(item.from))} paid ${escape(memberName(item.to))}</strong><small>${centsMoney(item.cents)}</small></div><button data-group-payment-remove="${escape(item.key)}" aria-label="Remove recorded reimbursement">${icon('close',14)}</button></div>`).join('')}</div></section>`:''}
    <div class="form-error" aria-live="polite"></div><div class="modal-actions"><button class="button button-outline" data-action="close-modal">Close</button><button class="button button-primary" data-action="add-expense">Log an expense</button></div>`);
}
function groupMemberForm(member=null) {
  modal(member?'Rename traveler':'Add traveler', `<form id="group-member-form"><input type="hidden" name="key" value="${escape(member?.key || '')}"><div class="form-grid"><label class="wide">Name<input name="name" required maxlength="80" value="${escape(member?.name || '')}"></label></div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="group-expenses">Back</button><button class="button button-primary">Save traveler</button></div></form>`);
}
function saveGroupMember(data) {
  const key=String(data.get('key')||''), name=String(data.get('name')||'').trim(), members=groupMembers();
  if(!name||name.length>80||(key?!members.some(member=>member.key===key):members.length>=GROUP_LIMIT)){
    $('.form-error').textContent='Enter a traveler name. A trip can have up to 20 people in the split ledger.';return;
  }
  if(members.some(member=>member.key!==key&&member.name.toLowerCase()===name.toLowerCase())){$('.form-error').textContent='Choose a distinct name so the payments are clear.';return;}
  const next=key?members.map(member=>member.key===key?{...member,name}:member):[...members,{key:crypto.randomUUID(),name}];
  updateGroup({groupMembers:next});
}
function updateGroup(fields) {
  persistTrip({...trip,...fields});latestRebuildReport=null;undoActivities=null;render();showGroupExpenses();
}
function recordGroupPayment(index) {
  const payment=groupLedger(trip).transfers[index], payments=trip.groupPayments ?? [];
  if(!payment || payments.length>=PAYMENT_LIMIT)return;
  if(payments.reduce((sum,item)=>sum+item.cents,0)+payment.cents>MAX_GROUP_CENTS){$('.form-error').textContent='The recorded reimbursement total is too large.';return;}
  updateGroup({groupPayments:[...payments,{...payment,key:crypto.randomUUID()}]});
}

function manageTravelers() {
  const travelers=trip.travelerDetails || [];
  modal('Traveller details', `<p class="modal-subtitle">Names and useful details for the ${trip.travelers} person${trip.travelers===1?'':'s'} travelling. Details stay in this trip’s device storage and backup.</p><div class="group-rows">${travelers.map(person=>`<div class="expense-item"><div><strong>${escape(person.name)}</strong><small>${escape([person.relationship,person.nationality].filter(Boolean).join(' · ') || 'Traveller')}${person.dateOfBirth?` · Born ${escape(person.dateOfBirth)}`:''}${person.email?` · ${escape(person.email)}`:''}</small></div><button data-traveler-edit="${escape(person.key)}" aria-label="Edit ${escape(person.name)}">${icon('edit',15)}</button><button data-traveler-remove="${escape(person.key)}" aria-label="Remove ${escape(person.name)}">${icon('close',14)}</button></div>`).join('')||'<p class="expense-empty">No travellers have been added yet.</p>'}</div><div class="modal-actions"><button type="button" class="button button-outline" data-action="close-modal">Close</button><button type="button" class="button button-primary" data-action="add-traveler" ${travelers.length>=trip.travelers?'disabled':''}>${icon('plus',16)} Add traveller</button></div>${travelers.length>=trip.travelers?'<p class="form-error">All travellers in this trip already have details.</p>':''}`);
}
function travelerForm(person=null) {
  modal(person?'Edit traveller':'Add traveller', `<p class="modal-subtitle">${person?'Update this person’s trip details.':'Add the name and details you want to keep for this trip.'}</p><form id="traveler-form"><input type="hidden" name="key" value="${escape(person?.key || '')}"><div class="form-grid"><label class="wide">Full name<input name="name" maxlength="80" required value="${escape(person?.name || '')}" placeholder="e.g. Alex Morgan"></label><label>Relationship <span class="optional">Optional</span><input name="relationship" maxlength="80" value="${escape(person?.relationship || '')}" placeholder="e.g. Partner"></label><label>Date of birth <span class="optional">Optional</span><input type="date" name="dateOfBirth" value="${escape(person?.dateOfBirth || '')}"></label><label>Nationality <span class="optional">Optional</span><input name="nationality" maxlength="80" value="${escape(person?.nationality || '')}" placeholder="e.g. Canadian"></label><label>Email <span class="optional">Optional</span><input type="email" name="email" maxlength="254" value="${escape(person?.email || '')}" placeholder="alex@example.com"></label><label>Phone <span class="optional">Optional</span><input type="tel" name="phone" maxlength="40" value="${escape(person?.phone || '')}" placeholder="+1 416 555 0100"></label><label class="wide">Notes <span class="optional">Optional</span><textarea name="notes" maxlength="500" rows="3" placeholder="Dietary needs, accessibility, or other trip details">${escape(person?.notes || '')}</textarea></label></div><div class="form-error" aria-live="polite"></div><div class="modal-actions"><button type="button" class="button button-outline" data-action="manage-travelers">Back</button><button type="submit" class="button button-primary">Save traveller</button></div></form>`);
}
function saveTraveler(data) {
  const key=String(data.get('key')||''), travelers=trip.travelerDetails || [];
  const person={
    key,
    name:String(data.get('name')||'').trim(),
    relationship:String(data.get('relationship')||'').trim(),
    dateOfBirth:String(data.get('dateOfBirth')||'').trim(),
    nationality:String(data.get('nationality')||'').trim(),
    email:String(data.get('email')||'').trim(),
    phone:String(data.get('phone')||'').trim(),
    notes:String(data.get('notes')||'').trim()
  };
  if(!person.name || person.name.length>80 || person.relationship.length>80 || person.nationality.length>80 || person.email.length>254 || person.phone.length>40 || person.notes.length>500 || (person.dateOfBirth && (!validCalendarDate(person.dateOfBirth) || person.dateOfBirth>localDate(new Date(),tripTimeZone(trip))))){
    $('.form-error').textContent='Enter a valid name and traveller details.';return;
  }
  if(person.email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email))){$('.form-error').textContent='Enter a valid email address or leave it blank.';return;}
  if(key && !travelers.some(item=>item.key===key)){$('.form-error').textContent='This traveller could not be found.';return;}
  if(!key && travelers.length>=trip.travelers){$('.form-error').textContent='All travellers in this trip already have details.';return;}
  const next=key?travelers.map(item=>item.key===key?person:item):[...travelers,{...person,key:`traveler-${crypto.randomUUID()}`}];
  persistTrip({...trip,travelerDetails:next});
  latestRebuildReport=null;undoActivities=null;render();manageTravelers();
  const status=$('#app-announcement');if(status)status.textContent='Traveller details saved.';
}

function delayForm(key, delay=30, result=null) { const a=trip.activities.find(item=>item.key===key); if(!a)return; modal('Adjust for a delay', `<p class="modal-subtitle">Preview how a delay to ${escape(a.name)} affects later stops. Travel times and opening hours are estimates.</p><form id="delay-form"><input type="hidden" name="key" value="${escape(key)}"><div class="form-grid"><label>Delay (minutes)<input name="delay" type="number" min="1" max="720" step="1" required value="${delay}"></label></div><div class="modal-actions"><button class="button button-outline">Preview changes</button></div></form><div id="delay-preview" aria-live="polite">${result?.error ? `<div class="conflict delay-result">${icon('alert',17)} <span>${escape(result.error)}</span></div>` : result ? `<div class="delay-result"><div class="eyebrow">PROPOSED CHANGES</div>${result.changes.map(change=>`<div class="delay-row"><span>${escape(change.name)}</span><strong>${escape(change.from)} → ${escape(change.to)}</strong></div>`).join('')}<p class="expense-note">Other stops stay as planned. Check availability before you go.</p><div class="modal-actions"><button class="button button-primary" data-apply-delay="${escape(key)}" data-delay="${delay}">Apply changes ${icon('arrow',16)}</button></div></div>` : ''}</div>`); }

function changeActivity(key) { const a=trip.activities.find(item=>item.key===key); if(!a)return; modal('Change of plans?', `<p class="modal-subtitle">If ${escape(a.name)} is unavailable, choose what works for you. Your schedule and budget will update.</p><div class="alternative"><span class="detail-icon">${icon('spark')}</span><div><small>YOUR BACKUP OPTION</small><strong>${escape(a.backup || 'No backup saved')}</strong><p>${a.backup?'We’ll add this in the same time slot. Check its details before you go.':'You can remove this activity and add another one.'}</p></div></div><div class="modal-actions"><button class="button button-outline" data-remove="${escape(key)}">Remove activity</button><button class="button button-outline" data-ai-alternatives="${escape(key)}">${icon('spark',16)} AI alternatives</button>${a.backup?`<button class="button button-primary" data-replace="${escape(key)}">Use backup ${icon('arrow',16)}</button>`:''}</div>`); }
function assistantMarkup() { return `<div class="assistant-heading"><span class="assistant-icon">${icon('spark',21)}</span><div><h3>Your travel assistant</h3><p>${aiEnabled()?escape(providerName())+' mode':'Local mode'}</p></div><button class="button button-outline assistant-mode" data-action="${aiEnabled()?'local-assistant':'enable-ai'}" ${pendingAnswer?'disabled':''}>${aiEnabled()?'Use local':'Use AI'}</button></div><div class="assistant-intro">Hi there! <span>✳</span><br>Think of me as your trip sidekick. Ask me about your plans. ${aiEnabled()?`Questions and a trip summary are sent to ${escape(providerName())}.`:''}</div><div class="assistant-prompts"><button type="button" class="prompt-toggle" data-action="toggle-assistant-prompts" aria-expanded="${assistantPromptsOpen}" aria-controls="assistant-suggestions">Suggested questions <span>${assistantPromptsOpen?'Hide':'Show'}</span></button><div class="suggestions" id="assistant-suggestions" ${assistantPromptsOpen?'':'hidden'}><button ${pendingAnswer?'disabled':''} data-question="What is planned for this day?">What’s on my itinerary? ${icon('arrow',14)}</button><button ${pendingAnswer?'disabled':''} data-question="Which activities are close to my hotel?">What’s near my hotel? ${icon('arrow',14)}</button><button ${pendingAnswer?'disabled':''} data-question="Are there any schedule conflicts?">Check my schedule ${icon('arrow',14)}</button><button ${pendingAnswer?'disabled':''} data-question="How much have I spent?">How much have I spent? ${icon('arrow',14)}</button><button ${pendingAnswer?'disabled':''} data-question="Can I fit 90 minutes tomorrow morning?">Can I fit 90 minutes tomorrow? ${icon('arrow',14)}</button></div></div><div class="chat-messages" aria-live="polite">${messages.slice(-20).map(m=>`<div class="chat-message ${m.role}">${m.source?`<small>${escape(m.source)}</small>`:m.date?`<small>Selected day: ${escape(fmtDate(m.date,{month:'short',day:'numeric'}))}</small>`:''}${escape(m.text)}</div>`).join('')}${pendingAnswer?'<p class="assistant-wait">Checking your trip…</p>':''}</div><form id="chat-form" class="chat-form"><input name="question" aria-label="Ask your travel assistant" placeholder="Ask about your trip…" maxlength="1500" ${pendingAnswer?'disabled':''} required><button aria-label="Send question" ${pendingAnswer?'disabled':''}>${icon('arrow',19)}</button></form><div class="assistant-controls"><span>Chat stays on this page.</span>${messages.length?`<button type="button" data-action="clear-chat">${pendingAnswer?'Stop &amp; clear':'Clear chat'}</button>`:''}</div>`; }
function updateAssistant({focus=false,clearDraft=false,focusControl=''}={}) {
  const card=$('.assistant-card');
  if(!card)return;
  const draft=$('#chat-form input',card)?.value;
  card.innerHTML=assistantMarkup();
  const input=$('#chat-form input',card);if(input && draft!==undefined && !clearDraft)input.value=draft;
  const log=$('.chat-messages',card);
  if(log)log.scrollTop=log.scrollHeight;
  if(focusControl)$(`[data-action="${focusControl}"]`,card)?.focus({preventScroll:true});
  else if(focus)$('#chat-form input',card)?.focus({preventScroll:true});
}
function enableAI() {
  if(profileApiKey) {
    aiAccessCode='';aiUseProfile=true;$('#modal-root').innerHTML='';updateAssistant({focus:true});startAutoDraftAfterAISetup();return;
  }
  setSidebarOpen(false);showProfile();
}
async function ask(question,{clearDraft=false}={}) {
  if(pendingAnswer || !question || question.length>1500)return;
  const useAI=aiEnabled();
  const history=messages.slice(-6).map(({role,text})=>({role,text:text.slice(0,2000)}));
  const fallback=answerQuestion(question,trip,selectedDay);
  messages=messages.slice(-18);
  assistantPromptsOpen=false;messages.push({role:'user',text:question,date:dateAt(trip.start,selectedDay)});
  const agentResult=runAgentTool(question,assistantContext(trip,selectedDay,new Date(),activeForecast()));
  if(agentResult?.answer){
    messages.push({role:'assistant',text:agentResult.answer,source:agentResult.confirmationRequired?'TravelPilot agent · Confirmation required':'TravelPilot agent'});
    updateAssistant({focus:true,clearDraft});
    return;
  }
  if(!useAI) {
    messages.push({role:'assistant',text:fallback,source:'Local assistant'});
    updateAssistant({focus:true,clearDraft});
    return;
  }
  const request=new AbortController();
  pendingAnswer=request;
  updateAssistant({clearDraft,focusControl:'clear-chat'});
  let result;
  try {
    const response=await fetch(apiUrl('/api/assistant'),{
      method:'POST',
      headers:aiHeaders(),
      body:JSON.stringify({question,history,context:assistantContext(trip,selectedDay,new Date(),activeForecast())}),
      signal:request.signal,
    });
    const body=await response.json();
    if(response.ok && typeof body.answer==='string' && body.answer.trim()) result={text:body.answer,source:providerName()};
    else {
      const reason=body.error==='invalid_access_code'?'AI access code was rejected':aiFailureMessage(body.error,'AI is temporarily unavailable');
      if(pendingAnswer===request && response.status===401)aiAccessCode='';
      result={text:fallback,source:`${reason} · Local answer`};
    }
  } catch {
    result={text:fallback,source:'AI is temporarily unavailable · Local answer'};
  }
  if(pendingAnswer!==request)return;
  pendingAnswer=null;
  const card=$('.assistant-card'),active=document.activeElement;
  const control=!$('#modal-root').innerHTML && card?.contains?.(active)?active?.dataset?.action:'';
  messages.push({role:'assistant',...result});
  updateAssistant({focusControl:['clear-chat','toggle-assistant-prompts'].includes(control)?control:''});
}

document.addEventListener('click',storageGuard(e=>{ const routeLocation=e.target.closest('[data-route-location]');if(routeLocation){const field=routeLocation.dataset.routeLocation,label=routeLocation.dataset.routeLabel;const input=$(`[data-location-field="${field}"]`);const form=routeLocation.closest('form');let selectedName='';if(field==='boarding'||field==='tripBoarding')selectedName='boardingSelected';if(field==='destination'||field==='tripDestination')selectedName='destinationSelected';const hidden=selectedName?(form?.querySelector(`[name="${selectedName}"]`)||$(`#homepage-trip-form [name="${selectedName}"]`)):null;if(input)input.value=label;if(hidden)hidden.value=label;const host=$(`#${field}-suggestions`);if(host){host.innerHTML='';host.hidden=true;}return;} const nav=e.target.closest('[data-nav]');if(nav){setActiveNav(nav.dataset.nav);setSidebarOpen(false,{restoreFocus:sidebarOpen});return;} const step=e.target.closest('[data-day-step]');if(step){const next=selectedDay+Number(step.dataset.dayStep),count=daysBetween(trip.start,trip.end);if(!Number.isInteger(next)||next<0||next>=count)return;selectedDay=next;render();const control=$(`[data-day-step="${step.dataset.dayStep}"]`);if(control && !control.disabled)control.focus({preventScroll:true});else $(`[data-day="${selectedDay}"]`)?.focus({preventScroll:true});return;} const day=e.target.closest('[data-day]'); if(day){selectedDay=Number(day.dataset.day);render();$(`[data-day="${selectedDay}"]`)?.focus({preventScroll:true});return;} const question=e.target.closest('[data-question]'); if(question){ask(question.dataset.question);return;} const edit=e.target.closest('[data-edit-activity]'); if(edit){const item=trip.activities.find(a=>a.key===edit.dataset.editActivity); if(item)addActivity(item);return;} const packRemove=e.target.closest('[data-pack-remove]'); if(packRemove){trip.packing=trip.packing.filter(item=>item.key!==packRemove.dataset.packRemove);save();render();$('#packing-form input[name=item]')?.focus({preventScroll:true});return;} const delay=e.target.closest('[data-delay-activity]'); if(delay){delayForm(delay.dataset.delayActivity);return;} const applyDelay=e.target.closest('[data-apply-delay]'); if(applyDelay){const result=previewDelay(trip.activities,applyDelay.dataset.applyDelay,Number(applyDelay.dataset.delay));if(result.error){delayForm(applyDelay.dataset.applyDelay,Number(applyDelay.dataset.delay),result);return;} for(const change of result.changes){const item=trip.activities.find(a=>a.key===change.key);if(item.id)trip.excluded=[...new Set([...(trip.excluded||[]),item.id])];item.id=null;item.custom=true;item.time=change.to;}save();finishModalUpdate(`[data-day="${selectedDay}"]`,'Delay applied.');return;} const expenseEdit=e.target.closest('[data-expense-edit]');if(expenseEdit){const item=trip.expenses.find(expense=>expense.key===expenseEdit.dataset.expenseEdit);if(item)addExpense(item);return;}
  const groupEdit=e.target.closest('[data-group-member-edit]');if(groupEdit){const member=groupMembers().find(item=>item.key===groupEdit.dataset.groupMemberEdit);if(member)groupMemberForm(member);return;}
  const groupRemove=e.target.closest('[data-group-member-remove]');if(groupRemove){const key=groupRemove.dataset.groupMemberRemove;if(!memberInUse(trip,key))updateGroup({groupMembers:groupMembers().filter(item=>item.key!==key)});return;}
  const travelerEdit=e.target.closest('[data-traveler-edit]');if(travelerEdit){const person=(trip.travelerDetails||[]).find(item=>item.key===travelerEdit.dataset.travelerEdit);if(person)travelerForm(person);return;}
  const travelerRemove=e.target.closest('[data-traveler-remove]');if(travelerRemove){const key=travelerRemove.dataset.travelerRemove;persistTrip({...trip,travelerDetails:(trip.travelerDetails||[]).filter(item=>item.key!==key)});render();manageTravelers();const status=$('#app-announcement');if(status)status.textContent='Traveller removed.';return;}
  const groupPay=e.target.closest('[data-group-pay]');if(groupPay){recordGroupPayment(Number(groupPay.dataset.groupPay));return;}
  const groupPaymentRemove=e.target.closest('[data-group-payment-remove]');if(groupPaymentRemove){updateGroup({groupPayments:(trip.groupPayments??[]).filter(item=>item.key!==groupPaymentRemove.dataset.groupPaymentRemove)});return;}
  const expenseRemove=e.target.closest('[data-expense-remove]');if(expenseRemove){removeRecord('expense',expenseRemove.dataset.expenseRemove);return;} const findSlots=e.target.closest('[data-find-slots]'); if(findSlots){const form=$('#activity-form'),data=new FormData(form),day=Number(data.get('day')),duration=Number(data.get('duration')),target=$('#slot-results');const slots=availableSlots(trip.activities,day,duration,String(data.get('key')||''));target.innerHTML=slots.length?`<p>Suggested starts (09:00–20:00; 15 min travel buffer). Confirm opening hours.</p><div class="slot-options">${slots.map(time=>`<button type="button" data-use-slot="${time}">${time}</button>`).join('')}</div>`:duration>660?'<p>Time suggestions cover 09:00–20:00. Try a shorter duration or choose a start time yourself.</p>':'<p>No fitting gap found between 09:00 and 20:00. Check the day and duration.</p>';return;} const useSlot=e.target.closest('[data-use-slot]');if(useSlot){$('#activity-form [name=time]').value=useSlot.dataset.useSlot;const length=$('#activity-form [name=duration]'),hint=$('#activity-end-hint');if(length && hint)hint.textContent=`${activityEndHint(useSlot.dataset.useSlot,length.value)} Times use ${tripTimeZone(trip)}${trip.timeZone?'':' (device timezone)'}.`;$('#slot-results').innerHTML=`<p>Selected ${escape(useSlot.dataset.useSlot)}. Check opening hours and travel times.</p>`;return;}     const automationPreview=e.target.closest('[data-automation-preview]');if(automationPreview){previewAutomationModal(automationPreview.dataset.automationPreview);return;}
  const providerAction=e.target.closest('[data-provider-action]');
  if(providerAction){providerActionModal(providerAction.dataset.providerAction,providerAction.dataset.providerActionType==='rebook_confirm'?'rebook_confirm':'cancel');return;}
  const disruptionReview=e.target.closest('[data-disruption-review]');if(disruptionReview){disruptionImpactModal(disruptionReview.dataset.disruptionReview);return;}
  const disruptionPlan=e.target.closest('[data-disruption-plan]');if(disruptionPlan){disruptionPlanModal(disruptionPlan.dataset.disruptionKey,disruptionPlan.dataset.disruptionPlan);return;}
  const disruptionResolve=e.target.closest('[data-disruption-resolve]');if(disruptionResolve){resolveDisruption(disruptionResolve.dataset.disruptionResolve);return;}
  const reportDisruption=e.target.closest('[data-action="report-disruption"]');if(reportDisruption){disruptionForm();return;}
  const applyDisruption=e.target.closest('[data-action="apply-disruption-plan"]');if(applyDisruption){applyDisruptionPlan();return;}
  const bookingRefresh=e.target.closest('[data-booking-refresh]');if(bookingRefresh){void refreshBookingStatus(bookingRefresh.dataset.bookingRefresh);return;}
  const bookingEdit=e.target.closest('[data-booking-edit]');if(bookingEdit){const booking=trip.bookings.find(b=>b.key===bookingEdit.dataset.bookingEdit);if(booking)bookingForm(booking);return;} const bookingRemove=e.target.closest('[data-booking-remove]');if(bookingRemove){removeRecord('booking',bookingRemove.dataset.bookingRemove);return;}   const resolveBooking=e.target.closest('[data-booking-resolve]');if(resolveBooking){const booking=trip.bookings.find(b=>b.key===resolveBooking.dataset.bookingResolve);if(booking&&booking.status==='cancelled'){booking.status='resolved';const resolvedAt=new Date().toISOString();trip.disruptions=(trip.disruptions||[]).map(item=>item.bookingKey===booking.key&&item.status!== 'resolved'?{...item,status:'resolved',resolvedAt}:item);save();render();}return;} const alertDay=e.target.closest('[data-alert-day], [data-booking-day]');if(alertDay){const day=Number(alertDay.dataset.alertDay ?? alertDay.dataset.bookingDay);if(!Number.isInteger(day)||day<0||day>=daysBetween(trip.start,trip.end))return;selectedDay=day;setActiveNav('itinerary');render();$('#itinerary')?.scrollIntoView?.({block:'start'});$(`[data-day="${selectedDay}"]`)?.focus({preventScroll:true});return;} const tripSelect=e.target.closest('[data-trip-select]');if(tripSelect){switchTrip(tripSelect.dataset.tripSelect);return;} const tripDelete=e.target.closest('[data-trip-delete]');if(tripDelete){confirmTripDelete(tripDelete.dataset.tripDelete);return;} const tripConfirm=e.target.closest('[data-confirm-trip-delete]');if(tripConfirm){deleteTrip(tripConfirm.dataset.confirmTripDelete);return;} const weatherChoice=e.target.closest('[data-weather-select]');if(weatherChoice){chooseWeather(Number(weatherChoice.dataset.weatherSelect));return;} const aiAlternative=e.target.closest('[data-ai-alternatives]');if(aiAlternative){aiIdeas(aiAlternative.dataset.aiAlternatives);return;} const alternative=e.target.closest('[data-alternative]'); if(alternative){changeActivity(alternative.dataset.alternative);return;} const remove=e.target.closest('[data-remove]'); const replace=e.target.closest('[data-replace]'); if(remove||replace){const key=(remove||replace).dataset[remove?'remove':'replace']; const item=trip.activities.find(a=>a.key===key); if(!item)return; const originalId=item.id || /^\d+-(.+)$/.exec(item.key)?.[1]; if(originalId) trip.excluded=[...new Set([...(trip.excluded||[]),originalId])]; trip.activities=trip.activities.filter(a=>a.key!==key); if(replace)trip.activities.push(makeBackupActivity(item,`custom-${crypto.randomUUID()}`)); save();finishModalUpdate(`[data-day="${selectedDay}"]`,replace?'Backup added to your itinerary.':'Activity removed.');return;} const stayEdit=e.target.closest('[data-stay-edit]');if(stayEdit){stayForm(Number(stayEdit.dataset.stayEdit));return;} const stayReset=e.target.closest('[data-stay-reset]');if(stayReset){const stay=stayForNight(trip,Number(stayReset.dataset.stayReset));if(stay)changeStay({get:key=>key==='date'?stay.date:''},true);return;} const action=e.target.closest('[data-action]')?.dataset.action; if(action==='toggle-assistant-prompts'){assistantPromptsOpen=!assistantPromptsOpen;updateAssistant({focusControl:'toggle-assistant-prompts'});return;} if(action==='clear-chat'){pendingAnswer?.abort();pendingAnswer=null;messages=[];assistantPromptsOpen=true;updateAssistant({focus:true});const status=$('#app-announcement');if(status)status.textContent='Chat cleared.';return;} if(action==='undo-removal'){undoRecordRemoval();return;} if(action==='cloud-save'){return prepareCloud('save');} if(action==='cloud-load'){return prepareCloud('load');} if(action==='cloud-confirm'){return confirmCloud();} if(action==='account'){accountForm();return;} if(action==='signup'||action==='login'){if(e.target.closest('[data-action]').getAttribute?.('aria-current')!=='true')accountForm(action);return;} if(action==='sign-out'){return signOut();}   if(action==='manage-stays'){manageStays();return;} if(action==='manage-travelers'){manageTravelers();return;} if(action==='add-traveler'){travelerForm();return;} if(action==='toggle-sidebar'){setSidebarOpen(!sidebarOpen);return;} if(action==='close-sidebar'){setSidebarOpen(false,{restoreFocus:true});return;} if(action==='profile'){setSidebarOpen(false);showProfile();return;} if(action==='use-profile-key'){if(profileApiKey){aiAccessCode='';aiUseProfile=true;$('#modal-root').innerHTML='';updateAssistant({focus:true});}return;} if(action==='clear-profile-key'){profileApiKey='';profileKeyFromAccount=false;aiUseProfile=false;pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;showProfile();updateAssistant();return;} if(action==='manage-trips'){setSidebarOpen(false);manageTrips();return;} if(action==='new-trip'){newTripForm();return;}   if(action==='enable-alert-notifications'){void enableTravelNotifications();return;} if(action==='disable-alert-notifications'){disableTravelNotifications();return;} if(action==='clear-weather'){removeWeather();return;} if(action==='refresh-weather'){loadWeather();return;} if(action==='ai-ideas'){aiIdeas();return;} if(action==='apply-ai-ideas'){applyIdeas();return;}           if(action==='automation-settings'){automationForm();return;} if(action==='apply-automation'){applyAutomationReplacement();return;} if(action==='confirm-provider-action'){void confirmProviderAction();return;} if(action==='rebuild-plan'){previewRebuildModal();return;}
  if(action==='apply-rebuild'){applyRebuildTransaction();return;} if(action==='undo-rebuild' && undoActivities){trip.activities=undoActivities;save();render();return;} if(action==='enable-ai')enableAI(); if(action==='local-assistant'){aiAccessCode='';aiUseProfile=false;if(pendingPlan)pendingPlan.abort();pendingPlan=null;pendingProposal=null;updateAssistant();return;}   if(action==='export-trip')tripFiles(); if(action==='print-trip'){closeModal();setTimeout(()=>window.print(),0);} if(action==='share-trip')void shareTripSummary(); if(action==='download-offline')downloadFile(offlineDashboardHtml(trip),'text/html;charset=utf-8','travelpilot-final-dashboard.html'); if(action==='download-text')downloadFile(itineraryText(trip),'text/plain;charset=utf-8','travelpilot-itinerary.txt'); if(action==='download-calendar')downloadFile(calendarText(trip),'text/calendar;charset=utf-8','travelpilot-calendar.ics'); if(action==='download-backup')downloadFile(backupText(trip),'application/json;charset=utf-8','travelpilot-backup.json'); if(action==='apply-import' && pendingImport){try{persistTrip(pendingImport);clearWeatherState();discardDashboardDrafts=true;bookingDayFilter='all';expenseDayFilter='all';trip=pendingImport;pendingImport=null;latestRebuildReport=null;undoActivities=null;selectedDay=0;pendingAnswer?.abort();pendingAnswer=null;pendingPlan?.abort();pendingPlan=null;pendingProposal=null;aiAccessCode='';aiUseProfile=false;messages=[];assistantPromptsOpen=true;$('#modal-root').innerHTML='';render();}catch{$('#import-status').textContent='Could not save the backup on this device. Your current trip is unchanged.';}return;} if(action==='add-booking')bookingForm(); if(action==='group-expenses')showGroupExpenses(); if(action==='add-group-member')groupMemberForm(); if(action==='add-expense')addExpense(); if(action==='edit-trip')editTrip(); if(action==='add-activity')addActivity(); if(action==='close-modal')closeModal(); if(action==='focus-chat') { setSidebarOpen(false); $('#chat-form input').focus(); $('#chat-form').scrollIntoView({behavior:'smooth',block:'center'}); } if(e.target.classList.contains('modal-backdrop')) closeModal(); }));
document.addEventListener('submit',storageGuard(e=>{ e.preventDefault(); const data=new FormData(e.target); let nextRebuildReport=null; if(e.target.id==='homepage-trip-form'){const boardingSelected=data.get('boardingSelected'),destinationSelected=data.get('destinationSelected');if(boardingSelected!==null&&!boardingSelected){const error=$('.landing-form-error');if(error)error.textContent='Choose a boarding city from the suggestions.';return;}if(destinationSelected!==null&&!destinationSelected){const error=$('.landing-form-error');if(error)error.textContent='Choose a destination from the suggestions.';return;}createTrip(data);return;} if(e.target.id==='account-form')return submitAccount(data,e.target); if(e.target.id==='stay-form'){changeStay(data);return;} if(e.target.id==='profile-form'){saveProfile(data);return;} if(e.target.id==='automation-form'){const mode=String(data.get('mode')||''),limit=Number(data.get('spendingLimit'));if(!AUTOMATION_MODES.some(([value])=>value===mode)||!Number.isFinite(limit)||limit<0||limit>100000000){$('.form-error').textContent='Choose a valid automation level and spending limit.';return;}trip={...trip,automation:{mode,spendingLimit:limit}};save();finishModalUpdate('[data-action="automation-settings"]','Automation settings saved.');return;} if(e.target.id==='profile-key-form'){setProfileKey(data);return;} if(e.target.id==='new-trip-form'){createTrip(data);return;} if(e.target.id==='currency-form'){const result=convertCurrency(Number(data.get('amount')),Number(data.get('rate')));const out=$('#currency-result');if(out)out.textContent=result===null?'Enter a valid amount and rate.':`Converted amount: ${result.toLocaleString('en-US',{maximumFractionDigits:6})} target units`;return;} if(e.target.id==='split-form'){const amount=Number(data.get('amount')),result=splitBill(amount,Number(data.get('tip')),Number(data.get('people')));const out=$('#split-result');if(out)out.textContent=result===null?'Enter a valid bill, tip, and number of people.':`Total: ${result.total.toFixed(2)} · Per person: ${result.perPerson.toFixed(2)} · Tip: ${(result.total-amount).toFixed(2)} (rounded)`;return;} if(e.target.id==='weather-form')return searchWeather(String(data.get('place')||'')); if(e.target.id==='ideas-form'){const preferences=String(data.get('preferences')||'').trim();if(preferences.length<=500)return generateIdeas(preferences,String(data.get('targetKey')||''));return;} if(e.target.id==='ai-form'){const code=String(data.get('accessCode')||'').trim();if(!/^[!-~]{16,128}$/.test(code)){$('.form-error').textContent='Enter the server access code (16–128 characters, no spaces).';return;}aiAccessCode=code;aiUseProfile=false;$('#modal-root').innerHTML='';updateAssistant({focus:true});return;} if(e.target.id==='delay-form'){const key=String(data.get('key')), delay=Number(data.get('delay'));delayForm(key,delay,previewDelay(trip.activities,key,delay));return;} if(e.target.id==='disruption-form')return saveDisruption(data); if(e.target.id==='booking-form'){const key=String(data.get('key')||''),existing=trip.bookings.find(b=>b.key===key),name=String(data.get('name')||'').trim(),kind=String(data.get('kind')||''),status=String(data.get('status')||''),provider=String(data.get('provider')||'manual'),day=Number(data.get('day')),time=String(data.get('time')||''),reference=String(data.get('reference')||'').trim(),externalId=String(data.get('externalId')||reference).trim(),notes=String(data.get('notes')||'').trim(),cancellationPolicy=String(data.get('cancellationPolicy')||'').trim(),activityKey=String(data.get('activityKey')||''),priceValue=String(data.get('price')||'').trim(),priceAmount=priceValue===''?null:Number(priceValue);const linked=trip.activities.find(a=>a.key===activityKey);if(!name||name.length>80||!['transport','stay','activity','other'].includes(kind)||!['pending','confirmed','cancelled','resolved'].includes(status)||!['manual','airline','rail','hotel','activity','booking_platform','other'].includes(provider)||!Number.isInteger(day)||day<0||day>=daysBetween(trip.start,trip.end)||(time&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))||reference.length>100||externalId.length>200||notes.length>500||cancellationPolicy.length>1000||(priceAmount!==null&&(!Number.isFinite(priceAmount)||priceAmount<0||priceAmount>100000000))||(activityKey&&!linked&&activityKey!==existing?.activityKey)){$('.form-error').textContent='Enter a valid booking name and trip details.';return;}if(linked && !linked.custom){if(linked.id)trip.excluded=[...new Set([...(trip.excluded||[]),linked.id])];linked.id=null;linked.custom=true;}const booking={key:existing?.key || `booking-${crypto.randomUUID()}`,name,kind,status,day,time,reference,externalId,provider,lastCheckedAt:existing?.lastCheckedAt||'',notes,cancellationPolicy,activityKey,...(priceAmount!==null?{price:{amount:priceAmount,currency:'USD',confirmed:status==='confirmed'||status==='resolved'}}:{})};trip.bookings=trip.bookings.filter(b=>b.key!==key);trip.bookings.push(booking);const disruptions=[...(trip.disruptions||[])];const matching=disruptions.find(item=>item.bookingKey===booking.key&&item.kind==='cancellation'&&item.status!== 'resolved');if(status==='cancelled'&&!matching){disruptions.push(createDisruption({key:`disruption-${crypto.randomUUID()}`,kind:'cancellation',status:'open',severity:'critical',source:provider==='manual'? 'manual':'provider',bookingKey:booking.key,activityKey:booking.activityKey,day,title:`Cancelled booking: ${name}`,detail:'Review the booking and any linked plans, then mark it resolved.'}));}for(const item of disruptions){if(status!=='cancelled'&&item.bookingKey===booking.key&&item.kind==='cancellation'&&item.status!=='resolved'){item.status='resolved';item.resolvedAt=new Date().toISOString();}}trip.disruptions=disruptions;save();const showAll=bookingDayFilter==='day'&&day!==selectedDay;if(showAll)bookingDayFilter='all';finishModalUpdate('#bookings [data-action="add-booking"]',showAll?'Booking saved. Showing all trip days.':'Booking saved.');return;} if(e.target.id==='expense-form')return saveExpense(data); if(e.target.id==='group-member-form')return saveGroupMember(data); if(e.target.id==='traveler-form')return saveTraveler(data); if(e.target.id==='packing-form'){const name=String(data.get('item')||'').trim();if(!name){const feedback=$('#packing-feedback');if(feedback)feedback.textContent='Enter an item to add.';return;}if(name){trip.packing.push({key:crypto.randomUUID(),name,done:false});save();const input=$('#packing-form input[name=item]');if(input)input.value='';render();$('#packing-form input[name=item]')?.focus({preventScroll:true});}return;} if(e.target.id==='chat-form'){const q=String(data.get('question')).trim();return ask(q,{clearDraft:true});}
if(e.target.id==='trip-form'){
  const start=data.get('start'),end=data.get('end'),count=daysBetween(start,end),timeZone=String(data.get('timeZone')||'').trim();
  if(!validTimeZone(timeZone)){$('.form-error').textContent='Enter a valid timezone, such as Europe/Lisbon, or leave it blank.';return;}
  if(count<1||count>31){$('.form-error').textContent='Choose an end date on or after the start date, with a maximum trip length of 31 days.';return;}
  const previousDestination=trip.destination, shift=daysBetween(start,trip.start)-1;
  const linkedKeys=new Set(trip.bookings.map(b=>b.activityKey).filter(Boolean));
  const custom=trip.activities.filter(a=>a.custom).map(a=>linkedKeys.has(a.key)?{...a,day:a.day+shift}:a);
  const bookings=trip.bookings.map(b=>({...b,day:b.day+shift}));
  if((trip.stays||[]).some(stay=>stay.date<start||stay.date>=end)){$('.form-error').textContent='Remove or reset nightly stays outside the new date range before changing dates.';return;}
  if(custom.some(a=>a.day<0||a.day>=count)||trip.expenses.some(item=>item.day>=count)||bookings.some(item=>item.day<0||item.day>=count)){$('.form-error').textContent='Move or remove activities and bookings, or remove expenses, on days outside the new date range before changing dates.';return;}
  const destination=String(data.get('destinationSelected')||data.get('destination')||'').trim();
  trip={...trip,activities:custom,bookings,timeZone,destination,start,end,budget:Number(data.get('budget')),travelers:Number(data.get('travelers')),hotel:String(data.get('hotel')).trim(),hotelArea:String(data.get('hotelArea')).trim(),hotelCost:Number(data.get('hotelCost')),transport:String(data.get('transport')).trim(),transportCost:Number(data.get('transportCost')),interests:data.getAll('interests')};
  if(previousDestination.toLowerCase()!==trip.destination.toLowerCase()){trip.excluded=[];trip.weatherLocation=null;clearWeatherState();discardWeatherDraft=true;}
  nextRebuildReport=planItinerary(trip);
  trip.activities=[...nextRebuildReport.suggestions,...custom];
  nextRebuildReport={...nextRebuildReport,constraints:itineraryConstraintReport(trip)};
  selectedDay=Math.min(selectedDay,count-1);
}
  if(e.target.id==='activity-form'){ const day=Number(data.get('day')), key=String(data.get('key')), existing=trip.activities.find(a=>a.key===key); const time=String(data.get('time')), length=Number(data.get('duration')),name=String(data.get('name')||'').trim(),area=String(data.get('area')||'').trim(); if(!name || !area){$('.form-error').textContent='Enter an activity name and area.';return;} if(minutes(time)+length>1440){$('.form-error').textContent='Choose a duration that ends by midnight.';return;} const item={...(existing || {}),key:existing?.key || `custom-${crypto.randomUUID()}`,custom:true,name,day,time,duration:length,cost:data.get('cost')===''?null:Number(data.get('cost')),area,backup:String(data.get('backup')).trim(),category:existing?.category || 'Your activity',description:existing?.description || 'Added to your trip'}; if(existing?.id)trip.excluded=[...new Set([...(trip.excluded||[]),existing.id])]; item.id=null; if(existing && existing.area!==area){delete item.x;delete item.y;delete item.open;delete item.close;} trip.activities=trip.activities.filter(a=>a.key!==key); trip.activities.push(item);selectedDay=day; }
  save();if(nextRebuildReport)latestRebuildReport=nextRebuildReport;const isActivity=e.target.id==='activity-form';finishModalUpdate(isActivity?`[data-day="${selectedDay}"]`:'.heading-actions [data-action="edit-trip"]',isActivity?'Activity saved.':'Trip details saved.'); }));
document.addEventListener('input',e=>{
  if(e.target.matches('.landing-location-input, .place-name-input')){
    const field=e.target.dataset.locationField;
    if(!['boarding','destination','tripBoarding','tripDestination'].includes(field))return;
    const selectedName=field.endsWith('Boarding')?'boardingSelected':'destinationSelected';
    const selected=e.target.closest('form')?.querySelector('[name="'+selectedName+'"]') || e.target.closest('.route-field')?.querySelector('[type=hidden]');
    if(selected)selected.value='';
    const query=e.target.value;
    clearTimeout(routeSearchTimers[field]);
    renderRouteSuggestions(field,query,[]);
    routeSearchTimers[field]=setTimeout(()=>updateRouteSuggestions(field,query),180);
    return;
  }
  if(e.target.matches('#activity-form [name=day], #activity-form [name=duration], #activity-form [name=time]')) {
    const results=$('#slot-results');if(results)results.innerHTML='';
    const time=$('#activity-form [name=time]'),length=$('#activity-form [name=duration]'),hint=$('#activity-end-hint');
    if(time && length && hint)hint.textContent=`${activityEndHint(time.value,length.value)} Times use ${tripTimeZone(trip)}${trip.timeZone?'':' (device timezone)'}.`;
  }
  if(e.target.matches('#trip-form [name=start], #trip-form [name=end], #new-trip-form [name=start], #new-trip-form [name=end]')) {
    const form=e.target.form,hint=$('#trip-dates-hint');
    if(form && hint)hint.textContent=tripLengthHint(form.elements.namedItem('start').value,form.elements.namedItem('end').value);
  }
  if(e.target.matches('#packing-form [name=item]')){const feedback=$('#packing-feedback');if(feedback)feedback.textContent='';}
  if(e.target.matches('#delay-form [name=delay]')) {const preview=$('#delay-preview');if(preview && preview.innerHTML.trim())preview.textContent='Delay changed. Preview changes again before applying.';}
  if(e.target.matches('#currency-form input, #split-form input')) {const output=$(e.target.closest('form').id==='currency-form'?'#currency-result':'#split-result');if(output)output.textContent='';}
});
document.addEventListener('change',storageGuard(async e=>{if(e.target.matches('#automation-form [name="mode"]')){const limit=$('#automation-limit'),input=$('#automation-spending-limit');if(limit)limit.classList.toggle('is-active',e.target.value==='rebook_confirm');if(input)input.disabled=e.target.value!== 'rebook_confirm';return;}if(e.target.matches('[data-record-filter]')){const kind=e.target.dataset.recordFilter,value=e.target.value;if(!['bookings','expenses'].includes(kind)||!['all','day'].includes(value))return;if(kind==='bookings')bookingDayFilter=value;else expenseDayFilter=value;render();$(`[data-record-filter="${kind}"]`)?.focus({preventScroll:true});const status=$('#app-announcement');if(status)status.textContent=`Showing ${kind} for ${value==='all'?'all trip days':`day ${selectedDay+1}`}.`;return;}if(e.target.matches('#expense-form [name=payer]')){const participants=$('#split-participants'),help=$('#split-help');if(participants)participants.disabled=!e.target.value;if(help)help.textContent=e.target.value?'Select the travelers who share this expense.':'Choose a payer to enable the split.';return;}if(e.target.matches('[data-ai-choice]') && pendingProposal){const index=Number(e.target.dataset.aiChoice);if(Number.isInteger(index) && index>=0 && index<pendingProposal.proposal.activities.length){pendingProposal.selected=pendingProposal.targetKey?(e.target.checked?[index]:[]):e.target.checked?[...new Set([...pendingProposal.selected,index])]:pendingProposal.selected.filter(i=>i!==index);renderIdeasReview({focusIndex:index,scrollTop:e.target.closest?.('.ai-ideas-list')?.scrollTop ?? null,modalScrollTop:e.target.closest?.('.modal')?.scrollTop ?? null});}return;}if(e.target.matches('[data-pack-toggle]')){const item=trip.packing.find(a=>a.key===e.target.dataset.packToggle);if(item){item.done=e.target.checked;save();render();const checkbox=[...(document.querySelectorAll?.('[data-pack-toggle]') || [])].find(node=>node.dataset.packToggle===item.key);checkbox?.focus({preventScroll:true});}} if(e.target.matches('#backup-file')){const sequence=++importSequence,file=e.target.files?.[0];pendingImport=null;const status=$('#import-status');if(!file){status.textContent='';return;}try{if(file.size>2*1024*1024)throw new Error('Choose a backup smaller than 2 MB.');const contents=await file.text();const restored=parseBackup(contents);if(sequence!==importSequence || $('#backup-file')!==e.target)return;pendingImport=restored;status.innerHTML=`<div class="import-preview"><strong>${escape(restored.destination)}</strong><span>${escape(restored.start)} – ${escape(restored.end)} · ${restored.activities.length} activities</span><p>Restoring replaces the current trip stored on this device.</p><button type="button" class="button button-primary" data-action="apply-import">Restore this trip</button></div>`;}catch(error){if(sequence!==importSequence || $('#backup-file')!==e.target)return;status.textContent=error.message || 'Could not read this backup.';}}}));
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(sidebarOpen)setSidebarOpen(false,{restoreFocus:true});else closeModal();return;}
  if(e.key!=='Tab')return;
  const dialog=$('#modal-root .modal');
  if(!dialog)return;
  const controls=[...dialog.querySelectorAll('a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(node=>node.getClientRects().length);
  if(!controls.length)return;
  const first=controls[0],last=controls[controls.length-1];
  if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus();}
  else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus();}
});
render();

if(typeof window!=='undefined' && typeof window.fetch==='function') {
  const sequence=accountSequence;
  fetch(apiUrl('/api/account/session')).then(response=>response.ok?response.json():null).then(data=>{if(sequence===accountSequence && data?.email){updateHeroImage.reset();accountEmail=data.email;render();}}).catch(()=>{});
}
