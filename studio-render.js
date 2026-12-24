(() => {
'use strict'
// يظهر الصفحة المخفية مؤقتاً (سكربت mz-studio-wait في رأس الصفحة) بعد تطبيق التعديلات
const reveal=()=>{try{if(typeof window.mzStudioReveal==='function')window.mzStudioReveal('studio')}catch(e){}}
// Old Android TV boxes (WebView < 86) lack replaceChildren; keep this file free of ?. and ?? too.
if(typeof Element!=='undefined'&&!Element.prototype.replaceChildren){
 Element.prototype.replaceChildren=function(){while(this.firstChild)this.removeChild(this.firstChild);this.append.apply(this,arguments)}
}
const nz=(v,d)=>v==null?d:v
// العروض (functions/offers.js): خطة عليها عرض = originalPrice + offerId + offerEnd. عرض فات وقته والسيرفر لسه
// ما رجّعش السعر (الفحص كل 5 دقائق) يتعامل كأنه خلص. الخصم بالنسبة = من السعر الأصلي والسعر الحالي.
const offerLive=plan=>!!(plan&&plan.originalPrice&&(!plan.offerId||!(+plan.offerEnd)||Date.now()<+plan.offerEnd))
const offerPct=plan=>{
 if(!offerLive(plan))return 0
 const a=parseFloat(String(plan.originalPrice).replace(/[^\d.]/g,'')),b=parseFloat(String(plan.price).replace(/[^\d.]/g,''))
 return a>0&&b>0&&b<a?Math.round((1-b/a)*100):0
}
// عرض «أشهر إضافية» (offers.js kind:'months'): bonusMonths + offerId + offerEnd، والسعر كما هو
const offerMonths=plan=>{const n=plan?+plan.bonusMonths:0;return n>0&&plan.offerId&&(!(+plan.offerEnd)||Date.now()<+plan.offerEnd)?n:0}
const monthsWord=n=>typeof window.mzMonthsText==='function'?window.mzMonthsText(n):n+' أشهر'
// كلمة العرض: أشهر مجانية = «عرض»، سعر أقل = «تخفيض»؛ بطاقة القسم في الرئيسية بالجمع (عروض/تخفيضات)
const offerLabel=(disc,gift,plural,pct=0)=>disc&&gift?(plural?'عروض وتخفيضات':'عرض وتخفيض'):gift?(plural?'🎁 عروض':'🎁 عرض'):disc?(plural?'تخفيضات':'تخفيض '+pct+'%'):''
const elOf=(state,id)=>((state&&state.elements)||{})[id]||{}
const uidNow=()=>{const u=window.firebase&&firebase.auth().currentUser;return u?u.uid:''}
const pages={index:'الرئيسية',iptv:'اشتراكات IPTV',smart:'تطبيقات السمارت',vip:'باقات VIP',devices:'الأجهزة','server-details':'تفاصيل السيرفر','app-details':'تفاصيل التطبيق','vip-details':'تفاصيل الباقة'}
const categories={iptv:'iptv',smart:'smartApps',vip:'vip'}
const details={iptv:'server-details',smartApps:'app-details',vip:'vip-details'}
// أقسام رئيسية جديدة من الاستوديو (طلب المالك 2026-12-23): معرّف قصير sec_ + 12 حرف (الطلبات تقص الصنف لـ 20 حرف)،
// صفحة القائمة section.html?s=<القسم> وصفحة المنتج section-details.html?id=<المنتج>
const isSec=k=>typeof k==='string'&&/^sec_[a-f0-9]{8,16}$/.test(k)
const detailsOf=cat=>details[cat]||(isSec(cat)?'section-details':'')
const catOf=page=>categories[page]||(isSec(page)?page:'')
const themes={
 'الأصلي':[], 'ذهبي':['#100f0c','#eac678','#211e19','#fff6df'], 'المحيط':['#081428','#53bdff','#102541','#eefaff'],
 'بنفسجي':['#120d22','#c49bff','#231935','#faf3ff'],'أسود':['#000000','#70edba','#101010','#ffffff'],
 'فاتح':['#f5f7fa','#117456','#ffffff','#152132'],'رمضان':['#062521','#f6cb79','#10332c','#fff5d4']
}
const sizes={phone:390,tablet:768,laptop:1152,desktop:1440,tv:1920}
const breaks={phone:'(max-width:599px)',tablet:'(min-width:600px) and (max-width:999px)',laptop:'(min-width:1000px) and (max-width:1299px)',desktop:'(min-width:1300px) and (max-width:1699px)',tv:'(min-width:1700px)'}
function safe(url,pic=false){
 return typeof url==='string' && (/^https:\/\/[^\s"'<>\x60\\]+$/i.test(url)|| (pic?/^(photo\/[\w. -]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i.test(url):/^(?:(?:index|iptv|smart|vip|devices|server-details|vip-details|app-details|player|section|section-details)\.html(?:\?(?:id|studioPage|s)=[\w%-]+)?|tel:\+?\d+|#[\w-]+)$/.test(url)))
}
const styles={color:'color',background:'background-color',size:'font-size',weight:'font-weight',font:'font-family',align:'text-align',direction:'direction',width:'width',height:'height',radius:'border-radius',pad:'padding',space:'margin-block',gap:'gap',border:'border-color',thick:'border-width',opacity:'opacity',line:'line-height',fit:'object-fit',shadow:'box-shadow',display:'display',animation:'animation',rotate:'rotate',position:'object-position'}
function declarations(s={}){
 const a=[]
 for(const [k,p] of Object.entries(styles)){
  const v=s[k]
  if(v==null||v===''||!/^[-\w #.,%()]+$/.test(v)||/url|expression|var\(/i.test(v))continue
  const unit=['size','height','radius','pad','space','gap','thick'].includes(k)?'px':k==='width'?'%':k==='rotate'?'deg':''
  a.push(p+':'+v+unit)
 }
 if(+s.thick)a.push('border-style:solid')
 // حجم الصورة من شريط الاستوديو (أكبر/أصغر): عرض بالبكسل والطول يمشي معاه بنفس النسبة
 if(+s.pic>=12&&+s.pic<=1600)a.push('width:'+Math.round(+s.pic)+'px','height:auto','max-width:100%')
 // التصميم الحر (2026-12-23): إزاحة العنصر من مكانه بالبكسل (سحب في الاستوديو أو أسهم)، والباقي يقعد في مكانه
 const nx=Math.max(-2000,Math.min(2000,Math.round(+s.x||0))),ny=Math.max(-2000,Math.min(2000,Math.round(+s.y||0)))
 if(nx||ny)a.push('position:relative','left:'+nx+'px','top:'+ny+'px')
 if(+s.cols>=1&&+s.cols<=12)a.push('display:grid','grid-template-columns:repeat('+Math.floor(s.cols)+',minmax(0,1fr))')
 if(s.hide)a.push('display:none')
 return a.map(v=>v+'!important;').join('')
}
function make(doc,tag,cls,text){
 const el=doc.createElement(tag);el.className=cls||''
 if(text!=null)el.textContent=text
 return el
}
function block(doc,b,products){
 const root=make(doc,'section','mz-block mz-'+b.kind)
 const add=(tag,text)=>root.appendChild(make(doc,tag,'',text))
 if(b.kind==='video'){
  add('h3',b.text)
  if(safe(b.video)&&b.video.startsWith('https://')&&!window.offlineCatalog){
   const video=add('video');video.controls=true;video.preload='none';video.src=b.video
  }else add('p','▷ '+(b.video||'اختر رابطًا للفيديو'))
 }else if(b.kind==='tabs'||b.kind==='comparison'){
  add('h2',b.text)
  const output=make(doc,'p')
  for(const line of (b.body||'').split('\n')){
   const [name,info]=line.split('|')
   if(b.kind==='tabs'){
    const btn=add('button',name);btn.onclick=()=>output.textContent=info||''
    if(!output.textContent)output.textContent=info||''
   }else{
    const row=add('div');row.append(make(doc,'strong','',name),make(doc,'span','',info))
   }
  }
  if(b.kind==='tabs')root.append(output)
 }else if(b.kind==='faq'){const d=add('details');d.append(make(doc,'summary','',b.text),make(doc,'p','',b.body))}
 else if(b.kind==='line')add('hr')
 else if(b.kind==='spacer')root.style.height='40px'
 else if(b.kind==='list')for(const l of (b.text||'').split('\n'))add('li',l)
 else if(b.kind==='gallery'||b.kind==='slider'){
  for(const src of (b.images||'').split('\n'))if(safe(src,true))add('img').src=src
 }else if(b.kind==='product'){
  const p=products.find(p=>p.id===b.product)
  if(p){
   if(safe(p.logo,true))add('img').src=p.logo
   add('h3',p.name)
   for(const plan of p.plans||[])add('p',plan.duration+' · '+plan.price)
   add('a',b.text).href=detailsOf(p.category)+'.html?id='+encodeURIComponent(p.id)
  }
 }else {
  if(safe(b.src,true)){
   const img=add('img');img.src=b.src;img.alt=b.alt||''
   // حجم الصورة من شريط الاستوديو (أكبر/أصغر) للصور المضافة: العرض بالبكسل والطول بنفس النسبة
   if(+b.pic>=12&&+b.pic<=1600){img.style.width=Math.round(+b.pic)+'px';img.style.height='auto';img.style.maxHeight='none'}
  }
  if(b.kind==='button'){const a=add('a',b.text);if(safe(b.href))a.href=b.href}
  else if(b.text)add(b.kind==='paragraph'?'p':'h2',b.text)
  if(b.body)add('p',b.body)
  if(b.kind==='countdown'){const time=add('strong');time.dataset.until=b.until||''}
  if(b.kind!=='button'&&safe(b.href))add('a',b.label||'المزيد').href=b.href
  if(b.kind==='popup'){const close=add('button','إغلاق');close.onclick=()=>root.remove()}
 }
 return root
}
function tick(doc){
 for(const el of doc.querySelectorAll('.mz-slider')){
  if(!doc.body.classList.contains('editing')&&el.children.length>1&&Math.floor(Date.now()/1000)%5===0)
   el.scrollTo({left:-el.clientWidth*((Math.floor(Date.now()/5000))%el.children.length),behavior:'smooth'})
 }
 for(const e of doc.querySelectorAll('[data-until]')){
  const delta=Math.ceil((Date.parse(e.dataset.until)-Date.now())/1000)
  // عداد العروض: «6 أيام و 23 س»، وفي آخر يوم ساعة «05:12:33»
  if(e.closest('.mz-offer-end')){
   const days=Math.floor(delta/86400),hours=Math.floor(delta/3600)%24
   const dw=days===1?'يوم':days===2?'يومين':days<=10?days+' أيام':days+' يومًا'
   e.dir=delta>0&&!days?'ltr':'rtl'
   e.textContent=delta<=0?'انتهى العرض':days?dw+(hours?' و '+hours+' س':''):[3600,60,1].map(s=>String(Math.floor(delta/s)%(s===3600?24:60)).padStart(2,'0')).join(':')
   continue
  }
  e.textContent=delta>0?Math.floor(delta/86400)+' يوم  '+[3600,60,1].map((s,i)=>String(Math.floor(delta/s)%(i?60:24)).padStart(2,'0')).join(':'):'انتهى العرض'
 }
}
function fill(doc,page,products,id,cards={}){
 const grid=doc.querySelector('#'+page+'-container')||(isSec(page)?doc.querySelector('#section-container'):null)
 const wide=page==='iptv'||isSec(page)
 if(grid&&catOf(page))for(const p of products.filter(x=>x.category===catOf(page))){
  const a=make(doc,'a','product-card '+(wide?'iptv-logo-card':'smart-logo-card'))
  a.href=detailsOf(p.category)+'.html?id='+encodeURIComponent(p.id)
  const img=make(doc,'img',wide?'server-logo':'app-logo')
  if(safe(p.logo,true))img.src=p.logo
  a.append(img,make(doc,'h3','',p.name));grid.append(a)
 }
 const product=products.find(p=>p.id===id)
 if(product&&doc.querySelector('#plans-container')){
  const title=doc.querySelector('#detail-title-text,#server-title-text')
  title.textContent=(page==='app-details'?'تفعيل تطبيق ':'تفاصيل ')+product.name
  const img=doc.querySelector('#detail-logo,#detail-server-logo')
  if(img&&safe(product.logo,true))img.src=product.logo
  const desc=doc.querySelector('#server-description-text')
  if(desc)desc.textContent=(product.description||'').replace(/<br\s*\/?>/gi,'\n')
  for(const plan of product.plans||[]){
   const card=make(doc,'div','product-card plan-card')
   const gift=offerMonths(plan),dur=typeof window.mzDur==='function'?window.mzDur(plan.duration):plan.duration
   const base=gift&&typeof window.mzDurMonths==='function'?window.mzDurMonths(plan.duration):0
   card.append(make(doc,'h3','plan-duration'+(gift?' plan-duration-bonus':''),gift?dur+' + '+monthsWord(gift)+' مجانًا':dur))
   if(base)card.append(make(doc,'p','plan-total','المجموع: '+monthsWord(base+gift)))
   card.append(make(doc,'p','plan-price',plan.price),make(doc,'button','buy-btn','شراء الآن'))
   doc.querySelector('#plans-container').append(card)
  }
  const appsGrid=doc.querySelector('#apps-grid-container')
  // معاينة الاستوديو بنفس شكل صفحة الزبون (ui.js): أندرويد وويندوز ديما برامج الميزو، والآيفون من روابط المنتج
  if(appsGrid){
   const card=(head,btns,tip)=>{
    const c=make(doc,'div','app-card');c.append(make(doc,'h4','',head))
    for(const b of btns)c.append(make(doc,'a','app-link-btn',b))
    if(tip)c.append(make(doc,'p','mz-own-app-note',tip))
    appsGrid.append(c)
   }
   const raw=(product.apps||{}).ios
   const ios=typeof raw==='string'?(raw?['تحميل التطبيق']:[]):(Array.isArray(raw)?raw:[]).filter(x=>x&&x.link).map(x=>x.name||'تحميل التطبيق')
   card('تطبيقات Android',['تحميل مشغل الميزو (APK)'],'للهواتف والشاشات وأجهزة TV Box والريسيفرات (أندرويد)')
   if(ios.length)card('تطبيقات iOS / Apple',ios)
   card('تطبيقات Windows',['تحميل برنامج الميزو للكمبيوتر (EXE)'])
  }
 }
 for(const a of doc.querySelectorAll('.main-category-card')){
  const key=(a.getAttribute('href')||a.dataset.extra||'').split('.')[0],c=cards[key]||{}
  const h3=a.querySelector('h3'),img=a.querySelector('img')
  if(c.name&&h3)h3.textContent=c.name
  if(safe(c.image,true)&&img)img.src=c.image
  if(c.enabled===false)a.classList.add('disabled-card')
  if(Array.isArray(cards._order)&&cards._order.indexOf(key)!==-1)a.style.order=cards._order.indexOf(key)
 }
}
// Keep old placeholder edits when opening drafts created before the device catalogue.
const legacyDevices=new WeakMap()
function deviceGroups(state){
 const saved=state.pages&&state.pages.devices&&state.pages.devices.catalog
 if(Array.isArray(saved))return saved
 if(legacyDevices.has(state))return legacyDevices.get(state)
 const defaults=['ريسيفرات و TVBOX','إكسسوارات إلكترونية'].map((name,i)=>{
  const old=n=>elOf(state,'devices.part'+(2+i*3+n))
  return {id:'devices.group.'+(i?'accessories':'receivers'),name:nz(old(0).text,name),
   description:nz(old(1).text,''),label:nz(old(2).text,''),legacy:i,items:[]}
 })
 legacyDevices.set(state,defaults)
 return defaults
}
const catalogTypes={
 device:{label:'أجهزة',noun:'جهاز',empty:'لا توجد أجهزة متاحة حاليًا'},
 electronic:{label:'منتجات إلكترونية',noun:'منتج',empty:'لا توجد منتجات متاحة حاليًا'},
 subscription:{label:'اشتراكات',noun:'اشتراك',empty:'لا توجد اشتراكات متاحة حاليًا'},
 other:{label:'أصناف أخرى',noun:'عنصر',empty:'لا توجد عناصر متاحة حاليًا'}
}
const catalogType=group=>catalogTypes[group&&group.kind]||catalogTypes.device
function renderDevices(doc,state,editing,register){
 const grid=doc.getElementById('deviceCatalog')
 if(!grid)return
 grid.replaceChildren()
 const groups=deviceGroups(state)
 const action=(owner,text,id)=>{
  const button=make(doc,'button','mz-device-add',text)
  button.type='button';button.dataset.addDevice=id
  if(elOf(state,id).lock){button.disabled=true;button.title='أزل قفل الصنف أولًا'}
  owner.append(button)
 }
 function deleteButton(owner,entry,kind,parent){
  if(!editing)return
  const button=make(doc,'button','mz-catalog-delete','حذف '+kind)
  button.type='button';button.dataset.deleteEntry=entry.id
  button.setAttribute('aria-label','حذف '+entry.name)
  button.disabled=!!(parent&&elOf(state,parent.id).lock)||!!elOf(state,entry.id).lock||!!(entry.items&&entry.items.some(x=>elOf(state,x.id).lock))
  if(button.disabled)button.title='أزل القفل قبل الحذف'
  owner.append(button)
 }
 for(const group of groups){
  const type=catalogType(group)
  const root=make(doc,'article','mz-device-group')
  grid.append(root);register(root,group.id,'صنف',group.name)
  const header=make(doc,'div','mz-device-heading')
  root.append(header)
  if(editing){
   const controls=make(doc,'div','mz-catalog-controls')
   const kind=make(doc,'button','mz-catalog-kind',type.label+' ✎')
   kind.type='button';kind.dataset.editKind=group.id
   controls.append(kind);deleteButton(controls,group,'الصنف');header.append(controls)
  }
  if(safe(group.src,true)){
   const img=make(doc,'img');img.src=group.src;img.alt=group.name;header.append(img)
  }
  const heading=make(doc,'h3','',group.name);header.append(heading)
  if(group.legacy!=null)heading.style.cssText=declarations(elOf(state,'devices.part'+(2+3*group.legacy)))
  if(group.description)header.append(make(doc,'p','',group.description))
  if(group.label&&safe(group.href)){
   const link=make(doc,'a','mz-device-link',group.label);link.href=group.href;header.append(link)
  }
  const items=make(doc,'div','mz-device-items')
  root.append(items)
  if(!group.items.some(x=>!elOf(state,x.id).hide)){
   items.append(make(doc,'p','mz-device-empty',group.empty||type.empty))
  }
  for(const item of group.items){
   const card=make(doc,'article','mz-device-card')
   items.append(card);register(card,item.id,type.noun,item.name)
   if(safe(item.src,true)){
    const img=make(doc,'img');img.src=item.src;img.alt=item.name;card.append(img)
   }
   const info=make(doc,'div','mz-device-info')
   const status={ready:'متوفر',soon:'قريبًا',out:group.kind==='subscription'?'غير متاح':'نفدت الكمية'}[item.status]||'قريبًا'
   info.append(make(doc,'small','mz-stock mz-'+item.status,status),make(doc,'h4','',item.name))
   if(group.kind==='subscription'&&item.period)info.append(make(doc,'p','mz-period','مدة الاشتراك · '+item.period))
   if(item.description)info.append(make(doc,'p','',item.description))
   if(item.price){
    const price=make(doc,'div','mz-device-price')
    if(item.sale)price.append(make(doc,'del','',item.price+' د.ل'))
    price.append(make(doc,'strong','',(item.sale||item.price)+' د.ل'));info.append(price)
   }
   if(item.status==='ready'&&safe(item.href)){
    const link=make(doc,'a','mz-device-link',item.label||(group.kind==='subscription'?'اشترك الآن':'اطلب الآن'));link.href=item.href;info.append(link)
   }
   deleteButton(info,item,'ال'+type.noun,group)
   card.append(info)
  }
  if(editing)action(root,'＋ إضافة '+type.noun,group.id)
 }
 if(editing)action(grid,'＋ إضافة صنف','new')
 else if(!groups.some(g=>!elOf(state,g.id).hide))grid.append(make(doc,'p','mz-device-empty','ستتوفر الأصناف قريبًا'))
}
function apply(doc,page,d,products=[],id='',logged=false,editing=false){
 const main=doc.querySelector('main')
 if(!main)return []
 doc.querySelectorAll('[data-extra],.mz-badge,.mz-old-price,.mz-offer').forEach(e=>e.remove())
 const layers=[],css=[],map=d.elements||{},pg=(d.pages||{})[page]||{}
 if(pg.title)doc.title=pg.title
 if(pg.desc){
  const meta=doc.querySelector('meta[name=description]')||doc.head.appendChild(doc.createElement('meta'))
  meta.name='description';meta.content=pg.desc
 }
 if(page.startsWith('custom-'))main.replaceChildren()
 if(page==='index')for(const [k,p] of Object.entries(d.pages||{})){
  if(!k.startsWith('custom-')||!p.menu||p.hide)continue
  const a=make(doc,'a','main-category-card',p.title);a.href='index.html?studioPage='+k;a.dataset.extra=k
  const homeGrid=doc.querySelector('#homeCategoriesGrid');if(homeGrid)homeGrid.append(a)
 }
 const secs=d.sections||{}
 if(page==='index')for(const [k,s] of Object.entries(secs)){
  if(!isSec(k)||!s||s.hide)continue
  const a=make(doc,'a','main-category-card mz-sec-card');a.href='section.html?s='+k;a.dataset.extra=k
  const img=make(doc,'img','category-card-img');img.src=safe(s.image,true)?s.image:'photo/logo.ico';img.alt=s.name||''
  a.append(img,make(doc,'h3','',s.name||'قسم جديد'))
  const homeGrid=doc.querySelector('#homeCategoriesGrid');if(homeGrid)homeGrid.append(a)
 }
 if(isSec(page)){
  const s=secs[page],off=!s||(s.hide&&!editing)
  const t=doc.querySelector('#section-title-text'),img=doc.querySelector('#section-title-img'),box=doc.querySelector('#section-desc-box'),desc=doc.querySelector('#section-desc-text')
  if(t)t.textContent=off?'هذا القسم غير متوفر حاليًا':(s.name||'قسم جديد')+(s.hide?' (مخفي عن الزبائن)':'')
  if(img){if(!off&&safe(s.image,true))img.src=s.image;img.alt=off?'':s.name||''}
  if(desc)desc.textContent=off?'':s.desc||''
  if(box)box.style.display=off||!s.desc?'none':''
  if(!pg.title&&!off)doc.title=(s.name||'قسم جديد')+' | سيرفرات الميزو'
  if(off)css.push('#section-container{display:none!important}')
 }
 const theme=d.theme||{}
 const colors=['--bg-dark','--green-accent','--bg-card','--text-primary','--green-primary','--text-secondary','--border-color','--yellow-accent']
 colors.forEach((name,i)=>{if(/^#[\da-f]{6}$/i.test(theme[i]))css.push(':root{'+name+':'+theme[i]+'!important}')})
 if(theme[0])css.push('body::before{background-image:none!important}')
 css.push('body,button{'+declarations(theme)+'}.main-category-card,.product-card{'+declarations(theme.cards)+'}')
 function register(el,key,type,name,pid){
  if(!el)return
  const local=key.startsWith('global.')?page+'.'+key:key
  const config={...map[key],...map[local]}
  const n=layers.length
  el.dataset.mz=key;el.dataset.mi=n
  const label=name||el.textContent.trim().replace(/\s+/g,' ').slice(0,44)||type
  const layer={key,local,type,label,pid,el,config}
  layers.push(layer)
  // :root يرفع أولوية تعديل المالك فوق قواعد الموقع العادية (زي .logo img في الهاتف) اللي فيها !important
  const selector=':root '+(el.id==='deviceCatalog'?'#deviceCatalog':'')+'[data-mi="'+n+'"]'
  const inactive=(config.start&&Date.parse(config.start)>Date.now())||(config.end&&Date.parse(config.end)<=Date.now())||
   (config.audience==='members'&&!logged)||(config.audience==='guests'&&logged)||(config.lang&&doc.documentElement.lang!==config.lang)||
   (config.platform&&!new RegExp(config.platform==='android'?'Android':config.platform==='ios'?'iPhone|iPad':'Windows','i').test(navigator.userAgent))
  const text=doc.documentElement.lang==='en'&&config.en?config.en:config.text
  if(type==='نص'||type==='زر'){
   if(text!=null&&!(el.id==='headerLoginBtn'&&el.classList.contains('logged-in'))){
    // زر عنده النص داخل span (زي زر التنزيل اللي يخفي نصه في الهاتف): نبدّلو نص الـspan بس ونخلّو شكله
    const spans=[...el.children].filter(e=>e.tagName==='SPAN'),loose=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())
    const span=type==='زر'&&spans.length===1&&!loose?spans[0]:null
    if(span){span.textContent=text;el.setAttribute('aria-label',text)}
    else{
     const keep=[...el.children].filter(e=>['IMG','I'].includes(e.tagName))
     el.replaceChildren(...keep,doc.createTextNode(text))
    }
   }
  }
  if(type==='صورة'){
   if(safe(config.src,true)&&el.getAttribute('src')!==config.src){el.removeAttribute('onerror');el.src=config.src}
   if(config.alt!=null)el.alt=config.alt
   // حجم الصورة من الاستوديو (مع حجم المقاس الحالي لو متخصص): شعارات البطاقات الرئيسية تتوحّد منه (ui.js)
   let pic=config.pic
   for(const [device,query] of Object.entries(breaks))if(config[device]&&config[device].pic&&doc.defaultView&&doc.defaultView.matchMedia(query).matches)pic=config[device].pic
   if(+pic>=12)el.dataset.mzPic=pic;else delete el.dataset.mzPic
  }
  if(type==='بطاقة'&&config.disabled){
   el.removeAttribute('href');el.removeAttribute('onclick');el.classList.add('disabled-card')
   el.setAttribute('aria-disabled','true')
   const oldReason=el.querySelector('.mz-reason');if(oldReason)oldReason.remove()
   el.append(make(doc,'span','coming-soon mz-reason',config.reason||'غير متوفر حاليًا'))
  }
  if(el.tagName==='A'&&safe(config.href)&&!el.id&&!el.classList.contains('disabled-card'))el.href=config.href
  if(config.order!=null)el.style.order=Number(config.order)
  if(inactive&&!editing)css.push(selector+'{display:none!important}')
  css.push(selector+'{'+declarations(config)+'}')
  // حجم خط لعنصر مضاف: النصوص اللي جوّاه تاخذه (العناوين عندها حجم ثابت من التصميم)
  if(type==='عنصر'){
   const inner=selector+'>h2,'+selector+'>h3,'+selector+'>p,'+selector+'>a,'+selector+'>li,'+selector+'>details{font-size:inherit!important}'
   if(config.size)css.push(inner)
   for(const [device,query] of Object.entries(breaks))if(config[device]&&config[device].size)css.push('@media '+query+'{'+inner+'}')
  }
  for(const [device,query] of Object.entries(breaks))if(config[device])css.push('@media '+query+'{'+selector+'{'+declarations(config[device])+'}}')
 }
 register(doc.querySelector('header .logo h1'),'global.title','نص','اسم الموقع')
 register(doc.querySelector('header .logo img'),'global.logo','صورة','شعار الموقع')
 register(doc.querySelector('#headerLoginBtn'),'global.login','زر','تسجيل الدخول')
 register(doc.querySelector('footer .copyright p'),'global.footer','نص','حقوق النشر')
 doc.querySelectorAll('footer .social-icons a').forEach((a,i)=>register(a,'global.contact'+i,'رابط',a.title))
 for(const [i,el] of [...main.children].entries()){
  if(el.dataset.extra)continue
  if(!el.dataset.sectionId)el.dataset.sectionId=page+'.section'+i
  register(el,el.dataset.sectionId,el.matches('h2')?'نص':el.matches('a')?'زر':'قسم',el.id==='homeCategoriesGrid'?'شبكة الخدمات':'')
 }
 if(isSec(page)){
  register(doc.querySelector('#section-title'),'section.'+page,'القسم',(secs[page]||{}).name||'القسم')
  register(doc.querySelector('#section-desc-box'),'section.'+page+'.desc','القسم','وصف القسم')
 }
 for(const a of main.querySelectorAll('.main-category-card')){
  const card=['iptv','smart','devices','vip','web-player'].find(k=>a.classList.contains(k))||a.dataset.extra
  const key=a.dataset.mz||'index.card.'+card
  register(a,key,'بطاقة');register(a.querySelector('img'),key+'.image','صورة','شعار '+a.textContent.trim())
  register(a.querySelector('h3'),key+'.title','نص')
  // ملاحظة المجرّبين 2026-12-24: بطاقة القسم في الرئيسية تقول إن فيه «عروض» (أشهر مجانية) أو «تخفيضات» (سعر أقل) أو الاثنين
  const cat=catOf(card)
  if(cat){
   const list=products.filter(p=>p.category===cat).flatMap(p=>p.plans||[])
   const disc=list.some(x=>offerPct(x)>0),gift=list.some(x=>offerMonths(x)>0)
   const label=offerLabel(disc,gift,true)
   if(label){const tag=make(doc,'span','mz-offer mz-offer-tag mz-offer-word mz-offer-home'+(gift&&!disc?' mz-offer-months':''),label);a.style.position='relative';a.append(tag)}
  }
 }
 for(const a of main.querySelectorAll('a.product-card')){
  const pid=new URL(a.href,location.href).searchParams.get('id')
  const name=((d.products||{})[pid]||{}).name
  if(name&&a.querySelector('h3'))a.querySelector('h3').textContent=name
  if(name&&a.querySelector('img'))a.querySelector('img').alt=name
  register(a,'product.'+pid,'منتج',a.textContent.trim(),pid)
  // علامة الخصم فوق بطاقة المنتج في القائمة (أكبر نسبة في اشتراكاته)
  const prod=products.find(p=>p.id===pid)
  // ملاحظة المجرّبين 2026-12-24: كلمة واضحة بدل «🎁 +2»: «عرض» / «تخفيض 25%» / «عرض وتخفيض»
  const best=prod?Math.max(0,...(prod.plans||[]).map(offerPct)):0
  const gift=prod?Math.max(0,...(prod.plans||[]).map(offerMonths)):0
  const label=offerLabel(best>0,gift>0,false,best)
  if(label){const tag=make(doc,'span','mz-offer mz-offer-tag mz-offer-word'+(best&&!gift?'':' mz-offer-months'),label);a.style.position='relative';a.append(tag)}
 }
 if(id&&doc.querySelector('#plans-container')){
  const label=((d.products||{})[id]||{}).name
  const detailTitle=doc.querySelector('#server-title-text,#detail-title-text')
  const item=products.find(p=>p.id===id)
  // المنتج انحذف (البيانات الحية وصلت وما فيهش): تبقى رسالة «غير متوفر» متاعت ui.js
  const gone=!item&&typeof isDataLoadedFromFirestore!=='undefined'&&isDataLoadedFromFirestore
  if(label&&detailTitle&&!gone)detailTitle.textContent=(page==='app-details'?'تفعيل تطبيق ':'تفاصيل ')+label
  const backBtn=page==='section-details'&&item&&isSec(item.category)?doc.querySelector('main > a.back-btn'):null
  if(backBtn)backBtn.setAttribute('href','section.html?s='+item.category)
  doc.querySelectorAll('#plans-container .plan-card').forEach((card,i)=>{
   const plan=item&&item.plans?item.plans[i]:null
   const priceEl=card.querySelector('.plan-price')
   if(plan&&offerLive(plan)&&priceEl)priceEl.before(make(doc,'del','mz-old-price',plan.originalPrice))
   if(plan&&plan.badge)card.prepend(make(doc,'strong','mz-badge',plan.badge))
   const pct=offerPct(plan),gift=offerMonths(plan)
   if(pct)card.prepend(make(doc,'span','mz-offer mz-offer-chip mz-offer-word','تخفيض '+pct+'%'))
   else if(gift)card.prepend(make(doc,'span','mz-offer mz-offer-chip mz-offer-word mz-offer-months','🎁 عرض'))
   // مسافة فوق العنوان حتى لا تغطيه الشارة (العنوان صار أطول: «12 شهر + شهران مجانًا»)
   card.classList.toggle('mz-has-chip',!!(pct||gift))
   // عداد العرض: الوقت الباقي (tick يحدّثه كل ثانية، ولما يخلص يكتب «انتهى العرض»)
   if((pct||gift)&&plan.offerId&&+plan.offerEnd>Date.now()&&priceEl){
    const end=make(doc,'small','mz-offer mz-offer-end','⏳ ينتهي بعد ')
    const left=make(doc,'strong');left.dataset.until=new Date(+plan.offerEnd).toISOString();end.append(left)
    priceEl.after(end)
   }
  })
  for(const el of doc.querySelectorAll('#server-description-text,#detail-title-text,#server-title-text,#detail-logo,#detail-server-logo,#plans-container'))
   register(el,'product.'+id+'.'+el.id,'منتج',el.id,id)
  // روابط برامج التشغيل: الضغط عليها في الاستوديو يفتح تعديل الروابط مباشرة (طلب المالك 2026-12-23)
  if(editing)register(doc.querySelector('#apps-grid-container'),'product.'+id+'.apps','روابط','روابط برامج التشغيل',id)
  doc.querySelectorAll('.plan-card button').forEach((b,i)=>register(b,page+'.buy'+i,'زر'))
  // في الاستوديو بس: كل بطاقة سعر تتختار لروحها (تعديل/ترتيب/شيل اشتراك واحد) وزر واضح لإضافة اشتراك (طلب المالك 2026-12-23)
  if(editing){
   doc.querySelectorAll('#plans-container .plan-card').forEach(function(card,i){
    const plan=item&&item.plans?item.plans[i]:null
    card.dataset.plan=i
    register(card,'product.'+id+'.plan'+i,'اشتراك',plan?plan.duration+' · '+plan.price:'اشتراك',id)
   })
   const add=make(doc,'button','mz-studio-add','＋ إضافة اشتراك')
   add.type='button';add.dataset.addPlan=id
   doc.querySelector('#plans-container').append(add)
  }
 }
 // في الاستوديو بس: زر إضافة منتج جديد (سيرفر / تطبيق / باقة) في آخر قائمة القسم
 const catGrid=catOf(page)&&(doc.querySelector('#'+page+'-container')||doc.querySelector('#section-container'))
 if(editing&&catGrid){
  const add=make(doc,'button','mz-studio-add',{iptv:'＋ إضافة سيرفر جديد',smart:'＋ إضافة تطبيق جديد',vip:'＋ إضافة باقة جديدة'}[page]||'＋ إضافة منتج في القسم')
  add.type='button';add.dataset.addProduct=catOf(page)
  catGrid.append(add)
 }
 Array.from(main.querySelectorAll('section h2,section h3,section p,section button,.app-note-box h3,.app-note-box p,.section-title img,section .products-grid,#deviceCatalog')).filter(el=>!el.closest('#apps-grid-container,.plan-card,#deviceCatalog > *,.mz-studio-add')&&!el.matches('a.product-card *')).forEach((el,i)=>{
  if(el.closest('[data-mz^="product."],[data-mz^="section."],#apps-grid-container')||el.querySelector('#server-title-text,#detail-title-text')||el.matches('main > *, .plan-card button'))return
  register(el,page+'.part'+i,el.matches('img')?'صورة':el.matches('button')?'زر':el.matches('div')?'قسم':'نص',el.id==='deviceCatalog'?'شبكة الأصناف':'')
 })
 if(page==='devices')renderDevices(doc,d,editing,register)
 doc.querySelectorAll('#pwa-install-container h3,#pwa-install-container p,#pwa-install-container img,#pwa-install-container button').forEach((el,i)=>register(el,'global.install'+i,el.matches('img')?'صورة':el.matches('button')?'زر':'نص'))
 for(const [key,b] of Object.entries(d.blocks||{})){
  if(b.page!==page&&!b.shared)continue
  const el=block(doc,b,products.map(p=>({...p,name:((d.products||{})[p.id]||{}).name||p.name})))
  el.dataset.extra=key;main.append(el);register(el,key,'عنصر',b.text||b.kind)
 }
 for(const parent of [main,doc.querySelector('#homeCategoriesGrid')]){
  if(!parent)continue
  const order=(d.order||{})[page+(parent===main?'':'-cards')]
  if(order)for(const k of order){
   const hit=layers.find(x=>x.key===k),el=hit&&hit.el
   if(el&&el.parentNode===parent){el.style.removeProperty('order');parent.append(el)}
  }
 }
 let style=doc.getElementById('mz-content-css')
 if(!style){style=doc.createElement('style');style.id='mz-content-css';doc.head.append(style)}
 style.textContent=css.join('\n')
 normalizeHomeLogos(doc)
 tick(doc)
 return layers
}
/**
 * شعارات البطاقات الرئيسية بحجم واحد (طلب المالك 2026-12-22): كانت كل بطاقة بحجمها، والشعار العريض
 * (شاشة «مشغلات IPTV») يبان أصغر من جيرانه. الحجم الموحّد = أكبر حجم محطوط لأي شعار (من الاستوديو
 * data-mz-pic، وإلا من إعدادات البطاقة data-mz-size في ui.js)، وكل شعار يتظبط حسب شكله: مساحته نفس
 * مساحة المربع (العريض أعرض شوية وأقصر شوية). أكبر/أصغر في الاستوديو يغيّرهم كلهم معاً (studio.js).
 * تشتغل في الموقع (ui.js بعد رسم البطاقات) وفي معاينة الاستوديو (بعد apply).
 */
function normalizeHomeLogos(doc){
 const grid=doc&&doc.getElementById('homeCategoriesGrid')
 if(!grid)return
 const imgs=[...grid.querySelectorAll('.main-category-card > img.category-card-img')]
 let size=0
 for(const img of imgs){const n=parseFloat(img.getAttribute('data-mz-pic')||img.getAttribute('data-mz-size'));if(n>size)size=n}
 if(!size)return
 size=Math.max(40,Math.min(160,size))
 for(const img of imgs){
  const fit=()=>{
   const w=img.naturalWidth,h=img.naturalHeight
   const r=w>0&&h>0?Math.max(0.6,Math.min(1.8,w/h)):1
   img.style.setProperty('width',Math.round(size*Math.sqrt(r))+'px','important')
   img.style.setProperty('height',Math.round(size/Math.sqrt(r))+'px','important')
   img.style.setProperty('max-width','100%','important')
   img.style.setProperty('object-fit','contain','important')
   img.setAttribute('data-mz-unified',String(size))
  }
  fit()
  if(!(img.complete&&img.naturalWidth))img.addEventListener('load',fit)
 }
}
window.mzNormalizeHomeLogos=()=>normalizeHomeLogos(document)
window.MZContent={catalogTypes,catalogType,deviceGroups,pages,categories,details,isSec,detailsOf,catOf,themes,sizes,safe,fill,apply,tick}

// Published Studio content reaches every visitor from studioPublished/current.
// The two blocks below are the old browser-only preview; they stay off once cloud publishing is on.
const cloudPublishingEnabled=true
if(!cloudPublishingEnabled && window.db && window.firebase && document.getElementById('homeCategoriesGrid')){
 const originalTitles=new WeakMap()
 const syncTitle=()=>{
  const heading=document.querySelector('#homeCategoriesGrid .main-category-card.devices h3')
  if(!heading)return
  if(!originalTitles.has(heading))originalTitles.set(heading,heading.textContent)
  let name
  if(window.ADMIN_UID&&uidNow()===window.ADMIN_UID){
   try{const pub=JSON.parse(localStorage.getItem('studio.212.ownerpublished'))||{};name=(((pub.content||{}).elements||{})['index.card.devices.title']||{}).text}catch(e){}
  }
  heading.textContent=nz(name,originalTitles.get(heading))
 }
 window.MZContent.refresh=syncTitle
 firebase.auth().onAuthStateChanged(syncTitle)
 window.addEventListener('pageshow',syncTitle)
 window.addEventListener('storage',event=>{if(event.key==='studio.212.ownerpublished')syncTitle()})
}
// On the actual devices page only the signed-in owner can see this browser's
// published preview. Never feed these display prices into transaction handlers.
if(!cloudPublishingEnabled && window.db && window.firebase && document.getElementById('deviceCatalog')){
 let showing=false
 const renderOwnerDevices=()=>{
  if(!window.ADMIN_UID||uidNow()!==window.ADMIN_UID){
   if(showing)location.reload()
   return
  }
  let state
  try{state=(JSON.parse(localStorage.getItem('studio.212.ownerpublished'))||{}).content}catch(e){return}
  if(!state)return
  if(showing){location.reload();return}
  showing=true
  apply(document,'devices',state,[], '',true)
  const hint=make(document,'small','mz-device-preview','معاينة المدير · محفوظة على هذا المتصفح')
  const mainEl=document.querySelector('main');if(mainEl)mainEl.prepend(hint)
 }
 firebase.auth().onAuthStateChanged(renderOwnerDevices)
 window.addEventListener('pageshow',event=>{if(event.persisted)renderOwnerDevices()})
 window.addEventListener('storage',event=>{if(event.key==='studio.212.ownerpublished')renderOwnerDevices()})
}
// الصفحة تحمّل هذا الملف قبل مكتبات Firebase: التعديلات المحفوظة في المتصفح تتطبق فوراً قبل ما
// الصفحة تظهر (كانت تستنى Firebase فتطلع الأسماء والأحجام القديمة لحظة الريفرش)، والاتصال بالسحابة
// (نسخة أحدث + حالة الدخول) يتربط أول ما Firebase يجهز.
if(!cloudPublishingEnabled||document.getElementById('studio')){reveal();return}
let current,version
const query=new URLSearchParams(location.search)
const path=location.pathname.split('/').pop().split('.')[0]||'index'
const loggedIn=()=>{try{return !!(window.firebase&&firebase.apps&&firebase.apps.length&&firebase.auth().currentUser)}catch(e){return false}}
const refresh=()=>{
 if(!current)return
 const custom=query.get('studioPage')
 const sec=query.get('s')
 const page=path==='section'&&isSec(sec)?sec:path==='index'&&/^custom-\w+$/.test(custom)&&(current.pages||{})[custom]&&!current.pages[custom].hide?custom:path
 const catalog=typeof siteData==='undefined'?[]:Object.values(siteData).flat()
 apply(document,page,current,catalog,query.get('id'),loggedIn())
}
window.MZContent.refresh=refresh
let clock
function loadPublished(data){
 version=data.version;current=data.content
 try{refresh()}finally{reveal()}
 clearInterval(clock)
 clock=setInterval(()=>tick(document),1000)
}
try{
 const cached=JSON.parse(localStorage.getItem('mz.public.studio')||'null')
 if(cached&&cached.version&&cached.content)loadPublished(cached)
}catch{current=null;version=undefined}
let wired=false
function wire(){
 if(wired)return true
 if(!window.db||!window.firebase||!firebase.apps||!firebase.apps.length)return false
 wired=true
 window.db.collection('studioPublished').doc('current').onSnapshot(s=>{
  if(!s.exists){
   // ما فيش نشر استوديو: علامة في المتصفح حتى الصفحات الجاية ما تستناش الاستوديو أصلاً
   if(!s.metadata.fromCache)try{if(!version)localStorage.setItem('mz.public.studio',JSON.stringify({none:true}))}catch(e){}
   reveal();return
  }
  if(s.data().version===version){reveal();return}
  if(s.metadata.fromCache&&version>s.data().version){reveal();return}
  let cached=false
  try{localStorage.setItem('mz.public.studio',JSON.stringify(s.data()));cached=true}catch{}
  if(version&&cached){
   const timer=setInterval(()=>{
    if(document.querySelector('input:focus,textarea:focus,.modal.active'))return
    clearInterval(timer);location.reload()
   },1500)
   return
  }
  loadPublished(s.data())
 },reveal)
 firebase.auth().onAuthStateChanged(refresh)
 return true
}
if(!wire()){
 // Firebase ما جهزش بعد (أو ما تحمّلش: بلا نت). نحاول لين 30 ثانية، وبعدها نظهر الصفحة كيف ما هي
 let tries=0
 const wait=setInterval(()=>{if(wire()||++tries>=120){clearInterval(wait);if(!wired)reveal()}},250)
 document.addEventListener('DOMContentLoaded',()=>{if(wire())clearInterval(wait)})
}
})()
