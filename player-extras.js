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
let back,epoch=0,previous,keys=false;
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
    weatherShown=false;
    panel.close();
    panel.replaceChildren();
    previous?.focus({preventScroll:true});
}
// لوحة بعرض الشاشة كلها: عنوان وزر رجوع، والباقي يعبّيه صاحبها
function start(cls,title,undo=close) {
    const id=++epoch;
    panel.replaceChildren();
    panel.className=cls;
    back=undo;
    if(!panel.open) {previous=document.activeElement;panel.showModal()}
    const h=el('div',null,'mxHead',panel);
    el('h2',title,'',h);
    const tools=el('div',null,'mxTools',h);
    button(tools,tr('رجوع','Back'),()=>undo()).focus();
    el('p','','mxStatus',panel).setAttribute('role','status');
    return {id,tools};
}
panel.oncancel=e=>{e.preventDefault();back()};
window.addEventListener('keydown',e=>{
    keys=true;
    if(!panel.open)return;
    e.stopImmediatePropagation();
    if(e.key==='Escape'||(e.key==='Backspace'&&e.target.tagName!=='INPUT')){
        e.preventDefault();if(!e.repeat)back();return;
    }
    if(!e.key.startsWith('Arrow')||e.target.tagName==='INPUT'&&/Right|Left/.test(e.key))return;
    e.preventDefault();
    const now=document.activeElement,r=now.getBoundingClientRect(),h=/Right|Left/.test(e.key),dir=/Right|Down/.test(e.key)?1:-1;
    let best,score=Infinity;
    for(const f of panel.querySelectorAll('button:not(:disabled),input,a')) {
        if(f===now||!f.offsetWidth)continue;
        const b=f.getBoundingClientRect(),dx=(b.left+b.right-r.left-r.right)/2,dy=(b.top+b.bottom-r.top-r.bottom)/2;
        const d=(h?dx:dy)*dir,side=Math.abs(h?dy:dx);
        const v=d+side*(h?2:.3); // فوق وتحت: أقرب صف، ولو كان عنصره مش تحت هذا تماماً
        if(d>4&&v<score){score=v;best=f}
    }
    if(best&&!h){
        const line='.mxRail,.mxTabs',group=best.closest(line); // الدخول لصف يرجع لعنصره المختار
        if(group&&group!==now.closest(line))best=group.querySelector('.mxOn')||best;
    }
    best?.focus();
},true);
window.addEventListener('pointerdown',()=>{keys=false},true);
const bundled='photo/player/';
const defs={id:'default',name:'الميزو الأصلي',en:'ALmEz0 Original',accent:'#c01f3c',
    note:'الخلفية اللي تعرفها، بترتيب جديد',noteEn:'The look you know, with a new layout'};
const title=t=>en()?t.en:t.name;
const note=t=>en()?t.noteEn||'':t.note;
const lite=()=>document.documentElement.dataset.sitePerformance==='lite';
// صور الثيم بالترتيب: الخلفية، مباشر، أفلام، مسلسلات، ثم شعار النادي إن وُجد
const parts=(t,small=lite())=>{
    if(!t.cards)return [];
    const k=small?'lite':'full';
    return [t[k][0],...t.cards[k],...(t.logo?[t.logo]:[])];
};
const tabs={all:['الكل','All'],sport:['الأندية','Clubs'],movie:['الأفلام','Movies'],series:['المسلسلات','Series'],design:['أماكن','Places'],star:['المفضلة','Favorites']};
let group='all',skinEpoch=0,applied='default';
const badge=el('img');
badge.id='themeBadge';badge.hidden=true;badge.alt='';
$('dashboard-nav').querySelector('.logo-img-custom').after(badge);
const vars=['--mz-wall','--mz-live','--mz-movie','--mz-series'];
// true = الثيم على الشاشة، false = صورة ناقصة أو تالفة، null = جا بعده اختيار أحدث
async function apply(t,small) {
    const id=++skinEpoch,css=document.body.style;
    const clear=()=>{
        document.body.classList.remove('mz-skin');
        for(const k of [...vars,'--mz-a'])css.removeProperty(k);
        badge.hidden=true;badge.removeAttribute('src');applied='default';
    };
    // ثيم من النسخة التجريبية القديمة (بلا صور بطاقات) يرجع للأصلي
    if(!t?.cards){clear();return true}
    try {
        const pics=await Promise.all(parts(t,small).map(p=>native('image',p.id)));
        if(id!==skinEpoch)return null;
        vars.forEach((k,i)=>css.setProperty(k,'url("'+pics[i]+'")'));
        css.setProperty('--mz-a',t.accent);
        badge.hidden=!pics[4];
        if(pics[4])badge.src=pics[4];
        document.body.classList.add('mz-skin');applied=t.id;
        return true;
    }catch{if(id!==skinEpoch)return null;clear();return false}
}
const restore=()=>{const a=get('active',null);return apply(a?.theme,a?.small)};
// المصغّرات مرفقة مع البرنامج؛ ثيم أضيف بعد التثبيت تنزل مصغّرته من الموقع
function showThumb(img,t) {
    img.onerror=!t.thumb?null:async()=>{
        img.onerror=null;
        try{img.src=await native('image',t.thumb.id)}
        catch{try{await native('download',t.thumb.id);img.src=await native('image',t.thumb.id)}catch{}}
    };
    img.src=t.thumb?'player-data/thumbs/'+t.thumb.id+'.webp':bundled+'thumb.webp';
}
async function gallery() {
    const {id,tools}=start('mxLib',tr('ثيمات الميزو','ALmEz0 themes'));
    group='all';
    let installed=[],items=[],sel,timer=0,busy=false;
    const hero=el('div',null,'mxHero'),soft=el('img',null,'',hero),sharp=el('img',null,'',hero);
    soft.alt=sharp.alt='';panel.prepend(hero);
    const about=el('div',null,'mxAbout',panel),name=el('h3',null,'',about),text=el('p',null,'',about),go=el('div',null,'mxRow',about);
    const use=button(go,'',()=>install(),true),star=button(go,'',()=>{
        const list=get('stars',[]);
        save('stars',list.includes(sel.id)?list.filter(x=>x!==sel.id):[...list,sel.id]);show();
    });
    const tabRow=el('div',null,'mxTabs',panel),rail=el('div',null,'mxRail',panel);
    const current=()=>applied; // المعروض فعلاً: ثيم محفوظ ناقصة صوره يقدر الزبون يعاود ينزّله
    const missing=t=>parts(t).filter(p=>!installed.includes(p.id));
    const size=l=>{const kb=l.reduce((s,p)=>s+p.size,0)/1024;return kb<1000?Math.ceil(kb)+' KB':(kb/1024).toFixed(1)+' MB'};
    function show() {
        name.textContent=title(sel);text.textContent=note(sel);
        const left=missing(sel),on=sel.id===current();
        use.textContent=on?tr('هذا ثيمك الحالي','Current theme'):left.length?tr('نزّل واستعمل','Download & use')+' · '+size(left):tr('استعمل الثيم','Use theme');
        use.classList.toggle('mxNow',on);
        star.textContent=get('stars',[]).includes(sel.id)?tr('★ في المفضلة','★ Favorite'):tr('☆ للمفضلة','☆ Favorite');
        star.hidden=sel===defs;
        for(const b of rail.children)b.classList.toggle('mxOn',b.theme===sel);
    }
    // الخلفية الكبيرة: لون ناعم من المصغّرة فوراً، ثم الصورة الواضحة لمّا يثبت الاختيار
    function select(t) {
        if(busy||sel===t)return;
        sel=t;show();
        showThumb(soft,t);sharp.classList.remove('mxIn');
        clearTimeout(timer);
        timer=setTimeout(async()=>{
            try{
                let src=bundled+'bg.webp';
                if(t!==defs){
                    const want=parts(t)[0],p=installed.includes(want.id)?want:t.lite[0];
                    if(!installed.includes(p.id)){await native('download',p.id);installed.push(p.id)}
                    src=await native('image',p.id);
                }
                const pic=new Image();pic.src=src;await pic.decode();
                if(id!==epoch||sel!==t)return;
                sharp.src=src;sharp.classList.add('mxIn');
                if(!busy)show();
            }catch{}
        },320);
    }
    async function install() {
        const t=sel;
        if(busy)return;
        if(t.id===current()){close();return}
        busy=true;
        try{
            const list=missing(t);
            for(const [i,p] of list.entries()) {
                use.textContent=tr('جارٍ التنزيل ','Downloading ')+(i+1)+' / '+list.length;
                await native('download',p.id);installed.push(p.id);
                if(id!==epoch)return;
            }
            const small=lite(),done=await apply(t===defs?null:t,small);
            if(done===null)return;
            if(!done)throw Error('image');
            save('active',t===defs?null:{theme:t,small});
            if(id===epoch)close();
        }catch{
            restore();
            if(id!==epoch)return;
            status(tr('ما نزلش الثيم. شوف النت وعاود. ثيمك الحالي زي ما هو.','Download failed. Check your connection. Your theme is unchanged.'),true);
            native('installed').then(x=>{installed=x;if(id===epoch)show()}).catch(()=>{});
        }finally{busy=false;if(id===epoch)show()}
    }
    function render() {
        const fav=get('stars',[]);
        tabRow.replaceChildren();rail.replaceChildren();
        for(const [k,label] of Object.entries(tabs)) button(tabRow,tr(...label),()=>{group=k;render();tabRow.querySelector('.mxOn').focus()},k===group);
        const list=[defs,...items].filter(t=>group==='all'||t.group===group||group==='star'&&fav.includes(t.id));
        for(const t of list) {
            // الضغط بالماوس يعرض الثيم، وبالكيبورد التنقل يعرضه والضغط يستعمله
            const b=button(rail,null,()=>{if(sel===t&&keys)return install();select(t)});
            b.className='mxTile'+(t===sel?' mxOn':'');b.theme=t;
            const img=el('img',null,'',b);img.alt='';img.loading='lazy';showThumb(img,t);
            el('b',title(t),'',b);
            el('small',t.id===current()?tr('الحالي','Current'):tr(...(tabs[t.group]||['الأصلي','Original'])),'',b);
            b.onfocus=()=>{if(keys){select(t);b.scrollIntoView({inline:'center',block:'nearest'})}};
        }
        if(!list.length)el('p',tr('ما اخترتش ثيمات مفضلة لتوا','No favorites yet'),'',rail);
    }
    button(tools,tr('مصادر الصور','Photo credits'),()=>credits(items));
    const mark=l=>l.map(t=>t.id+t.thumb?.id).join();
    async function load(refresh) {
        const [c,i]=await Promise.all([native('catalog',refresh),native('installed')]);
        if(id!==epoch||busy)return;
        installed=i;
        const next=c.items.filter(t=>t.cards);
        if(refresh&&mark(next)===mark(items))return;
        const keep=refresh?sel.id:current(),focused=rail.contains(document.activeElement);
        items=next;sel=null;
        const t=items.find(t=>t.id===keep)||defs;
        render();select(t);
        if(focused||!refresh)(refresh?rail.querySelector('.mxOn'):use)?.focus({preventScroll:true});
        rail.querySelector('.mxOn')?.scrollIntoView({inline:'center',block:'nearest'});
    }
    // نمسح صور الثيمات اللي ما عادش في المكتبة، ونخلي ثيم الزبون الحالي دائماً
    async function clean() {
        const a=get('active',null)?.theme,all=t=>[...t.full,...t.lite,...(t.cards?[...t.cards.full,...t.cards.lite]:[]),t.logo,t.thumb].filter(Boolean);
        const keep=new Set([...items,...(a?[a]:[])].flatMap(all).map(p=>p.id));
        for(const x of installed.filter(x=>!keep.has(x)))await native('remove',x);
    }
    try{await load(false)}catch{if(id===epoch){render();select(defs);status(tr('تعذّر فتح المكتبة','Library unavailable'),true)}}
    load(true).then(()=>{if(items.length)return clean()}).catch(()=>{});
}
function credits(items) {
    start('mxCredits',tr('مصادر الصور','Photo credits'),gallery);
    el('p',tr('الصور برخص مفتوحة، وقصّيناها وعدّلنا ألوانها. شعارات الأندية ملك لأصحابها.','Photos are openly licensed, cropped and color graded. Club crests belong to their owners.'),'',panel);
    const seen=new Set();
    for(const c of items.flatMap(t=>t.credits||[])) {
        if(seen.has(c.source))continue;
        seen.add(c.source);
        const p=el('p',c.artist+' · ','',panel);
        link(p,c.name,c.source);if(c.url)link(p,c.license,c.url);else el('small',c.license,'',p);
    }
}
function link(parent,name,url){
    if(!/^https?:\/\/(commons\.wikimedia\.org|creativecommons\.org|www\.geonames\.org|api\.met\.no)\//.test(url))return;
    const a=el('a',name,'',parent);a.href=url;a.onclick=e=>{e.preventDefault();window.electronAPI.openExternal(url)};
}

/* ===== الساعة والطقس ===== */
const SUN='<circle cx="32" cy="32" r="14" fill="url(#mzSun)"/><path d="M32 5v7M32 52v7M5 32h7M52 32h7M13 13l5 5M46 46l5 5M51 13l-5 5M18 46l-5 5" stroke="#ffc93c" stroke-width="4" stroke-linecap="round"/>';
const CLOUD='<path d="M18 42a11 11 0 0 1-1-22 16 16 0 0 1 30-2 12 12 0 0 1 0 24z" fill="url(#mzCloud)"/>';
const FRONT='<path d="M16 55a11 11 0 0 1-1-22 15 15 0 0 1 28-2 12 12 0 0 1 0 24z" fill="url(#mzCloud)"/>';
const ICONS={sun:SUN,moon:'<path d="M42 9a24 24 0 1 0 13 33A20 20 0 0 1 42 9z" fill="#ffe9a8"/>',
    part:'<circle cx="42" cy="23" r="11" fill="url(#mzSun)"/><path d="M42 4v5M22 11l4 4M62 11l-4 4M60 30h-5" stroke="#ffc93c" stroke-width="3.4" stroke-linecap="round"/>'+FRONT,
    partnight:'<path d="M46 6a16 16 0 1 0 12 22A14 14 0 0 1 46 6z" fill="#ffe9a8"/>'+FRONT,
    cloud:'<path d="M18 50a12 12 0 0 1-1-24 16 16 0 0 1 31-2 13 13 0 0 1-1 26z" fill="url(#mzCloud)"/>',
    fog:CLOUD+'<path d="M12 50h40M18 58h28" stroke="#c3d2e3" stroke-width="4" stroke-linecap="round"/>',
    rain:CLOUD+'<path d="M21 49l-3 8M33 49l-3 8M45 49l-3 8" stroke="#58b7ff" stroke-width="4" stroke-linecap="round"/>',
    snow:CLOUD+'<path d="M19 50v.1M32 50v.1M45 50v.1M25 58v.1M38 58v.1" stroke="#fff" stroke-width="6" stroke-linecap="round"/>',
    thunder:CLOUD+'<path d="M35 44l-9 10h8l-4 8" fill="none" stroke="#ffc93c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'};
document.body.insertAdjacentHTML('beforeend','<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><radialGradient id="mzSun"><stop offset="0" stop-color="#fff0a8"/><stop offset=".6" stop-color="#ffc93c"/><stop offset="1" stop-color="#ff9f1c"/></radialGradient><linearGradient id="mzCloud" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#b9cbe0"/></linearGradient></defs></svg>');
// رمز خدمة الطقس ← رسمة ووصف
function sky(code) {
    const night=/night/.test(code);
    if(/thunder/.test(code))return ['thunder','رعد ومطر','Thunderstorm'];
    if(/snow|sleet/.test(code))return ['snow','ثلج','Snow'];
    if(/heavyrain/.test(code))return ['rain','مطر قوي','Heavy rain'];
    if(/lightrain/.test(code))return ['rain','مطر خفيف','Light rain'];
    if(/rain/.test(code))return ['rain','مطر','Rain'];
    if(/fog/.test(code))return ['fog','ضباب','Fog'];
    if(/^cloudy/.test(code))return ['cloud','غائم','Cloudy'];
    if(/partly/.test(code))return [night?'partnight':'part','غائم جزئياً','Partly cloudy'];
    if(/fair/.test(code))return [night?'partnight':'part','سحب خفيفة','Mostly clear'];
    if(/clear/.test(code))return night?['moon','سماء صافية','Clear']:['sun','مشمس','Sunny'];
    return ['cloud','',''];
}
function picture(parent,code) {
    const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
    s.setAttribute('viewBox','0 0 64 64');s.setAttribute('aria-hidden','true');
    s.innerHTML=ICONS[sky(code)[0]];parent.append(s);
}
let prefs=get('clock',{}),weather=get('forecast',null),loading=false,retry=0,weatherShown=false,timer,drawn=null;
// النسخة التجريبية السابقة ما كانتش تحفظ رمز كل يوم: نعاودو التنزيل بدل رسمة ناقصة
if(weather&&!weather.days?.[0]?.icon)weather=null;
const key=c=>c&&[c.lat,c.lon,c.zone].join('|');
const temp=n=>Math.round(prefs.f?n*1.8+32:n)+'°';
const town=c=>en()?c.en:c.ar||c.en;
function cityText(c) {
    let country=c.country;
    try{country=new Intl.DisplayNames([en()?'en':'ar'],{type:'region'}).of(c.country)}catch{}
    return town(c)+(country?tr('، ',', ')+country:'');
}
function format(options,date=new Date(),locale=en()?'en-GB':'ar-LY-u-nu-latn') {
    if(prefs.cityTime&&prefs.city?.zone)try{return new Intl.DateTimeFormat(locale,{...options,timeZone:prefs.city.zone}).format(date)}catch{}
    return new Intl.DateTimeFormat(locale,options).format(date);
}
function hourMinute(date=new Date()) {
    const [h,m]=format({hourCycle:'h23',hour:'2-digit',minute:'2-digit'},date,'en-GB').split(':');
    return [(prefs.h24?h:String(+h%12||12).padStart(2,'0'))+':'+m,prefs.h24?'':+h<12?tr('صباحاً','AM'):tr('مساءً','PM')];
}
function recent(){return prefs.city&&weather?.key===key(prefs.city)&&Date.now()-weather.time<21600000}
function tick() {
    clearTimeout(timer);
    const [time,half]=hourMinute();
    $('currentTime').textContent=time;$('mzAmPm').textContent=half;
    $('mzDate').textContent=format({weekday:'long',day:'numeric',month:'long'});
    const w=recent()&&weather,c=prefs.city,off=!native||prefs.hide;
    const state=off?'':[w&&w.icon+temp(w.temp),c&&town(c),!!finding,en()].join('|');
    if(state!==drawn){
        drawn=state;
        const box=$('mzWeather');box.replaceChildren();
        if(!off){
            picture(box,w?w.icon:'partlycloudy_day');
            const t=el('span',null,'',box);
            if(w)el('b',temp(w.temp),'',t);
            el('span',c?town(c):finding?tr('نحدد في مدينتك…','Finding your city…'):tr('اختار مدينتك','Choose your city'),'',t).id='mzPlace';
        }
    }
    timer=setTimeout(tick,60100-Date.now()%60000);
    const home=!document.hidden&&!$('dashboard-nav').classList.contains('hidden')&&!document.body.matches('.in-live-fullscreen');
    if(!home||!native||!weatherShown&&prefs.hide)return;
    if(!c)detect();
    else if(!loading&&Date.now()>retry&&(!recent()||Date.now()>weather.until))update();
}
// أول تشغيل: نعرفو المدينة وحدنا من عنوان الإنترنت (بلا GPS). اللي اختارها الزبون بيده ما نلمسوهاش
let finding=null,nextTry=0;
async function detect(force) {
    if(!force&&(finding||Date.now()<nextTry))return false;
    if(!finding){
        finding=native('auto').catch(()=>{nextTry=Date.now()+900000}).finally(()=>{finding=null});
        if(!force)setTimeout(tick);
    }
    const was=prefs.city,c=await finding;
    // مدينة اختارها الزبون بيده أثناء الانتظار ما نبدلوهاش
    if(c&&(!prefs.city||force&&prefs.city===was))setCity({...c,approx:true});
    else tick();
    return !!c;
}
async function update(){
    const c=prefs.city;
    loading=true;
    try{
        const res=await native('weather',c);
        if(key(c)!==key(prefs.city))return;
        weather={...res,key:key(c)};
        save('forecast',weather);
    }catch{if(key(c)===key(prefs.city))retry=Date.now()+300000}
    finally{
        loading=false;
        tick();
        if(weatherShown&&panel.className.includes('mxWx'))settings();
    }
}
function setCity(city) {
    prefs.city=city;prefs.hide=false;retry=0;
    save('clock',prefs);tick();
}
function settings(){
    const focused=document.activeElement?.dataset?.k;
    start('mxWx',tr('الطقس','Weather'));
    weatherShown=true;
    const c=prefs.city,w=recent()&&{...weather};
    if(w){ // بيانات محفوظة من قبل نص الليل: يوم أمس ما يطلعش باسم «اليوم»
        let today;
        try{today=new Intl.DateTimeFormat('sv-SE',{timeZone:c.zone||undefined}).format()}catch{today=new Intl.DateTimeFormat('sv-SE').format()}
        w.days=w.days.filter((d,i,l)=>d.day>=today||i===l.length-1);
    }
    panel.classList.toggle('mxNight',!!w&&/night/.test(w.icon));
    const body=el('div',null,'mxSky',panel),info=el('div',null,'',body);
    el('h3',c?cityText(c):tr('وين ساكن؟','Where are you?'),'',info);
    el('p',w?tr(...sky(w.icon).slice(1)):!c?tr('اختار مدينتك باش يطلعلك الطقس','Choose your city to see the weather'):
        loading?tr('جارٍ تحديث الطقس…','Updating…'):tr('الطقس مش متاح توا، نعاودو بعد شوية','Weather unavailable, retrying soon'),'',info);
    if(w){
        const big=el('div',null,'mxBig',info);
        picture(big,w.icon);el('b',temp(w.temp),'',big);
        const facts=el('div',null,'mxFacts',info);
        const fact=(v,k)=>{const d=el('div',null,'',facts);el('b',v,'',d);el('span',k,'',d)};
        fact(Math.round(w.humidity)+'%',tr('الرطوبة','Humidity'));
        fact(Math.round(w.wind*3.6)+tr(' كم/س',' km/h'),tr('الرياح','Wind'));
        fact(temp(w.days[0].max)+' / '+temp(w.days[0].min),tr('اليوم','Today'));
    }
    const actions=el('div',null,'mxRow',info);
    const change=button(actions,c?tr('غيّر المدينة','Change city'):tr('اختار المدينة','Choose city'),cityPicker,true);change.dataset.k='city';
    const opt=(k,label)=>{button(actions,(prefs[k]?'✓ ':'')+label,()=>{prefs[k]=!prefs[k];save('clock',prefs);tick();settings()}).dataset.k=k};
    opt('h24',tr('24 ساعة','24-hour'));opt('f',tr('فهرنهايت','Fahrenheit'));
    if(c)opt('cityTime',tr('توقيت المدينة','City time'));
    opt('hide',tr('إخفاء الطقس','Hide weather'));
    if(w){
        const days=el('div',null,'mxDays',body),lo=Math.min(...w.days.map(d=>d.min)),hi=Math.max(...w.days.map(d=>d.max)),span=Math.max(1,hi-lo);
        w.days.forEach((d,i)=>{
            const r=el('div',null,'',days);
            el('span',i?new Intl.DateTimeFormat(en()?'en-GB':'ar-LY',{weekday:'long',timeZone:'UTC'}).format(new Date(d.day+'T12:00Z')):tr('اليوم','Today'),'',r);
            picture(r,d.icon||'cloudy');
            el('span',temp(d.min),'mxLow',r);
            const bar=el('i',null,'',el('s',null,'',r));
            bar.style.insetInlineStart=Math.min(94,(d.min-lo)/span*100)+'%';bar.style.width=Math.max(6,(d.max-d.min)/span*100)+'%';
            el('span',temp(d.max),'',r);
        });
    }
    const foot=el('p',(w?(Date.now()>w.until?tr('بيانات محفوظة، آخر تحديث ','Saved data, updated '):tr('آخر تحديث ','Updated '))+hourMinute(new Date(w.time)).join(' ')+' · ':'')+
        (c?.approx?tr('المدينة تقريبية حسب خط النت · ','City is approximate, based on your connection · '):''),'mxFoot',panel);
    link(foot,'MET Norway','https://api.met.no/');link(foot,'GeoNames','https://www.geonames.org/');link(foot,'CC BY 4.0','https://creativecommons.org/licenses/by/4.0/');
    (panel.querySelector('[data-k="'+focused+'"]')||change).focus();
}
function cityPicker() {
    const {id}=start('mxPick',tr('اختار مدينتك','Choose your city'),settings);
    const line=el('div',null,'mxRow',panel),input=el('input',null,'',line);
    input.maxLength=50;input.placeholder=tr('اكتب اسم المدينة بالعربي أو الإنجليزي','Type a city name');
    const results=el('div',null,'mxRow',panel);
    let wait=0;
    async function search(){
        const q=input.value.trim();
        clearTimeout(wait);
        if(q.length<2){results.replaceChildren();return}
        const list=await native('cities',q);
        if(id!==epoch||input.value.trim()!==q)return;
        status('');results.replaceChildren();
        for(const c of list) button(results,cityText(c),()=>{setCity(c);settings()});
        if(!list.length)el('p',tr('ما لقيناهاش. جرّب مدينة قريبة منك.','Not found. Try a nearby city.'),'',results);
    }
    const fail=()=>status(tr('تعذّر البحث','Search failed'),true);
    input.oninput=()=>{clearTimeout(wait);wait=setTimeout(()=>search().catch(fail),250)};
    input.onkeydown=e=>{if(e.key==='Enter')search().then(()=>results.querySelector('button')?.focus()).catch(fail)};
    button(line,tr('حدد مدينتي تلقائياً','Detect my city'),async()=>{
        status(tr('نحدد في مدينتك…','Finding your city…'));
        const ok=await detect(true);
        if(id!==epoch)return;
        if(ok)settings();
        else status(tr('ما قدرناش نعرفوها. اكتب اسمها فوق.','Could not detect it. Type its name above.'),true);
    });
    el('p',tr('التحديد التلقائي تقريبي حسب عنوان الإنترنت، ومن غير GPS: خدمة ipapi.is تعطينا المدينة، وخدمة MET Norway تعطينا الطقس.','Detection is approximate, based on your internet address, without GPS: ipapi.is provides the city and MET Norway the weather.'),'mxFoot',panel);
    input.focus();
}
if(native){
    $('authThemes').onclick=$('navThemes').onclick=()=>gallery();
    $('mzClock').onclick=()=>{retry=0;settings();tick()};
    restore();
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
