'use strict'
// نظام العروض والتخفيضات (طلب المالك 2026-12-23): المالك يحدد من الاستوديو نسبة تخفيض على منتج أو قسم أو كل
// الموقع لفترة. السيرفر يكتب السعر المخفض في المنتج نفسه وقت البداية (فالموقع والبرامج والمناديب والطلبات
// يشوفوه طول، حتى النسخ القديمة)، ويرجّع السعر الأصلي وقت النهاية. كل خطة عليها عرض تحمل:
//   originalPrice (السعر قبل التخفيض) + offerId + offerEnd (وقت النهاية بالمللي ثانية، للعداد).
// قرارات المالك: نقاط المندوب وربحه ما يتغيروش؛ تقريب لأقرب دينار؛ إشعار تلقائي لكل الزبائن لما يبدا العرض.
// نوع ثاني (طلب المالك 2026-12-24): «أشهر إضافية» — السيرفر يعطي مثلاً 14 شهر بسعر 12 لفترة. السعر ما يتبدلش؛
// الخطة تاخذ bonusMonths (عدد الأشهر الزايدة) + offerId + offerEnd، وتتشال وحدها لما يخلص العرض.
// نوع ثالث (طلب المالك 2026-12-25): «الاثنان معًا» (kind:'both')، ويجوز أيضًا أن يجتمع على الباقة عرضان منفصلان لكل منهما
// وقت نهايته. التخفيض يملك دائمًا offerId/offerEnd. الأشهر المجانية تبقى على offerId/offerEnd كما كانت (فتفهمها نسخ
// التطبيقات المثبتة)، إلا إن كان سعر الباقة مخفضًا من غير عرضها، فتحمل bonusId/bonusEnd. القاعدة كلها في setBonus.
// offerPct: النسبة كما كتبها المدير، ليعرضها الموقع (السعر مقرّب إلى أقرب دينار، فحسابها منه قد يعطي 24% بدل 25%).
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
// المدة بالأشهر بدل «سنة» (طلب المالك 2026-12-24): «12 شهر (سنة)» = «12 شهر»، «سنة واحدة» = «12 شهر».
// المطابقة بين خطط المسودة والخطط الحية وخطط العرض تمشي على الشكل الموحّد هذا، باش تغيير الاسم ما يكسرش العروض.
function normDur(v){
 let s=String(v==null?'':v).replace(/\s+/g,' ').trim()
 s=s.replace(/\s*\((?:نصف |نص )?(?:سنة|سنه|عام)(?: واحدة| واحده| واحد| كاملة| كامل)?\)\s*/g,' ').trim()
 if(/^(?:1 ?)?(?:سنة|سنه|عام)(?: ?(?:واحدة|واحده|واحد|كاملة|كامله|كامل))?$/.test(s))return '12 شهر'
 if(/^(?:نصف|نص) (?:سنة|سنه|عام)$/.test(s))return '6 أشهر'
 if(/^(?:سنتان|سنتين|عامان|عامين)$/.test(s))return '24 شهر'
 if(s==='شهرين')return 'شهران'
 return s
}
// عدد أشهر الخطة من اسمها (للتحقق إن عرض الأشهر الإضافية على خطة بالأشهر، مش «مدى الحياة»)
function planMonths(v){const t=normDur(v),m=t.match(/^(\d{1,2})(?!\d)/);return m?Number(m[1]):/^شهر(?: واحد)?$/.test(t)?1:t==='شهران'?2:0}
// الأشهر المجانية التي على الباقة: عددها، والعرض الذي جاءت منه، ووقت نهايتها
function bonusOf(plan){
 const id=plan&&Number(plan.bonusMonths)>0&&(plan.bonusId||plan.offerId)
 return id?{n:Number(plan.bonusMonths),id,end:Number(plan.bonusId?plan.bonusEnd:plan.offerEnd)||0}:null
}
function setBonus(plan,b){
 delete plan.bonusId;delete plan.bonusEnd
 plan.bonusMonths=b.n
 if(plan.originalPrice&&plan.offerId!==b.id){plan.bonusId=b.id;plan.bonusEnd=b.end}
 else{plan.offerId=b.id;plan.offerEnd=b.end}
}
// عرض أشهر إضافية شغال على الخطة الآن (عرض فات وقته = ما فيش)
function bonusLive(plan,now=Date.now()){
 const b=bonusOf(plan)
 return b&&(!b.end||now<b.end)?b.n:0
}
// الباقة بلا أي عرض: السعر الأصلي، وبلا أشهر مجانية
function basePlan(x){
 if(!record(x))return x
 const {offerId,offerEnd,offerPct,bonusId,bonusEnd,...y}=x
 if(offerId&&y.originalPrice){y.price=y.originalPrice;delete y.originalPrice}
 if(offerId||bonusId)delete y.bonusMonths
 return y
}
// يعيد عروض الباقة الحية إلى باقة بلا عروض: التخفيض ما دام سعرها الأصلي كما هو، والأشهر المجانية دائمًا.
// ok: أي عرض ما زال ساريًا (منتج أُرجع من المحذوفات وقد انتهى أحد عرضيه)
function keepOffers(base,live,ok=()=>true){
 const y={...base},b=bonusOf(live)
 if(live.offerId&&live.originalPrice&&ok(live.offerId)&&!y.originalPrice&&priceNum(y.price)===priceNum(live.originalPrice))
  Object.assign(y,{price:live.price,originalPrice:live.originalPrice,offerId:live.offerId,offerEnd:Number(live.offerEnd)||0,...(live.offerPct?{offerPct:live.offerPct}:{})})
 if(b&&ok(b.id))setBonus(y,b)
 return y
}
function effectivePrice(plan,now=Date.now()){
 return plan&&plan.offerId&&plan.originalPrice&&Number(plan.offerEnd)&&now>=Number(plan.offerEnd)?plan.originalPrice:plan&&plan.price
}
// ما في العرض: تخفيض، أو أشهر مجانية، أو الاثنان (عروض أول نسخة بلا kind: تخفيض)
const hasCut=o=>o.kind!=='months',hasGift=o=>o.kind==='months'||o.kind==='both'
function validateCreate(x,now){
 check(record(x))
 const kind=x.kind===undefined?'percent':x.kind
 check(kind==='percent'||kind==='months'||kind==='both')
 const percent=hasCut({kind})?Number(x.percent):0
 const bonus=hasGift({kind})?Number(x.bonus):0
 if(hasCut({kind}))check(Number.isInteger(percent)&&percent>=1&&percent<=90,'يجب أن تكون النسبة رقمًا من 1 إلى 90')
 if(hasGift({kind}))check(Number.isInteger(bonus)&&bonus>=1&&bonus<=24,'يجب أن يكون عدد الأشهر الإضافية من 1 إلى 24')
 check(['products','category','all'].includes(x.scope))
 const productIds=x.scope==='products'?x.productIds:[]
 check(Array.isArray(productIds)&&productIds.length<=100&&productIds.every(id=>typeof id==='string'&&/^[\w-]{1,150}$/.test(id)))
 if(x.scope==='products')check(productIds.length>0,'اختر المنتج')
 const category=x.scope==='category'?x.category:''
 if(x.scope==='category')check(CATS.includes(category)||isSec(category),'اختر القسم')
 const durations=Array.isArray(x.durations)?x.durations:[]
 check(durations.length<=20&&durations.every(d=>safeText(d,60)&&d.trim()))
 const start=Number(x.start)||now,end=Number(x.end)
 check(Number.isSafeInteger(start)&&start>=now-5*60000&&start<=now+180*DAY,'وقت البداية غير صالح')
 check(Number.isSafeInteger(end)&&end>start+15*60000&&end-start<=90*DAY,'يجب أن تكون مدة العرض بين ربع ساعة و90 يومًا')
 check(end>now+5*60000,'وقت النهاية قد مضى')
 const name=x.name==null?'':x.name
 check(safeText(name,60),'اسم العرض يحتوي على رموز ممنوعة أو أنه طويل جدًا')
 check(x.combine===undefined||typeof x.combine==='boolean')
 const notify=x.notify===true
 const title=x.title==null?'':x.title,message=x.message==null?'':x.message
 check(safeText(title,120)&&safeText(message,400),'نص الإشعار يحتوي على رموز ممنوعة أو أنه طويل جدًا')
 return {kind,percent,bonus,scope:x.scope,productIds:[...new Set(productIds)],category,durations:durations.map(d=>d.trim()),start:Math.max(start,now),end,name:name.trim(),notify,title:title.trim(),message:message.trim(),combine:x.combine!==false}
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
// «شهر»، «شهران»، «3 أشهر»… «11 شهرًا» (العدد بالعربية الفصحى)
function monthsText(n){return n===1?'شهر':n===2?'شهران':n>=3&&n<=10?n+' أشهر':n+' شهرًا'}
function fallbackText(o,applied,names){
 const ids=Object.keys(applied)
 const what=ids.length===1?names[ids[0]]:o.scope==='category'?'منتجات مختارة':'جميع الاشتراكات'
 const parts=[hasCut(o)?'خصم '+o.percent+'%':'',hasGift(o)?monthsText(o.bonus)+' مجانًا':''].filter(Boolean)
 const title=(hasCut(o)?'🔥 ':'🎁 ')+(o.name?o.name+': ':'')+parts.join(' + ')+' على '+what
 const lines=[]
 for(const id of ids)for(const a of applied[id]){
  if(lines.length>=3)break
  const cheaper=a.from!==a.to,dur=normDur(a.duration),plan=a.free?dur+' + '+monthsText(a.free)+' مجانًا':dur
  lines.push('• '+(ids.length>1?names[id]+' ('+plan+')':plan)+': '+(cheaper?a.from+' ← '+a.to:(planMonths(a.duration)+a.bonus)+' شهر بسعر '+dur))
 }
 lines.push('اطلب الآن قبل انتهاء العرض 🛒')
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
// بداية العرض: كل جزء منه (التخفيض، والأشهر المجانية) يُضاف إلى الباقة التي ليس عليها مثله من قبل. باقة لا يصلح لها أي
// جزء تُتجاوز، و«مدى الحياة» تأخذ التخفيض وحده لأنها ليست بالأشهر
async function startOffer(db,id,now=Date.now()){
 return db.runTransaction(async tx=>{
  const ref=db.collection('offers').doc(id),snap=await tx.get(ref)
  const o=snap.data()
  if(!o||o.status!=='scheduled')return {skipped:true}
  if(o.end<=now){tx.update(ref,{status:'ended',endedAt:now,note:'انتهى وقته قبل أن يبدأ'});return {ended:true}}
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
    const had=bonusOf(plan),from=String(plan.price),base=priceNum(plan.price)
    if(o.combine===false&&(had||plan.originalPrice)){skipped++;continue} // اختيار المدير: الباقة التي عليها عرض تبقى على عرضها وحده
    const to=hasCut(o)&&!plan.originalPrice&&base!=null?discounted(base,o.percent):null
    const gift=hasGift(o)&&!had&&planMonths(plan.duration)?o.bonus:0
    if(to==null&&!gift){skipped++;continue}
    if(to!=null){
     plan.originalPrice=plan.price;plan.price=to+' د.ل';plan.offerId=id;plan.offerEnd=o.end;plan.offerPct=o.percent
     if(had)setBonus(plan,had) // أشهر مجانية من عرض آخر: تبقى بموعد نهايتها هي
    }
    if(gift)setBonus(plan,{n:gift,id,end:o.end})
    // ما أُضيف إلى الباقة. bonus للأشهر وحدها، وfree للأشهر مع التخفيض: فلو أنهت نسخة أقدم من الدالة العرض لأعادت السعر أيضًا
    done.push({duration:plan.duration,from,to:to==null?from:plan.price,...(gift?{[to==null?'bonus':'free']:gift}:{})})
   }
   if(!done.length)continue
   applied[s.id]=done;names[s.id]=String(p.name||'')
   if(!first)first={...p,id:s.id}
   writes.push([s.ref,plans])
  }
  check(writes.length<=300)
  if(!writes.length){tx.update(ref,{status:'ended',endedAt:now,skipped,note:o.kind==='both'?'لا يوجد اشتراك يصلح لهذا العرض':o.kind==='months'?'لا توجد اشتراكات بالأشهر تصلح للعرض':'لا توجد أسعار تصلح للتخفيض'});return {empty:true}}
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
   }else upd.note='لم يُرسل الإشعار: بدأ العرض وانتهى في ساعات الهدوء'
  }
  tx.update(ref,upd)
  return {started:true,applied:Object.keys(applied).length,skipped}
 })
}
// نهاية العرض: السعر يرجع للأصلي، إلا لو المالك بدّل السعر بيده أثناء العرض (سعره يبقى، والعلامة تتشال).
// كل عرض يزيل ما أضافه هو فقط: إن كان على الباقة جزء من عرض آخر بقي كما هو حتى ينتهي وقته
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
    const gift=bonusOf(x),mine=gift&&gift.id===id
    if(!x||x.offerId!==id&&!mine)return x
    const y={...x};changed=true
    delete y.bonusMonths;delete y.bonusId;delete y.bonusEnd
    let undone=mine
    if(x.offerId===id){
     // المطابقة بالمدة الموحّدة: المالك ممكن يكون حوّل «12 شهر (سنة)» إلى «12 شهر» أثناء العرض
     const was=(o.applied[s.id]||[]).find(a=>normDur(a.duration)===normDur(x.duration))
     if(y.originalPrice&&(was?was.from!==was.to&&y.price===was.to:true)){y.price=y.originalPrice;delete y.originalPrice;undone=true}
     else if(was&&was.from!==was.to&&y.originalPrice===was.from)delete y.originalPrice
     delete y.offerId;delete y.offerEnd;delete y.offerPct
    }
    if(gift&&!mine)setBonus(y,gift) // أشهر مجانية من عرض آخر ما زال ساريًا
    if(undone)restored++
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
 // النهايات أولًا: عرض يبدأ في لحظة انتهاء سابقه يجد الباقة خالية (كان يُتجاوز إن فُحص قبله)
 const due=[...snap.docs.filter(d=>d.data().status==='active'&&d.data().end<=now),...snap.docs.filter(d=>d.data().status==='scheduled'&&d.data().start<=now)]
 for(const d of due){
  try{
   if(d.data().status==='active')logger.info('offer end',{id:d.id,...await endOffer(db,d.id,'ended',now)})
   else logger.info('offer start',{id:d.id,...await startOffer(db,d.id,now)})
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
 // عرض انتهى وقته ولم يحن فحص الخادم بعد (كل 5 دقائق): يُنهى الآن حتى لا يمنع العرض الجديد
 const over=open.docs.filter(d=>d.data().status==='active'&&d.data().end<=now)
 for(const d of over)await endOffer(db,d.id,'ended',now)
 check(open.size-over.length<20,'يوجد 20 عرضًا نشطًا أو مجدولًا، أوقف أحدها أولًا')
 const ref=db.collection('offers').doc()
 await ref.set({...o,status:'scheduled',createdAt:now})
 if(o.start<=now+60000){
  const r=await startOffer(db,ref.id,now)
  return {id:ref.id,...r}
 }
 return {id:ref.id,scheduled:true}
}
module.exports={handle,runOffers,startOffer,endOffer,effectivePrice,discounted,validateCreate,notifyTime,normDur,planMonths,bonusLive,monthsText,basePlan,keepOffers}
