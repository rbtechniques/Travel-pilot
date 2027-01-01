export const TRIP_STORAGE_KEY='travelpilot-trip';
export const TRIP_LIMIT=30;

export class TripStorageError extends Error {
  constructor(message){super(message);this.name='TripStorageError';}
}
function isTrip(trip) {
  return Boolean(trip && typeof trip==='object' && !Array.isArray(trip) && typeof trip.destination==='string' && typeof trip.start==='string' && typeof trip.end==='string' && Array.isArray(trip.activities) && Array.isArray(trip.interests));
}
export function decodeTripStorage(raw) {
  if(raw===null)return {trip:null,workspace:null};
  let stored;
  try{stored=JSON.parse(raw);}catch{throw new TripStorageError('Saved trip data could not be read.');}
  if(!isTrip(stored))throw new TripStorageError('Saved trip data could not be read.');
  const { _workspace:workspace, ...trip }=stored;
  if(workspace!==undefined){
    if(!workspace || workspace.version!==1 || typeof workspace.activeId!=='string' || !workspace.activeId || !Array.isArray(workspace.others) || workspace.others.length>=TRIP_LIMIT)throw new TripStorageError('Saved trip list could not be read.');
    const ids=new Set([workspace.activeId]);
    for(const entry of workspace.others){
      if(!entry || typeof entry.id!=='string' || !entry.id || ids.has(entry.id) || !isTrip(entry.trip) || Object.hasOwn(entry.trip,'_workspace'))throw new TripStorageError('Saved trip list could not be read.');
      ids.add(entry.id);
    }
  }
  return {trip,workspace:workspace || null};
}
export function encodeTripStorage(trip,workspace) {
  const { _workspace:ignored, ...active }=trip;
  return JSON.stringify(workspace?{...active,_workspace:workspace}:active);
}
export function writeTripStorage(storage,expected,trip,workspace) {
  try {
    if(storage.getItem(TRIP_STORAGE_KEY)!==expected)throw new TripStorageError('This trip changed in another tab. Reload before making changes.');
    const raw=encodeTripStorage(trip,workspace);
    storage.setItem(TRIP_STORAGE_KEY,raw);
    return raw;
  } catch(error){if(error instanceof TripStorageError)throw error;throw new TripStorageError('Your change could not be saved on this device.');}
}
