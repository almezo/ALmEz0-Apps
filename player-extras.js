(() => {
'use strict';
const $=id=>document.getElementById(id);
const en=()=>!!window.MizoLang?.isEnglish?.();
const tr=(ar,eng)=>en()?eng:ar;
const native=window.electronAPI?.playerExtras;
const get=(key,def)=>{try{return JSON.parse(localStorage.getItem('mx.'+key))??def}catch{return def}};
const save=(key,val)=>localStorage.setItem('mx.'+key,JSON.stringify(val));
function el(tag,text,cls,parent) {
    const node=document.createElement(tag);
    if(text!=null) node.textContent=text;
    if(cls) node.className=cls;
    parent?.append(node);
    return node;
}
const panel=el('dialog',null,'',document.body);
panel.id='mxPanel';
let back,epoch=0,countdown,preview,previous;
function button(parent,label,fn,on=false) {
    const b=el('button',label,on?'mxOn':'',parent);
    b.type='button';
    b.onclick=()=>Promise.resolve().then(fn).catch(()=>status(tr('تعذّر تنفيذ الطلب. راجع الاتصال والمساحة.','Could not complete. Check connection and storage.'),true));
    return b;
}
function status(message,warn=false) {
    const s=panel.querySelector('.mxStatus');
    if(s){s.textContent=message;s.classList.toggle('mxWarn',warn)}
}
function close() {
    ++epoch;
    clearInterval(countdown);
    panel.close();
    panel.replaceChildren();
    previous?.focus({preventScroll:true});
    if(preview){preview=false;apply(get('active',null))}
}
function row(parent=panel){return el('div',null,'mxRow',parent)}
function start(title,undo=close,compact=false) {
    const id=++epoch;
    panel.replaceChildren();
    panel.classList.toggle('mxConfirm',compact);
    back=undo;
    if(!panel.open) {previous=document.activeElement;panel.showModal()}
    if(!compact) {
        const h=row();
        el('h2',title,'',h);
        button(h,undo===close?tr('إغلاق','Close'):tr('رجوع','Back'),undo).focus();
    }
    el('p','','mxStatus',panel).setAttribute('role','status');
    panel.scrollTop=0;
    return id;
}
panel.oncancel=e=>{e.preventDefault();back()};
window.addEventListener('keydown',e=>{
    if(!panel.open)return;
    e.stopImmediatePropagation();
    if(e.key==='Escape'||(e.key==='Backspace'&&e.target.tagName!=='INPUT')){
        e.preventDefault();if(!e.repeat)back();return;
    }
    if(!e.key.startsWith('Arrow')||e.target.tagName==='INPUT'&&/Right|Left/.test(e.key))return;
    e.preventDefault();
    const r=document.activeElement.getBoundingClientRect(),h=/Right|Left/.test(e.key),dir=/Right|Down/.test(e.key)?1:-1;
    let best,score=Infinity;
    for(const f of panel.querySelectorAll('button:not(:disabled),input,a')) {
        const b=f.getBoundingClientRect(),dx=(b.left+b.right-r.left-r.right)/2,dy=(b.top+b.bottom-r.top-r.bottom)/2;
        const d=(h?dx:dy)*dir,side=Math.abs(h?dy:dx);
        if(d>4 && d+side*2<score){score=d+side*2;best=f}
    }
    best?.focus();
},true);
const defs={id:'default',name:'الميزو الأصلي',en:'ALmEz0 Original',colors:['#9c1b34','#222536','#16684a'],lite:[],full:[]};
const title=t=>en()?t.en:t.name;
const lite=()=>document.documentElement.dataset.sitePerformance==='lite';
const photos=t=>lite()?t.lite:t.full;
const parts=t=>[...photos(t),...(t.logo?[t.logo]:[])];
const tags={all:['الكل','All'],sport:['الأندية','Clubs'],movie:['الأفلام','Movies'],series:['المسلسلات','Series'],design:['تصاميم','Designs'],star:['المفضلة','Favorites'],local:['التنزيلات','Downloads']};
let group='all',query='',order=false,rotation=Math.random(),skinEpoch=0;
const badge=el('img',null,'',$('dashboard-nav').querySelector('.logo-custom'));
badge.id='themeBadge';badge.hidden=true;badge.alt='';
async function apply(selection) {
    const id=++skinEpoch;
    const clear=()=>{
        document.body.classList.remove('mz-skin');
        for(const k of ['wall','live','movie','series']) document.body.style.removeProperty('--mz-'+k);
        badge.hidden=true;badge.removeAttribute('src');
    };
    if(!selection?.theme){clear();return}
    const t=selection.theme, list=selection.images;
    try {
        const i=selection.index<0?Math.floor(rotation*list.length):selection.index;
        const [wall,icon]=await Promise.all([native('image',list[i].id),t.logo&&native('image',t.logo.id)]);
        if(id!==skinEpoch)return;
        document.body.style.setProperty('--mz-wall','url("'+wall+'")');
        ['live','movie','series'].forEach((k,i)=>document.body.style.setProperty('--mz-'+k,t.colors[i]));
        badge.hidden=!icon;
        if(icon)badge.src=icon;
        document.body.classList.add('mz-skin');
    }catch{if(id===skinEpoch)clear();return false}
    return true;
}
async function gallery(refresh=false) {
    const id=start(tr('ثيمات الميزو','Player themes'));
    const fav=get('stars',[]);
    let catalog,installed;
    status(tr('جارٍ فتح المكتبة…','Opening library…'));
    try {
        [catalog,installed]=await Promise.all([native('catalog',refresh),native('installed')]);
    }catch{
        if(id!==epoch)return;
        if(refresh){await gallery();status(tr('تعذّر التحديث. المكتبة المحفوظة متاحة.','Showing saved catalog.'),true);return}
        status(tr('تعذّر فتح المكتبة','Unavailable'),true);button(panel,tr('استرجاع الأصلي','Restore original'),()=>{save('active',null);apply(null);close()});return;
    }
    if(id!==epoch)return;
    status('');
    const active=get('active',null);
    const current=active?.theme?.id||'default';
    const has=t=>parts(t).every(p=>installed.includes(p.id));
    const controls=row();
    const input=el('input',null,'',controls);
    input.placeholder=tr('ابحث عن ثيم أو نادٍ','Search themes');input.maxLength=50;input.value=query;
    button(controls,order?tr('ترتيب المكتبة','Catalog order'):tr('ترتيب أبجدي','Alphabetical'),()=>{order=!order;gallery()});
    button(controls,tr('تحديث المكتبة','Refresh catalog'),()=>gallery(true));
    const tabs=row(),grid=el('div',null,'mxGrid',panel);
    for(const [key,label] of Object.entries(tags)) button(tabs,tr(...label),()=>{group=key;query='';gallery()},key===group);
    function render(){
        grid.replaceChildren();
        const list=[defs,...catalog.items].filter(t=>(group==='all'||group===t.group||group==='star'&&fav.includes(t.id)||group==='local'&&has(t))&&
            (t.name+' '+t.en).toLowerCase().includes(query.toLowerCase().trim()));
        if(order)list.sort((a,b)=>title(a).localeCompare(title(b)));
        for(const t of list) {
            const b=button(grid,null,()=>detail(t,installed));
            b.className='mxTile';
            const art=el('span',t.en.toUpperCase(),'mxArt',b);
            art.style.background='linear-gradient(120deg,'+t.colors.join(',')+')';
            el('b',(fav.includes(t.id)?'★ ':'')+title(t),'',b);
            const size=Math.ceil(parts(t).reduce((s,p)=>s+p.size,0)/1024);
            el('small',(t.id===current?'✓ '+tr('الحالي','Active')+' · ':'')+(has(t)?tr('جاهز','Ready'):size+' KB'),' ',b);
        }
        if(!list.length)el('p',tr('لا توجد نتائج','No results'),'',grid);
    }
    input.oninput=()=>{query=input.value;render()};
    render();
    if(installed.length) button(row(),tr('تنظيف الملفات غير المستخدمة','Clean unused files'),async()=>{
        const keep=new Set(catalog.items.flatMap(t=>[...t.lite,...t.full,t.logo].filter(Boolean).map(p=>p.id)));
        if(active){active.images.forEach(p=>keep.add(p.id));keep.add(active.theme.logo?.id)}
        await Promise.all(installed.filter(x=>!keep.has(x)).map(x=>native('remove',x)));
        if(id===epoch)status(tr('تم التنظيف','Cleaned'));
    });
}
async function detail(t,installed,index=0) {
    const id=start(title(t),()=>gallery());
    const favorites=get('stars',[]),star=favorites.includes(t.id);
    const head=row();
    if(t.note)el('p',t.note,'',head);
    button(head,star?tr('★ إزالة من المفضلة','★ Unfavorite'):tr('☆ للمفضلة','☆ Favorite'),()=>{
        save('stars',star?favorites.filter(x=>x!==t.id):[...favorites,t.id]);detail(t,installed,index);
    });
    const stage=el('div',null,'mxStage',panel), missing=parts(t).filter(p=>!installed.includes(p.id));
    stage.style.backgroundImage='linear-gradient(120deg,'+t.colors.join(',')+')';
    for(const [i,k] of [[0,tr('مباشر','Live')],[1,tr('أفلام','Movies')],[2,tr('مسلسلات','Series')]])el('b',k,'',stage).style.background=t.colors[i]+'de';
    const buttons=row();
    const installedHere=[...t.full,...t.lite,t.logo].filter(p=>p&&installed.includes(p.id));
    if(missing.length) {
        const b=button(buttons,tr('تنزيل ومعاينة','Download & preview')+' · '+Math.ceil(missing.reduce((s,p)=>s+p.size,0)/1024)+' KB',async()=>{
            b.disabled=true;
            try {
                for(const [i,p] of missing.entries()){
                    if(id!==epoch)return;
                    status(tr('جارٍ التنزيل ','Downloading ')+(i+1)+' / '+missing.length);
                    await native('download',p.id);
                }
                const files=await native('installed');
                if(id===epoch)detail(t,files);
            }catch{if(id===epoch){b.disabled=false;status(tr('تعذّر التنزيل. لم يتغير الثيم الحالي.','Download failed. Your theme is unchanged.'),true)}}
        },true);
        b.focus();
    }else{
        const images=photos(t);
        if(images.length) {
            try {
                const pic=await native('image',images[Math.max(0,index)].id);
                if(id!==epoch)return;
                stage.style.backgroundImage='linear-gradient(#0002,#0006),url("'+pic+'")';
                if(t.logo)el('img',null,'',stage).src=await native('image',t.logo.id);
                if(id!==epoch)return;
            } catch {status(tr('الملف تالف. ارجع وأعد التنزيل.','Damaged file. Return and download again.'),true);return}
            images.forEach((_,i)=>button(buttons,tr('خلفية ','Photo ')+(i+1),()=>detail(t,installed,i),index===i));
            button(buttons,tr('تغيير عند التشغيل','Shuffle on launch'),()=>detail(t,installed,-1),index===-1);
        }
        button(buttons,tr('جرّب على المشغل','Try on player'),()=>confirmTheme(t===defs?null:{theme:t,images,index}),true).focus();
    }
    if(installedHere.length && get('active',null)?.theme?.id!==t.id) button(buttons,tr('حذف التنزيل','Delete download'),async()=>{
        const active=get('active',null);
        const keep=active?[...active.images,active.theme.logo].filter(Boolean).map(x=>x.id):[];
        for(const p of installedHere)if(!keep.includes(p.id))await native('remove',p.id);
        if(id===epoch)gallery();
    });
    if(t.credits) {
        el('p',tr('الصور الأصلية • نسخ مضغوطة ومصغّرة','Sources • resized and compressed'),'',panel);
        for(const c of t.credits) {
            const p=el('p',c.artist,'',panel);
            link(p,c.name,c.source); if(c.url)link(p,c.license,c.url);else el('small',c.license,'',p);
        }
    }
}
function link(parent,name,url){
    if(!/^https?:\/\/(commons\.wikimedia\.org|creativecommons\.org|www\.geonames\.org|api\.met\.no)\//.test(url))return;
    const a=el('a',name,'',parent);a.href=url;a.onclick=e=>{e.preventDefault();window.electronAPI.openExternal(url)};
}
async function confirmTheme(next) {
    preview=true;
    const id=start('',close,true);
    if(await apply(next)===false){close();return}
    if(id!==epoch)return;
    let seconds=20;
    const r=row(),label=el('span','20','',r);
    button(r,tr('حفظ الثيم','Keep'),()=>{save('active',next);preview=false;close()},true).focus();
    button(r,tr('تراجع','Undo'),close);
    countdown=setInterval(()=>{label.textContent=String(--seconds);if(!seconds)close()},1000);
}

let prefs=get('clock',{}),weather=get('forecast',null),loading=false,retry=0,weatherShown=false,timer;
const key=c=>c&&[c.lat,c.lon,c.zone].join('|');
const temp=n=>Math.round(prefs.f?n*1.8+32:n)+'°'+(prefs.f?'F':'C');
function cityText(c) {
    let country=c.country;
    try{country=new Intl.DisplayNames([en()?'en':'ar'],{type:'region'}).of(c.country)}catch{}
    return (en()?c.en:c.ar||c.en)+' · '+country;
}
function symbol(code) {
    if(/thunder/.test(code))return '⚡';
    if(/snow|sleet/.test(code))return '❄';
    if(/rain/.test(code))return '☔';
    if(/cloud|fog/.test(code))return '☁';
    return /night/.test(code)?'☾':'☀';
}
function dateTime(date=new Date()) {
    const o={hourCycle:'h23',hour:'2-digit',minute:'2-digit',year:'numeric',month:'2-digit',day:'2-digit'};
    if(prefs.cityTime&&prefs.city?.zone)o.timeZone=prefs.city.zone;
    let fmt;
    try{fmt=new Intl.DateTimeFormat('en-GB',o)}catch{delete o.timeZone;fmt=new Intl.DateTimeFormat('en-GB',o)}
    const p=Object.fromEntries(fmt.formatToParts(date).map(x=>[x.type,x.value]));
    const h=prefs.h24?p.hour:String(+p.hour%12||12).padStart(2,'0');
    return [h+':'+p.minute+(prefs.h24?'':+p.hour<12?tr(' صباحاً',' AM'):tr(' مساءً',' PM')),p.day+'/'+p.month+'/'+p.year];
}
function recent(){return prefs.city&&weather?.key===key(prefs.city)&&Date.now()-weather.time<21600000}
function tick() {
    clearTimeout(timer);
    const [time,date]=dateTime();
    $('currentTime').textContent=time;el('small',date,'',$('currentTime'));
    $('mzWeather').textContent=!native||prefs.hide?'':!prefs.city?tr('اختر مدينتك للطقس','Choose city for weather'):
        (recent()&&!prefs.noTemp?symbol(weather.icon)+' '+temp(weather.temp)+(Date.now()>weather.until?' *':'')+'  ':'')+
        (prefs.noPlace?'':cityText(prefs.city));
    timer=setTimeout(tick,60100-Date.now()%60000);
    if(!document.hidden&&!$('dashboard-nav').classList.contains('hidden')&&!document.body.matches('.in-live-fullscreen')&&
        (weatherShown||!prefs.hide)&&prefs.city&&!loading&&Date.now()>retry&&(!recent()||Date.now()>weather.until))update();
}
async function update(){
    const c=prefs.city;
    loading=true;
    try{
        const res=await native('weather',c);
        if(key(c)!==key(prefs.city))return;
        weather={...res,key:key(c)};
        save('forecast',weather);
    }catch{retry=Date.now()+300000}
    finally{
        loading=false;
        tick();
        if(weatherShown)settings();
    }
}
function choose(city){
    prefs.city=city;
    prefs.hide=false;
    retry=0;
    save('clock',prefs);
    tick(); settings();
}
function settings(){
    weatherShown=true;
    const id=start(tr('الوقت والطقس','Time & weather'),()=>{weatherShown=false;close()});
    const city=prefs.city;
    if(city)el('h2',cityText(city)+(city.approx?tr(' (تقريبي)',' (approx.)'):' '),'',panel);
    if(recent()){
        el('p',symbol(weather.icon)+' '+temp(weather.temp)+tr('  •  الرطوبة ','  •  Humidity ')+Math.round(weather.humidity)+'%'+tr('  •  الرياح ','  •  Wind ')+Math.round(weather.wind*3.6)+' km/h','',panel);
        const days=el('div',null,'mxDays',panel);
        for(const d of weather.days){
            const cell=el('div',d.day.slice(5).split('-').reverse().join('/'),'',days);
            el('p',temp(d.min)+' – '+temp(d.max),'',cell).dir='ltr';
        }
        el('p',(Date.now()>weather.until?tr('* بيانات محفوظة • ','* Cached • '):'')+tr('آخر تحديث ','Last update ')+dateTime(new Date(weather.time))[0],'',panel);
    }else if(city)status(loading?tr('جارٍ تحديث الطقس','Updating…'):tr('الطقس غير متاح الآن','Weather unavailable'),!loading);
    const line=row(),input=el('input',null,'',line);
    input.maxLength=50;input.placeholder=tr('المدينة بالعربية أو الإنجليزية','City in Arabic or English');
    async function search(){
        const q=input.value.trim();
        results.replaceChildren();
        if(q.length<2)return;
        const cities=await native('cities',q);
        if(id!==epoch||input.value.trim()!==q)return;
        results.replaceChildren();
        for(const c of cities) button(results,cityText(c),()=>choose(c));
        if(!cities.length)el('p',tr('جرّب اسم مدينة قريبة','Try a nearby city'),'',results);
    }
    button(line,tr('بحث','Search'),search,true);
    input.onkeydown=e=>{if(e.key==='Enter')search().catch(()=>status(tr('تعذّر البحث','Search failed'),true))};
    button(line,tr('تحديد تقريبي','Approximate city'),()=>{
        const mark=start(tr('تحديد المدينة','Detect city'),settings);
        el('p',tr('بموافقتك يتصل الجهاز مرة واحدة بخدمة ipapi.is عبر عنوان الإنترنت. قد يؤثر VPN على النتيجة. لا نطلب GPS.','Use ipapi.is once via your internet address. VPN can affect accuracy. No GPS.'),'',panel);
        button(row(),tr('موافق','Allow'),async()=>{
            try{
                const c=await native('auto');
                if(mark===epoch)choose({...c,approx:true});
            }catch{if(mark===epoch)status(tr('تعذّر التحديد. اختر المدينة يدوياً.','Select a city manually.'),true)}
        },true);
    });
    if(city)button(line,tr('مسح المدينة','Forget city'),()=>{save('forecast',null);weather=null;choose(null)});
    const results=row(),options=row();
    for(const [k,a,b] of [['h24','24 ساعة','24 hours'],['f','فهرنهايت','Fahrenheit'],['cityTime','توقيت المدينة','City time'],['hide','إخفاء الطقس والموقع','Hide weather & city'],['noPlace','إخفاء المدينة','Hide city'],['noTemp','إخفاء الحرارة','Hide temperature']]){
        button(options,(prefs[k]?'✓ ':'')+tr(a,b),()=>{prefs[k]=!prefs[k];save('clock',prefs);tick();settings()},prefs[k]);
    }
    el('p',tr('اختيار مدينة يرسل إحداثيات وسطها إلى MET Norway للطقس. القيم اليومية من الساعات المتاحة.','City coordinates are sent to MET Norway. Daily ranges use available hours.'),'',panel);
    const src=row();
    link(src,'MET Norway','https://api.met.no/');
    link(src,'GeoNames','https://www.geonames.org/');
    link(src,'CC BY 4.0','https://creativecommons.org/licenses/by/4.0/');
}
if(native){
    $('authThemes').onclick=$('navThemes').onclick=()=>gallery();
    $('mzClock').onclick=()=>{retry=0;settings();tick()};
    apply(get('active',null));
    document.addEventListener('visibilitychange',tick);
    new MutationObserver(tick).observe($('dashboard-nav'),{attributes:true,attributeFilter:['class']});
}else {
    // المشغل في المتصفح: الثيمات للبرنامج فقط، فيبقى الزر لاختيار نمط الجهاز كما كان
    for(const b of [$('authThemes'),$('navThemes')]) {
        b.title='نمط الجهاز ونظام التحكم';b.setAttribute('aria-label',b.title);
        b.innerHTML='<i class="fas fa-tv"></i>';b.onclick=()=>openDeviceModeModal();
    }
    $('mzClock').disabled=true;
}
tick();
})();
