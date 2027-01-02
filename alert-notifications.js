export function alertIdentity(alert) {
  return [
    alert.group||'',
    alert.kind||'',
    alert.message||'',
    alert.date||'',
    alert.bookingKey||'',
    alert.disruptionKey||'',
    Number.isInteger(alert.day)?String(alert.day):'',
  ].join('|');
}

export function newAlertNotifications(previous, current) {
  const seen=new Set((previous||[]).map(alertIdentity));
  return (current||[]).filter(alert=>!seen.has(alertIdentity(alert)));
}

export function notificationSupported(globalObject=globalThis) {
  return Boolean(globalObject.Notification && typeof globalObject.Notification.requestPermission==='function');
}

export function notificationPermission(globalObject=globalThis) {
  if(!notificationSupported(globalObject))return 'unsupported';
  return globalObject.Notification.permission||'default';
}

export async function requestNotificationPermission(globalObject=globalThis) {
  if(!notificationSupported(globalObject))return 'unsupported';
  try{return await globalObject.Notification.requestPermission();}
  catch{return 'denied';}
}

export function sendTravelNotification(alert,globalObject=globalThis) {
  if(!notificationSupported(globalObject)||globalObject.Notification.permission!=='granted')return false;
  if(typeof document!=='undefined'&&document.visibilityState==='visible')return false;
  try{
    new globalObject.Notification('TravelPilot: '+(alert.message||'Trip alert'),{
      body:alert.detail||'Review this update in your itinerary.',
      tag:alertIdentity(alert).slice(0,200),
    });
    return true;
  }catch{return false;}
}
