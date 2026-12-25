'use strict'
// العروض والتخفيضات (functions/offers.js مع حفظ الاستوديو): يعمل على محاكي Firestore المحلي فقط.
//   npx firebase emulators:exec --project demo-offers --only firestore,auth "node scripts/offers.test.cjs"
// آخر خطوة تشغّل مئات العمليات العشوائية (عروض تبدأ وتنتهي وتتوقف، وأسعار تتغير، ومنتجات تُحذف وتُرجع) وتقارن كل باقة بعد
// كل عملية بما يجب أن تكون عليه. SEED=رقم يعيد تجربة بعينها.
const assert=require('node:assert/strict'),path=require('node:path')
if(!process.env.FIRESTORE_EMULATOR_HOST){console.error('Emulator only');process.exit(1)}
const req=m=>require(require.resolve(m,{paths:[path.join(__dirname,'../functions')]}))
const {initializeApp}=req('firebase-admin/app'),{getFirestore}=req('firebase-admin/firestore')
const OWNER='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1',HOUR=3600000,DAY=24*HOUR
initializeApp({projectId:process.env.GCLOUD_PROJECT||'demo-offers'})
const db=getFirestore(),F=require('../functions/offers'),S=require('../functions/studio')
const auth={uid:OWNER,token:{}},quiet={info(){},warn(){},error(m,x){throw Error(m+' '+JSON.stringify(x))}}
const call=offer=>F.handle({auth,data:{action:'create',offer}}),stop=id=>F.handle({auth,data:{action:'stop',id}})
const save=data=>S.studioSave.run({data,auth,rawRequest:{}}),ops=(...o)=>save({ops:o})
const plans=async id=>(await db.doc('products/'+id).get()).data().plans,offer=async id=>(await db.doc('offers/'+id).get()).data()
const fails=async(p,re)=>{let e=null;try{await p}catch(x){e=x}assert.ok(e,'كان يجب أن يُرفض: '+re);assert.match(e.message,re)}
const passed=[],step=n=>passed.push(n)
const BASE=[{duration:'3 أشهر',price:'55 د.ل'},{duration:'12 شهر (سنة)',price:'135 د.ل'},{duration:'مدى الحياة',price:'200 د.ل'}]
const put=(id,list=BASE,more={})=>db.doc('products/'+id).set({category:'iptv',name:'سيرفر '+id,logo:'photo/n.png',description:'',plans:structuredClone(list),sortOrder:1,...more})
const make=async(o,start=Date.now(),end=start+7*DAY)=>{const r=db.collection('offers').doc();await r.set({scope:'products',productIds:['nova'],category:'',durations:[],name:'',notify:false,title:'',message:'',percent:0,bonus:0,start,end,status:'scheduled',createdAt:start,...o});return r.id}
const run=async(o,...t)=>{const id=await make(o,...t);await F.startOffer(db,id,t[0]);return id}
const near=()=>Date.now()+7*DAY

;(async()=>{
 // ---------------------------------------------------------------- الأنواع الثلاثة
 const now=Date.now(),ok=(x,at=now)=>F.validateCreate({scope:'products',productIds:['nova'],end:at+DAY,...x},at)
 assert.deepEqual([ok({kind:'both',percent:25,bonus:2}).percent,ok({kind:'both',percent:25,bonus:2}).bonus],[25,2])
 assert.equal(ok({percent:10}).kind,'percent');assert.equal(ok({kind:'percent',percent:10,bonus:5}).bonus,0);assert.equal(ok({kind:'months',percent:10,bonus:5}).percent,0)
 for(const [x,re] of [[{kind:'both',percent:25},/عدد الأشهر/],[{kind:'both',bonus:2},/النسبة/],[{kind:'both',percent:95,bonus:2},/النسبة/],[{kind:'both',percent:25,bonus:25},/عدد الأشهر/],[{kind:'other',percent:25,bonus:2},/غير صالحة/]])assert.throws(()=>ok(x),re)
 await fails(F.handle({auth:{uid:'x'},data:{action:'create',offer:{}}}),/المدير العام فقط/)
 step('الأنواع: تخفيض، أشهر مجانية، الاثنان معًا بشرط صحة الرقمين')

 // ---------------------------------------------------------------- عرض واحد فيه الاثنان
 await put('nova')
 let end=near(),r=await call({kind:'both',percent:25,bonus:2,scope:'products',productIds:['nova'],durations:[],end})
 assert.equal(r.started,true)
 assert.deepEqual(await plans('nova'),[
  {duration:'3 أشهر',price:'41 د.ل',originalPrice:'55 د.ل',offerId:r.id,offerEnd:end,offerPct:25,bonusMonths:2},
  {duration:'12 شهر (سنة)',price:'101 د.ل',originalPrice:'135 د.ل',offerId:r.id,offerEnd:end,offerPct:25,bonusMonths:2},
  {duration:'مدى الحياة',price:'150 د.ل',originalPrice:'200 د.ل',offerId:r.id,offerEnd:end,offerPct:25}])
 assert.equal(F.bonusLive((await plans('nova'))[1]),2);assert.equal(F.bonusLive((await plans('nova'))[1],end),0);assert.equal(F.effectivePrice((await plans('nova'))[1],end),'135 د.ل')
 await stop(r.id);assert.deepEqual(await plans('nova'),BASE);assert.equal((await offer(r.id)).status,'cancelled');assert.equal((await offer(r.id)).restored,3)
 step('الاثنان معًا في عرض واحد: السعر ينخفض والأشهر تُضاف، و«مدى الحياة» تأخذ التخفيض وحده، والإيقاف يعيد كل شيء')

 // ---------------------------------------------------------------- عرضان منفصلان، وكل منهما ينتهي في وقته
 for(const first of ['months','percent'])for(const over of ['months','percent']){
  await put('nova')
  const t=Date.now(),e={months:t+3*DAY,percent:t+5*DAY},id={}
  for(const kind of [first,first==='months'?'percent':'months'])id[kind]=await run({kind,percent:kind==='percent'?25:0,bonus:kind==='months'?2:0,durations:['12 شهر (سنة)']},t,e[kind])
  let p=(await plans('nova'))[1]
  assert.deepEqual(p,{duration:'12 شهر (سنة)',price:'101 د.ل',originalPrice:'135 د.ل',offerId:id.percent,offerEnd:e.percent,offerPct:25,bonusMonths:2,bonusId:id.months,bonusEnd:e.months},first)
  assert.equal(F.bonusLive(p,e.months-1),2);assert.equal(F.bonusLive(p,e.months),0)
  await F.endOffer(db,id[over],'ended',t+DAY);p=(await plans('nova'))[1]
  if(over==='months')assert.deepEqual(p,{duration:'12 شهر (سنة)',price:'101 د.ل',originalPrice:'135 د.ل',offerId:id.percent,offerEnd:e.percent,offerPct:25})
  else assert.deepEqual(p,{duration:'12 شهر (سنة)',price:'135 د.ل',bonusMonths:2,offerId:id.months,offerEnd:e.months})
  await F.endOffer(db,id[over==='months'?'percent':'months'],'ended',t+DAY)
  assert.deepEqual(await plans('nova'),BASE,first+' ثم إنهاء '+over)
 }
 step('تخفيض على باقة عليها أشهر مجانية (والعكس): يجتمعان، وأيهما انتهى أولًا يُزال وحده، ثم تعود الباقة كما كانت')

 // ---------------------------------------------------------------- الجزء الموجود من قبل لا يتغير
 await put('nova');const t0=Date.now()
 const cut=await run({kind:'percent',percent:10,durations:['3 أشهر']},t0),gift=await run({kind:'months',bonus:1,durations:['12 شهر (سنة)']},t0)
 const both=await run({kind:'both',percent:50,bonus:6},t0,t0+2*DAY);let list=await plans('nova')
 assert.deepEqual(list.map(x=>[x.price,x.bonusMonths||0,x.offerId,x.bonusId||'']),[['50 د.ل',6,cut,both],['68 د.ل',1,both,gift],['100 د.ل',0,both,'']])
 assert.equal((await F.startOffer(db,await make({kind:'both',percent:5,bonus:1},t0),t0)).empty,true) // كل باقة مكتملة: لا جديد
 list=await plans('nova');assert.deepEqual(list.map(x=>[x.price,x.bonusMonths||0]),[['50 د.ل',6],['68 د.ل',1],['100 د.ل',0]])
 await F.endOffer(db,both,'ended',t0);assert.deepEqual((await plans('nova')).map(x=>[x.price,x.bonusMonths||0,x.offerId||'',x.bonusId||'']),[['50 د.ل',0,cut,''],['135 د.ل',1,gift,''],['200 د.ل',0,'','']])
 await F.endOffer(db,cut);await F.endOffer(db,gift);assert.deepEqual(await plans('nova'),BASE)
 step('عرض فيه الاثنان على باقة عليها أحدهما: يُضاف الناقص فقط، والموجود يبقى بنسبته ووقته')

 // ---------------------------------------------------------------- اختيار المدير ألا يجتمع العرض مع عرض موجود
 await put('nova');const t2=Date.now(),g2=await run({kind:'months',bonus:2,durations:['12 شهر (سنة)']},t2),alone=await run({kind:'percent',percent:25,combine:false},t2)
 assert.deepEqual((await plans('nova')).map(x=>[x.price,x.bonusMonths||0,x.offerId,x.bonusId||'']),[['41 د.ل',0,alone,''],['135 د.ل',2,g2,''],['150 د.ل',0,alone,'']]);assert.equal((await offer(alone)).skipped,1)
 for(const kind of ['months','both'])assert.equal((await F.startOffer(db,await make({kind,percent:kind==='both'?5:0,bonus:1,combine:false},t2),t2)).empty,true)
 await F.endOffer(db,alone);await F.endOffer(db,g2);assert.deepEqual(await plans('nova'),BASE)
 assert.deepEqual([ok({percent:10}).combine,ok({percent:10,combine:true}).combine,ok({percent:10,combine:false}).combine],[true,true,false]);assert.throws(()=>ok({percent:10,combine:'no'}),/غير صالحة/)
 step('المدير يختار: يجتمع العرض مع الموجود، أو تبقى الباقة على عرضها وحده')

 // ---------------------------------------------------------------- المدير يعدّل المنتج والعروض تعمل
 const set=(id,prices,more={})=>ops({do:'product',id,set:{plans:BASE.map((x,i)=>({duration:x.duration,price:String(prices[i])})),...more}})
 await put('nova');end=near()
 const c1=await run({kind:'percent',percent:20},Date.now(),end),g1=await run({kind:'months',bonus:3},Date.now(),end+DAY)
 const before=await plans('nova')
 await ops({do:'product',id:'nova',set:{description:'وصف جديد'}});assert.deepEqual(await plans('nova'),before)
 await set('nova',['55','135','200'],{description:'وصف آخر'});assert.deepEqual(await plans('nova'),before) // الأسعار نفسها: لا يتغير أي عرض
 const changed=await set('nova',['55','150','200']);list=await plans('nova')
 assert.deepEqual(list[0],before[0]);assert.deepEqual(list[2],before[2])
 assert.deepEqual(list[1],{duration:'12 شهر (سنة)',price:'150 د.ل',bonusMonths:3,offerId:g1,offerEnd:end+DAY}) // توقف التخفيض وحده
 await save({undo:changed.id});assert.equal((await plans('nova'))[1].price,'135 د.ل')
 await F.endOffer(db,c1);await F.endOffer(db,g1);assert.deepEqual(await plans('nova'),BASE)
 step('حفظ المنتج لا يوقف العروض، وتغيير سعر باقة يوقف تخفيضها وحده وتبقى أشهرها المجانية')

 await put('nova');const b1=await run({kind:'both',percent:20,bonus:3},Date.now(),end)
 await set('nova',['55','90','200']);assert.deepEqual((await plans('nova'))[1],{duration:'12 شهر (سنة)',price:'90 د.ل',bonusMonths:3,offerId:b1,offerEnd:end})
 const c2=await run({kind:'percent',percent:10},Date.now(),end+DAY);assert.deepEqual((await plans('nova'))[1],{duration:'12 شهر (سنة)',price:'81 د.ل',originalPrice:'90 د.ل',offerId:c2,offerEnd:end+DAY,offerPct:10,bonusMonths:3,bonusId:b1,bonusEnd:end})
 await F.endOffer(db,b1);await F.endOffer(db,c2);assert.deepEqual((await plans('nova')).map(x=>x.price),['55 د.ل','90 د.ل','200 د.ل']);assert.ok((await plans('nova')).every(x=>Object.keys(x).length===2))
 step('تغيير السعر أثناء عرض فيه الاثنان: سعر المدير يبقى بعد انتهاء العرض')

 // ---------------------------------------------------------------- منتج يُحذف وله عرضان ثم يُرجع وقد انتهى أحدهما
 for(const over of ['percent','months']){
  await put('nova');const t=Date.now(),id={percent:await run({kind:'percent',percent:25},t),months:await run({kind:'months',bonus:2},t)},all=await plans('nova')
  await ops({do:'product.del',id:'nova'});await F.endOffer(db,id[over]);await ops({do:'product.back',id:'nova'})
  const p=(await plans('nova'))[1]
  if(over==='percent')assert.deepEqual(p,{duration:'12 شهر (سنة)',price:'135 د.ل',bonusMonths:2,offerId:id.months,offerEnd:all[1].bonusEnd})
  else assert.deepEqual(p,{duration:'12 شهر (سنة)',price:'101 د.ل',originalPrice:'135 د.ل',offerId:id.percent,offerEnd:all[1].offerEnd,offerPct:25})
  await F.endOffer(db,id.percent);await F.endOffer(db,id.months);assert.deepEqual(await plans('nova'),BASE)
 }
 step('منتج أُرجع من المحذوفات: يبقى العرض الساري، ويُزال الذي انتهى')

 // ---------------------------------------------------------------- الفحص كل 5 دقائق، والعرض الذي انتهى ولم يُفحص بعد
 for(let i=0;i<6;i++){
  await put('nova');const t=Date.now(),old=await run({kind:'both',percent:50,bonus:5},t-DAY,t-1000),next=await make({kind:'both',percent:20,bonus:1},t-500,t+DAY)
  await F.runOffers(quiet);assert.deepEqual((await plans('nova')).map(x=>[x.price,x.offerId]),[['44 د.ل',next],['108 د.ل',next],['160 د.ل',next]])
  assert.deepEqual([(await offer(old)).status,(await offer(next)).status],['ended','active']);await F.endOffer(db,next)
 }
 await put('nova');const late=await run({kind:'percent',percent:50},Date.now()-DAY,Date.now()-1000)
 r=await call({kind:'both',percent:10,bonus:2,scope:'all',end:near()});assert.equal(r.started,true);assert.equal((await offer(late)).status,'ended');assert.equal((await plans('nova'))[1].price,'122 د.ل')
 await stop(r.id);assert.deepEqual(await plans('nova'),BASE)
 step('عرض يبدأ في لحظة انتهاء سابقه يعمل كاملًا، وعرض انتهى ولم يُفحص بعد لا يمنع الجديد')

 // ---------------------------------------------------------------- الإشعار التلقائي
 const textOf=async o=>{await put('nova');const id=await run({notify:true,...o});const n=(await db.collection('broadcast_notifications').where('offerId','==',id).get()).docs[0].data();await F.endOffer(db,id);return [n.title,n.message.split('\n')[1]||n.message]}
 assert.deepEqual(await textOf({kind:'both',percent:25,bonus:2,name:'عرض رمضان'}),['🔥 عرض رمضان: خصم 25% + شهران مجانًا على سيرفر nova','• 12 شهر + شهران مجانًا: 135 د.ل ← 101 د.ل'])
 assert.deepEqual(await textOf({kind:'months',bonus:2}),['🎁 شهران مجانًا على سيرفر nova','• 12 شهر: 14 شهر بسعر 12 شهر'])
 assert.deepEqual(await textOf({kind:'percent',percent:25}),['🔥 خصم 25% على سيرفر nova','• 12 شهر: 135 د.ل ← 101 د.ل'])
 step('نص الإشعار يذكر الخصم والأشهر المجانية معًا')

 // ---------------------------------------------------------------- عمليات عشوائية كثيرة، ومقارنة كل باقة بما يجب أن تكون عليه
 const seed=Number(process.env.SEED)||Date.now()%1e9;let s=seed
 const rnd=n=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)%n},one=a=>a[rnd(a.length)]
 for(const d of (await db.collection('offers').get()).docs)await d.ref.delete()
 const IDS=['nova','x','mega'],DUR=['شهر واحد','6 أشهر','12 شهر (سنة)','مدى الحياة'],months={'شهر واحد':1,'6 أشهر':6,'12 شهر (سنة)':12},M={},O={}
 for(const [i,id] of IDS.entries()){M[id]={cat:i===2?'vip':'iptv',off:false,plans:DUR.map(d=>({d,base:5+rnd(200),cut:null,gift:null}))};await put(id,M[id].plans.map(x=>({duration:x.d,price:x.base+' د.ل'})),{category:M[id].cat})}
 const drop=id=>{for(const p of Object.values(M))if(!p.off)for(const x of p.plans){if(x.cut&&x.cut.id===id)x.cut=null;if(x.gift&&x.gift.id===id)x.gift=null}}
 const finish=async(id,why)=>{await F.endOffer(db,id,why,clock);O[id].on=false;drop(id)}
 const steps=Number(process.env.STEPS)||90;let clock=Date.now(),both2=0,log=''
 const check=async()=>{
  for(const id of IDS){
   const p=M[id];if(p.off)continue
   const real=await plans(id)
   for(const [i,x] of p.plans.entries()){
    const w={duration:x.d,price:(x.cut?x.cut.to:x.base)+' د.ل'}
    if(x.cut)Object.assign(w,{originalPrice:x.base+' د.ل',offerId:x.cut.id,offerEnd:O[x.cut.id].end,offerPct:x.cut.pct})
    if(x.gift){w.bonusMonths=x.gift.n;if(x.cut&&x.cut.id!==x.gift.id){w.bonusId=x.gift.id;w.bonusEnd=O[x.gift.id].end;both2++}else{w.offerId=x.gift.id;w.offerEnd=O[x.gift.id].end}}
    assert.deepEqual(real[i],w,'SEED='+seed+' '+id+' '+log)
   }
  }
 }
 for(let n=0;n<steps;n++){
  const act=rnd(12),open=Object.keys(O).filter(id=>O[id].on),up=IDS.filter(id=>!M[id].off)
  if(act<4){
   const kind=one(['percent','months','both','both']),scope=one(['products','products','category','all']),o={kind,percent:kind==='months'?0:1+rnd(90),bonus:kind==='percent'?0:1+rnd(24),scope,productIds:scope==='products'?IDS.filter(()=>rnd(2)):[],category:scope==='category'?'iptv':'',durations:rnd(2)?DUR.filter(()=>rnd(2)):[],combine:rnd(4)>0}
   if(scope==='products'&&!o.productIds.length)o.productIds=[one(IDS)]
   const e=clock+(1+rnd(10))*DAY,id=await make(o,clock,e);O[id]={end:e,on:true};await F.startOffer(db,id,clock);log=n+': عرض '+kind+' '+scope;let any=false
   for(const pid of up)if(scope==='all'||scope==='category'&&M[pid].cat==='iptv'||o.productIds.includes(pid))for(const x of M[pid].plans){
    if(o.durations.length&&!o.durations.includes(x.d)||!o.combine&&(x.cut||x.gift))continue
    const to=Math.round(x.base*(100-o.percent)/100)
    if(kind!=='months'&&!x.cut&&to>0&&to<x.base){x.cut={id,to,pct:o.percent};any=true}
    if(kind!=='percent'&&!x.gift&&months[x.d]){x.gift={id,n:o.bonus};any=true}
   }
   if(!any)O[id].on=false
   assert.equal((await offer(id)).status,any?'active':'ended',log)
  }else if(act<6){clock+=rnd(3)*DAY;log=n+': مرور الوقت';for(const id of open.filter(x=>O[x].end<=clock).sort(()=>rnd(2)-1))await finish(id,'ended')}
  else if(act<7&&open.length){log=n+': إيقاف';await finish(one(open),'cancelled')}
  else if(act<10&&up.length){
   const pid=one(up),k=rnd(4),x=M[pid].plans[k],to=rnd(3)?5+rnd(200):x.base;log=n+': سعر '+pid
   await ops({do:'product',id:pid,set:{description:'وصف '+n,plans:M[pid].plans.map((y,i)=>({duration:y.d,price:String(i===k?to:y.base)}))}})
   if(to!==x.base){x.base=to;x.cut=null}
  }else if(act<11&&up.length>1){const pid=one(up);log=n+': حذف '+pid;await ops({do:'product.del',id:pid});M[pid].off=true}
  else{const pid=IDS.find(id=>M[id].off);if(pid){log=n+': إرجاع '+pid;await ops({do:'product.back',id:pid});M[pid].off=false;for(const x of M[pid].plans){if(x.cut&&!O[x.cut.id].on)x.cut=null;if(x.gift&&!O[x.gift.id].on)x.gift=null}}}
  await check()
 }
 for(const pid of IDS)if(M[pid].off){await ops({do:'product.back',id:pid});M[pid].off=false;for(const x of M[pid].plans){if(x.cut&&!O[x.cut.id].on)x.cut=null;if(x.gift&&!O[x.gift.id].on)x.gift=null}}
 for(const id of Object.keys(O))if(O[id].on)await finish(id,'ended')
 for(const pid of IDS)assert.deepEqual(await plans(pid),M[pid].plans.map(x=>({duration:x.d,price:x.base+' د.ل'})),'SEED='+seed)
 assert.ok(both2>steps/20,'لم يجتمع عرضان بما يكفي: '+both2)
 step(steps+' عملية عشوائية ('+both2+' حالة اجتماع عرضين مختلفين): كل باقة كما يجب بعد كل عملية، وكل شيء يعود إلى أصله في النهاية')

 console.log(passed.map(x=>'✓ '+x).join('\n')+'\n'+passed.length+' خطوات ناجحة');process.exit(0)
})().catch(e=>{console.error(passed.map(x=>'✓ '+x).join('\n'));console.error(e);process.exit(1)})
