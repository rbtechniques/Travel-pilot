import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInventoryFeeds, dateKey, inventoryQuery, validPrice } from './inventory-feeds.js';

const intervals=[1,6,24], minute=60000, hour=60*minute;
const idPattern=/^[0-9a-f-]{36}$/;
const actions=['search','create','update','pause','resume','check','remove','read'];
const result=(status,error)=>({status,body:{error}});
const ok=body=>({status:200,body});

function inventoryStore(directory) {
  const path=join(directory,'inventory.json');
  let state, end=Promise.resolve();
  return (callback,write=false)=>{
    const operation=end.then(async()=>{
      if(!state) {
        try {
          const loaded=JSON.parse(await readFile(path,'utf8'));
          if(loaded?.version!==1 || !Array.isArray(loaded.watches) || !Array.isArray(loaded.alerts))throw Error('unknown inventory store');
          state=loaded;
        } catch(error) {
          if(error.code!=='ENOENT')throw error;
          state={version:1,watches:[],alerts:[]};
        }
      }
      const next=write?structuredClone(state):state;
      const output=callback(next);
      if(write && output?.status===200) {
        await mkdir(directory,{recursive:true,mode:0o700});
        const temp=join(directory,'.inventory-'+randomUUID()+'.tmp');
        try {
          const file=await open(temp,'wx',0o600);
          try {await file.writeFile(JSON.stringify(next));await file.sync();} finally {await file.close();}
          await rename(temp,path);
        } finally {await unlink(temp).catch(()=>{});}
        state=next;
      }
      return output;
    });
    end=operation.catch(()=>{});
    return operation;
  };
}

async function readInput(req) {
  if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return result(415,'expected_json');
  const chunks=[];let size=0;
  try {
    if(Number(req.headers['content-length'])>4096)return result(413,'request_too_large');
    for await(const chunk of req.iterator({destroyOnReturn:false})) {
      size+=chunk.length;
      if(size>4096)return result(413,'request_too_large');
      chunks.push(chunk);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body==='object' && !Array.isArray(body)?ok(body):result(400,'invalid_request');
  } catch {return result(400,'invalid_request');}
}
const publicRecord=({owner,below,...record})=>record;

export function createInventory({env,fetchImpl,clock=Date.now}) {
  const feeds=createInventoryFeeds({env,fetchImpl,clock});
  const store=inventoryStore(env.TRAVELPILOT_INVENTORY_DIR || join(homedir(),'.travelpilot','inventory'));
  const secret=env.TRAVELPILOT_INVENTORY_BRIDGE_TOKEN?.trim();
  const expected=/^[!-~]{32,256}$/.test(secret || '')?Buffer.from('Bearer '+secret):null;
  const running=new Set();
  let recent=[], inFlight=0, polling=false;
  const expired=watch=>watch.query.start<dateKey(clock());

  function identify(req,email) {
    const remote=req.headers['x-travelpilot-inventory-owner'];
    if(remote===undefined)return email?'node:'+email:null;
    if(!expected || typeof remote!=='string' || !/^[a-z0-9-]{1,50}:[1-9]\d{0,19}$/.test(remote))return null;
    const received=Buffer.from(req.headers.authorization || '');
    return received.length===expected.length && timingSafeEqual(received,expected)?'php:'+remote:null;
  }

  function feedAvailable(query) {
    const feed=feeds.config[query.category];
    return Boolean(feed && (!feed.currency || feed.currency===query.currency));
  }

  async function lookup(owner,query,scheduled=false) {
    if(!feedAvailable(query))return result(503,'feed_unavailable');
    const now=clock();
    recent=recent.filter(entry=>entry.at>now-minute);
    if(inFlight>=(scheduled?3:2) || recent.length>=30 || (!scheduled && (recent.filter(entry=>!entry.scheduled).length>=20 || recent.filter(entry=>entry.owner===owner && !entry.scheduled).length>=8)))
      return result(429,'rate_limited');
    inFlight++;
    recent.push({owner,scheduled,at:now});
    try {return ok(await feeds.lookup(query));}
    catch {return result(502,'provider_unavailable');}
    finally {inFlight--;}
  }

  async function check(owner,id,{scheduled=false}={}) {
    const claim=await store(state=>{
      const watch=state.watches.find(item=>item.owner===owner && item.id===id);
      if(!watch)return result(404,'watch_not_found');
      const now=clock();
      if(watch.paused || expired(watch) || (scheduled && watch.nextAt>now))return result(409,'watch_inactive');
      if(running.has(id) || (!scheduled && watch.lastAttemptAt!==null && watch.lastAttemptAt>now-minute))return result(429,'check_too_soon');
      running.add(id);
      return ok(watch);
    });
    if(claim.status!==200)return claim;
    try {
      const response=await lookup(owner,claim.body.query,scheduled);
      if(response.status===429)return response;
      return await store(state=>{
        const watch=state.watches.find(item=>item.owner===owner && item.id===id);
        // A pause, resume or deletion made during the provider call wins.
        if(!watch || watch.revision!==claim.body.revision || expired(watch))return result(409,'watch_inactive');
        const now=clock();
        const report=response.status===200?response.body:null;
        const best=report?.offers[0];
        watch.status=report?.status ?? response.body.error;
        watch.lastAttemptAt=now;
        watch.nextAt=now+(report ? watch.intervalHours*hour : 5*minute);
        if(best) {
          const quote={...best,source:report.source,observedAt:report.observedAt};
          const below=best.amount<=watch.target;
          if(below && (!watch.below || watch.quote?.source!==quote.source)) {
            state.alerts.unshift({id:randomUUID(),owner,watchId:id,query:watch.query,target:watch.target,quote,createdAt:now,read:false});
            const obsolete=state.alerts.filter(alert=>alert.owner===owner).slice(50);
            if(obsolete.length) {
              const ids=new Set(obsolete.map(alert=>alert.id));
              state.alerts=state.alerts.filter(alert=>!ids.has(alert.id));
            }
          }
          watch.quote=quote;
          watch.below=below;
        }
        return ok({watch:publicRecord(watch)});
      },true);
    } finally {running.delete(id);}
  }

  async function tick() {
    if(polling)return;
    polling=true;
    try {
      const due=await store(state=>state.watches.filter(watch=>!watch.paused && !expired(watch) && watch.nextAt<=clock())
        .sort((a,b)=>a.nextAt-b.nextAt).slice(0,5));
      for(const {owner,id} of due) {
        const response=await check(owner,id,{scheduled:true});
        if(response.status===429 && response.body.error==='rate_limited')break;
      }
    } finally {polling=false;}
  }

  async function handle(req,pathname,email) {
    const action=pathname==='/api/inventory'?'list':pathname.slice('/api/inventory/'.length);
    if(action!=='list' && !actions.includes(action))return result(404,'invalid_request');
    if(req.method!==(action==='list'?'GET':'POST'))return result(405,'method_not_allowed');
    const owner=identify(req,email);
    if(!owner)return result(401,'sign_in_required');
    if(action==='list')return store(state=>ok({
      feeds:feeds.config,
      watches:state.watches.filter(watch=>watch.owner===owner).map(watch=>({...publicRecord(watch),expired:expired(watch)})),
      alerts:state.alerts.filter(alert=>alert.owner===owner).map(publicRecord),
    }));
    const input=await readInput(req);
    if(input.status!==200)return input;
    const {query:raw,target,intervalHours,id,revision}=input.body;
    if(action==='search' || action==='create' || action==='update') {
      const query=inventoryQuery(raw,clock());
      if(!query)return result(400,'invalid_search');
      if(!feedAvailable(query))return result(503,'feed_unavailable');
      if(action==='search')return lookup(owner,query);
      if(!validPrice(target) || !intervals.includes(intervalHours))return result(400,'invalid_target');
      if(action==='update' && (typeof id!=='string' || !idPattern.test(id) || !Number.isSafeInteger(revision) || revision<0))return result(400,'invalid_request');
      return store(state=>{
        const owned=state.watches.filter(watch=>watch.owner===owner);
        if(action==='update') {
          const watch=owned.find(item=>item.id===id);
          if(!watch)return result(404,'watch_not_found');
          if(watch.revision!==revision)return result(409,'watch_changed');
          if(owned.some(item=>item.id!==id && item.target===target && JSON.stringify(item.query)===JSON.stringify(query)))return result(409,'watch_exists');
          const criteriaChanged=JSON.stringify(watch.query)!==JSON.stringify(query);
          const targetChanged=watch.target!==target;
          const intervalChanged=watch.intervalHours!==intervalHours;
          if(!criteriaChanged && !targetChanged && !intervalChanged)return ok({watch:publicRecord(watch)});
          Object.assign(watch,{query,target,intervalHours,revision:watch.revision+1});
          if(criteriaChanged) {
            watch.quote=null;
            watch.lastAttemptAt=null;
            watch.status='pending';
          }
          if(criteriaChanged || targetChanged) {
            watch.below=false;
            watch.nextAt=clock();
          } else if(watch.lastAttemptAt!==null) {
            // Preserve the shorter retry schedule after a failed check.
            const regular=watch.lastAttemptAt+intervalHours*hour;
            watch.nextAt=['provider_unavailable','feed_unavailable'].includes(watch.status)?Math.min(watch.nextAt,regular):regular;
          }
          return ok({watch:publicRecord(watch)});
        }
        if(owned.length>=20)return result(409,'watch_limit');
        if(state.watches.length>=250)return result(503,'inventory_capacity');
        if(owned.some(watch=>watch.target===target && JSON.stringify(watch.query)===JSON.stringify(query)))return result(409,'watch_exists');
        const now=clock();
        const watch={owner,id:randomUUID(),query,target,intervalHours,paused:false,revision:0,nextAt:now,lastAttemptAt:null,status:'pending',quote:null,below:false};
        state.watches.push(watch);
        return ok({watch:publicRecord(watch)});
      },true);
    }
    if(action==='read')return store(state=>{
      for(const alert of state.alerts)if(alert.owner===owner)alert.read=true;
      return ok({ok:true});
    },true);
    if(typeof id!=='string' || !idPattern.test(id))return result(400,'invalid_request');
    if(action==='check')return check(owner,id);
    return store(state=>{
      const watch=state.watches.find(item=>item.owner===owner && item.id===id);
      if(!watch)return result(404,'watch_not_found');
      if(action==='remove') {
        state.watches=state.watches.filter(item=>item!==watch);
        state.alerts=state.alerts.filter(alert=>alert.watchId!==id);
      } else {
        if(expired(watch))return result(409,'watch_inactive');
        if(action==='resume' && !feedAvailable(watch.query))return result(503,'feed_unavailable');
        if(watch.paused===(action==='resume')) {
          watch.paused=action==='pause';
          watch.revision++;
          if(!watch.paused)watch.nextAt=clock();
        }
      }
      return ok({ok:true});
    },true);
  }
  return {handle,tick};
}
