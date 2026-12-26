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
const cities = async()=>(await promisify(gunzip)(await fs.readFile(path.join(data,'cities.bin')))).toString().split('\n');
async function search(query) {
    const q = norm(String(query).slice(0,50));
    if (q.length < 2) return [];
    const rows = await cities();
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
    const lat=d.latitude??d.lat, lon=d.longitude??d.lon;
    let country=d.country_code||d.country;
    if(!d.city || !country || !Number.isFinite(lat) || !Number.isFinite(lon)) throw Error('location');
    // الرد المجاني الجديد يعطي اسم الدولة («Libya») مش رمزها: الرمز من أقرب مدينة في قائمتنا
    // (طريقة حساب المواقيت تختار حسب الرمز: LY = الهيئة المصرية)
    if(!/^[A-Z]{2}$/.test(country)) {
        let near=1.5;
        for(const row of await cities()) {
            const [,,c,,a,b]=row.split('\t');
            const far=Math.hypot(a-lat,(b-lon)*Math.cos(lat*Math.PI/180));
            if(far<near){near=far;country=c}
        }
    }
    const city={en:String(d.city).slice(0,60),country:String(country).slice(0,40),zone:d.timezone||'',
        lat:round2(lat),lon:round2(lon)};
    // الخدمة تعطي الاسم بالإنجليزية: نأخذ الاسم العربي من أقرب مدينة في قائمتنا المحلية
    const q=norm(city.en); let best,score=0.5;
    for(const row of await cities()) {
        const [en,ar,c,zone,a,b]=row.split('\t');
        if(c!==city.country||!ar)continue;
        const far=Math.hypot(a-lat,(b-lon)*Math.cos(lat*Math.PI/180))+(norm(en)===q?0:0.1);
        if(far<score){score=far;best={ar,zone}}
    }
    return best?{...city,ar:best.ar,zone:city.zone||best.zone}:city;
}
// موقع الجهاز من خدمة الموقع في ويندوز (واي فاي/GPS) قبل عنوان الإنترنت: النت في ليبيا يقول طرابلس لأغلب المدن.
// تشتغل لو «خدمات الموقع» و«السماح لتطبيقات سطح المكتب» مفعّلين في ويندوز؛ غير هكي ترجع null بهدوء
function windowsPosition() {
    if(process.platform!=='win32') return Promise.resolve(null);
    const ps="Add-Type -AssemblyName System.Device;$w=New-Object System.Device.Location.GeoCoordinateWatcher('Default');"+
        "$null=$w.TryStart($false,[TimeSpan]::FromSeconds(12));$c=$w.Position.Location;"+
        "if($c -and -not $c.IsUnknown){[string]::Format([Globalization.CultureInfo]::InvariantCulture,'{0},{1}',$c.Latitude,$c.Longitude)}";
    return new Promise(done=>require('node:child_process').execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],
        {timeout:20000,windowsHide:true},(e,out)=>{
            const m=/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(String(out||'').trim());
            done(m&&Math.abs(+m[1])<=90&&Math.abs(+m[2])<=180?{lat:+m[1],lon:+m[2]}:null);
        }));
}
// أقرب مدينة في قائمتنا لإحداثيات الجهاز (الأسماء والمنطقة)، والإحداثيات نفسها للطقس والمواقيت
// تقريب لخانتين بنفس طريقة أندرويد (Math.round): على حدّ النص toFixed يختلف، وتتبدل مدينة جدول الصلاة الليبي
const round2=x=>Math.round(x*100)/100;
async function device() {
    const p=await windowsPosition();
    if(!p) return null;
    // 3 درجات: مواقع بعيدة في الصحراء (حقل السرير مثلاً) تاخذ اسم أقرب مدينة، والمواقيت والطقس بإحداثياتها هي
    let best=null,score=3;
    for(const row of await cities()) {
        const [en,ar,country,zone,a,b]=row.split('\t');
        const far=Math.hypot(a-p.lat,(b-p.lon)*Math.cos(p.lat*Math.PI/180));
        if(far<score){score=far;best={en,ar,country,zone}}
    }
    return best&&{...best,lat:round2(p.lat),lon:round2(p.lon),device:true};
}
async function forecast(city) {
    if(!(Number.isFinite(city.lat)&&Number.isFinite(city.lon)&&Math.abs(city.lat)<=90&&Math.abs(city.lon)<=180)) throw Error('city');
    // «complete» (نفس المصدر والرخصة): فيه زيادة الإحساس بالحرارة ونقطة الندى ومؤشر الأشعة فوق البنفسجية (~70 ك.ب)
    const u='https://api.met.no/weatherapi/locationforecast/2.0/complete?lat='+city.lat.toFixed(2)+'&lon='+city.lon.toFixed(2);
    const {body,until}=await request(u,1048576);
    const rows=JSON.parse(body).properties.timeseries;
    const days=new Map();
    let fmt,hour;
    const h={hour:'2-digit',hourCycle:'h23'};
    try {fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:city.zone||undefined});hour=new Intl.DateTimeFormat('en-GB',{...h,timeZone:city.zone||undefined})}
    catch {fmt=new Intl.DateTimeFormat('sv-SE');hour=new Intl.DateTimeFormat('en-GB',h)}
    for (const row of rows) {
        const day=fmt.format(new Date(row.time));
        const t=row.data.instant.details.air_temperature;
        if(!Number.isFinite(t)) continue;
        const d=days.get(day)||{day,min:t,max:t,near:99,nnear:99,icon:'',nicon:'',rain:0,uv:0};
        // رمز اليوم: أقرب توقّع لوقت الظهر بتوقيت المدينة، ورمز الليل: أقرب توقّع لنص الليل
        const hr=+hour.format(new Date(row.time))%24,noon=Math.abs(hr-12),night=Math.min(hr,24-hr), n=row.data;
        const icon=(n.next_6_hours||n.next_1_hours||n.next_12_hours)?.summary?.symbol_code;
        if(icon&&noon<d.near){d.near=noon;d.icon=icon}
        if(icon&&night<d.nnear){d.nnear=night;d.nicon=icon}
        // المطر: الساعة القادمة لو موجودة، وإلا الست ساعات (الأيام البعيدة كل 6 ساعات)
        const mm=n.next_1_hours?n.next_1_hours.details?.precipitation_amount:n.next_6_hours?.details?.precipitation_amount;
        if(Number.isFinite(mm))d.rain+=mm;
        const uvx=n.instant.details.ultraviolet_index_clear_sky;
        if(Number.isFinite(uvx))d.uv=Math.max(d.uv,uvx);
        d.min=Math.min(t,d.min);
        d.max=Math.max(t,d.max);
        days.set(day,d);
    }
    const now=Date.now(), at=rows.findIndex(r=>Date.parse(r.time)>now-1800000), row=rows[Math.max(0,at)];
    const details=row.data.instant.details;
    if(at<0||!days.size||!Number.isFinite(details.air_temperature)||Math.abs(Date.parse(row.time)-now)>10800000) throw Error('stale');
    const num=v=>Number.isFinite(v)?Math.round(v*10)/10:null;
    // الساعات الـ 24 القادمة: الوقت، الحرارة، الرمز، المطر (مم)
    const hours=[];
    for(let i=at;i<rows.length&&hours.length<24;i++){
        const r=rows[i],h1=r.data.next_1_hours;
        if(!h1)break;
        hours.push([Date.parse(r.time),num(r.data.instant.details.air_temperature),h1.summary?.symbol_code||'',num(h1.details?.precipitation_amount)||0]);
    }
    // الضغط بعد 3 ساعات: يرتفع / ينخفض / مستقر (فرق ساعة ونص هكتوباسكال)
    const later=rows.find(r=>Date.parse(r.time)>=Date.parse(row.time)+10800000)?.data.instant.details.air_pressure_at_sea_level;
    const p=details.air_pressure_at_sea_level;
    return {temp:details.air_temperature, wind:details.wind_speed, humidity:details.relative_humidity,
        feels:num(details.apparent_air_temperature), dew:num(details.dew_point_temperature), dir:num(details.wind_from_direction),
        pressure:num(p), ptrend:Number.isFinite(p)&&Number.isFinite(later)?(later-p>=1.5?1:p-later>=1.5?-1:0):0,
        uv:num(details.ultraviolet_index_clear_sky), cloud:num(details.cloud_area_fraction),
        icon:(row.data.next_1_hours||row.data.next_6_hours)?.summary?.symbol_code||'', hours,
        days:[...days.values()].filter(d=>d.day>=fmt.format(now)).slice(0,7).map(({day,min,max,icon,nicon,rain,uv})=>({day,min,max,icon,nicon,rain:Math.round(rain*10)/10,uv:num(uv)})),
        v:2, time:now, until:Math.max(now+1800000,until)};
}
function verify(payload, key) {
    const {content,signature}=JSON.parse(payload);
    const bytes=Buffer.from(content,'base64');
    if(!crypto.verify('sha256',bytes,{key:Buffer.from(key,'base64'),type:'spki',format:'der'},Buffer.from(signature,'base64'))) throw Error('signature');
    const result=JSON.parse(bytes);
    if(result.schema!==1||!Number.isSafeInteger(result.version)||!Array.isArray(result.items)||result.items.length>120) throw Error('manifest');
    return result;
}
/**
 * الشبكة التي عليها الجهاز الآن: عناوينه فيها (تبقى في الجهاز ولا تُرسل لأي مكان)، وهل يعمل عليه برنامج VPN.
 * بها يعرف المشغل أن الشبكة تبدّلت بعد رفض السيرفر فيعيد المحاولة، وأن الرفض قد يكون لعنوان VPN.
 */
const VPN_NAME=/vpn|nordlynx|proton|wireguard|^wg\d|\btap\b|tap-|outline|cloudflarewarp|windscribe|mullvad|surfshark|psiphon|^u?tun\d|hide\.?me|cyberghost|^ppp\d/i;
function network() {
    const print=[];
    let vpn=false;
    for(const [name,list] of Object.entries(require('node:os').networkInterfaces())) {
        for(const a of list||[]) {
            if(a.internal||(a.family!=='IPv4'&&a.family!==4)||a.address.startsWith('169.254.')) continue;
            print.push(a.address);
            if(VPN_NAME.test(name)) vpn=true;
        }
    }
    return {print:print.sort().join(','),vpn};
}
/** مسار VLC المثبت على الجهاز، أو فارغ. */
async function findVlc() {
    if(process.platform==='darwin') return fs.access('/Applications/VLC.app/Contents/MacOS/VLC').then(()=>'/Applications/VLC.app/Contents/MacOS/VLC',()=>'');
    if(process.platform!=='win32') return '';
    const dirs=[process.env.ProgramW6432,process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean).map(d=>path.join(d,'VideoLAN','VLC'));
    // مجلد اختاره العميل بنفسه أثناء التثبيت: من سجل ويندوز
    for(const key of ['HKLM\\SOFTWARE\\VideoLAN\\VLC','HKLM\\SOFTWARE\\WOW6432Node\\VideoLAN\\VLC']) {
        const out=await new Promise(done=>require('node:child_process').execFile('reg',['query',key,'/v','InstallDir'],
            {timeout:5000,windowsHide:true},(e,text)=>done(String(text||''))));
        const m=/InstallDir\s+REG_SZ\s+(.+)/.exec(out);
        if(m) dirs.push(m[1].trim());
    }
    for(const d of dirs) {
        const exe=path.join(d,'vlc.exe');
        if(await fs.access(exe).then(()=>true,()=>false)) return exe;
    }
    return '';
}
/** يشغّل رابط الفيديو في VLC مباشرة. false = VLC غير مثبت. الروابط http(s) وحدها، بلا أي سطر أوامر. */
async function openInVlc(url) {
    if(!/^https?:\/\/[^\s"]+$/i.test(String(url))) throw Error('url');
    const exe=await findVlc();
    if(!exe) return false;
    // سيرفر الاشتراك عبر VPN إن كان يعمل: VLC برنامج آخر لا يعرفه
    const door=require('./vpn').proxyFor(String(url));
    require('node:child_process').spawn(exe,[...(door?['--http-proxy='+door]:[]),String(url)],{detached:true,stdio:'ignore',shell:false}).on('error',()=>{}).unref();
    return true;
}
// كل صور الثيم: خلفيات، صور البطاقات، الشعار، والصورة المصغّرة
const assets=t=>[...t.full,...t.lite,...(t.cards?[...t.cards.full,...t.cards.lite]:[]),t.logo,t.thumb].filter(Boolean);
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
        if(op==='auto') return await device().catch(()=>null)||locate();
        if(op==='device') return device();
        if(op==='net') return network();
        if(op==='vlc') return openInVlc(arg);
        if(op==='catalog') return catalog(arg===true);
        if(op==='installed') return (await fs.readdir(dir).catch(()=>[])).filter(x=>hash.test(x));
        // «ثيم من صورتك»: صورة WebP بناها البرنامج من صورة العميل، تتحفظ باسم بصمتها (في الجهاز بس)
        if(op==='put') {
            const bytes=Buffer.from(arg instanceof Uint8Array?arg:new Uint8Array(0));
            if(bytes.length<12||bytes.length>1100000||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP') throw Error('image');
            const id=sum(bytes);
            await save(path.join(dir,id),bytes);
            return {id,size:bytes.length};
        }
        if(typeof arg!=='string'||!hash.test(arg)) throw Error('asset');
        const file=path.join(dir,arg);
        if(op==='remove') return fs.rm(file,{force:true});
        if(op==='download') {
            const c=await catalog(false);
            if(!c.items.some(t=>assets(t).some(a=>a.id===arg))) throw Error('unknown');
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
        // backgroundThrottling=false يخلي الصفحة «ظاهرة» حتى والنافذة مصغّرة: نسألو النافذة نفسها
        if(op==='shown'){const w=getWindow();return !!w&&w.isVisible()&&!w.isMinimized()}
        return run(op,arg);
    });
}
module.exports={init,service,verify,search,forecast,locate,device};
