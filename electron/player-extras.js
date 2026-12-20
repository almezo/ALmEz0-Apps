'use strict';
// Only native calls that the local player needs. No arbitrary URLs or file paths.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { gunzip } = require('node:zlib');
const { fileURLToPath } = require('node:url');
const data = path.join(__dirname, '..', 'player-data');
const host = 'https://almezo.store/player-themes/';
const hash = /^[a-f0-9]{64}$/;
const sum = b => crypto.createHash('sha256').update(b).digest('hex');
const norm = s => s.toLowerCase().replace(/[إآأ]/g,'ا').replace(/ة/g,'ه').replace(/[\u064b-\u065f]/g,'').trim();
async function search(query) {
    const q = norm(String(query).slice(0,50));
    if (q.length < 2) return [];
    const rows = (await promisify(gunzip)(await fs.readFile(path.join(data,'cities.bin')))).toString().split('\n');
    const first = [], rest = [];
    for (const row of rows) {
        const [en, ar, country, zone, lat, lon] = row.split('\t');
        const a = norm(en), b = norm(ar);
        const list = a===q || b===q ? first : rest;
        if(list.length<10 && (a.includes(q)||b.includes(q))) list.push({en,ar,country,zone,lat:+lat,lon:+lon});
    }
    return first.concat(rest).slice(0,10);
}
async function request(url, max) {
    const r = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(14000),
        headers:{'User-Agent':'ALmEz0Player/2.2 (+https://almezo.store)'}});
    if(!r.ok || +r.headers.get('content-length')>max) throw Error('unavailable');
    const parts = [];
    let size = 0;
    for await(const part of r.body) {
        if((size+=part.length)>max) throw Error('size');
        parts.push(part);
    }
    return {body:Buffer.concat(parts),until:Date.parse(r.headers.get('expires'))||0};
}
async function locate() {
    const raw = JSON.parse((await request('https://api.ipapi.is/',64000)).body);
    const d=raw.location||raw;
    const lat=d.latitude??d.lat, lon=d.longitude??d.lon, country=d.country_code||d.country;
    if(!d.city || !country || !Number.isFinite(lat) || !Number.isFinite(lon)) throw Error('location');
    return {en:String(d.city).slice(0,60),country:String(country).slice(0,40),zone:d.timezone||'',
        lat:+lat.toFixed(2),lon:+lon.toFixed(2)};
}
async function forecast(city) {
    if(!(Number.isFinite(city.lat)&&Number.isFinite(city.lon)&&Math.abs(city.lat)<=90&&Math.abs(city.lon)<=180)) throw Error('city');
    const u='https://api.met.no/weatherapi/locationforecast/2.0/compact?lat='+city.lat.toFixed(2)+'&lon='+city.lon.toFixed(2);
    const {body,until}=await request(u,512000);
    const rows=JSON.parse(body).properties.timeseries;
    const days=new Map();
    let fmt;
    try {fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:city.zone||undefined})} catch {fmt=new Intl.DateTimeFormat('sv-SE')}
    for (const row of rows) {
        const day=fmt.format(new Date(row.time));
        const t=row.data.instant.details.air_temperature;
        if(!Number.isFinite(t)) continue;
        const d=days.get(day)||{day,min:t,max:t};
        d.min=Math.min(t,d.min);
        d.max=Math.max(t,d.max);
        days.set(day,d);
    }
    const now=Date.now(), row=rows.reduce((a,b)=>Math.abs(Date.parse(b.time)-now)<Math.abs(Date.parse(a.time)-now)?b:a);
    const details=row.data.instant.details;
    if(!days.size||!Number.isFinite(details.air_temperature)||Math.abs(Date.parse(row.time)-now)>10800000) throw Error('stale');
    return {temp:details.air_temperature, wind:details.wind_speed, humidity:details.relative_humidity,
        icon:row.data.next_1_hours?.summary?.symbol_code||'', days:[...days.values()].filter(d=>d.day>=fmt.format(now)).slice(0,5),
        time:now, until:Math.max(now+1800000,until)};
}
function verify(payload, key) {
    const {content,signature}=JSON.parse(payload);
    const bytes=Buffer.from(content,'base64');
    if(!crypto.verify('sha256',bytes,{key:Buffer.from(key,'base64'),type:'spki',format:'der'},Buffer.from(signature,'base64'))) throw Error('signature');
    const result=JSON.parse(bytes);
    if(result.schema!==1||!Number.isSafeInteger(result.version)||!Array.isArray(result.items)||result.items.length>120) throw Error('manifest');
    return result;
}
function service(dir,local) {
    const bundled=async()=>JSON.parse(await fs.readFile(path.join(data,'catalog.json'),'utf8'));
    const manifest=path.join(dir,'catalog.signed');
    async function asset(name,max) {
        if(local) {
            try {return await fs.readFile(path.join(__dirname,'../player-themes',name))} catch {}
        }
        return (await request(host+name,max)).body;
    }
    async function save(file,body) {
        await fs.mkdir(dir,{recursive:true});
        const tmp=file+'.'+crypto.randomUUID()+'.part';
        try {await fs.writeFile(tmp,body); await fs.rename(tmp,file)} finally {await fs.unlink(tmp).catch(()=>{})}
    }
    async function catalog(refresh) {
        const base=await bundled();
        let current=base;
        try {
            const saved=verify(await fs.readFile(manifest),base.key);
            if(saved.version>current.version) current=saved;
        } catch {}
        if(refresh) {
            const raw=await asset('catalog.signed',512000);
            const latest=verify(raw,base.key);
            if(latest.version>current.version) {
                await save(manifest,raw);
                current=latest;
            }
        }
        return current;
    }
    return async(op,arg)=>{
        if(op==='cities') return search(arg);
        if(op==='weather') return forecast(arg);
        if(op==='auto') return locate();
        if(op==='catalog') return catalog(arg===true);
        if(op==='installed') return (await fs.readdir(dir).catch(()=>[])).filter(x=>hash.test(x));
        if(typeof arg!=='string'||!hash.test(arg)) throw Error('asset');
        const file=path.join(dir,arg);
        if(op==='remove') return fs.rm(file,{force:true});
        if(op==='download') {
            const c=await catalog(false);
            if(!c.items.some(t=>[...t.full,...t.lite,t.logo].some(a=>a?.id===arg))) throw Error('unknown');
            const bytes=await asset(arg+'.webp',1100000);
            if(sum(bytes)!==arg) throw Error('corrupt');
            await save(file,bytes);
            return true;
        }
        if(op==='image') {
            const bytes=await fs.readFile(file);
            if(sum(bytes)!==arg) {await fs.unlink(file); throw Error('corrupt')}
            return 'data:image/webp;base64,'+bytes.toString('base64');
        }
        throw Error('op');
    };
}
function init(ipc,app,getWindow) {
    const run=service(path.join(app.getPath('userData'),'player-themes'),!app.isPackaged);
    // مقارنة مسارات لا نصوص: ويندوز قد يفتح البرنامج من c:\ أو C:\ والصفحة نفسها
    const at=p=>path.resolve(p).toLowerCase();
    const player=at(path.join(__dirname,'..','player.html'));
    const page=url=>{try{return at(fileURLToPath(url.split(/[?#]/)[0]))}catch{return ''}};
    ipc.handle('player-extras',async(event,op,arg)=>{
        if(event.sender!==getWindow()?.webContents || event.senderFrame!==event.sender.mainFrame ||
            page(event.senderFrame.url)!==player) throw Error('player only');
        return run(op,arg);
    });
}
module.exports={init,service,verify,search,forecast};
