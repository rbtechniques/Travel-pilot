import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderAdapterRegistry, applyBookingRefresh, AdapterError } from '../provider-adapters.js';

test('adapter registry exposes capabilities and a real weather adapter',async()=>{
  const registry=createProviderAdapterRegistry({
    now:()=>Date.parse('2027-01-02T12:00:00Z'),
    fetchImpl:async url=>{
      const requested=new URL(url);
      if(requested.hostname==='geocoding-api.open-meteo.com')return Response.json({results:[{name:'Lisbon',admin1:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timezone:'Europe/Lisbon'}]});
      return Response.json({timezone:'Europe/Lisbon',daily:{time:['2027-05-12'],weather_code:[0],temperature_2m_max:[20],temperature_2m_min:[12],precipitation_probability_max:[10],precipitation_sum:[0],wind_speed_10m_max:[12]}});
    },
  });
  assert.equal(registry.get('open_meteo').forecast,true);
  assert.equal(registry.get('airline').bookingStatus,false);
  assert.equal(registry.get('unknown'),null);
  const locations=await registry.searchLocations('Lisbon');
  assert.equal(locations[0].name,'Lisbon');
  const forecast=await registry.fetchForecast(locations[0],{now:Date.parse('2027-01-02T12:00:00Z')});
  assert.equal(forecast.days[0].date,'2027-05-12');
});

test('manual refresh records checks while live provider status remains unavailable',async()=>{
  const registry=createProviderAdapterRegistry({now:()=>Date.parse('2027-01-02T12:00:00Z')});
  const manual=await registry.refreshBooking({key:'hotel-1',provider:'manual',status:'confirmed'});
  assert.equal(manual.ok,true);
  assert.equal(manual.live,false);
  assert.equal(manual.checkedAt,'2027-01-02T12:00:00.000Z');
  const airline=await registry.refreshBooking({key:'flight-1',provider:'airline',status:'confirmed'});
  assert.equal(airline.ok,false);
  assert.equal(airline.bookingStatusKnown,false);
  assert.equal(airline.error,'live_status_unavailable');
  await assert.rejects(registry.refreshBooking(null),error=>error instanceof AdapterError&&error.code==='invalid_booking');
});

test('configured provider status and actions use fixed server endpoints',async()=>{
  const registry=createProviderAdapterRegistry({
    statusUrl:'https://provider.example/status',
    actionUrl:'https://provider.example/action',
    apiKey:'fixture-provider-key',
    fetchImpl:async(url,options)=>{
      const body=JSON.parse(options.body);
      if(String(url).includes('/status'))return Response.json({status:'cancelled',delayMinutes:0});
      return Response.json({result:{status:'requested',action:body.action}});
    },
  });
  const refreshed=await registry.refreshBooking({key:'flight-1',provider:'airline',status:'confirmed'});
  assert.equal(refreshed.live,true);
  assert.equal(refreshed.status,'cancelled');
  const action=await registry.performAction({key:'flight-1',provider:'airline',status:'confirmed'},'cancel',{confirmed:true});
  assert.equal(action.result.status,'requested');
  await assert.rejects(registry.performAction({key:'flight-1',provider:'airline'},'cancel',{confirmed:false}),error=>error.code==='confirmation_required');
});

test('adapter refresh can update a booking and create a cancellation disruption without inventing provider status',()=>{
  const trip={bookings:[{key:'train-1',name:'Train',kind:'transport',status:'confirmed',day:0,activityKey:'walk'}],activities:[{key:'walk',name:'Walk',day:0}],disruptions:[]};
  const result={ok:true,adapter:'manual',checkedAt:'2027-01-02T12:00:00.000Z',status:'confirmed',bookingStatusKnown:true,live:false,disruption:null};
  const unchanged=applyBookingRefresh(trip,'train-1',result);
  assert.equal(unchanged.booking.lastCheckedAt,result.checkedAt);
  assert.equal(unchanged.disruption,null);
  const cancelled=applyBookingRefresh(trip,'train-1',{...result,status:'cancelled'});
  assert.equal(cancelled.booking.status,'cancelled');
  assert.equal(cancelled.disruption.kind,'cancellation');
  assert.equal(cancelled.disruption.bookingKey,'train-1');
});
