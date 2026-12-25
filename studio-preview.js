(() => {
'use strict'
// معاينة الموقع داخل الاستوديو: ترسم الصفحة كما يراها الزبون بالضبط (نفس studio-render.js ونفس أنماط الموقع)،
// وتعرف ما الذي ضغط عليه المدير: نص أو صورة أو منتج أو قسم… فيفتح الاستوديو نموذج تعديله.
const C=window.MZContent
const P={page:'index',id:'',doc:null,device:'phone'}
let frame,stage,hooks,marks=null,over=null
const SIZE={phone:[390,844],desktop:[1280,800]}
const CSS=`html{overflow:auto!important;scrollbar-width:none}
body{visibility:visible!important;opacity:1!important;-webkit-user-select:none;user-select:none}
*,*::before,*::after{animation-duration:.001s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important}
a,button,input,select,img,p,h1,h2,h3,h4,span,label,[data-group],[data-item]{cursor:pointer!important}
.disabled-card,.mz-btn-off,button[disabled]{pointer-events:auto!important}
#pwa-install-container{display:flex!important}
[data-st-over]{outline:2px dashed #35d39a!important;outline-offset:3px!important}
[data-st-on]{outline:3px solid #35d39a!important;outline-offset:4px!important}`

const template=page=>MZTemplates[page]?page:C.isSec(page)?'section':'index'
const DETAIL=['server-details','app-details','vip-details','section-details']
P.isWindow=page=>!!(MZTemplates[page]&&MZTemplates[page].window)
P.isDetail=page=>DETAIL.includes(page)

/** يرسم صفحة كاملة في أي مستند (المعاينة نفسها، أو مستند مخفي للحساب). */
function draw(doc,page,id,{content,products,cards}){
 doc.__mzUndo=[]
 doc.body.innerHTML=MZTemplates[template(page)].markup
 doc.title=MZTemplates[template(page)].title
 installButton(doc)
 C.fill(doc,page,products,id,cards)
 sample(doc,page,products)
 C.apply(doc,page,content,products,id)
}
// زر التنزيل في الشريط العلوي: مكتوب في الرئيسية، ويضيفه ui.js في بقية الصفحات، ونصه حسب جهاز الزائر
function installButton(doc){
 const login=doc.getElementById('headerLoginBtn'),host=login&&login.closest('header .contact-header')
 if(!host)return
 let box=doc.getElementById('pwa-install-container')
 if(!box){
  const t=doc.createElement('template')
  t.innerHTML=MZTemplates.index.markup
  const from=t.content.querySelector('#pwa-install-container')
  if(!from)return
  box=doc.importNode(from,true)
  host.insertBefore(box,login);host.closest('.header-flex').classList.add('mz-hdr-has-install')
 }
 const pc=P.device==='desktop',icon=box.querySelector('#pwa-install-btn i'),text=box.querySelector('#pwa-install-btn span')
 if(icon)icon.className='fab '+(pc?'fa-windows':'fa-android')
 if(text)text.textContent=pc?'تنزيل البرنامج':'تنزيل التطبيق'
}
// نافذة إتمام الطلب يملؤها ui.js وقت الشراء: نضع فيها مثالًا حتى يرى المدير شكلها ونصوصها
const METHODS=[['photo/lib_mad-icon.png','تحويل رصيد أو كروت (ليبيانا / المدار)'],['photo/sadad-icon.png','خدمة سداد'],['photo/onepay-icon.png','وان باي (OnePay)'],['photo/lypay-icon.png','لي باي (LYPay)'],['photo/usdt-icon.png','الدفع بواسطة USDT']]
function sample(doc,page,products){
 if(page!=='w-checkout')return
 const p=products.find(x=>x.category==='iptv'&&(x.plans||[]).length)||products[0],put=(id,t)=>{const e=doc.getElementById(id);if(e)e.textContent=t}
 if(p){put('modalProductName',p.name);const x=(p.plans||[])[0];if(x)put('modalProductDuration',(window.mzDur?mzDur(x.duration):x.duration)+' — '+x.price)}
 put('checkoutUserName','اسم الزبون');put('checkoutUserPhone','0912345678')
 const box=doc.getElementById('paymentMethodWrapper')
 if(!box)return
 box.innerHTML='<div class="custom-select-trigger"><div style="display:flex;align-items:center;flex:1"><span>اختر طريقة الدفع من القائمة...</span></div></div><div class="custom-select-options" style="display:block;position:static;max-height:none"></div>'
 for(const [src,text] of METHODS){
  const o=doc.createElement('div'),img=doc.createElement('img');o.className='custom-select-option';img.className='payment-icon';img.src=src
  o.append(img,' '+text);box.lastChild.append(o)
 }
}
P.render=()=>{
 if(!P.doc)return
 const root=P.doc.scrollingElement||P.doc.documentElement,y=root.scrollTop
 over=null
 draw(P.doc,P.page,P.id,hooks.state())
 root.scrollTop=y
 paintMarks(false)
}
P.show=(page,id='')=>{
 const move=page!==P.page||id!==P.id
 P.page=page;P.id=P.isDetail(page)?id:''
 if(!P.doc)return
 if(move)(P.doc.scrollingElement||P.doc.documentElement).scrollTop=0
 P.render()
 if(move&&hooks.moved)hooks.moved()
}

// ===== التعليم على ما يُعدَّل الآن =====
/** يُظهر عنصرًا داخل المعاينة، ولا يحرّك صفحة الاستوديو نفسها. */
function bring(e,block){
 e.scrollIntoView({block})
 for(let p=frame.parentElement;p;p=p.parentElement){if(p.scrollTop)p.scrollTop=0;if(p.scrollLeft)p.scrollLeft=0}
}
/** find: دالة تعطي العناصر المطلوب تعليمها في المستند، أو null. */
P.mark=(find,scroll=true)=>{marks=find;paintMarks(scroll)}
/** يُظهر في المعاينة الجزء الذي يعدّله المدير الآن (بلا تعليم). */
P.look=sel=>{
 const e=P.doc&&sel?P.doc.querySelector(sel):null
 if(!e)return
 const r=e.getBoundingClientRect(),room=P.doc.defaultView.innerHeight
 if(r.top<50||r.top>room*.7)bring(e,r.height>room*.7?'start':'center')
}
/** بعد كل تعديل: إن خرج الشيء المعدَّل من الشاشة تعود إليه المعاينة. */
P.follow=()=>{
 const e=P.doc&&P.doc.querySelector('[data-st-on]')
 if(!e)return
 const r=e.getBoundingClientRect(),room=P.doc.defaultView.innerHeight
 if(r.top<8||r.bottom>room-8)bring(e,r.height>room*.9?'start':'center')
}
function paintMarks(scroll){
 if(!P.doc)return 0
 P.doc.querySelectorAll('[data-st-on]').forEach(e=>e.removeAttribute('data-st-on'))
 const list=marks?marks(P.doc).filter(Boolean):[]
 for(const e of list)e.setAttribute('data-st-on','')
 if(scroll&&list[0]&&list[0].scrollIntoView)bring(list[0],'center')
 return list.length
}
/** كل مكان يظهر فيه نص معيّن (بأصله) في مستند: عناصره. */
P.textPlaces=(doc,o)=>{
 const dict=C.dictionaryOf({texts:[{o,t:o}]}),out=[],walk=doc.createTreeWalker(doc.body,5)
 while(walk.nextNode()){
  const n=walk.currentNode
  if(n.nodeType===3){
   const raw=n.__mzo?n.__mzo.orig:n.data
   if(!n.__mzx&&C.findText(dict,raw)&&!n.parentNode.closest(C.OWN_TEXT))out.push(n.parentNode)
   else if(n.__mzl&&C.norm(n.__mzl.parts[0])===C.norm(o))out.push(n.parentNode)
  }else for(const a of ['placeholder','title','aria-label']){
   const was=n.__mza&&n.__mza[a],v=was?was.orig:n.getAttribute(a)
   if(v&&a==='placeholder'&&C.findText(dict,v))out.push(n)
  }
 }
 return out
}

// ===== الضغط: ما الذي يريد المدير تعديله؟ =====
const HOME={iptv:'iptv',smart:'smart',vip:'vip',devices:'devices','web-player':'player'}
const quiet=t=>C.norm(t).length>0
function textNodeAt(e,el){
 const doc=P.doc,r=doc.caretRangeFromPoint?doc.caretRangeFromPoint(e.clientX,e.clientY):null
 let n=r&&r.startContainer
 if(n&&n.nodeType===3&&quiet(n.data)&&el.contains(n))return n
 const walk=doc.createTreeWalker(el,4)
 while(walk.nextNode())if(quiet(walk.currentNode.data)&&walk.currentNode.parentNode.offsetParent!==null)return walk.currentNode
 return null
}
const originOf=n=>{
 while(n&&n.__mzx)n=n.previousSibling // سطر إضافي من نص متعدد الأسطر: أصله هو السطر الأول
 return n
}
const rawOf=n=>n.__mzo?n.__mzo.orig:n.data
function hit(e){
 const el=e.target&&e.target.nodeType===1?e.target:e.target&&e.target.parentElement
 if(!el||!el.closest)return null
 const at=s=>el.closest(s)
 let x
 if((x=at('[data-block]')))return {kind:'block',id:x.dataset.block,el:x,label:'إضافتك'}
 if((x=at('a.product-card'))){const id=new URL(x.href,location.href).searchParams.get('id')||'';return {kind:'product',id,el:x,label:'المنتج'}}
 if((x=at('.main-category-card'))){
  if(x.dataset.extra)return {kind:'section',id:x.dataset.extra,el:x,label:'القسم'}
  const k=Object.keys(HOME).find(c=>x.classList.contains(c))
  return k?{kind:'card',id:HOME[k],el:x,label:'القسم'}:null
 }
 if((x=at('.mz-device-group'))){
  const item=at('[data-item]')
  return {kind:'devices',group:x.dataset.group,item:item?item.dataset.item:'',el:item||x,label:item?'الجهاز':'الصنف'}
 }
 if(P.id){
  if((x=at('.mz-state-note')))return {kind:'product',id:P.id,part:'state',el:x,label:'حالة المنتج'}
  if((x=at('#detail-title-text,#server-title-text')))return {kind:'product',id:P.id,part:'name',el:x,label:'اسم المنتج'}
  if((x=at('#detail-logo,#detail-server-logo')))return {kind:'product',id:P.id,part:'logo',el:x,label:'صورة المنتج'}
  if((x=at('#server-description-text')))return {kind:'product',id:P.id,part:'description',el:x,label:'وصف المنتج'}
  if((x=at('.plan-card'))&&(!at('.buy-btn')||at('.mz-btn-off')))return {kind:'product',id:P.id,part:'plans',row:+x.dataset.plan||0,el:x,label:'الاشتراك والسعر'}
  const app=at('.app-card')
  if(app&&app.querySelector('.fa-apple')&&(x=at('.app-link-btn')))return {kind:'product',id:P.id,part:'ios',el:x,label:'روابط الآيفون'}
 }
 if(C.isSec(P.page)&&(x=at('#section-title-text,#section-title-img,#section-desc-text')))return {kind:'section',id:P.page,el:x,label:'القسم'}
 if((x=at('footer .social-icons a')))return {kind:'contact',el:x,label:'أرقام وروابط التواصل'}
 if((x=at('.mz-dist-item')))return {kind:'hint',el:x,label:'الموزعون',text:'أسماء الموزعين وصورهم تُدار من لوحة المدير، في قسم «موزّعونا».'}
 if(el.tagName==='IMG'){
  const src=C.srcKey(el.__mzi?el.__mzi.orig:el.getAttribute('src'))
  return src&&!/^data:/.test(src)?{kind:'image',id:src,el,label:'الصورة',width:Math.round(el.getBoundingClientRect().width)}:null
 }
 if(el.tagName==='INPUT'||el.tagName==='TEXTAREA'){
  const was=el.__mza&&el.__mza.placeholder,raw=was?was.orig:el.getAttribute('placeholder')
  return raw?{kind:'text',raw,parts:[raw],el,label:'النص الإرشادي داخل الخانة'}:null
 }
 const box=at('button,a,label,h1,h2,h3,h4,p,li,.custom-select-option,span,strong')||el
 const n=originOf(textNodeAt(e,box))
 if(!n)return null
 const host=n.parentNode,whole=host.closest('p,h1,h2,h3,h4,li,button,a,label')||host,parts=[]
 const walk=P.doc.createTreeWalker(whole,4)
 while(walk.nextNode()){const w=walk.currentNode;if(!w.__mzx&&quiet(rawOf(w))&&/[^\W\d_]|[\u0621-\u064A]/.test(rawOf(w)))parts.push(w.__mzl?w.__mzl.parts[0]||'':rawOf(w))}
 return {kind:'text',raw:n.__mzl?n.__mzl.parts[0]||rawOf(n):rawOf(n),legacy:n.__mzl||null,shown:n.data,parts,el:host,button:!!host.closest('button,a.back-btn,a.app-link-btn'),size:Math.round(parseFloat(P.doc.defaultView.getComputedStyle(host).fontSize))||16,label:'النص'}
}
function setOver(x){
 if(over&&(!x||over!==x.el))over.removeAttribute('data-st-over')
 over=x?x.el:null
 if(over)over.setAttribute('data-st-over','')
 hooks.hover(x)
}
function wire(doc){
 const stop=e=>{e.preventDefault();e.stopPropagation()}
 doc.addEventListener('mousedown',stop,true)
 doc.addEventListener('submit',stop,true)
 doc.addEventListener('dragstart',stop,true)
 doc.addEventListener('click',e=>{stop(e);const x=hit(e);if(x)hooks.pick(x)},true)
 let wait=0
 doc.addEventListener('mousemove',e=>{if(wait)return;wait=requestAnimationFrame(()=>{wait=0;setOver(hit(e))})})
 doc.addEventListener('mouseleave',()=>setOver(null))
 doc.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&/^[sس]$/i.test(e.key)){e.preventDefault();hooks.key&&hooks.key('save')}},true)
}

// ===== حجم الشاشة =====
P.fit=()=>{
 if(!stage)return
 const [w,h]=SIZE[P.device],room=stage.getBoundingClientRect(),small=room.width<620
 if(!room.width)return
 const pad=small?0:18,scale=Math.min(1,(room.width-pad*2)/w)
 const height=Math.min(P.device==='phone'&&!small?h:1e9,(room.height-pad*2)/scale)
 frame.style.width=w+'px';frame.style.height=Math.round(height)+'px'
 frame.style.transform='scale('+scale+')'
 const box=frame.parentNode;box.style.width=Math.round(w*scale)+'px';box.style.height=Math.round(height*scale)+'px'
}
P.setDevice=d=>{const other=d!==P.device;P.device=d;P.fit();if(other)P.render()}
P.start=async(options)=>{
 hooks=options;frame=options.frame;stage=options.stage
 const links=(window.MZStyles||['style.css','studio-blocks.css']).map(h=>'<link rel="stylesheet" href="'+h+'">').join('')
 await new Promise(ok=>{
  frame.onload=ok
  frame.srcdoc='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title></title>'+links+'<style>'+CSS+'</style></head><body></body></html>'
 })
 P.doc=frame.contentDocument
 wire(P.doc)
 new ResizeObserver(P.fit).observe(stage)
 P.fit()
}

// ===== حسابات في مستند مخفي =====
function hidden(page,id,state){
 const doc=document.implementation.createHTMLDocument('')
 draw(doc,page,id,state)
 return doc
}
const sampleId=(page,products)=>{const cat=Object.keys(C.details).find(k=>C.details[k]===page),p=products.find(x=>cat?x.category===cat:C.isSec(x.category));return p?p.id:''}
/** أماكن إضافة نص أو صورة في صفحة: [{at, label}] ‏(at=null: آخر الصفحة) */
P.spots=(page,state)=>{
 const {blocks,...content}=state.content,doc=hidden(page,P.isDetail(page)?sampleId(page,state.products):'',{...state,content})
 const name=e=>{
  const head=e.matches('h1,h2,h3,p,a')?e:e.querySelector('h2,h3,p')
  if(e.id==='homeCategoriesGrid')return 'أقسام الموقع'
  if(e.matches('.products-grid,[id$="-container"]')&&!head)return 'قائمة المنتجات'
  const t=C.norm(head?head.textContent:e.textContent)
  return t?'«'+(t.length>34?t.slice(0,33)+'…':t)+'»':'القسم التالي'
 }
 const main=doc.querySelector('main'),kids=main?[...main.children].filter(e=>!e.classList.contains('mz-state-note')&&!e.dataset.extra):[]
 return [{at:0,label:'أول الصفحة'},...kids.slice(0,-1).map((e,i)=>({at:i+1,label:'بعد '+name(e)})),{at:null,label:'آخر الصفحة'}]
}
/** نصوص عدّلها المدير بالاستوديو السابق (مربوطة بمكانها في الصفحة): أصلها ونصها الحالي. */
P.oldTexts=state=>{
 const out=[],map=state.content.elements||{},pages=new Set()
 for(const k of Object.keys(map))if(map[k]&&map[k].text!==undefined){const p=k.split('.')[0];pages.add(MZTemplates[p]?p:'index')}
 for(const page of pages){
  const doc=hidden(page,P.isDetail(page)?sampleId(page,state.products):'',state),walk=doc.createTreeWalker(doc.body,4)
  while(walk.nextNode()){const n=walk.currentNode;if(n.__mzl&&n.__mzl.parts.length&&!out.some(x=>x.key===n.__mzl.key))out.push({key:n.__mzl.key,parts:n.__mzl.parts,o:n.__mzl.parts[0],t:map[n.__mzl.key].text,page})}
 }
 return out
}
/** أول صفحة يظهر فيها نص معيّن: الصفحة المعروضة إن كان فيها، وإلا من القائمة. null = لا يظهر إلا أثناء الاستعمال. */
P.where=(o,pages,state)=>{
 if(P.doc&&P.textPlaces(P.doc,o).length)return [P.page,P.id]
 for(const page of [...new Set(pages)]){
  const id=P.isDetail(page)?sampleId(page,state.products):''
  if(P.textPlaces(hidden(page,id,state),o).length)return [page,id]
 }
 return null
}
P.fontOf=o=>{const e=P.doc&&P.textPlaces(P.doc,o)[0];return e?Math.round(parseFloat(P.doc.defaultView.getComputedStyle(e).fontSize)):0}
/** لون النص كما يظهر الآن (#rrggbb)، ليبدأ منه اختيار اللون. */
P.colorOf=o=>{
 const e=P.doc&&P.textPlaces(P.doc,o)[0],m=e?/^rgba?\((\d+), ?(\d+), ?(\d+)/.exec(P.doc.defaultView.getComputedStyle(e).color):null
 return m?'#'+m.slice(1).map(n=>(+n).toString(16).padStart(2,'0')).join(''):''
}
/** حجم شعارات الأقسام المستعمل الآن (نفس حساب الموقع). */
P.logoSize=state=>{
 let size=0
 const map=state.content.elements||{}
 for(const k of C.homeKeys(state.cards)){const own=map['index.card.'+(k==='player'?'web-player':k)+'.image']||{},n=parseFloat(own.pic||C.homeCard(state.cards,k).imageSize);if(n>size)size=n}
 for(const k of Object.keys(state.content.sections||{})){const n=parseFloat((map['index.card.'+k+'.image']||{}).pic);if(n>size)size=n}
 return Math.max(40,Math.min(160,Math.round(size)||90))
}
window.StudioPreview=P
})()
