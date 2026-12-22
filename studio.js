(async()=>{
'use strict'
const $=id=>document.getElementById(id), C=MZContent,S=StudioStore
const clone=structuredClone, uid=()=>crypto.randomUUID().replaceAll('-','')
const frame=$('canvas'),fields=$('fields'),panel=$('panel'),dialog=$('dialog')
const mobile=()=>matchMedia('(max-width:850px)').matches
let member=false,language='ar'
let d,page='index',pid='',mode='layers',tab='content',selected='',scope='',layers=[],preview=false,before=false,history=[],redo=[],timer,pending=false,clip,drag='',deviceOnly=false,toastTimer
function node(tag,text,cls,parent=fields){
 const e=document.createElement(tag)
 if(text!=null)e.textContent=text
 if(cls)e.className=cls
 if(parent)parent.append(e)
 return e
}
function btn(label,fn,parent=fields,cls=''){
 const e=node('button',label,cls,parent)
 e.onclick=async()=>{try{await fn()}catch(err){report(err)}}
 return e
}
const row=(p=fields)=>node('div','','row',p)
const note=(s,p=fields)=>node('small',s,'',p)
const title=(s,p=fields)=>node('h3',s,'',p)
function toast(s){$('toast').hidden=false;$('toast').textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4400)}
// أخطاء Firebase تجي بالإنجليزي («internal» لما دالة النشر مش منصّبة على السيرفر): نحولوها لكلام مفهوم
function friendly(err){
 const code=String(err&&err.code||'').replace(/^functions\//,''),msg=String(err&&err.message||'')
 if(code==='internal'||code==='not-found'||/^internal$/i.test(msg))return 'خدمة النشر مش شغالة على السيرفر. لازم تنصيب دوال الاستوديو (studioPublish و studioSchedule و studioSuggest) في Firebase، وبعدها عاود النشر. تعديلاتك محفوظة في المسودة.'
 if(code==='unavailable'||code==='deadline-exceeded'||/network|offline|failed to fetch/i.test(msg))return 'مافيش اتصال بالنت أو السيرفر بطيء. تعديلاتك محفوظة، عاود بعد شوية.'
 if(code==='permission-denied'||code==='unauthenticated')return 'الحساب هذا ما عندهش صلاحية الاستوديو. ادخل بحساب المدير العام.'
 if(code==='resource-exhausted')return 'وصلت حد الاستعمال المؤقت. عاود بعد دقايق.'
 return msg||'صار خطأ غير معروف'
}
function report(err){$('status').textContent='تعذّر إتمام العملية';const m=friendly(err);if(dialog.open)note(m,dialog);else toast(m)}
function options(el,items,value){
 el.replaceChildren()
 for(const [k,v] of Object.entries(items))el.add(new Option(v,k))
 el.value=value
}
function input(label,value,fn,type='text',parent=fields){
 const l=node('label',label,type==='checkbox'?'check':'',parent)
 const e=node(typeof type==='object'?'select':type==='area'?'textarea':'input',null,'',l)
 if(typeof type==='object')options(e,type,value??'')
 else {
  if(type!=='area')e.type=type
  if(type==='checkbox')e.checked=!!value
  else e.value=value??''
 }
 e.onchange=()=>{try{fn(type==='checkbox'?e.checked:e.value)}catch(err){report(err)}}
 return e
}
function modal(label){
 dialog.replaceChildren();title(label,dialog);dialog.showModal()
}
const active=()=>layers.find(x=>x.key===selected)
const products=(state=d)=>[
 ...S.catalog.map(p=>({...p,...state.products[p.id]})),
 ...Object.entries(state.products).filter(([id,p])=>p.created&&!S.catalog.some(x=>x.id===id)).map(([id,p])=>({...p,id}))
]
const pageNames=()=>({...C.pages,...Object.fromEntries(Object.entries(d.pages).map(([k,p])=>[k,p.title||C.pages[k]]))})
function go(key,id){
 if(!Object.hasOwn(pageNames(),key))return
 page=key;pid=id||'';selected='';scope='';before=false
 $('compare').textContent='مقارنة';$('tools').hidden=preview;$('publish').disabled=false;draw(true);if(!preview)show('layers',mobile())
}
function catalogPicker(){
 const list=products().filter(p=>C.details[p.category]===page)
 if(!list.some(x=>x.id===pid))pid=list[0]?.id||''
 $('product').hidden=!list.length
 options($('product'),Object.fromEntries(list.map(p=>[p.id,p.name])),pid)
 options($('page'),pageNames(),page)
}
function fit(){
 const box=$('viewport'),stage=box.parentElement
 const width=stage.clientWidth-(mobile()?8:38),height=stage.clientHeight-(mobile()?8:38)
 const w=C.sizes[$('device').value]||width
 const scale=Math.min(1,width/w)
 Object.assign(box.style,{width:Math.min(w,width)+'px',height:height+'px'})
 Object.assign(frame.style,{width:w+'px',height:Math.ceil(height/scale)+'px',transform:'scale('+scale+')'})
}
function draw(top=false){
 catalogPicker()
 const doc=frame.contentDocument,state=before?S.published:d
 const y=top?0:doc.documentElement.scrollTop
 doc.body.innerHTML=(MZTemplates[page]||MZTemplates.index).markup
 C.fill(doc,page,products(state),pid,S.cards)
 doc.documentElement.lang=language;doc.documentElement.dir=language==='en'?'ltr':'rtl'
 layers=C.apply(doc,page,state,products(state),pid,member,!preview&&!before)
 doc.body.classList.toggle('editing',!preview&&!before)
 for(const l of layers){
  if(l.config.lock)l.el.dataset.lock='1'
  if(!preview&&!before&&group(l))l.el.draggable=true
 }
 highlight()
 doc.documentElement.scrollTop=y
 $('undo').disabled=!history.length;$('redo').disabled=!redo.length
}
function highlight(){
 const doc=frame.contentDocument
 doc.querySelectorAll('.mz-selected').forEach(el=>el.classList.remove('mz-selected'))
 doc.getElementById('mzQuick')?.remove()
 const l=!preview&&!before?active():null
 if(l){l.el.classList.add('mz-selected');quickBar(doc,l)}
}
// شريط سريع فوق العنصر المختار (2026-12-22، طلب المالك: الاستوديو أسهل): اكتب، أكبر، أصغر، غيّر الصورة،
// نسخة، قبل/بعد، شيل. كل زر يمر من نفس دوال اللوحة (setProp/change/trash) فالتراجع والمسودة والنشر نفسهم.
function quickBar(doc,l){
 if(l.config.lock||page==='devices'&&parentLocked(selected))return
 const r=l.el.getBoundingClientRect()
 if(!r.width&&!r.height)return
 const b=d.blocks[selected],img=b?b.kind==='image':l.type==='صورة',text=!b&&['نص','زر'].includes(l.type)
 // أزرار الموقع اللي تخدم حاجة (دخول، شراء، تجربة…) ما نعطوش عليها نسخة ولا شيل من الشريط: نسختها تطلع زر ميت وشيلها يكسر البيع
 const functional=!b&&['زر','رابط'].includes(l.type)&&(l.el.tagName==='BUTTON'||!!l.el.id||l.el.hasAttribute('onclick')||!l.el.getAttribute('href'))
 const bar=doc.createElement('div');bar.id='mzQuick';bar.dir='rtl'
 bar.style.cssText='position:absolute;z-index:2147483000;display:flex;flex-wrap:wrap;gap:4px;padding:5px;max-width:96vw;background:#0f1720;border:1px solid #71ffcb;border-radius:11px;box-shadow:0 8px 24px #000a;font:700 13px Tahoma,Arial,sans-serif'
 const add=(label,tip,fn,danger)=>{
  const x=doc.createElement('button');x.type='button';x.textContent=label;x.title=tip
  x.style.cssText='background:'+(danger?'#5b1d22':'#1c2733')+';color:#fff;border:0;border-radius:8px;padding:7px 10px;cursor:pointer;font:inherit;white-space:nowrap'
  x.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();try{fn()}catch(err){report(err)}})
  bar.appendChild(x)
 }
 if(text)add('✎ اكتب','اكتب النص الجديد مكانه مباشرة',()=>editText(l))
 else if(!img)add('✎ تعديل','افتح خيارات هذا الجزء في اللوحة',()=>{panel.hidden=false;show('edit')})
 if(img){
  add('🖼 غيّر الصورة','اختار صورة من جهازك',()=>{
   // نحفظ العنصر قبل ما تفتح نافذة الصور: لو المالك اختار حاجة ثانية وهي تتحمّل، الصورة تمشي للعنصر الصح
   const key=selected,sc=scope,blk=b,pg=page
   pickImage(src=>blk?change(()=>{if(d.blocks[key])d.blocks[key].src=src}):writeProp(sc,key,'src',src,pg))
  })
  add('＋ أكبر','كبّر الصورة',()=>resizePic(l,1.15))
  add('－ أصغر','صغّر الصورة',()=>resizePic(l,1/1.15))
 }else if(text||(b&&['heading','paragraph','button','banner','ticker','list','faq'].includes(b.kind))){
  add('أ＋','كبّر الخط',()=>resizeFont(l,1.12))
  add('أ－','صغّر الخط',()=>resizeFont(l,1/1.12))
 }
 if(group(l)){add('↑ قبل','حرّكه لقدّام',()=>move(active(),-1));add('↓ بعد','حرّكه لورا',()=>move(active(),1))}
 if(functional){doc.body.appendChild(bar);return place(doc,bar,r)}
 add('⧉ نسخة','دير نسخة منه تحت الصفحة',duplicate)
 add('🗑 شيل','شيله من الموقع (ترجّعه بالتراجع ↶ أو من «كل العناصر»)',()=>{
  if(b)return trash(selected)
  setProp('hide',true);toast('انشال من الصفحة. ترجّعه بزر التراجع ↶ أو من «كل العناصر».')
 },true)
 doc.body.appendChild(bar);place(doc,bar,r)
}
function place(doc,bar,r){
 const W=doc.documentElement.clientWidth,sx=doc.documentElement.scrollLeft,sy=doc.documentElement.scrollTop
 const bw=bar.offsetWidth,bh=bar.offsetHeight
 const top=r.top-bh-8>=0?r.top-bh-8:r.bottom+8
 bar.style.top=Math.round(top+sy)+'px'
 bar.style.left=Math.round(Math.max(4,Math.min(r.right-bw,W-bw-4))+sx)+'px'
}
function editText(l){
 if(!l||l.config.lock||l.type!=='نص'&&l.type!=='زر')return
 const doc=frame.contentDocument
 doc.getElementById('mzQuick')?.remove()
 l.el.contentEditable='plaintext-only';l.el.focus()
 doc.getSelection().selectAllChildren(l.el)
 // المعاينة بالإنجليزي تكتب في خانة الإنجليزية، والعربي في النص العادي
 const sc=scope,sel=selected,pg=page,field=language==='en'?'en':'text'
 l.el.onblur=()=>{
  const text=l.el.innerText.trim()
  l.el.onblur=null;l.el.contentEditable='false'
  if(text)writeProp(sc,sel,field,text,pg);else draw()
 }
}
// نفس setProp بس على عنصر محفوظ مسبقًا (للكتابة والصور اللي تكمل بعد ما يتبدل الاختيار)
function writeProp(sc,sel,key,value,pg){
 change(()=>{
  if(sc===sel&&sc.startsWith('global.')&&d.elements[pg+'.'+sc])delete d.elements[pg+'.'+sc][key]
  ;(d.elements[sc]??={})[key]=value
 })
}
// أكبر/أصغر يبدوا من المقاس الظاهر فعلًا على الشاشة (مش من رقم قديم محفوظ لمقاس جهاز ثاني)
function resizeFont(l,k){
 const b=d.blocks[selected],t=b&&l.el.querySelector('h2,h3,p,a,li,summary')||l.el
 const now=parseFloat(frame.contentWindow.getComputedStyle(t).fontSize)||16
 setProp('size',String(Math.max(8,Math.min(160,Math.round(now*k)))),true)
}
function resizePic(l,k){
 const b=d.blocks[selected]
 if(b){
  // صورة عنصر مضاف: الحجم يتحفظ في العنصر نفسه ويتطبق على الصورة اللي جوّاه
  const img=l.el.querySelector('img'),key=selected
  const now=Math.round((img||l.el).getBoundingClientRect().width)||80
  return change(()=>{if(d.blocks[key])d.blocks[key].pic=String(Math.max(12,Math.min(1600,Math.round(now*k))))})
 }
 // شعارات البطاقات الرئيسية بحجم واحد (طلب المالك 2026-12-22): أكبر/أصغر على أي شعار يغيّرهم كلهم معاً،
 // والبداية من الحجم الموحّد الظاهر (الشعار العريض يبان أعرض منه شوية حسب شكله)
 if(/^index\.card\.[\w-]+\.image$/.test(l.key)){
  const base=parseFloat(l.el.dataset.mzUnified)||Math.round(l.el.getBoundingClientRect().width)||80
  const v=String(Math.max(40,Math.min(160,Math.round(base*k))))
  const dev=deviceOnly&&$('device').value
  return change(()=>{
   for(const x of layers)if(/^index\.card\.[\w-]+\.image$/.test(x.key)){
    let rec=d.elements[x.key]??={}
    if(dev)rec=rec[dev]??={}
    rec.pic=v
   }
  },false)
 }
 const now=Math.round(l.el.getBoundingClientRect().width)||80
 setProp('pic',String(Math.max(12,Math.min(1600,Math.round(now*k)))),true)
}
function pickImage(fn){
 const f=document.createElement('input');f.type='file';f.accept='image/png,image/webp,image/jpeg'
 f.onchange=async()=>{try{const src=f.files[0]&&await StudioMedia.crop(f.files[0]);if(src)fn(src)}catch(e){report(e)}}
 f.click()
}
function select(key,scroll=false){
 const l=layers.find(l=>l.key===key)
 if(!l)return
 selected=key;scope=d.elements[l.local]?l.local:key;tab='content'
 highlight();show('edit')
 if(scroll)l.el.scrollIntoView({block:'center'})
}
function group(l){
 if(!l)return ''
 const parent=l.el.parentElement
 if(parent.id==='deviceCatalog')return 'device-groups'
 if(parent.classList.contains('mz-device-items'))return parent.parentElement.dataset.mz
 if(parent.tagName==='MAIN')return page
 if(parent.id==='homeCategoriesGrid')return page+'-cards'
 return ''
}
function move(from,to){
 if(page==='devices'&&deviceEntry(from.key))return reorderDevice(from.key,to)
 const list=layers.filter(l=>group(l)===group(from)).sort((a,b)=>a.el.compareDocumentPosition(b.el)&4?-1:1).map(l=>l.key)
 const i=list.indexOf(from.key),j=typeof to==='number'?i+to:list.indexOf(to)
 if(!group(from)||from.config.lock||j<0||j>=list.length||i===j)return
 list.splice(i,1);list.splice(j,0,from.key)
 change(()=>d.order[group(from)]=list)
}
async function save(){
 clearTimeout(timer)
 const v=JSON.stringify(d)
 $('status').textContent='حفظ المسودة…'
 await S.save(d)
 if(v===JSON.stringify(d)){pending=false;$('status').textContent=S.local?'✓ محفوظة على هذا المتصفح':'✓ حُفظت المسودة'}
}
function changed(){
 pending=true;$('status').textContent='تعديلات غير محفوظة'
 clearTimeout(timer);timer=setTimeout(()=>save().catch(report),650)
 draw()
}
function change(fn,refresh=true){
 const scroll=fields.scrollTop
 if(preview||before)return
 history.push(clone(d));if(history.length>45)history.shift();redo=[]
 fn();if(!pageNames()[page])page='index';changed()
 if(refresh&&!panel.hidden){show(mode);fields.scrollTop=scroll}
}
function back(from,to){if(!from.length||before||preview)return;to.push(d);d=from.pop();if(!pageNames()[page])page='index';changed();show(mode)}
function setProp(key,value,style=false){
 change(()=>{
  if(scope===selected&&scope.startsWith('global.')&&d.elements[page+'.'+scope])delete d.elements[page+'.'+scope][key]
  let rec=d.elements[scope]??={}
  if(style&&deviceOnly&&$('device').value)rec=rec[$('device').value]??={}
  if(value===''&&style)delete rec[key];else rec[key]=value
 },false)
}
// الأدوات الأساسية ظاهرة، والباقي تحت «المزيد» (طلب المالك: الاستوديو كان معقد)
const tools={edit:['✎','تعديل'],add:['＋','إضافة'],catalog:['◈','الأسعار'],media:['▧','الصور'],pages:['▤','الصفحات'],history:['↶','الإصدارات'],layers:['☷','كل العناصر'],theme:['◐','الألوان'],search:['⌕','بحث'],assistant:['✧','المساعد'],live:['⚡','التعديل المباشر']}
const moreTools=['layers','theme','search','assistant','live']
function show(name,hide=false){
 mode=name;panel.hidden=hide||preview||before
 for(const b of $('tools').children)b.classList.toggle('active',b.dataset.name===name)
 if(panel.hidden)return
 $('heading').textContent=tools[name][1]
 fields.replaceChildren()
 ;({layers:tree,edit:properties,add:library,theme:themes,pages:pagesPanel,catalog:catalogPanel,media:mediaPanel,history:versions,search,assistant,live:livePanel})[name]()
}
// Things the Studio doesn't cover are edited on the real page (old live editor), then it returns here.
function livePanel(){
 note('يعدّل بيانات المنظومة نفسها، وتوصل طول للمناديب والتقارير والتطبيق:')
 const list=node('ul','','live-list')
 for(const s of ['الاسم الحقيقي للمنتج (اللي يطلع في المبيعات والتقارير)','حذف المنتجات واسترجاعها، وترتيبها الحقيقي','روابط التطبيقات (أندرويد، آيفون، ويندوز) وأكواد Downloader','بطاقات الرئيسية: الاسم والصورة وحجم الشعار والإيقاف','ترتيب أزرار المدير العائمة'])node('li',s,'',list)
 note(S.local?'غير متاح في التجربة المحلية.':'تُحفظ مسودتك أولاً، وبعد ما تكمّل اضغط ✕ الأحمر وترجع للاستوديو.')
 const file=(Object.hasOwn(pageNames(),page)&&!page.startsWith('custom-')?page:'index')+'.html'
 const target=file+'?'+(pid&&/details$/.test(page)?'id='+encodeURIComponent(pid)+'&':'')+'mzedit=1'
 const b=btn('فتح التعديل المباشر لهذه الصفحة',async()=>{try{await save();pending=false;location.href=target}catch(e){report(e)}},fields,'primary full')
 b.disabled=S.local
}
function tree(){
 if(page==='devices')deviceToolbar()
 note('حدّد عنصرًا من القائمة. اسحب الأقسام والبطاقات لتغيير ترتيبها.')
 const filter=input('بحث في الصفحة','',()=>{})
 const list=node('div')
 function update(){
  list.replaceChildren()
  for(const l of [...layers].sort((a,b)=>a.el.compareDocumentPosition(b.el)&4?-1:1)){
   if(!(l.label+l.type).includes(filter.value))continue
   const e=btn((l.config.lock?'🔒 ':l.config.hide?'◌ ':group(l)?'⠿ ':'  ')+l.label,()=>select(l.key,true),list,'layer')
   note(l.type,e)
   e.draggable=!!group(l)
   e.ondragstart=()=>drag=l.key;e.ondragover=ev=>ev.preventDefault()
   e.ondrop=()=>{const from=layers.find(x=>x.key===drag);if(from)move(from,l.key)}
  }
 }
 filter.oninput=update;update()
}
const styleFields=[
 ['color','لون النص','color'],['background','الخلفية','color'],['font','الخط',{'':'تلقائي',Tahoma:'Tahoma',Arial:'Arial',Tajawal:'Tajawal',Georgia:'Georgia',Cairo:'Cairo'}],
 ['size','حجم الخط بالبكسل','number'],['weight','السماكة',{'':'تلقائي',400:'عادي',600:'متوسط',800:'عريض'}],
 ['align','المحاذاة',{'':'تلقائي',right:'يمين',center:'وسط',left:'يسار'}],['direction','الاتجاه',{'':'تلقائي',rtl:'عربي',ltr:'إنجليزي'}],
 ['line','تباعد الأسطر','number'],['opacity','الشفافية من 0 إلى 1','number'],['border','لون الإطار','color'],['thick','سمك الإطار','number'],
 ['radius','استدارة الحواف','number'],['shadow','الظل',{'':'افتراضي',none:'بدون','0 8px 28px #0005':'ناعم','0 0 20px #76f3b866':'توهج'}],
 ['animation','الظهور',{'':'افتراضي',none:'ثابت','mzRise .5s ease':'صعود'}]]
const layoutFields=[['width','العرض ٪','number'],['height','الارتفاع px','number'],['gap','التباعد','number'],['pad','المسافة الداخلية','number'],['space','الهامش العمودي','number'],['cols','الأعمدة 1–12','number'],['fit','عرض الصورة',{'':'تلقائي',contain:'احتواء',cover:'تغطية'}],['position','موضع الصورة',{'':'تلقائي',center:'الوسط',top:'أعلى',bottom:'أسفل'}],['rotate','الدوران بالدرجات','number'],['hide','إخفاء','checkbox']]
function styleInputs(rec,arr,fn){
 for(const [k,label,t] of arr){
  const e=input(label,rec[k],v=>fn(k,v),t)
  if(t==='number'){e.step='any';if(k!=='rotate')e.min=0;if(k==='opacity')e.max=1}
 }
}
function properties(){
 const l=active()
 if(!l){
  title('كيف تعدّل؟')
  note('اضغط على أي حاجة في الصفحة (كلام، صورة، بطاقة، زر). يطلعلك فوقها شريط صغير:')
  const list=node('ul','','live-list')
  for(const s of ['✎ اكتب: تكتب الكلام الجديد مكانه','أ＋ / أ－: تكبّر أو تصغّر الخط','🖼 غيّر الصورة، و＋ أكبر / － أصغر للصور','⧉ نسخة، و↑ قبل / ↓ بعد للترتيب','🗑 شيل: يشيله من الموقع (والتراجع ↶ يرجّعه)','＋ إضافة: تزيد عنوان، صورة، زر، بانر، أسعار…','لما تكمّل اضغط «نشر للزبائن» فوق'])node('li',s,'',list)
  return
 }
 if(page==='devices'&&parentLocked(selected)){
  note('هذا العنصر داخل صنف مقفل. أزل قفل الصنف أولًا.')
  btn('فتح خصائص الصنف',()=>select(deviceEntry().group.id,true))
  return
 }
 const b=d.blocks[selected]
 note(l.type+'  /  '+l.label)
 if(l.local!==l.key)input('نطاق التعديل',scope,v=>{scope=v;show('edit')},{[l.key]:'جميع الصفحات',[l.local]:'هذه الصفحة فقط'})
 const cfg=scope===l.local?l.config:d.elements[scope]||{}
 input('قفل العنصر',cfg.lock,v=>{setProp('lock',v);show('edit')},'checkbox')
 if(cfg.lock)return
 const r=row()
 for(const [k,v] of Object.entries({content:'المحتوى',design:'التصميم',layout:'التخطيط',advanced:'متقدم'}))btn(v,()=>{tab=k;show('edit')},r,tab===k?'active':'')
 if(tab==='content'){
  const attr=(k,label,val,type)=>input(label,val,v=>setProp(k,v),type)
  if(page==='devices'&&deviceEntry())deviceFields(deviceEntry())
  else if(b)blockFields(b)
  else if(l.pid)productFields(l.pid)
  else {
   if(['نص','زر'].includes(l.type)){
    attr('text','النص المعروض',cfg.text??l.el.textContent.trim(),'area')
    attr('en','الإنجليزية',cfg.en)
   }
   if(l.type==='صورة'){
    attr('src','رابط الصورة',cfg.src?.startsWith('data:')?'':cfg.src||l.el.getAttribute('src'))
    attr('alt','النص البديل',cfg.alt??l.el.alt)
    upload(src=>{setProp('src',src);show('edit')})
    btn('مكتبة الصور',()=>show('media'))
   }
   if(l.el.tagName==='A'&&!l.el.id)linkField(cfg.href||l.el.getAttribute('href'),v=>setProp('href',v))
   if(l.type==='بطاقة'){
    input('إيقاف البطاقة مؤقتًا',cfg.disabled,v=>setProp('disabled',v),'checkbox')
    input('سبب الإيقاف',cfg.reason,v=>setProp('reason',v))
   }
   if(l.type==='قسم')note('لتعديل الشبكة أو المسافات افتح التخطيط، أو اختر نصًا داخل القسم.')
  }
 }else if(tab==='advanced'){
  for(const [k,label,type] of [['audience','الجمهور',{'':'الجميع',members:'مسجّلون',guests:'زوار'}],['lang','اللغة',{'':'الكل',ar:'العربية',en:'الإنجليزية'}],['platform','المنصة',{'':'الكل',android:'Android',ios:'iOS',windows:'Windows'}],['start','بداية الظهور','datetime-local'],['end','نهاية الظهور','datetime-local']])
   input(label,cfg[k],v=>setProp(k,v),type)
  note('شروط الظهور تخص العرض فقط. راجع النتيجة في المعاينة.')
 }else{
  const device=$('device').value
  if(device)input('تخصيص لهذا المقاس فقط',deviceOnly,v=>{deviceOnly=v;show('edit')},'checkbox')
  styleInputs(device&&deviceOnly?cfg[device]||{}:cfg,tab==='design'?styleFields:layoutFields,(k,v)=>setProp(k,v,true))
 }
 title('إجراءات العنصر')
 if(group(l)){
  const r=row();btn('↑ للأعلى',()=>move(active(),-1),r);btn('↓ للأسفل',()=>move(active(),1),r)
 }
 const actions=row()
 if(l.pid){
  const key='product.'+l.pid
  btn(d.elements[key]?.hide?'إظهار في القائمة':'إخفاء من القائمة',()=>change(()=>{const x=d.elements[key]??={};x.hide=!x.hide}),actions)
 }
 btn(cfg.hide?'إظهار':'إخفاء',()=>{setProp('hide',!cfg.hide);show('edit')},actions)
 btn('تكرار',duplicate,actions)
 btn('نسخ النمط',()=>{clip=Object.fromEntries([...styleFields,...layoutFields].filter(([k])=>cfg[k]!=null).map(([k])=>[k,cfg[k]]));toast('نُسخ النمط')},actions)
 btn('لصق النمط',()=>clip&&change(()=>Object.assign(d.elements[scope]??={},clip)),actions)
 btn('إعادة الضبط',()=>change(()=>delete d.elements[scope]),actions)
 if(page==='devices'&&deviceEntry())btn('حذف',()=>removeDevice(deviceEntry()),fields,'danger full')
 if(b)btn('نقل إلى السلة',()=>trash(selected),fields,'danger full')
}
function linkField(url,fn){
 const e=input('الوجهة',url,fn)
 const list={'':'اختيار وجهة',...Object.fromEntries(Object.entries(pageNames()).filter(([k])=>!k.includes('details')).map(([k,v])=>[k.startsWith('custom-')?'index.html?studioPage='+k:k+'.html',v])),'player.html':'المشغل','https://wa.me/':'واتساب','tel:':'اتصال'}
 input('روابط سريعة','',v=>{if(v){e.value=v;fn(v)}},list)
}
function upload(fn){
 const file=input('رفع صورة من الجهاز','',()=>{},'file')
 file.accept='image/png,image/webp,image/jpeg'
 file.onchange=async()=>{
  try{
   const src=await StudioMedia.crop(file.files[0]);file.value=''
   if(src)fn(src)
  }catch(e){report(e)}
 }
}

const kinds={video:'فيديو',ticker:'شريط إعلان',tabs:'تبويبات',comparison:'مقارنة باقات',heading:'عنوان',paragraph:'فقرة',banner:'بانر إعلاني',image:'صورة',button:'زر',countdown:'عد تنازلي',product:'بطاقة وأسعار',faq:'سؤال وجواب',list:'قائمة',gallery:'معرض صور',slider:'صور قابلة للسحب',columns:'أعمدة',popup:'إعلان منبثق',line:'فاصل',spacer:'مسافة'}
function addBlock(kind,values={},style={}){
 const key='block.'+uid()
 const def={page,kind,text:['line','spacer','image'].includes(kind)?'':kinds[kind]}
 if(kind==='tabs'||kind==='comparison')def.body='الأولى | مميزات الباقة الأولى\nالثانية | مميزات الباقة الثانية'
 if(kind==='product')def.product=products()[0]?.id
 if(kind==='image')def.src='photo/logo.ico'
 if(kind==='banner')def.body='اكتب هنا تفاصيل العرض'
 if(kind==='columns')Object.assign(def,{body:'العمود الثاني',label:'التفاصيل',href:'iptv.html'})
 change(()=>{d.blocks[key]={...def,...values};d.elements[key]=clone(style)})
 select(key,true)
}
function library(){
 if(page==='devices')deviceToolbar()
 note('تضاف العناصر أسفل الصفحة. حرّكها من الطبقات أو من لوحة الخصائص.')
 const tiles=node('div','','tiles')
 for(const [kind,name] of Object.entries(kinds))btn('＋ '+name,()=>addBlock(kind),tiles)
}
function duplicate(){
 const l=active(),b=d.blocks[selected]
 if(!l||l.config.lock)return
 if(page==='devices'&&parentLocked(selected))return toast('الصنف مقفل')
 if(page==='devices'&&deviceEntry())return copyDevice(deviceEntry())
 if(b)addBlock(b.kind,{...b,shared:false,page},l.config)
 else if(l.pid)addBlock('product',{product:l.pid,text:'التفاصيل'})
 else if(l.type==='صورة')addBlock('image',{src:l.el.getAttribute('src')},l.config)
 else if(['نص','زر'].includes(l.type))addBlock(l.type==='زر'?'button':'heading',{text:l.el.textContent.trim(),href:l.el.getAttribute('href')||''},l.config)
 else toast('لنسخ قسم أضفه كعنصر مستقل أولاً')
}
function blockFields(b){
 const set=(k,v)=>change(()=>b[k]=v,false)
 if(!['line','spacer','slider','gallery'].includes(b.kind))input('النص',b.text,v=>set('text',v),'area')
 if(b.kind==='video'){
  input('رابط ملف الفيديو HTTPS',b.video,v=>set('video',v))
  note('يُعرض الفيديو على الموقع بعد النشر. لا تتصل التجربة المحلية بروابط الفيديو.')
 }
 if(['tabs','comparison'].includes(b.kind))input('كل سطر بصيغة العنوان | التفاصيل',b.body,v=>set('body',v),'area')
 if(['faq','banner','columns','popup','paragraph'].includes(b.kind))input('التفاصيل',b.body,v=>set('body',v),'area')
 if(['image','banner','columns','popup'].includes(b.kind)){
  input('رابط الصورة',b.src?.startsWith('data:')?'':b.src,v=>set('src',v))
  upload(src=>set('src',src));input('النص البديل',b.alt,v=>set('alt',v))
 }
 if(['slider','gallery'].includes(b.kind))input('رابط صورة في كل سطر',b.images,v=>set('images',v),'area')
 if(['button','banner','columns','image','popup'].includes(b.kind)){
  if(b.kind!=='button')input('عنوان الزر',b.label,v=>set('label',v))
  linkField(b.href,v=>set('href',v))
 }
 if(['slider','gallery'].includes(b.kind))upload(src=>{set('images',((b.images||'')+'\n'+src).trim());show('edit')})
 if(b.kind==='product')input('المنتج',b.product,v=>set('product',v),Object.fromEntries(products().map(p=>[p.id,p.name])))
 if(b.kind==='countdown')input('ينتهي في',b.until,v=>set('until',v),'datetime-local')
 input('عنصر مشترك في كل الصفحات',b.shared,v=>set('shared',v),'checkbox')
}
function trash(key){
 change(()=>{
  ;(d.trash??={})[key]={at:Date.now(),block:d.blocks[key],style:d.elements[key]||{}}
  delete d.blocks[key];delete d.elements[key]
 })
 show('layers')
}
function themes(){
 const tiles=node('div','','tiles')
 for(const [k,colors] of Object.entries(C.themes)){
  const e=btn(k,()=>change(()=>d.theme={...colors}),tiles)
  e.style.background=colors[0]||'#101820';e.style.color=colors[1]||'#7be2ae'
 }
 title('ألوان الموقع')
 ;['الخلفية','اللون البارز','البطاقات','النص','الأساسي','النص الثانوي','الحدود','التمييز'].forEach((label,i)=>{
  const defaults=['#0a0d12','#4caf50','#141820','#f0f0f0','#2e7d32','#9e9e9e','#1e2430','#ffb300']
  input(label,d.theme[i]||defaults[i],v=>change(()=>d.theme[i]=v,false),'color')
 })
 styleInputs(d.theme,[styleFields[2]],(k,v)=>change(()=>d.theme[k]=v,false))
 title('شكل البطاقات')
 styleInputs(d.theme.cards||{},styleFields.slice(11,14),(k,v)=>change(()=>(d.theme.cards??={})[k]=v,false))
 btn('حفظ القالب على هذا الجهاز',()=>{
  const name=prompt('اسم القالب');if(name){localStorage.setItem('mz.theme.'+name,JSON.stringify(d.theme));show(mode)}
 })
 for(const k of Object.keys(localStorage).filter(k=>k.startsWith('mz.theme.')))btn(k.slice(9),()=>change(()=>d.theme=JSON.parse(localStorage[k])))
}
function pagesPanel(){
 input('محاكاة الزيارة',member?'members':'guests',value=>{member=value==='members';draw()},{guests:'زائر',members:'مستخدم مسجل'})
 input('لغة المعاينة',language,value=>{language=value;draw()},{ar:'العربية',en:'English'})
 title('الصفحة الحالية')
 input('عنوان المتصفح',d.pages[page]?.title??MZTemplates[page]?.title,v=>change(()=>(d.pages[page]??={}).title=v,false))
 input('وصف الصفحة',d.pages[page]?.desc,v=>change(()=>(d.pages[page]??={}).desc=v,false),'area')
 if(page.startsWith('custom-')){
  input('إظهار بطاقة على الرئيسية',d.pages[page].menu,v=>change(()=>d.pages[page].menu=v),'checkbox')
  input('تعطيل الصفحة',d.pages[page].hide,v=>change(()=>d.pages[page].hide=v),'checkbox')
  note('index.html?studioPage='+page)
 }
 const create=copy=>{
  const name=prompt('اسم الصفحة');if(!name?.trim())return
  const k='custom-'+uid()
  change(()=>{
   d.pages[k]={title:name,menu:true}
   if(copy)for(const [id,b] of Object.entries(d.blocks))if(b.page===page&&!b.shared){
    const next='block.'+uid();d.blocks[next]={...b,page:k};d.elements[next]=clone(d.elements[id]||{})
   }
  });go(k);show('add')
 }
 const r=row();btn('＋ صفحة جديدة',()=>create(false),r);btn('نسخ العناصر المضافة',()=>create(true),r)
 for(const [k,n] of Object.entries(pageNames()))btn(n,()=>go(k),fields,'layer')
}
function mediaPanel(){
 const l=active()
 const use=src=>{
  if(!l||l.config.lock){toast('حدّد صورة أو بانر أولاً');return}
  if(page==='devices'&&parentLocked(selected))return toast('الصنف مقفل')
  if(page==='devices'&&deviceEntry())updateDevices(()=>deviceEntry().entry.src=src)
  else if(['slider','gallery'].includes(d.blocks[selected]?.kind))change(()=>{const b=d.blocks[selected];b.images=((b.images||'')+'\n'+src).trim()})
  else if(d.blocks[selected])change(()=>d.blocks[selected].src=src)
  else if(l.type==='صورة')setProp('src',src)
  else if(l.pid)patchProduct(l.pid,{logo:src})
  else return toast('اختر صورة من الصفحة أولاً')
  show('edit')
 }
 note('اختيار الصورة يستبدل صورة العنصر المحدد. تُضغط الصور المرفوعة محليًا.')
 upload(src=>{if(l)use(src);else show('media')})
 title('ملفات على هذا الجهاز')
 const folder=input('المجلد','',()=>refreshFiles(),{'':'جميع الصور',...Object.fromEntries(StudioMedia.folders.map(v=>[v,v]))})
 const files=node('div','','tiles')
 async function refreshFiles(){
  const items=await StudioMedia.list()
  files.replaceChildren()
  for(const item of items.filter(x=>!folder.value||x.folder===folder.value)){
   const card=node('div','','box',files)
   const b=btn('',()=>use(item.src),card)
   node('img',null,'',b).src=item.src;note(item.name,card)
   btn('حذف',async()=>{
    if([d,S.published,...S.jobs].some(x=>JSON.stringify(x).includes(item.src)))return toast('الصورة مستخدمة حاليًا')
    if(confirm('حذف الصورة من مكتبة الجهاز؟')){await StudioMedia.remove(item.id);await refreshFiles()}
   },card,'danger')
  }
 }
 refreshFiles().catch(report)
 title('صور الموقع')
 const tiles=node('div','','tiles')
 const images=new Set([...Object.values(d.elements),...Object.values(d.blocks)].map(e=>e.src).concat(products().map(p=>p.logo),['photo/logo.ico','photo/mizo-player-logo.webp','photo/mizo-cube.webp','photo/iptv-badge.webp','photo/smart-badge.webp','photo/devices-badge.webp','photo/vip-badge.webp']))
 for(const src of images)if(C.safe(src,true)){
  const b=btn('',()=>use(src),tiles);node('img',null,'',b).src=src;b.title=src.startsWith('data:')?'صورة مرفوعة':src
 }
}
function patchProduct(id,patch,refresh=false){
 change(()=>Object.assign(d.products[id]??={},patch),refresh)
}
function productFields(id){
 const p=products().find(p=>p.id===id)
 if(!p)return
 note('المعرّف الثابت · '+id+'  /  يبقى اسم التقارير دون تغيير')
 input('الاسم المعروض للعميل',p.name,v=>patchProduct(id,{name:v}))
 input('الشعار',p.logo?.startsWith('data:')?'':p.logo,v=>patchProduct(id,{logo:v}))
 upload(logo=>patchProduct(id,{logo}))
 input('الوصف',(p.description||'').replace(/<br\s*\/?>/gi,'\n'),v=>patchProduct(id,{description:v}),'area')
 title('خطط الاشتراك · د.ل')
 const update=(fn,refresh=true)=>{
  const plans=clone(products().find(p=>p.id===id).plans||[]);fn(plans);patchProduct(id,{plans},refresh)
 }
 ;(p.plans||[]).forEach((plan,i)=>{
  const box=node('div','','box')
  input('المدة',plan.duration,v=>update(a=>a[i].duration=v,false),'text',box)
  input('السعر الأساسي',plan.originalPrice||plan.price,v=>update(a=>{
   if(a[i].originalPrice)a[i].originalPrice=normalize(v)
   else a[i].price=normalize(v)
  },false),'text',box)
  input('سعر العرض، اتركه فارغًا لإلغائه',plan.originalPrice?plan.price:'',v=>update(a=>{
   if(v.trim()){
    a[i].originalPrice=a[i].originalPrice||a[i].price
    a[i].price=normalize(v)
   }else if(a[i].originalPrice){
    a[i].price=a[i].originalPrice;delete a[i].originalPrice
   }
  },false),'text',box)
  input('شارة الباقة',plan.badge||'',v=>update(a=>a[i].badge=v.slice(0,50),false),'text',box)
  const r=row(box)
  btn('↑',()=>i&&update(a=>a.splice(i-1,0,...a.splice(i,1))),r)
  btn('↓',()=>update(a=>a.splice(i+1,0,...a.splice(i,1))),r)
  btn('إزالة',()=>update(a=>a.splice(i,1)),r,'danger')
 })
 btn('＋ إضافة مدة',()=>update(a=>a.push({duration:'شهر',price:'0 د.ل'})))
 input('نسخ الخطط من','',v=>{if(v)patchProduct(id,{plans:clone(products().find(p=>p.id===v).plans)},true)},{'':'اختر المنتج',...Object.fromEntries(products().filter(p=>p.id!==id).map(p=>[p.id,p.name]))})
}
// نفس قاعدة المحرر القديم (ui.js normalizePrice): 1,250 = ألف ومية وخمسين (فاصل آلاف)، 12,5 = اتناش ونص.
// قبل كانت كل فاصلة تتحول لنقطة فـ 1,250 تولي 1.25 د.ل (مراجعة GPT 2026-12-22). أي شكل ملتبس يترفض.
function number(v){
 const t=String(v).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/\s*(د\s*\.?\s*ل\s*\.?|دينار(\s*ليبي)?|LYD)\s*$/i,'').trim().replace(/٫/g,'.').replace(/[٬،]/g,',')
 if(/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t))return Number(t.replace(/,/g,''))
 if(/^\d+,\d{1,2}$/.test(t))return Number(t.replace(',','.'))
 if(/^\d+(\.\d{1,2})?$/.test(t))return Number(t)
 return NaN
}
function normalize(v){const n=typeof v==='number'?v:number(v);return Number.isFinite(n)?Number(n.toFixed(2))+' د.ل':v}
// Device groups are page content, separate from subscription plans and accounting.
function deviceEntry(key=selected){
 const groups=C.deviceGroups(d)
 for(const group of groups){
  if(group.id===key)return {entry:group,list:groups,groups}
  const entry=group.items.find(x=>x.id===key)
  if(entry)return {entry,group,list:group.items,groups}
 }
}
function lockedGroup(group){return !!group&&!!d.elements[group.id]?.lock}
function lockedChild(group){return group.items.some(x=>d.elements[x.id]?.lock)}
function parentLocked(key){return lockedGroup(deviceEntry(key)?.group)}
function updateDevices(fn,refresh=true){
 const groups=C.deviceGroups(d)
 change(()=>{
  ;(d.pages.devices??={}).catalog=groups
  fn(groups)
 },refresh)
}
const typeChoices=Object.fromEntries(Object.entries(C.catalogTypes).map(([k,t])=>[k,t.label]))
function createDevice(parent){
 const groups=C.deviceGroups(d)
 const editable=groups.filter(g=>!lockedGroup(g))
 if(parent&&!editable.length)return toast('أزل قفل الصنف أولًا')
 if(parent&&!editable.some(g=>g.id===parent))return toast('هذا الصنف مقفل')
 const isItem=!!parent
 const typeFor=id=>C.catalogType(groups.find(g=>g.id===id))
 modal(isItem?'إضافة '+typeFor(parent).noun:'إضافة صنف')
 const selector=isItem?input('الصنف',parent,updateType,Object.fromEntries(editable.map(g=>[g.id,g.name])) ,dialog):null
 const kind=isItem?null:input('نوع الصنف',d.pages.devices?.defaultKind||'device',()=>{},typeChoices,dialog)
 const name=input(isItem?'اسم ال'+typeFor(parent).noun:'اسم الصنف','',()=>{},'text',dialog)
 const period=isItem?input('مدة الاشتراك','',()=>{},'text',dialog):null
 const price=isItem?input('السعر بالدينار','',()=>{},'text',dialog):null
 function updateType(id){
  const t=typeFor(id)
  dialog.querySelector('h3').textContent='إضافة '+t.noun
  name.parentElement.firstChild.nodeValue='اسم ال'+t.noun
  period.parentElement.hidden=t!==C.catalogTypes.subscription
 }
 if(isItem)updateType(parent)
 const submit=()=>{
  if(!name.value.trim())throw Error('اكتب الاسم أولًا')
  const amount=price?.value.trim()
  if(amount&&!validPrice(amount))throw Error('أدخل سعرًا موجبًا بأرقام فقط')
  const id='devices.'+(isItem?'item.':'group.')+uid()
  dialog.close()
  updateDevices(all=>{
   const value={id,name:name.value.trim()}
   if(isItem)all.find(g=>g.id===selector.value).items.push({...value,period:period.value.trim(),status:'ready',price:amount?String(number(amount)):''})
   else all.push({...value,kind:kind.value,items:[]})
  },false)
  select(id,true);fields.scrollTop=0
 }
 btn('إضافة إلى المسودة',submit,dialog,'primary')
 btn('إلغاء',()=>dialog.close(),dialog)
 name.focus()
}
function deviceToolbar(){
 const groups=C.deviceGroups(d)
 const bar=row();btn('＋ إضافة صنف',()=>createDevice(),bar,'primary')
 const editable=groups.find(g=>!lockedGroup(g))
 if(editable)btn('＋ إضافة عنصر',()=>createDevice(editable.id),bar)
 btn('تغيير اسم القسم ونوعه',()=>{
  modal('إعدادات القسم')
  const name=input('اسم القسم',d.elements['devices.part0']?.text||'الأجهزة الإلكترونية',()=>{},'text',dialog)
  const kind=input('النوع الافتراضي للأصناف الجديدة',d.pages.devices?.defaultKind||'device',()=>{},typeChoices,dialog)
  const all=input('تطبيق النوع على الأصناف الحالية أيضًا',false,()=>{},'checkbox',dialog)
  note('يمكنك الجمع بين أصناف مختلفة. تغيير النوع يحافظ على الأسماء والأسعار والصور.',dialog)
  btn('تطبيق',()=>{
   if(!name.value.trim())throw Error('أدخل اسم القسم')
   if(all.checked&&groups.some(g=>lockedGroup(g)||lockedChild(g)))throw Error('أزل قفل الأصناف أولًا')
   dialog.close()
   updateDevices(list=>{
    d.pages.devices.defaultKind=kind.value
    d.pages.devices.title=name.value.trim()
    for(const key of ['devices.part0','index.card.devices.title'])(d.elements[key]??={}).text=name.value.trim()
    if(all.checked)for(const group of list)group.kind=kind.value
   })
  },dialog,'primary')
  btn('إلغاء',()=>dialog.close(),dialog)
 },fields,'full')
}
function devicePanel(){
 deviceToolbar()
 note('اضغط على نوع الصنف لتغييره. يمكن أن تحتوي الصفحة على أجهزة ومنتجات واشتراكات معًا.')
 for(const g of C.deviceGroups(d)){
  const box=node('div','','box')
  btn(g.name+' · '+g.items.length,()=>select(g.id,true),box,'layer')
  for(const x of g.items)btn((d.elements[x.id]?.hide?'◌ ':'')+x.name,()=>select(x.id,true),box,'layer')
  btn('إضافة '+C.catalogType(g).noun+' لهذا الصنف',()=>createDevice(g.id),box).disabled=lockedGroup(g)
 }
}
function deviceFields(record){
 const {entry:x,group,groups}=record
 const type=C.catalogType(group||x)
 const set=(key,value,refresh=false)=>updateDevices(()=>x[key]=value,refresh)
 if(group)input('الصنف',group.id,v=>updateDevices(()=>{
  const destination=groups.find(g=>g.id===v)
  if(!destination||lockedGroup(destination)||destination===group)return
  group.items.splice(group.items.indexOf(x),1)
  destination.items.push(x)
 }),Object.fromEntries(groups.filter(g=>!lockedGroup(g)).map(g=>[g.id,g.name])))
 else {
  input('نوع الصنف',x.kind||'device',kind=>set('kind',kind,true),typeChoices).disabled=lockedChild(x)
  if(lockedChild(x))note('أزل قفل العناصر لتغيير نوع الصنف.')
  btn('＋ إضافة '+type.noun,()=>createDevice(x.id),fields,'primary full')
 }
 input(group?'اسم ال'+type.noun:'اسم الصنف',x.name,v=>set('name',v))
 if(group?.kind==='subscription')input('مدة الاشتراك',x.period,v=>set('period',v.trim())).placeholder='مثلاً شهر أو سنة'
 input(group?'المواصفات والوصف':'وصف الصنف',x.description,v=>set('description',v),'area')
 if(group){
  input('التوفر',x.status,v=>set('status',v),{ready:'متوفر',soon:'قريبًا',out:group.kind==='subscription'?'غير متاح':'نفدت الكمية'})
  input('السعر بالدينار',x.price,v=>set('price',validPrice(v)?String(number(v)):v.trim()))
  input('سعر العرض بالدينار',x.sale,v=>set('sale',validPrice(v)?String(number(v)):v.trim()))
  note('اترك السعر فارغًا لإخفائه. يظهر زر الطلب للعنصر المتوفر عند إدخال وجهة.')
 }else input('رسالة الصنف الفارغ',x.empty||type.empty,v=>set('empty',v))
 title('الصورة')
 input('رابط الصورة',x.src?.startsWith('data:')?'':x.src,v=>set('src',v.trim()))
 upload(src=>set('src',src,true))
 const r=row();btn('مكتبة الصور',()=>show('media'),r);btn('إزالة الصورة',()=>set('src','',true),r)
 title(group?'طلب ال'+type.noun:'رابط الصنف الاختياري')
 input('نص الزر',x.label??(group?(group.kind==='subscription'?'اشترك الآن':'اطلب الآن'):''),v=>set('label',v))
 linkField(x.href,v=>set('href',v.trim()))
}
function reorderDevice(key,to){
 const rec=deviceEntry(key)
 if(!rec||d.elements[key]?.lock||lockedGroup(rec.group))return
 const {entry,list}=rec,i=list.indexOf(entry)
 const j=typeof to==='number'?i+to:list.findIndex(x=>x.id===to)
 if(j<0||j>=list.length||i===j)return
 updateDevices(()=>list.splice(j,0,...list.splice(i,1)))
}
function copyDevice(record){
 const value=clone(record.entry)
 updateDevices(()=>{
  for(const x of [value,...(value.items||[])]){
   const old=x.id;x.id='devices.'+(x.items?'group.':'item.')+uid()
   if(d.elements[old])d.elements[x.id]=clone(d.elements[old])
  }
  value.name+=' (نسخة)'
  record.list.splice(record.list.indexOf(record.entry)+1,0,value)
 })
 select(value.id,true)
}
function removeDevice(record){
 const {entry,group,list}=record
 if(lockedGroup(group)||d.elements[entry.id]?.lock||entry.items?.some(x=>d.elements[x.id]?.lock))return toast('أزل القفل قبل الحذف')
 modal(group?'حذف ال'+C.catalogType(group).noun:'حذف الصنف')
 note('هل تريد حذف «'+entry.name+'»'+(entry.items?.length?' مع كل ما بداخله ('+entry.items.length+')':'')+'؟ يمكنك استرجاعه من الإصدارات.',dialog)
 btn('تأكيد الحذف',()=>{dialog.close();commitRemoval(record)},dialog,'danger')
 btn('إلغاء',()=>dialog.close(),dialog)
}
function commitRemoval(record){
 const {entry,group,list}=record
 updateDevices(()=>{
  const index=list.indexOf(entry),styles={}
  if(index<0)return
  for(const x of [entry,...(entry.items||[])]){
   if(d.elements[x.id]){styles[x.id]=d.elements[x.id];delete d.elements[x.id]}
  }
  ;(d.trash??={})[entry.id]={at:Date.now(),device:entry,parent:group?.id||'',index,styles}
  list.splice(index,1)
 },false)
 selected='';show('catalog')
}
function restoreDevice(key,v){
 if(deviceEntry(key)||v.device.items?.some(x=>deviceEntry(x.id)))return toast('العنصر أو أحد محتوياته موجود بالفعل')
 if(v.parent&&d.elements[v.parent]?.lock)return toast('أزل قفل الصنف أولًا')
 if(v.parent&&!deviceEntry(v.parent))return toast('استرجع الصنف أولًا')
 updateDevices(groups=>{
  const list=v.parent?groups.find(g=>g.id===v.parent).items:groups
  list.splice(v.index,0,v.device)
  Object.assign(d.elements,v.styles);delete d.trash[key]
 })
 go('devices');select(key,true)
}
function validPrice(value){
 if(!/^[0-9٠-٩]+([.,٫][0-9٠-٩]{1,2})?$/.test(String(value).trim()))return false
 const price=number(value)
 return Number.isFinite(price)&&price>0&&Math.abs(price*100-Math.round(price*100))<1e-7
}
function checkDevices(errors){
 const groups=d.pages.devices?.catalog||[]
 for(const group of groups)for(const x of [group,...group.items]){
  if(!x.name?.trim())errors.push('راجع أسماء العناصر والأصناف')
  if(x.src&&!C.safe(x.src,true))errors.push('صورة غير صالحة · '+x.name)
  if(x.href&&(!C.safe(x.href)||x.href==='https://wa.me/'))errors.push('وجهة غير صالحة · '+x.name)
  if(x.price&&!validPrice(x.price))errors.push('راجع سعر '+x.name)
  if(x.sale&&(!validPrice(x.sale)||!(number(x.sale)<number(x.price))))errors.push('يجب أن يكون سعر عرض '+x.name+' أقل من سعره الأساسي')
 }
}
function catalogPanel(){
 if(page==='devices')return devicePanel()
 btn('＋ إضافة منتج',()=>{
  modal('إضافة منتج')
  const category=input('القسم','iptv',()=>{},{iptv:'IPTV',smartApps:'سمارت',vip:'VIP'},dialog)
  const name=input('اسم المنتج','',()=>{},'text',dialog)
  btn('متابعة',()=>{
   if(!name.value.trim())throw Error('أدخل اسم المنتج')
   const id='studio_'+uid(),type=category.value
   change(()=>d.products[id]={name:name.value.trim(),category:type,created:true,logo:'photo/logo.ico',plans:[{price:'0 د.ل',duration:'شهر'}]})
   dialog.close();go(C.details[type],id);select('product.'+id+'.plans-container')
  },dialog,'primary');btn('إلغاء',()=>dialog.close(),dialog)
 },fields,'primary full')
 const target=input('التصنيف','',()=>render(),{'':'كل التصنيفات',iptv:'IPTV',smartApps:'سمارت',vip:'VIP'})
 const amount=input('نسبة التعديل ٪، استخدم السالب للخصم','',()=>{},'number')
 const period=input('المدة المطلوبة، اتركها فارغة للكل','',()=>{})
 const chosen=new Set()
 btn('مراجعة التعديل الجماعي',()=>{
  const changes={}
  for(const p of products().filter(p=>chosen.has(p.id))){
   const plans=(p.plans||[]).map(x=>!period.value||x.duration.includes(period.value)?{...x,price:normalize(number(x.price)*(1+Number(amount.value)/100))}:x)
   if(plans.some(x=>!Number.isFinite(number(x.price))||number(x.price)<0))throw Error('راجع قيمة التخفيض والأسعار')
   changes[p.id]={plans}
  }
  if(!chosen.size||!amount.value)return toast('حدّد منتجات ونسبة التعديل')
  modal('مراجعة الأسعار')
  for(const [id,c] of Object.entries(changes)){
   const p=products().find(p=>p.id===id)
   title(p.name,dialog);c.plans.forEach((x,i)=>note(x.duration+' • '+p.plans[i].price+' ← '+x.price,dialog))
  }
  btn('تطبيق في المسودة',()=>{dialog.close();change(()=>{for(const [k,v] of Object.entries(changes))Object.assign(d.products[k]??={},v)})},dialog,'primary')
  btn('رجوع',()=>dialog.close(),dialog)
 })
 const list=node('div')
 function render(){
  list.replaceChildren();chosen.clear()
  for(const p of products().filter(p=>!target.value||p.category===target.value)){
   const r=row(list);input('',false,v=>v?chosen.add(p.id):chosen.delete(p.id),'checkbox',r)
   btn(p.name,()=>{go(C.details[p.category],p.id);select('product.'+p.id+'.plans-container')},r)
  }
 }
 render()
}
function restoreSnapshot(snapshot){
 const trash=clone(d.trash||{})
 d=clone(snapshot)
 const existing=new Set(C.deviceGroups(d).flatMap(g=>[g.id,...g.items.map(i=>i.id)]))
 d.trash={...d.trash,...trash}
 for(const key of Object.keys(d.trash))if(existing.has(key)||d.blocks[key])delete d.trash[key]
}
function versions(){
 note('استعادة نسخة تضعها في المسودة أولاً. العمليات المالية السابقة لا تتغير.')
 btn('استعادة آخر نشر',()=>{change(()=>restoreSnapshot(S.published));go('index')})
 btn('إعادة تصميم الصفحة للأصل',()=>{
  if(!confirm('إزالة تخصيصات الصفحة داخل المسودة؟ تبقى الهوية العامة والمنتجات كما هي.'))return
  change(()=>{
   for(const key of Object.keys(d.elements))if(key.startsWith(page+'.')){
    if(page==='devices'){
     const config=d.elements[key]
     if(config.lock||parentLocked(key))continue
     for(const [name] of [...styleFields,...layoutFields])if(name!=='hide')delete config[name]
     for(const size of Object.keys(C.sizes))if(config[size])config[size]={hide:!!config[size].hide}
    }else delete d.elements[key]
   }
   for(const [key,b] of Object.entries(d.blocks))if(!b.shared&&b.page===page){delete d.blocks[key];delete d.elements[key]}
   delete d.order[page];delete d.order[page+'-cards']
   // The devices page stores the catalogue itself alongside its page metadata.
   if(page!=='devices'&&!page.startsWith('custom-'))delete d.pages[page]
  })
 })
 if(S.local)btn('استعادة تصميم نقطة البداية',()=>{
  if(!confirm('بدء مسودة محلية من التصميم الأصلي؟ يمكنك التراجع.'))return
  change(()=>d=S.empty());go('index')
 },fields,'danger')
 btn('تصدير المسودة إلى ملف',()=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:'application/json'}));a.download='studio-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 })
 title('الجدول')
 for(const j of S.jobs)btn((j.base<S.version?'متعارض · ':'')+'إلغاء · '+new Date(j.due).toLocaleString('ar-LY'),async()=>{await S.cancel(j.id);show(mode)})
 title('الإصدارات')
 for(const v of S.history){
  const panel=node('div','','box')
  note('#'+v.version+' · '+new Date(v.at).toLocaleString('ar-LY'),panel)
  const r=row(panel)
  btn('النسخة كاملة',()=>{change(()=>restoreSnapshot(v.content));go('index')},r)
  btn('التصميم',()=>change(()=>d.theme=clone(v.content.theme)),r)
  if(selected)btn(page==='devices'&&deviceEntry()?'تنسيق العنصر':'العنصر',()=>change(()=>{
   for(const k of ['elements','blocks']){
    if(v.content[k][selected])d[k][selected]=clone(v.content[k][selected])
    else delete d[k][selected]
   }
  }),r)
  btn('الصفحة',()=>change(()=>{
   const old=v.content
   for(const k of new Set([...Object.keys(d.elements),...Object.keys(old.elements)])){
    if(!k.startsWith(page+'.')&&d.blocks[k]?.page!==page&&old.blocks[k]?.page!==page)continue
    for(const bucket of ['elements','blocks']){
     if(old[bucket][k])d[bucket][k]=clone(old[bucket][k])
     else delete d[bucket][k]
    }
   }
   for(const key of [page,page+'-cards']){
    if(old.order[key])d.order[key]=clone(old.order[key]);else delete d.order[key]
   }
   if(old.pages[page])d.pages[page]=clone(old.pages[page]);else delete d.pages[page]
   if(page==='devices'){
    const name='index.card.devices.title'
    if(old.elements[name])d.elements[name]=clone(old.elements[name]);else delete d.elements[name]
    for(const [key,item] of Object.entries(d.trash||{}))if(item.device&&deviceEntry(key))delete d.trash[key]
   }
  }),r)
 }
 title('سلة العناصر')
 for(const [k,v] of Object.entries(d.trash||{}))if(v.device)btn('استرجاع '+v.device.name,()=>restoreDevice(k,v),fields,'layer');else btn('استرجاع '+v.block.text,()=>change(()=>{d.blocks[k]=v.block;d.elements[k]=v.style;delete d.trash[k]}),fields,'layer')
}
function search(){
 const q=input('بحث في صفحات الموقع','',()=>{})
 const replacement=input('البديل','',()=>{})
 const list=node('div')
 q.oninput=()=>{
  list.replaceChildren()
  if(!q.value.trim())return
  const matches=new Map()
  for(const k of Object.keys(pageNames())){
   const doc=document.implementation.createHTMLDocument()
   doc.body.innerHTML=(MZTemplates[k]||MZTemplates.index).markup
   for(const l of C.apply(doc,k,d,products()))if(['نص','زر','عنصر'].includes(l.type)&&l.el.textContent.includes(q.value)){
    const key=d.elements[l.local]?l.local:l.key
    matches.set(key,l)
    btn(pageNames()[k]+' · '+l.el.textContent.slice(0,55),()=>{go(k);select(l.key,true)},list,'layer')
   }
  }
  if(matches.size)btn('استبدال في '+matches.size+' عنصرًا',()=>{
   if(!confirm('تطبيق الاستبدال في المسودة؟'))return
   change(()=>{for(const [key,l] of matches)if(!l.config.lock){
    const b=d.blocks[key]
    if(b){for(const field of ['text','body'])if(b[field])b[field]=b[field].replaceAll(q.value,replacement.value)}
    else (d.elements[key]??={}).text=l.el.textContent.trim().replaceAll(q.value,replacement.value)
   }})
  },list,'primary')
 }
}
function assistant(){
 note(S.local?'أوامر محلية جاهزة بدون إرسال نصوص للخارج. جرّب «ذهبي» أو «أضف بانر رمضان».':'يقترح المساعد نصًا لعنصر جديد. راجع اقتراحه قبل إضافته.')
 const q=input('ما الذي تريد تغييره؟','',()=>{},'area')
 btn('تجهيز اقتراح',async()=>{
  const text=q.value.trim();if(!text)return
  const theme=Object.keys(C.themes).find(t=>text.includes(t))
  if(theme)btn('تطبيق قالب '+theme,()=>change(()=>d.theme={...C.themes[theme]}))
  const result=S.local?text.replace(/^(أضف|اضف)?\s*(بانر|عنوان)\s*/,''):await S.ai(text)
  const edit=input('اقتراح قابل للتعديل',result,()=>{},'area')
  btn('إضافة إلى المسودة',()=>addBlock(text.includes('بانر')?'banner':'heading',{text:edit.value}))
 })
}

function validate(){
 const errors=[]
 checkDevices(errors)
 for(const [key,x] of [...Object.entries(d.elements),...Object.entries(d.blocks)]){
  if(x.kind==='video'&&(!C.safe(x.video)||!x.video.startsWith('https://')))errors.push('راجع رابط الفيديو')
  if(x.kind==='product'&&!products().some(p=>p.id===x.product))errors.push('حدّد منتج البطاقة')
  if(x.href&&!C.safe(x.href))errors.push('وجهة غير صالحة '+key)
  if(x.kind==='button'&&!x.href)errors.push('زر بلا وجهة')
  if(x.src&&!C.safe(x.src,true))errors.push('صورة غير صالحة '+key)
  if(x.start&&x.end&&x.start>=x.end)errors.push('راجع فترة الظهور')
  if(x.kind==='countdown'&&!x.until)errors.push('حدّد موعد انتهاء العد التنازلي')
 }
 for(const [id,p] of Object.entries(d.products)){
  if(p.name!==undefined&&!p.name.trim()||p.logo&&!C.safe(p.logo,true))errors.push('راجع بيانات '+id)
  if(p.created&&/[<>"'\\]/.test(p.name))errors.push('راجع أحرف اسم المنتج الجديد')
  if(p.plans?.some(x=>x.originalPrice&&!(number(x.price)<number(x.originalPrice))))errors.push('يجب أن يقل العرض عن السعر الأساسي')
  if(p.plans&&(!p.plans.length||p.plans.some(x=>!x.duration.trim()||/[<>"'\\]/.test(x.duration)||!Number.isFinite(number(x.price))||number(x.price)<=0)))errors.push('راجع أسعار '+id)
 }
 const {trash,...visible}=d
 if(new Blob([JSON.stringify(visible)]).size>780000)errors.push('تجاوز المحتوى حد النشر. قلّل حجم الصور.')
 return errors
}
function reviewCatalog(){
 const index=state=>{
  const map=new Map()
  for(const group of C.deviceGroups(state)){
   map.set(group.id,{entry:group})
   for(const item of group.items)map.set(item.id,{entry:item,group})
  }
  return map
 }
 const old=index(S.published),current=index(d)
 const money=x=>x.sale?x.sale+' د.ل (بدل '+x.price+')':x.price?x.price+' د.ل':'بلا سعر'
 const changes=[]
 for(const [id,{entry,group}] of old){
  if(!current.has(id)&&(!group||current.has(group.id))){
   const detail=entry.items?.length?' مع '+entry.items.length+' عناصر':''
   changes.push(['حذف '+entry.name+detail,'danger'])
  }
 }
 for(const [id,{entry:x,group}] of current){
  const previous=old.get(id),prior=previous?.entry
  if(!prior){
   changes.push([group?'إضافة '+x.name+' ضمن '+group.name+' · '+money(x):'صنف جديد · '+x.name+' ('+C.catalogType(x).label+')'])
   continue
  }
  const summary=[]
  if(x.name!==prior.name)summary.push('الاسم السابق «'+prior.name+'»')
  if(group){
   if(group.id!==previous.group?.id)summary.push('نقل إلى '+group.name)
   if(money(x)!==money(prior))summary.push('السعر من '+money(prior)+' إلى '+money(x))
   if(x.period!==prior.period)summary.push('المدة '+(x.period||'غير محددة'))
   if(x.status!==prior.status)summary.push('تغيير التوفر')
  }else if(C.catalogType(x)!==C.catalogType(prior))summary.push('تغيير النوع إلى '+C.catalogType(x).label)
  if(x.href!==prior.href||x.label!==prior.label)summary.push('تعديل الزر أو الوجهة')
  if(x.src!==prior.src)summary.push('تعديل الصورة')
  if(x.description!==prior.description||x.empty!==prior.empty)summary.push('تعديل الوصف')
  if(!!d.elements[id]?.hide!==!!S.published.elements[id]?.hide)summary.push(d.elements[id]?.hide?'إخفاء':'إظهار')
  if(summary.length)changes.push([x.name+' · '+summary.join('، ')])
 }
 if(!changes.length)return
 title('تغييرات الأصناف والعناصر',dialog)
 for(const [message,cls] of changes)node('div',message,cls||'box',dialog)
}
function review(){
 modal(S.local?'مراجعة النشر المحلي':'مراجعة النشر')
 note(S.local?'تجربة على هذا المتصفح فقط. لن تتغير النسخة الحية.':'سيظهر النشر للزوار. تأكد من مراجعة الأسعار.',dialog)
 for(const [field,label] of Object.entries({elements:'عناصر',blocks:'مكونات',products:'منتجات',pages:'صفحات',theme:'خصائص الهوية',order:'ترتيب'})){
  const keys=Object.keys({...S.published[field],...d[field]}).filter(k=>JSON.stringify(S.published[field][k])!==JSON.stringify(d[field][k]))
  if(keys.length)node('div',label+' · '+keys.length,'box',dialog)
 }
 if(d.pages.devices?.catalog||S.published.pages.devices?.catalog||page==='devices')reviewCatalog()
 for(const p of products())if(d.products[p.id]?.plans){
  title(p.name,dialog)
  const old=products(S.published).find(x=>x.id===p.id)
  for(const [i,plan] of p.plans.entries())note(plan.duration+' · '+(old?.plans?.[i]?.price||'جديد')+' ← '+plan.price,dialog)
 }
 const errors=validate()
 const doc=frame.contentDocument
 if(doc.documentElement.scrollWidth>frame.clientWidth+3)note('تنبيه · يوجد محتوى أعرض من مساحة المعاينة',dialog)
 if([...doc.images].some(img=>img.complete&&!img.naturalWidth&&img.getAttribute('src')))note('تنبيه · بعض الصور غير متاحة في المعاينة',dialog)
 if(S.local&&[...doc.images].some(img=>img.getAttribute('src')?.startsWith('https://')))note('لا يمكن اختبار الصور الخارجية في الوضع المحلي',dialog)
 for(const e of errors)node('p',e,'danger',dialog)
 if(!errors.length){
  const date=input('جدولة اختيارية بتوقيت ليبيا','',()=>{},'datetime-local',dialog)
  const hasOffers=d.pages.devices?.catalog?.some(g=>g.items.some(item=>item.sale))||Object.values(d.products).some(p=>p.plans?.some(x=>x.originalPrice))
  const end=hasOffers?input('انتهاء العروض واستعادة سعرها الأساسي بتوقيت ليبيا','',()=>{},'datetime-local',dialog):null
  if(hasOffers)note('يشمل الموعد كل الباقات والمنتجات ذات سعر العرض. يتوقف الاسترجاع التلقائي إذا نُشر إصدار آخر، لتجنّب الكتابة فوقه.',dialog)
  if(S.local)note('تُنفذ الجدولة المحلية عند فتح الاستوديو أو أثناء عمله. تتوقف عند تعارض الإصدارات.',dialog)
  const publish=btn(S.local?'نشر محلي فقط':'تأكيد النشر',async()=>{
   const due=date.value?Date.parse(date.value+':00+02:00'):0
   if(date.value&&!(due>Date.now()))throw Error('اختر موعدًا في المستقبل')
   const expiry=end?.value?Date.parse(end.value+':00+02:00'):0
   if(end?.value&&!(expiry>(due||Date.now())))throw Error('اختر موعد انتهاء بعد بداية العرض')
   publish.disabled=true;clearTimeout(timer)
   try{await S.publish(clone(d),due,expiry);pending=false;dialog.close();toast(due?'تمت الجدولة':'تم النشر');$('status').textContent='✓ حُفظت المسودة'}
   finally{publish.disabled=false}
  },dialog,'primary')
 }
 btn('عودة',()=>dialog.close(),dialog)
}
function interact(doc){
 doc.addEventListener('click',ev=>{
  const control=ev.target.closest('[data-delete-entry],[data-edit-kind]')
  if(control&&!preview&&!before){
   ev.preventDefault()
   if(control.dataset.deleteEntry)removeDevice(deviceEntry(control.dataset.deleteEntry))
   else {select(control.dataset.editKind);fields.scrollTop=0}
   return
  }
  const add=ev.target.closest('[data-add-device]')
  if(add&&!before&&!preview){
   ev.preventDefault()
   createDevice(add.dataset.addDevice==='new'?null:add.dataset.addDevice)
   return
  }
  const el=ev.target.closest('[data-mz]'),a=ev.target.closest('a')
  if(ev.target.closest('.mz-popup button'))return
  if(!ev.target.isContentEditable&&!ev.target.closest('summary'))ev.preventDefault()
  if(before)return
  if(preview){
   if(a&&!a.hasAttribute('href'))return
   if(!a){if(ev.target.closest('button:not(.mz-tabs button)'))toast('العمليات الفعلية معطلة في المعاينة');return}
   const url=new URL(a.getAttribute('href')||'',location.href)
   const to=url.searchParams.get('studioPage')||url.pathname.split('/').pop().split('.')[0]
   if(url.origin===location.origin&&pageNames()[to])go(to,url.searchParams.get('id'))
   else toast('الروابط الخارجية معطلة في المعاينة')
  }else if(el){select(el.dataset.mz)}
 },true)
 doc.addEventListener('dblclick',ev=>{
  const l=active()
  if(!l||l.config.lock||preview||before||l.type!=='نص'||!l.el.contains(ev.target))return
  editText(l)
 })
 let hold,source,pointer
 doc.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch'||preview||before)return
  const target=e.target.closest('[data-mz][draggable=true]')
  if(!target)return
  pointer=[e.clientX,e.clientY]
  hold=setTimeout(()=>{
   source=layers.find(l=>l.el===target)
   target.style.outline='3px solid #75efce';toast('اسحب فوق عنصر آخر في المجموعة نفسها')
  },480)
 })
 doc.addEventListener('touchmove',e=>{
  const t=e.touches[0]
  if(!source){
   if(pointer&&Math.hypot(t.clientX-pointer[0],t.clientY-pointer[1])>9)clearTimeout(hold)
   return
  }
  e.preventDefault()
 },{passive:false})
 doc.addEventListener('touchend',e=>{
  clearTimeout(hold)
  if(!source)return
  const t=e.changedTouches[0],node=doc.elementFromPoint(t.clientX,t.clientY)
  const dest=layers.find(x=>group(x)===group(source)&&x.el.contains(node))
  source.el.style.removeProperty('outline')
  if(dest)move(source,dest.key)
  source=null
 })
 doc.addEventListener('touchcancel',()=>{clearTimeout(hold);source?.el.style.removeProperty('outline');source=null})
 doc.addEventListener('dragstart',e=>{
  const l=e.target.closest('[data-mz][draggable=true]')
  if(!l||preview||before){e.preventDefault();return}
  drag=l.dataset.mz;e.dataTransfer.setData('text/plain',drag)
 })
 doc.addEventListener('dragover',e=>e.preventDefault())
 doc.addEventListener('drop',e=>{
  e.preventDefault();const l=layers.find(l=>l.key===drag)
  const to=layers.filter(x=>group(x)===group(l)&&x.el.contains(e.target)).pop()
  if(to&&l)move(l,to.key)
 })
 doc.addEventListener('keydown',shortcuts)
}
function shortcuts(e){
 if(document.querySelector('dialog[open]'))return
 if(e.key==='Escape'){if(e.target.isContentEditable)e.target.blur();else panel.hidden=true;return}
 if(!(e.ctrlKey||e.metaKey)||e.target.isContentEditable||/INPUT|TEXTAREA/.test(e.target.tagName))return
 const fn={z:()=>back(history,redo),y:()=>back(redo,history),s:()=>save().catch(report),d:duplicate}[e.key.toLowerCase()]
 if(fn){e.preventDefault();fn()}
}
try{
 d=clone(await S.start())
 const from=new URLSearchParams(location.search).get('from')||'index.html'
 const src=new URL(from,location.href)
 page=src.searchParams.get('studioPage')||src.pathname.split('/').pop().split('.')[0]
 if(!Object.hasOwn(pageNames(),page))page='index'
 pid=src.searchParams.get('id')||''
 $('exit').hidden=!!window.offlineCatalog&&!location.search.includes('from=')
 $('mode').textContent=window.offlineCatalog?'محلي · بيانات تجريبية':S.local?'المدير العام · حفظ محلي':'المدير العام'
 $('status').textContent='مسودة · إصدار '+S.version
 for(const [k,[icon,name]] of Object.entries(tools)){
  if(k===moreTools[0]){
   const m=btn('المزيد',()=>{const open=!$('tools').classList.toggle('mz-less');m.firstChild.textContent=open?'▴':'⋯'},$('tools'),'more')
   m.prepend(node('span','⋯','',null))
  }
  const b=btn(name,()=>show(k,mode===k&&!panel.hidden),$('tools'));b.dataset.name=k
  if(moreTools.includes(k))b.classList.add('extra')
  b.prepend(node('span',icon,'',null))
 }
 $('tools').classList.add('mz-less')
 $('page').onchange=e=>go(e.target.value)
 $('product').onchange=e=>go(page,e.target.value)
 $('device').onchange=()=>{fit();show(mode,panel.hidden)}
 $('close').onclick=()=>panel.hidden=true
 $('undo').onclick=()=>back(history,redo);$('redo').onclick=()=>back(redo,history)
 $('save').onclick=()=>save().catch(report)
 $('publish').onclick=review
 $('exit').onclick=async()=>{
  try{await save();if(S.local&&!location.search.includes('from=')){preview=true;before=false;toggleView();toast('المعاينة المحلية. اضغط «تحرير» للعودة.')}
  else if(page==='devices')location.href='devices.html'
  else location.href=src.origin===location.origin&&/^(index|iptv|smart|vip|devices|server-details|vip-details|app-details)\.html(\?.*)?$/.test(from)?from:'index.html'}catch(e){report(e)}
 }
 function toggleView(){
  $('preview').textContent=preview?'✎ تحرير':'معاينة'
  $('compare').textContent=before?'عودة للمسودة':'مقارنة'
  $('tools').hidden=preview||before
  $('publish').disabled=before
  $('hint').textContent=before?'النسخة المنشورة':preview?'معاينة آمنة · الشراء وإرسال الرسائل معطلان':'اضغط على أي حاجة في الصفحة باش تعدّلها'
  draw();show(mode,mobile())
 }
 $('preview').onclick=()=>{before=false;preview=!preview;toggleView()}
 $('compare').onclick=()=>{preview=false;before=!before;toggleView()}
 document.addEventListener('keydown',shortcuts)
 addEventListener('beforeunload',e=>{if(pending){e.preventDefault();e.returnValue=''}})
 new ResizeObserver(fit).observe($('viewport').parentElement)
 frame.onload=()=>{
  const doc=frame.contentDocument
  interact(doc);draw(true);fit();show('edit',mobile())
  if(S.local&&location.hash==='#view'){preview=true;toggleView()}
  setInterval(()=>C.tick(doc),1000)
  if(S.local){
   S.onExpiry=(offer,next)=>{
    const {trash,...visible}=d
    if(!pending&&JSON.stringify(visible)===JSON.stringify(offer)){
     d=clone(next);draw();show(mode,panel.hidden)
    }
   }
   setInterval(()=>{
    try{
     const v=S.version;S.runJobs()
     if(v!==S.version)toast('تغيّر الإصدار المحلي المنشور')
    }catch(err){report(err)}
   },10000)
  }
 }
 frame.srcdoc='<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="studio-blocks.css?v=217"><style>body{overflow:auto!important;visibility:visible!important;opacity:1!important}body.editing [data-mz]{cursor:pointer;pointer-events:auto!important;animation:none!important}body.editing [data-mz]:hover{outline:1px dashed #7bf5cd;outline-offset:2px}body.editing .mz-selected{outline:2px solid #71ffcb!important;outline-offset:3px}body.editing [contenteditable]{cursor:text!important}body.editing [data-lock]{outline-color:orange}body.editing .main-category-card{opacity:1;transform:none}body{font-family:Tahoma,Arial,sans-serif}body.editing [data-mz]:has([data-mz]:hover){outline:none}#pwa-install-container{display:block!important}.mz-block{max-width:100%}</style></head><body></body></html>'
}catch(e){$('mode').textContent='تعذر فتح الاستوديو';$('heading').textContent=e.message;report(e)}
})()

