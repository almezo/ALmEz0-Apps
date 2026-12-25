'use strict'
// حفظ استوديو الميزو (طلب المالك 2026-12-25): لا مسودة ولا نشر ولا إصدارات. كل نموذج في الاستوديو له «حفظ»،
// والحفظ عملية محددة على شيء واحد (منتج، نص، صورة، قسم…) تظهر في الموقع فوراً، وتُسجَّل في studioLog ومعها
// العملية العكسية، فيستطيع المالك التراجع عنها أو إعادتها. المالك وحده يستدعيها (studio.js requireOwner).
//
// الطلب: {ops:[{do:'...', ...}]} أو {undo:'رقم السجل'} أو {redo:'رقم السجل'}.
// كل القراءات قبل أي كتابة (شرط المعاملات): العمليات تعدّل نسخة في الذاكرة، والكتابة كلها في flush.
const {isDeepStrictEqual:equal}=require('node:util')
const {createHash}=require('node:crypto')

const HOME=['iptv','smart','vip','devices','player']
const PAGES=['index','iptv','smart','vip','devices','server-details','app-details','vip-details']
const CATS={iptv:'اشتراكات IPTV',smartApps:'مشغلات الشاشات',vip:'باقات VIP'}
const STATE={out:'انتهت الكمية',off:'غير متوفر',hide:'مخفي عن الزبائن'}
const CARD={on:'ظاهر',stop:'متوقف مع رسالة',hide:'مخفي عن الزبائن'}
const BLOCK={text:'نص',image:'صورة',button:'زر',ad:'إعلان'}
const LOG_DAYS=120
const plain=v=>JSON.parse(JSON.stringify(v))
const norm=v=>String(v==null?'':v).replace(/[\s\u00a0]+/g,' ').trim()
const sum=v=>createHash('sha1').update(v).digest('hex').slice(0,16) // بصمة قصيرة لمفتاح السجل
const cut=(v,n=40)=>{const t=norm(v);return t.length>n?t.slice(0,n-1)+'…':t}

module.exports=({owner,check,record,isSec,safeName,safeImage,validateApps,renameLinks,basePlans,keepOffers,reconcilePlans,normDur,FieldValue})=>{
 const idOk=v=>typeof v==='string'&&/^[\w-]{1,150}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v)
 const only=(x,keys)=>record(x)&&Object.keys(x).every(k=>keys.includes(k))
 const text=(v,max)=>typeof v==='string'&&v.length<=max
 const image=v=>safeImage(v)&&v.length<=460000
 const link=v=>text(v,600)&&/^(?:https:\/\/[^\s"'<>\\]+|tel:\+?\d+|(?:index|iptv|smart|vip|devices|server-details|vip-details|app-details|section|section-details|player)\.html(?:\?(?:id|s)=[\w%-]+)?)$/i.test(v)
 const num=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max
 const color=v=>typeof v==='string'&&/^#[\da-f]{6}$/i.test(v)

 function session(tx,db){
  const docs=new Map(),s={tx,db,renames:[],touched:false,content:null}
  const keep=(ref,snap)=>{const d={ref,had:snap.exists,data:snap.exists?snap.data():null,patch:{},gone:false};docs.set(ref.path,d);return d}
  s.doc=async path=>docs.get(path)||keep(db.doc(path),await tx.get(db.doc(path)))
  // نتيجة استعلام: نفس النسخة المعدّلة إن كانت عملية سابقة في هذا الطلب قد لمستها
  s.adopt=snap=>docs.get(snap.ref.path)||keep(snap.ref,snap)
  s.put=(d,field,value)=>{
   if(!d.data)d.data={}
   if(value===undefined){delete d.data[field];d.patch[field]=FieldValue.delete()}
   else{d.data[field]=value;d.patch[field]=value}
  }
  s.create=(d,data)=>{d.data=data;d.fresh=true;d.gone=false}
  s.remove=d=>{d.data=null;d.gone=true}
  s.open=async()=>{
   const pub=await s.doc('studioPublished/current')
   s.version=pub.data?Number(pub.data.version)||0:0
   s.content={elements:{},blocks:{},pages:{},order:{},theme:{},products:{},...(pub.data?structuredClone(pub.data.content||{}):{})}
  }
  s.element=(key,value)=>{
   const was=s.content.elements[key]
   if(value&&Object.keys(value).length)s.content.elements[key]=value;else delete s.content.elements[key]
   s.touched=true
   return {do:'element',key,value:was||null}
  }
  s.flush=async at=>{
   const links=await renameLinks(tx,db,s.renames) // آخر القراءات
   if(s.touched){
    const size=Buffer.byteLength(JSON.stringify(s.content))
    check(size<800000,'امتلأت المساحة المخصصة لصور الموقع وإضافاته. احذف صورة لا تحتاجها أو استعمل صورة أصغر، ثم احفظ من جديد')
    s.version+=1
    tx.set(db.doc('studioPublished/current'),{version:s.version,content:s.content,at})
   }
   for(const d of docs.values()){
    if(d.ref.path==='studioPublished/current')continue
    if(d.gone){if(d.had)tx.delete(d.ref);continue}
    if(d.fresh||!d.had){if(d.data)tx.set(d.ref,d.data);continue}
    if(Object.keys(d.patch).length)tx.update(d.ref,d.patch)
   }
   for(const op of links)op()
  }
  return s
 }

 // ------------------------------------------------------------------ المنتجات
 const priceText=v=>{
  const m=String(v==null?'':v).trim().match(/^(\d+(?:\.\d{1,2})?)\s*(?:د\.ل|LYD)?$/i)
  check(m&&Number(m[1])>0&&Number(m[1])<=100000,'اكتب سعرًا صحيحًا لكل اشتراك (رقم أكبر من صفر)')
  return Number(m[1])+' د.ل'
 }
 function plansOf(list){
  check(Array.isArray(list)&&list.length>0,'أضف اشتراكًا واحدًا على الأقل (مدة وسعر)')
  check(list.length<=30,'عدد الاشتراكات كبير جدًا')
  const seen=new Set()
  return list.map(x=>{
   check(record(x)&&text(x.duration,60)&&norm(x.duration)&&!/[<>"'\\]/.test(x.duration),'اكتب مدة كل اشتراك')
   const duration=norm(x.duration),same=normDur(duration)
   check(!seen.has(same),'المدة «'+same+'» مكررة. احذف واحدة منهما');seen.add(same)
   const plan={duration,price:priceText(x.price)}
   if(x.badge)plan.badge=cut(x.badge,50)
   if(x.originalPrice&&!x.offerId){const o=priceText(x.originalPrice);if(parseFloat(o)>parseFloat(plan.price))plan.originalPrice=o}
   return plan
  })
 }
 function nameOf(v){
  const n=norm(v)
  check(n,'اكتب اسم المنتج')
  // الاسم هو نفسه اسم الصنف في المخزن والمبيعات (معرّف مستند): بلا «/» ولا رموز
  check(safeName(n)&&n.length<=120&&!/\//.test(n)&&!/^\.+$|^__.*__$/.test(n),'اسم المنتج فيه علامة ممنوعة. احذف منه العلامات: / < > " \' \\')
  return n
 }
 async function freeName(s,name,id){
  const same=await s.tx.get(s.db.collection('products').where('name','==',name).limit(3))
  check(same.docs.every(x=>x.id===id),'يوجد منتج آخر بالاسم «'+name+'». اختر اسمًا مختلفًا')
 }
 const iosOf=v=>{
  check(Array.isArray(v)&&v.length<=20,'روابط الآيفون غير صحيحة')
  const list=v.map(x=>({name:cut(x&&x.name||'تحميل التطبيق',80),link:norm(x&&x.link)}))
  check(list.every(x=>/^https?:\/\/[^\s"'<>\\]+$/i.test(x.link)),'رابط الآيفون يجب أن يبدأ بـ https://')
  validateApps({ios:list})
  return list
 }
 const priceLine=(was,now)=>{
  const a=new Map((was||[]).map(x=>[normDur(x.duration),String(x.price)])),out=[]
  for(const x of now){const k=normDur(x.duration),old=a.get(k);a.delete(k);if(old===undefined)out.push('أُضيف «'+k+'» بسعر '+x.price);else if(old!==x.price)out.push('«'+k+'» من '+old+' إلى '+x.price)}
  for(const k of a.keys())out.push('حُذف «'+k+'»')
  return out.length?out.join('، '):'ترتيب الاشتراكات'
 }
 function fieldsOf(set){
  const f={}
  if(set.description!==undefined){check(text(set.description,15000),'الوصف طويل جدًا');f.description=set.description.trim()}
  if(set.logo!==undefined){check(image(set.logo),'صورة المنتج غير صالحة أو كبيرة جدًا');f.logo=set.logo}
  if(set.state!==undefined){check(set.state===''||STATE[set.state],'حالة غير صالحة');f.state=set.state}
  return f
 }
 const FIELDS=['name','description','logo','plans','ios','state']

 const OPS={
  async product(s,{id,set}){
   check(idOk(id)&&only(set,FIELDS)&&Object.keys(set).length)
   const d=await s.doc('products/'+id)
   check(d.data,'هذا المنتج لم يعد موجودًا')
   const p=d.data,back={},lines=[],title=String(p.name||id),undo=[]
   const f=fieldsOf(set)
   if(set.name!==undefined){
    const to=nameOf(set.name)
    if(to!==p.name){
     await freeName(s,to,id)
     back.name=String(p.name||'')
     if(p.name)s.renames.push({id,from:p.name,to,cat:p.category||''})
     s.put(d,'name',to);lines.push('الاسم الجديد «'+to+'»')
    }
    // اسم عرض من الاستوديو السابق (يظهر في الموقع فقط): صار الاسم واحدًا في كل مكان
    const old=s.content.products[id]
    if(record(old)&&old.name!==undefined){delete old.name;if(!Object.keys(old).length)delete s.content.products[id];s.touched=true}
   }
   if(f.description!==undefined&&f.description!==String(p.description||'')){back.description=String(p.description||'');s.put(d,'description',f.description);lines.push('الوصف')}
   if(f.logo!==undefined&&f.logo!==p.logo){if(p.logo)back.logo=p.logo;s.put(d,'logo',f.logo);lines.push('الصورة')}
   if(set.plans!==undefined){
    const plans=plansOf(set.plans),merged=reconcilePlans(plans,p.plans)
    if(!equal(merged,p.plans)){
     const was=basePlans(p.plans)||[]
     lines.push('الأسعار: '+priceLine(was,plans))
     if(was.length)back.plans=was
     s.put(d,'plans',merged)
    }
   }
   if(set.ios!==undefined){
    const ios=iosOf(set.ios),apps=record(p.apps)?p.apps:{},was=Array.isArray(apps.ios)?apps.ios:apps.ios?[{name:'تحميل التطبيق',link:String(apps.ios)}]:[]
    if(!equal(ios,was)){back.ios=was.filter(x=>x&&x.link).map(x=>({name:x.name||'تحميل التطبيق',link:x.link}));s.put(d,'apps',{...apps,ios});lines.push('روابط الآيفون')}
   }
   if(f.state!==undefined&&f.state!==(p.state||'')){back.state=p.state||'';s.put(d,'state',f.state||undefined);lines.push('الحالة «'+(STATE[f.state]||'متوفر')+'»')}
   if(!lines.length)return null
   if(Object.keys(back).length)undo.push({do:'product',id,set:back})
   return {line:title+' ← '+lines.join('، '),undo,keys:Object.keys(back).map(k=>'product:'+id+':'+k)}
  },
  async 'product.new'(s,{id,category,set}){
   check(typeof id==='string'&&/^studio_[a-f0-9]{32}$/.test(id)&&only(set,FIELDS))
   check(CATS[category]||isSec(category)&&record((s.content.sections||{})[category]),'اختر القسم الذي سيظهر فيه المنتج')
   const d=await s.doc('products/'+id)
   check(!d.data,'سبق حفظ هذا المنتج. أعد فتح الاستوديو')
   const name=nameOf(set.name),f=fieldsOf(set)
   check(f.logo,'اختر صورة للمنتج')
   await freeName(s,name,id)
   const data={name,category,logo:f.logo,description:f.description||'',plans:plansOf(set.plans),sortOrder:Date.now()}
   if(f.state)data.state=f.state
   if(set.ios&&set.ios.length)data.apps={ios:iosOf(set.ios)}
   s.create(d,data)
   return {line:'إضافة منتج: '+name,undo:[{do:'product.del',id}],keys:['product:'+id]}
  },
  async 'product.del'(s,{id}){
   check(idOk(id))
   const d=await s.doc('products/'+id)
   check(d.data,'هذا المنتج محذوف من قبل')
   const trash=await s.doc('studioTrash/'+id),name=String(d.data.name||id)
   s.create(trash,{data:d.data,name,at:Date.now()});s.remove(d)
   return {line:'حذف منتج: '+name,undo:[{do:'product.back',id}],keys:['product:'+id]}
  },
  async 'product.back'(s,{id}){
   check(idOk(id))
   const d=await s.doc('products/'+id),trash=await s.doc('studioTrash/'+id)
   check(!d.data,'المنتج موجود في الموقع')
   check(trash.data&&record(trash.data.data),'لم نجد نسخة هذا المنتج المحذوف')
   const data={...trash.data.data}
   check(CATS[data.category]||isSec(data.category)&&record((s.content.sections||{})[data.category]),'قسم هذا المنتج محذوف. أضف القسم أولًا ثم أرجع المنتج')
   await freeName(s,String(data.name||''),id)
   // عرض انتهى والمنتج في المحذوفات: السعر يرجع إلى الأصل، وتُزال الأشهر المجانية (كل عرض وحده إن كانا اثنين)
   if(Array.isArray(data.plans)){
    const live=new Set()
    for(const oid of new Set(data.plans.flatMap(x=>record(x)?[x.offerId,x.bonusId]:[]).filter(Boolean))){const o=await s.tx.get(s.db.doc('offers/'+oid));if(o.exists&&o.data().status==='active')live.add(oid)}
    data.plans=data.plans.map(x=>record(x)&&(x.offerId||x.bonusId)?keepOffers(basePlans([x])[0],x,oid=>live.has(oid)):x)
   }
   s.create(d,data);s.remove(trash)
   return {line:'إرجاع منتج محذوف: '+data.name,undo:[{do:'product.del',id}],keys:['product:'+id]}
  },
  async 'product.order'(s,{category,ids}){
   check((CATS[category]||isSec(category))&&Array.isArray(ids)&&ids.length<=300&&ids.every(idOk)&&new Set(ids).size===ids.length)
   const snap=await s.tx.get(s.db.collection('products').where('category','==',category).limit(300))
   const list=snap.docs.map(x=>({id:x.id,d:s.adopt(x)})).filter(x=>x.d.data).sort((a,b)=>(a.d.data.sortOrder||0)-(b.d.data.sortOrder||0))
   const was=list.map(x=>x.id),want=ids.filter(id=>was.includes(id)).concat(was.filter(id=>!ids.includes(id)))
   if(equal(was,want))return null
   // نفس أرقام الترتيب الحالية للقسم توزَّع من جديد (فلا يتغير مكانه بين الأقسام)
   const slots=list.map(x=>Number(x.d.data.sortOrder)||0)
   for(let i=1;i<slots.length;i++)if(slots[i]<=slots[i-1])slots[i]=slots[i-1]+1
   want.forEach((id,i)=>{const x=list.find(y=>y.id===id);if(x.d.data.sortOrder!==slots[i])s.put(x.d,'sortOrder',slots[i])})
   return {line:'ترتيب المنتجات في «'+(CATS[category]||((s.content.sections||{})[category]||{}).name||'القسم')+'»',undo:[{do:'product.order',category,ids:was}],keys:['order:'+category]}
  },
  // الأسعار المخفية من الاستوديو السابق (product.<id>.plans-container)
  async prices(s,{id}){
   check(idOk(id))
   const key='product.'+id+'.plans-container',el=s.content.elements[key]
   if(!record(el)||!el.hide)return null
   const {hide,...rest}=el,p=await s.doc('products/'+id)
   return {line:(p.data&&p.data.name||id)+' ← إظهار الأسعار',undo:[s.element(key,rest)],keys:['prices:'+id]}
  },

  // ------------------------------------------------------------------ النصوص والصور
  async text(s,op){
   check(only(op,['do','o','t','hide','size','color','n','legacy']))
   const o=norm(op.o)
   check(o&&o.length<=3000)
   const x={o},undo=[]
   if(op.t!=null){
    check(text(op.t,3000),'النص طويل جدًا')
    const t=op.t.split('\n').map(norm).join('\n').trim()
    check(t||op.hide,'اكتب النص الجديد، أو اختر «إخفاء النص»')
    const holes=o.match(/\{\d\}/g)||[]
    check((t.match(/\{\d\}/g)||[]).every(h=>holes.includes(h)),'النص الجديد فيه رمز غير موجود في النص الأصلي')
    if(t&&t!==o)x.t=t
   }
   if(op.hide)x.hide=true
   if(op.size!=null&&op.size!==''){check(num(op.size,8,90),'حجم الخط يجب أن يكون بين 8 و90');x.size=Math.round(op.size)}
   if(op.color){check(color(op.color),'لون غير صالح');x.color=op.color.toLowerCase()}
   const list=Array.isArray(s.content.texts)?s.content.texts:[],i=list.findIndex(y=>y&&norm(y.o)===o),was=i===-1?null:list[i]
   const empty=Object.keys(x).length===1
   if(!empty&&/\{\d\}/.test(o)&&Array.isArray(op.n)){
    check(op.n.length<=40&&op.n.every(v=>text(v,300)))
    if(op.n.length)x.n=op.n.map(norm)
   }
   // نفس النص كان معدّلًا بطريقة الاستوديو السابق (مربوطًا بمكانه): ينتقل إلى الطريقة الجديدة
   if(op.legacy!=null){
    check(text(op.legacy,200))
    const el=s.content.elements[op.legacy]
    if(record(el)&&el.text!==undefined){const {text:gone,...rest}=el;undo.push(s.element(op.legacy,rest))}
   }
   if(equal(was,empty?null:x)&&!undo.length)return null
   if(empty){if(i!==-1)list.splice(i,1)}
   else if(i===-1)list.push(x);else list[i]=x
   check(list.length<=800,'عدد النصوص المعدّلة كبير جدًا')
   if(list.length)s.content.texts=list;else delete s.content.texts
   s.touched=true
   undo.unshift(was?{do:'text',...was}:{do:'text',o})
   const what=empty?'إرجاع النص الأصلي «'+cut(o)+'»':x.hide?'إخفاء النص «'+cut(o)+'»':x.t?'النص «'+cut(o)+'» صار «'+cut(x.t)+'»':'شكل النص «'+cut(o)+'»'
   return {line:what,undo,keys:['text:'+sum(o)]}
  },
  async image(s,op){
   check(only(op,['do','o','src','hide','w'])&&text(op.o,600)&&op.o.trim()&&!/^data:/i.test(op.o))
   const x={o:op.o.trim()}
   if(op.src){check(image(op.src),'الصورة غير صالحة أو كبيرة جدًا');if(op.src!==x.o)x.src=op.src}
   if(op.hide)x.hide=true
   if(op.w!=null&&op.w!==''){check(num(op.w,12,1600),'حجم الصورة غير صحيح');x.w=Math.round(op.w)}
   const list=Array.isArray(s.content.images)?s.content.images:[],i=list.findIndex(y=>y&&y.o===x.o),was=i===-1?null:list[i],empty=Object.keys(x).length===1
   if(equal(was,empty?null:x))return null
   if(empty){if(i!==-1)list.splice(i,1)}
   else if(i===-1)list.push(x);else list[i]=x
   check(list.length<=60,'عدد الصور المعدّلة كبير جدًا')
   if(list.length)s.content.images=list;else delete s.content.images
   s.touched=true
   return {line:empty?'إرجاع صورة إلى أصلها':x.hide?'إخفاء صورة من الموقع':x.src?'تغيير صورة في الموقع':'حجم صورة في الموقع',undo:[was?{do:'image',...was}:{do:'image',o:x.o}],keys:['image:'+sum(x.o)]}
  },

  // ------------------------------------------------------------------ أقسام الصفحة الرئيسية
  async card(s,{key,set}){
   check(HOME.includes(key)&&only(set,['name','image','mode','reason']))
   const d=await s.doc('siteConfig/homeCards'),was=record(d.data&&d.data[key])?d.data[key]:{}
   const next={...was},undo=[]
   if(set.name!==undefined){const n=norm(set.name);check(safeName(n)&&n.length<=60,'اكتب اسم القسم بلا العلامات: < > " \' \\');next.name=n}
   if(set.image!==undefined){check(set.image===''&&key==='player'||image(set.image),'صورة القسم غير صالحة أو كبيرة جدًا');next.image=set.image}
   if(set.reason!==undefined){check(text(set.reason,120)&&!/[<>]/.test(set.reason),'رسالة التوقف طويلة جدًا');next.reason=norm(set.reason)}
   if(set.mode!==undefined){
    check(CARD[set.mode])
    next.enabled=set.mode==='on' // النسخ المثبتة القديمة لا تعرف hidden فتعرضه متوقفًا
    if(set.mode==='hide')next.hidden=true;else delete next.hidden
   }
   // تعديلات الاستوديو السابق على البطاقة نفسها تُزال حتى لا تغطي القيم الجديدة
   const base='index.card.'+(key==='player'?'web-player':key)
   for(const [k,gone] of [[base+'.title',['text','hide']],[base+'.image',['src','hide']],[base,['hide','disabled','reason']]]){
    const el=s.content.elements[k]
    if(record(el)&&gone.some(g=>el[g]!==undefined)){const rest={...el};for(const g of gone)delete rest[g];undo.push(s.element(k,rest))}
   }
   if(equal(next,was)&&!undo.length)return null
   s.put(d,key,next)
   const mode=was.hidden?'hide':was.enabled===false?'stop':'on',back={mode}
   for(const k of ['name','image','reason'])if(was[k]!==undefined&&(k!=='image'||was.image||key==='player'))back[k]=was[k]
   undo.unshift({do:'card',key,set:back})
   const bits=[]
   if(set.name!==undefined&&next.name!==was.name)bits.push('الاسم «'+next.name+'»')
   if(set.image!==undefined&&next.image!==was.image)bits.push('الصورة')
   if(set.mode!==undefined&&set.mode!==mode)bits.push('الحالة «'+CARD[set.mode]+'»')
   if(set.reason!==undefined&&next.reason!==was.reason)bits.push('رسالة التوقف')
   return {line:'قسم «'+(was.name||next.name||key)+'» ← '+(bits.join('، ')||'تعديل'),undo,keys:['card:'+key]}
  },
  async 'cards.order'(s,{keys}){
   check(Array.isArray(keys)&&keys.length<=30&&keys.every(k=>HOME.includes(k)||isSec(k))&&new Set(keys).size===keys.length)
   const d=await s.doc('siteConfig/homeCards'),secs=Object.keys(s.content.sections||{}),lay=k=>'index.card.'+(k==='player'?'web-player':k)
   const saved=Array.isArray(s.content.order['index-cards'])?s.content.order['index-cards'].map(k=>String(k).replace(/^index\.card\./,'')).map(k=>k==='web-player'?'player':k):null
   const base=Array.isArray(d.data&&d.data._order)?d.data._order:HOME
   const was=(saved||base).filter(k=>HOME.includes(k)||secs.includes(k))
   for(const k of [...HOME,...secs])if(!was.includes(k))was.push(k)
   const want=keys.filter(k=>was.includes(k)).concat(was.filter(k=>!keys.includes(k)))
   if(equal(was,want))return null
   s.put(d,'_order',want.filter(k=>HOME.includes(k)))
   const now=s.content.order['index-cards'],lays=secs.length?want.map(lay):undefined
   if(!equal(now,lays)){if(lays)s.content.order['index-cards']=lays;else delete s.content.order['index-cards'];s.touched=true}
   return {line:'ترتيب أقسام الصفحة الرئيسية',undo:[{do:'cards.order',keys:was}],keys:['cards-order']}
  },
  async logos(s,{size}){
   check(num(size,40,160),'حجم الشعارات يجب أن يكون بين 40 و160')
   const undo=[]
   for(const k of ['iptv','smart','vip','devices','web-player',...Object.keys(s.content.sections||{})]){
    const key='index.card.'+k+'.image',el=record(s.content.elements[key])?s.content.elements[key]:{}
    if(Number(el.pic)!==Math.round(size))undo.push(s.element(key,{...el,pic:String(Math.round(size))}))
   }
   return undo.length?{line:'حجم شعارات الصفحة الرئيسية: '+Math.round(size),undo,keys:['logos']}:null
  },
  async section(s,{id,set}){
   check(isSec(id)&&only(set,['name','image','desc','hide']))
   const all=record(s.content.sections)?s.content.sections:{},was=record(all[id])?all[id]:null,next={...(was||{})}
   if(set.name!==undefined)next.name=norm(set.name)
   if(set.image!==undefined)next.image=set.image
   if(set.desc!==undefined)next.desc=String(set.desc).trim()
   if(set.hide!==undefined){if(set.hide)next.hide=true;else delete next.hide}
   check(safeName(next.name)&&next.name.length<=60,'اكتب اسم القسم بلا العلامات: < > " \' \\')
   if(next.image!==undefined&&next.image!=='')check(image(next.image),'صورة القسم غير صالحة أو كبيرة جدًا');else delete next.image
   if(next.desc)check(text(next.desc,1500),'وصف القسم طويل جدًا');else delete next.desc
   check(was||Object.keys(all).length<12,'يمكن إضافة 12 قسمًا على الأكثر')
   if(equal(was,next))return null
   all[id]=next;s.content.sections=all;s.touched=true
   if(!was){ // بنفس حجم بقية الشعارات
    const pic=Math.max(0,...['iptv','smart','vip','devices','web-player'].map(k=>Number((s.content.elements['index.card.'+k+'.image']||{}).pic)||0))
    if(pic)s.content.elements['index.card.'+id+'.image']={pic:String(pic)}
   }
   return {line:(was?'تعديل قسم «':'إضافة قسم «')+next.name+'»',undo:[was?{do:'section',id,set:{name:was.name,image:was.image||'',desc:was.desc||'',hide:!!was.hide}}:{do:'section.del',id}],keys:['section:'+id]}
  },
  async 'section.del'(s,{id}){
   check(isSec(id))
   const all=record(s.content.sections)?s.content.sections:{},was=all[id]
   check(record(was),'هذا القسم محذوف من قبل')
   const left=await s.tx.get(s.db.collection('products').where('category','==',id).limit(5))
   check(left.empty,'في هذا القسم منتجات. احذفها أولًا، أو اختر «مخفي عن الزبائن» بدل الحذف')
   delete all[id];s.touched=true
   if(Object.keys(all).length)s.content.sections=all;else delete s.content.sections
   for(const k of Object.keys(s.content.elements))if(k.startsWith('index.card.'+id))delete s.content.elements[k]
   if(Array.isArray(s.content.order['index-cards']))s.content.order['index-cards']=s.content.order['index-cards'].filter(k=>k!=='index.card.'+id)
   return {line:'حذف قسم «'+was.name+'»',undo:[{do:'section',id,set:{name:was.name,image:was.image||'',desc:was.desc||'',hide:!!was.hide}}],keys:['section:'+id]}
  },

  // ------------------------------------------------------------------ إضافات الصفحات والأجهزة والتواصل
  async block(s,{id,set}){
   check(typeof id==='string'&&/^block\.[a-f0-9]{32}$/.test(id)&&only(set,['page','kind','text','body','src','href','label','pic','size','color','align','at','n','hide']))
   const was=record(s.content.blocks[id])?s.content.blocks[id]:null,x={}
   check(PAGES.includes(set.page)||isSec(set.page)&&record((s.content.sections||{})[set.page]),'اختر الصفحة')
   check(BLOCK[set.kind]);x.page=set.page;x.kind=set.kind
   for(const [k,max] of [['text',3000],['body',3000],['label',80]])if(set[k]){check(text(set[k],max),'النص طويل جدًا');x[k]=set[k].trim()}
   if(set.src){check(image(set.src),'الصورة غير صالحة أو كبيرة جدًا');x.src=set.src}
   if(set.href){check(link(norm(set.href)),'الرابط يجب أن يبدأ بـ https://');x.href=norm(set.href)}
   if(set.pic){check(num(set.pic,12,1600));x.pic=Math.round(set.pic)}
   if(set.size){check(num(set.size,8,90));x.size=Math.round(set.size)}
   if(set.color){check(color(set.color));x.color=set.color.toLowerCase()}
   if(set.align){check(['right','center','left'].includes(set.align));x.align=set.align}
   if(set.at!=null){check(Number.isInteger(set.at)&&set.at>=0&&set.at<=60);x.at=set.at}
   if(set.hide)x.hide=true
   x.n=Number.isFinite(set.n)?set.n:was&&was.n||Date.now()
   check(x.kind!=='text'||x.text,'اكتب النص')
   check(x.kind!=='image'||x.src,'اختر الصورة')
   check(x.kind!=='button'||x.label&&x.href,'اكتب اسم الزر ورابطه')
   check(x.kind!=='ad'||x.text||x.src,'اكتب عنوان الإعلان أو اختر صورته')
   if(equal(was,x))return null
   check(was||Object.keys(s.content.blocks).length<60,'عدد الإضافات كبير جدًا')
   s.content.blocks[id]=x;s.touched=true
   return {line:(was?'تعديل ':'إضافة ')+BLOCK[x.kind]+' في الموقع'+(x.text||x.label?' «'+cut(x.text||x.label)+'»':''),undo:[was?{do:'block',id,set:was}:{do:'block.del',id}],keys:['block:'+id]}
  },
  async 'block.del'(s,{id}){
   const was=s.content.blocks[id]
   check(typeof id==='string'&&/^block\.[\w-]{8,64}$/.test(id)&&record(was),'هذه الإضافة محذوفة من قبل')
   delete s.content.blocks[id];s.touched=true
   return {line:'حذف '+(BLOCK[was.kind]||'إضافة')+' من الموقع'+(was.text||was.label?' «'+cut(was.text||was.label)+'»':''),undo:[{do:'block',id,set:was}],keys:['block:'+id]}
  },
  async devices(s,{catalog,note}){
   const page=record(s.content.pages.devices)?{...s.content.pages.devices}:{},was=Array.isArray(page.catalog)?page.catalog:null
   if(catalog===null)delete page.catalog
   else{
    check(Array.isArray(catalog)&&catalog.length<=20,'عدد الأصناف كبير جدًا')
    page.catalog=catalog.map(g=>{
     check(only(g,['id','name','description','src','kind','empty','hide','items'])&&idOk(String(g.id||'').replace(/\./g,'_'))&&norm(g.name)&&text(g.name,80),'اكتب اسم الصنف')
     const y={id:String(g.id),name:norm(g.name),items:[]}
     if(g.kind)y.kind=cut(g.kind,20)
     if(g.description)y.description=String(g.description).trim().slice(0,1000)
     if(g.empty)y.empty=cut(g.empty,120)
     if(g.src){check(image(g.src),'صورة الصنف غير صالحة');y.src=g.src}
     if(g.hide)y.hide=true
     check(Array.isArray(g.items)&&g.items.length<=100,'عدد الأجهزة كبير جدًا')
     for(const i of g.items){
      check(only(i,['id','name','description','src','price','sale','status','href','label','period','hide'])&&idOk(String(i.id||'').replace(/\./g,'_'))&&norm(i.name)&&text(i.name,120),'اكتب اسم الجهاز')
      const z={id:String(i.id),name:norm(i.name),status:['ready','soon','out','off'].includes(i.status)?i.status:'soon'}
      if(i.description)z.description=String(i.description).trim().slice(0,1500)
      if(i.src){check(image(i.src),'صورة الجهاز غير صالحة');z.src=i.src}
      for(const k of ['price','sale'])if(i[k]!=null&&i[k]!==''){check(Number(i[k])>0&&Number(i[k])<=1000000,'اكتب سعرًا صحيحًا للجهاز');z[k]=Number(i[k])}
      if(z.sale&&!(z.price>z.sale))delete z.sale
      if(i.href){check(link(norm(i.href)),'رابط الطلب يجب أن يبدأ بـ https://');z.href=norm(i.href)}
      if(i.label)z.label=cut(i.label,60)
      if(i.period)z.period=cut(i.period,60)
      if(i.hide)z.hide=true
      y.items.push(z)
     }
     return y
    })
   }
   if(equal(was,page.catalog||null))return null
   if(Object.keys(page).length)s.content.pages.devices=page;else delete s.content.pages.devices
   s.touched=true
   return {line:'الأجهزة الإلكترونية ← '+(cut(note,80)||'تعديل'),undo:[{do:'devices',catalog:was,note:'إرجاع القائمة السابقة'}],keys:['devices']}
  },
  async contact(s,op){
   check(only(op,['do','phone','facebook','whatsapp']))
   const want=[],undo=[]
   if(op.phone!==undefined){const p=String(op.phone).replace(/[\s-]/g,'');check(/^\+?\d{6,15}$/.test(p),'رقم الهاتف غير صحيح');want.push(['global.contact0','tel:'+p])}
   if(op.facebook!==undefined){const f=norm(op.facebook);check(/^https:\/\/[^\s"'<>\\]+$/i.test(f)&&f.length<=300,'رابط صفحة فيسبوك يجب أن يبدأ بـ https://');want.push(['global.contact1',f])}
   if(op.whatsapp!==undefined){const w=String(op.whatsapp).replace(/[^\d]/g,'').replace(/^0(?=9\d{8}$)/,'218');check(/^\d{8,15}$/.test(w),'رقم الواتساب غير صحيح');want.push(['global.contact2','https://wa.me/'+w])}
   for(const [key,href] of want){const el=record(s.content.elements[key])?s.content.elements[key]:{};if(el.href!==href)undo.push(s.element(key,{...el,href}))}
   return undo.length?{line:'أرقام وروابط التواصل أسفل الصفحة',undo,keys:['contact']}:null
  },
  async fabs(s,op){
   const ok=v=>Array.isArray(v)&&v.length<=20&&v.every(x=>typeof x==='string'&&/^[\w-]{1,60}$/.test(x))
   check(ok(op.right)&&ok(op.left))
   const d=await s.doc('siteConfig/adminLayout'),was={right:(d.data&&d.data.right)||[],left:(d.data&&d.data.left)||[]}
   if(equal(was,{right:op.right,left:op.left}))return null
   s.put(d,'right',op.right);s.put(d,'left',op.left);s.put(d,'updatedAt',Date.now())
   return {line:'ترتيب أزرارك العائمة',undo:[{do:'fabs',...was}],keys:['fabs']}
  },
  // للتراجع فقط: إرجاع تعديل عنصر من الاستوديو السابق كما كان
  async element(s,{key,value}){
   check(text(key,200)&&/^[\w.-]+$/.test(key)&&(value===null||record(value)))
   if(equal(s.content.elements[key]||null,value))return null
   return {line:'',undo:[s.element(key,value)],keys:[]}
  }
 }

 async function run(s,ops,back){
  const lines=[],undo=[],keys=[]
  for(const op of ops){
   check(record(op)&&typeof op.do==='string'&&Object.prototype.hasOwnProperty.call(OPS,op.do)&&(back||op.do!=='element'),'عملية غير معروفة')
   const r=await OPS[op.do](s,op)
   if(!r)continue
   if(r.line)lines.push(r.line)
   undo.unshift(...r.undo) // التراجع بعكس ترتيب التنفيذ
   keys.push(...r.keys)
  }
  return {lines,undo:plain(undo),keys:[...new Set(keys)]}
 }
 const small=v=>Buffer.byteLength(JSON.stringify(v))<900000

 return async function save(db,data){
  const at=Date.now(),d=data||{},which=d.undo||d.redo
  const out=await db.runTransaction(async tx=>{
   const s=session(tx,db)
   if(which){
    check(typeof which==='string'&&/^[A-Za-z0-9]{20}$/.test(which))
    const ref=db.collection('studioLog').doc(which),snap=await tx.get(ref),x=snap.data()
    check(x&&!!x.undone===!!d.redo,d.redo?'أُعيد هذا التعديل من قبل':'سبق التراجع عن هذا التعديل')
    const ops=d.redo?x.redo:x.undo
    check(Array.isArray(ops)&&ops.length,'لا يمكن التراجع عن هذا التعديل')
    // عُدّل الشيء نفسه بعدها: التراجع هنا يمحو التعديل الأحدث، فنطلب البدء به
    const newer=await tx.get(db.collection('studioLog').where('at','>',x.at).select('keys','undone'))
    const touches=(a,b)=>a.some(k=>b.some(j=>j===k||j.startsWith(k+':')||k.startsWith(j+':')))
    check(newer.docs.every(n=>n.data().undone||!touches(x.keys||[],n.data().keys||[])),'عُدّل الشيء نفسه بعد هذا التعديل. تراجع عن التعديل الأحدث أولًا')
    await s.open()
    const r=await run(s,ops,true)
    await s.flush(at)
    const mark=small(r.undo)?r.undo:null
    tx.update(ref,d.redo?{undone:false,undo:mark,redo:FieldValue.delete()}:{undone:true,redo:mark})
    return {id:which,lines:x.lines||[],undone:!d.redo}
   }
   check(Array.isArray(d.ops)&&d.ops.length>0&&d.ops.length<=60)
   await s.open()
   const r=await run(s,d.ops,false)
   if(!r.undo.length&&!r.lines.length&&!s.touched)return {nothing:true}
   await s.flush(at)
   const ref=db.collection('studioLog').doc(),keep=small(r.undo)
   tx.set(ref,{at,lines:r.lines.length?r.lines.slice(0,30):['تعديل'],keys:r.keys,undone:false,actor:owner,undo:keep?r.undo:null})
   return {id:ref.id,lines:r.lines}
  })
  // سجل قديم: يُنظَّف بهدوء بعد الحفظ
  try{const old=await db.collection('studioLog').where('at','<',at-LOG_DAYS*86400000).limit(20).get();await Promise.all(old.docs.map(x=>x.ref.delete()))}catch(e){}
  return out
 }
}
