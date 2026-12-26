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
// «الميزو العصري» (كان اسمه الأصلي): صور حقيقية داخل البرنامج وأزرار بلون واحد. الكلاسيكي هو اللي يظهر أول مرة
const defs={id:'default',name:'الميزو العصري',en:'ALmEz0 Modern',accent:'#c01f3c',
    note:'صور حقيقية وشكل عصري',noteEn:'Real photos with a modern look'};
// «الكلاسيكي»: شكل الميزو قبل 2.2.3 (خلفية البوسترات، البطاقات الملوّنة، الأزرار الملوّنة). داخل البرنامج بلا تنزيل
const classic={id:'mz-classic',name:'الكلاسيكي',en:'Classic',accent:'#c01f3c',
    note:'ألوان الميزو الأولى: بطاقات ملوّنة وخلفية البوسترات',noteEn:'The first ALmEz0 colors: colored cards and the poster background'};
const title=t=>en()?t.en:t.name;
const note=t=>en()?t.noteEn||'':t.note;
const lite=()=>document.documentElement.dataset.sitePerformance==='lite';
// صور الثيم بالترتيب: الخلفية، مباشر، أفلام، مسلسلات، ثم شعار النادي إن وُجد
const parts=(t,small=lite())=>{
    if(!t.cards)return [];
    const k=small?'lite':'full';
    return [t[k][0],...t.cards[k],...(t.logo?[t.logo]:[])];
};
const tabs={all:['الكل','All'],sport:['الأندية','Clubs'],movie:['الأفلام','Movies'],series:['المسلسلات','Series'],design:['أماكن','Places'],nature:['طبيعة','Nature'],mine:['صوري','My photos'],star:['المفضلة','Favorites']};
let group='all',skinEpoch=0,applied='default';
const badge=el('img');
badge.id='themeBadge';badge.hidden=true;badge.alt='';
$('dashboard-nav').querySelector('.logo-img-custom').after(badge);
const vars=['--mz-wall','--mz-live','--mz-movie','--mz-series'];
// true = الثيم على الشاشة، false = صورة ناقصة أو تالفة، null = جا بعده اختيار أحدث
async function apply(t,small) {
    const id=++skinEpoch,css=document.body.style;
    const clear=()=>{
        document.body.classList.remove('mz-skin','mz-mono','mz-classic','mz-mine');
        for(const k of [...vars,'--mz-a'])css.removeProperty(k);
        badge.hidden=true;badge.removeAttribute('src');applied='default';
    };
    const toClassic=()=>{clear();document.body.classList.add('mz-classic');applied=classic.id};
    // ما اختارش حتى شي (أو ثيم قديم بلا صور بطاقات) = الكلاسيكي. العصري محفوظ باسمه {id:'default'}
    if(t?.id===defs.id){clear();document.body.classList.add('mz-mono');return true}
    if(!t?.cards){toClassic();return true}
    try {
        const pics=await Promise.all(parts(t,small).map(p=>native('image',p.id)));
        if(id!==skinEpoch)return null;
        vars.forEach((k,i)=>css.setProperty(k,'url("'+pics[i]+'")'));
        css.setProperty('--mz-a',t.accent);
        badge.hidden=!pics[4];
        if(pics[4])badge.src=pics[4];
        document.body.classList.remove('mz-classic');
        document.body.classList.add('mz-skin','mz-mono');document.body.classList.toggle('mz-mine',isMine(t));applied=t.id;
        return true;
    }catch{if(id!==skinEpoch)return null;toClassic();return false}
}
const restore=()=>{
    // 2.2.3–2.2.5 كانت تحفظ اختيار «الأصلي» (العصري توا) كـ null: اختاره بنفسه، فيبقى عليه مش الكلاسيكي
    try{if(localStorage.getItem('mx.active')==='null')save('active',{theme:{id:defs.id},small:lite()})}catch{}
    const a=get('active',null);return apply(a?.theme,a?.small);
};

// ===== «ثيم من صورتك» (طلب المالك 21/12/2026، نفس PhotoTheme في أندرويد) =====
// صورة وحدة → خلفية + ثلاث قصّات للبطاقات (الأماكن اللي فيها تفاصيل أكثر) + اللون الغالب في الصورة.
// الصور تتحفظ في جهاز العميل بس (مجلد الثيمات، باسم بصمتها)، وما تطلعش لأي سيرفر.
const MINE_MAX=3;
const isMine=t=>!!t&&String(t.id||'').startsWith('mine-');
const mineList=()=>get('mine',[]).filter(isMine);
const addT={id:'add-photo',group:'mine',name:'ثيم من صورتك',en:'Theme from your photo',
    note:'اختر صورة من جهازك (نادٍ، عائلة، منظر…) وسنصنع منها الخلفية والبطاقات والألوان. تبقى الصورة في جهازك فقط.',
    noteEn:'Pick a photo (a club, family, a view…). We build the background, cards and colors from it. It stays on this device only.'};
const ADD_SVG='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><rect x="2" y="2" width="476" height="266" rx="28" fill="#16202e" stroke="#ffffff66" stroke-width="4"/><path d="M150 190l55-70 40 45 25-25 60 50z" fill="#ffffff33"/><circle cx="300" cy="92" r="18" fill="#ffffff4d"/><circle cx="330" cy="190" r="46" fill="#0a0e16"/><path d="M323 165h14v18h18v14h-18v18h-14v-18h-18v-14h18z" fill="#fff"/></svg>');
function pickFile() {
    return new Promise(res=>{
        const i=el('input');i.type='file';i.accept='image/*';
        i.onchange=()=>res(i.files[0]||null);i.addEventListener('cancel',()=>res(null));
        i.click();
    });
}
async function loadPhoto(file) {
    if(!file||file.size>40e6) throw Error('photo');
    const b=await createImageBitmap(file,{imageOrientation:'from-image'});
    const k=Math.min(1,2400/Math.max(b.width,b.height));
    const c=new OffscreenCanvas(Math.max(1,Math.round(b.width*k)),Math.max(1,Math.round(b.height*k)));
    c.getContext('2d').drawImage(b,0,0,c.width,c.height);b.close();
    return c;
}
function hsv(r,g,b) {
    const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
    let h=0;
    if(d)h=max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
    return [h*60,max?d/max:0,max/255];
}
function rgbOf(h,s,v) {
    const f=n=>{const k=(n+h/60)%6;return Math.round(255*(v-v*s*Math.max(0,Math.min(k,4-k,1))))};
    return [f(5),f(3),f(1)];
}
const hexOf=([r,g,b])=>'#'+[r,g,b].map(x=>x.toString(16).padStart(2,'0')).join('');
/* اللون الغالب الحيّ (مش الرمادي ولا الأسود)، بدرجة تنفع مع الكتابة البيضاء */
function accentOf(src) {
    const w=64,h=Math.max(1,Math.round(64*src.height/src.width)),c=new OffscreenCanvas(w,h),x=c.getContext('2d');
    x.drawImage(src,0,0,w,h);
    const d=x.getImageData(0,0,w,h).data,bins=new Array(24).fill(0);
    for(let i=0;i<d.length;i+=4){const [hh,ss,vv]=hsv(d[i],d[i+1],d[i+2]);if(ss>=.28&&vv>=.25)bins[Math.floor(hh/15)%24]+=ss*vv}
    let best=-1;bins.forEach((v,i)=>{if(v>0&&(best<0||v>bins[best]))best=i});
    return best<0||bins[best]<2?[192,31,60]:rgbOf(best*15+7.5,.78,.7);
}
/* خريطة التفاصيل (حواف + ألوان حيّة + ميل خفيف للنص) ثم أحسن نافذة بالنسبة المطلوبة بعيدة عن اللي قبلها */
function energy(src) {
    const work=160,w=src.width>=src.height?work:Math.max(8,Math.round(work*src.width/src.height)),h=src.width>=src.height?Math.max(8,Math.round(work*src.height/src.width)):work;
    const c=new OffscreenCanvas(w,h),x=c.getContext('2d');x.drawImage(src,0,0,w,h);
    const d=x.getImageData(0,0,w,h).data,lum=new Float32Array(w*h),sat=new Float32Array(w*h);
    for(let i=0;i<w*h;i++){const r=d[i*4],g=d[i*4+1],b=d[i*4+2];lum[i]=.299*r+.587*g+.114*b;const [,ss,vv]=hsv(r,g,b);sat[i]=ss*vv}
    const W=w+1,sum=new Float64Array(W*(h+1));
    for(let y=0;y<h;y++){let row=0;for(let xx=0;xx<w;xx++){
        const gx=Math.abs(lum[y*w+Math.min(w-1,xx+1)]-lum[y*w+Math.max(0,xx-1)]),gy=Math.abs(lum[Math.min(h-1,y+1)*w+xx]-lum[Math.max(0,y-1)*w+xx]);
        const dx=(xx+.5)/w-.5,dy=(y+.5)/h-.45,bias=1-.5*Math.hypot(dx,dy);
        row+=(gx+gy+40*sat[y*w+xx])*bias;sum[(y+1)*W+xx+1]=sum[y*W+xx+1]+row;
    }}
    const sx=src.width/w,sy=src.height/h;
    const area=(x0,y0,ww,hh)=>sum[(y0+hh)*W+x0+ww]-sum[y0*W+x0+ww]-sum[(y0+hh)*W+x0]+sum[y0*W+x0];
    const toSrc=(x0,y0,ww,hh)=>({x:Math.round(x0*sx),y:Math.round(y0*sy),w:Math.min(src.width,Math.round(ww*sx)),h:Math.min(src.height,Math.round(hh*sy))});
    const over=(a,b)=>{const iw=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),ih=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);return iw<=0||ih<=0?0:iw*ih/Math.min(a.w*a.h,b.w*b.h)};
    return {best(aspect,avoid=[],zoom=1){
        let hh=Math.round(Math.min(h,w/aspect)/zoom),ww=Math.round(hh*aspect);
        hh=Math.max(4,Math.min(h,hh));ww=Math.max(4,Math.min(w,ww));
        const step=Math.max(1,Math.floor(Math.min(w,h)/40));let best=null,score=-1;
        for(let y=0;y+hh<=h;y+=step)for(let x0=0;x0+ww<=w;x0+=step){
            const r=toSrc(x0,y,ww,hh),o=avoid.reduce((m,a)=>Math.max(m,over(r,a)),0);
            const v=area(x0,y,ww,hh)/(ww*hh)*(1-.85*o);
            if(v>score){score=v;best=r}
        }
        return best||toSrc((w-ww)>>1,(h-hh)>>1,ww,hh);
    }};
}
const shiftHue=(rgb,deg)=>{const [h,s,v]=hsv(...rgb);return rgbOf((h+deg+360)%360,s,v)};
async function cut(src,r,w,h,tint) {
    const c=new OffscreenCanvas(w,h),x=c.getContext('2d');
    x.imageSmoothingQuality='high';x.drawImage(src,r.x,r.y,r.w,r.h,0,0,w,h);
    if(tint){x.fillStyle=`rgba(${tint.join(',')},.16)`;x.fillRect(0,0,w,h)}
    let q=.84,blob;
    do{blob=await c.convertToBlob({type:'image/webp',quality:q});q-=.12}while(blob.size>1e6&&q>.5);
    return native('put',new Uint8Array(await blob.arrayBuffer()));
}
const cardTint=(accent,i)=>shiftHue(accent,i===0?0:i===1?32:-32);
async function createMine(file) {
    const list=mineList();
    if(list.length>=MINE_MAX) throw Error('max');
    const src=await loadPhoto(file),e=energy(src),accent=accentOf(src);
    const bg=e.best(1920/1080),taken=[],cards=[];
    for(const z of [1,1.6,1]){const r=e.best(640/760,taken,z);taken.push(r);cards.push(r)}
    let n=1;while(list.some(t=>t.name==='صورتي '+n))n++;
    const t={id:'mine-'+Date.now(),group:'mine',name:'صورتي '+n,en:'My photo '+n,
        note:'ثيم من صورتك، محفوظ في جهازك فقط',noteEn:'Made from your photo, kept on this device only',
        accent:hexOf(accent),colors:[hexOf(accent),'#1b2230',hexOf(accent)],
        full:[await cut(src,bg,1920,1080)],lite:[await cut(src,bg,1280,720)],thumb:await cut(src,bg,480,270),
        cards:{full:[],lite:[]}};
    for(let i=0;i<3;i++){
        t.cards.full.push(await cut(src,cards[i],640,760,cardTint(accent,i)));
        t.cards.lite.push(await cut(src,cards[i],400,475,cardTint(accent,i)));
    }
    return t; // مسودّة: تتحفظ لما يضغط «استعمل الثيم»
}
const mineFiles=t=>[...(t.full||[]),...(t.lite||[]),...(t.cards?[...t.cards.full,...t.cards.lite]:[]),t.thumb].filter(Boolean).map(p=>p.id);
async function dropUnused(old,keep=[]) {
    const used=new Set([...mineList(),...keep].flatMap(mineFiles)),a=get('active',null)?.theme;
    if(a)mineFiles(a).forEach(x=>used.add(x));
    for(const x of old)if(!used.has(x))await native('remove',x).catch(()=>{});
}
async function replaceMine(t,card,file) {
    const src=await loadPhoto(file),r=energy(src).best(640/760),tint=cardTint(hsvHex(t.accent),card);
    const next=JSON.parse(JSON.stringify(t));
    next.cards.full[card]=await cut(src,r,640,760,tint);
    next.cards.lite[card]=await cut(src,r,400,475,tint);
    save('mine',mineList().map(x=>x.id===t.id?next:x));
    return next;
}
function hsvHex(h){const m=/^#?([0-9a-f]{6})$/i.exec(h||'');const n=m?parseInt(m[1],16):0xc01f3c;return [n>>16&255,n>>8&255,n&255]}
// المصغّرات مرفقة مع البرنامج؛ ثيم أضيف بعد التثبيت تنزل مصغّرته من الموقع
function showThumb(img,t) {
    if(t===addT){img.onerror=null;img.src=ADD_SVG;return}
    if(isMine(t)){img.onerror=null;native('image',t.thumb.id).then(x=>{img.src=x}).catch(()=>{});return}
    img.onerror=!t.thumb?null:async()=>{
        img.onerror=null;
        try{img.src=await native('image',t.thumb.id)}
        catch{try{await native('download',t.thumb.id);img.src=await native('image',t.thumb.id)}catch{}}
    };
    img.src=t.thumb?'player-data/thumbs/'+t.thumb.id+'.webp':bundled+(t===classic?'classic.webp':'thumb.webp');
}
// المكتبة من شاشة الدخول: صور العميل الشخصية ما تبانش ولا تتعدّل (أي واحد ماسك الجهاز يقدر يفتحها)
let fromAuth=false;
async function gallery() {
    const priv=fromAuth||!!document.querySelector('.auth-container:not(.hidden)');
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
    // ثيم من صورة العميل: تبديل صورة بطاقة (مباشر/أفلام/مسلسلات) وحذف
    let confirmDelete=false,draft=null; // draft = ثيم من صورة لسه في المعاينة (ما اعتمدهوش)
    const mineShown=()=>priv?[]:[...(draft?[draft]:[]),...mineList()];
    panel.addEventListener('close',()=>{if(draft){const d=draft;draft=null;dropUnused(mineFiles(d))}},{once:true});
    const edits=[['صورة المباشر','Live photo'],['صورة الأفلام','Movies photo'],['صورة المسلسلات','Series photo']]
        .map(([ar,e],i)=>button(go,tr(ar,e),()=>replaceCard(i)));
    const remove=button(go,'',()=>deleteMine());
    const tabRow=el('div',null,'mxTabs',panel),rail=el('div',null,'mxRail',panel);
    const current=()=>applied; // المعروض فعلاً: ثيم محفوظ ناقصة صوره يقدر الزبون يعاود ينزّله
    // صور العميل في جهازه (مش من الموقع): ما تنزلش أبداً، حتى لو قائمة «installed» قديمة
    const missing=t=>isMine(t)?[]:parts(t).filter(p=>!installed.includes(p.id));
    const size=l=>{const kb=l.reduce((s,p)=>s+p.size,0)/1024;return kb<1000?Math.ceil(kb)+' KB':(kb/1024).toFixed(1)+' MB'};
    function show() {
        name.textContent=title(sel);text.textContent=note(sel);
        const own=isMine(sel);
        edits.forEach(b=>b.hidden=!own);remove.hidden=!own;
        remove.textContent=confirmDelete?tr('اضغط مرة ثانية للحذف','Press again to delete'):tr('احذف','Delete');
        if(sel===addT){
            use.textContent=tr('اختر صورة','Pick a photo');use.classList.remove('mxNow');star.hidden=true;
            for(const b of rail.children)b.classList.toggle('mxOn',b.theme===sel);
            return;
        }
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
        if(sel!==t)confirmDelete=false;
        sel=t;show();
        showThumb(soft,t);sharp.classList.remove('mxIn');
        clearTimeout(timer);
        timer=setTimeout(async()=>{
            try{
                let src=t===classic?'photo/player-bg.jpg':bundled+'bg.webp';
                if(isMine(t))src=await native('image',parts(t)[0].id);
                else if(t!==defs&&t!==classic&&t!==addT){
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
        if(t===addT)return pickNew();
        if(draft&&t===draft){save('mine',[draft,...mineList()]);draft=null} // المعاينة عجبته: تتحفظ
        if(t.id===current()){close();return}
        busy=true;
        try{
            const list=missing(t);
            for(const [i,p] of list.entries()) {
                use.textContent=tr('جارٍ التنزيل ','Downloading ')+(i+1)+' / '+list.length;
                await native('download',p.id);installed.push(p.id);
                if(id!==epoch)return;
            }
            const small=lite(),done=await apply(t,small);
            if(done===null)return;
            if(!done)throw Error('image');
            save('active',{theme:t===defs?{id:defs.id}:t,small});
            if(id===epoch)close();
        }catch{
            restore();
            if(id!==epoch)return;
            status(tr('لم يُنزَّل الثيم. تحقق من الإنترنت وأعد المحاولة. ثيمك الحالي كما هو.','Download failed. Check your connection. Your theme is unchanged.'),true);
            native('installed').then(x=>{installed=x;if(id===epoch)show()}).catch(()=>{});
        }finally{busy=false;if(id===epoch)show()}
    }
    const again=t=>{const f=[...mineShown(),...items].find(x=>x.id===t.id)||classic;sel=null;render();select(f);rail.querySelector('.mxOn')?.scrollIntoView({inline:'center',block:'nearest'})};
    async function pickNew() {
        const file=await pickFile();
        if(!file||id!==epoch)return;
        busy=true;status(tr('جاري تجهيز الثيم من صورتك…','Building your theme…'));
        try{
            const t=await createMine(file),old=draft;
            if(id!==epoch){busy=false;await dropUnused(mineFiles(t));return} // المكتبة تسكّرت وهو يتبني
            draft=t;
            if(old)await dropUnused(mineFiles(old),[t]); // معاينة قبلها ما اعتمدهاش
            installed=await native('installed');
            busy=false;if(id!==epoch)return;
            again(t);use.focus();
            status(tr('جاهز! هذه معاينة ثيمك. اضغط «استعمل الثيم» إن أعجبك.','Ready! This is a preview. Press «Use theme» if you like it.'));
        }catch(e){
            busy=false;if(id!==epoch)return;
            status(e?.message==='max'?tr('لديك 3 ثيمات من صورك. احذف واحدًا لتضيف غيره.','You already have 3 photo themes. Delete one first.')
                :tr('تعذّرت قراءة هذه الصورة. جرّب صورة أخرى.','Couldn\'t read this photo. Try another one.'),true);
        }
    }
    async function replaceCard(card) {
        const t=sel;
        if(!isMine(t)||busy)return;
        const file=await pickFile();
        if(!file||id!==epoch)return;
        busy=true;status(tr('جاري تبديل الصورة…','Changing the photo…'));
        try{
            const next=await replaceMine(t,card,file);
            const wasDraft=draft&&draft.id===t.id;
            if(wasDraft)draft=next;
            // المكتبة تسكّرت وهو يبدّل: مسودّة = صورها الجديدة تنمسح (المحفوظ صوره محمية)
            if(id!==epoch&&!mineList().some(x=>x.id===t.id)){busy=false;await dropUnused([...mineFiles(t),...mineFiles(next)]);return}
            if(current()===t.id){ // الثيم مستعمل: الشاشة الرئيسية تتبدّل معاه
                const small=lite();await apply(next,small);save('active',{theme:next,small});
            }
            await dropUnused(mineFiles(t),[next,...(draft?[draft]:[])]);
            installed=await native('installed');
            busy=false;if(id!==epoch)return;
            again(next);status(tr('تم تغيير الصورة.','Photo changed.'));
        }catch{
            busy=false;if(id===epoch)status(tr('تعذّرت قراءة هذه الصورة. جرّب صورة أخرى.','Couldn\'t read this photo. Try another one.'),true);
        }
    }
    async function deleteMine() {
        const t=sel;
        if(!isMine(t)||busy)return;
        if(!confirmDelete){confirmDelete=true;show();return}
        confirmDelete=false;
        if(draft&&draft.id===t.id)draft=null;
        save('mine',mineList().filter(x=>x.id!==t.id));
        save('stars',get('stars',[]).filter(x=>x!==t.id));
        if(current()===t.id){localStorage.removeItem('mx.active');await apply(null)} // يرجع للكلاسيكي
        await dropUnused(mineFiles(t),draft?[draft]:[]);
        installed=await native('installed');
        if(id!==epoch)return;
        again(classic);status(tr('حُذف الثيم وصوره من جهازك.','Theme and its photos deleted from this device.'));
    }
    function render() {
        const fav=get('stars',[]);
        tabRow.replaceChildren();rail.replaceChildren();
        for(const [k,label] of Object.entries(tabs)) if(!(priv&&k==='mine'))button(tabRow,tr(...label),()=>{group=k;render();tabRow.querySelector('.mxOn').focus()},k===group);
        const mine=mineShown();
        const list=[classic,defs,...mine,...(!priv&&mine.length<MINE_MAX?[addT]:[]),...items].filter(t=>group==='all'||t!==defs&&(t.group===group||group==='star'&&fav.includes(t.id)));
        for(const t of list) {
            // الضغط بالماوس يعرض الثيم، وبالكيبورد التنقل يعرضه والضغط يستعمله
            const b=button(rail,null,()=>{if(sel===t&&keys)return install();select(t)});
            b.className='mxTile'+(t===sel?' mxOn':'');b.theme=t;
            const img=el('img',null,'',b);img.alt='';img.loading='lazy';showThumb(img,t);
            el('b',title(t),'',b);
            el('small',t.id===current()?tr('الحالي','Current'):t===addT?tr('جديد','New'):t===classic||t===defs?tr('من الميزو','By ALmEz0'):tr(...(tabs[t.group]||['من الميزو','By ALmEz0'])),'',b);
            b.onfocus=()=>{if(keys){select(t);b.scrollIntoView({inline:'center',block:'nearest'})}};
        }
        if(!list.length)el('p',tr('لم تختر ثيمات مفضلة بعد','No favorites yet'),'',rail);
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
        const t=keep===defs.id?defs:[...mineShown(),...items].find(t=>t.id===keep)||classic;
        render();select(t);
        if(focused||!refresh)(refresh?rail.querySelector('.mxOn'):use)?.focus({preventScroll:true});
        rail.querySelector('.mxOn')?.scrollIntoView({inline:'center',block:'nearest'});
    }
    // نمسح صور الثيمات اللي ما عادش في المكتبة، ونخلي ثيم الزبون الحالي دائماً
    async function clean() {
        const a=get('active',null)?.theme,all=t=>[...(t.full||[]),...(t.lite||[]),...(t.cards?[...t.cards.full,...t.cards.lite]:[]),t.logo,t.thumb].filter(Boolean);
        const keep=new Set([...items,...mineList(),...(draft?[draft]:[]),...(a?[a]:[])].flatMap(all).map(p=>p.id));
        for(const x of installed.filter(x=>!keep.has(x))){
            if(busy||id!==epoch)return; // ثيم من صورة يتبني الآن: نوقفو التنظيف
            await native('remove',x);
        }
    }
    try{await load(false)}catch{if(id===epoch){render();select(defs);status(tr('تعذّر فتح المكتبة','Library unavailable'),true)}}
    load(true).then(()=>{if(items.length)return clean()}).catch(()=>{});
}
function credits(items) {
    start('mxCredits',tr('مصادر الصور','Photo credits'),gallery);
    el('p',tr('الصور برخص مفتوحة، وقد قصصناها وعدّلنا ألوانها. شعارات الأندية ملك لأصحابها.','Photos are openly licensed, cropped and color graded. Club crests belong to their owners.'),'',panel);
    const seen=new Set();
    for(const c of items.flatMap(t=>t.credits||[])) {
        if(seen.has(c.source))continue;
        seen.add(c.source);
        const p=el('p',c.artist+' · ','',panel);
        link(p,c.name,c.source);if(c.url)link(p,c.license,c.url);else el('small',c.license,'',p);
    }
}
function link(parent,name,url){
    if(!/^https?:\/\/(commons\.wikimedia\.org|creativecommons\.org|www\.geonames\.org|api\.met\.no|dhikr\.ly)\//.test(url))return;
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
let prefs=get('clock',{}),weather=get('forecast',null),loading=false,retry=0,weatherShown=false,timer,drawn=null,deviceTried=false;
// 24 ساعة / فهرنهايت / توقيت المدينة / إخفاء الطقس انشالوا (طلب المالك 21/12/2026): الساعة 12 والحرارة مئوية دائماً
for(const k of ['h24','f','cityTime','hide'])delete prefs[k];
// النسخة التجريبية السابقة ما كانتش تحفظ رمز كل يوم: نعاودو التنزيل بدل رسمة ناقصة
if(weather&&(!weather.days?.[0]?.icon||!weather.v))weather=null; // v2 (2026-12-24): الساعات والتفاصيل الجديدة
const key=c=>c&&[c.lat,c.lon,c.zone].join('|');
const temp=n=>Math.round(prefs.f?n*1.8+32:n)+'°';
const town=c=>en()?c.en:c.ar||c.en;
function cityText(c) {
    let country=c.country;
    try{country=new Intl.DisplayNames([en()?'en':'ar'],{type:'region'}).of(c.country)}catch{}
    return town(c)+(country?tr('، ',', ')+country:'');
}
function format(options,date=new Date(),locale=en()?'en-GB':'ar-LY-u-nu-latn',zone) {
    if(zone)try{return new Intl.DateTimeFormat(locale,{...options,timeZone:zone}).format(date)}catch{}
    return new Intl.DateTimeFormat(locale,options).format(date);
}
// zone: وقت صلاة بساعة المدينة نفسها (مدينة في منطقة زمنية غير الجهاز تطلع مواقيتها كيف أهلها يشوفوها)
function hourMinute(date=new Date(),zone) {
    const [h,m]=format({hourCycle:'h23',hour:'2-digit',minute:'2-digit'},date,'en-GB',zone).split(':');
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
            el('span',c?town(c):finding?tr('جارٍ تحديد مدينتك…','Finding your city…'):tr('اختر مدينتك','Choose your city'),'',t).id='mzPlace';
        }
    }
    nextPrayerBar(c,!native); // الصلاة تبقى حتى لو الزبون خبّى الطقس من الشريط (نفس أندرويد)
    const pw=c&&document.querySelector('.mxPrayerWrap'); // لوحة الطقس مفتوحة: العدّاد والصلاة المميزة يتحدثو كل دقيقة
    if(pw?.isConnected){
        const fresh=document.createElement('div');prayerBox(fresh,c);
        pw.querySelector('.mxPrayerLive')?.replaceWith(fresh.querySelector('.mxPrayerLive'));
    }
    timer=setTimeout(tick,60100-Date.now()%60000);
    const home=!document.hidden&&!$('dashboard-nav').classList.contains('hidden')&&!document.body.matches('.in-live-fullscreen');
    if(!home||!native||!weatherShown&&prefs.hide)return;
    if(!c)detect();
    else if(c.approx&&!deviceTried){ // مدينة من خط النت: نجرّبو موقع الجهاز مرة، يبدّلها لو لقى
        deviceTried=true;
        native('device').then(d=>{if(d&&prefs.city?.approx)setCity(d)}).catch(()=>{});
    }
    else if(!loading&&Date.now()>retry&&(!recent()||Date.now()>weather.until))update();
}
// أول تشغيل: نعرفو المدينة وحدنا من عنوان الإنترنت (بلا GPS). اللي اختارها الزبون بيده ما نلمسوهاش
let finding=null,nextTry=0;
async function detect(force) {
    if(!force&&(finding||Date.now()<nextTry))return false;
    if(!finding){
        deviceTried=true; // «auto» يجرّب موقع ويندوز أول: ما نعاودوش PowerShell مرة ثانية
        finding=native('auto').catch(()=>{nextTry=Date.now()+900000}).finally(()=>{finding=null});
        if(!force)setTimeout(tick);
    }
    const was=prefs.city,c=await finding;
    // مدينة اختارها الزبون بيده أثناء الانتظار ما نبدلوهاش
    if(c&&(!prefs.city||force&&prefs.city===was))setCity(c.device?c:{...c,approx:true});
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
// ===== لوحة الطقس (ملاحظات المجرّبين 2026-12-24): الأزرار فوق، بطاقة «الآن»، الساعات القادمة، جدول أيام واضح
// (العظمى ↑ والصغرى ↓ بدل الأشرطة)، بطاقات التفاصيل، الشمس والقمر. نفس WeatherPanel.java في أندرويد.
const WX_DIRS_AR=['شمالية','شمالية شرقية','شرقية','جنوبية شرقية','جنوبية','جنوبية غربية','غربية','شمالية غربية'];
const WX_DIRS_EN=['North','Northeast','East','Southeast','South','Southwest','West','Northwest'];
// اتجاه الرياح: من وين تهب (المصدر يعطي «من»)
const wxDir=d=>Number.isFinite(d)?(en()?WX_DIRS_EN:WX_DIRS_AR)[Math.round(((d%360)+360)%360/45)%8]:'';
function wxUv(u){
    if(!Number.isFinite(u))return null;
    const x=Math.round(u);
    return x<=2?[tr('منخفض','Low'),'#4ade80']:x<=5?[tr('متوسط','Moderate'),'#facc15']:x<=7?[tr('مرتفع','High'),'#fb923c']:x<=10?[tr('مرتفع جدًا','Very high'),'#f87171']:[tr('شديد','Extreme'),'#c084fc'];
}
// طور القمر: عمره من محاق معروف (6 يناير 2000 18:14 UTC) والشهر القمري 29.53 يوم، والجزء المضيء منه
function wxMoon(ms=Date.now()){
    const P=29.530588853,age=(((ms-Date.UTC(2000,0,6,18,14))/864e5)%P+P)%P,lit=(1-Math.cos(2*Math.PI*age/P))/2;
    const i=age<1.85||age>P-1.85?0:age<5.54?1:age<9.23?2:age<12.92?3:age<16.61?4:age<20.30?5:age<23.99?6:7;
    const names=en()?['New moon','Waxing crescent','First quarter','Waxing gibbous','Full moon','Waning gibbous','Last quarter','Waning crescent']
        :['محاق','هلال متزايد','تربيع أول','أحدب متزايد','بدر','أحدب متناقص','تربيع أخير','هلال متناقص'];
    return {name:names[i],emoji:['🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘'][i],lit:Math.round(lit*100)};
}
// الشروق والغروب الفلكيان للمدينة اليوم (نفس معادلات المواقيت بلا أي تعديل)
function wxSun(c,ymd=cityDay(c)){const t=calcTimes(c,ymd,{f:18,i:17});return [t[1],t[4]]}
// «5 م» / «5 PM» بساعة المدينة
function wxHour(ms,zone){
    const h=+format({hour:'2-digit',hourCycle:'h23'},new Date(ms),'en-GB',zone)%24;
    return en()?(h%12||12)+(h<12?' AM':' PM'):(h%12||12)+(h<12?' ص':' م');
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
        w.hours=(w.hours||[]).filter(h=>h[0]>Date.now()-3600000);
    }
    panel.classList.toggle('mxNight',!!w&&/night/.test(w.icon));
    // المدينة والأزرار في أعلى الصفحة
    const top=el('div',null,'mxWxTop',panel),who=el('div',null,'',top);
    el('h3',c?cityText(c):tr('أين تسكن؟','Where are you?'),'',who);
    el('p',w?tr(...sky(w.icon).slice(1))+(Date.now()>w.until?tr(' · بيانات محفوظة',' · Saved data'):'')+(c?.approx?tr(' · موقع تقريبي',' · Approximate location'):''):!c?tr('اختر مدينتك ليظهر لك الطقس','Choose your city to see the weather'):
        loading?tr('جارٍ تحديث الطقس…','Updating…'):tr('الطقس غير متاح الآن، سنعيد المحاولة بعد قليل','Weather unavailable, retrying soon'),'',who);
    const actions=el('div',null,'mxRow',top);
    const change=button(actions,c?tr('غيّر المدينة','Change city'):tr('اختر المدينة','Choose city'),cityPicker,true);change.dataset.k='city';
    // تنبيه الأذان داخل البرنامج: تكبير ونص (الافتراضي) ← نص بس ← مطفي
    const mode=prefs.adhan||'takbir';
    button(actions,tr('تنبيه الأذان: ','Adhan alert: ')+(mode==='off'?tr('متوقف','Off'):mode==='text'?tr('نص فقط','Text only'):tr('تكبير ونص','Takbir + text')),()=>{
        prefs.adhan=mode==='takbir'?'text':mode==='text'?'off':'takbir';save('clock',prefs);settings();
    }).dataset.k='adhan';
    if(w){
        const grid=el('div',null,'mxWxGrid',panel),d0=w.days[0];
        // الآن
        const now=el('div',null,'mxCard mxNow',grid);
        const big=el('div',null,'mxBig',now);picture(big,w.icon);el('b',temp(w.temp),'',big);
        const sub=el('p',null,'mxNowSub',now);
        el('span','↑ '+temp(d0.max),'',sub);el('span','↓ '+temp(d0.min),'',sub);
        if(Number.isFinite(w.feels))el('span',tr('الإحساس بها ','Feels like ')+temp(w.feels),'',sub);
        el('p',format({weekday:'long',day:'numeric',month:'long'})+' · '+hourMinute().join(' '),'mxNowDate',now);
        // الساعات القادمة، ومعها الشروق والغروب في وقتهم
        if(w.hours.length){
            const hc=el('div',null,'mxCard mxHours',grid);
            el('h4',tr('الساعات القادمة','Next hours'),'',hc);
            const strip=el('div',null,'mxStrip',hc);
            strip.onwheel=e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&strip.scrollWidth>strip.clientWidth){e.preventDefault();strip.scrollLeft+=(en()?1:-1)*e.deltaY}}; // عجلة الفأرة تمشّي الساعات
            const from=w.hours[0][0],to=w.hours[w.hours.length-1][0]+3600000,events=[];
            for(const off of [0,1]){
                const [rise,set]=wxSun(c,addDay(cityDay(c),off));
                if(rise>from&&rise<to)events.push([rise,'rise']);
                if(set>from&&set<to)events.push([set,'set']);
            }
            const items=[...w.hours.map(h=>[h[0],'h',h]),...events].sort((a,b)=>a[0]-b[0]);
            for(const [t,kind,h] of items){
                const cell=el('div',null,kind==='h'?'':'mxSunEv',strip);
                if(kind==='h'){
                    el('span',wxHour(t,c.zone),'',cell);picture(cell,h[2]);el('b',temp(h[1]),'',cell);
                    el('small',h[3]>0?'💧 '+h[3]+tr(' مم',' mm'):'','',cell);
                }else{
                    el('span',hourMinute(new Date(t),c.zone).join(' '),'',cell);
                    el('i',kind==='rise'?'🌅':'🌇','',cell);
                    el('b',kind==='rise'?tr('الشروق','Sunrise'):tr('الغروب','Sunset'),'',cell);el('small','','',cell);
                }
            }
        }
        // الأيام القادمة: كل يوم في سطر، المطر ورمزا النهار والليل، والعظمى والصغرى بأسهم واضحة
        const dc=el('div',null,'mxCard mxWeek',grid);
        el('h4',tr('الأيام القادمة','Next days'),'',dc);
        w.days.forEach((d,i)=>{
            const r=el('div',null,'',dc);
            const name=el('div',null,'mxDay',r); // اسم اليوم وتحته المطر (لو فيه)
            el('span',i?new Intl.DateTimeFormat(en()?'en-GB':'ar-LY',{weekday:'long',timeZone:'UTC'}).format(new Date(d.day+'T12:00Z')):tr('اليوم','Today'),'',name);
            if(d.rain>=0.1)el('small','💧 '+d.rain+tr(' مم',' mm'),'mxRain',name);
            picture(r,d.icon||'cloudy');picture(r,(d.nicon||d.icon||'cloudy').replace('_day','_night'));
            el('b','↑ '+temp(d.max),'mxHi',r);el('b','↓ '+temp(d.min),'mxLo',r);
        });
        // التفاصيل
        const det=el('div',null,'mxDetails',grid);
        const tile=(title,value,note,cls='')=>{const t=el('div',null,'mxTileW '+cls,det);el('span',title,'',t);el('b',value,'',t);if(note)el('small',note,'',t);return t};
        tile(tr('💧 الرطوبة','💧 Humidity'),Math.round(w.humidity)+'%',Number.isFinite(w.dew)?tr('نقطة الندى ','Dew point ')+temp(w.dew):'');
        const wind=tile(tr('🌬️ الرياح','🌬️ Wind'),Math.round(w.wind*3.6)+tr(' كم/س',' km/h'),Number.isFinite(w.dir)?tr('رياح ','From ')+wxDir(w.dir):'');
        if(Number.isFinite(w.dir)){ // السهم باتجاه هبوب الرياح
            const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 40 40');s.setAttribute('aria-hidden','true');s.classList.add('mxArrow');
            s.innerHTML='<circle cx="20" cy="20" r="18" fill="none" stroke="#ffffff40" stroke-width="2"/><path d="M20 5l7 12h-5v16h-4v-16h-5z" fill="#fff" transform="rotate('+((w.dir+180)%360)+' 20 20)"/>';
            wind.append(s);
        }
        if(Number.isFinite(w.pressure))tile(tr('🧭 الضغط الجوي','🧭 Pressure'),Math.round(w.pressure)+tr(' هـ.ب',' hPa'),w.ptrend>0?tr('يرتفع','Rising'):w.ptrend<0?tr('ينخفض','Falling'):tr('مستقر','Steady'));
        const uvv=Number.isFinite(d0.uv)&&d0.uv>0?d0.uv:w.uv,uv=wxUv(uvv);
        if(uv){
            const t=tile(tr('☀️ الأشعة فوق البنفسجية','☀️ UV index'),String(Math.round(uvv)),tr('أعلى اليوم: ','Today max: ')+uv[0]);
            const bar=el('i',null,'mxUvBar',t),dot=el('em',null,'',bar);dot.style.insetInlineStart=Math.min(100,uvv/11*100)+'%';
        }
        // الشمس: قوس من الشروق للغروب ونقطة مكانها الآن
        const [rise,set]=wxSun(c);
        if(Number.isFinite(rise)&&Number.isFinite(set)){
            const t=el('div',null,'mxTileW mxSun',det);el('span',tr('🌅 الشمس','🌅 Sun'),'',t);
            const f=Math.min(1,Math.max(0,(Date.now()-rise)/(set-rise))),up=Date.now()>rise&&Date.now()<set;
            const x=10+180*(en()?f:1-f),y=62-52*Math.sin(Math.PI*f);
            const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 200 70');s.setAttribute('aria-hidden','true');
            s.innerHTML='<path d="M10 62 A90 52 0 0 1 190 62" fill="none" stroke="#ffffff3d" stroke-width="3" stroke-dasharray="6 6"/>'+
                '<line x1="0" y1="62" x2="200" y2="62" stroke="#ffffff30" stroke-width="2"/>'+(up?'<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="9" fill="#ffd36b" stroke="#fff6" stroke-width="3"/>':'');
            t.append(s);
            const row=el('div',null,'mxSunTimes',t);
            const a=el('div',null,'',row);el('small',tr('الشروق','Sunrise'),'',a);el('b',hourMinute(new Date(rise),c.zone).join(' '),'',a);
            const b=el('div',null,'',row);el('small',tr('الغروب','Sunset'),'',b);el('b',hourMinute(new Date(set),c.zone).join(' '),'',b);
        }
        const moon=wxMoon(),mt=el('div',null,'mxTileW mxMoon',det);
        el('span',tr('🌙 القمر','🌙 Moon'),'',mt);
        const mr=el('div',null,'',mt);el('i',moon.emoji,'',mr);
        const mx=el('div',null,'',mr);el('b',moon.name,'',mx);el('small',tr('الجزء المضيء ','Illuminated ')+moon.lit+'%','',mx);
    }
    if(c){
        const wrap=el('div',null,'mxPrayerWrap',panel);
        prayerBox(wrap,c);
        adhkarTicker(wrap);
    }
    // المصادر والرخص في صفحة صغيرة وحدها (طلب المالك 2026-12-24: بلا سطور زايدة تحت)، والرخصة تطلب ذكرها
    button(el('div',null,'mxWxMore',panel),tr('ⓘ المصادر','ⓘ Sources'),()=>wxCredits(w)).dataset.k='src';
    (panel.querySelector('[data-k="'+focused+'"]')||change).focus();
}
function cityPicker() {
    const {id}=start('mxPick',tr('اختر مدينتك','Choose your city'),settings);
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
        if(!list.length)el('p',tr('لم نجدها. جرّب مدينة قريبة منك.','Not found. Try a nearby city.'),'',results);
    }
    const fail=()=>status(tr('تعذّر البحث','Search failed'),true);
    input.oninput=()=>{clearTimeout(wait);wait=setTimeout(()=>search().catch(fail),250)};
    input.onkeydown=e=>{if(e.key==='Enter')search().then(()=>results.querySelector('button')?.focus()).catch(fail)};
    button(line,tr('حدد مدينتي تلقائياً','Detect my city'),async()=>{
        status(tr('جارٍ تحديد مدينتك…','Finding your city…'));
        const ok=await detect(true);
        if(id!==epoch)return;
        if(ok)settings();
        else status(tr('تعذّر تحديدها. اكتب اسمها في الأعلى.','Could not detect it. Type its name above.'),true);
    });
    el('p',tr('التحديد التلقائي من خدمة الموقع في ويندوز إن كانت مفعّلة، وإلا فهو تقريبي من عنوان الإنترنت (ipapi.is). الطقس من MET Norway، والمواقيت محسوبة لنفس المدينة.','Detection uses Windows location when enabled, otherwise your internet address (ipapi.is). Weather by MET Norway; prayer times are calculated for the same city.'),'mxFoot',panel);
    input.focus();
}
/* ===== مواقيت الصلاة وتنبيه الأذان (نفس Prayer.java في أندرويد، أي تعديل هنا يتعدّل هناك) =====
   ليبيا: الجداول الرسمية للهيئة العامة للأوقاف والشؤون الإسلامية لأقرب مدينة من 122 (player-data/prayer-ly.js،
   CC BY 4.0 عن dhikr.ly). الحساب الفلكي ما يطابقهاش (فروق 3-20 دقيقة في بعض المدن)، فالجدول هو المرجع.
   برّا ليبيا: طريقة كل دولة (الجدول METHODS)، وفوق خط عرض عالي قاعدة الزاوية (الفجر والعشاء ما يختفوش صيفاً).
   اليوم = تاريخ المدينة نفسها (منطقتها الزمنية)، مش تاريخ الجهاز. */
const PRAYER_AR=['الفجر','الشروق','الظهر','العصر','المغرب','العشاء'],PRAYER_EN=['Fajr','Sunrise','Dhuhr','Asr','Maghrib','Isha'],ADHAN=[0,2,3,4,5];
// مدينة محفوظة من نسخة قديمة فيها اسم الدولة («Libya») من رد ipapi المجاني
function code(country) {
    const c=String(country||'').trim();
    return c.length===2?c.toUpperCase():({libya:'LY',egypt:'EG','saudi arabia':'SA'})[c.toLowerCase()]||c;
}
// f/i = زاوية الفجر/العشاء، im = العشاء بعد المغرب بالدقائق (ram في رمضان)، o = دقائق تعديل [فجر، شروق، ظهر، عصر، مغرب، عشاء]، h = عصر حنفي
const METHODS={
    MWL:{ar:'رابطة العالم الإسلامي',en:'Muslim World League',f:18,i:17},
    EG:{ar:'الهيئة المصرية العامة للمساحة',en:'Egyptian General Authority of Survey',f:19.5,i:17.5,o:[0,0,1,0,0,0]},
    UQ:{ar:'تقويم أم القرى',en:'Umm al-Qura',f:18.5,im:90,ram:120},
    AE:{ar:'الهيئة العامة للشؤون الإسلامية والأوقاف',en:'UAE Awqaf',f:18.2,i:18.2,o:[0,-3,3,3,3,0]},
    QA:{ar:'وزارة الأوقاف القطرية',en:'Qatar Awqaf',f:18,im:90},
    KW:{ar:'وزارة الأوقاف الكويتية',en:'Kuwait Awqaf',f:18,i:17.5},
    BH:{ar:'التقويم البحريني',en:'Bahrain calendar',f:18,i:18},
    OM:{ar:'وزارة الأوقاف العمانية',en:'Oman Awqaf',f:18,i:18,o:[0,0,5,5,5,0]},
    JO:{ar:'وزارة الأوقاف الأردنية',en:'Jordan Awqaf',f:18,i:18,o:[0,0,0,0,5,0]},
    TN:{ar:'وزارة الشؤون الدينية التونسية',en:'Tunisia',f:18,i:18},
    DZ:{ar:'وزارة الشؤون الدينية الجزائرية',en:'Algeria',f:18,i:17,o:[0,0,0,0,3,0]},
    MA:{ar:'وزارة الأوقاف المغربية',en:'Morocco Habous',f:19,i:17,o:[0,-3,5,0,5,0]},
    TR:{ar:'رئاسة الشؤون الدينية التركية',en:'Diyanet',f:18,i:17,o:[0,-7,5,4,7,0]},
    NA:{ar:'الجمعية الإسلامية لأمريكا الشمالية',en:'ISNA',f:15,i:15},
    FR:{ar:'اتحاد مسلمي فرنسا',en:'Musulmans de France',f:12,i:12},
    EU:{ar:'ديانت أوروبا',en:'Diyanet Europe',f:18,i:16},
    SA_ASIA:{ar:'جامعة العلوم الإسلامية بكراتشي',en:'Karachi',f:18,i:18,h:1},
    SEA:{ar:'هيئة الشؤون الإسلامية',en:'JAKIM / MUIS',f:20,i:18}
};
const COUNTRY_METHOD={EG:'EG',SD:'EG',SA:'UQ',YE:'UQ',AE:'AE',QA:'QA',KW:'KW',BH:'BH',OM:'OM',JO:'JO',TN:'TN',DZ:'DZ',MA:'MA',TR:'TR',
    US:'NA',CA:'NA',FR:'FR',DE:'EU',AT:'EU',CH:'EU',SE:'EU',NO:'EU',DK:'EU',FI:'EU',PK:'SA_ASIA',AF:'SA_ASIA',IN:'SA_ASIA',BD:'SA_ASIA',
    MY:'SEA',SG:'SEA',ID:'SEA',BN:'SEA'};
const methodOf=c=>METHODS[COUNTRY_METHOD[code(c.country)]]||METHODS.MWL;
// تاريخ المدينة [سنة، شهر، يوم] في لحظة ms (منطقتها الزمنية لو معروفة، وإلا الجهاز)
function cityDay(c,ms=Date.now()) {
    if(c&&c.zone)try{
        const p={};for(const x of new Intl.DateTimeFormat('en-CA',{timeZone:c.zone,year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date(ms)))p[x.type]=+x.value;
        if(p.year&&p.month&&p.day)return [p.year,p.month,p.day];
    }catch{}
    const d=new Date(ms);return [d.getFullYear(),d.getMonth()+1,d.getDate()];
}
const addDay=([y,m,d],n)=>{const x=new Date(Date.UTC(y,m-1,d+n));return [x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate()]};
const ymdKey=([y,m,d])=>y+String(m).padStart(2,'0')+String(d).padStart(2,'0');
// ----- ليبيا: جداول الأوقاف (تتحمّل أول مرة تنحتاج)
const lyDecoded={};
// null = لسه يتحمّل (المواقيت «--» ولا تنبيه: الحساب المؤقت يطلع قبل الرسمي بدقائق ويحرق مفتاح التنبيه)، false = فشل نهائي
function lyData() {
    if(window.MZ_PRAYER_LY)return window.MZ_PRAYER_LY;
    if(lyData.failed)return false;
    if(!lyData.s){
        const s=lyData.s=document.createElement('script');s.src='player-data/prayer-ly.js';
        s.onload=()=>{if(!window.MZ_PRAYER_LY)return s.onerror();try{tick()}catch{}}; // ملف تالف: نفس الفشل
        s.onerror=()=>{s.remove();lyData.tries=(lyData.tries||0)+1;if(lyData.tries>=3)lyData.failed=true;else lyData.s=null;try{tick()}catch{}};
        document.head.appendChild(s);
    }
    return null;
}
function lyNearest(data,lat,lon) {
    let best=0,bd=Infinity;
    data.cities.forEach((x,i)=>{const dy=x[3]-lat,dx=(x[4]-lon)*Math.cos(lat*Math.PI/180),d=dx*dx+dy*dy;if(d<bd){bd=d;best=i}});
    return best;
}
function lyTimes(data,i,[y,m,d]) {
    let t=lyDecoded[i];
    if(!t){
        t=lyDecoded[i]=[];
        for(let p=0;p<6;p++){const a=new Int16Array(366),s=data.days[i];a[0]=data.first[i][p];for(let k=1;k<366;k++)a[k]=a[k-1]+s.charCodeAt(p*365+k-1)-102;t.push(a)}
    }
    const k=[0,31,60,91,121,152,182,213,244,274,305,335][m-1]+d-1; // ترتيب سنة كبيسة: السنة العادية تتخطى 29 فبراير
    return t.map(a=>Date.UTC(y,m-1,d)+(a[k]-120)*60000); // بتوقيت ليبيا (UTC+2 طول السنة)
}
// ----- الحساب الفلكي (معادلات PrayTimes.org)
function hijriMonth([y,m,d]) {
    try{return +new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',{month:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d,12)))}catch{return 0}
}
function calcTimes(c,[Y,M,D],P) {
    const rad=d=>d*Math.PI/180,deg=r=>r*180/Math.PI,fix=(a,b)=>{a-=b*Math.floor(a/b);return a<0?a+b:a};
    const sun=jd=>{const DD=jd-2451545,g=fix(357.529+.98560028*DD,360),q=fix(280.459+.98564736*DD,360),L=fix(q+1.915*Math.sin(rad(g))+.02*Math.sin(rad(2*g)),360),e=23.439-.00000036*DD;
        return [deg(Math.asin(Math.sin(rad(e))*Math.sin(rad(L)))),q/15-fix(deg(Math.atan2(Math.cos(rad(e))*Math.sin(rad(L)),Math.cos(rad(L))))/15,24)]};
    const lat=+c.lat,lon=+c.lon;
    let y=Y,m=M;if(m<=2){y--;m+=12}
    const A=Math.floor(y/100),jd=Math.floor(365.25*(y+4716))+Math.floor(30.6001*(m+1))+D+2-A+Math.floor(A/4)-1524.5-lon/360;
    const noon=t=>fix(12-sun(jd+t)[1],24);
    const ang=(a,t,before)=>{const dec=sun(jd+t)[0],v=(-Math.sin(rad(a))-Math.sin(rad(dec))*Math.sin(rad(lat)))/(Math.cos(rad(dec))*Math.cos(rad(lat)));
        if(v<-1||v>1)return NaN;const h=deg(Math.acos(v))/15;return noon(t)+(before?-h:h)};
    const asr=t=>{const dec=sun(jd+t)[0];return ang(-deg(Math.atan(1/((P.h?2:1)+Math.tan(rad(Math.abs(lat-dec)))))),t)};
    let t=[5,6,12,13,18,18].map(h=>h/24);
    for(let i=0;i<2;i++)t=[ang(P.f,t[0],1),ang(.833,t[1],1),noon(t[2]),asr(t[3]),ang(.833,t[4]),P.im?NaN:ang(P.i,t[5])].map(h=>h/24);
    let h=t.map(x=>x*24);
    // خط عرض عالي: الفجر/العشاء ما يبعدوش عن الشروق/الغروب أكثر من (الزاوية÷60) من الليل (قاعدة الزاوية)
    if(Number.isFinite(h[1])&&Number.isFinite(h[4])){
        const night=24-(h[4]-h[1]);
        const fp=P.f/60*night;if(!Number.isFinite(h[0])||h[1]-h[0]>fp)h[0]=h[1]-fp;
        if(!P.im){const ip=P.i/60*night;if(!Number.isFinite(h[5])||h[5]-h[4]>ip)h[5]=h[4]+ip}
    }
    const utc0=Date.UTC(Y,M-1,D),o=P.o||[0,0,0,0,0,0];
    const out=h.map((x,i)=>Number.isFinite(x)?utc0+(x-lon/15)*3600000+o[i]*60000:NaN);
    if(P.im&&Number.isFinite(out[4]))out[5]=out[4]+(P.ram&&hijriMonth([Y,M,D])===9?P.ram:P.im)*60000;
    const r=out.map(x=>Number.isFinite(x)?Math.round(x/60000)*60000:NaN);
    // يوم قطبي (الشمس ما تشرقش أو ما تغيبش) أو ترتيب مقلوب (عصر بعد المغرب): ما نعرضوش مواقيت غلط، اليوم كله «--»
    let bad=!Number.isFinite(r[1])||!Number.isFinite(r[4]);
    for(let k=1;k<6&&!bad;k++)if(Number.isFinite(r[k])&&Number.isFinite(r[k-1])&&r[k]<=r[k-1])bad=true;
    return bad?r.map(()=>NaN):r;
}
// المواقيت الستة (وقت فعلي بالملّي ثانية، NaN = ما فيش) ليوم المدينة ymd
function prayerTimes(c,ymd=cityDay(c)) {
    if(code(c.country)==='LY'){
        const data=lyData();
        if(data)return lyTimes(data,lyNearest(data,+c.lat,+c.lon),ymd);
        if(data===null)return [NaN,NaN,NaN,NaN,NaN,NaN];
    }
    const P=methodOf(c);let t=calcTimes(c,ymd,P);
    // قرب خط التاريخ الدولي (ساموا، تونغا): يوم الشمس غير يوم الساعة، فنحسبو اليوم اللي يقع فعلاً في تاريخ المدينة
    if(c.zone&&Number.isFinite(t[2])){
        const d=cityDay(c,t[2]),diff=Math.round((Date.UTC(d[0],d[1]-1,d[2])-Date.UTC(ymd[0],ymd[1]-1,ymd[2]))/864e5);
        if(diff)t=calcTimes(c,addDay(ymd,-diff),P);
    }
    return t;
}
// مرجع المواقيت المعروض في لوحة الطقس
function prayerSource(c) {
    const data=code(c.country)==='LY'&&lyData();
    if(data){const x=data.cities[lyNearest(data,+c.lat,+c.lon)];return tr('مواقيت '+x[1]+' من الهيئة العامة للأوقاف والشؤون الإسلامية، عن «ذكر»','Times for '+x[2]+' from the Libyan General Authority of Awqaf and Islamic Affairs, via Dhikr')}
    if(data===null)return tr('جارٍ تحميل تقويم الأوقاف…','Loading the Awqaf calendar…');
    const P=methodOf(c);return tr('محسوبة بطريقة '+P.ar,'Calculated with the '+P.en+' method');
}
// المكان في مفتاح التنبيه (نفس Prayer.place): ليبيا = اسم جدول الأوقاف، وغيرها خانة عشرية وحدة (~11 كم)،
// باش تحديث بسيط لموقع الجهاز ما يعاودش نفس التكبير
function prayerPlace(c) {
    const data=code(c.country)==='LY'&&lyData();
    return data?data.cities[lyNearest(data,+c.lat,+c.lon)][0]:Math.round(c.lat*10)/10+','+Math.round(c.lon*10)/10;
}
// أول أذان بعد now (من أمس لبعد بكرة: عشاء بعد نص الليل ما يضيعش) → [رقم الصلاة، الوقت]، أو null
function nextPrayer(c,now) {
    const today=cityDay(c,now);let best=null;
    for(const off of [-1,0,1,2]){
        const t=prayerTimes(c,addDay(today,off));
        for(const i of ADHAN)if(Number.isFinite(t[i])&&t[i]>now&&(!best||t[i]<best[1]))best=[i,t[i]];
    }
    return best;
}
// الباقي بالدقائق للأعلى: الساعة 13:05 والعصر 15:47 = «باقي 2 س و 42 د» (طلب المالك 2026-12-22، نفس Java)
function prayerLeft(ms) {
    const m=Math.max(1,Math.ceil(ms/60000));
    if(m>=60){const h=Math.floor(m/60),mm=m%60;return en()?'In '+h+'h'+(mm?' '+mm+'m':''):'بعد '+h+' س'+(mm?' و '+mm+' د':'');}
    if(en())return 'In '+m+' min';
    return 'بعد '+(m===1?'دقيقة':m===2?'دقيقتين':m<=10?m+' دقائق':m+' دقيقة');
}
// الشريط العلوي: اسم الصلاة الجاية وتحته الباقي عليها. لو الشريط ضيّق (الأزرار أو الاسم يتغطّوا) تختفي
function nextPrayerBar(c,off) {
    const box=$('mzPrayer'),clock=$('mzClock');if(!box||!clock)return;
    const up=!off&&c?nextPrayer(c,Date.now()):null;
    box.hidden=!up;clock.classList.toggle('mzP',!!up);
    if(!up)return;
    box.firstChild.textContent=(en()?PRAYER_EN:PRAYER_AR)[up[0]];
    box.lastChild.textContent=prayerLeft(up[1]-Date.now());
    requestAnimationFrame(fitPrayer); // كل دقيقة نعاودو نقيسو: العدّاد يتبدل عرضه
}
// الصلاة في الشريط: لو الساعة تركب على الأزرار أو تقص اسم السيرفر، الساعة تصغر شوية (zoom لين 0.8، نفس أندرويد)،
// ولو برضو ما وسعتش الصلاة تختفي. القياس والقرار في نفس الإطار: ما فيش رمشة
function fitPrayer() {
    const nav=$('dashboard-nav'),clock=$('mzClock'),box=$('mzPrayer');
    if(!nav||!clock||!box||nav.classList.contains('hidden'))return;
    nav.classList.remove('mzTight');clock.style.zoom='';
    if(box.hidden)return;
    const bad=()=>{
        const r=clock.getBoundingClientRect();
        if(!r.width)return false;
        const hit=[...nav.querySelectorAll('.nav-right > *, .logo-custom > *')].some(x=>{
            const b=x.getBoundingClientRect();
            return b.width&&b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top;
        });
        return hit||[...nav.querySelectorAll('.nav-right, .logo-text-custom')].some(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+1);
    };
    if(!bad())return;
    for(const z of [.95,.9,.85,.8]){clock.style.zoom=z;if(!bad())return}
    clock.style.zoom='';nav.classList.add('mzTight');
}
// التاريخ الهجري (أم القرى) ليوم المدينة
function hijriText(ymd) {
    try{return new Intl.DateTimeFormat(en()?'en-u-ca-islamic-umalqura':'ar-u-ca-islamic-umalqura-nu-latn',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(ymd[0],ymd[1]-1,ymd[2],12)))}catch{return ''}
}
function prayerBox(parent,c) {
    const now=Date.now(),ymd=cityDay(c),t=prayerTimes(c,ymd),names=en()?PRAYER_EN:PRAYER_AR,up=nextPrayer(c,now);
    const next=up&&up[1]===t[up[0]]?up[0]:-1;
    parent=el('div',null,'mxPrayerLive',parent); // هذا بس يتجدد كل دقيقة (tick)، المصدر والأذكار تحت ما يتمسحوش
    const head=el('div',null,'mxPrayHead',parent);
    el('h4','🕌  '+tr('مواقيت الصلاة في '+town(c),'Prayer times in '+town(c)),'',head);
    const hj=hijriText(ymd);
    el('span',format({weekday:'long',day:'numeric',month:'long'},new Date(Date.UTC(ymd[0],ymd[1]-1,ymd[2],12)),undefined,'UTC')+(hj?'  ·  '+hj:''),'',head);
    if(up){
        // شريط التقدم: من آخر أذان فات للأذان الجاي (الشروق مش أذان)
        let prev=null;
        for(const off of [-1,0]){const x=prayerTimes(c,addDay(ymd,off));for(const i of ADHAN)if(Number.isFinite(x[i])&&x[i]<=now&&(!prev||x[i]>prev))prev=x[i]}
        const card=el('div',null,'mxPrayNext',parent),a=el('div',null,'',card);
        el('small',tr('الصلاة القادمة','Next prayer'),'',a);el('b',names[up[0]],'',a);
        el('span',hourMinute(new Date(up[1]),c.zone).join(' '),'',a);
        el('b',prayerLeft(up[1]-now),'mxPrayLeft',card); // نفس عدّاد الشريط
        if(prev&&up[1]>prev){const bar=el('i',null,'mxPrayBar',card);el('em',null,'',bar).style.width=Math.min(100,Math.max(2,(now-prev)/(up[1]-prev)*100)).toFixed(1)+'%'}
    }
    const row=el('div',null,'mxPrayers',parent);
    t.forEach((x,i)=>{
        const box=el('div',null,i===next?'mxOn':'',row);
        el('span',names[i],'',box);el('b',Number.isFinite(x)?hourMinute(new Date(x),c.zone).join(' '):'--','',box);
    });
}
// صفحة «المصادر» من لوحة الطقس: كل مرجع ورخصته (MET Norway وGeoNames وجدول الأوقاف الليبي كلها CC BY 4.0)
function wxCredits(w) {
    const c=prefs.city,cc='https://creativecommons.org/licenses/by/4.0/';
    start('mxCredits',tr('مصادر الطقس والمواقيت','Weather and prayer sources'),settings);
    let p=el('p',tr('الطقس: ','Weather: '),'',panel);link(p,'MET Norway','https://api.met.no/');link(p,'CC BY 4.0',cc);
    if(w)p.append(tr('آخر تحديث ','Updated ')+hourMinute(new Date(w.time)).join(' '));
    p=el('p',tr('أسماء المدن: ','City names: '),'',panel);link(p,'GeoNames','https://www.geonames.org/');link(p,'CC BY 4.0',cc);
    if(c){
        p=el('p',tr('مواقيت الصلاة: ','Prayer times: ')+prayerSource(c)+' ','',panel);
        if(code(c.country)==='LY'&&window.MZ_PRAYER_LY){
            link(p,'dhikr.ly','https://dhikr.ly/prayer-times');link(p,'CC BY 4.0',cc);
            p.append(tr('أُعيد تنسيق البيانات بدون تغيير المواقيت.','Reformatted, times unchanged.'));
        }
        if(c.approx)el('p',tr('المدينة تقريبية حسب اتصال الإنترنت: فعّل خدمة الموقع في ويندوز أو اختر مدينتك يدويًا.','City is approximate, based on your connection: turn on Windows location or choose it yourself.'),'',panel);
    }
    el('p',tr('الأذكار والأدعية: من القرآن الكريم، ومن أحاديث صحيح البخاري وصحيح مسلم.','Adhkar and supplications: from the Quran and from Sahih al-Bukhari and Sahih Muslim.'),'',panel);
}
// شريط الأذكار تحت المواقيت: أذكار وأدعية صحيحة (آيات أو أحاديث في الصحيحين / البخاري / مسلم) ومعها المصدر.
// نفس القائمة بالضبط في Adhkar.java (أندرويد). أي تعديل هنا يتعدل هناك
const ADHKAR=[
    ["قال رسول الله ﷺ: «كلمتان خفيفتان على اللسان، ثقيلتان في الميزان، حبيبتان إلى الرحمن: سبحان الله وبحمده، سبحان الله العظيم»", "متفق عليه"],
    ["قال رسول الله ﷺ: «من قال: سبحان الله وبحمده، في يوم مائة مرة، حُطّت خطاياه وإن كانت مثل زبد البحر»", "متفق عليه"],
    ["قال رسول الله ﷺ: «أحبّ الكلام إلى الله أربع: سبحان الله، والحمد لله، ولا إله إلا الله، والله أكبر»", "رواه مسلم"],
    ["«لا حول ولا قوة إلا بالله» كنز من كنوز الجنة", "متفق عليه"],
    ["«سبحان الله وبحمده، عدد خلقه، ورضا نفسه، وزنة عرشه، ومداد كلماته»", "رواه مسلم"],
    ["«اللهم ربنا آتنا في الدنيا حسنة، وفي الآخرة حسنة، وقنا عذاب النار» كان أكثر دعاء النبي ﷺ", "متفق عليه"],
    ["«اللهم إني أسألك الهدى، والتقى، والعفاف، والغنى»", "رواه مسلم"],
    ["«اللهم اغفر لي، وارحمني، واهدني، وعافني، وارزقني»", "رواه مسلم"],
    ["سيد الاستغفار: «اللهم أنت ربي لا إله إلا أنت، خلقتني وأنا عبدك، وأنا على عهدك ووعدك ما استطعت، أعوذ بك من شر ما صنعت، أبوء لك بنعمتك عليّ، وأبوء لك بذنبي فاغفر لي، فإنه لا يغفر الذنوب إلا أنت»", "رواه البخاري"],
    ["«اللهم إني أعوذ بك من الهم والحزن، والعجز والكسل، والجبن والبخل، وضلع الدين، وغلبة الرجال»", "رواه البخاري"],
    ["«اللهم إني ظلمت نفسي ظلمًا كثيرًا، ولا يغفر الذنوب إلا أنت، فاغفر لي مغفرة من عندك، وارحمني، إنك أنت الغفور الرحيم»", "متفق عليه"],
    ["قال رسول الله ﷺ: «من صلى عليّ واحدة صلى الله عليه عشرًا»", "رواه مسلم"],
    ["«اللهم صلّ على محمد وعلى آل محمد، كما صليت على إبراهيم وعلى آل إبراهيم، إنك حميد مجيد، اللهم بارك على محمد وعلى آل محمد، كما باركت على إبراهيم وعلى آل إبراهيم، إنك حميد مجيد»", "رواه البخاري"],
    ["قال رسول الله ﷺ: «والله إني لأستغفر الله وأتوب إليه في اليوم أكثر من سبعين مرة»", "رواه البخاري"],
    ["بعد الأذان: «اللهم رب هذه الدعوة التامة، والصلاة القائمة، آت محمدًا الوسيلة والفضيلة، وابعثه مقامًا محمودًا الذي وعدته»", "رواه البخاري"],
    ["عند سماع الأذان: «أشهد أن لا إله إلا الله وحده لا شريك له، وأن محمدًا عبده ورسوله، رضيت بالله ربًا، وبمحمد رسولًا، وبالإسلام دينًا»", "رواه مسلم"],
    ["«لا إله إلا الله وحده لا شريك له، له الملك وله الحمد، وهو على كل شيء قدير» مائة مرة في اليوم", "متفق عليه"],
    ["﴿ربنا لا تزغ قلوبنا بعد إذ هديتنا وهب لنا من لدنك رحمة إنك أنت الوهاب﴾", "سورة آل عمران: 8"],
    ["﴿رب اشرح لي صدري ۝ ويسر لي أمري﴾", "سورة طه: 25–26"],
    ["﴿رب زدني علمًا﴾", "سورة طه: 114"],
    ["﴿لا إله إلا أنت سبحانك إني كنت من الظالمين﴾", "سورة الأنبياء: 87"],
    ["﴿حسبنا الله ونعم الوكيل﴾", "سورة آل عمران: 173"],
    ["﴿ربنا اغفر لي ولوالدي وللمؤمنين يوم يقوم الحساب﴾", "سورة إبراهيم: 41"]
];
let adhkarAt=Math.floor(Math.random()*ADHKAR.length);
function adhkarTicker(parent) {
    const box=el('div',null,'mxAdhkar',parent);box.dir='rtl';box.lang='ar';
    el('span','📿','mxAdhkarIcon',box);
    const lane=el('div',null,'mxAdhkarLane',box),line=el('p',null,'',lane);
    let anim=null;
    const show=()=>{
        if(!lane.isConnected)return;
        const [text,source]=ADHKAR[adhkarAt];adhkarAt=(adhkarAt+1)%ADHKAR.length;
        line.replaceChildren(document.createTextNode(text+'  '),el('small','— '+source));
        if(matchMedia('(prefers-reduced-motion: reduce)').matches){line.classList.add('mxStill');setTimeout(show,12000);return}
        // يدخل من اليسار ويمشي لليمين (اتجاه الشريط العربي): أول الكلام هو اللي يطلع أول
        const W=lane.clientWidth,w=line.scrollWidth;
        anim=line.animate([{transform:'translateX('+(-w)+'px)'},{transform:'translateX('+W+'px)'}],{duration:Math.max(8000,(W+w)/55*1000),easing:'linear'});
        anim.onfinish=show;
    };
    box.onmouseenter=()=>anim?.pause();box.onmouseleave=()=>anim?.play();
    requestAnimationFrame(show);
}
let adhanAudio=null,unduck=null;
function prayerNotice(text,takbir) {
    document.querySelector('.mzPrayerNote')?.remove();
    // لوحة مفتوحة بـshowModal ترسم فوق كل الصفحة: التنبيه يدخل فيها باش ما يتغطاش
    const host=document.querySelector('dialog[open]')||document.fullscreenElement||document.body,box=el('div','🕌  '+text,'mzPrayerNote',host);
    box.dir=en()?'ltr':'rtl';
    requestAnimationFrame(()=>box.classList.add('mzIn'));
    setTimeout(()=>{box.classList.remove('mzIn');setTimeout(()=>box.remove(),300)},5000); // 5 ثواني بالضبط
    if(!takbir)return;
    // صوت الفيلم ينزل للربع وقت التكبير ويرجع بعده لنفس مستواه. جلسة وحدة: القديمة ترجع قبل الجديدة
    try{adhanAudio?.pause()}catch{}
    unduck?.();
    const vids=[...document.querySelectorAll('video')].filter(v=>!v.paused&&!v.muted),before=vids.map(v=>v.volume);
    window.mzVolumeDucked=true; // مستوى الصوت المنخفض مؤقت: لا يُحفظ (mzKeepVolume في splayer.js)
    vids.forEach(v=>v.volume=v.volume*.25);
    const audio=adhanAudio=new Audio('sounds/mz_takbir.ogg');
    let done=false;
    const back=unduck=()=>{
        if(done)return;done=true;clearTimeout(guard);
        vids.forEach((v,i)=>{if(Math.abs(v.volume-before[i]*.25)<.001)v.volume=before[i]}); // لو الزبون غيّر الصوت بيده نخلّوه
        if(adhanAudio===audio)adhanAudio=null;if(unduck===back)unduck=null;
        setTimeout(()=>{if(!unduck)window.mzVolumeDucked=false},200); // بعد وصول حدث تغيّر الصوت
    };
    const guard=setTimeout(()=>{try{audio.pause()}catch{}back()},15000); // احتياط: الصوت ما يتعلقش منخفض
    audio.onended=audio.onerror=back;
    audio.play().catch(back);
}
async function prayerCheck() {
    const c=prefs.city,mode=prefs.adhan||'takbir';
    if(!c||mode==='off'||document.hidden)return;
    if(!await native('shown').catch(()=>true))return; // البرنامج مصغّر: لا تنبيه ولا تكبير
    const now=Date.now(),seen=get('adhanSeen',{});
    // أمس واليوم وبكرة: عشاء بعد نص الليل وفجر قريب منه ما يضيعوش
    for(const off of [-1,0,1]){
        const ymd=addDay(cityDay(c,now),off),t=prayerTimes(c,ymd),key=ymdKey(ymd);
        for(const i of ADHAN)for(const kind of [0,1]){
            if(!Number.isFinite(t[i]))continue;
            const at=t[i]-(kind?0:900000);
            if(!(now>=at&&now<at+(kind?120000:180000)))continue; // نافذة قصيرة: ما يطلعش تنبيه قديم لمّا يفتح البرنامج متأخر
            const where='.'+prayerPlace(c),k=key+'.'+i+'.'+kind+where; // تبديل المدينة ما يمنعش أذان الجديدة
            if(seen[k])continue;
            // كل مفاتيح اليوم تتخلى (تداخل نافذتين ما يرجّعش تنبيه قديم)، والأقدم من يومين ينمسح
            const keep=ymdKey(addDay(cityDay(c,now),-2)),next={};
            for(const x in seen)if(x.slice(0,8)>=keep)next[x]=1;
            save('adhanSeen',{...next,[k]:1,[key+'.'+i+'.0'+where]:1});
            const name=(en()?PRAYER_EN:PRAYER_AR)[i],left=Math.max(1,Math.ceil((t[i]-now)/60000));
            prayerNotice(kind?tr('حان موعد أذان '+name,'It is time for the '+name+' adhan'):tr('بقي على أذان '+name+' '+left+' د',left+' minutes until the '+name+' adhan'),
                kind===1&&mode==='takbir'&&now<t[i]+60000); // التكبير في أول دقيقة بس
            return;
        }
    }
}
if(native){
    setInterval(prayerCheck,15000);setTimeout(prayerCheck,3000);
    $('authThemes').onclick=()=>{fromAuth=true;gallery()};
    $('navThemes').onclick=()=>{fromAuth=false;gallery()};
    $('mzClock').onclick=()=>{retry=0;settings();tick()};
    restore();
    document.addEventListener('visibilitychange',tick);
    // الشريط ظهر أو تبدل حجمه (نافذة جديدة، رجوع للرئيسية): نعاودو نشوفو المكان فوراً
    const nav=$('dashboard-nav');
    if(nav&&window.ResizeObserver){const ro=new ResizeObserver(()=>requestAnimationFrame(fitPrayer));for(const x of [nav,...nav.querySelectorAll('.nav-right, .logo-custom')])ro.observe(x)} // أزرار أو شارة ثيم تبدلت
    let fitT=0;addEventListener('resize',()=>{clearTimeout(fitT);fitT=setTimeout(()=>requestAnimationFrame(fitPrayer),300)}); // بعد ما يستقر الحجم (القياس وسط التكبير يغلط)
    // ظهور/اختفاء الشريط بس (mzTight من fitPrayer نفسها ما تعاودش tick، وإلا تدور بلا نهاية)
    let navHidden=null;
    new MutationObserver(()=>{const h=$('dashboard-nav').classList.contains('hidden');if(h!==navHidden){navHidden=h;tick()}}).observe($('dashboard-nav'),{attributes:true,attributeFilter:['class']});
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
