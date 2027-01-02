import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dateKey, validPrice } from './inventory-feeds.js';
import { createOpsConnectors, currency, day, disruptionQuery, minute, quoteQuery, rulesQuery } from './ops-connectors.js';

const ok=body=>({status:200,body});
const fail=(status,error)=>({status,body:{error}});
const workflows=['quote','disruption','rules','price_change','payment','refund','policy_exception'];
const gates=workflows.slice(3);
const retention=90*day, interval=15*minute;
const duration=value=>Number.isInteger(value) && value>=0 && value<=7*86400;
const hash=value=>createHash('sha256').update(value).digest('hex');
const secret=value=>typeof value==='string' && /^[!-~]{32,256}$/.test(value);
const matches=(candidate,expected)=>Boolean(expected && secret(candidate) && timingSafeEqual(Buffer.from(hash(candidate),'hex'),Buffer.from(hash(expected),'hex')));
const publicCase=({creator,reviewer,...rest})=>rest;

function opsStore(directory,region,clock) {
  const path=join(directory,'ops.json');
  let state, tail=Promise.resolve();
  return (callback,write=false)=>{
    const operation=tail.then(async()=>{
      if(!state) {
        try {
          const loaded=JSON.parse(await readFile(path,'utf8'));
          if(loaded?.version!==1 || loaded.region!==region || !['cases','audit','baseline','monitors'].every(key=>Array.isArray(loaded[key])))throw Error('unknown ops store');
          state=loaded;
        } catch(error) {
          if(error.code!=='ENOENT')throw error;
          state={version:1,region,cases:[],audit:[],baseline:[],monitors:[]};
        }
      }
      const cutoff=clock()-retention;
      const next={...state,cases:state.cases.filter(item=>item.createdAt>=cutoff),
        audit:state.audit.filter(item=>item.at>=cutoff),baseline:state.baseline.filter(item=>item.at>=cutoff),
        monitors:state.monitors.filter(item=>item.createdAt>=cutoff)};
      const usable=write?structuredClone(next):next;
      const output=callback(usable);
      if(write && output?.status===200) {
        if(usable.audit.length>25000 || usable.cases.length>1000 || usable.baseline.length>1000 || usable.monitors.length>30)
          return fail(503,'pilot_capacity_reached');
        await mkdir(directory,{recursive:true,mode:0o700});
        const temp=join(directory,'.ops-'+randomUUID()+'.tmp');
        try {
          const file=await open(temp,'wx',0o600);
          try {await file.writeFile(JSON.stringify(usable));await file.sync();} finally {await file.close();}
          await rename(temp,path);
        } finally {await unlink(temp).catch(()=>{});}
        state=usable;
      }
      return output;
    });
    tail=operation.catch(()=>{});
    return operation;
  };
}

async function input(req) {
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return fail(415,'expected_json');
  if(Number(req.headers['content-length'])>4096)return fail(413,'request_too_large');
  const chunks=[];let size=0;
  try {
    for await(const chunk of req.iterator({destroyOnReturn:false})) {
      size+=chunk.length;
      if(size>4096)return fail(413,'request_too_large');
      chunks.push(chunk);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body==='object' && !Array.isArray(body)?ok(body):fail(400,'invalid_request');
  } catch {return fail(400,'invalid_request');}
}

function members(raw) {
  try {
    const entries=Object.entries(JSON.parse(raw));
    const entriesValid=entries.length<=100 && entries.every(([email,member])=>email===email.toLowerCase() &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && ['agent','reviewer'].includes(member?.role) && secret(member?.code));
    if(entriesValid && new Set(entries.map(([,member])=>member.code)).size===entries.length)return new Map(entries);
  } catch {}
  return new Map();
}
const mean=values=>({count:values.length,value:values.length?Math.round(values.reduce((sum,n)=>sum+n,0)/values.length):null});
function metrics(records) {
  const checked=records.filter(row=>row.unsupported!=null);
  const quotes=records.filter(row=>row.accurate!=null);
  const triaged=records.filter(row=>row.escalated!=null);
  const rate=(rows,key)=>({count:rows.length,value:rows.length?rows.filter(row=>row[key]).length/rows.length:null});
  return {handleSeconds:mean(records.flatMap(row=>row.handleSeconds==null?[]:[row.handleSeconds])),
    quoteAccuracy:rate(quotes,'accurate'),rebookingSeconds:mean(records.flatMap(row=>row.rebookingSeconds==null?[]:[row.rebookingSeconds])),
    unsupportedRate:rate(checked,'unsupported'),escalationRate:rate(triaged,'escalated')};
}

export function createOps({env,fetchImpl,clock=Date.now}) {
  const staff=members(env.TRAVELPILOT_OPS_MEMBERS);
  const connector=createOpsConnectors({env,fetchImpl,clock});
  const configReady=Boolean(connector.region && staff.size);
  const bridge=env.TRAVELPILOT_OPS_BRIDGE_TOKEN;
  const configuredThreshold=Number(env.TRAVELPILOT_OPS_MIN_CONFIDENCE ?? 90);
  const threshold=Number.isInteger(configuredThreshold) && configuredThreshold>=80 && configuredThreshold<=100?configuredThreshold:100;
  const store=opsStore(env.TRAVELPILOT_OPS_DIR || join(homedir(),'.travelpilot','ops'),connector.region,clock);
  const dateNow=()=>dateKey(clock());
  let attempts=[], inFlight=0, polling=false;

  function identify(req,email) {
    const owner=req.headers['x-travelpilot-ops-email'];
    if(owner!==undefined) {
      if(!secret(bridge) || !matches(req.headers['x-travelpilot-ops-bridge'],bridge))return null;
      email=owner;
    }
    const member=staff.get(email);
    const code=req.headers['x-travelpilot-ops-code'];
    return member && matches(code,member.code)?{id:hash(email),role:member.role}:null;
  }
  function event(state,entry) {state.audit.push({at:clock(),...entry});}
  async function tool(kind,query,id,actor) {
    const callId=randomUUID();
    const logged=await store(state=>{event(state,{event:'tool_started',kind,callId,id,actor});return ok(null);},true);
    if(logged.status!==200)throw Error('audit unavailable');
    let report;
    try {report=await connector.lookup(kind,query);}
    catch {report={status:'source_unverified'};}
    const completed=await store(state=>{event(state,{event:'tool_finished',kind,callId,id,actor,result:report.status});return ok(null);},true);
    if(completed.status!==200)throw Error('audit unavailable');
    return report;
  }
  const record=(id,type,creator,criteria)=>({id,type,creator,criteria,createdAt:clock(),state:'escalated',confidence:0,reason:'Check manually with the source.'});
  const evidence=(item,index=0)=>[item.flightStatus,item.rule,item.offers?.[index]].filter(Boolean);
  const fresh=(item,index)=>evidence(item,index).every(value=>value.freshUntil>clock());
  function attachOffers(item,report) {
    item.offers=report.value || [];
    item.confidence=item.offers.reduce((max,offer)=>Math.max(max,offer.confidence),item.flightStatus?50:0);
    if(!item.offers.length) {
      item.reason='No verified offers. Check availability and price with the supplier.';
    } else if(item.offers.some((offer,index)=>offer.confidence>=threshold && fresh(item,index))) {
      item.state='pending';
      item.reason='Independent review required before using a live price or traveler draft.';
    } else item.reason='Evidence is below the pilot threshold or has already expired. Escalate to the supplier.';
  }
  async function save(item) {
    return store(state=>{
      state.cases.push(item);
      event(state,{event:'case_created',id:item.id,actor:item.creator,result:item.state});
      return ok({item:publicCase(item)});
    },true);
  }
  async function triage(query,creator,{monitorId,claim}={}) {
    const id=randomUUID();
    const status=await tool('status',query.criteria,id,creator);
    const flightStatus=status.value;
    if(flightStatus && !['delayed','cancelled'].includes(flightStatus.state)) {
      if(!monitorId)return ok({flightStatus});
      return store(state=>{
        const monitor=state.monitors.find(row=>row.id===monitorId && row.claim===claim);
        if(monitor)monitor.lastState=flightStatus.state;
        return ok(null);
      },true);
    }
    const incident=flightStatus?.state || 'source_unverified';
    if(monitorId && (await store(state=>state.monitors.find(row=>row.id===monitorId && row.claim===claim)?.lastState))===incident)return ok(null);
    const item=record(id,'disruption',creator,query.criteria);
    if(monitorId)item.monitorId=monitorId;
    item.party=query.quote.party;
    item.originalAmount=query.originalAmount;
    if(flightStatus) {
      item.flightStatus=flightStatus;
      const alternatives=await tool('inventory',{...query.quote,excludeFlight:query.criteria.flight},id,creator);
      attachOffers(item,alternatives);
    } else item.reason='Flight status could not be verified. Use the airline or airport feed and review the affected booking.';
    if(!monitorId)return save(item);
    return store(state=>{
      const monitor=state.monitors.find(row=>row.id===monitorId && row.claim===claim);
      if(!monitor)return ok(null);
      monitor.lastState=incident;
      state.cases.push(item);
      event(state,{event:'case_created',id,actor:creator,result:item.state});
      return ok(null);
    },true);
  }

  async function tick() {
    if(!configReady || !connector.capabilities.includes('status') || polling || inFlight>=2)return;
    polling=true;
    try {
      const claimed=await store(state=>{
        const row=state.monitors.find(item=>item.nextAt<=clock() && item.query.criteria.start>=dateNow());
        if(!row)return {status:204};
        row.nextAt=clock()+interval;
        row.claim=randomUUID();
        return ok(row);
      },true);
      if(claimed.status===200 && claimed.body) {
        const {creator,query,id,claim}=claimed.body;
        inFlight++;
        try {await triage(query,creator,{monitorId:id,claim});} finally {inFlight--;}
      }
    } finally {polling=false;}
  }

  async function handle(req,path,email) {
    const action=path==='/api/ops'?'list':path.slice('/api/ops/'.length);
    if(!['list','quote','disruption','rules','gate','decide','outcome','baseline','monitor','unmonitor'].includes(action))return fail(404,'invalid_request');
    if(req.method!==(action==='list'?'GET':'POST'))return fail(405,'method_not_allowed');
    if(!configReady)return fail(503,'ops_not_configured');
    if(!email && req.headers['x-travelpilot-ops-email']===undefined)return fail(401,'sign_in_required');
    const ip=req.socket.remoteAddress || 'unknown', now=clock();
    attempts=attempts.filter(entry=>entry.at>now-minute);
    if(attempts.length>=240 || attempts.filter(entry=>entry.ip===ip).length>=120)return fail(429,'rate_limited');
    attempts.push({ip,at:now});
    const actor=identify(req,email);
    if(!actor)return fail(403,'ops_access_denied');
    if(action==='list')return store(state=>ok({role:actor.role,region:connector.region,threshold,capabilities:connector.capabilities,
      items:state.cases.slice(-100).reverse().map(item=>({...publicCase(item),own:item.creator===actor.id})),
      monitors:state.monitors.map(({id,query,lastState,nextAt})=>({id,criteria:query.criteria,party:query.quote.party,lastState,nextAt,ended:query.criteria.start<dateNow()})),
      audit:state.audit.slice(-100).reverse().map(({actor:by,...row})=>({...row,own:by===actor.id})),
      metrics:{baseline:metrics(state.baseline),pilot:metrics(state.cases.map(item=>({
        ...item.outcome,escalated:Boolean(item.state==='escalated' || item.outcome?.escalated===true
          || (item.state==='pending' && item.offers && !item.offers.some((offer,index)=>offer.confidence>=threshold && fresh(item,index)))),
      })))},
    }));
    const parsed=await input(req);
    if(parsed.status!==200)return parsed;
    const data=parsed.body;
    if(['quote','disruption','rules'].includes(action)) {
      const query=action==='quote'?quoteQuery(data,now):action==='disruption'?disruptionQuery(data,now):rulesQuery(data,now);
      if(!query)return fail(400,'invalid_criteria');
      if(inFlight>=2)return fail(429,'rate_limited');
      inFlight++;
      try {
        if(action==='disruption')return await triage(query,actor.id);
        const item=record(randomUUID(),action,actor.id,query);
        const report=await tool(action==='quote'?'inventory':'rules',query,item.id,actor.id);
        if(action==='quote')attachOffers(item,report);
        else if(report.status==='verified')Object.assign(item,{state:'reference',confidence:100,rule:report.value,reason:'Review the cited authority before advising travelers.'});
        else item.reason='No verified rule or closure information. Contact the official authority before advising travelers.';
        return await save(item);
      } finally {inFlight--;}
    }
    if(action==='monitor') {
      const query=disruptionQuery(data,now);
      if(!query)return fail(400,'invalid_criteria');
      if(!connector.capabilities.includes('status'))return fail(503,'status_not_configured');
      return store(state=>{
        if(state.monitors.some(row=>Object.entries(query.criteria).every(([key,value])=>row.query.criteria[key]===value)))
          return fail(409,'monitor_exists');
        const id=randomUUID();
        state.monitors.push({id,creator:actor.id,query,createdAt:now,nextAt:now,lastState:null});
        event(state,{id,actor:actor.id,event:'monitor_added'});
        return ok({id});
      },true);
    }
    if(action==='unmonitor')return store(state=>{
      if(!state.monitors.some(row=>row.id===data.id))return fail(404,'case_not_found');
      state.monitors=state.monitors.filter(row=>row.id!==data.id);
      event(state,{id:data.id,actor:actor.id,event:'monitor_removed'});
      return ok({id:data.id});
    },true);
    if(action==='gate') {
      const {type,currency:ccy,amount,previousAmount,reason,relatedCase}=data;
      const priced=type!=='policy_exception';
      if(!gates.includes(type) || !['supplier_update','customer_request','policy_review','other'].includes(reason) ||
        (priced && (!currency(ccy) || !validPrice(amount))) || (type==='price_change' && (!validPrice(previousAmount) || amount===previousAmount)))return fail(400,'invalid_criteria');
      const criteria={reason,...(priced?{currency:ccy,amount}:{}),...(type==='price_change'?{previousAmount}:{})};
      const item=record(randomUUID(),type,actor.id,criteria);
      Object.assign(item,{state:'pending',reason:'Independent review required. Verify the case against your booking or finance system.'});
      if(relatedCase) {
        if(typeof relatedCase!=='string' || !(await store(state=>state.cases.some(row=>row.id===relatedCase))))return fail(400,'invalid_criteria');
        item.relatedCase=relatedCase;
      }
      return save(item);
    }
    if(action==='baseline') {
      const {handleSeconds,rebookingSeconds,accurate,unsupported,escalated}=data;
      if(!duration(handleSeconds) || (rebookingSeconds!=null && !duration(rebookingSeconds)) ||
        (accurate!=null && typeof accurate!=='boolean') || typeof unsupported!=='boolean' || typeof escalated!=='boolean')
        return fail(400,'invalid_measurement');
      return store(state=>{
        state.baseline.push({at:now,handleSeconds,rebookingSeconds,accurate,unsupported,escalated});
        event(state,{actor:actor.id,event:'baseline_added'});
        return ok({});
      },true);
    }
    return store(state=>{
      const item=state.cases.find(row=>row.id===data.id);
      if(!item)return fail(404,'case_not_found');
      if(action==='decide') {
        if(actor.role!=='reviewer' || actor.id===item.creator)return fail(403,'independent_review_required');
        if(item.state!=='pending')return fail(409,'case_not_pending');
        if(!['approved','rejected','escalated'].includes(data.decision))return fail(400,'invalid_request');
        if(data.decision==='approved') {
          if(data.verified!==true)return fail(400,'verification_required');
          if(item.offers) {
            if(!Number.isInteger(data.offer) || !item.offers[data.offer])return fail(400,'invalid_offer');
            if(item.offers[data.offer].confidence<threshold)return fail(409,'confidence_too_low');
            if(!fresh(item,data.offer))return fail(409,'evidence_expired');
            item.selected=data.offer;
          }
        }
        Object.assign(item,{state:data.decision,reviewer:actor.id,reviewedAt:clock()});
        event(state,{id:item.id,actor:actor.id,event:'decision',result:item.state});
      } else {
        const {handleSeconds,actualAmount,unsupported,escalated,rebooked}=data;
        const offer=item.offers?.[item.selected];
        if(item.state==='pending' || item.outcome)return fail(409,'outcome_not_available');
        if(!duration(handleSeconds) || typeof unsupported!=='boolean' || typeof escalated!=='boolean' ||
          typeof rebooked!=='boolean' || (actualAmount!=null && (item.type!=='quote' || !offer || !validPrice(actualAmount))) ||
          (rebooked && (item.type!=='disruption' || !item.flightStatus)))return fail(400,'invalid_measurement');
        item.outcome={handleSeconds,unsupported,escalated,accurate:actualAmount==null?null:actualAmount===offer.amount,
          rebookingSeconds:rebooked?Math.floor((clock()-item.createdAt)/1000):null};
        event(state,{id:item.id,actor:actor.id,event:'outcome_recorded'});
      }
      return ok({item:publicCase(item)});
    },true);
  }
  return {handle,tick};
}
