'use strict'
const {onCall,HttpsError}=require('firebase-functions/v2/https')
const {onSchedule}=require('firebase-functions/v2/scheduler')
const {getFirestore,FieldValue}=require('firebase-admin/firestore')
const {onDocumentUpdated}=require('firebase-functions/v2/firestore')
const {defineSecret}=require('firebase-functions/params')
const {isDeepStrictEqual:equal}=require('node:util')
const gemini=defineSecret('GEMINI_API_KEY')
const logger=require('firebase-functions/logger')
const offers=require('./offers')
const studioSaver=require('./studiosave')
const owner='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'
const record=value=>value&&typeof value==='object'&&!Array.isArray(value)
function requireOwner(req){
 if(req.auth?.uid!==owner)throw new HttpsError('permission-denied','المدير العام فقط')
}
function check(condition,msg='بيانات غير صالحة'){
 if(!condition)throw new HttpsError('failed-precondition',msg)
}
const safeName=v=>typeof v==='string'&&v.trim()&&v.length<160&&!/[<>"'\\]/.test(v)
// أقسام رئيسية جديدة (2026-12-23): معرّف قصير لأن الطلبات تقص الصنف لـ 20 حرف (orders.js line)
const isSec=k=>typeof k==='string'&&/^sec_[a-f0-9]{8,16}$/.test(k)
const safeImage=v=>typeof v==='string'&&/^(?:https:\/\/[^\s"'<>\\]+|photo\/[\w .-]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i.test(v)
function validateSections(sections){
 check(record(sections)&&Object.keys(sections).length<=12,'الأقسام غير صالحة')
 for(const [id,x] of Object.entries(sections)){
  check(isSec(id)&&record(x)&&Object.keys(x).every(k=>['name','image','desc','hide'].includes(k)),'قسم غير صالح')
  check(safeName(x.name)&&x.name.length<=60,'راجع اسم القسم')
  if(x.image!==undefined)check(safeImage(x.image),'راجع صورة القسم')
  if(x.desc!==undefined)check(typeof x.desc==='string'&&x.desc.length<=1500,'راجع وصف القسم')
  if(x.hide!==undefined)check(typeof x.hide==='boolean')
 }
}
// روابط التطبيقات (كانت في المحرر القديم): قوائم {name,link} لكل نظام + رابط Downloader وأكوادها
function validateApps(a){
 check(record(a)&&Object.keys(a).every(k=>['android','ios','windows','smart'].includes(k)),'روابط التطبيقات غير صالحة')
 const text=(v,max)=>v===undefined||(typeof v==='string'&&v.length<=max&&!/[<>"\\]/.test(v))
 const link=v=>v===undefined||v===''||(typeof v==='string'&&v.length<=600&&/^https?:\/\/[^\s"'<>\\]+$/i.test(v))
 for(const os of ['android','ios','windows'])if(a[os]!==undefined){
  check(Array.isArray(a[os])&&a[os].length<=20,'روابط التطبيقات غير صالحة')
  for(const x of a[os])check(record(x)&&Object.keys(x).every(k=>['name','link'].includes(k))&&text(x.name,80)&&link(x.link),'رابط تطبيق غير صالح')
 }
 if(a.smart!==undefined){
  check(record(a.smart)&&Object.keys(a.smart).every(k=>['link','codes'].includes(k))&&link(a.smart.link),'رابط Downloader غير صالح')
  check(a.smart.codes===undefined||Array.isArray(a.smart.codes)&&a.smart.codes.length<=30,'أكواد Downloader غير صالحة')
  for(const x of a.smart.codes||[])check(record(x)&&Object.keys(x).every(k=>['name','code'].includes(k))&&text(x.name,80)&&text(x.code,40),'كود Downloader غير صالح')
 }
}
function validateProduct(p,sections={}){
 check(record(p)&&Object.keys(p).every(k=>['name','description','logo','plans','created','category','realName','apps','sortOrder','removed','restore'].includes(k)))
 // الاسم الحقيقي يصير اسم صنف المخزن (معرّف مستند): بلا «/» ولا نقاط بس
 if(p.realName!==undefined)check(safeName(p.realName)&&!/\//.test(p.realName)&&!/^\.+$|^__.*__$/.test(p.realName.trim()),'راجع اسم المنتج (بدون علامة /)')
 if(p.apps!==undefined)validateApps(p.apps)
 if(p.sortOrder!==undefined)check(Number.isSafeInteger(p.sortOrder)&&p.sortOrder>=0,'ترتيب غير صالح')
 if(p.removed!==undefined)check(p.removed===true)
 if(p.restore!==undefined)check(p.restore===true&&!p.removed)
 if(p.created||p.category!==undefined)check(p.created===true&&(['iptv','smartApps','vip'].includes(p.category)||isSec(p.category)&&record(sections[p.category]))&&p.name&&p.plans,'في هذا القسم منتجات. احذفها أولًا أو أخفِ القسم فقط')
 if(p.name!==undefined)check(typeof p.name==='string'&&p.name.trim()&&p.name.length<160)
 if(p.description!==undefined)check(typeof p.description==='string'&&p.description.length<16000)
 if(p.logo!==undefined)check(typeof p.logo==='string'&&/^(?:https:\/\/[^\s"'<>\\]+|photo\/[\w .-]+|data:image\/(?:jpeg|png|webp);base64,[\w+/=]+)$/i.test(p.logo))
 if(p.plans!==undefined){
  check(Array.isArray(p.plans)&&p.plans.length>0&&p.plans.length<=100)
  for(const plan of p.plans){
   check(record(plan)&&typeof plan.duration==='string'&&plan.duration.trim()&&!/[<>"'\\]/.test(plan.duration))
   const price=String(plan.price).match(/^(\d+(?:\.\d{1,2})?)\s*(?:د\.ل|LYD)?$/i)
   check(price&&Number(price[1])>0,'سعر غير صالح')
   if(plan.originalPrice)check(/^[0-9]+(?:\.[0-9]{1,2})?\s*(?:د\.ل|LYD)?$/i.test(plan.originalPrice)&&parseFloat(plan.originalPrice)>Number(price[1]))
   if(plan.badge)check(typeof plan.badge==='string'&&plan.badge.length<=50)
   // عرض «أشهر إضافية» (offers.js): يجي بس مع عرض شغال
   if(plan.bonusMonths!==undefined)check(Number.isInteger(plan.bonusMonths)&&plan.bonusMonths>=1&&plan.bonusMonths<=24&&typeof plan.offerId==='string')
  }
 }
}
// خطط عليها عرض شغال (offers.js) والمسودة فيها نسخة من قبل أو أثناء العرض: نقارنوا ونكتبوا بالسعر الأساسي.
// المالك ما بدّلش الخطة = العرض يبقى عليها؛ بدّل سعرها = سعره هو يمشي والعرض يتشال منها؛ عرض خلص = السعر الأساسي.
const basePlan=x=>{if(!record(x))return x;const {offerId,offerEnd,...y}=x;if(offerId&&y.originalPrice){y.price=y.originalPrice;delete y.originalPrice}if(offerId)delete y.bonusMonths;return y}
const basePlans=v=>Array.isArray(v)?v.map(basePlan):v
function reconcilePlans(draft,live){
 const now=Array.isArray(live)?live:[]
 return draft.map(dp=>{
  if(!record(dp))return dp
  // المطابقة بالمدة الموحّدة (offers.normDur): تحويل «12 شهر (سنة)» إلى «12 شهر» ما يشيلش العرض الشغال
  const lp=now.find(x=>record(x)&&x.offerId&&typeof x.duration==='string'&&offers.normDur(x.duration)===offers.normDur(dp.duration))
  if(lp){
   // عرض أشهر إضافية: السعر ما يتأثرش، فالعرض يبقى على الخطة ما دامت نفس المدة (حتى لو المالك بدّل السعر)
   if(lp.bonusMonths){const b=basePlan(dp);return {...b,bonusMonths:lp.bonusMonths,offerId:lp.offerId,offerEnd:lp.offerEnd}}
   if(dp.offerId===lp.offerId&&dp.price===lp.price&&dp.originalPrice===lp.originalPrice)return {...dp,offerEnd:lp.offerEnd}
   const b=basePlan(dp)
   if(!b.originalPrice&&b.price===lp.originalPrice)return {...b,price:lp.price,originalPrice:lp.originalPrice,offerId:lp.offerId,offerEnd:lp.offerEnd}
   return b
  }
  return basePlan(dp)
 })
}
function validate(content){
 check(record(content)&&Buffer.byteLength(JSON.stringify(content))<780000)
 check(Object.keys(content).every(k=>['elements','blocks','theme','pages','order','products','sections','texts','images'].includes(k)))
 for(const k of ['elements','blocks','theme','pages','order','products'])check(record(content[k]))
 // المحتوى القديم ما فيهش sections (اختياري)
 if(content.sections!==undefined)validateSections(content.sections)
 for(const [id,patch] of Object.entries(content.products)){
  check(/^[\w-]{1,150}$/.test(id)&&!['constructor','prototype','__proto__'].includes(id))
  validateProduct(patch,content.sections||{})
 }
 for(const obj of [...Object.values(content.elements),...Object.values(content.blocks)]){
  check(record(obj))
  if(obj.href)check(typeof obj.href==='string'&&/^(?:https:\/\/[^\s"'<>\\]+|tel:\+?\d+|#[\w-]+|[\w-]+\.html(?:\?(?:id|studioPage|s)=[\w%-]+)?)$/.test(obj.href))
 }
}
// نفس inventoryItemFor في staff.js: تطبيقات الشاشات وباقات VIP مخزنهم بأسماء ثابتة، والباقي اسم الصنف = اسم المنتج
const FIXED_STOCK=['smartApps','smart','vip']
/**
 * تغيير الاسم الحقيقي لمنتج (المرحلة الثانية للاستوديو، 2026-12-24): اللي مربوط بالاسم ينقل معاه في نفس
 * المعاملة، وإلا المبيعات الجاية تلقى المخزن فاضي وتتسجل بلا خصم بصمت:
 * - صنف المخزن بالاسم القديم ينقل للاسم الجديد بعدده، والقديم يولّي «محوّل» (مخفي، عدده صفر). مبيعة قديمة
 *   تنلغى ترجّع نقاطها للقديم، وinventoryForward يحوّلها للجديد (يمشي حتى مع نسخ التطبيقات القديمة).
 * - ترتيب المخزن، وربط سيرفرات أكواد الشركات، والطلبات المفتوحة (عشان المندوب يقدر يربطها بالمبيعة).
 * القراءات كلها هنا قبل أي كتابة (شرط المعاملات)، والكتابة ترجع دوال تتنفذ مع باقي الكتابات.
 */
async function renameLinks(tx,db,renames){
 const ops=[]
 if(!renames.length)return ops
 const froms=new Set(renames.map(r=>r.from))
 check(renames.every(r=>!froms.has(r.to)),'لا يمكن تبديل اسمين بين منتجين في الحفظ نفسه. غيّر الأول واحفظ، ثم غيّر الثاني')
 const orderRef=db.doc('siteConfig/inventoryOrder'),codesRef=db.doc('company_code_settings/main')
 const [orderSnap,codesSnap]=await Promise.all([tx.get(orderRef),tx.get(codesRef)])
 const order=orderSnap.exists&&Array.isArray(orderSnap.data().order)?orderSnap.data().order.slice():null
 const servers=codesSnap.exists&&record(codesSnap.data().servers)?structuredClone(codesSnap.data().servers):null
 let orderChanged=false,codesChanged=false
 for(const {id,from,to,cat} of renames){
  if(!FIXED_STOCK.includes(cat)&&!from.includes('/')){ // اسم قديم فيه «/» ما ينفعش يكون صنف مخزن أصلاً
   const inv=db.collection('inventory')
   const [a,b]=await Promise.all([tx.get(inv.doc(from)),tx.get(inv.doc(to))])
   if(a.exists&&!a.data().movedTo){
    check(!b.exists||b.data().movedTo,'يوجد في المخزن صنف باسم «'+to+'» من قبل. غيّر اسمه أو احذفه من المخزن أولًا')
    const {movedTo,hidden,movedAt,...data}=a.data()
    ops.push(()=>{
     tx.set(b.ref,{...data,renamedFrom:from,lastUpdated:FieldValue.serverTimestamp()})
     tx.set(a.ref,{movedTo:to,count:0,hidden:true,movedAt:Date.now()})
    })
   }
  }
  if(order){
   const i=order.indexOf(from)
   if(i!==-1){order[i]=to;for(let j=order.length-1;j>=0;j--)if(j!==i&&order[j]===to)order.splice(j,1);orderChanged=true}
  }
  if(servers)for(const k of Object.keys(servers)){
   const x=servers[k]
   // كود الشركة يسجّل المبيعة باسم product، ولو فاضي باسم label
   if(record(x)&&String(x.product||x.label||'')===from){x.product=to;codesChanged=true}
  }
  const open=await tx.get(db.collection('orders').where('productId','==',id).limit(300))
  for(const d of open.docs){
   const o=d.data()
   if(['new','paid'].includes(o.status)&&!o.saleId&&o.productName===from)ops.push(()=>tx.update(d.ref,{productName:to}))
  }
 }
 if(orderChanged)ops.push(()=>tx.update(orderRef,{order}))
 if(codesChanged)ops.push(()=>tx.update(codesRef,{servers}))
 check(ops.length<=350,'التعديلات كثيرة في مرة واحدة. قسّمها')
 return ops
}
async function commit(tx,db,draft,job){
 const pub=db.doc('studioPublished/current')
 const old=(await tx.get(pub)).data()||{version:0,content:{elements:{},blocks:{},pages:{},order:{},theme:{},products:{}}}
 check(old.version===draft.base,'تغير الإصدار المنشور')
 const content={...draft.content};delete content.trash
 // نصوص وصور الاستوديو الجديد (studiosave.js) لا تعرفها نسخ الاستوديو القديمة: تبقى دائماً كما هي منشورة
 for(const k of ['texts','images']){delete content[k];if(Array.isArray(old.content[k]))content[k]=old.content[k]}
 validate(content)
 const previous=structuredClone(old.content)
 const changes=[],renames=[]
 // قسم انحذف وفيه منتجات حية: نرفضوا (المنتجات تبقى بلا صفحة). المالك يحذف منتجاته الأول أو يخفي القسم
 for(const sid of Object.keys(old.content.sections||{})){
  if((content.sections||{})[sid])continue
  const left=await tx.get(db.collection('products').where('category','==',sid).limit(50))
  check(left.docs.every(x=>content.products[x.id]?.removed),'في هذا القسم منتجات. احذفها أولًا أو أخفِ القسم فقط')
 }
 for(const [id,patch] of Object.entries(content.products)){
  const ref=db.collection('products').doc(id)
  // حذف واسترجاع منتج (كانوا في المحرر القديم): عمليات تنفذ مرة وحدة وما تتخزنش في المحتوى المنشور
  if(patch.removed){
   const snap=await tx.get(ref)
   delete content.products[id]
   if(!snap.exists)continue
   const trashRef=db.doc('studioTrash/'+id)
   changes.push({ref,remove:true,trashRef,trash:{data:snap.data(),name:snap.data().name||id,at:Date.now()}})
   continue
  }
  if(patch.restore){
   const [snap,trashSnap]=await Promise.all([tx.get(ref),tx.get(db.doc('studioTrash/'+id))])
   delete content.products[id].restore
   if(!Object.keys(content.products[id]).length)delete content.products[id]
   check(!snap.exists,'يوجد منتج بالمعرّف نفسه، ولا يمكن الإرجاع فوقه')
   check(trashSnap.exists,'المنتج المحذوف غير موجود في السلة')
   const {restore,removed,realName,created,category,name,...rest}=patch
   changes.push({ref,delta:{...trashSnap.data().data,...rest,...(realName?{name:realName}:{})},create:true,trashRef:trashSnap.ref,untrash:true})
   continue
  }
  if(equal(patch,old.content.products[id]))continue
  const snap=await tx.get(ref)
  if(patch.created&&!old.content.products[id]?.created){
   check(!snap.exists&&/^studio_[a-f0-9]{32}$/.test(id)&&!/[<>"'\\]/.test(patch.name),'اسم أو معرّف مكرر')
   const {created,realName,sortOrder,...fields}=patch
   changes.push({ref,delta:{...fields,sortOrder:sortOrder??Date.now()},create:true})
   continue
  }
  // منتج انحذف من مكان آخر (أو نسخة قديمة مسترجعة فيها منتج محذوف): تعديلاته تتشال بدل ما يفشل النشر كامل
  if(!snap.exists){delete content.products[id];continue}
  const data=snap.data(),delta={}
  for(const [key,value] of Object.entries(patch)){
   if(['name','created','category'].includes(key)||equal(value,old.content.products[id]?.[key]))continue
   // الاسم الحقيقي (المبيعات والتقارير): يتكتب في name، والقديم يتحفظ في الإصدار السابق للرجوع
   if(key==='realName'){
    if(data.name===value)continue
    ;(previous.products[id]??={}).realName=data.name??''
    delta.name=value
    if(data.name)renames.push({id,from:data.name,to:value,cat:data.category||''})
    continue
   }
   if(key==='plans'){
    // العروض تبدّل الأسعار من السيرفر: المقارنة بالسعر الأساسي، والعرض الشغال يتحافظ عليه
    check(equal(basePlans(data.plans)??'',basePlans(draft.original?.[id]?.plans)??''),'تغير المنتج أثناء التحرير. أعد المراجعة')
    const merged=reconcilePlans(value,data.plans)
    if(equal(data.plans,merged))continue
    ;(previous.products[id]??={}).plans=data.plans??''
    delta.plans=merged
    continue
   }
   check(equal(data[key]??'',draft.original?.[id]?.[key]??''),'تغير المنتج أثناء التحرير. أعد المراجعة')
   if(equal(data[key],value))continue
   ;(previous.products[id]??={})[key]=data[key]??''
   delta[key]=value
  }
  if(Object.keys(delta).length)changes.push({ref,delta})
 }
 check(changes.length<=150,'قسّم التعديلات إلى دفعات أصغر')
 const linkOps=await renameLinks(tx,db,renames)
 const at=Date.now(),version=old.version+1
 if(draft.expiry){
  const reverted=structuredClone(content),original={}
  for(const [id,p] of Object.entries(reverted.products)){
   for(const plan of p.plans||[])if(plan.originalPrice&&!plan.offerId){
    original[id]={plans:content.products[id].plans}
    plan.price=plan.originalPrice;delete plan.originalPrice
   }
  }
  if(Object.keys(original).length){
   const end=db.collection('studioJobs').doc()
   tx.create(end,{rev:draft.rev+1,base:version,due:draft.expiry,content:reverted,original,status:'pending'})
  }
 }
 tx.create(db.doc('studioVersions/'+old.version),{version:old.version,content:previous,at,actor:owner})
 for(const {ref,delta,create,remove,trashRef,trash,untrash} of changes){
  if(remove){tx.set(trashRef,trash);tx.delete(ref);continue}
  create?tx.create(ref,delta):tx.update(ref,delta)
  if(untrash)tx.delete(trashRef)
 }
 for(const op of linkOps)op()
 tx.set(pub,{version,content,at})
 const dr=db.doc('studioDrafts/current')
 // سلة المحذوفات تبقى في المسودة بعد النشر (ما تنشرش للزبائن، بس ما تضيعش على المالك)
 // المهمة المجدولة (نهاية عرض/نشر مؤجل) تاخذ السلة من المسودة الحالية، مش من النسخة المحفوظة في المهمة
 const trash=job?job.trash:draft.content&&draft.content.trash
 const kept=trash?{...content,trash}:content
 if(!job||job.sameDraft)tx.set(dr,{rev:draft.rev+1,base:version,content:kept})
 if(job)tx.update(job.ref,{status:'published',version,at})
 return {version}
}
exports.studioPublish=onCall(async req=>{
 requireOwner(req)
 const db=getFirestore(),{cancel,base,rev,due,expiry}=req.data||{}
 return db.runTransaction(async tx=>{
  if(cancel){
   check(/^[A-Za-z0-9]{20}$/.test(cancel))
   const ref=db.doc('studioJobs/'+cancel)
   check((await tx.get(ref)).data()?.status==='pending')
   tx.update(ref,{status:'cancelled'})
   return {cancelled:true}
  }
  const draft=(await tx.get(db.doc('studioDrafts/current'))).data()
  check(draft&&draft.rev===rev&&draft.base===base,'أعد فتح المسودة')
  if(expiry)check(Number.isSafeInteger(expiry)&&expiry>(due||Date.now()))
  draft.expiry=expiry||0
  if(due){
   check(Number.isSafeInteger(due)&&due>Date.now())
   const ref=db.collection('studioJobs').doc()
   tx.create(ref,{...draft,status:'pending',due})
   return {id:ref.id}
  }
  return commit(tx,db,draft)
 })
})
exports.studioSchedule=onSchedule({schedule:'every 5 minutes',timeZone:'Africa/Tripoli'},async()=>{
 // العروض والتخفيضات: بداية ونهاية في وقتها (ولو نشر المالك تعديلات ثانية في النص)
 try{await offers.runOffers(logger)}catch(e){logger.error('offers tick failed',{error:e.message})}
 const db=getFirestore()
 const jobs=await db.collection('studioJobs').where('status','==','pending').get()
 for(const j of jobs.docs){
  if(j.data().due>Date.now())continue
  try{
   await db.runTransaction(async tx=>{
    const draft=(await tx.get(j.ref)).data()
    if(draft?.status!=='pending')return
    const active=(await tx.get(db.doc('studioDrafts/current'))).data()
    await commit(tx,db,draft,{ref:j.ref,sameDraft:active?.rev===draft.rev,trash:active?.content?.trash})
   })
  }catch(e){
   if(e.code!=='failed-precondition')throw e
   await db.runTransaction(async tx=>{
    if((await tx.get(j.ref)).data()?.status==='pending')tx.update(j.ref,{status:'conflict'})
   })
  }
 }
})
exports.studioOffer=onCall(req=>offers.handle(req))
// الاستوديو الجديد (2026-12-25): كل حفظ يظهر في الموقع فوراً، ومعه سجل وتراجع. studioPublish أعلاه للنسخ المثبتة القديمة
const saveStudio=studioSaver({owner,check,record,isSec,safeName,safeImage,validateApps,renameLinks,basePlans,reconcilePlans,normDur:offers.normDur,FieldValue})
exports.studioSave=onCall(async req=>{
 requireOwner(req)
 return saveStudio(getFirestore(),req.data)
})
/**
 * صنف مخزن «محوّل» (اسم منتج قديم): أي نقاط ترجعله (إلغاء أو تعديل مبيعة قديمة، حتى من نسخة تطبيق قديمة)
 * تنتقل للاسم الجديد، والمحوّل يرجع صفر. يتبع سلسلة التحويل لين 5 مرات (اسم تغير أكثر من مرة).
 */
exports.inventoryForward=onDocumentUpdated('inventory/{id}',async event=>{
 const after=event.data?.after?.data()
 if(!after||!after.movedTo||!Number(after.count))return
 const db=getFirestore(),ref=event.data.after.ref
 await db.runTransaction(async tx=>{
  const cur=(await tx.get(ref)).data()
  const n=Number(cur?.count)||0
  if(!cur?.movedTo||!n)return
  let target=db.collection('inventory').doc(String(cur.movedTo)),t=await tx.get(target)
  for(let hops=0;t.exists&&t.data().movedTo&&hops<5;hops++){
   if(String(t.data().movedTo)===ref.id)return
   target=db.collection('inventory').doc(String(t.data().movedTo));t=await tx.get(target)
  }
  if(!t.exists||t.data().movedTo){logger.warn('inventoryForward: no target',{id:ref.id});return}
  tx.update(target,{count:FieldValue.increment(n),lastUpdated:FieldValue.serverTimestamp()})
  tx.update(ref,{count:0})
 })
})
exports.studioSuggest=onCall({secrets:[gemini]},async req=>{
 requireOwner(req)
 const prompt=String(req.data?.prompt||'').trim().slice(0,1200)
 check(prompt)
 const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',{
  method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':gemini.value().split(/[,\s]+/)[0]},
  body:JSON.stringify({contents:[{parts:[{text:'اكتب نصًا عربيًا قصيرًا للموقع حسب الطلب دون أكواد أو أسعار مختلقة. '+prompt}]}]}),
  signal:AbortSignal.timeout(20000)
 })
 if(!res.ok)throw new HttpsError('unavailable','تعذر إعداد الاقتراح')
 return (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text?.slice(0,2000)||''
})
