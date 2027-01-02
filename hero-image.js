export async function fetchSuggestionImage(query,fetchImpl=fetch) {
  const search=String(query||'').trim().slice(0,300);
  if(!search)return null;
  const params=new URLSearchParams({action:'query',generator:'search',gsrsearch:search,gsrnamespace:'0',gsrlimit:'1',prop:'pageimages',piprop:'thumbnail|name',pithumbsize:'480',format:'json',origin:'*'});
  const response=await fetchImpl(`https://en.wikipedia.org/w/api.php?${params}`,{signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return null;
  const pages=Object.values((await response.json()).query?.pages || {});
  const page=pages[0];
  if(!page?.thumbnail?.source || !page?.pageimage || typeof page.title!=='string')return null;
  let url;
  try {url=new URL(page.thumbnail.source);} catch {return null;}
  if(url.protocol!=='https:' || !['thumb.wikimedia.org','upload.wikimedia.org'].includes(url.hostname))return null;
  return {url:url.href,credit:`https://en.wikipedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`,title:page.title.slice(0,100)};
}

// Wikipedia resolves exact destination titles and redirects without guessing a different place.
export function createHeroImageController({getHero, setBackground=()=>{}, fetchImpl=fetch}) {
  let current='', request=null;
  const cache=new Map();

  function apply(image) {
    const hero=getHero(), photo=hero?.querySelector('.hero-image'), credit=hero?.querySelector('.hero-credit');
    if(!image) {
      if(photo)photo.hidden=true;
      if(credit)credit.hidden=true;
      const source=hero?.querySelector('.hero-source');if(source)source.hidden=true;
      setBackground(null);
      return;
    }
    if(!photo || !credit)return;
    const source=image.name?hero?.querySelector('.hero-source'):null;
    const identity=current;
    photo.onload=()=>{if(current!==identity || getHero()!==hero)return;photo.hidden=false;credit.hidden=false;if(source)source.hidden=!image.name;setBackground(image.url);};
    photo.onerror=()=>{if(current!==identity || getHero()!==hero)return;photo.hidden=true;credit.hidden=true;if(source)source.hidden=true;setBackground(null);};
    credit.href=image.credit;credit.textContent=image.name?`Photo by ${image.name}`:image.title?`Photo credits · ${image.title}`:'Photo credits';
    photo.src=image.url;
  }

  function update(destination, source='wikipedia') {
    const name=String(destination || '').trim(), identity=`${source}:${name}`;
    if(!getHero())return;
    if(identity!==current){request?.abort();request=null;current=identity;setBackground(null,{preserve:true});}
    if(!name){setBackground(null);return;}
    if(cache.has(identity)){apply(cache.get(identity));return;}
    if(request)return;
    const controller=new AbortController();request=controller;
    const timeout=setTimeout(()=>controller.abort(),source==='unsplash'?30000:10000);
    timeout.unref?.();
    const params=new URLSearchParams({action:'query',titles:name,redirects:'1',prop:'pageimages|coordinates',piprop:'thumbnail|name',pithumbsize:'1600',format:'json',origin:'*'});
    (async()=>{
      let image=null, failed=false;
      try {
        const endpoint=globalThis.TRAVELPILOT_PHP===true?`./api.php?${new URLSearchParams({route:'destination-image',destination:name})}`:`/api/destination-image?${new URLSearchParams({destination:name})}`;
        const response=await fetchImpl(source==='unsplash'?endpoint:`https://en.wikipedia.org/w/api.php?${params}`,{signal:controller.signal});
        if(!response.ok)throw new Error('Image lookup failed');
        const data=await response.json();
        if(source==='unsplash') {
          if(data.image) {
            const url=new URL(data.image.url), credit=new URL(data.image.credit);
            if(url.protocol==='https:' && credit.protocol==='https:') {
              if(url.hostname==='images.unsplash.com' && credit.hostname==='unsplash.com' && typeof data.image.name==='string')image={url:url.href,credit:credit.href,name:data.image.name};
              else if(['thumb.wikimedia.org','upload.wikimedia.org'].includes(url.hostname) && credit.hostname==='en.wikipedia.org' && credit.pathname.startsWith('/wiki/File:') && typeof data.image.title==='string')image={url:url.href,credit:credit.href,title:data.image.title};
            }
          }
        } else {
        const page=Object.values(data.query?.pages || {})[0];
        const url=new URL(page?.thumbnail?.source);
        if(page?.coordinates?.some(point=>point.globe==='earth') && url.protocol==='https:' && ['thumb.wikimedia.org','upload.wikimedia.org'].includes(url.hostname) && typeof page.pageimage==='string' && page.pageimage) {
          image={url:url.href,credit:`https://en.wikipedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`};
        }
        }
      } catch { failed=true; }
      finally {clearTimeout(timeout);}
      if(request!==controller || current!==identity)return;
      request=null;if(image || source==='wikipedia')cache.set(identity,image);else {const status=getHero()?.querySelector('.hero-status');if(status)status.textContent=failed?'Could not load a photo. Check your provider key by signing in again.':'No destination photo found.';}apply(image);
    })();
  }
  update.reset=()=>{request?.abort();request=null;current='';cache.clear();setBackground(null,{preserve:true});};
  return update;
}
