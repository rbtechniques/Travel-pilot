import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { mkdir, open, readFile, link, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const scrypt=promisify(scryptCallback);
const lifetime=8*60*60*1000;
const cookieName='travelpilot_session';

// Accounts live outside the public web root. Image keys live only in server memory.
export function createAccounts({env=process.env,fetchImpl=fetch}={}) {
  const directory=env.TRAVELPILOT_ACCOUNT_DIR || join(homedir(),'.travelpilot','accounts');
  const sessions=new Map(), attempts=new Map();
  const secure=env.NODE_ENV==='production' || env.TRAVELPILOT_SECURE_COOKIES==='1';
  const cookie=(value,maxAge)=>`${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure?'; Secure':''}`;
  const sessionId=req=>(req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  function session(req) {
    const id=sessionId(req), value=sessions.get(id);
    if(value && value.expires>Date.now())return value;
    if(id)sessions.delete(id);
    return null;
  }
  const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
  async function body(req) {
    if(req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('bad');
    let size=0;const chunks=[];
    for await(const chunk of req.iterator({destroyOnReturn:false})) {size+=chunk.length;if(size>4096)throw Error('bad');chunks.push(chunk);}
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  function limit(req) {
    const now=Date.now();
    for(const [ip,entry] of attempts)if(entry.until<=now)attempts.delete(ip);
    const ip=req.socket.remoteAddress || 'unknown';
    if(!attempts.has(ip) && attempts.size>=10000)return false;
    const entry=attempts.get(ip) || {count:0,until:now+60000};
    entry.count++;attempts.set(ip,entry);return entry.count<=10;
  }
  async function handle(req,res,pathname,url) {
    if(!pathname.startsWith('/api/account') && pathname!=='/api/destination-image')return false;
    if(pathname==='/api/account/session' && req.method==='GET')return send(res,200,{email:session(req)?.email || null}),true;
    if(pathname==='/api/account/logout' && req.method==='POST') {
      try {await body(req);} catch {send(res,400,{error:'invalid_request'});return true;}
      sessions.delete(sessionId(req));res.setHeader('Set-Cookie',cookie('',0));send(res,200,{ok:true});return true;
    }
    if((pathname==='/api/account/signup' || pathname==='/api/account/login') && req.method==='POST') {
      if(!limit(req)){send(res,429,{error:'rate_limited'});return true;}
      let input;try {input=await body(req);}catch{send(res,400,{error:'invalid_request'});return true;}
      const email=typeof input?.email==='string'?input.email.trim().toLowerCase():'', password=input?.password, key=typeof input?.apiKey==='string'?input.apiKey.trim():'';
      if(email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password!=='string' || password.length<8 || Buffer.byteLength(password)>1024 || !/^[A-Za-z0-9_-]{1,256}$/.test(key)) {send(res,400,{error:'invalid_input'});return true;}
      const path=join(directory,createHash('sha256').update(email).digest('hex')+'.json');
      try {
        if(pathname.endsWith('signup')) {
          await mkdir(directory,{recursive:true,mode:0o700});
          const salt=randomBytes(16).toString('hex'), hash=(await scrypt(password,salt,64)).toString('hex');
          const temporary=join(directory,`.${randomBytes(16).toString('hex')}.tmp`);
          try {
            const file=await open(temporary,'wx',0o600);
            try {await file.writeFile(JSON.stringify({email,salt,hash}));} finally {await file.close();}
            try {await link(temporary,path);}catch(error){if(error.code==='EEXIST'){send(res,409,{error:'account_exists'});return true;}throw error;}
          } finally {await unlink(temporary).catch(()=>{});}
        } else {
          let account;try{account=JSON.parse(await readFile(path,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
          const salt=account?.salt || '00000000000000000000000000000000';
          const hash=await scrypt(password,salt,64), expected=Buffer.from(account?.hash || '00'.repeat(64),'hex');
          if(!account || expected.length!==hash.length || !timingSafeEqual(hash,expected)){send(res,401,{error:'invalid_credentials'});return true;}
        }
        for(const [id,value] of sessions)if(value.expires<=Date.now())sessions.delete(id);
        if(sessions.size>=10000){send(res,503,{error:'unavailable'});return true;}
        sessions.delete(sessionId(req));
        const id=randomBytes(32).toString('hex');sessions.set(id,{email,key,expires:Date.now()+lifetime});
        const expiry=setTimeout(()=>sessions.delete(id),lifetime);expiry.unref();
        res.setHeader('Set-Cookie',cookie(id,lifetime/1000));send(res,200,{email});
      } catch {send(res,500,{error:'account_unavailable'});}
      return true;
    }
    if(pathname==='/api/destination-image' && req.method==='GET') {
      const account=session(req), destination=url.searchParams.get('destination')?.trim();
      if(!account){send(res,401,{error:'sign_in_required'});return true;}
      if(!destination || destination.length>100){send(res,400,{error:'invalid_destination'});return true;}
      try {
        const params=new URLSearchParams({query:destination,orientation:'landscape',per_page:'1'});
        const response=await fetchImpl(`https://api.unsplash.com/search/photos?${params}`,{headers:{Authorization:`Client-ID ${account.key}`},redirect:'error',signal:AbortSignal.timeout(10000)});
        if(!response.ok){send(res,502,{error:'image_provider_error'});return true;}
        const photo=(await response.json()).results?.[0];
        if(!photo){send(res,200,{image:null});return true;}
        const image=new URL(photo.urls?.regular), credit=new URL(photo.user?.links?.html);
        if(image.protocol!=='https:' || image.hostname!=='images.unsplash.com' || credit.protocol!=='https:' || credit.hostname!=='unsplash.com' || typeof photo.user?.name!=='string')throw Error('invalid image');
        credit.searchParams.set('utm_source','travelpilot');credit.searchParams.set('utm_medium','referral');
        send(res,200,{image:{url:image.href,credit:credit.href,name:photo.user.name.slice(0,100)}});
      }catch{send(res,502,{error:'image_provider_error'});}
      return true;
    }
    send(res,404,{error:'not_found'});return true;
  }
  return {handle};
}
