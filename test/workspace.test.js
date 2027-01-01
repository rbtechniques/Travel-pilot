import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultTrip,buildItinerary} from '../planner.js';
import {backupText,parseBackup} from '../portability.js';
import {decodeTripStorage,encodeTripStorage,writeTripStorage,TripStorageError,TRIP_STORAGE_KEY} from '../workspace.js';

function sample(){const trip=structuredClone(defaultTrip);trip.activities=buildItinerary(trip);return trip;}

test('single-trip data remains readable and multiple trips stay in one atomic record',()=>{
  const first=sample(),second={...sample(),destination:'Kyoto, Japan'};
  assert.deepEqual(decodeTripStorage(JSON.stringify(first)),{trip:first,workspace:null});
  const workspace={version:1,activeId:'new',others:[{id:'old',trip:first}]};
  const raw=encodeTripStorage(second,workspace),decoded=decodeTripStorage(raw);
  assert.deepEqual(decoded.trip,second);
  assert.deepEqual(decoded.workspace,workspace);
  assert.equal(parseBackup(backupText(decoded.trip)).destination,'Kyoto, Japan');
  assert.doesNotMatch(backupText(decoded.trip),/_workspace|Lisbon, Portugal/);
});

test('storage rejects stale writes, malformed workspaces and quota failures without replacing data',()=>{
  const trip=sample();let raw=JSON.stringify(trip);
  const storage={getItem:key=>key===TRIP_STORAGE_KEY?raw:null,setItem:(key,value)=>{raw=value;}};
  const expected=raw;
  const saved=writeTripStorage(storage,expected,{...trip,destination:'New'},null);
  assert.equal(raw,saved);
  assert.throws(()=>writeTripStorage(storage,expected,trip,null),/another tab/);
  assert.equal(raw,saved);
  assert.throws(()=>decodeTripStorage('{broken'),TripStorageError);
  assert.throws(()=>decodeTripStorage(JSON.stringify({...trip,_workspace:{version:1,activeId:'x',others:[{id:'x',trip}]}})),TripStorageError);
  const full={getItem:()=>raw,setItem:()=>{throw new Error('quota');}};
  assert.throws(()=>writeTripStorage(full,raw,trip,null),/could not be saved/);
  assert.equal(raw,saved);
});
