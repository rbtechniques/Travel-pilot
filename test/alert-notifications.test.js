import test from 'node:test';
import assert from 'node:assert/strict';
import { alertIdentity, newAlertNotifications, notificationSupported, notificationPermission, requestNotificationPermission, sendTravelNotification } from '../alert-notifications.js';

test('notifications identify and isolate newly appearing alerts',()=>{
  const previous=[{group:'Bookings',kind:'booking',message:'Cancelled booking: Train',bookingKey:'train'}];
  const current=[...previous,{group:'Weather',kind:'Weather',message:'2027-05-12: Thunderstorms forecast',date:'2027-05-12'}];
  const fresh=newAlertNotifications(previous,current);
  assert.equal(fresh.length,1);
  assert.equal(fresh[0].message,'2027-05-12: Thunderstorms forecast');
  assert.deepEqual(newAlertNotifications(current,current),[]);
  assert.match(alertIdentity(fresh[0]),/Weather/);
});

test('browser notification support and permission are guarded',async()=>{
  assert.equal(notificationSupported({}),false);
  assert.equal(notificationPermission({}),'unsupported');
  assert.equal(await requestNotificationPermission({}),'unsupported');
  let permission='default';
  const fake={Notification:Object.assign(function(){},{permission:'granted',requestPermission:async()=>{permission='granted';return permission;}})};
  assert.equal(notificationSupported(fake),true);
  assert.equal(notificationPermission(fake),'granted');
  assert.equal(await requestNotificationPermission(fake),'granted');
  assert.equal(sendTravelNotification({message:'Train cancelled',detail:'Review the booking'},fake),true);
});
