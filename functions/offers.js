'use strict'
// نظام العروض والتخفيضات (طلب المالك 2026-12-23): المالك يحدد من الاستوديو نسبة تخفيض على منتج أو قسم أو كل
// الموقع لفترة. السيرفر يكتب السعر المخفض في المنتج نفسه وقت البداية (فالموقع والبرامج والمناديب والطلبات
// يشوفوه طول، حتى النسخ القديمة)، ويرجّع السعر الأصلي وقت النهاية. كل خطة عليها عرض تحمل:
//   originalPrice (السعر قبل التخفيض) + offerId + offerEnd (وقت النهاية بالمللي ثانية، للعداد).
// قرارات المالك: نقاط المندوب وربحه ما يتغيروش؛ تقريب لأقرب دينار؛ إشعار تلقائي لكل الزبائن لما يبدا العرض.
const {HttpsError}=require('firebase-functions/v2/https')
const {getFirestore,FieldValue}=require('firebase-admin/firestore')
const owner='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'
const SITE='https://almezo.store/'
const DAY=86400000
const LIBYA=2*3600000
const QUIET_TO=10 // نفس ساعات الهدوء في notifications.js (00:00–10:00 بتوقيت ليبيا)
const record=v=>v&&typeof v==='object'&&!Array.isArray(v)
const isSec=k=>typeof k==='string'&&/^sec_[a-f0-9]{8,16}$/.test(k)
const CATS=['iptv','smartApps','vip']
const DETAILS={iptv:'server-details',smartApps:'app-details',vip:'vip-details'}
const LISTS={iptv:'iptv',smartApps:'smart',vip:'vip'}
function check(ok,msg='بيانات العرض غير صالحة'){if(!ok)throw new HttpsError('failed-precondition',msg)}
const priceNum=v=>{const m=String(v==null?'':v).trim().match(/^(\d+(?:\.\d{1,2})?)\s*(?:د\.ل|LYD)?$/i);return m?Number(m[1]):null}
const safeText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[<>\\]/.test(v)
// السعر بعد التخفيض: تقريب عادي لأقرب دينار، ولازم يبقى أقل من الأصلي وأكبر من صفر
function discounted(base,percent){
 const n=Math.round(base*(100-percent)/100)
 return n>0&&n<base?n:null
}
// خطة عليها عرض انتهى وقته والسيرفر لسه ما رجّعهاش (الفحص كل 5 دقائق): السعر الفعلي هو الأصلي
function effectivePrice(plan,now=Date.now()){
 return plan&&plan.offerId&&plan.originalPrice&&Number(plan.offerEnd)&&now>=Number(plan.offerEnd)?plan.originalPrice:plan&&plan.price
}
function validateCreate(x,now){
 check(record(x))
 const percent=Number(x.percent)
 check(Number.isInteger(percent)&&percent>=1&&percent<=90,'النسبة لازم تكون رقم من 1 لين 90')
 check(['products','category','all'].includes(x.scope))
 const productIds=x.scope==='products'?x.productIds:[]
 check(Array.isArray(productIds)&&productIds.length<=100&&productIds.every(id=>typeof id==='string'&&/^[\w-]{1,150}$/.test(id)))
 if(x.scope==='products')check(productIds.length>0,'اختار المنتج')
 const category=x.scope==='category'?x.category:''
 if(x.scope==='category')check(CATS.includes(category)||isSec(category),'اختار القسم')
 const durations=Array.isArray(x.durations)?x.durations:[]
 check(durations.length<=20&&durations.every(d=>safeText(d,60)&&d.trim()))
 const start=Number(x.start)||now,end=Number(x.end)
 check(Number.isSafeInteger(start)&&start>=now-5*60000&&start<=now+180*DAY,'وقت البداية غير صالح')
 check(Number.isSafeInteger(end)&&end>start+15*60000&&end-start<=90*DAY,'مدة العرض لازم بين ربع ساعة و 90 يوم')
 check(end>now+5*60000,'وقت النهاية فات')
 const name=x.name==null?'':x.name
 check(safeText(name,60),'اسم العرض فيه رموز ممنوعة أو طويل')
 const notify=x.notify===true
 const title=x.title==null?'':x.title,message=x.message==null?'':x.message
 check(safeText(title,120)&&safeText(message,400),'نص الإشعار فيه رموز ممنوعة أو طويل')
 return {percent,scope:x.scope,productIds:[...new Set(productIds)],category,durations:durations.map(d=>d.trim()),start:Math.max(start,now),end,name:name.trim(),notify,title:title.trim(),message:message.trim()}
}
// المنتجات اللي يمسها العرض (تتقرا وقت البداية: منتج تزاد للقسم قبلها يدخل في العرض)
async function targets(tx,db,o){
 if(o.scope==='products')return (await Promise.all(o.productIds.map(id=>tx.get(db.collection('products').doc(id))))).filter(s=>s.exists)
 const q=o.scope==='category'?db.collection('products').where('category','==',o.category).limit(300):db.collection('products').limit(300)
 return (await tx.get(q)).docs
}
function libyaParts(ms){const d=new Date(ms+LIBYA);return {h:d.getUTCHours(),day:d.toISOString().slice(0,10)}}
// الإشعار: لو العرض بدا في ساعات الهدوء (بعد نص الليل لين 10 الصبح) يتأجل لـ 10 الصبح، ولو العرض يخلص قبلها ما يتبعثش
function notifyTime(now,end){
 const {h,day}=libyaParts(now)
 if(h>=QUIET_TO)return now
 const ten=Date.parse(day+'T'+String(QUIET_TO).padStart(2,'0')+':00:00Z')-LIBYA
 return ten<end-3600000?ten:0
}
function fallbackText(o,applied,names){
 const ids=Object.keys(applied)
 const what=ids.length===1?names[ids[0]]:o.scope==='category'?'منتجات مختارة':'كل الاشتراكات'
 const title=(o.name?'🔥 '+o.name+': ':'🔥 ')+'خصم '+o.percent+'% على '+what
 const lines=[]
 for(const id of ids)for(const a of applied[id]){if(lines.length<3)lines.push('• '+(ids.length>1?names[id]+' ('+a.duration+')':a.duration)+': '+a.from+' ← '+a.to)}
 lines.push('اطلب الآن قبل ما يخلص العرض 🛒')
 return {title:title.slice(0,120),message:lines.join('\n').slice(0,400)}
}
function actionUrl(o,first){
 if(o.scope==='products'&&o.productIds.length===1&&first){
  const page=DETAILS[first.category]||(isSec(first.category)?'section-details':'')
  if(page)return SITE+page+'.html?id='+encodeURIComponent(first.id)
 }
 if(o.scope==='category')return SITE+(LISTS[o.category]?LISTS[o.category]+'.html':'section.html?s='+o.category)
 return SITE
}
function imageOf(p){
 const logo=p&&String(p.logo||'')
 if(/^https:\/\//i.test(logo))return logo
 if(/^photo\/[\w .-]+$/i.test(logo))return SITE+logo.replace(/ /g,'%20')
 return /^data:image\//.test(logo)&&logo.length<700000?logo:''
}
// بداية العرض: السعر المخفض في كل خطة مسموحة (الخطة اللي عليها عرض قبل، من الاستوديو أو عرض ثاني، تتخطى)
async function startOffer(db,id,now=Date.now()){
 return db.runTransaction(async tx=>{
  const ref=db.collection('offers').doc(id),snap=await tx.get(ref)
  const o=snap.data()
  if(!o||o.status!=='scheduled')return {skipped:true}
  if(o.end<=now){tx.update(ref,{status:'ended',endedAt:now,note:'انتهى وقته قبل ما يبدا'});return {ended:true}}
  const docs=await targets(tx,db,o)
  const applied={},names={},writes=[]
  let skipped=0,first=null
  for(const s of docs){
   const p=s.data()
   if(!Array.isArray(p.plans))continue
   const plans=p.plans.map(x=>({...x}))
   const done=[]
   for(const plan of plans){
    if(!plan||typeof plan.duration!=='string')continue
    if(o.durations.length&&!o.durations.includes(plan.duration.trim()))continue
    if(plan.originalPrice||plan.offerId){skipped++;continue}
    const base=priceNum(plan.price),to=base==null?null:discounted(base,o.percent)
    if(to==null){skipped++;continue}
    const from=plan.price
    plan.originalPrice=from;plan.price=to+' د.ل';plan.offerId=id;plan.offerEnd=o.end
    done.push({duration:plan.duration,from:String(from),to:plan.price})
   }
   if(!done.length)continue
   applied[s.id]=done;names[s.id]=String(p.name||'')
   if(!first)first={...p,id:s.id}
   writes.push([s.ref,plans])
  }
  check(writes.length<=300)
  if(!writes.length){tx.update(ref,{status:'ended',endedAt:now,skipped,note:'ما فيش أسعار تنفع للتخفيض'});return {empty:true}}
  for(const [r,plans] of writes)tx.update(r,{plans})
  const upd={status:'active',startedAt:now,applied,skipped}
  if(o.notify){
   const at=notifyTime(now,o.end)
   if(at){
    const text=o.title&&o.message?{title:o.title,message:o.message}:fallbackText(o,applied,names)
    const nRef=db.collection('broadcast_notifications').doc()
    tx.create(nRef,{type:'promo',kind:'offer',offerId:id,title:text.title,message:text.message,actionUrl:actionUrl(o,first),
     image:Object.keys(applied).length===1?imageOf(first):'',timestamp:at,createdAt:FieldValue.serverTimestamp(),senderUid:owner,
     active:true,targetUid:'',pending:at>now,scheduledFor:at>now?at:0,auto:false})
    upd.notifId=nRef.id;upd.notifAt=at
   }else upd.note='الإشعار ما تبعثش: العرض بدا وخلص في ساعات الهدوء'
  }
  tx.update(ref,upd)
  return {started:true,applied:Object.keys(applied).length,skipped}
 })
}
// نهاية العرض: السعر يرجع للأصلي، إلا لو المالك بدّل السعر بيده أثناء العرض (سعره يبقى، والعلامة تتشال)
async function endOffer(db,id,why='ended',now=Date.now()){
 return db.runTransaction(async tx=>{
  const ref=db.collection('offers').doc(id),snap=await tx.get(ref)
  const o=snap.data()
  if(!o)return {missing:true}
  if(o.status==='scheduled'){tx.update(ref,{status:'cancelled',endedAt:now});return {cancelled:true}}
  if(o.status!=='active')return {skipped:true}
  const ids=Object.keys(o.applied||{})
  const snaps=await Promise.all(ids.map(pid=>tx.get(db.collection('products').doc(pid))))
  const nSnap=o.notifId?await tx.get(db.collection('broadcast_notifications').doc(o.notifId)):null
  let restored=0
  for(const s of snaps){
   if(!s.exists)continue
   const p=s.data()
   if(!Array.isArray(p.plans))continue
   let changed=false
   const plans=p.plans.map(x=>{
    if(!x||x.offerId!==id)return x
    const y={...x};changed=true
    const was=(o.applied[s.id]||[]).find(a=>a.duration===x.duration)
    if(was&&y.price===was.to&&y.originalPrice){y.price=y.originalPrice;restored++}
    if(was&&y.originalPrice===was.from)delete y.originalPrice
    delete y.offerId;delete y.offerEnd
    return y
   })
   if(changed)tx.update(s.ref,{plans})
  }
  // إشعار متأجل لـ 10 الصبح والعرض اتوقف قبلها: ما يتبعثش
  if(nSnap&&nSnap.exists&&nSnap.data().pending===true)tx.delete(nSnap.ref)
  tx.update(ref,{status:why==='cancelled'?'cancelled':'ended',endedAt:now,restored})
  return {ended:true,restored}
 })
}
// كل 5 دقائق (من studioSchedule): العروض اللي حان وقت بدايتها أو نهايتها
async function runOffers(logger){
 const db=getFirestore(),now=Date.now()
 const snap=await db.collection('offers').where('status','in',['scheduled','active']).limit(50).get()
 for(const d of snap.docs){
  const o=d.data()
  try{
   if(o.status==='scheduled'&&o.start<=now)logger.info('offer start',{id:d.id,...await startOffer(db,d.id,now)})
   else if(o.status==='active'&&o.end<=now)logger.info('offer end',{id:d.id,...await endOffer(db,d.id,'ended',now)})
  }catch(e){logger.error('offer tick failed',{id:d.id,error:e.message})}
 }
}
// من الاستوديو: create (يبدا طول لو وقته الآن) / stop (يوقف العرض الشغال أو يلغي المجدول)
async function handle(req){
 if(req.auth?.uid!==owner)throw new HttpsError('permission-denied','المدير العام فقط')
 const db=getFirestore(),now=Date.now(),data=req.data||{}
 if(data.action==='stop'){
  check(typeof data.id==='string'&&/^[A-Za-z0-9]{20}$/.test(data.id))
  return endOffer(db,data.id,'cancelled',now)
 }
 check(data.action==='create')
 const o=validateCreate(data.offer,now)
 const open=await db.collection('offers').where('status','in',['scheduled','active']).limit(25).get()
 check(open.size<20,'فيه 20 عرض شغال أو مجدول، وقّف شي منهم الأول')
 const ref=db.collection('offers').doc()
 await ref.set({...o,status:'scheduled',createdAt:now})
 if(o.start<=now+60000){
  const r=await startOffer(db,ref.id,now)
  return {id:ref.id,...r}
 }
 return {id:ref.id,scheduled:true}
}
module.exports={handle,runOffers,startOffer,endOffer,effectivePrice,discounted,validateCreate,notifyTime}
