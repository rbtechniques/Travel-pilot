import test from 'node:test';
import assert from 'node:assert/strict';
import { searchLocations, fetchForecast, weatherDescription, weatherAdvisories, freshForecast, locationKey } from '../weather.js';
import { backupText, parseBackup } from '../portability.js';
import { assistantContext } from '../assistant-context.js';
import { defaultTrip } from '../planner.js';

const location={name:'Lisbon',admin:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timeZone:'Europe/Lisbon'};
const daily={time:['2027-05-12','2027-05-13'],weather_code:[95,3],temperature_2m_max:[20,22],temperature_2m_min:[12,13],precipitation_probability_max:[80,null],precipitation_sum:[5,null],wind_speed_10m_max:[45,12]};

test('location search uses a fixed provider endpoint and filters malformed results',async()=>{
  let requested,options;
  const locations=await searchLocations('Lisbon, Portugal',{fetchImpl:async(url,init)=>{requested=new URL(url);options=init;return Response.json({results:[{name:'Lisbon',admin1:'Lisbon',country:'Portugal',latitude:38.7,longitude:-9.1,timezone:'Europe/Lisbon'},null,{name:'Bad',latitude:999,longitude:0}]});}});
  assert.equal(requested.origin,'https://geocoding-api.open-meteo.com');
  assert.equal(requested.searchParams.get('name'),'Lisbon, Portugal');
  assert.equal(options.credentials,'omit');
  assert.deepEqual(locations,[location]);
  await assert.rejects(searchLocations('x'),/2–100/);
  await assert.rejects(searchLocations('Lisbon',{fetchImpl:async()=>new Response('',{status:503})}),/unavailable/);
});

test('forecast data keeps units, unknown values, advisories and expiry accurate',async()=>{
  let url;
  const data=await fetchForecast(location,{now:1000,fetchImpl:async(value)=>{url=new URL(value);return Response.json({timezone:'Europe/Lisbon',daily});}});
  assert.equal(url.origin,'https://api.open-meteo.com');
  assert.equal(url.searchParams.get('forecast_days'),'16');
  assert.equal(url.searchParams.get('timezone'),'auto');
  assert.equal(data.days[0].high,20);
  assert.equal(data.days[1].precipitationProbability,null);
  assert.equal(weatherDescription(data.days[0].code),'Thunderstorms');
  assert.deepEqual(weatherAdvisories(data.days[0]),['Thunderstorms forecast','Precipitation likely','Strong winds forecast']);
  assert.equal(freshForecast(data,location,1000+30*60*1000),true);
  assert.equal(freshForecast(data,location,1001+30*60*1000),false);
  assert.equal(freshForecast(data,{...location,name:'Elsewhere'},1000),false);
  assert.equal(data.locationKey,locationKey(location));
  await assert.rejects(fetchForecast({...location,latitude:999},{fetchImpl:()=>assert.fail('invalid location')}),/valid location/);
  await assert.rejects(fetchForecast(location,{fetchImpl:async()=>Response.json({daily:{time:[]},timezone:'UTC'})}),/unavailable/);
});

test('saved location survives backup and fresh forecast is scoped to trip dates in AI context',()=>{
  const trip={...structuredClone(defaultTrip),weatherLocation:location,activities:[],bookings:[],expenses:[],packing:[]};
  assert.deepEqual(parseBackup(backupText(trip)).weatherLocation,location);
  const older={...trip};delete older.weatherLocation;
  assert.equal(parseBackup(backupText(older)).weatherLocation,null);
  const invalid=JSON.parse(backupText(trip));invalid.trip.weatherLocation.longitude=500;
  assert.throws(()=>parseBackup(JSON.stringify(invalid)));
  const weather={timeZone:'Europe/Lisbon',fetchedAt:Date.parse('2027-05-12T09:00:00Z'),days:[{date:'2027-05-12',code:95,high:20,low:12,precipitationProbability:80,wind:45},{date:'2027-05-30',code:0,high:20,low:10,precipitationProbability:0,wind:10}]};
  const context=assistantContext(trip,0,new Date('2027-05-12T10:00:00Z'),weather);
  assert.equal(context.weatherForecast.days.length,1);
  assert.equal(context.weatherForecast.timeZone,'Europe/Lisbon');
  assert.equal(context.weatherForecast.fetchedAt,'2027-05-12T09:00:00.000Z');
  assert.ok(!('latitude' in context.weatherForecast));
  assert.ok(!('weatherForecast' in assistantContext(trip,0)));
});
