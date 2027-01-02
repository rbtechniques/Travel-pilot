import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeroImageController, fetchSuggestionImage } from '../hero-image.js';

const page=(name)=>({ok:true,json:async()=>({query:{pages:{1:{thumbnail:{source:`https://upload.wikimedia.org/${name}.jpg`},pageimage:`${name}.jpg`,coordinates:[{globe:'earth'}]}}}})});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function hero() {
  const photo={hidden:true},credit={hidden:true};
  return {photo,credit,querySelector:selector=>selector==='.hero-image'?photo:credit};
}

test('suggestion photos use Wikimedia search and accept only attributed image hosts',async()=>{
  let requestUrl;
  const image=await fetchSuggestionImage('Local market, Old town, Amritsar',async url=>{
    requestUrl=url;
    return {ok:true,json:async()=>({query:{pages:{1:{thumbnail:{source:'https://upload.wikimedia.org/market.jpg'},pageimage:'Market.jpg',title:'Local market'}}}})};
  });
  const params=new URL(requestUrl).searchParams;
  assert.equal(params.get('generator'),'search');
  assert.equal(params.get('origin'),'*');
  assert.equal(image.url,'https://upload.wikimedia.org/market.jpg');
  assert.equal(image.credit,'https://en.wikipedia.org/wiki/File:Market.jpg');
  const untrusted=await fetchSuggestionImage('Unsafe place',async()=>({ok:true,json:async()=>({query:{pages:{1:{thumbnail:{source:'https://example.com/image.jpg'},pageimage:'Unsafe.jpg',title:'Unsafe place'}}}})}));
  assert.equal(untrusted,null);
});

test('banner follows the current destination and ignores late results',async()=>{
  let view=hero();
  const requests=[];
  const update=createHeroImageController({getHero:()=>view,fetchImpl:(url,options)=>new Promise(resolve=>requests.push({url,options,resolve}))});
  update('Lisbon, Portugal');
  update('Kyoto, Japan');
  assert.equal(requests[0].options.signal.aborted,true);
  assert.equal(new URL(requests[1].url).searchParams.get('titles'),'Kyoto, Japan');
  requests[0].resolve(page('lisbon'));
  await tick();
  assert.equal(view.photo.src,undefined);
  requests[1].resolve(page('kyoto'));
  await tick();
  assert.equal(view.photo.src,'https://upload.wikimedia.org/kyoto.jpg');
  view.photo.onload();
  assert.equal(view.photo.hidden,false);
  assert.equal(view.credit.href,'https://en.wikipedia.org/wiki/File:kyoto.jpg');
  assert.equal(view.credit.hidden,false);
  view=hero();
  update('Kyoto, Japan');
  assert.equal(requests.length,2);
  assert.equal(view.photo.src,'https://upload.wikimedia.org/kyoto.jpg');
  view.photo.onerror();
  assert.equal(view.photo.hidden,true);
  assert.equal(view.credit.hidden,true);
});

test('missing and untrusted photos leave the neutral banner in place',async()=>{
  let view=hero();
  const responses=[{ok:true,json:async()=>({query:{pages:{'-1':{missing:''}}}})}, {ok:true,json:async()=>({query:{pages:{1:{thumbnail:{source:'https://example.com/photo.jpg'},pageimage:'photo.jpg',coordinates:[{globe:'earth'}]}}}})}, {ok:true,json:async()=>({query:{pages:{1:{thumbnail:{source:'https://upload.wikimedia.org/house.jpg'},pageimage:'house.jpg'}}}})}];
  const update=createHeroImageController({getHero:()=>view,fetchImpl:async()=>responses.shift()});
  update('Unknown place');
  await tick();
  assert.equal(view.photo.src,undefined);
  view=hero();
  update('Another place');
  await tick();
  assert.equal(view.photo.src,undefined);
  assert.equal(view.credit.hidden,true);
  view=hero();
  update('Home');
  await tick();
  assert.equal(view.photo.src,undefined);
});

test('signed in banners use the image endpoint and discard cache on account change',async()=>{
  let view=hero();const requests=[];
  const update=createHeroImageController({getHero:()=>view,fetchImpl:async(url)=>{requests.push(url);return {ok:true,json:async()=>({image:{url:'https://images.unsplash.com/fixture',credit:'https://unsplash.com/@person',name:'A photographer'}})};}});
  update('Kyoto','unsplash');await tick();
  assert.equal(new URL(requests[0],'http://localhost').searchParams.get('destination'),'Kyoto');
  assert.equal(view.photo.src,'https://images.unsplash.com/fixture');
  assert.equal(view.credit.textContent,'Photo by A photographer');
  update.reset();view=hero();update('Kyoto','unsplash');await tick();
  assert.equal(requests.length,2);
});

test('signed in AI lookup displays Wikimedia attribution',async()=>{
  const view=hero();
  const update=createHeroImageController({getHero:()=>view,fetchImpl:async()=>({ok:true,json:async()=>({image:{url:'https://upload.wikimedia.org/kyoto.jpg',credit:'https://en.wikipedia.org/wiki/File:Kyoto.jpg',title:'Kyoto'}})})});
  update('Kyoto, Japan','unsplash');await tick();
  assert.equal(view.photo.src,'https://upload.wikimedia.org/kyoto.jpg');
  assert.equal(view.credit.textContent,'Photo credits · Kyoto');
});

test('background keeps the current photo until a replacement loads and clears on failure',async()=>{
  let view=hero();const backgrounds=[];
  const update=createHeroImageController({getHero:()=>view,setBackground:(url,options)=>{if(!options?.preserve)backgrounds.push(url);},fetchImpl:async url=>page(new URL(url).searchParams.get('titles')==='Kyoto, Japan'?'kyoto':'lisbon')});
  update('Lisbon');await tick();
  const oldPhoto=view.photo;
  oldPhoto.onload();
  assert.deepEqual(backgrounds,['https://upload.wikimedia.org/lisbon.jpg']);
  view=hero();update('Kyoto, Japan');
  assert.equal(backgrounds.at(-1),'https://upload.wikimedia.org/lisbon.jpg');
  oldPhoto.onload();
  assert.equal(backgrounds.at(-1),'https://upload.wikimedia.org/lisbon.jpg');
  await tick();view.photo.onload();
  assert.equal(backgrounds.at(-1),'https://upload.wikimedia.org/kyoto.jpg');
  view.photo.onerror();
  assert.equal(backgrounds.at(-1),null);
  update.reset();
  assert.equal(backgrounds.at(-1),null);
});

test('missing destination photos clear the background after lookup completes',async()=>{
  const view=hero(),backgrounds=[];
  const update=createHeroImageController({getHero:()=>view,setBackground:(url,options)=>{if(!options?.preserve)backgrounds.push(url);},fetchImpl:async()=>({ok:true,json:async()=>({query:{pages:{'-1':{missing:''}}}})})});
  update('Unknown place');
  await tick();
  assert.deepEqual(backgrounds,[null]);
});
