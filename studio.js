(() => {
'use strict'
// استوديو الميزو (طلب المالك 2026-12-25): كل ما في الموقع بيد المدير، بلا مسودة ولا نشر.
//   المنتجات · الأقسام · النصوص · الصور · العروض · السجل
// كل شاشة إما «قائمة» وإما «نموذج» واحد مفتوح (E). النموذج يظهر أثره في المعاينة أثناء الكتابة، ولا يصل إلى
// الموقع إلا بزر «حفظ»، وكل حفظ له «تراجع».
const S=window.StudioStore,C=window.MZContent,P=window.StudioPreview,M=window.StudioMedia,T=window.MZTexts
const {h,icon,btn,iconBtn,note,empty,field,group,input,number,area,select,toggle,tiles,stepper,color,picture,card,fold,ask,toast}=window.StudioUI
const $=id=>document.getElementById(id)
const clone=v=>structuredClone(v)
const hex=()=>crypto.randomUUID().replace(/-/g,'')
// Firestore يرجع حقول الخرائط بترتيب مختلف في كل قراءة: المقارنة لا تعتمد على الترتيب أبدًا
function same(a,b){
 if(a===b)return true
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
 const x=Object.keys(a).filter(k=>a[k]!==undefined),y=Object.keys(b).filter(k=>b[k]!==undefined)
 return x.length===y.length&&x.every(k=>same(a[k],b[k]))
}

// ===== كلمات ومدد وأسعار =====
const nth=(n,one,two,few,many)=>n===1?one:n===2?two:n>=3&&n<=10?n+' '+few:n+' '+many
/** المدة بالأشهر دائمًا (نفس mzDur في firebase-config.js وnormDur في functions/offers.js). */
function normDur(v){
 let t=String(v==null?'':v).replace(/\s+/g,' ').trim()
 t=t.replace(/\s*\((?:نصف |نص )?(?:سنة|سنه|عام)(?: واحدة| واحده| واحد| كاملة| كامل)?\)\s*/g,' ').trim()
 if(/^(?:1 ?)?(?:سنة|سنه|عام)(?: ?(?:واحدة|واحده|واحد|كاملة|كامله|كامل))?$/.test(t))return '12 شهر'
 if(/^(?:نصف|نص) (?:سنة|سنه|عام)$/.test(t))return '6 أشهر'
 if(/^(?:سنتان|سنتين|عامان|عامين)$/.test(t))return '24 شهر'
 return t==='شهرين'?'شهران':t
}
const monthsText=n=>n===1?'شهر':n===2?'شهران':n>=3&&n<=10?n+' أشهر':n+' شهرًا'
const durMonths=v=>{const t=normDur(v),m=/^(\d{1,2})(?!\d)/.exec(t);return m?+m[1]:/^شهر(?: واحد)?$/.test(t)?1:t==='شهران'?2:0}
Object.assign(window,{mzDur:normDur,mzMonthsText:monthsText,mzDurMonths:durMonths}) // تستعملها المعاينة
const DURS=['شهر واحد','شهران','3 أشهر','6 أشهر','12 شهر','24 شهر','مدى الحياة']
/** رقم السعر كما كتبه المدير: «47,5» و«47٫5» = 47.5، و«1,250» = 1250، والأرقام الهندية مقبولة. */
const price=v=>{const t=String(v==null?'':v).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g,'.').replace(/[^\d.,]/g,''),n=parseFloat(t.replace(/^(\d+),(\d{1,2})\.?$/,'$1.$2').replace(/,/g,''));return Number.isFinite(n)?n:null}
const when=ms=>ms?new Date(+ms).toLocaleString('ar-LY',{weekday:'long',day:'numeric',month:'long',hour:'numeric',minute:'2-digit',timeZone:'Africa/Tripoli'}):''
// العروض على الاشتراك بقواعد الخادم نفسها (functions/offers.js): التخفيض في offerId/offerEnd، والأشهر المجانية معه، أو في
// bonusId/bonusEnd إن كان التخفيض من عرض آخر
/** الاشتراك بلا عروض: السعر الأصلي بلا علامات (نفس basePlan في الخادم). */
const basePlan=x=>{const {offerId,offerEnd,offerPct,bonusId,bonusEnd,...y}=x;if(offerId&&y.originalPrice){y.price=y.originalPrice;delete y.originalPrice}if(offerId||bonusId)delete y.bonusMonths;return y}
const bonusOf=x=>+x.bonusMonths>0&&(x.bonusId||x.offerId)?{n:+x.bonusMonths,id:x.bonusId||x.offerId,end:x.bonusId?x.bonusEnd:x.offerEnd}:null
const putBonus=(x,b)=>{const {bonusId,bonusEnd,...y}=x;y.bonusMonths=b.n;return y.originalPrice&&y.offerId!==b.id?{...y,bonusId:b.id,bonusEnd:b.end}:{...y,offerId:b.id,offerEnd:b.end}}
/** إضافة عرض إلى الاشتراك للمعاينة: to السعر بعد الخصم (أو 0) ونسبته pct، وfree الأشهر المجانية (أو 0). */
function putOffer(x,to,free,id,end,pct){
 const had=bonusOf(x);let y=x
 if(to){y={...x,originalPrice:x.price,price:to+' د.ل',offerId:id,offerEnd:end,offerPct:pct};if(had)y=putBonus(y,had)}
 return free?putBonus(y,{n:free,id,end}):y
}
/** العروض السارية تبقى على اشتراكها بعد تعديل المنتج (نفس reconcilePlans في الخادم). */
function withOffers(rows,live){
 return rows.map(x=>{
  const o=(live||[]).find(y=>y&&(y.offerId||y.bonusId)&&normDur(y.duration)===normDur(x.duration))
  if(!o)return x
  const b=bonusOf(o),y=o.offerId&&o.originalPrice&&price(x.price)===price(o.originalPrice)?{...x,price:o.price,originalPrice:o.originalPrice,offerId:o.offerId,offerEnd:o.offerEnd,...(o.offerPct?{offerPct:o.offerPct}:{})}:x
  return b?putBonus(y,b):y
 })
}
// الوصف: المدير يكتب أسطرًا عادية و*خطًا عريضًا* كما في واتساب، والموقع يحفظ <br> و<b>
const toEdit=s=>String(s||'').replace(/\r?\n/g,' ').replace(/ *<br\s*\/?> */gi,'\n').replace(/<b>([\s\S]*?)<\/b>/gi,(_,x)=>x.split('\n').map(l=>l.trim()?'*'+l.trim()+'*':l).join('\n')).replace(/<\/?b>/gi,'')
const toSave=s=>String(s||'').trim().replace(/[<>]/g,'').replace(/\*([^*\n]+)\*/g,'<b>$1</b>').replace(/\n/g,'<br>')

// ===== المنتجات والأقسام =====
const CARD_OF={iptv:'iptv',smartApps:'smart',vip:'vip'},LIST_OF={iptv:'iptv',smartApps:'smart',vip:'vip'}
const secs=()=>S.content.sections||{}
const cardName=k=>C.homeCard(S.cards,k).name
const catName=c=>CARD_OF[c]?cardName(CARD_OF[c]):(secs()[c]||{}).name||'قسم محذوف'
const cats=()=>[...Object.keys(CARD_OF),...Object.keys(secs()).filter(C.isSec)]
const productOf=id=>S.products.find(p=>p.id===id)
const STATES=[
 {value:'',label:'متوفر',hint:'يظهر للزبائن، ويمكن شراؤه',icon:'check',tone:'ok'},
 {value:'out',label:'انتهت الكمية',hint:'يظهر وعليه هذه العلامة، ولا يمكن شراؤه',icon:'box',tone:'out'},
 {value:'off',label:'غير متوفر',hint:'يظهر وعليه هذه العلامة، ولا يمكن شراؤه',icon:'block',tone:'off'},
 {value:'hide',label:'مخفي عن الزبائن',hint:'لا يظهر في الموقع أبدًا',icon:'hide',tone:'hide'}]
const stateName=v=>STATES.find(x=>x.value===v).label
function priceLine(p){
 const plans=p.plans||[],all=plans.map(x=>price(x.offerId&&x.originalPrice&&!C.offerLive(x)?x.originalPrice:x.price)).filter(n=>n!=null)
 if(!all.length)return 'بلا أسعار'
 const a=Math.min(...all),b=Math.max(...all)
 return nth(plans.length,'اشتراك واحد','اشتراكان','اشتراكات','اشتراكًا')+' · '+(a===b?a:'من '+a+' إلى '+b)+' د.ل'
}
const offerTag=p=>{const all=p.plans||[],cut=all.some(x=>C.offerPct(x)),gift=all.some(x=>C.offerMonths(x));return cut&&gift?'عليه عرض وتخفيض':cut?'عليه تخفيض':gift?'عليه عرض':''}
const pricesHidden=id=>!!((S.content.elements||{})['product.'+id+'.plans-container']||{}).hide

// ===== النموذج المفتوح، والحفظ، والتراجع =====
let tab='products',E=null,busy=false,refresh=null,signedOut=false
const scrolls={}
const dirty=()=>!!E&&!same(E.base,E.value)
const live=()=>({content:S.content,products:S.products,cards:S.cards})
const state=()=>E&&E.overlay?E.overlay(live(),E.value):live()
let due=0,chase=false
const repaint=()=>{if(!due)due=setTimeout(()=>{due=0;P.render();if(chase){chase=false;P.follow()}},30)}
// تنبيه الخطأ يختفي مع أول خطوة بعده
const calm=()=>{const e=document.querySelector('#toasts .toast.bad');if(e)e.remove()}
const side=v=>{document.body.dataset.side=v;bar()}

/** يفتح نموذجًا. make ترجع: {title,sub,value,draw,ops,overlay,reload,mark,page,isNew,saved,focus} */
function open(ed,keep){
 if(!ed)return
 E={...ed,base:clone(ed.value),value:clone(ed.value)}
 if(ed.dirtyFrom)E.base=ed.dirtyFrom
 const y=keep?$('body').scrollTop:0
 drawPanel();$('body').scrollTop=y
 if(ed.page&&!keep)P.show(ed.page[0],ed.page[1]||'')
 P.render()
 P.mark(ed.mark||null,!keep)
 if(!keep){calm();side('panel');if(ed.focus)focusOn(ed.focus)}
}
async function edit(make,opts={}){
 if(!E)scrolls[tab]=$('body').scrollTop
 if(!(await leave()))return
 if(opts.tab)tab=opts.tab
 open(make())
}
function focusOn(part){
 const box=$('body').querySelector('[data-part="'+part+'"]')
 if(!box)return
 box.scrollIntoView({block:'start'});box.classList.add('flash');setTimeout(()=>box.classList.remove('flash'),1500)
}
function touch(redraw){if(redraw)drawBody();calm();chase=true;bar();repaint()}
/** قبل ترك نموذج فيه تعديل لم يُحفظ. true = يمكن المتابعة */
async function leave(){
 if(!dirty())return true
 const a=await ask({title:'لديك تعديل لم يُحفظ',text:'ماذا تريد أن تفعل بتعديلك على «'+E.title+'»؟',buttons:[{label:'حفظ',value:'save',cls:'primary',icon:'check'},{label:'تجاهل التعديل',value:'drop',cls:'danger'},{label:'متابعة التعديل',value:''}]})
 if(a==='save')return await saveEditor()
 if(a!=='drop')return false
 E.value=clone(E.base)
 return true
}
async function close(){
 if(!(await leave()))return
 E=null;P.mark(null);drawPanel();$('body').scrollTop=scrolls[tab]||0;repaint()
}
async function commit(ops,done='حُفظ التعديل، وهو ظاهر في الموقع الآن'){
 busy=true;bar()
 try{
  const r=await S.save(ops)
  toast(r.nothing?'لا يوجد تغيير جديد لحفظه':done,r.id?{label:'تراجع',fn:()=>undo(r.id)}:null)
  return r
 }catch(e){trace(e);toast(S.explain(e),null,'bad');return null}
 finally{busy=false;bar()}
}
async function saveEditor(){
 if(!E||busy)return false
 const ed=E;let ops
 if(ed.submit){ // العرض له خطوته الخاصة (تأكيد ثم تشغيل)
  busy=true;bar()
  try{return await ed.submit(ed.value)}
  catch(e){trace(e);toast(e.code?S.explain(e):e.message,null,'bad');return false}
  finally{busy=false;bar()}
 }
 try{ops=ed.ops(ed.value,ed.base)}catch(e){toast(e.message,null,'bad');if(e.part)focusOn(e.part);return false}
 if(!ops.length){ed.value=clone(ed.base);drawPanel();repaint();return true}
 const r=await commit(ops,ed.done)
 if(!r)return false
 if(E===ed){if(ed.saved)ed.saved(r);else reload()}
 return true
}
function reload(){
 const next=E&&E.reload?E.reload():null
 if(next)open({...next,focus:''},true)
 else{E=null;P.mark(null);drawPanel();repaint()}
}
async function undo(id,again){
 if(busy||!(await leave()))return
 busy=true;bar()
 try{
  const r=await (again?S.redo(id):S.undo(id))
  toast((again?'أُعيد التعديل: ':'تم التراجع عن: ')+short((r.lines||[])[0]||'التعديل',70),{label:again?'تراجع':'إعادة',fn:()=>undo(id,!again)})
 }catch(e){trace(e);toast(S.explain(e),null,'bad')}
 finally{busy=false;bar()}
 if(E)reload();else if(refresh)refresh()
 repaint()
}
const short=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s
const bad=(message,part)=>Object.assign(Error(message),{part})
// رسائلنا المفهومة للمدير ليست أعطالًا: لا تُكتب في سجل المتصفح
const trace=e=>{if(e.code&&!/failed-precondition$/.test(e.code)||e instanceof TypeError)console.error(e)}

// ===== هيكل الصفحة =====
const TABS=[['products','المنتجات','box'],['sections','الأقسام','grid'],['texts','النصوص','text'],['images','الصور','image'],['offers','العروض','tag'],['log','السجل','clock']]
const VIEWS={}
async function go(name){
 if(!(await leave()))return
 if(!E)scrolls[tab]=$('body').scrollTop
 E=null;calm();P.mark(null);tab=name;drawPanel();$('body').scrollTop=scrolls[tab]||0;repaint();side('panel')
}
function drawPanel(){
 refresh=null
 const head=$('head'),v=VIEWS[tab]
 for(const b of $('tabs').children)b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false')
 if(E)head.replaceChildren(iconBtn('back','رجوع إلى القائمة',close),h('div',{class:'head-text'},h('h1',{},E.title),E.sub?h('p',{},E.sub):null))
 else head.replaceChildren(h('div',{class:'head-text'},h('h1',{},v.title),h('p',{},v.sub)))
 drawBody();bar()
}
function drawBody(){
 const body=$('body'),y=body.scrollTop
 body.replaceChildren()
 if(E)E.draw(body,E.value,E)
 else refresh=VIEWS[tab].draw(body)||null
 body.scrollTop=y
}
const lastEntry=()=>(S.log||[]).find(x=>!x.undone&&Array.isArray(x.undo)&&x.undo.length)
let saveBtn,dropBtn,undoBtn,sideBtn
function bar(){
 const d=dirty(),st=$('status'),foot=$('foot'),cut=navigator.onLine===false
 st.className=signedOut||cut?'bad':busy?'busy':d?'dirty':''
 st.replaceChildren(h('span',{class:'dot'}),h('span',{},signedOut?'انتهت جلستك. سجّل الدخول من جديد':cut?'لا يوجد اتصال بالإنترنت':busy?'جارٍ الحفظ…':d?'لديك تعديل لم يُحفظ بعد':'كل التعديلات محفوظة وظاهرة في الموقع'))
 const last=lastEntry()
 undoBtn.disabled=busy||!last
 undoBtn.title=last?'التراجع عن: '+(last.lines||[])[0]:'لا يوجد تعديل سابق'
 sideBtn.replaceChildren(icon(document.body.dataset.side==='view'?'edit':'eye'),h('span',{},document.body.dataset.side==='view'?'التعديل':'المعاينة'))
 foot.hidden=!E||!!E.noFoot
 if(E&&!E.noFoot){
  saveBtn.disabled=busy||!d;dropBtn.hidden=!d
  saveBtn.querySelector('span:last-child').textContent=busy?'جارٍ الحفظ…':E.saveLabel||(E.isNew?'إضافة إلى الموقع':'حفظ في الموقع')
 }
}
function shell(){
 $('tabs').append(...TABS.map(([k,label,name])=>h('button',{type:'button',class:'tab',data:{tab:k},onclick:()=>go(k)},icon(name),h('span',{},label))))
 undoBtn=btn('تراجع','undo',()=>{const x=lastEntry();if(x)return undo(x.id)},'only-ic')
 sideBtn=btn('المعاينة','eye',()=>side(document.body.dataset.side==='view'?'panel':'view'),'',{id:'side-btn'})
 const from=new URLSearchParams(location.search).get('from')
 const home=btn('العودة إلى الموقع','exit',async()=>{if(await leave()){E=null;location.href=from&&/^[\w-]+\.html(?:\?[\w%=&.-]*)?$/.test(from)?from:'index.html'}},'only-ic')
 $('bar-act').append(sideBtn,undoBtn,home)
 saveBtn=btn('حفظ في الموقع','check',saveEditor,'primary')
 dropBtn=btn('تجاهل التعديل','',()=>{if(E.isNew){E.value=clone(E.base);close()}else{E.value=clone(E.base);drawPanel();repaint()}})
 $('foot').append(saveBtn,dropBtn)
 addEventListener('beforeunload',e=>{if(dirty()||busy){e.preventDefault();e.returnValue=''}})
 addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&/^[sس]$/i.test(e.key)&&!document.querySelector('dialog[open]')){e.preventDefault();saveEditor()}})
 addEventListener('online',bar);addEventListener('offline',bar)
 $('body').addEventListener('focusin',follow);$('body').addEventListener('click',follow)
}

// المعاينة تتبع الجزء الذي يعمل عليه المدير في نموذج المنتج
const LOOK={state:'.mz-state-note',name:'#server-title-text,#detail-title-text',logo:'#detail-server-logo,#detail-logo',description:'#server-description-text',plans:'#plans-container',ios:'#apps-grid-container'}
function follow(e){const part=e.target.closest&&e.target.closest('[data-part]');if(part&&E&&E.product)setTimeout(()=>P.look(LOOK[part.dataset.part]),70)}

// ===== شريط المعاينة =====
function pageGroups(){
 const own=Object.entries(secs()).filter(([k])=>C.isSec(k)),out=[
  {group:'صفحات الموقع',options:[['index','الصفحة الرئيسية'],['iptv',cardName('iptv')],['smart',cardName('smart')],['vip',cardName('vip')],['devices',cardName('devices')],...own.map(([k,x])=>[k,x.name||'قسم'])]},
  {group:'النوافذ',options:Object.entries(MZTemplates).filter(([,t])=>t.window).map(([k,t])=>[k,t.title])}]
 for(const c of cats()){const list=S.products.filter(p=>p.category===c);if(list.length)out.push({group:'منتجات '+catName(c),options:list.map(p=>[C.detailsOf(c)+'|'+p.id,p.name])})}
 return out
}
function drawViewBar(){
 const now=P.id?P.page+'|'+P.id:P.page,box=$('view-bar'),list=pageGroups()
 if(P.id&&!productOf(P.id))list.unshift([now,'المنتج الجديد'])
 const pick=select(list,now,v=>{const [p,id]=v.split('|');P.show(p,id||'')},{'aria-label':'الصفحة المعروضة'})
 const seg=h('div',{class:'seg'},[['phone','هاتف'],['desktop','كمبيوتر']].map(([d,label])=>h('button',{type:'button',title:'عرض الموقع كما يظهر في '+(d==='phone'?'الهاتف':'الكمبيوتر'),'aria-pressed':String(P.device===d),onclick:()=>{P.setDevice(d);try{localStorage.setItem('mz.studio.device',d)}catch(e){}drawViewBar()}},icon(d),h('span',{},label))))
 box.replaceChildren(h('label',{},h('span',{},'الصفحة'),pick),seg)
}
const HINT='اضغط على أي نص أو صورة أو منتج في الموقع لتعديله'
function hover(x){
 const e=$('hint')
 if(!x)return void(e.textContent=HINT)
 const what=x.kind==='text'?'«'+short(C.norm(x.shown||x.raw),60)+'»':x.kind==='product'?'«'+((productOf(x.id)||{}).name||'منتج جديد')+'»':x.kind==='card'?'«'+cardName(x.id)+'»':x.kind==='section'?'«'+((secs()[x.id]||{}).name||'')+'»':''
 e.replaceChildren('اضغط لتعديل ',h('b',{},x.label),' '+what)
}
function picked(x){
 if(x.kind==='hint')return toast(x.text,null,'info')
 if(x.kind==='product')return E&&E.product===x.id?(side('panel'),x.part&&focusOn(x.part)):edit(()=>productEditor(x.id,x.part),{tab:'products'})
 if(x.kind==='card')return edit(()=>cardEditor(x.id),{tab:'sections'})
 if(x.kind==='section')return edit(()=>sectionEditor(x.id),{tab:'sections'})
 if(x.kind==='block')return E&&E.block===x.id?side('panel'):edit(()=>blockEditor(x.id),{tab:(S.content.blocks||{})[x.id]&&/^(?:image|ad)$/.test(S.content.blocks[x.id].kind)?'images':'texts'})
 if(x.kind==='devices')return E&&E.devices?(E.openItem(x.group,x.item),side('panel')):edit(()=>devicesEditor(x.group,x.item),{tab:'products'})
 if(x.kind==='contact')return edit(contactEditor,{tab:'texts'})
 if(x.kind==='image')return edit(()=>imageEditor(x.id,x.width),{tab:'images'})
 if(x.kind==='text')return edit(()=>textEditor(textKey(x.raw),{legacy:x.legacy,size:x.size,parts:x.parts,button:x.button,stay:true}),{tab:'texts'})
}

// ====================================================================================== المنتجات
const find={q:'',cat:''}
VIEWS.products={title:'المنتجات',sub:'أضف منتجًا، أو غيّر سعره وصورته، أو علّمه «انتهت الكمية»',draw(body){
 const list=h('div',{class:'list'}),chips=h('div',{class:'chips'}),gone=h('div',{})
 const search=h('div',{class:'search'},icon('search'),input(find.q,v=>{find.q=v;fill()},{type:'search',placeholder:'ابحث عن منتج',enterKeyHint:'search'}))
 body.append(h('div',{class:'row'},btn('إضافة منتج','plus',()=>edit(()=>newProduct(find.cat)),'primary')),search,chips,list,gone)
 function fill(){
  if(find.cat&&find.cat!=='devices'&&!cats().includes(find.cat))find.cat=''
  const chip=(v,label)=>h('button',{type:'button',class:'chip','aria-pressed':String(find.cat===v),onclick:()=>{if(v==='devices')return edit(()=>devicesEditor());find.cat=v;fill()}},label)
  chips.replaceChildren(chip('','الكل'),...cats().map(c=>chip(c,catName(c))),chip('devices',cardName('devices')))
  list.replaceChildren()
  const q=plain(find.q)
  for(const c of cats()){
   if(find.cat&&find.cat!==c)continue
   const all=S.products.filter(p=>p.category===c),shown=q?all.filter(p=>plain(p.name).includes(q)):all
   if(!shown.length&&(q||!C.isSec(c)))continue
   list.append(h('div',{class:'list-title'},h('span',{},catName(c)+' ',h('small',{},'('+all.length+')')),all.length>1&&!q?btn('ترتيب','sort',()=>edit(()=>orderProducts(c)),'small ghost'):null))
   for(const p of shown)list.append(productRow(p))
   if(!shown.length)list.append(note('لا توجد منتجات في هذا القسم بعد.'))
  }
  if(!list.children.length)list.append(empty('لا يوجد منتج بهذا الاسم.','search'))
  const old=S.trash||[]
  gone.replaceChildren(old.length?fold('المنتجات المحذوفة ('+old.length+')',false,h('div',{class:'list'},old.map(t=>h('div',{class:'item dim'},h('div',{class:'item-main'},h('img',{src:C.safe((t.data||{}).logo,true)?t.data.logo:'photo/logo.png',alt:'',loading:'lazy'}),h('span',{class:'item-text'},h('b',{},t.name||'منتج'),h('small',{},'حُذف '+when(t.at)))),btn('إرجاع','undo',()=>commit([{do:'product.back',id:t.id}],'عاد «'+t.name+'» إلى الموقع'),'small'))))):'')
 }
 fill();return fill
}}
const plain=s=>C.norm(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g,'').replace(/[إأآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/ؤ/g,'و').replace(/ئ/g,'ي')
function productRow(p){
 const st=C.stateOf(p)
 const quick=select(STATES.map(o=>[o.value,o.value==='hide'?'مخفي':o.label]),st,async v=>{quick.disabled=true;const r=await commit([{do:'product',id:p.id,set:{state:v}}],'«'+p.name+'»: '+stateName(v));if(!r&&refresh)refresh()},{class:'state '+(st||'ok'),'aria-label':'حالة '+p.name})
 return h('div',{class:'item'+(st?' dim':''),data:{product:p.id}},h('button',{type:'button',class:'item-main',onclick:()=>edit(()=>productEditor(p.id))},
  h('img',{src:C.safe(p.logo,true)?p.logo:'photo/logo.png',alt:'',loading:'lazy'}),
  h('span',{class:'item-text'},h('b',{},p.name),h('small',{},priceLine(p)),offerTag(p)||pricesHidden(p.id)?h('span',{},offerTag(p)?h('span',{class:'tagx amber'},offerTag(p)):null,pricesHidden(p.id)?h('span',{class:'tagx red'},'أسعاره مخفية'):null):null)),quick)
}
/** ترتيب عام: نموذج فيه صفوف بأسهم. */
function orderEditor({title,sub,items,save,overlay,page,back}){
 return {title,sub,value:items.map(x=>x.id),page,reload:back,done:'حُفظ الترتيب الجديد',
  draw(body,v){
   body.append(note('استعمل الأسهم لتغيير المكان، ثم اضغط «حفظ في الموقع».'))
   const list=h('div',{class:'list'});body.append(list)
   v.forEach((id,i)=>{
    const x=items.find(y=>y.id===id)
    const move=to=>{v.splice(i,1);v.splice(to,0,id);touch(true);const b=$('body').querySelectorAll('.item')[to];if(b){const t=b.querySelector(to<i?'.up':'.down');if(t&&!t.disabled)t.focus();b.scrollIntoView({block:'nearest'})}}
    const up=iconBtn('up','إلى الأعلى',()=>move(i-1),'small up'),down=iconBtn('down','إلى الأسفل',()=>move(i+1),'small down')
    up.disabled=!i;down.disabled=i===v.length-1
    list.append(h('div',{class:'item'},h('img',{src:x.image,alt:''}),h('span',{class:'item-text'},h('b',{},x.name)),h('div',{class:'move'},up,down)))
   })
  },ops:v=>[save(v)],overlay}
}
const orderProducts=c=>orderEditor({title:'ترتيب المنتجات',sub:catName(c),page:[LIST_OF[c]||c],back:()=>orderProducts(c),
 items:S.products.filter(p=>p.category===c).map(p=>({id:p.id,name:p.name,image:C.safe(p.logo,true)?p.logo:'photo/logo.png'})),
 save:v=>({do:'product.order',category:c,ids:v}),
 overlay:(s,v)=>({...s,products:[...s.products.filter(p=>p.category!==c),...v.map(id=>s.products.find(p=>p.id===id)).filter(Boolean)]})})

const planRow=x=>{const b=basePlan(x),d=normDur(b.duration);return {src:{duration:b.duration,...(b.badge?{badge:b.badge}:{}),...(b.originalPrice?{originalPrice:b.originalPrice}:{})},dur:d,own:!DURS.includes(d),price:price(b.price)==null?'':String(price(b.price))}}
const iosOf=p=>{const x=(p.apps||{}).ios;return typeof x==='string'?(x?[{name:'تحميل التطبيق',link:x}]:[]):Array.isArray(x)?x.filter(y=>y&&y.link).map(y=>({name:y.name||'تحميل التطبيق',link:y.link})):[]}
function plansOut(rows){
 if(!rows.length)throw bad('أضف اشتراكًا واحدًا على الأقل: المدة والسعر.','plans')
 const seen=new Set()
 return rows.map(r=>{
  const d=C.norm(r.dur),n=price(r.price)
  if(!d)throw bad('اختر مدة كل اشتراك.','plans')
  if(!(n>0))throw bad('اكتب سعر اشتراك «'+d+'».','plans')
  if(seen.has(normDur(d)))throw bad('المدة «'+d+'» مكررة. احذف واحدة منهما.','plans')
  seen.add(normDur(d))
  // المدة لم تتغير: تبقى مكتوبة في قاعدة البيانات كما كانت
  const {duration,...more}=r.src||{}
  return {...more,duration:duration!==undefined&&normDur(duration)===d?duration:d,price:n+' د.ل'}
 })
}
const iosOut=list=>list.filter(x=>x.link.trim()||x.name.trim()&&x.name!=='تحميل التطبيق').map(x=>{
 const link=x.link.trim()
 if(!/^https?:\/\/\S+$/i.test(link))throw bad('رابط الآيفون يجب أن يبدأ بـ https://','ios')
 return {name:x.name.trim()||'تحميل التطبيق',link}
})
const safePlans=rows=>rows.map(r=>({duration:(r.src&&normDur(r.src.duration)===C.norm(r.dur)?r.src.duration:C.norm(r.dur))||'المدة',price:(price(r.price)||0)+' د.ل'}))

function productForm(body,v,ed,p){
 const part=(name,e)=>{e.dataset.part=name;return e}
 // 1) الحالة أولًا: أكثر ما يحتاجه المدير يوميًا
 body.append(part('state',card('حالة المنتج','box',tiles(STATES,v.state,x=>{v.state=x;touch()}))))
 // 2) الاسم والصورة
 const rename=note('الاسم الجديد يظهر في الموقع والمبيعات والمخزن. المبيعات السابقة تبقى بالاسم القديم.','warn');rename.hidden=ed.isNew||v.name===ed.base.name
 const basics=[]
 if(ed.isNew)basics.push(field('القسم',select([...cats().map(c=>[c,catName(c)]),['devices',cardName('devices')+' (جهاز)']],v.category,x=>{if(x==='devices'){const seed={name:v.name,src:v.logo,description:v.description.replace(/\*/g,'')};E=null;edit(()=>devicesEditor('','new',seed));return}v.category=x;P.show(C.detailsOf(x),ed.product);touch(true)})))
 basics.push(part('name',field('اسم المنتج',input(v.name,x=>{v.name=x;rename.hidden=ed.isNew||x===ed.base.name;touch()},{maxLength:120,placeholder:'مثال: سيرفر نوفا (Nova)'}))),rename,
  part('logo',group('صورة المنتج',picture({src:v.logo,onPick:async()=>{const x=await M.pick({max:640,limit:110000,title:'صورة المنتج'});if(x){v.logo=x;touch()}return x}}))))
 body.append(card('الاسم والصورة','image',...basics))
 // 3) الاشتراكات
 body.append(part('plans',plansCard(v,ed,p)))
 // 4) الوصف
 body.append(part('description',card('الوصف','text',field('ما يقرؤه الزبون عن المنتج',area(v.description,x=>{v.description=x;touch()},{rows:5,maxLength:9000}),'للخط العريض ضع الكلمة بين نجمتين: *محتوياته*'))))
 // 5) الآيفون: للسيرفرات فقط، وروابط أندرويد وويندوز هي مشغل الميزو دائمًا
 if(v.category==='iptv')body.append(part('ios',iosCard(v)))
 if(ed.isNew)return
 body.append(h('div',{class:'row'},btn('إضافة عرض على هذا المنتج','tag',()=>edit(()=>offerEditor({target:'p:'+p.id}),{tab:'offers'})),
  btn('حذف المنتج','trash',async()=>{
   const a=await ask({title:'حذف «'+p.name+'»؟',text:'سيختفي من الموقع ومن قائمة المبيعات. يمكنك إرجاعه لاحقًا من «المنتجات المحذوفة».\n\nإن كانت الكمية قد انتهت فقط، فاختر «انتهت الكمية» بدل الحذف.',buttons:[{label:'حذف المنتج',value:'yes',cls:'danger',icon:'trash'},{label:'إلغاء',value:''}]})
   if(a!=='yes')return
   const r=await commit([{do:'product.del',id:p.id}],'حُذف «'+p.name+'»')
   if(r){E=null;P.mark(null);const list=LIST_OF[p.category]||(C.isSec(p.category)?p.category:'index');drawPanel();P.show(list)}
  },'danger')))
}
function plansCard(v,ed,p){
 const box=card('الاشتراكات والأسعار','tag')
 if(p&&pricesHidden(p.id))box.append(note('أسعار هذا المنتج مخفية عن الزبائن الآن، فلا يستطيعون شراءه.','bad'),btn('إظهار الأسعار للزبائن','eye',async()=>{if(await commit([{do:'prices',id:p.id}],'ظهرت أسعار «'+p.name+'» للزبائن'))touch(true)},'primary'))
 v.plans.forEach((r,i)=>{
  const now=p?(p.plans||[]).find(x=>x&&(x.offerId||x.bonusId)&&normDur(x.duration)===normDur(r.dur)):null
  const move=to=>{v.plans.splice(i,1);v.plans.splice(to,0,r);touch(true)}
  const up=iconBtn('up','إلى الأعلى',()=>move(i-1),'small ghost'),down=iconBtn('down','إلى الأسفل',()=>move(i+1),'small ghost')
  up.disabled=!i;down.disabled=i===v.plans.length-1
  const line=h('div',{class:'plan'},h('div',{class:'plan-line'},
   select([...DURS.map(d=>[d,d]),['*','مدة أخرى…']],r.own?'*':r.dur,x=>{r.own=x==='*';r.dur=r.own?'':x;touch(true)},{'aria-label':'المدة'}),
   h('div',{class:'money'},number(r.price,x=>{r.price=x;touch()},{placeholder:'السعر','aria-label':'السعر',maxLength:9}),h('span',{},'د.ل')),
   h('div',{class:'move'},up,down,iconBtn('trash','حذف هذا الاشتراك',()=>{v.plans.splice(i,1);touch(true)},'small ghost'))))
  if(r.own)line.append(input(r.dur,x=>{r.dur=x;touch()},{placeholder:'اكتب المدة، مثل: 9 أشهر',maxLength:60,'aria-label':'المدة'}))
  if(now&&C.offerMonths(now))line.append(note('عليه عرض: + '+monthsText(+now.bonusMonths)+' مجانًا حتى '+when(bonusOf(now).end),'good'))
  if(now&&now.offerId&&C.offerPct(now))line.append(note('عليه تخفيض حتى '+when(now.offerEnd)+': الزبون يدفع الآن '+now.price+'. السعر هنا هو السعر الأصلي، وإن غيّرته توقف التخفيض على هذا الاشتراك.','good'))
  box.append(line)
 })
 if(!v.plans.length)box.append(note('لا توجد اشتراكات. أضف مدة وسعرها ليتمكن الزبون من الشراء.','warn'))
 box.append(btn('إضافة اشتراك','plus',()=>{const used=v.plans.map(x=>x.dur),d=['3 أشهر','6 أشهر','12 شهر','شهر واحد','شهران','24 شهر','مدى الحياة'].find(x=>!used.includes(x))||'';v.plans.push({src:null,dur:d,own:!d,price:''});touch(true);const all=$('body').querySelectorAll('.plan .money input');if(all.length)all[all.length-1].focus()},'small'))
 return box
}
function iosCard(v){
 const box=card('روابط تطبيقات الآيفون','link',note('أندرويد وويندوز ينزّلان مشغل الميزو دائمًا، والآيفون من الروابط التي تكتبها هنا.'))
 v.ios.forEach((x,i)=>box.append(h('div',{class:'plan'},field('اسم الزر',input(x.name,t=>{x.name=t;touch()},{maxLength:80})),field('الرابط',input(x.link,t=>{x.link=t;touch()},{dir:'ltr',type:'url',placeholder:'https://apps.apple.com/…',maxLength:600})),btn('حذف الرابط','trash',()=>{v.ios.splice(i,1);touch(true)},'small ghost'))))
 box.append(btn('إضافة رابط','plus',()=>{v.ios.push({name:'تحميل التطبيق',link:''});touch(true)},'small'))
 return box
}
function productEditor(id,focus){
 const p=productOf(id)
 if(!p)return null
 const shown=(s,v)=>({...s,products:s.products.map(x=>x.id===id?{...x,name:v.name.trim()||x.name,description:toSave(v.description),logo:v.logo,state:v.state,plans:withOffers(safePlans(v.plans),p.plans),apps:{...(x.apps||{}),ios:v.ios}}:x)})
 return {title:p.name,sub:catName(p.category),product:id,focus,page:[C.detailsOf(p.category),id],reload:()=>productEditor(id),
  value:{category:p.category,name:p.name||'',description:toEdit(p.description),logo:p.logo||'',state:C.stateOf(p),plans:(p.plans||[]).filter(Boolean).map(planRow),ios:iosOf(p)},
  draw:(body,v,ed)=>productForm(body,v,ed,productOf(id)||p),
  // بلا أي تعديل تُعرض بيانات المنتج نفسها، لا نسخة النموذج
  overlay:(s,v)=>dirty()?shown(s,v):s,
  ops(v,b){
   const set={}
   if(v.name.trim()!==b.name.trim()){if(!v.name.trim())throw bad('اكتب اسم المنتج.','name');set.name=v.name}
   if(v.description!==b.description)set.description=toSave(v.description)
   if(v.logo!==b.logo)set.logo=v.logo
   if(v.state!==b.state)set.state=v.state
   if(!same(v.plans,b.plans))set.plans=plansOut(v.plans)
   if(!same(v.ios,b.ios))set.ios=iosOut(v.ios)
   return Object.keys(set).length?[{do:'product',id,set}]:[]
  }}
}
function newProduct(category){
 const id='studio_'+hex(),cat=cats().includes(category)?category:'iptv'
 return {title:'منتج جديد',sub:'يظهر في الموقع بعد الضغط على «إضافة إلى الموقع»',isNew:true,product:id,page:[C.detailsOf(cat),id],done:'أُضيف المنتج إلى الموقع',
  value:{category:cat,name:'',description:'',logo:'',state:'',plans:[{src:null,dur:'3 أشهر',own:false,price:''}],ios:[]},
  draw:(body,v,ed)=>productForm(body,v,ed,null),
  overlay:(s,v)=>({...s,products:[...s.products,{id,category:v.category,name:v.name.trim()||'اسم المنتج',description:toSave(v.description),logo:v.logo||'photo/logo.png',state:v.state,plans:safePlans(v.plans),apps:{ios:v.ios}}]}),
  ops(v){
   if(!v.name.trim())throw bad('اكتب اسم المنتج.','name')
   if(!v.logo)throw bad('اختر صورة للمنتج.','logo')
   const set={name:v.name,description:toSave(v.description),logo:v.logo,plans:plansOut(v.plans),state:v.state}
   if(v.category==='iptv'){const ios=iosOut(v.ios);if(ios.length)set.ios=ios}
   return [{do:'product.new',id,category:v.category,set}]
  },
  saved(){const next=productEditor(id);if(next)open(next);else{E=null;drawPanel();P.show('index')}}}
}

// ------------------------------------------------------------------ الأجهزة الإلكترونية
const DEVICE=[{value:'ready',label:'متوفر',icon:'check',tone:'ok'},{value:'soon',label:'قريبًا',icon:'clock',tone:'ok'},{value:'out',label:'انتهت الكمية',icon:'box',tone:'out'},{value:'off',label:'غير متوفر',icon:'block',tone:'off'}]
function devicesEditor(groupId='',itemId='',seed={}){
 let openId=itemId==='new'?'':itemId
 const value={catalog:clone(C.deviceGroups(S.content))},item=x=>({status:'soon',...x})
 for(const g of value.catalog){g.items=(g.items||[]).map(item)}
 let fresh=''
 const first=clone(value)
 if(itemId==='new'){if(!value.catalog.length)value.catalog.push({id:'g_'+hex().slice(0,12),name:'أجهزة',items:[]});fresh=openId='i_'+hex().slice(0,12);value.catalog[0].items.push({id:fresh,name:seed.name||'',status:'ready',...(seed.src?{src:seed.src}:{}),...(seed.description?{description:seed.description}:{})})}
 const ed={title:cardName('devices'),sub:'أصناف الأجهزة وما تحتها، كما تظهر في صفحتها',devices:true,page:['devices'],value,dirtyFrom:fresh?first:null,reload:()=>devicesEditor(groupId,openId),done:'حُفظت قائمة الأجهزة',
  openItem(g,i){openId=i;groupId=g;drawBody();const e=$('body').querySelector('[data-dev="'+(i||g)+'"]');if(e)e.scrollIntoView({block:'center'})},
  draw(body,v){
   v.catalog.forEach((g,gi)=>{
    const box=card('','',h('div',{class:'row',data:{dev:g.id}},field('اسم الصنف',input(g.name,t=>{g.name=t;touch()},{maxLength:80}))))
    const list=h('div',{class:'list'});box.append(list)
    g.items.forEach((x,i)=>{
     const st=DEVICE.find(d=>d.value===x.status)||DEVICE[1]
     if(x.id!==openId)return void list.append(h('div',{class:'item'+(x.status==='ready'?'':' dim'),data:{dev:x.id}},h('button',{type:'button',class:'item-main',onclick:()=>{openId=x.id;drawBody()}},h('img',{src:C.safe(x.src,true)?x.src:'photo/logo.png',alt:''}),h('span',{class:'item-text'},h('b',{},x.name||'جهاز بلا اسم'),h('small',{},(x.price?(x.sale||x.price)+' د.ل':'بلا سعر')))),h('span',{class:'tagx '+(x.status==='ready'?'':x.status==='out'?'red':'gray')},st.label)))
     list.append(h('div',{class:'plan',data:{dev:x.id}},
      field('اسم الجهاز',input(x.name,t=>{x.name=t;touch()},{maxLength:120,placeholder:'مثال: TV Box X96'})),
      group('الحالة',tiles(DEVICE,x.status,t=>{x.status=t;touch()},'four')),
      group('الصورة',picture({src:C.safe(x.src,true)?x.src:'',onPick:async()=>{const s=await M.pick({max:640,limit:90000,title:'صورة الجهاز'});if(s){x.src=s;touch()}return s},onClear:()=>{delete x.src;touch()}})),
      h('div',{class:'two'},field('السعر (د.ل)',number(x.price??'',t=>{const n=price(t);if(n)x.price=n;else delete x.price;touch()})),field('سعر بعد التخفيض (اختياري)',number(x.sale??'',t=>{const n=price(t);if(n)x.sale=n;else delete x.sale;touch()}))),
      field('الوصف (اختياري)',area(x.description,t=>{if(t.trim())x.description=t;else delete x.description;touch()},{rows:3,maxLength:1500})),
      field('رابط زر «اطلب الآن» (اختياري)',input(x.href||'',t=>{if(t.trim())x.href=t.trim();else delete x.href;touch()},{dir:'ltr',type:'url',placeholder:'https://…'}),'اتركه فارغًا ليفتح واتساب الصفحة برسالة طلب جاهزة باسم الجهاز.'),
      h('div',{class:'row'},btn('تم','check',()=>{openId='';drawBody()},'small'),btn('حذف الجهاز','trash',()=>{g.items.splice(i,1);openId='';touch(true)},'small danger'))))
    })
    if(!g.items.length)list.append(note('لا توجد أجهزة في هذا الصنف. يظهر للزبون: «'+(g.empty||C.catalogType(g).empty)+'».'))
    box.append(h('div',{class:'row'},btn('إضافة جهاز','plus',()=>{openId='i_'+hex().slice(0,12);g.items.push({id:openId,name:'',status:'ready'});touch(true);ed.openItem(g.id,openId)},'small'),
     btn('حذف الصنف','trash',async()=>{if(!g.items.length||await ask({title:'حذف الصنف «'+g.name+'»؟',text:'ستُحذف معه الأجهزة التي تحته.',buttons:[{label:'حذف',value:'yes',cls:'danger'},{label:'إلغاء',value:''}]})==='yes'){v.catalog.splice(gi,1);touch(true)}},'small ghost')))
    body.append(box)
   })
   body.append(btn('إضافة صنف جديد','plus',()=>{v.catalog.push({id:'g_'+hex().slice(0,12),name:'صنف جديد',items:[]});touch(true)}))
  },
  overlay:(s,v)=>({...s,content:{...s.content,pages:{...(s.content.pages||{}),devices:{...((s.content.pages||{}).devices||{}),catalog:v.catalog}}}}),
  ops(v,b){
   for(const g of v.catalog){
    if(!C.norm(g.name))throw bad('اكتب اسم الصنف.')
    for(const x of g.items){
     if(!C.norm(x.name)){openId=x.id;drawBody();throw bad('اكتب اسم الجهاز.')}
     if(x.href&&!/^https:\/\/\S+$/i.test(x.href)){openId=x.id;drawBody();throw bad('رابط الطلب يجب أن يبدأ بـ https://')}
     if(x.sale&&!(x.price>x.sale)){openId=x.id;drawBody();throw bad('سعر «'+x.name+'» بعد التخفيض يجب أن يكون أقل من سعره الأصلي.')}
    }
   }
   const names=c=>new Map(c.flatMap(g=>g.items.map(x=>[x.id,x]))),was=names(b.catalog),now=names(v.catalog),note=[]
   for(const [k,x] of now)if(!was.has(k))note.push('إضافة «'+x.name+'»');else if(!same(was.get(k),x))note.push('تعديل «'+x.name+'»')
   for(const [k,x] of was)if(!now.has(k))note.push('حذف «'+x.name+'»')
   return [{do:'devices',catalog:v.catalog,note:note.join('، ')||'تعديل الأصناف'}]
  }}
 return ed
}

// ====================================================================================== الأقسام
const MODES=[{value:'on',label:'ظاهر',hint:'يعمل كالمعتاد',icon:'eye',tone:'ok'},{value:'stop',label:'متوقف مع رسالة',hint:'يظهر ولا يُفتح',icon:'block',tone:'off'},{value:'hide',label:'مخفي',hint:'لا يراه الزبائن',icon:'hide',tone:'hide'}]
const modeOf=k=>{const c=C.homeCard(S.cards,k);return c.hidden?'hide':c.enabled===false?'stop':'on'}
const cardImage=k=>{const c=C.homeCard(S.cards,k);return C.safe(c.image,true)?c.image:k==='player'?'photo/mizo-player-logo.webp':'photo/logo.png'}
/** ترتيب بطاقات الرئيسية كما هو الآن: الخمسة الأصلية ومعها أقسام المدير. */
function homeOrder(){
 const saved=(S.content.order||{})['index-cards'],own=Object.keys(secs()).filter(C.isSec)
 const base=Array.isArray(saved)?saved.map(k=>String(k).replace(/^index\.card\./,'')).map(k=>k==='web-player'?'player':k):C.homeKeys(S.cards)
 const out=base.filter((k,i)=>(C.HOME_CARDS[k]||own.includes(k))&&base.indexOf(k)===i)
 return out.concat([...C.homeKeys(S.cards),...own].filter(k=>!out.includes(k)))
}
const homeItems=()=>homeOrder().map(k=>C.isSec(k)?{id:k,name:secs()[k].name||'قسم',image:C.safe(secs()[k].image,true)?secs()[k].image:'photo/logo.ico',mode:secs()[k].hide?'hide':'on',own:true}:{id:k,name:cardName(k),image:cardImage(k),mode:modeOf(k)})
VIEWS.sections={title:'الأقسام',sub:'بطاقات الصفحة الرئيسية: الاسم والصورة والظهور والترتيب',draw(body){
 const list=h('div',{class:'list'}),tools=h('div',{class:'row'})
 body.append(tools,list)
 function fill(){
  tools.replaceChildren(btn('إضافة قسم جديد','plus',()=>edit(newSection),'primary'),btn('ترتيب الأقسام','sort',()=>edit(orderSections)))
  list.replaceChildren(...homeItems().map(x=>{
   const quick=select(MODES.filter(m=>!x.own||m.value!=='stop').map(m=>[m.value,m.label]),x.mode,async v=>{
    if(v==='stop')return edit(()=>{const e=cardEditor(x.id);e.dirtyFrom=clone(e.value);e.value.mode='stop';e.focus='mode';return e})
    quick.disabled=true
    const r=await commit([x.own?{do:'section',id:x.id,set:{hide:v==='hide'}}:{do:'card',key:x.id,set:{mode:v}}],'«'+x.name+'»: '+MODES.find(m=>m.value===v).label);if(!r)fill()
   },{class:'state '+(x.mode==='on'?'ok':x.mode),'aria-label':'حالة '+x.name})
   const n=x.own?S.products.filter(p=>p.category===x.id).length:x.id==='devices'||x.id==='player'?-1:S.products.filter(p=>p.category===Object.keys(CARD_OF).find(c=>CARD_OF[c]===x.id)).length
   return h('div',{class:'item'+(x.mode==='on'?'':' dim')},h('button',{type:'button',class:'item-main',onclick:()=>edit(()=>x.own?sectionEditor(x.id):cardEditor(x.id))},h('img',{src:x.image,alt:''}),h('span',{class:'item-text'},h('b',{},x.name),n>=0?h('small',{},n?nth(n,'منتج واحد','منتجان','منتجات','منتجًا'):'بلا منتجات بعد'):x.id==='player'?h('small',{},'يفتح مشغل الميزو'):h('small',{},'أصناف وأجهزة'))),quick)
  }),h('div',{class:'row'},btn('حجم شعارات الأقسام','image',()=>edit(logosEditor),'small'),btn('أزرارك العائمة في الموقع','grid',()=>edit(fabsEditor),'small')))
 }
 fill();return fill
}}
const orderSections=()=>orderEditor({title:'ترتيب الأقسام',sub:'كما تظهر في الصفحة الرئيسية',page:['index'],back:orderSections,items:homeItems(),save:v=>({do:'cards.order',keys:v}),
 overlay:(s,v)=>({...s,cards:{...s.cards,_order:v.filter(k=>C.HOME_CARDS[k])},content:{...s.content,order:{...(s.content.order||{}),'index-cards':v.map(k=>'index.card.'+(k==='player'?'web-player':k))}}})})
/** تعديلات قديمة على البطاقة نفسها (اسم أو صورة من الاستوديو السابق) لا تغطي ما يكتبه المدير هنا. */
function clearCard(content,k){
 const key='index.card.'+(k==='player'?'web-player':k),el={...(content.elements||{})}
 for(const [id,gone] of [[key+'.title',['text','hide']],[key+'.image',['src','hide']],[key,['hide']]])if(el[id]){el[id]={...el[id]};for(const g of gone)delete el[id][g]}
 return {...content,elements:el}
}
function cardEditor(k){
 const c=C.homeCard(S.cards,k),cat=Object.keys(CARD_OF).find(x=>CARD_OF[x]===k)
 const own=((S.content.elements||{})['index.card.'+(k==='player'?'web-player':k)+'.title']||{}).text,pic=((S.content.elements||{})['index.card.'+(k==='player'?'web-player':k)+'.image']||{}).src
 return {title:own||c.name,sub:'قسم في الصفحة الرئيسية',page:['index'],reload:()=>cardEditor(k),mark:doc=>[doc.querySelector('.main-category-card.'+(k==='player'?'web-player':k))],
  value:{name:own||c.name,image:pic||c.image||'',mode:modeOf(k),reason:c.reason||''},
  draw(body,v){
   const why=field('الرسالة التي تظهر على القسم',input(v.reason,x=>{v.reason=x;touch()},{maxLength:120,placeholder:'مثال: سيتوفر قريبًا'}));why.hidden=v.mode!=='stop'
   const box=card('الظهور','eye',tiles(MODES,v.mode,x=>{v.mode=x;why.hidden=x!=='stop';touch()},'three'),why);box.dataset.part='mode'
   body.append(box,card('الاسم والصورة','image',field('اسم القسم',input(v.name,x=>{v.name=x;touch()},{maxLength:60})),
    group('صورة القسم',picture({src:v.image||cardImage(k),onPick:async()=>{const x=await M.pick({max:512,limit:90000,title:'صورة القسم'});if(x){v.image=x;touch()}return x}}))))
   if(k==='player'&&v.image)body.append(btn('إرجاع شعار مشغل الميزو الأصلي','undo',()=>{v.image='';touch(true)},'small'))
   body.append(h('div',{class:'row'},cat?btn('منتجات هذا القسم','box',async()=>{if(await leave()){E=null;find.cat=cat;find.q='';tab='products';P.mark(null);drawPanel();P.show(LIST_OF[cat])}}):k==='devices'?btn('إدارة الأجهزة','box',()=>edit(()=>devicesEditor(),{tab:'products'})):null))
  },
  overlay:(s,v)=>({...s,content:clearCard(s.content,k),cards:{...s.cards,[k]:{...(s.cards[k]||{}),name:v.name.trim()||c.name,...(v.image?{image:v.image}:k==='player'?{image:''}:{}),enabled:v.mode==='on',hidden:v.mode==='hide',reason:v.reason}}}),
  ops(v,b){
   const set={}
   if(v.name.trim()!==b.name){if(!v.name.trim())throw bad('اكتب اسم القسم.');set.name=v.name}
   if(v.image!==b.image)set.image=v.image
   if(v.mode!==b.mode)set.mode=v.mode
   if(v.reason!==b.reason)set.reason=v.reason
   return Object.keys(set).length?[{do:'card',key:k,set}]:[]
  }}
}
function sectionForm(body,v){
 body.append(card('الاسم والصورة','image',field('اسم القسم',input(v.name,x=>{v.name=x;touch()},{maxLength:60,placeholder:'مثال: اشتراكات الألعاب'})),
  group('صورة القسم',picture({src:v.image,onPick:async()=>{const x=await M.pick({max:512,limit:90000,title:'صورة القسم'});if(x){v.image=x;touch()}return x}})),
  field('نص فوق المنتجات (اختياري)',area(v.desc,x=>{v.desc=x;touch()},{rows:3,maxLength:1500}))),
  card('الظهور','eye',tiles(MODES.filter(m=>m.value!=='stop'),v.hide?'hide':'on',x=>{v.hide=x==='hide';touch()})))
}
const sectionOverlay=(s,id,v)=>({...s,content:{...s.content,sections:{...(s.content.sections||{}),[id]:{name:v.name.trim()||'قسم جديد',image:v.image,desc:v.desc,...(v.hide?{hide:true}:{})}}}})
function sectionEditor(id){
 const x=secs()[id]
 if(!x)return null
 return {title:x.name,sub:'قسم أضفته إلى الموقع',page:[P.page===id?id:'index'],reload:()=>sectionEditor(id),mark:doc=>[doc.querySelector('[data-extra="'+id+'"]')],
  value:{name:x.name||'',image:x.image||'',desc:x.desc||'',hide:!!x.hide},
  draw(body,v){
   sectionForm(body,v)
   const mine=S.products.filter(p=>p.category===id)
   body.append(card('منتجات القسم','box',mine.length?h('div',{class:'list'},mine.map(productRow)):note('لا توجد منتجات في هذا القسم بعد.'),btn('إضافة منتج إلى هذا القسم','plus',()=>edit(()=>newProduct(id),{tab:'products'}),'small')),
    btn('حذف القسم','trash',async()=>{
     if(mine.length)return toast('في هذا القسم منتجات. احذفها أولًا، أو اختر «مخفي» بدل الحذف.',null,'bad')
     if(await ask({title:'حذف قسم «'+x.name+'»؟',text:'تختفي بطاقته من الصفحة الرئيسية، ويمكنك التراجع من السجل.',buttons:[{label:'حذف القسم',value:'yes',cls:'danger',icon:'trash'},{label:'إلغاء',value:''}]})!=='yes')return
     if(await commit([{do:'section.del',id}],'حُذف قسم «'+x.name+'»')){E=null;P.mark(null);drawPanel();P.show('index')}
    },'danger'))
  },
  overlay:(s,v)=>sectionOverlay(s,id,v),
  ops(v,b){const set={};if(!v.name.trim())throw bad('اكتب اسم القسم.');for(const k of ['name','image','desc','hide'])if(v[k]!==b[k])set[k]=v[k];return Object.keys(set).length?[{do:'section',id,set}]:[]}}
}
function newSection(){
 const id='sec_'+hex().slice(0,12)
 return {title:'قسم جديد',sub:'بطاقة في الصفحة الرئيسية، ولها صفحة تضع فيها منتجاتك',isNew:true,page:['index'],done:'أُضيف القسم. أضف إليه الآن منتجاته',mark:doc=>[doc.querySelector('[data-extra="'+id+'"]')],
  value:{name:'',image:'',desc:'',hide:false},draw:sectionForm,overlay:(s,v)=>sectionOverlay(s,id,v),
  ops(v){if(!v.name.trim())throw bad('اكتب اسم القسم.');if(!v.image)throw bad('اختر صورة للقسم.');return [{do:'section',id,set:{name:v.name,image:v.image,desc:v.desc,hide:v.hide}}]},
  saved(){const next=sectionEditor(id);if(next)open(next);else{E=null;drawPanel()}}}
}
function logosEditor(){
 const now=P.logoSize(live())
 return {title:'حجم شعارات الأقسام',sub:'حجم واحد لكل الشعارات في الصفحة الرئيسية',page:['index'],reload:logosEditor,value:{size:now},
  draw(body,v){const out=h('output',{},v.size+' بكسل'),r=h('input',{type:'range',min:40,max:160,value:v.size,oninput:e=>{v.size=+e.target.value;out.textContent=v.size+' بكسل';touch()}});body.append(card('','',group('الحجم',r),out))},
  overlay(s,v){const el={...(s.content.elements||{})};for(const k of [...C.homeKeys(s.cards).map(x=>x==='player'?'web-player':x),...Object.keys(s.content.sections||{})])el['index.card.'+k+'.image']={...(el['index.card.'+k+'.image']||{}),pic:v.size};return {...s,content:{...s.content,elements:el}}},
  ops:v=>[{do:'logos',size:v.size}]}
}
const FABS={adminBroadcastFab:'إرسال الإشعارات',adminStudioFab:'استوديو الميزو',adminSecurityBtn:'غرفة المراقبة والأمان',adminReportsBtn:'التقارير ولوحة الإدارة',adminPurchasesBtn:'المشتريات والمخزون',adminUsersIntelBtn:'مركز العملاء'}
const FABS_DEFAULT={right:['adminSecurityBtn','adminStudioFab','adminBroadcastFab'],left:['adminUsersIntelBtn','adminPurchasesBtn','adminReportsBtn']}
function fabsEditor(){
 const saved=S.layout||{},seen=new Set(),value={right:[],left:[]}
 for(const src of [saved,FABS_DEFAULT])for(const s of ['right','left'])for(const id of Array.isArray(src[s])?src[s]:[])if(FABS[id]&&!seen.has(id)){seen.add(id);value[s].push(id)}
 return {title:'أزرارك العائمة في الموقع',sub:'تظهر لك وحدك وأنت داخل بحساب المدير',value,reload:fabsEditor,done:'حُفظ ترتيب أزرارك',
  draw(body,v){
   for(const [s,label,other,where] of [['right','الجهة اليمنى','left','نقل إلى اليسار'],['left','الجهة اليسرى','right','نقل إلى اليمين']]){
    const box=card(label,'');body.append(box)
    if(!v[s].length)box.append(note('لا توجد أزرار في هذه الجهة.'))
    v[s].forEach((id,i)=>{
     const move=by=>{v[s].splice(i,1);v[s].splice(i+by,0,id);touch(true)},up=iconBtn('up','إلى الأعلى',()=>move(-1),'small'),down=iconBtn('down','إلى الأسفل',()=>move(1),'small')
     up.disabled=!i;down.disabled=i===v[s].length-1
     box.append(h('div',{class:'item'},h('span',{class:'item-text'},h('b',{},FABS[id])),h('div',{class:'move'},btn(where,'',()=>{v[s].splice(i,1);v[other].push(id);touch(true)},'small ghost'),up,down)))
    })
   }
  },ops:v=>[{do:'fabs',right:v.right,left:v.left}]}
}

// ====================================================================================== النصوص
// كل نص يراه الزبون مجرود في studio-texts.js (scripts/studio-texts.cjs)، وما ليس فيه يُعدَّل بالضغط عليه في المعاينة
const ITEMS=T.items.map(([o,...at])=>({o,at,key:plain(o)})),BY=new Map(ITEMS.map(x=>[x.o,x]))
const hasHole=o=>/\{\d\}/.test(o)
const TPL=C.dictionaryOf({texts:ITEMS.filter(x=>hasHole(x.o)).map(x=>({o:x.o,t:x.o}))})
const entryOf=o=>(S.content.texts||[]).find(x=>x&&C.norm(x.o)===o)
/** النص كما ظهر في الصفحة ← مفتاحه في القائمة («المجموع: 14 شهرًا» ← «المجموع: {1}»). */
function textKey(raw){
 const t=C.norm(raw)
 if(BY.has(t)||entryOf(t))return t
 const hit=C.findText(TPL,t)
 return hit?hit.x.o:t
}
/** نصوص ثابتة أخرى يطابقها قالب فيه {1} صدفةً: يتجاهلها المحرك. */
function lookalikes(o){
 const d=C.dictionaryOf({texts:[{o,t:o}]})
 return ITEMS.filter(x=>x.o!==o&&x.o.length<=300&&!hasHole(x.o)&&C.findText(d,x.o)).map(x=>x.o).slice(0,40)
}
let old={v:null,list:[]}
const oldTexts=()=>{if(old.v!==S.content)old={v:S.content,list:P.oldTexts(live())};return old.list}
function changedTexts(){
 const a=oldTexts().map(x=>({o:C.norm(x.o),x:{o:x.o,t:x.t},legacy:{key:x.key,parts:x.parts}}))
 return a.concat((S.content.texts||[]).filter(x=>x&&x.o).map(x=>({o:C.norm(x.o),x})))
}
const holes=t=>String(t).split(/(\{\d\})/).map(p=>/^\{\d\}$/.test(p)?h('span',{class:'hole'},p):p)
const words={q:'',place:'',limit:60}
VIEWS.texts={title:'النصوص',sub:'اضغط على النص في المعاينة، أو ابحث عنه هنا',draw(body){
 const list=h('div',{class:'list'}),place=h('div',{})
 const search=h('div',{class:'search'},icon('search'),input(words.q,v=>{words.q=v;words.limit=60;fill()},{type:'search',placeholder:'ابحث عن أي كلمة تراها في الموقع',enterKeyHint:'search'}))
 body.append(search,place,list,h('div',{class:'row'},btn('إضافة نص إلى صفحة','plus',()=>edit(()=>newBlock('text'))),btn('أرقام وروابط التواصل','phone',()=>edit(contactEditor))))
 function fill(){
  const changed=changedTexts(),mine=new Map(changed.map(x=>[x.o,x])),q=plain(words.q)
  place.replaceChildren(select([['','كل نصوص الموقع ('+ITEMS.length+')'],['*','النصوص التي غيّرتها ('+changed.length+')'],{group:'حسب المكان',options:T.places.map((p,i)=>[String(i),p[1]])}],words.place,v=>{words.place=v;words.limit=60;fill()},{'aria-label':'المكان'}))
  const extra=changed.filter(x=>!BY.has(x.o)).map(x=>({o:x.o,at:[],key:plain(x.o)}))
  let all=[...extra,...ITEMS]
  if(words.place==='*')all=changed.map(x=>BY.get(x.o)||{o:x.o,at:[],key:plain(x.o)})
  else if(words.place!=='')all=all.filter(x=>x.at.includes(+words.place))
  if(q)all=all.filter(x=>x.key.includes(q)||mine.has(x.o)&&plain(mine.get(x.o).x.t||'').includes(q))
  list.replaceChildren(...all.slice(0,words.limit).map(x=>textRow(x,mine.get(x.o))))
  if(!all.length)list.append(words.place==='*'&&!q?empty('لم تغيّر أي نص بعد.','text'):empty('لا يوجد نص بهذه الكلمة. جرّب كلمة واحدة من النص.','search'))
  if(all.length>words.limit)list.append(btn('عرض المزيد ('+(all.length-words.limit)+')','down',()=>{words.limit+=120;fill()}))
 }
 fill();return fill
}}
function textRow(item,mine){
 const x=mine&&mine.x,now=x&&x.t!=null?x.t:item.o
 return h('button',{type:'button',class:'item text-item',onclick:()=>edit(()=>textEditor(item.o,{legacy:mine&&mine.legacy}))},h('b',{},holes(now)),x&&x.t!=null&&C.norm(x.t)!==item.o?h('s',{},item.o):null,
  h('span',{class:'tags'},x?h('span',{class:'tagx '+(x.hide?'gray':'')},x.hide?'مخفي':'غيّرته'):null,h('small',{},item.at.length?item.at.slice(0,3).map(i=>T.places[i][1]).join(' · ')+(item.at.length>3?' · وغيرها':''):'نص في الموقع')))
}
const textValue=x=>({t:x.t==null?C.norm(x.o):x.t,hide:!!x.hide,size:x.size||null,color:x.color||''})
function textOp(o,v){
 const t=v.t.split('\n').map(C.norm).join('\n').trim(),op={o}
 if(t&&t!==o)op.t=t
 if(v.hide)op.hide=true
 if(v.size)op.size=v.size
 if(v.color)op.color=v.color
 return op
}
function textEditor(o,{legacy,size,parts,button,stay}={}){
 o=C.norm(o)
 const item=BY.get(o),places=item?item.at.map(i=>T.places[i]):[],entry=entryOf(o)
 if(!legacy&&!entry){const x=oldTexts().find(y=>C.norm(y.o)===o);if(x)legacy={key:x.key,parts:x.parts}}
 const was=entry||(legacy?{o,t:((S.content.elements||{})[legacy.key]||{}).text}:{o})
 if(was.t!=null&&C.norm(was.t)===o&&!was.t.includes('\n'))delete was.t
 const only=k=>places.length>0&&places.every(p=>p[0]===k),message=only('wa'),tabTitle=only('titles')
 const page=stay?null:P.where(o,places.map(p=>p[2]).filter(Boolean),live()),visible=stay||!!page
 const rest=(legacy?legacy.parts.slice(1):[]).map(C.norm).filter(x=>x&&x!==o&&/[\p{L}\p{N}]/u.test(x))
 return {title:message?'سطر من رسالة واتساب':tabTitle?'اسم الصفحة في المتصفح':button?'تعديل اسم الزر':'تعديل النص',sub:places.length?'يظهر في: '+places.map(p=>p[1]).join('، '):'نص في الموقع',text:o,page,
  reload:()=>textEditor(o,{size,parts,button,stay:true}),mark:doc=>P.textPlaces(doc,o),value:textValue(was),
  draw(body,v){
   const list=[...new Set(o.match(/\{\d\}/g)||[])],lost=note('','warn'),sample=h('div',{class:'sample'})
   const check=()=>{
    const gone=list.filter(x=>!v.t.includes(x));lost.hidden=!gone.length||v.hide
    lost.textContent='حذفت '+gone.join(' و')+' من النص، فلن تظهر المعلومة التي كانت مكانه (مثل الاسم أو الرقم أو السعر).'
    sample.replaceChildren(v.hide?'(مخفي)':(v.t.trim()||o).replace(/\{\d\}/g,'…'));sample.style.cssText=v.hide?'color:var(--muted)':(v.size?'font-size:'+v.size+'px;':'')+(v.color?'color:'+v.color:'')
   }
   const main=card('','')
   if(list.length||entry||legacy)main.append(group('النص الأصلي',h('div',{class:'origin'},holes(o))))
   main.append(field(entry||legacy||list.length?'النص الجديد':'النص',area(v.t,x=>{v.t=x;check();touch()},{maxLength:3000,rows:o.length>90?4:2})))
   if(list.length)main.append(note('الرمز '+list.join(' و')+' يمتلئ تلقائيًا (مثل الاسم أو الرقم أو السعر). اتركه في المكان المناسب من الجملة.'))
   main.append(lost)
   if(!visible||list.length)main.append(group(visible?'مثال':'هكذا سيظهر',sample))
   body.append(main)
   check()
   if(!message&&!tabTitle)body.append(card('الشكل','edit',group('حجم الخط',stepper({value:v.size,base:()=>size||P.fontOf(o)||16,min:8,max:90,unit:' بكسل',onChange:n=>{v.size=n;check();touch()}})),group('اللون',color({value:v.color,base:P.colorOf(o),onChange:c=>{v.color=c;check();touch()}}))))
   if(!tabTitle)body.append(card('','',toggle(message?'حذف هذا السطر من الرسالة':'إخفاء هذا النص',v.hide,x=>{v.hide=x;check();touch()},message?'':'إن كان النص اسم زر، اختفى الزر كله.')))
   const near=[...new Set((parts||[]).map(textKey))].filter(x=>x!==o)
   if(near.length)body.append(card('نصوص أخرى في المكان نفسه','text',h('div',{class:'list'},near.map(x=>h('button',{type:'button',class:'item text-item',onclick:()=>edit(()=>textEditor(x,{parts,stay:true}))},h('b',{},holes((entryOf(x)||{}).t||x)))))))
   if(entry||legacy)body.append(btn('إرجاع النص الأصلي','undo',async()=>{const r=await commit([{do:'text',o,...(legacy?{legacy:legacy.key}:{})}],'عاد النص إلى أصله');if(r)reload()},'wide'))
  },
  overlay(s,v){
   if(!dirty())return s
   const op=textOp(o,v),el={...(s.content.elements||{})},hide=new Set([o,...rest])
   if(legacy&&el[legacy.key]){el[legacy.key]={...el[legacy.key]};delete el[legacy.key].text}
   const texts=(s.content.texts||[]).filter(x=>!hide.has(C.norm(x.o)))
   if(Object.keys(op).length>1)texts.push({...op,...(hasHole(o)?{n:lookalikes(o)}:{})})
   for(const x of rest)texts.push({o:x,hide:true})
   return {...s,content:{...s.content,elements:el,texts}}
  },
  ops(v){
   const op=textOp(o,v)
   if(!v.t.trim()&&!v.hide)throw bad('اكتب النص، أو اختر «إخفاء هذا النص».')
   if(hasHole(o)&&Object.keys(op).length>1)op.n=lookalikes(o)
   const out=[{do:'text',...op,...(legacy?{legacy:legacy.key}:{})}]
   // فقرة قديمة كانت من عدة أجزاء وصارت نصًا واحدًا: بقية أجزائها تبقى مخفية كما كانت
   if(legacy)for(const x of rest)out.push({do:'text',o:x,hide:true})
   return out
  }}
}
function contactEditor(){
 const box=document.implementation.createHTMLDocument('');box.body.innerHTML=MZTemplates.index.markup
 const links=[...box.querySelectorAll('footer .social-icons a')].map((a,i)=>((S.content.elements||{})['global.contact'+i]||{}).href||a.getAttribute('href')||'')
 const value={phone:links[0].replace(/^tel:/,''),facebook:links[1],whatsapp:links[2].replace(/^https:\/\/wa\.me\//,'')}
 return {title:'أرقام وروابط التواصل',sub:'الأيقونات أسفل كل صفحة',page:['index'],reload:contactEditor,mark:doc=>[doc.querySelector('footer .social-icons')],value,
  draw(body,v){
   const one=(k,label,props)=>field(label,input(v[k],x=>{v[k]=x;touch()},{dir:'ltr',...props}))
   body.append(card('','',one('phone','رقم الاتصال',{inputMode:'tel',maxLength:20}),one('whatsapp','رقم الواتساب',{inputMode:'tel',maxLength:20}),one('facebook','رابط صفحة فيسبوك',{type:'url',maxLength:300})),note('هذه الأيقونات للتواصل العام. أرقام استقبال الطلبات والدفع تُدار من لوحة المدير، في قسم «المناوبات والدفع».'))
  },
  ops(v,b){
   const op={do:'contact'}
   if(v.phone!==b.phone){if(!/^\+?\d{6,15}$/.test(v.phone.replace(/[\s-]/g,'')))throw bad('رقم الاتصال غير صحيح.');op.phone=v.phone}
   if(v.whatsapp!==b.whatsapp){if(!/^\+?\d{8,15}$/.test(v.whatsapp.replace(/[\s-]/g,'')))throw bad('رقم الواتساب غير صحيح.');op.whatsapp=v.whatsapp}
   if(v.facebook!==b.facebook){if(!/^https:\/\/\S+$/i.test(v.facebook.trim()))throw bad('رابط فيسبوك يجب أن يبدأ بـ https://');op.facebook=v.facebook}
   return Object.keys(op).length>1?[op]:[]
  }}
}

// ====================================================================================== إضافات المدير على الصفحات
const KINDS=[{value:'text',label:'نص',icon:'text'},{value:'image',label:'صورة',icon:'image'},{value:'button',label:'زر',icon:'link'},{value:'ad',label:'إعلان',icon:'gift'}]
const PAGE_NAMES=()=>[['index','الصفحة الرئيسية'],['iptv',cardName('iptv')],['smart',cardName('smart')],['vip',cardName('vip')],['devices',cardName('devices')],...Object.entries(secs()).filter(([k])=>C.isSec(k)).map(([k,x])=>[k,x.name]),['server-details','كل صفحات السيرفرات'],['app-details','كل صفحات المشغلات'],['vip-details','كل صفحات باقات VIP']]
const pageName=k=>(PAGE_NAMES().find(x=>x[0]===k)||['','صفحة محذوفة'])[1]
const firstOf=page=>{const c=Object.keys(C.details).find(k=>C.details[k]===page),p=c&&S.products.find(x=>x.category===c);return p?p.id:''}
/** رابط بلا كتابة: صفحة من الموقع أو منتج، أو رابط آخر يكتبه المدير. */
function linkField(label,v){
 const pages=PAGE_NAMES().filter(([k])=>!P.isDetail(k)).map(([k,n])=>[C.isSec(k)?'section.html?s='+k:k+'.html',n]).concat([['player.html','مشغل الميزو']])
 const goods=S.products.map(p=>[C.detailsOf(p.category)+'.html?id='+encodeURIComponent(p.id),p.name]),known=[...pages,...goods].some(x=>x[0]===v.href)
 let own=!!v.href&&!known
 const box=h('div',{class:'st-field'}),text=input(own?v.href:'',x=>{v.href=x.trim();touch()},{dir:'ltr',type:'url',placeholder:'https://…',maxLength:600,hidden:!own})
 box.append(h('span',{class:'st-label'},label),select([['','لا يفتح شيئًا'],{group:'صفحات الموقع',options:pages},{group:'المنتجات',options:goods},['*','رابط آخر أكتبه بنفسي']],own?'*':v.href,x=>{own=x==='*';v.href=own?text.value.trim():x;text.hidden=!own;if(own)text.focus();touch()}),text)
 return box
}
const KEEP={text:['text'],image:['src','href','pic','text'],button:['label','href'],ad:['text','body','src','label','href','pic']}
function blockOut(v){
 const x={page:v.page,kind:v.kind}
 for(const k of [...KEEP[v.kind],'size','color','align'])if(v[k]!=null&&v[k]!=='')x[k]=v[k]
 if(v.at!=null)x.at=v.at
 if(v.n!=null)x.n=v.n
 return x
}
function blockForm(body,v,ed){
 if(ed.isNew)body.append(card('ماذا تريد أن تضيف؟','plus',tiles(KINDS,v.kind,x=>{v.kind=x;touch(true)},'four')))
 const c=card(ed.isNew?'المحتوى':'','edit'),pic=(label)=>group(label,picture({src:v.src,onPick:async()=>{const x=await M.pick({max:1000,limit:150000,title:'الصورة'});if(x){v.src=x;touch()}return x},...(v.kind==='ad'?{onClear:()=>{v.src='';touch()}}:{})}))
 if(v.kind==='text')c.append(field('النص',area(v.text,x=>{v.text=x;touch()},{rows:4,maxLength:3000,placeholder:'اكتب ما تريد أن يقرأه الزبون'})))
 if(v.kind==='image')c.append(pic('الصورة'),linkField('عند الضغط عليها تفتح',v))
 if(v.kind==='button')c.append(field('اسم الزر',input(v.label,x=>{v.label=x;touch()},{maxLength:80,placeholder:'مثال: اطلب الآن'})),linkField('عند الضغط عليه يفتح',v))
 if(v.kind==='ad')c.append(field('العنوان',input(v.text,x=>{v.text=x;touch()},{maxLength:200})),field('الكلام (اختياري)',area(v.body,x=>{v.body=x;touch()},{rows:3,maxLength:3000})),pic('الصورة (اختياري)'),field('اسم الزر (اختياري)',input(v.label,x=>{v.label=x;touch()},{maxLength:80,placeholder:'المزيد'})),linkField('الزر يفتح',v))
 body.append(c)
 const spots=P.spots(v.page,live()),val=x=>x==null?'end':String(x)
 if(!spots.some(s=>s.at===v.at))v.at=null
 body.append(card('المكان','grid',field('الصفحة',select(PAGE_NAMES(),v.page,x=>{v.page=x;v.at=null;P.show(x,P.isDetail(x)?firstOf(x):'');touch(true);P.mark(ed.mark)})),field('الموضع في الصفحة',select(spots.map(s=>[val(s.at),s.label]),val(v.at),x=>{v.at=x==='end'?null:+x;touch();setTimeout(()=>P.mark(ed.mark),60)}))))
 const look=card('الشكل','edit')
 if(v.kind!=='image')look.append(group('حجم الخط',stepper({value:v.size,base:()=>16,min:8,max:90,unit:' بكسل',onChange:n=>{v.size=n;touch()}})),group('لون الخط',color({value:v.color,onChange:x=>{v.color=x;touch()}})))
 if(v.kind==='image'||v.kind==='ad')look.append(group('عرض الصورة',stepper({value:v.pic,base:()=>300,min:24,max:1200,step:10,unit:' بكسل',onChange:n=>{v.pic=n;touch()}})))
 look.append(group('المحاذاة',tiles([{value:'right',label:'يمين'},{value:'',label:'وسط'},{value:'left',label:'يسار'}],v.align||'',x=>{v.align=x;touch()},'three')))
 body.append(look)
 if(!ed.isNew)body.append(btn('حذف من الموقع','trash',async()=>{if(await commit([{do:'block.del',id:ed.block}],'حُذفت الإضافة من الموقع')){E=null;P.mark(null);drawPanel();repaint()}},'danger'))
}
const blockOps=id=>v=>{
 if(v.kind==='text'&&!v.text.trim())throw bad('اكتب النص.')
 if(v.kind==='image'&&!v.src)throw bad('اختر الصورة.')
 if(v.kind==='button'&&!v.label.trim())throw bad('اكتب اسم الزر.')
 if(v.kind==='button'&&!v.href)throw bad('اختر ما يفتحه الزر.')
 if(v.kind==='ad'&&!v.text.trim()&&!v.src)throw bad('اكتب عنوان الإعلان أو اختر صورته.')
 if(v.href&&!C.safe(v.href))throw bad('الرابط يجب أن يبدأ بـ https://')
 return [{do:'block',id,set:blockOut(v)}]
}
const blockOverlay=id=>(s,v)=>({...s,content:{...s.content,blocks:{...(s.content.blocks||{}),[id]:blockOut(v)}}})
const blockValue=b=>({page:b.page,kind:KEEP[b.kind]?b.kind:'text',text:b.text||'',body:b.body||'',src:b.src||'',href:b.href||'',label:b.label||'',pic:b.pic?+b.pic:null,size:b.size?+b.size:null,color:b.color||'',align:b.align==='center'?'':b.align||'',at:b.at==null?null:b.at,n:b.n})
function blockEditor(id){
 const b=(S.content.blocks||{})[id]
 if(!b)return null
 const kind=KINDS.find(k=>k.value===b.kind)||KINDS[0]
 return {title:kind.label+' أضفته أنت',sub:pageName(b.page),block:id,page:P.page===b.page?null:[b.page,P.isDetail(b.page)?firstOf(b.page):''],reload:()=>blockEditor(id),mark:doc=>[doc.querySelector('[data-block="'+id+'"]')],value:blockValue(b),draw:blockForm,overlay:blockOverlay(id),ops:blockOps(id)}
}
function newBlock(kind){
 const id='block.'+hex(),page=PAGE_NAMES().some(x=>x[0]===P.page)?P.page:'index'
 return {title:'إضافة إلى صفحة',sub:'نص أو صورة أو زر أو إعلان، في المكان الذي تختاره',isNew:true,block:id,page:[page,P.isDetail(page)?P.id||firstOf(page):''],mark:doc=>[doc.querySelector('[data-block="'+id+'"]')],done:'أُضيف إلى الموقع',
  value:blockValue({page,kind}),draw:blockForm,overlay:blockOverlay(id),ops:blockOps(id),saved(){const next=blockEditor(id);if(next){open(next,true);P.follow()}else{E=null;drawPanel()}}}
}
function blockList(kinds){
 const mine=Object.entries(S.content.blocks||{}).filter(([,b])=>b&&kinds.includes(b.kind)).sort(([,a],[,b])=>(b.n||0)-(a.n||0))
 return mine.map(([id,b])=>h('button',{type:'button',class:'item item-main',style:'padding:8px',onclick:()=>edit(()=>blockEditor(id))},b.src?h('img',{src:C.safe(b.src,true)?b.src:'photo/logo.png',alt:''}):icon((KINDS.find(k=>k.value===b.kind)||KINDS[0]).icon),h('span',{class:'item-text'},h('b',{},short(C.norm(b.text||b.label||(KINDS.find(k=>k.value===b.kind)||KINDS[0]).label),60)),h('small',{},(KINDS.find(k=>k.value===b.kind)||KINDS[0]).label+' · '+pageName(b.page)))))
}

// ====================================================================================== الصور
const imageEntry=o=>(S.content.images||[]).find(x=>x&&C.srcKey(x.o)===C.srcKey(o))
const imageName=o=>{const x=T.images.find(y=>C.srcKey(y[0])===C.srcKey(o));return x?x[1]:'صورة في الموقع'}
VIEWS.images={title:'الصور',sub:'أضف صورة أو إعلانًا إلى أي صفحة، أو غيّر صور الموقع',draw(body){
 function fill(){
  const mine=blockList(['image','ad','button','text']),known=T.images.map(x=>x[0]),more=(S.content.images||[]).map(x=>x.o).filter(o=>!known.some(k=>C.srcKey(k)===C.srcKey(o)))
  body.replaceChildren(h('div',{class:'row'},btn('إضافة صورة إلى صفحة','plus',()=>edit(()=>newBlock('image')),'primary'),btn('إضافة إعلان','gift',()=>edit(()=>newBlock('ad')))),
   ...(mine.length?[h('div',{class:'list-title'},'ما أضفته إلى الصفحات'),h('div',{class:'list'},mine)]:[]),
   h('div',{class:'list-title'},'صور الموقع الثابتة'),
   h('div',{class:'shots'},[...known,...more].map(o=>{const x=imageEntry(o);return h('button',{type:'button',class:'shot'+(x&&x.hide?' dim':''),onclick:()=>edit(()=>imageEditor(o))},h('img',{src:x&&x.src&&C.safe(x.src,true)?x.src:o,alt:''}),h('span',{},imageName(o)),x?h('span',{class:'tagx '+(x.hide?'gray':'')},x.hide?'مخفية':'غيّرتها'):null)})),
   note('صورة كل منتج تُغيَّر من «المنتجات»، وصورة كل قسم من «الأقسام».'))
 }
 fill();return fill
}}
function imageEditor(o,width){
 const x=imageEntry(o)||{},listed=T.images.find(y=>C.srcKey(y[0])===C.srcKey(o)),at=listed?[listed[2]]:null
 const places=doc=>[...doc.querySelectorAll('img')].filter(e=>!e.matches(C.OWN_IMAGES)&&C.srcKey(e.__mzi?e.__mzi.orig:e.getAttribute('src'))===C.srcKey(o))
 return {title:imageName(o),sub:'صورة ثابتة في الموقع',page:P.doc&&places(P.doc).length?null:at,reload:()=>imageEditor(o,width),mark:places,value:{src:x.src||'',hide:!!x.hide,w:x.w||null},
  draw(body,v){
   body.append(card('','',picture({src:v.src||o,onPick:async()=>{const s=await M.pick({max:900,limit:120000,title:imageName(o)});if(s){v.src=s;touch(true)}return s}})),
    card('الشكل','edit',group('عرض الصورة',stepper({value:v.w,base:()=>width||(places(P.doc)[0]||{}).offsetWidth||80,min:12,max:1200,step:2,unit:' بكسل',onChange:n=>{v.w=n;touch()}})),toggle('إخفاء الصورة من الموقع',v.hide,t=>{v.hide=t;touch()})))
   if(imageEntry(o))body.append(btn('إرجاع الصورة الأصلية','undo',async()=>{if(await commit([{do:'image',o}],'عادت الصورة إلى أصلها'))reload()},'wide'))
  },
  overlay(s,v){const x={o,...(v.src?{src:v.src}:{}),...(v.hide?{hide:true}:{}),...(v.w?{w:v.w}:{})},rest=(s.content.images||[]).filter(y=>C.srcKey(y.o)!==C.srcKey(o));return {...s,content:{...s.content,images:Object.keys(x).length>1?[...rest,x]:rest}}},
  ops:v=>[{do:'image',o:(imageEntry(o)||{}).o||o,...(v.src?{src:v.src}:{}),...(v.hide?{hide:true}:{}),...(v.w?{w:v.w}:{})}]}
}

// ====================================================================================== العروض
// العرض يعمل على الخادم (functions/offers.js): يبدأ وينتهي وحده، والسعر الأصلي يعود وحده
const DAY=86400000,LENGTHS=[['1','يوم واحد'],['3','3 أيام'],['7','أسبوع'],['14','أسبوعان'],['30','شهر'],['at','حتى وقت أحدده']]
const hasCut=o=>o.kind!=='months',hasGift=o=>o.kind==='months'||o.kind==='both' // عروض أول نسخة بلا kind: خصم
const offerWhat=o=>[hasCut(o)?'خصم '+o.percent+'%':'',hasGift(o)?monthsText(+o.bonus)+' مجانًا':''].filter(Boolean).join(' + ')
const offerBack=o=>[hasCut(o)?'تعود الأسعار إلى أصلها':'',hasGift(o)?'تُزال الأشهر المجانية':''].filter(Boolean).join('، و')+' فورًا.'
function offerOn(o){
 if(o.scope==='products'){const n=(o.productIds||[]).map(id=>(productOf(id)||{}).name||'منتج محذوف');return n.slice(0,3).join('، ')+(n.length>3?' و'+(n.length-3)+' غيرها':'')}
 return o.scope==='category'?'كل «'+catName(o.category)+'»':'كل المنتجات'
}
VIEWS.offers={title:'العروض',sub:'خصم أو أشهر مجانية أو الاثنان معًا، لمدة تحددها، ثم ينتهي وحده',draw(body){
 function fill(){
  body.replaceChildren(h('div',{class:'row'},btn('عرض جديد','plus',()=>edit(()=>offerEditor()),'primary')))
  if(!S.offers)return void body.append(note('تعذّر تحميل العروض. أعد فتح الاستوديو.','bad'))
  const open=S.offers.filter(o=>o.status==='active'||o.status==='scheduled'),done=S.offers.filter(o=>o.status==='ended'||o.status==='cancelled').slice(0,10)
  if(!open.length)body.append(empty('لا توجد عروض الآن.','tag'))
  for(const o of open){
   const on=o.status==='active',n=Object.values(o.applied||{}).reduce((a,x)=>a+x.length,0)
   body.append(card((o.name?o.name+': ':'')+offerWhat(o),'tag',h('p',{},'على '+offerOn(o)),h('p',{},h('span',{class:'tagx '+(on?'':'amber')},on?'يعمل الآن':'لم يبدأ بعد')),note((on?'':'يبدأ '+when(o.start)+'، و')+'ينتهي '+when(o.end)),
    o.combine===false?note('لا يُجمع مع عرض آخر على الاشتراك نفسه'):null,
    on?note('شمل '+nth(n,'اشتراكًا واحدًا','اشتراكين','اشتراكات','اشتراكًا')+(o.skipped?'، وتجاوز '+nth(o.skipped,'اشتراكًا واحدًا عليه عرض آخر أو لا يصلح له','اشتراكين عليهما عرض آخر أو لا يصلحان له','اشتراكات عليها عرض آخر أو لا تصلح له','اشتراكًا عليها عرض آخر أو لا تصلح له'):'')):null,o.durations&&o.durations.length?note('المدد: '+o.durations.map(normDur).join('، ')):null,
    btn(on?'إيقاف العرض الآن':'إلغاء العرض','block',async()=>{
     if(await ask({title:on?'إيقاف العرض الآن؟':'إلغاء العرض؟',text:on?offerBack(o):'لن يبدأ هذا العرض.',buttons:[{label:on?'إيقاف العرض':'إلغاء العرض',value:'yes',cls:'danger'},{label:'رجوع',value:''}]})!=='yes')return
     try{await S.offer({action:'stop',id:o.id});toast('توقف العرض')}catch(e){trace(e);toast(S.explain(e),null,'bad')}
    },'danger')))
  }
  if(done.length)body.append(fold('عروض انتهت ('+done.length+')',false,h('div',{class:'list'},done.map(o=>h('div',{class:'log'},h('div',{class:'log-text'},h('p',{},(o.name?o.name+': ':'')+offerWhat(o)+' على '+offerOn(o)),h('small',{},(o.status==='cancelled'?'أُوقف ':'انتهى ')+when(o.endedAt||o.end)+(o.note?' · '+o.note:''))))))))
 }
 fill();return fill
}}
function offerEditor(preset={}){
 const targets=[...S.products.map(p=>'p:'+p.id),...cats().map(c=>'c:'+c),'all'],start=targets.includes(preset.target)?preset.target:'c:iptv'
 const items=v=>v.target==='all'?S.products:v.target.startsWith('c:')?S.products.filter(p=>p.category===v.target.slice(2)):S.products.filter(p=>p.id===v.target.slice(2))
 const durs=v=>[...new Set(items(v).flatMap(p=>(p.plans||[]).map(x=>String(x.duration||'').trim())).filter(Boolean))]
 const times=v=>{const a=v.startMode==='at'&&v.startAt?Date.parse(v.startAt+':00+02:00'):Date.now();return {a,b:v.len==='at'?(v.endAt?Date.parse(v.endAt+':00+02:00'):0):a+Number(v.len)*DAY}}
 /** ما سيشمله العرض بالضبط، بنفس قواعد الخادم: كل جزء (الخصم، والأشهر المجانية) يُضاف إلى الاشتراك الذي ليس عليه مثله.
     meet: اشتراكات عليها عرض آخر ويمكن أن يجتمع معه، وkept: ما تركه المدير منها على عرضه وحده. */
 function apply(v){
  const out=[],p=hasCut(v)?Number(v.percent):0,g=hasGift(v)?Number(v.bonus):0;let skip=0,kept=0,meet=0
  for(const prod of items(v))for(const plan of prod.plans||[]){
   if(v.off.includes(String(plan.duration||'').trim()))continue
   const base=price(plan.price),months=durMonths(plan.duration)
   let to=p>=1&&p<=90&&base&&!plan.originalPrice?Math.round(base*(100-p)/100):0
   if(!(to>0&&to<base))to=0
   const free=g>=1&&g<=24&&months&&!bonusOf(plan)?g:0
   const met=(to||free)&&(plan.originalPrice||bonusOf(plan))
   if(met)meet++
   if(met&&!v.mix)kept++
   else if(to||free)out.push({prod,plan,months,to,free})
   else skip++
  }
  return {out,skip,kept,meet}
 }
 /** اسم الاشتراك كما سيقرؤه الزبون: «12 شهر + شهران مجانًا» إن اجتمع عليه الخصم والأشهر المجانية. */
 const planName=x=>{const n=x.to?x.free||C.offerMonths(x.plan):0;return normDur(x.plan.duration)+(n?' + '+monthsText(n)+' مجانًا':'')}
 const what=v=>v.target==='all'?'جميع الاشتراكات':v.target.startsWith('c:')?catName(v.target.slice(2)):(items(v)[0]||{}).name||''
 function compose(v){
  const {out}=apply(v),many=new Set(out.map(x=>x.prod.id)).size>1,{b}=times(v),name=v.name.trim()
  const sell=out.filter(x=>!C.stateOf(x.prod)),shown=sell.length?sell:out // لا يُعلن عن منتج «انتهت الكمية» أو مخفي
  const line=x=>'• '+(many?x.prod.name+' ('+planName(x)+')':planName(x))+': '+(x.to?x.plan.price+' ← '+x.to+' د.ل':(x.months+x.free)+' شهر بسعر '+normDur(x.plan.duration))
  const span=(LENGTHS.find(x=>x[0]===v.len&&x[0]!=='at')||[])[1]
  return {title:((hasCut(v)?'🔥 ':'🎁 ')+(name?name+': ':'')+offerWhat(v)+' على '+what(v)).slice(0,120),
   message:[...shown.slice(0,3).map(line),...(b?['⏳ '+(span?'مدة العرض '+span+'، ':'')+'وينتهي '+when(b)]:[]),'اطلب الآن قبل انتهاء العرض 🛒'].join('\n').replace(/[<>\\]/g,'').slice(0,400)}
 }
 const inRange=(n,max)=>Number.isInteger(+n)&&+n>=1&&+n<=max
 const missing=v=>hasCut(v)&&!inRange(v.percent,90)?'اكتب نسبة الخصم من 1 إلى 90.':hasGift(v)&&!inRange(v.bonus,24)?'اكتب عدد الأشهر المجانية من 1 إلى 24.':''
 const ready=v=>!missing(v)
 const where=v=>v.target.startsWith('p:')?[C.detailsOf((items(v)[0]||{}).category),v.target.slice(2)]:v.target.startsWith('c:')?[LIST_OF[v.target.slice(2)]||v.target.slice(2)]:['index']
 return {title:'عرض جديد',sub:'يبدأ وينتهي وحده، ويظهر للزبائن مع عدّاد للوقت',isNew:true,saveLabel:'تشغيل العرض',page:where({target:start}),
  value:{kind:'percent',percent:'',bonus:'2',target:start,off:[],mix:true,startMode:'now',startAt:'',len:'7',endAt:'',name:'',notify:true,title:'',message:'',mine:false},
  draw(body,v){
   const lines=h('div',{class:'preview-lines'}),tbox=input(v.title,x=>{v.title=x;v.mine=true;bar()},{maxLength:120}),mbox=area(v.message,x=>{v.message=x;v.mine=true;bar()},{rows:6,maxLength:400})
   const show=()=>{
    if(v.target.startsWith('p:'))setTimeout(()=>P.look('#plans-container'),90)
    const {out,skip,kept,meet}=apply(v),many=new Set(out.map(x=>x.prod.id)).size>1,shut=[...new Set(out.map(x=>x.prod))].filter(p=>C.stateOf(p)),half=v.kind==='both'?out.filter(x=>!x.to||!x.free).length:0
    mixBox.hidden=!ready(v)||!meet&&v.startMode!=='at'
    lines.replaceChildren(...(!ready(v)?[note(missing(v))]:out.length?[...out.slice(0,10).map(x=>h('p',{},(many?x.prod.name+' · ':'')+planName(x)+': ',x.to?[x.plan.price+' ← ',h('b',{},x.to+' د.ل')]:h('b',{},(x.months+x.free)+' شهر بسعر '+x.plan.price))),out.length>10?note('و'+(out.length-10)+' غيرها'):null]:[note('لا يوجد اشتراك يصلح لهذا العرض في اختيارك.','warn')]).filter(Boolean),
     ...(kept&&ready(v)?[note(nth(kept,'اشتراك واحد عليه عرض آخر، وسيبقى على عرضه وحده.','اشتراكان عليهما عرض آخر، وسيبقى كل منهما على عرضه وحده.','اشتراكات عليها عرض آخر، وستبقى على عروضها وحدها.','اشتراكًا عليها عرض آخر، وستبقى على عروضها وحدها.'))]:[]),
     ...(half&&ready(v)?[note(nth(half,'اشتراك واحد يأخذ','اشتراكان يأخذان','اشتراكات تأخذ','اشتراكًا تأخذ')+' جزءًا واحدًا فقط من العرض. السبب: الجزء الآخر موجود من قبل، أو المدة ليست بالأشهر.')]:[]),
     ...(skip&&ready(v)?[note('لن يشمل '+nth(skip,'اشتراكًا واحدًا','اشتراكين','اشتراكات','اشتراكًا')+'. السبب: '+(v.kind==='both'?'خصم وأشهر مجانية موجودة من قبل، أو لا يصلح لهما.':hasGift(v)?'أشهر مجانية موجودة من قبل، أو المدة ليست بالأشهر.':'خصم آخر موجود من قبل، أو السعر لا يقبل هذه النسبة.'))]:[]),
     ...(shut.length&&ready(v)?[note(shut.length===1&&!many?'حالة «'+shut[0].name+'» الآن «'+stateName(C.stateOf(shut[0]))+'»، فلا يستطيع الزبون شراءه حتى تعيده «متوفر».':'في اختيارك '+nth(shut.length,'منتج واحد لا يستطيع الزبون شراءه','منتجان لا يستطيع الزبون شراءهما','منتجات لا يستطيع الزبون شراءها','منتجًا لا يستطيع الزبون شراءها')+' الآن (انتهت الكمية أو غير متوفر أو مخفي)، فلن يُذكر في الإشعار.','warn')]:[]))
    if(!v.mine&&ready(v)){Object.assign(v,compose(v));tbox.value=v.title;mbox.value=v.message;mbox.dispatchEvent(new Event('mz'));mbox.style.height='auto';mbox.style.height=Math.max(mbox.scrollHeight+2,120)+'px'}
   }
   const set=(k,again)=>x=>{v[k]=x;show();if(again)drawBody();bar();repaint()}
   // يظهر فقط إن كان في الاختيار اشتراك عليه عرض آخر، أو كان العرض سيبدأ لاحقًا (قد يجد عرضًا وقتها)
   const mixBox=h('div',{class:'mix'},toggle('اجمعه مع أي عرض موجود',v.mix,set('mix'),'الاشتراك الذي عليه عرض آخر يأخذ الاثنين معًا. إن أوقفت هذا الخيار بقي على عرضه وحده.'))
   body.append(card('نوع العرض','tag',tiles([{value:'percent',label:'خصم على السعر',hint:'مثل 25%',icon:'tag'},{value:'months',label:'أشهر مجانية',hint:'مثل 12 + 2',icon:'gift'},{value:'both',label:'الاثنان معًا',hint:'خصم وأشهر مجانية',icon:'plus'}],v.kind,set('kind',true),'three'),
     hasCut(v)?field('نسبة الخصم %',number(v.percent,set('percent'),{maxLength:2,placeholder:'مثال: 25'})):null,
     hasGift(v)?field('عدد الأشهر المجانية',number(v.bonus,set('bonus'),{maxLength:2})):null),
    card('على ماذا؟','box',field('المنتج أو القسم',select([['all','كل المنتجات'],{group:'قسم كامل',options:cats().map(c=>['c:'+c,catName(c)])},...cats().map(c=>({group:catName(c),options:S.products.filter(p=>p.category===c).map(p=>['p:'+p.id,p.name])}))],v.target,x=>{v.target=x;v.off=[];v.mix=true;const [p,id]=where(v);P.show(p,id||'');show();drawBody();bar()})),
     durs(v).length>1?group('المدد التي يشملها',h('div',{class:'checks'},durs(v).map(d=>h('label',{class:'check'},h('input',{type:'checkbox',checked:!v.off.includes(d),onchange:e=>{v.off=e.target.checked?v.off.filter(x=>x!==d):[...v.off,d];show();bar();repaint()}}),normDur(d))))):null,
     mixBox,group('النتيجة',lines)),
    card('الوقت','clock',field('يبدأ',select([['now','الآن'],['at','في وقت أحدده']],v.startMode,set('startMode',true))),v.startMode==='at'?field('وقت البداية (بتوقيت ليبيا)',input(v.startAt,set('startAt'),{type:'datetime-local'})):null,
     field('مدة العرض',select(LENGTHS,v.len,set('len',true))),v.len==='at'?field('وقت النهاية (بتوقيت ليبيا)',input(v.endAt,set('endAt'),{type:'datetime-local'})):null,field('اسم العرض (اختياري)',input(v.name,set('name'),{maxLength:60,placeholder:'مثال: عرض رمضان'}))),
    card('إشعار الزبائن','bell',toggle('إرسال إشعار إلى كل الزبائن عند بدء العرض',v.notify,set('notify',true)),...(v.notify?[field('عنوان الإشعار',tbox),field('نص الإشعار',mbox,'يُكتب تلقائيًا، ويمكنك تعديله. إن بدأ العرض بعد منتصف الليل وصل الإشعار في العاشرة صباحًا.')]:[])))
   show()
  },
  overlay(s,v){
   if(!ready(v))return s
   const {out}=apply(v),end=times(v).b||Date.now()+DAY
   return {...s,products:s.products.map(p=>{const mine=out.filter(x=>x.prod.id===p.id);return mine.length?{...p,plans:p.plans.map(x=>{const y=mine.find(z=>z.plan===x);return y?putOffer(x,y.to,y.free,'x',end,+v.percent):x})}:p})}
  },
  async submit(v){
   const {out,kept,meet}=apply(v),{a,b}=times(v)
   if(!ready(v))throw bad(missing(v))
   if(!out.length)throw bad('لا يوجد اشتراك يصلح لهذا العرض في اختيارك.')
   if(v.startMode==='at'&&!(a>Date.now()))throw bad('اختر وقت بداية في المستقبل.')
   if(!(b>a+15*60000))throw bad('وقت النهاية يجب أن يكون بعد البداية بربع ساعة على الأقل.')
   if(v.notify&&(!v.title.trim()||!v.message.trim()))throw bad('اكتب عنوان الإشعار ونصه.')
   if(/[<>\\]/.test(v.title+v.message+v.name))throw bad('احذف من النص العلامات: < > \\')
   if(await ask({title:'تشغيل العرض؟',lines:[offerWhat(v)+' على '+nth(out.length,'اشتراك واحد','اشتراكين','اشتراكات','اشتراكًا'),(v.startMode==='at'?'يبدأ '+when(a):'يبدأ الآن')+'، وينتهي '+when(b),...(kept?['لا يُجمع مع العرض الموجود']:meet?['يجتمع مع العرض الموجود على '+nth(meet,'اشتراك واحد','اشتراكين','اشتراكات','اشتراكًا')]:[]),v.notify?'يصل إشعار إلى كل الزبائن':'بلا إشعار للزبائن'],buttons:[{label:'تشغيل العرض',value:'yes',cls:'primary',icon:'check'},{label:'رجوع',value:''}]})!=='yes')return false
   const all=!v.off.length
   const r=await S.offer({action:'create',offer:{kind:v.kind,percent:hasCut(v)?+v.percent:0,bonus:hasGift(v)?+v.bonus:0,scope:v.target==='all'?'all':v.target.startsWith('c:')?'category':'products',productIds:v.target.startsWith('p:')?[v.target.slice(2)]:[],category:v.target.startsWith('c:')?v.target.slice(2):'',durations:all?[]:durs(v).filter(d=>!v.off.includes(d)),start:v.startMode==='at'?a:0,end:b,name:v.name.trim(),combine:v.mix,notify:v.notify,title:v.notify?v.title.trim():'',message:v.notify?v.message.trim():''}})
   toast(r.scheduled?'حُفظ العرض، وسيبدأ في وقته':r.started?'العرض يعمل الآن على '+nth(r.applied,'منتج واحد','منتجين','منتجات','منتجًا'):'لم يُطبَّق العرض: لا يوجد اشتراك يصلح له',null,r.scheduled||r.started?'':'bad')
   E=null;tab='offers';P.mark(null);drawPanel();repaint()
   return true
  }}
}

// ====================================================================================== السجل
VIEWS.log={title:'سجل التعديلات',sub:'كل ما حفظته، ويمكنك التراجع عن أي تعديل',draw(body){
 function fill(){
  body.replaceChildren()
  if(!S.log)return void body.append(note('لا يمكن عرض السجل الآن. يعمل بعد نشر تحديث الخادم (دالة الحفظ وقواعد البيانات).','warn'))
  if(!S.log.length)return void body.append(empty('لا توجد تعديلات بعد. كل ما تحفظه من الآن سيظهر هنا.','clock'))
  for(const x of S.log){
   const lines=x.lines||['تعديل'],can=x.undone?Array.isArray(x.redo)&&x.redo.length:Array.isArray(x.undo)&&x.undo.length
   body.append(h('div',{class:'log'+(x.undone?' undone':'')},h('div',{class:'log-text'},lines.slice(0,4).map(l=>h('p',{},l)),lines.length>4?h('p',{},'و'+(lines.length-4)+' غيرها'):null,h('small',{},when(x.at)+(x.undone?' · تم التراجع عنه':''))),
    can?btn(x.undone?'إعادة':'تراجع',x.undone?'redo':'undo',()=>undo(x.id,x.undone),'small'):null))
  }
 }
 fill();return fill
}}

// ====================================================================================== البداية
let ready=false,later
S.onChange(part=>{
 if(!ready)return
 clearTimeout(later)
 later=setTimeout(()=>{
  bar();drawViewBar()
  if(P.id&&!productOf(P.id)&&!(E&&E.product===P.id&&E.isNew))P.show(LIST_OF[Object.keys(C.details).find(c=>C.details[c]===P.page)]||'index')
  if(!E){if(refresh)refresh()}
  else if(!busy&&!E.isNew&&E.reload&&!dirty()){const next=E.reload();if(!next)reload();else if(!same(next.value,E.base)||part==='products'&&E.product)open({...next,focus:''},true)}
  repaint()
 },60)
})
S.signedOut=x=>{signedOut=x;if(ready)bar()}
function stopped(e){
 const net=e&&e.kind==='net'
 $('cover-text').textContent=e&&e.kind?e.message:'تعذّر تحميل بيانات الموقع. تأكد من اتصال الإنترنت، ثم أعد المحاولة.'
 $('cover-act').replaceChildren(h('div',{class:'row'},btn(net||!e||!e.kind?'إعادة المحاولة':'الذهاب إلى الموقع',net||!e||!e.kind?'redo':'exit',()=>{if(net||!e||!e.kind)location.reload();else location.href='index.html'},'primary')))
}
async function start(){
 shell()
 try{const d=localStorage.getItem('mz.studio.device');P.device=d==='phone'||d==='desktop'?d:innerWidth>1500?'desktop':'phone'}catch(e){}
 try{
  await S.signIn()
  $('cover-text').textContent='جارٍ تحميل المنتجات والأقسام…'
  await Promise.all([S.load(),P.start({frame:$('canvas'),stage:$('stage'),state,pick:picked,hover,moved:drawViewBar,key:saveEditor})])
 }catch(e){if(!e.kind)console.error(e);return stopped(e)}
 // نبدأ من الصفحة التي جاء منها المدير
 const m=/^([\w-]+)\.html(?:\?(.*))?$/.exec(new URLSearchParams(location.search).get('from')||''),q=new URLSearchParams(m&&m[2]||'')
 const page=m?(m[1]==='section'&&secs()[q.get('s')]?q.get('s'):MZTemplates[m[1]]&&!['section','section-details'].includes(m[1])?m[1]:'index'):'index',id=q.get('id')||''
 ready=true;hover(null);drawPanel()
 if(P.isDetail(page)&&!productOf(id))P.show('index');else P.show(page,id)
 drawViewBar();P.render();$('cover').remove()
}
start()
})()
