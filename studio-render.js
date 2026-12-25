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
 if(!(a>0&&b>0&&b<a))return 0
 // النسبة التي كتبها المدير ما دام السعر نتيجتها (السعر مقرّب إلى أقرب دينار، فحسابها منه قد يعطي 24% بدل 25%)
 const p=+plan.offerPct
 return p>0&&plan.offerId&&Math.round(a*(100-p)/100)===b?p:Math.round((1-b/a)*100)
}
// الأشهر المجانية (offers.js): bonusMonths، ونهايتها offerEnd، أو bonusEnd إن كان على الباقة تخفيض من عرض آخر
const offerMonthsEnd=plan=>+(plan.bonusId?plan.bonusEnd:plan.offerEnd)||0
const offerMonths=plan=>{const n=plan?+plan.bonusMonths:0;return n>0&&(plan.bonusId||plan.offerId)&&(!offerMonthsEnd(plan)||Date.now()<offerMonthsEnd(plan))?n:0}
const monthsWord=n=>typeof window.mzMonthsText==='function'?window.mzMonthsText(n):n+' أشهر'
// كلمة العرض (جدول المالك 2026-12-25): أشهر مجانية = «عرض»، سعر أقل = «تخفيض»، والاثنان يُكتبان معًا. بطاقة القسم في
// الرئيسية بالجمع، والباقة نفسها «عرض» فقط
const offerLabel=(disc,gift,plural,pct=0)=>disc&&gift?(plural?'عروض وتخفيضات':'عرض وتخفيض'):gift?(plural?'عروض خاصة':'عرض خاص'):disc?(plural?'تخفيضات':'تخفيض '+pct+'%'):''
// شارة العرض (طلب المالك 2026-12-25): شريط أحمر مائل على زاوية البطاقة + أيقونة SVG بدل الرموز التعبيرية
// (تختلف من جهاز لآخر وتظهر مربعات في بعض الشاشات). النوع (gift/sale) يغيّر الأيقونة فقط،
// و«عرض وتخفيض» (both) بلا أيقونة: الكلمتان تملآن الشريط.
const OFFER_SVG={
 gift:'<path d="M20 12v9H4v-9"/><path d="M2 7h20v5H2z"/><path d="M12 21V7"/><path d="M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z"/>',
 sale:'<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/>',
 clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.2 2"/>',
 out:'<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M9 9.5l6 6M15 9.5l-6 6"/>',
 off:'<circle cx="12" cy="12" r="9.5"/><path d="M5.5 5.5l13 13"/>'
}
const offerIcon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+OFFER_SVG[k]+'</svg>'
const offerKind=(disc,gift)=>disc&&gift?'both':gift?'gift':'sale'
function offerBadge(doc,cls,kind,text){
 // الغلاف يقصّ الشريط على حدود الزاوية؛ الشريط نفسه مائل 45 درجة
 const wrap=make(doc,'span','mz-offer mz-ob-corner '+cls)
 const el=make(doc,'span','mz-ob mz-ob--'+kind)
 wrap.append(el)
 if(OFFER_SVG[kind])el.innerHTML='<i class="mz-ob-ic">'+offerIcon(kind)+'</i>'
 // النسبة تُكتب «25%» لا «%25» داخل النص العربي
 const tx=make(doc,'b','mz-ob-tx'),m=/^(.*?)(\d+%)(.*)$/.exec(text)
 if(m){const n=make(doc,'bdi','',m[2]);n.dir='ltr';tx.append(m[1],n,m[3])}else tx.textContent=text
 el.append(tx)
 return wrap
}
// حالة المنتج (طلب المالك 2026-12-25): يختارها المدير بيده من الاستوديو، بلا أي علاقة بالمخزن.
// products/{id}.state: ‏out = انتهت الكمية، ‏off = غير متوفر، ‏hide = مخفي عن الزبائن، وغيابه = متوفر.
// الشراء مقفول أيضاً في ui.js (openModal/mzShowCheckout) وفي الخادم (functions/orders.js createOrder)
const STATES={out:'انتهت الكمية',off:'غير متوفر',hide:'مخفي عن الزبائن'}
const stateOf=p=>p&&(p.state==='out'||p.state==='off'||p.state==='hide')?p.state:''
const pages={index:'الصفحة الرئيسية',iptv:'اشتراكات IPTV',smart:'مشغلات شاشات السمارت',vip:'باقات VIP',devices:'الأجهزة الإلكترونية','server-details':'صفحة السيرفر','app-details':'صفحة التطبيق','vip-details':'صفحة الباقة'}
const categories={iptv:'iptv',smart:'smartApps',vip:'vip'}
const details={iptv:'server-details',smartApps:'app-details',vip:'vip-details'}
// أقسام رئيسية جديدة من الاستوديو (طلب المالك 2026-12-23): معرّف قصير sec_ + 12 حرف (الطلبات تقص الصنف لـ 20 حرف)،
// صفحة القائمة section.html?s=<القسم> وصفحة المنتج section-details.html?id=<المنتج>
const isSec=k=>typeof k==='string'&&/^sec_[a-f0-9]{8,16}$/.test(k)
const detailsOf=cat=>details[cat]||(isSec(cat)?'section-details':'')
const catOf=page=>categories[page]||(isSec(page)?page:'')
function safe(url,pic=false){
 return typeof url==='string' && (/^https:\/\/[^\s"'<>\x60\\]+$/i.test(url)|| (pic?/^(photo\/(?:[\w-]+\/)*[\w. -]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i.test(url):/^(?:(?:index|iptv|smart|vip|devices|server-details|vip-details|app-details|player|section|section-details)\.html(?:\?(?:id|studioPage|s)=[\w%-]+)?|tel:\+?\d+|#[\w-]+)$/.test(url)))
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
 // حجم الصورة من الاستوديو (أكبر/أصغر): عرض بالبكسل والطول يمشي معاه بنفس النسبة
 if(+s.pic>=12&&+s.pic<=1600)a.push('width:'+Math.round(+s.pic)+'px','height:auto','max-width:100%')
 // إزاحة قديمة (2026-12-23): تبقى تعمل لما نُشر بها، ولم تعد أداة في الاستوديو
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

// =====================================================================================================
// كل نص وصورة في الموقع بيد المدير (طلب المالك 2026-12-25). الاستوديو يحفظ «النص الأصلي ← النص الجديد»:
//   content.texts  = [{o:'النص الأصلي', t:'النص الجديد', hide, size, color}]
//   content.images = [{o:'photo/x.png', src:'صورة جديدة', hide, w}]
// والمحرك هنا يستبدل النص أينما ظهر: في الصفحة نفسها وفي النوافذ والرسائل التي ترسمها ملفات الجافاسكربت
// (ui.js وpaybox.js…) لحظة ظهورها، بلا حاجة لتعديل تلك الملفات. الجزء المتغيّر من النص يُكتب {1} و{2}.
// =====================================================================================================
const norm=s=>String(s==null?'':s).replace(/[\s\u00a0]+/g,' ').trim()
const srcKey=s=>/^data:/i.test(s||'')?String(s):String(s||'').replace(/^https?:\/\/[^/]+\/(?=photo\/)/,'').replace(/[?#].*$/,'')
const dictionaries=new WeakMap()
function dictionaryOf(content){
 const key=content||{}
 let dict=dictionaries.get(key)
 if(dict)return dict
 dict={exact:new Map(),tpl:[],imgs:new Map(),any:false}
 for(const x of Array.isArray(key.texts)?key.texts:[]){
  if(!x||typeof x.o!=='string')continue
  const o=norm(x.o)
  if(!o)continue
  if(!/\{\d\}/.test(o)){dict.exact.set(o,x);continue}
  const parts=o.split(/\{(\d)\}/),keys=[],fixed=parts.filter((_,i)=>i%2===0).join('').replace(/[^\u0621-\u064Aa-z]/gi,'')
  if(fixed.length<3)continue // قالب بلا كلمات ثابتة يطابق أي شيء
  let src='^'
  parts.forEach((p,i)=>{if(i%2){src+='([\\s\\S]*?)';keys.push(p)}else src+=p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/ /g,'\\s*')})
  // n = نصوص ثابتة أخرى يطابقها القالب صدفة (يحسبها الاستوديو عند الحفظ): لا نلمسها
  try{dict.tpl.push({re:new RegExp(src+'$'),keys,x,len:fixed.length,not:(Array.isArray(x.n)?x.n:[]).map(norm)})}catch(e){}
 }
 dict.tpl.sort((a,b)=>b.len-a.len) // الأكثر تحديداً أولاً
 for(const x of Array.isArray(key.images)?key.images:[])if(x&&typeof x.o==='string'&&x.o)dict.imgs.set(srcKey(x.o),x)
 dict.any=!!(dict.exact.size||dict.tpl.length||dict.imgs.size)
 dictionaries.set(key,dict)
 return dict
}
function findText(dict,raw){
 const t=norm(raw)
 if(!t||t.length>4000)return null
 const hit=dict.exact.get(t)
 if(hit)return {x:hit,out:hit.t==null?t:hit.t}
 for(const p of dict.tpl){
  const m=p.not.indexOf(t)===-1?p.re.exec(t):null
  if(m)return {x:p.x,out:p.x.t==null?t:p.x.t.replace(/\{(\d)\}/g,(_,n)=>{const i=p.keys.indexOf(n);return i===-1?'':m[i+1]})}
 }
 return null
}
// أسماء المنتجات والأقسام والأجهزة والإضافات لها أماكنها في الاستوديو: «النصوص» لا تلمسها
const OWN_TEXT='.main-category-card>h3,.main-category-card>.coming-soon,a.product-card>h3,#server-description-text,.plan-price,.mz-old-price,.mz-block,.mz-device-heading h3,.mz-device-heading p,.mz-device-card h4,.mz-dist-list'
const NO_TEXT=/^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/,INLINE=/^(?:I|IMG|SVG|BR|INPUT)$/i,TEXT_ATTRS=['placeholder','title','aria-label']
// هل النص وحده في عنصره؟ (زر، عنوان، فقرة): الإخفاء والحجم واللون على العنصر كله. وإلا فعلى النص وحده
function isSolo(node){
 for(const c of node.parentNode.childNodes){
  if(c===node||c.__mzx)continue
  if(c.nodeType===3){if(norm(c.data))return false}
  else if(c.nodeType===1&&!INLINE.test(c.tagName))return false
 }
 return true
}
function setStyle(rec,el,name,value){
 rec.styles.push([el,name,el.style.getPropertyValue(name),el.style.getPropertyPriority(name)])
 el.style.setProperty(name,value,'important')
}
function dropPaint(node){
 const rec=node.__mzo
 if(!rec)return
 node.__mzo=null
 for(const e of rec.extra)if(e.parentNode)e.parentNode.removeChild(e)
 for(const [el,name,v,p] of rec.styles){if(v)el.style.setProperty(name,v,p);else el.style.removeProperty(name)}
 if(rec.hidden)rec.hidden.removeAttribute('data-mzh')
 if(rec.wrap&&rec.wrap.parentNode){rec.wrap.parentNode.insertBefore(node,rec.wrap);rec.wrap.parentNode.removeChild(rec.wrap)}
}
function paintText(node,dict){
 const box=node.parentNode
 if(node.__mzx||!box||box.nodeType!==1||NO_TEXT.test(box.tagName)||box.tagName==='TEXTAREA'||box.isContentEditable)return
 const old=node.__mzo,mine=old&&node.data===old.shown
 if(mine&&old.dict===dict)return // صدى كتابتنا نحن
 const orig=mine?old.orig:node.data
 if(old)dropPaint(node)
 let hit=dict.any?findText(dict,orig):null
 if(hit&&box.closest(OWN_TEXT))hit=null
 if(!hit){if(mine&&node.data!==orig)node.data=orig;return}
 const doc=node.ownerDocument,rec={orig,dict,shown:'',extra:[],styles:[],hidden:null,wrap:null,x:hit.x}
 const lead=/^\s*/.exec(orig)[0],trail=/\s*$/.exec(orig)[0],lines=String(hit.out).split('\n')
 node.data=rec.shown=lead+lines[0]+(lines.length>1?'':trail)
 node.__mzo=rec
 let last=node
 for(const line of lines.slice(1)){
  const br=doc.createElement('br'),more=doc.createTextNode(line)
  br.__mzx=more.__mzx=true
  last.parentNode.insertBefore(br,last.nextSibling);last.parentNode.insertBefore(more,br.nextSibling)
  rec.extra.push(br,more);last=more
 }
 if(!hit.x.hide&&!hit.x.size&&!hit.x.color||box.tagName==='TITLE'||box.tagName==='OPTION')return
 let target=node.parentNode
 if(!isSolo(node)){
  target=rec.wrap=doc.createElement('span')
  target.className='mz-tx'
  node.parentNode.insertBefore(target,node);target.appendChild(node)
  for(const e of rec.extra)target.appendChild(e)
 }else if(hit.x.hide&&/^(?:SPAN|B|STRONG|EM|SMALL)$/.test(target.tagName)&&target.parentNode&&/^(?:BUTTON|A)$/.test(target.parentNode.tagName)&&isSolo(target))target=target.parentNode // نص زر: يختفي الزر كله
 if(hit.x.hide){rec.hidden=target;target.setAttribute('data-mzh','')}
 if(+hit.x.size>=8&&+hit.x.size<=90)setStyle(rec,target,'font-size',Math.round(+hit.x.size)+'px')
 if(/^#[\da-f]{6}$/i.test(hit.x.color||'')){setStyle(rec,target,'color',hit.x.color);setStyle(rec,target,'-webkit-text-fill-color',hit.x.color)}
}
function paintElement(el,dict){
 for(const name of TEXT_ATTRS){
  const cur=el.getAttribute(name)
  if(cur==null)continue
  const all=el.__mza||(el.__mza={}),was=all[name],orig=was&&cur===was.shown?was.orig:cur
  const hit=dict.any?findText(dict,orig):null,next=hit?(hit.x.hide?'':String(hit.out).replace(/\n/g,' ')):orig
  if(hit)all[name]={orig,shown:next};else delete all[name]
  if(next!==cur)el.setAttribute(name,next)
 }
 if(el.tagName==='IMG')paintImage(el,dict)
}
// صور المنتجات والبطاقات والإضافات لها أماكنها في الاستوديو؛ هنا صور الموقع الثابتة فقط (الشعار والأيقونات…)
const OWN_IMAGES='.category-card-img,a.product-card img,#detail-logo,#detail-server-logo,#section-title-img,.mz-block img,#deviceCatalog img'
function paintImage(img,dict){
 const cur=img.getAttribute('src'),was=img.__mzi
 if(!cur||img.matches(OWN_IMAGES))return
 const orig=was&&cur===was.shown?was.orig:cur,x=dict.any?dict.imgs.get(srcKey(orig)):null
 if(was&&was.x===x&&cur===was.shown)return
 if(was){
  for(const [el,name,v,p] of was.styles){if(v)el.style.setProperty(name,v,p);else el.style.removeProperty(name)}
  img.removeAttribute('data-mzh');img.__mzi=null
 }
 const next=x&&safe(x.src,true)?x.src:orig
 if(x){
  const rec=img.__mzi={orig,shown:next,x,styles:[]}
  if(x.hide)img.setAttribute('data-mzh','')
  if(+x.w>=12&&+x.w<=1600){setStyle(rec,img,'width',Math.round(+x.w)+'px');setStyle(rec,img,'height','auto');setStyle(rec,img,'max-width','100%');setStyle(rec,img,'max-height','none')}
 }
 if(next!==cur)img.setAttribute('src',next)
}
function paintTree(root,dict){
 if(root.nodeType===3){paintText(root,dict);return}
 if(root.nodeType!==1||NO_TEXT.test(root.tagName))return
 // 5 = عناصر ونصوص؛ 2 = تخطّي العنصر وما فيه. نجمع أولاً ثم نكتب (الكتابة قد تضيف عناصر)
 const walk=root.ownerDocument.createTreeWalker(root,5,{acceptNode:n=>n.nodeType===1&&NO_TEXT.test(n.tagName)?2:1},false)
 const found=[root]
 while(walk.nextNode())found.push(walk.currentNode)
 for(const n of found)if(n.nodeType===3)paintText(n,dict);else paintElement(n,dict)
}
let liveDict=null,watching=false
function paintAll(doc,content){
 const dict=dictionaryOf(content)
 if(doc===document)liveDict=dict
 if(!dict.any&&!doc.__mzPainted)return
 doc.__mzPainted=dict.any
 paintTree(doc.documentElement,dict)
 if(doc===document&&dict.any&&!watching&&window.MutationObserver){
  watching=true
  new MutationObserver(list=>{
   for(const r of list){
    if(r.type==='childList'){for(const n of r.addedNodes)if(document.documentElement.contains(n))paintTree(n,liveDict)}
    else if(r.type==='characterData')paintText(r.target,liveDict)
    else paintElement(r.target,liveDict)
   }
  }).observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:TEXT_ATTRS.concat('src')})
 }
}
/** رسائل الواتساب الجاهزة (whatsapp.js وpaybox.js وui.js): كل سطر نصّ مستقل في «النصوص». */
const textLines=(dict,message)=>{
 if(!dict||!dict.any)return message
 return String(message).split('\n').map(line=>{const hit=findText(dict,line);return hit?(hit.x.hide?null:hit.out):line}).filter(x=>x!=null).join('\n')
}
window.mzTextLines=message=>textLines(liveDict,message)

// ===== إضافات المدير على الصفحات: نص / صورة / زر / إعلان =====
function block(doc,b){
 const root=make(doc,'section','mz-block mz-'+b.kind)
 if(+b.size>=8&&+b.size<=90){root.style.fontSize=Math.round(+b.size)+'px';root.classList.add('mz-own-size')}
 if(/^#[\da-f]{6}$/i.test(b.color||'')){root.style.color=b.color;root.classList.add('mz-own-color')}
 if(b.align==='right'||b.align==='left'||b.align==='center')root.style.textAlign=b.align
 let link=safe(b.href)?b.href:''
 if(safe(b.src,true)&&(b.kind==='image'||b.kind==='ad')){
  const img=make(doc,'img');img.src=b.src;img.alt=b.kind==='image'?b.text||'':''
  if(+b.pic>=12&&+b.pic<=1600){img.style.width=Math.round(+b.pic)+'px';img.style.maxHeight='none'}
  if(b.kind==='image'&&link){const a=make(doc,'a','mz-pic-link');a.href=link;a.append(img);root.append(a);link=''}else root.append(img)
 }
 if(b.text&&b.kind!=='image'&&b.kind!=='button')root.append(make(doc,b.kind==='ad'?'h2':'p','',b.text))
 if(b.body&&b.kind==='ad')root.append(make(doc,'p','',b.body))
 if(link&&(b.kind==='button'||b.kind==='ad')){const a=make(doc,'a','mz-go',b.label||'المزيد');a.href=link;root.append(a)}
 for(const a of root.querySelectorAll('a[href^="https:"]')){a.target='_blank';a.rel='noopener noreferrer'}
 return root
}
/** يحدّث العدّادات، ويرجع true إن انتهى وقت عرض ما زال مرسومًا على الصفحة. */
function tick(doc){
 let over=false
 for(const e of doc.querySelectorAll('[data-until]')){
  const delta=Math.ceil((Date.parse(e.dataset.until)-Date.now())/1000)
  // عداد العروض: «6 أيام و 23 س»، وفي آخر يوم ساعة «05:12:33»
  const days=Math.floor(delta/86400),hours=Math.floor(delta/3600)%24
  const dw=days===1?'يوم':days===2?'يومين':days<=10?days+' أيام':days+' يومًا'
  e.dir=delta>0&&!days?'ltr':'rtl'
  e.textContent=delta<=0?'انتهى العرض':days?dw+(hours?' و '+hours+' س':''):[3600,60,1].map(s=>String(Math.floor(delta/s)%(s===3600?24:60)).padStart(2,'0')).join(':')
  if(delta<=0&&e.closest('.mz-offer-end'))over=true
 }
 return over
}

// ===== معاينة الاستوديو: ترسم بيانات الصفحة كما يرسمها ui.js للزبون بالضبط (أي تغيير في رسم ui.js يُنقل إلى هنا) =====
const HOME_CARDS={
 iptv:{name:'اشتراكات IPTV',image:'photo/iptv-badge.webp',imageSize:78},
 smart:{name:'تطبيقات شاشات السمارت',image:'photo/smart-badge.webp',imageSize:78},
 vip:{name:'باقات VIP (Mango)',image:'photo/vip-badge.webp',imageSize:76},
 devices:{name:'الأجهزة الإلكترونية',image:'photo/devices-badge.webp',imageSize:96},
 player:{name:'مشغل الميزو - ALmEz0',image:'',imageSize:86}
}
const homeKeys=cards=>{
 const all=Object.keys(HOME_CARDS),saved=(Array.isArray((cards||{})._order)?cards._order:[]).filter((k,i,a)=>all.includes(k)&&a.indexOf(k)===i)
 return saved.concat(all.filter(k=>!saved.includes(k)))
}
const homeCard=(cards,key)=>Object.assign({},HOME_CARDS[key],(cards||{})[key]||{})
function fillHome(doc,cards){
 const grid=doc.querySelector('#homeCategoriesGrid')
 if(!grid)return
 grid.replaceChildren()
 for(const key of homeKeys(cards)){
  const c=homeCard(cards,key),player=key==='player',off=c.enabled===false
  if(c.hidden===true)continue
  const a=make(doc,off?'div':'a','main-category-card '+(player?'web-player':key)+(off?' disabled-card':''))
  if(!off)a.href=key+'.html'
  const size=Math.max(40,Math.min(160,parseInt(c.imageSize,10)||70))
  const img=make(doc,'img','category-card-img'+(player&&!c.image?' mz-player-logo':''))
  img.src=safe(c.image,true)?c.image:player?'photo/mizo-player-logo.webp':'photo/logo.png'
  img.alt=c.name;img.dataset.mzSize=size;img.style.width=img.style.height=size+'px'
  if(off){img.style.filter='grayscale(1)';img.style.opacity='.5';a.style.opacity='.75'}
  const h3=make(doc,'h3','',c.name)
  if(off)h3.style.opacity='.6';else if(player)h3.dir='rtl'
  a.append(img,h3)
  if(off){const why=make(doc,'span','coming-soon',c.reason||'غير متوفر حالياً');why.style.cssText='display:block;margin-top:8px';a.append(why)}
  grid.append(a)
 }
}
/** وصف المنتج: يسمح بـ<br> و<b> فقط (نفس ui.js) */
function richText(doc,el,text){
 el.replaceChildren()
 let bold=null
 for(const part of String(text||'').split(/(<br\s*\/?>|<b>|<\/b>)/i)){
  if(/^<br/i.test(part))(bold||el).append(doc.createElement('br'))
  else if(/^<b>$/i.test(part)){bold=make(doc,'b');bold.removeAttribute('class');el.append(bold)}
  else if(/^<\/b>$/i.test(part))bold=null
  else if(part)(bold||el).append(part)
 }
}
const titleOf=(cat,name)=>(cat==='iptv'||cat==='vip'||isSec(cat)?'تفاصيل ':'تفعيل تطبيق ')+name
function fill(doc,page,products,id,cards={}){
 fillHome(doc,cards)
 const grid=doc.querySelector('#'+page+'-container')||(isSec(page)?doc.querySelector('#section-container'):null)
 if(grid&&catOf(page))for(const p of products.filter(x=>x.category===catOf(page))){
  const a=make(doc,'a','product-card iptv-logo-card')
  a.href=detailsOf(p.category)+'.html?id='+encodeURIComponent(p.id)
  const img=make(doc,'img','server-logo')
  img.src=safe(p.logo,true)?p.logo:'photo/logo.png';img.alt=p.name
  a.append(img,make(doc,'h3','',p.name));grid.append(a)
 }
 const item=products.find(p=>p.id===id),plans=doc.querySelector('#plans-container')
 if(!item||!plans)return
 doc.querySelector('#detail-title-text,#server-title-text').textContent=titleOf(item.category,item.name)
 const logo=doc.querySelector('#detail-logo,#detail-server-logo')
 if(logo){logo.src=safe(item.logo,true)?item.logo:'photo/logo.png';logo.alt=item.name}
 for(const plan of item.plans||[]){
  const live=offerLive(plan)||!plan.originalPrice||!plan.offerId,price=live?plan.price:plan.originalPrice
  const card=make(doc,'div','product-card plan-card'),gift=offerMonths(plan)
  card.style.position='relative'
  const dur=typeof window.mzDur==='function'?window.mzDur(plan.duration):plan.duration
  const base=gift&&typeof window.mzDurMonths==='function'?window.mzDurMonths(plan.duration):0
  card.append(make(doc,'h3','plan-duration'+(gift?' plan-duration-bonus':''),gift?dur+' + '+monthsWord(gift)+' مجانًا':dur))
  if(base)card.append(make(doc,'p','plan-total','المجموع: '+monthsWord(base+gift)))
  const buy=make(doc,'button','buy-btn')
  buy.append(make(doc,'i','fas fa-shopping-cart'),' شراء الآن')
  card.append(make(doc,'p','plan-price',price),buy);plans.append(card)
 }
 if(item.description){
  const box=doc.querySelector('#server-description-box'),text=doc.querySelector('#server-description-text')
  if(box&&text){richText(doc,text,item.description);box.style.display='block'}
 }
 const apps=item.category==='iptv'?doc.querySelector('#apps-grid-container'):null
 if(!apps)return
 // أندرويد وويندوز: مشغل الميزو دائماً (قرار المالك)، والآيفون من روابط المنتج
 const box=(cls,icon,title,links,note)=>{
  const c=make(doc,'div','app-card'+cls),h=make(doc,'h4'),i=make(doc,'i','fab '+icon[0])
  if(icon[1])i.style.color=icon[1]
  i.style.marginLeft='8px';h.append(i,' '+title);c.append(h)
  for(const x of links){const a=make(doc,'a','app-link-btn',x.name||'تحميل التطبيق');a.style.marginBottom='8px';if(x.link)a.href=x.link;c.append(a)}
  if(note)c.append(make(doc,'p','mz-own-app-note',note))
  apps.append(c)
 }
 const raw=(item.apps||{}).ios,ios=(typeof raw==='string'?(raw?[{name:'تحميل التطبيق',link:raw}]:[]):Array.isArray(raw)?raw:[]).filter(x=>x&&/^https?:\/\/\S+$/i.test(String(x.link||'').trim()))
 box(' mz-own-app',['fa-android','#3DDC84'],'تطبيقات Android',[{name:'تحميل مشغل الميزو (APK)'}],'للهواتف والتابلت والشاشات وأجهزة TV Box والريسيفرات (الأندرويد)')
 if(ios.length)box('',['fa-apple'],'تطبيقات iOS / Apple',ios)
 box(' mz-own-app'+(ios.length?' mz-app-center':''),['fa-windows','#00a8e8'],'تطبيقات Windows',[{name:'تحميل مشغل الميزو (EXE)'}])
 const wrap=apps.closest('.apps-section')
 if(wrap)wrap.style.display='block'
}

// ===== الأجهزة الإلكترونية: أصناف وأجهزة يضيفها المدير من الاستوديو (pages.devices.catalog) =====
const PAGE_WA='218945772649' // واتساب الصفحة (نفس ADMIN في whatsapp.js)
const catalogTypes={
 device:{label:'أجهزة',noun:'جهاز',empty:'لا توجد أجهزة متاحة حاليًا'},
 electronic:{label:'منتجات إلكترونية',noun:'منتج',empty:'لا توجد منتجات متاحة حاليًا'},
 subscription:{label:'اشتراكات',noun:'اشتراك',empty:'لا توجد اشتراكات متاحة حاليًا'},
 other:{label:'أصناف أخرى',noun:'عنصر',empty:'لا توجد عناصر متاحة حاليًا'}
}
const catalogType=group=>catalogTypes[group&&group.kind]||catalogTypes.device
const DEVICE_STATUS={ready:'متوفر',soon:'قريبًا',out:'انتهت الكمية',off:'غير متوفر'}
function deviceGroups(state){
 const saved=state&&state.pages&&state.pages.devices&&state.pages.devices.catalog
 if(Array.isArray(saved))return saved
 return [{id:'devices.group.receivers',name:'ريسيفرات و TVBOX',items:[]},{id:'devices.group.accessories',name:'إكسسوارات إلكترونية',items:[]}]
}
const deviceOrderText=item=>'السلام عليكم ورحمة الله وبركاته،\nأرغب في طلب:\n● المنتج: '+item.name+(item.price?'\n● السعر: '+(item.sale||item.price)+' د.ل':'')
const deviceOrderLink=(item,state)=>'https://wa.me/'+PAGE_WA+'?text='+encodeURIComponent(textLines(dictionaryOf(state),deviceOrderText(item)))
function renderDevices(doc,state){
 const grid=doc.getElementById('deviceCatalog')
 if(!grid)return
 grid.replaceChildren()
 const groups=deviceGroups(state).filter(g=>g&&!g.hide)
 for(const group of groups){
  const type=catalogType(group),root=make(doc,'article','mz-device-group'),head=make(doc,'div','mz-device-heading')
  root.dataset.group=group.id;grid.append(root);root.append(head)
  if(safe(group.src,true)){const img=make(doc,'img');img.src=group.src;img.alt=group.name;head.append(img)}
  head.append(make(doc,'h3','',group.name))
  if(group.description)head.append(make(doc,'p','',group.description))
  const list=make(doc,'div','mz-device-items'),items=(group.items||[]).filter(x=>x&&!x.hide)
  root.append(list)
  if(!items.length)list.append(make(doc,'p','mz-device-empty',group.empty||type.empty))
  for(const item of items){
   const card=make(doc,'article','mz-device-card'),info=make(doc,'div','mz-device-info'),status=DEVICE_STATUS[item.status]?item.status:'soon'
   card.dataset.item=item.id;card.dataset.group=group.id;list.append(card)
   if(safe(item.src,true)){const img=make(doc,'img');img.src=item.src;img.alt=item.name;card.append(img)}
   info.append(make(doc,'small','mz-stock mz-'+status,DEVICE_STATUS[status]),make(doc,'h4','',item.name))
   if(item.period)info.append(make(doc,'p','mz-period','مدة الاشتراك · '+item.period))
   if(item.description)info.append(make(doc,'p','',item.description))
   if(item.price){
    const price=make(doc,'div','mz-device-price')
    if(item.sale)price.append(make(doc,'del','',item.price+' د.ل'))
    price.append(make(doc,'strong','',(item.sale||item.price)+' د.ل'));info.append(price)
   }
   if(status==='ready'){
    // بلا رابط من المدير: زر الطلب يفتح واتساب الصفحة باسم الجهاز
    const link=make(doc,'a','mz-device-link',item.label||'اطلب الآن');link.href=safe(item.href)?item.href:deviceOrderLink(item,state)
    if(/^https:/.test(link.href)){link.target='_blank';link.rel='noopener noreferrer'}
    info.append(link)
   }
   card.append(info)
  }
 }
 if(!groups.length)grid.append(make(doc,'p','mz-device-empty','ستتوفر الأصناف قريبًا'))
}

const pidOf=a=>{try{return new URL(a.href,location.href).searchParams.get('id')||''}catch(e){return ''}}
function paintStates(doc,products,id){
 doc.querySelectorAll('.mz-state,.mz-state-note').forEach(e=>e.remove())
 for(const a of doc.querySelectorAll('main a.product-card')){
  const pid=pidOf(a),s=stateOf(products.find(p=>p.id===pid))
  a.classList.toggle('mz-unavailable',!!s);a.classList.toggle('mz-gone',s==='hide')
  if(s&&s!=='hide'){a.style.position='relative';a.append(make(doc,'span','mz-state mz-state-'+s,STATES[s]))}
 }
 const plans=doc.querySelector('#plans-container'),trial=doc.querySelector('.trial-section')
 const now=id&&plans?stateOf(products.find(p=>p.id===id)):''
 if(trial){if(now)trial.setAttribute('data-mzs','');else trial.removeAttribute('data-mzs')}
 if(!now)return
 const s=now==='hide'?'off':now,note=make(doc,'div','mz-state-note mz-state-note-'+s),icon=make(doc,'span','mz-state-ic'),words=make(doc,'span','mz-state-tx')
 icon.innerHTML=offerIcon(s)
 words.append(make(doc,'strong','',STATES[s]),make(doc,'span','',s==='out'?'انتهت كمية هذا المنتج، ولا يمكن شراؤه الآن.':'هذا المنتج غير متوفر للشراء حاليًا.'))
 note.append(icon,words)
 // تحت العنوان مباشرة: أول ما يراه الزبون
 const name=doc.querySelector('#server-title-text,#detail-title-text'),head=name&&name.closest('h2')
 if(head)head.parentNode.insertBefore(note,head.nextSibling);else plans.parentNode.insertBefore(note,plans)
 // ui.js يرسم أزراراً جديدة مع كل تحديث للمنتجات، فلا حاجة لإرجاعها هنا
 for(const b of plans.querySelectorAll('.buy-btn')){b.disabled=true;b.classList.add('mz-btn-off');b.removeAttribute('onclick');b.textContent=STATES[s]}
}

// ===== تطبيق محتوى الاستوديو على الصفحة =====
function apply(doc,page,content,products=[],id='',logged=false){
 const d=content||{},main=doc.querySelector('main')
 // التحديث في مكانه بلا إعادة تحميل: نرجع أولاً عن كل ما غيّرناه في المرة السابقة
 const undo=doc.__mzUndo||(doc.__mzUndo=[])
 while(undo.length)undo.pop()()
 if(main)decorate(doc,main,page,d,products,id,undo)
 paintAll(doc,d)
}
function decorate(doc,main,page,d,products,id,undo){
 doc.querySelectorAll('[data-extra],.mz-badge,.mz-old-price,.mz-offer').forEach(e=>e.remove())
 // إخفاء النصوص والصور: محدد بأعلى أولوية حتى يغلب قواعد الموقع التي فيها ‎!important
 const css=['[data-mzh]:not(#_):not(#_):not(#_),[data-mzs]:not(#_):not(#_),.mz-gone:not(#_):not(#_){display:none!important}'],map=d.elements||{},secs=d.sections||{}
 let n=0
 if(page==='index')for(const [k,s] of Object.entries(secs)){
  if(!isSec(k)||!s||s.hide)continue
  const a=make(doc,'a','main-category-card mz-sec-card');a.href='section.html?s='+k;a.dataset.extra=k
  const img=make(doc,'img','category-card-img');img.src=safe(s.image,true)?s.image:'photo/logo.ico';img.alt=s.name||''
  a.append(img,make(doc,'h3','',s.name||'قسم جديد'))
  const homeGrid=doc.querySelector('#homeCategoriesGrid');if(homeGrid)homeGrid.append(a)
 }
 if(isSec(page)){
  const s=secs[page],off=!s||s.hide
  const t=doc.querySelector('#section-title-text'),img=doc.querySelector('#section-title-img'),box=doc.querySelector('#section-desc-box'),desc=doc.querySelector('#section-desc-text')
  if(t)t.textContent=off?'هذا القسم غير متوفر حاليًا':s.name||'قسم جديد'
  if(img){if(!off&&safe(s.image,true))img.src=s.image;img.alt=off?'':s.name||''}
  if(desc)desc.textContent=off?'':s.desc||''
  if(box)box.style.display=off||!s.desc?'none':''
  if(!off)doc.title=(s.name||'قسم جديد')+' | سيرفرات الميزو'
  if(off)css.push('#section-container{display:none!important}')
 }
 // تعديلات الإصدارات السابقة من الاستوديو (مفتاح العنصر ← نصه أو صورته أو شكله) تبقى تعمل كما نُشرت
 function register(el,key,type){
  if(!el)return
  const config={...map[key],...(key.startsWith('global.')?map[page+'.'+key]:null)},mark=n++
  el.dataset.mz=key;el.dataset.mi=mark
  if(config.text!=null&&(type==='نص'||type==='زر')&&!(el.id==='headerLoginBtn'&&el.classList.contains('logged-in'))){
   // زر عنده النص داخل span (زر التنزيل يخفي نصه في الهاتف): يتبدل نص الـspan وحده ويبقى شكله
   const spans=[...el.children].filter(e=>e.tagName==='SPAN'),loose=[...el.childNodes].some(x=>x.nodeType===3&&x.data.trim())
   const box=type==='زر'&&spans.length===1&&!loose?spans[0]:el,before=[...box.childNodes],parts=[]
   const walk=doc.createTreeWalker(box,4,null,false)
   while(walk.nextNode()){const x=walk.currentNode,t=norm(x.__mzo?x.__mzo.orig:x.data);if(t&&!x.__mzx)parts.push(t)}
   const text=doc.createTextNode(config.text)
   text.__mzl={key,parts} // الاستوديو: النص الأصلي لهذا التعديل القديم
   box.replaceChildren(...before.filter(e=>e.nodeType===1&&(e.tagName==='IMG'||e.tagName==='I')),text)
   undo.push(()=>{if(box.contains(text)){dropPaint(text);box.replaceChildren(...before)}})
  }
  if(type==='صورة'){
   const src=el.getAttribute('src')
   if(safe(config.src,true)&&src!==config.src){
    const own=el.getAttribute('onerror');el.removeAttribute('onerror');el.src=config.src
    undo.push(()=>{if(el.getAttribute('src')===config.src){el.setAttribute('src',src);if(own)el.setAttribute('onerror',own)}})
   }
   if(+config.pic>=12)el.dataset.mzPic=config.pic;else delete el.dataset.mzPic
  }
  if(el.tagName==='A'&&safe(config.href)&&!el.id&&el.getAttribute('href')!==config.href){
   const href=el.getAttribute('href');el.setAttribute('href',config.href)
   undo.push(()=>{if(el.getAttribute('href')===config.href)el.setAttribute('href',href)})
  }
  const look=declarations(config)
  // :root يرفع أولوية تعديل المالك فوق قواعد الموقع العادية (زي .logo img في الهاتف) اللي فيها !important
  if(look)css.push(':root '+(el.id==='deviceCatalog'?'#deviceCatalog':'')+'[data-mi="'+mark+'"]{'+look+'}')
 }
 register(doc.querySelector('header .logo h1'),'global.title','نص')
 register(doc.querySelector('header .logo img'),'global.logo','صورة')
 register(doc.querySelector('#headerLoginBtn'),'global.login','زر')
 register(doc.querySelector('footer .copyright p'),'global.footer','نص')
 doc.querySelectorAll('footer .social-icons a').forEach((a,i)=>register(a,'global.contact'+i,'رابط'))
 for(const [i,el] of [...main.children].entries()){
  if(!el.dataset.sectionId)el.dataset.sectionId=page+'.section'+i
  register(el,el.dataset.sectionId,el.matches('h2')?'نص':el.matches('a')?'زر':'قسم')
 }
 for(const a of main.querySelectorAll('.main-category-card')){
  const card=['iptv','smart','devices','vip','web-player'].find(k=>a.classList.contains(k))||a.dataset.extra,key='index.card.'+card
  register(a,key,'بطاقة');register(a.querySelector('img'),key+'.image','صورة');register(a.querySelector('h3'),key+'.title','نص')
  // ملاحظة المجرّبين 2026-12-24: بطاقة القسم في الرئيسية تقول إن فيه «عروض» (أشهر مجانية) أو «تخفيضات» (سعر أقل) أو الاثنين
  const cat=catOf(card)
  if(cat&&!a.classList.contains('disabled-card')){
   const list=products.filter(p=>p.category===cat&&!stateOf(p)).flatMap(p=>p.plans||[])
   const disc=list.some(x=>offerPct(x)>0),gift=list.some(x=>offerMonths(x)>0)
   const label=offerLabel(disc,gift,true)
   if(label){a.style.position='relative';a.append(offerBadge(doc,'mz-ob-home',offerKind(disc,gift),label))}
  }
 }
 for(const a of main.querySelectorAll('a.product-card')){
  const pid=pidOf(a),name=((d.products||{})[pid]||{}).name,prod=products.find(p=>p.id===pid)
  if(name&&a.querySelector('h3'))a.querySelector('h3').textContent=name
  if(name&&a.querySelector('img'))a.querySelector('img').alt=name
  register(a,'product.'+pid,'منتج')
  // كلمة واضحة بدل «🎁 +2»: «عرض خاص» / «تخفيض 25%» / «عرض وتخفيض» (offerLabel)
  const plans=prod&&!stateOf(prod)?prod.plans||[]:[],best=Math.max(0,...plans.map(offerPct)),gift=Math.max(0,...plans.map(offerMonths))
  const label=offerLabel(best>0,gift>0,false,best)
  if(label){a.style.position='relative';a.append(offerBadge(doc,'mz-ob-product',offerKind(best>0,gift>0),label))}
 }
 if(id&&doc.querySelector('#plans-container')){
  const label=((d.products||{})[id]||{}).name,item=products.find(p=>p.id===id)
  const detailTitle=doc.querySelector('#server-title-text,#detail-title-text')
  // المنتج انحذف (البيانات الحية وصلت وما فيهش): تبقى رسالة «غير متوفر» متاعت ui.js
  const gone=!item&&typeof isDataLoadedFromFirestore!=='undefined'&&isDataLoadedFromFirestore
  if(label&&detailTitle&&!gone)detailTitle.textContent=titleOf(item?item.category:page==='app-details'?'smartApps':'iptv',label)
  const backBtn=page==='section-details'&&item&&isSec(item.category)?doc.querySelector('main > a.back-btn'):null
  if(backBtn)backBtn.setAttribute('href','section.html?s='+item.category)
  const selling=item&&!stateOf(item)
  doc.querySelectorAll('#plans-container .plan-card').forEach((card,i)=>{
   const plan=item&&item.plans?item.plans[i]:null,priceEl=card.querySelector('.plan-price')
   card.dataset.plan=i
   if(plan&&offerLive(plan)&&priceEl)priceEl.before(make(doc,'del','mz-old-price',plan.originalPrice))
   if(plan&&plan.badge)card.prepend(make(doc,'strong','mz-badge',plan.badge))
   const pct=selling?offerPct(plan):0,gift=selling?offerMonths(plan):0
   if(pct||gift)card.prepend(offerBadge(doc,'mz-ob-plan',offerKind(pct>0,gift>0),pct?offerLabel(true,gift>0,false,pct):'عرض'))
   // مسافة فوق العنوان حتى لا تغطيه الشارة (العنوان صار أطول: «12 شهر + شهران مجانًا»)، وإطار متوهّج بلون العرض
   card.classList.toggle('mz-has-chip',!!(pct||gift))
   card.classList.toggle('mz-has-sale',!!pct)
   card.classList.toggle('mz-has-gift',!!gift)
   // عداد العرض: الوقت الباقي (tick يحدّثه كل ثانية). التخفيض والأشهر المجانية من عرضين بموعدين: سطر باسم كل منهما.
   // فرق أقل من عشر دقائق = موعد واحد
   const cutEnd=pct&&plan.offerId?+plan.offerEnd||0:0,giftEnd=gift?offerMonthsEnd(plan):0
   const two=pct&&gift&&Math.abs(cutEnd-giftEnd)>600000
   const ends=(!two?[['ينتهي بعد ',cutEnd&&giftEnd?Math.min(cutEnd,giftEnd):cutEnd||giftEnd]]:cutEnd?[['ينتهي التخفيض بعد ',cutEnd],['والأشهر المجانية بعد ',giftEnd]]:[['تنتهي الأشهر المجانية بعد ',giftEnd]]).filter(x=>x[1]>Date.now())
   if(ends.length&&priceEl){
    const end=make(doc,'small','mz-offer mz-offer-end')
    end.innerHTML=offerIcon('clock')
    for(const [text,at] of ends){
     const row=make(doc,'span','mz-end-row'),left=make(doc,'strong')
     left.dataset.until=new Date(at).toISOString();row.append(make(doc,'span','',text),left);end.append(row)
    }
    priceEl.after(end)
   }
  })
  for(const el of doc.querySelectorAll('#server-description-text,#detail-title-text,#server-title-text,#detail-logo,#detail-server-logo,#plans-container'))
   register(el,'product.'+id+'.'+el.id,'منتج')
  doc.querySelectorAll('.plan-card .buy-btn').forEach((b,i)=>register(b,page+'.buy'+i,'زر'))
 }
 paintStates(doc,products,id)
 Array.from(main.querySelectorAll('section h2,section h3,section p,section button,.app-note-box h3,.app-note-box p,.section-title img,section .products-grid,#deviceCatalog')).filter(el=>!el.closest('#apps-grid-container,.plan-card,#deviceCatalog > *,.mz-state-note')&&!el.matches('a.product-card *')).forEach((el,i)=>{
  if(el.closest('[data-mz^="product."],[data-mz^="section."],#apps-grid-container')||el.querySelector('#server-title-text,#detail-title-text')||el.matches('main > *, .plan-card button'))return
  register(el,page+'.part'+i,el.matches('img')?'صورة':el.matches('button')?'زر':el.matches('div')?'قسم':'نص')
 })
 if(page==='devices')renderDevices(doc,d)
 doc.querySelectorAll('#pwa-install-container h3,#pwa-install-container p,#pwa-install-container img,#pwa-install-container button').forEach((el,i)=>register(el,'global.install'+i,el.matches('img')?'صورة':el.matches('button')?'زر':'نص'))
 // ترتيب محفوظ: بطاقات الرئيسية (ومعها أقسام المدير)، وترتيب قديم لأقسام بعض الصفحات
 for(const parent of [main,doc.querySelector('#homeCategoriesGrid')]){
  const order=parent&&(d.order||{})[page+(parent===main?'':'-cards')]
  if(Array.isArray(order))for(const k of order){
   const el=[...parent.children].find(e=>e.dataset.mz===k||e.dataset.extra===k)
   if(el)parent.append(el)
  }
 }
 // إضافات المدير: at = رقم المكان بين أقسام الصفحة الأصلية (0 = أولها)، وبلا رقم = آخر الصفحة
 const kids=[...main.children].filter(e=>!e.classList.contains('mz-state-note')),mine=Object.entries(d.blocks||{}).filter(([,b])=>b&&b.page===page&&!b.hide)
 mine.sort(([a,x],[b,y])=>nz(x.n,0)-nz(y.n,0)||(a<b?-1:1))
 for(const [key,b] of mine){
  const el=block(doc,b),next=b.at==null?null:kids[b.at]
  el.dataset.extra=key;el.dataset.block=key
  if(next)main.insertBefore(el,next);else main.append(el)
 }
 let style=doc.getElementById('mz-content-css')
 if(!style){style=doc.createElement('style');style.id='mz-content-css';doc.head.append(style)}
 const sheet=css.join('\n')
 if(style.textContent!==sheet)style.textContent=sheet
 normalizeHomeLogos(doc)
 tick(doc)
}
/**
 * بطاقات الرئيسية صفوف من بطاقتين. الأصل خمس بطاقات والمشغل وحده في الوسط (style.css). إذا أخفى المدير قسمًا أو أضاف
 * قسمًا أو غيّر الترتيب: العدد الزوجي يملأ الصفوف كلها، وفي الفردي تكون البطاقة الأخيرة (أيًا كانت) في الوسط.
 */
function balanceHome(doc,grid){
 const view=doc.defaultView,cards=[...grid.children].filter(e=>e.classList.contains('main-category-card')&&!(view&&view.getComputedStyle(e).display==='none'))
 const last=cards[cards.length-1],odd=cards.length%2===1
 for(const e of grid.children)e.classList.toggle('mz-last-card',odd&&e===last)
 grid.classList.toggle('mz-balanced',!!last&&!(odd&&last.classList.contains('web-player')))
}
/**
 * شعارات البطاقات الرئيسية بحجم واحد (طلب المالك 2026-12-22): كانت كل بطاقة بحجمها، والشعار العريض
 * (شاشة «مشغلات IPTV») يبان أصغر من جيرانه. الحجم الموحّد = أكبر حجم محطوط لأي شعار (من الاستوديو
 * data-mz-pic، وإلا من إعدادات البطاقة data-mz-size في ui.js)، وكل شعار يتظبط حسب شكله: مساحته نفس
 * مساحة المربع (العريض أعرض شوية وأقصر شوية). «حجم الشعارات» في الاستوديو يغيّرهم كلهم معاً.
 * تشتغل في الموقع (ui.js بعد رسم البطاقات) وفي معاينة الاستوديو (بعد apply).
 */
function normalizeHomeLogos(doc){
 const grid=doc&&doc.getElementById('homeCategoriesGrid')
 if(!grid)return
 balanceHome(doc,grid)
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
   // صورة قد تكون شفافة (png/webp) تُعرض بحوافها كاملة: الزوايا الدائرية تقصّها. الصور الفوتوغرافية وأيقونة المشغل
   // تبقى دائرية، واختيار المالك للزوايا في الاستوديو (‎!important) يغلب
   if(!img.classList.contains('mz-player-logo')&&!/\.jpe?g(\?|#|$)|^data:image\/jpe?g/i.test(img.currentSrc||img.src||''))img.style.setProperty('border-radius','0')
   img.setAttribute('data-mz-unified',String(size))
  }
  fit()
  if(!(img.complete&&img.naturalWidth))img.addEventListener('load',fit)
 }
}
window.mzNormalizeHomeLogos=()=>normalizeHomeLogos(document)
window.MZContent={STATES,stateOf,DEVICE_STATUS,catalogTypes,catalogType,deviceGroups,pages,categories,details,isSec,detailsOf,catOf,safe,norm,srcKey,findText,dictionaryOf,OWN_TEXT,OWN_IMAGES,offerLive,offerPct,offerMonths,HOME_CARDS,homeKeys,homeCard,fill,apply,tick}

// Published Studio content reaches every visitor from studioPublished/current.
// الصفحة تحمّل هذا الملف قبل مكتبات Firebase: التعديلات المحفوظة في المتصفح تتطبق فوراً قبل ما
// الصفحة تظهر (كانت تستنى Firebase فتطلع الأسماء والأحجام القديمة لحظة الريفرش)، والاتصال بالسحابة
// يتربط أول ما Firebase يجهز.
if(document.getElementById('studio')){reveal();return}
let current,version
const query=new URLSearchParams(location.search)
const path=location.pathname.split('/').pop().split('.')[0]||'index'
const refresh=()=>{
 const sec=query.get('s'),page=path==='section'&&isSec(sec)?sec:path
 const catalog=typeof siteData==='undefined'?[]:Object.values(siteData).flat()
 apply(document,page,current,catalog,query.get('id')||'')
}
window.MZContent.refresh=refresh
let clock
function loadPublished(data){
 version=data.version;current=data.content
 try{refresh()}finally{reveal()}
 clearInterval(clock)
 // انتهى وقت عرض والصفحة مفتوحة: تُرسم من جديد فورًا (السعر الأصلي، أو ما بقي من العرضين) بلا انتظار فحص الخادم
 clock=setInterval(()=>{if(tick(document)&&typeof window.renderCurrentPage==='function')window.renderCurrentPage()},1000)
}
try{
 const cached=JSON.parse(localStorage.getItem('mz.public.studio')||'null')
 if(cached&&cached.version&&cached.content)loadPublished(cached)
}catch(e){current=undefined;version=undefined}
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
  try{localStorage.setItem('mz.public.studio',JSON.stringify(s.data()))}catch(e){}
  // نسخة جديدة والصفحة مفتوحة عند الزبون: تتبدل في مكانها (كانت تعيد تحميل الصفحة كلها)
  loadPublished(s.data())
 },reveal)
 return true
}
if(!wire()){
 // Firebase ما جهزش بعد (أو ما تحمّلش: بلا نت). نحاول لين 30 ثانية، وبعدها نظهر الصفحة كيف ما هي
 let tries=0
 const wait=setInterval(()=>{if(wire()||++tries>=120){clearInterval(wait);if(!wired)reveal()}},250)
 document.addEventListener('DOMContentLoaded',()=>{if(wire())clearInterval(wait)})
}
})()
