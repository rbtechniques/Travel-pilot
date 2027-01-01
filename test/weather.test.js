import test from 'node:test';
import assert from 'node:assert/strict';
import { searchLocations, fetchForecast, fetchLocationImage, weatherDescription, weatherAdvisories, freshForecast, locationKey } from '../weather.js';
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

test('location image search selects a famous licensed landmark photo',async()=>{
  let requestUrl,requestOptions;
  const image='https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Tokyo_Tower.jpg/1280px-Tokyo_Tower.jpg';
  const result=await fetchLocationImage('Tokyo, Japan',{fetchImpl:async(url,options)=>{
    requestUrl=new URL(url);requestOptions=options;
    return Response.json({query:{pages:{
      1:{index:1,title:'File:Tokyo under clouds.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://thumb.wikimedia.org/cloud.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Tokyo_under_clouds.jpg',extmetadata:{Artist:{value:'Cloud Photographer'},LicenseShortName:{value:'CC BY 2.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/2.0'}}}]},
      2:{index:2,title:'File:Tokyo tower article.pdf',imageinfo:[{mime:'application/pdf',thumburl:'https://thumb.wikimedia.org/tower.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Tokyo_tower_article.pdf',extmetadata:{Artist:{value:'Author'},LicenseShortName:{value:'CC BY 2.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/2.0'}}}]},
      3:{index:3,title:'File:Tokyo Tower, Minato City.jpg',imageinfo:[{mime:'image/jpeg',thumburl:image,descriptionurl:'https://commons.wikimedia.org/wiki/File:Tokyo_Tower.jpg',extmetadata:{ImageDescription:{value:'Tokyo Tower is a famous landmark in Tokyo, Japan.'},Artist:{value:'<a href="//commons.wikimedia.org/wiki/User:Photographer">Photographer</a>'},LicenseShortName:{value:'CC BY-SA 3.0'},LicenseUrl:{value:'http://creativecommons.org/licenses/by-sa/3.0/'}}}]},
    }}});
  }});
  assert.equal(result.url,image);
  assert.equal(result.attribution,'Photographer');
  assert.equal(result.license,'CC BY-SA 3.0');
  assert.equal(result.descriptionUrl,'https://commons.wikimedia.org/wiki/File:Tokyo_Tower.jpg');
  assert.equal(result.licenseUrl,'https://creativecommons.org/licenses/by-sa/3.0/');
  assert.equal(requestUrl.hostname,'commons.wikimedia.org');
  assert.equal(requestUrl.searchParams.get('gsrsearch'),'Tokyo landmarks');
  assert.equal(requestOptions.credentials,'omit');
});

test('location image search uses destination-specific subjects and skips misleading objects',async()=>{
  const imagePage=(index,title,description)=>({
    index,title,
    imageinfo:[{mime:'image/jpeg',thumburl:`https://thumb.wikimedia.org/${index}.jpg`,descriptionurl:`https://commons.wikimedia.org/wiki/File:${index}`,extmetadata:{
      ImageDescription:{value:description},Artist:{value:'Photographer'},LicenseShortName:{value:'CC BY 2.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/2.0'},
    }}],
  });
  const examples=[
    {destination:'Paris, France',query:'Eiffel Tower Paris',misleading:imagePage(1,'File:Paris Eiffel Tower binoculars.jpg','Binoculars on the Eiffel Tower in Paris.'),expected:imagePage(2,'File:Paris - The Eiffel Tower in spring.jpg','The Eiffel Tower in Paris, France.')},
    {destination:'New York, USA',query:'New York City skyline',misleading:imagePage(1,'File:New York City skyline book cover page.jpg','A book page showing a New York City skyline.'),expected:imagePage(2,'File:New York City skyline panorama.jpg','Skyline panorama of New York City.')},
    {destination:'Goa, India',query:'Goa beach',misleading:imagePage(1,'File:Goa beach guide book page.jpg','A book page about Goa beaches.'),expected:imagePage(2,'File:Vagator Beach, Goa, India.jpg','Vagator Beach in Goa, India.')},
  ];
  for(const example of examples) {
    let requestUrl;
    const result=await fetchLocationImage(example.destination,{fetchImpl:async url=>{
      requestUrl=new URL(url);
      return Response.json({query:{pages:{1:example.misleading,2:example.expected}}});
    }});
    assert.equal(requestUrl.searchParams.get('gsrsearch'),example.query);
    assert.equal(result.url,example.expected.imageinfo[0].thumburl);
  }
});

test('location image search rejects unrelated, unlicensed, and unsafe images',async()=>{
  const missing=await fetchLocationImage('Unknown place',{fetchImpl:async()=>Response.json({query:{pages:{}}})});
  assert.equal(missing,null);
  const unrelated=await fetchLocationImage('Tokyo, Japan',{fetchImpl:async()=>Response.json({query:{pages:{1:{index:1,title:'File:Cloudy sky over Tokyo.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://thumb.wikimedia.org/cloud.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Cloudy_sky_over_Tokyo.jpg',extmetadata:{Artist:{value:'Photographer'},LicenseShortName:{value:'CC BY 2.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/2.0'}}}]}}}})});
  assert.equal(unrelated,null);
  const unsafe=await fetchLocationImage('Tokyo, Japan',{fetchImpl:async()=>Response.json({query:{pages:{1:{index:1,title:'File:Tokyo Tower.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://example.com/image.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Tokyo_Tower.jpg',extmetadata:{ImageDescription:{value:'Tokyo Tower landmark'},Artist:{value:'Photographer'},LicenseShortName:{value:'CC BY 2.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/2.0'}}}]}}}})});
  assert.equal(unsafe,null);
  await assert.rejects(fetchLocationImage('Tokyo',{fetchImpl:async()=>new Response('',{status:503})}),/unavailable/);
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
