// Wikipedia resolves exact destination titles and redirects without guessing a different place.
export function createHeroImageController({getHero, fetchImpl=fetch}) {
  let current='', request=null;
  const cache=new Map();

  function apply(image) {
    const hero=getHero(), photo=hero?.querySelector('.hero-image'), credit=hero?.querySelector('.hero-credit');
    if(!photo || !credit || !image)return;
    photo.onload=()=>{photo.hidden=false;credit.hidden=false;};
    photo.onerror=()=>{photo.hidden=true;credit.hidden=true;};
    credit.href=image.credit;
    photo.src=image.url;
  }

  return function update(destination) {
    const name=String(destination || '').trim();
    if(!getHero())return;
    if(name!==current){request?.abort();request=null;current=name;}
    if(!name)return;
    if(cache.has(name)){apply(cache.get(name));return;}
    if(request)return;
    const controller=new AbortController();request=controller;
    const timeout=setTimeout(()=>controller.abort(),10000);
    timeout.unref?.();
    const params=new URLSearchParams({action:'query',titles:name,redirects:'1',prop:'pageimages|coordinates',piprop:'thumbnail|name',pithumbsize:'1600',format:'json',origin:'*'});
    (async()=>{
      let image=null;
      try {
        const response=await fetchImpl(`https://en.wikipedia.org/w/api.php?${params}`,{signal:controller.signal});
        if(!response.ok)throw new Error('Image lookup failed');
        const data=await response.json(), page=Object.values(data.query?.pages || {})[0];
        const url=new URL(page?.thumbnail?.source);
        if(page?.coordinates?.some(point=>point.globe==='earth') && url.protocol==='https:' && ['thumb.wikimedia.org','upload.wikimedia.org'].includes(url.hostname) && typeof page.pageimage==='string' && page.pageimage) {
          image={url:url.href,credit:`https://en.wikipedia.org/wiki/File:${encodeURIComponent(page.pageimage)}`};
        }
      } catch { /* Keep the neutral background if the lookup fails. */ }
      finally {clearTimeout(timeout);}
      if(request!==controller || current!==name)return;
      request=null;cache.set(name,image);apply(image);
    })();
  };
}
