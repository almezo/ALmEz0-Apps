'use strict'
// حفظ الاستوديو (functions/studiosave.js + firestore.rules): يعمل على المحاكي المحلي فقط (Firestore + Auth).
//   npx firebase emulators:exec --project demo-studio --only firestore,auth "node scripts/studio-save.test.cjs"
const assert=require('node:assert/strict'),path=require('node:path')
if(!process.env.FIRESTORE_EMULATOR_HOST||!process.env.FIREBASE_AUTH_EMULATOR_HOST){console.error('Emulator only');process.exit(1)}
const req=m=>require(require.resolve(m,{paths:[path.join(__dirname,'../functions')]}))
const {initializeApp}=req('firebase-admin/app'),{getFirestore,Timestamp}=req('firebase-admin/firestore'),{getAuth}=req('firebase-admin/auth')
const PROJECT='demo-studio',OWNER='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'
initializeApp({projectId:PROJECT})
const db=getFirestore(),S=require('../functions/studio'),offers=require('../functions/offers')
const get=async p=>{const d=await db.doc(p).get();return d.exists?d.data():null}
const content=async()=>(await get('studioPublished/current')).content
const save=(data,uid=OWNER)=>S.studioSave.run({data,auth:uid?{uid,token:{}}:null,rawRequest:{}})
const ops=(...o)=>save({ops:o})
const fails=async(p,re)=>{let e=null;try{await p}catch(x){e=x}assert.ok(e,'كان يجب أن يُرفض: '+re);assert.match(e.message,re)}
const passed=[],step=n=>passed.push(n)
const firebase=require('firebase/app');require('firebase/auth');require('firebase/firestore')
const PIX='data:image/png;base64,iVBORw0KGgo=',hex=c=>c.repeat(32)

// كل عملية: نفّذها، تأكد من أثرها، تراجع (كل شيء كما كان)، أعدها (الأثر نفسه)
async function dump(){
 const out={}
 for(const c of ['products','siteConfig','inventory','company_code_settings','orders','studioTrash'])for(const d of (await db.collection(c).get()).docs)out[c+'/'+d.id]=d.data()
 out.content=await content()
 for(const [k,x] of Object.entries(out))if(k.startsWith('inventory/')){delete x.lastUpdated;delete x.movedAt;delete x.renamedFrom}else if(k==='siteConfig/adminLayout')delete x.updatedAt
 else if(k.startsWith('studioTrash/'))delete x.at
 return out
}
async function cycle(name,list,after,{loose}={}){
 const before=await dump(),r=await ops(...list)
 assert.ok(r.id,name+': بلا رقم سجل');assert.ok(r.lines.length,name+': بلا وصف')
 await after(await content());const done=await dump()
 const u=await save({undo:r.id});assert.equal(u.undone,true)
 if(!loose)assert.deepStrictEqual(await dump(),before,name+': التراجع لم يُرجع كل شيء كما كان')
 const again=await save({redo:r.id});assert.equal(again.undone,false)
 if(!loose)assert.deepStrictEqual(await dump(),done,name+': الإعادة لم تُرجع التعديل كما كان')
 await after(await content())
 const log=await get('studioLog/'+r.id);assert.equal(log.undone,false);assert.ok(Array.isArray(log.undo)&&log.undo.length)
 step(name);return r
}

;(async()=>{
 const auth=getAuth(),users={}
 await auth.createUser({uid:OWNER,email:'owner@t.com',password:'secret123'})
 for(const k of ['admin','staff','cust'])users[k]=(await auth.createUser({email:k+'@t.com',password:'secret123'})).uid
 await db.doc('admins/'+OWNER).set({at:1});await db.doc('admins/'+users.admin).set({at:1})
 await db.doc('customers/'+users.staff).set({role:'staff',firstName:'سالم'});await db.doc('customers/'+users.cust).set({firstName:'محمد'})
 const plans=[{duration:'3 أشهر',price:'55 د.ل'},{duration:'12 شهر (سنة)',price:'150 د.ل'}]
 await db.doc('products/x').set({category:'iptv',name:'سيرفر اكس (X)',description:'وصف',logo:'photo/x.png',plans,sortOrder:10,apps:{android:[{name:'أ',link:'https://a.example/x'}],ios:[{name:'آيفون',link:'https://a.example/ios'}]},createdAt:Timestamp.fromMillis(1e12)})
 await db.doc('products/nova').set({category:'iptv',name:'سيرفر نوفا (Nova)',description:'',logo:'photo/n.png',plans:[{duration:'12 شهر',price:'135 د.ل'}],sortOrder:20})
 await db.doc('products/mega').set({category:'iptv',name:'سيرفر ميجا (Mega)',description:'',logo:'photo/m.png',plans:[{duration:'12 شهر',price:'100 د.ل'}],sortOrder:20})
 await db.doc('products/vip1').set({category:'vip',name:'باقات VIP1',description:'',logo:'photo/v.png',plans:[{duration:'شهر واحد',price:'30 د.ل'}],sortOrder:300})
 await db.doc('inventory/سيرفر اكس (X)').set({count:120});await db.doc('siteConfig/inventoryOrder').set({order:['سيرفر نوفا (Nova)','سيرفر اكس (X)']})
 await db.doc('company_code_settings/main').set({servers:{a:{product:'سيرفر اكس (X)',label:'X'},b:{label:'Nova'}}})
 await db.doc('orders/MZ-AAAAAA').set({productId:'x',productName:'سيرفر اكس (X)',status:'new'});await db.doc('orders/MZ-BBBBBB').set({productId:'x',productName:'سيرفر اكس (X)',status:'done',saleId:'s'})
 await db.doc('siteConfig/homeCards').set({iptv:{name:'اشتراكات IPTV',enabled:true},player:{name:'مشغل الميزو',enabled:true}})
 const first={elements:{'product.vip1.plans-container':{hide:true},'smart.part0':{text:'عنوان قديم',size:'20'},'index.card.iptv.image':{pic:'95'}},blocks:{},pages:{},order:{},theme:{},products:{}}
 await db.doc('studioPublished/current').set({version:8,content:first,at:1})

 // ---------------------------------------------------------------- الصلاحيات
 for(const uid of [null,users.cust,users.staff,users.admin])await fails(save({ops:[{do:'product',id:'x',set:{state:'out'}}]},uid),/المدير العام فقط/)
 assert.equal((await get('products/x')).state,undefined)
 step('المدير العام وحده يحفظ')

 // ---------------------------------------------------------------- المنتجات
 for(const [state,word] of [['out',/انتهت الكمية/],['off',/غير متوفر/],['hide',/مخفي عن الزبائن/]]){
  const r=await cycle('حالة المنتج: '+state,[{do:'product',id:'x',set:{state}}],async()=>assert.equal((await get('products/x')).state,state))
  assert.match(r.lines[0],word);await ops({do:'product',id:'x',set:{state:''}});assert.ok(!('state' in await get('products/x')))
 }
 assert.deepEqual(await ops({do:'product',id:'x',set:{state:''}}),{nothing:true})
 step('حفظ بلا تغيير لا يكتب شيئًا')

 await cycle('تغيير الاسم ينقل المخزن والترتيب والأكواد والطلبات المفتوحة',[{do:'product',id:'x',set:{name:'سيرفر إكس'}}],async()=>{
  assert.equal((await get('products/x')).name,'سيرفر إكس')
  assert.equal((await get('inventory/سيرفر إكس')).count,120);assert.equal((await get('inventory/سيرفر اكس (X)')).movedTo,'سيرفر إكس')
  assert.deepEqual((await get('siteConfig/inventoryOrder')).order,['سيرفر نوفا (Nova)','سيرفر إكس'])
  assert.equal((await get('company_code_settings/main')).servers.a.product,'سيرفر إكس')
  assert.equal((await get('orders/MZ-AAAAAA')).productName,'سيرفر إكس');assert.equal((await get('orders/MZ-BBBBBB')).productName,'سيرفر اكس (X)')
 },{loose:true})
 await fails(ops({do:'product',id:'nova',set:{name:'سيرفر إكس'}}),/يوجد منتج آخر بالاسم/)
 await fails(ops({do:'product',id:'nova',set:{name:'أ/ب'}}),/علامة ممنوعة/)
 await fails(ops({do:'product',id:'nova',set:{name:' '}}),/اكتب اسم المنتج/)

 await cycle('الوصف والصورة والأسعار وروابط الآيفون معًا',[{do:'product',id:'x',set:{description:'سطر\nسطر',logo:PIX,plans:[{duration:'3 أشهر',price:'60'},{duration:'6 أشهر',price:'90.5'},{duration:'12 شهر (سنة)',price:'150 د.ل'}],ios:[{name:'تطبيق',link:'https://apps.apple.com/x'}]}}],async()=>{
  const p=await get('products/x')
  assert.equal(p.description,'سطر\nسطر');assert.equal(p.logo,PIX)
  assert.deepEqual(p.plans.map(y=>y.price),['60 د.ل','90.5 د.ل','150 د.ل']);assert.equal(p.apps.ios[0].link,'https://apps.apple.com/x');assert.equal(p.apps.android[0].link,'https://a.example/x')
  assert.ok(p.createdAt instanceof Timestamp)
 })
 await fails(ops({do:'product',id:'x',set:{plans:[]}}),/اشتراكًا واحدًا على الأقل/)
 await fails(ops({do:'product',id:'x',set:{plans:[{duration:'3 أشهر',price:'0'}]}}),/سعرًا صحيحًا/)
 await fails(ops({do:'product',id:'x',set:{plans:[{duration:'سنة',price:'9'},{duration:'12 شهر',price:'9'}]}}),/مكررة/)
 await fails(ops({do:'product',id:'x',set:{ios:[{name:'أ',link:'javascript:alert(1)'}]}}),/https/)
 await fails(ops({do:'product',id:'x',set:{logo:'https://a.example/x" onerror="a'}}),/صورة المنتج/)
 await fails(ops({do:'product',id:'x',set:{category:'vip'}}),/غير صالحة/)
 step('القيم الخاطئة مرفوضة برسالة واضحة')

 const id='studio_'+hex('a')
 await cycle('منتج جديد',[{do:'product.new',id,category:'smartApps',set:{name:'مشغل جديد',logo:PIX,description:'',plans:[{duration:'12 شهر',price:'40'}]}}],async()=>{const p=await get('products/'+id);assert.equal(p.category,'smartApps');assert.ok(p.sortOrder>1e12)},{loose:true})
 await fails(ops({do:'product.new',id:'studio_'+hex('b'),category:'smartApps',set:{name:'بلا صورة',plans:[{duration:'12 شهر',price:'40'}]}}),/اختر صورة/)
 await fails(ops({do:'product.new',id:'studio_'+hex('b'),category:'sec_'+hex('c').slice(0,8),set:{name:'قسم مجهول',logo:PIX,plans:[{duration:'12 شهر',price:'40'}]}}),/اختر القسم/)
 await cycle('حذف منتج ثم إرجاعه بكل حقوله',[{do:'product.del',id:'mega'}],async()=>{assert.equal(await get('products/mega'),null);assert.equal((await get('studioTrash/mega')).data.name,'سيرفر ميجا (Mega)')})
 await ops({do:'product.back',id:'mega'});assert.equal((await get('products/mega')).sortOrder,20);assert.equal(await get('studioTrash/mega'),null)
 await fails(ops({do:'product.back',id:'mega'}),/المنتج موجود/)
 await cycle('ترتيب المنتجات',[{do:'product.order',category:'iptv',ids:['mega','x','nova']}],async()=>{
  const l=(await db.collection('products').where('category','==','iptv').get()).docs.map(d=>[d.id,d.data().sortOrder]).sort((a,b)=>a[1]-b[1]);assert.deepEqual(l.map(x=>x[0]),['mega','x','nova'])
 },{loose:true})
 assert.equal((await get('products/vip1')).sortOrder,300)
 await cycle('إظهار أسعار مخفية من الاستوديو السابق',[{do:'prices',id:'vip1'}],async c=>assert.equal(c.elements['product.vip1.plans-container'],undefined))

 // ---------------------------------------------------------------- العروض مع الحفظ
 const o=await offers.handle({auth:{uid:OWNER,token:{}},data:{action:'create',offer:{kind:'percent',percent:20,scope:'products',productIds:['nova'],durations:[],end:Date.now()+3600000}}}).catch(e=>e)
 if(!(o instanceof Error)){
  const live=(await get('products/nova')).plans[0];assert.equal(live.originalPrice,'135 د.ل');assert.equal(live.price,'108 د.ل')
  await ops({do:'product',id:'nova',set:{description:'وصف نوفا'}});assert.equal((await get('products/nova')).plans[0].price,'108 د.ل')
  await ops({do:'product',id:'nova',set:{plans:[{duration:'12 شهر',price:'135'},{duration:'6 أشهر',price:'80'}]}})
  const p=(await get('products/nova')).plans;assert.equal(p[0].price,'108 د.ل');assert.equal(p[0].originalPrice,'135 د.ل');assert.equal(p[1].price,'80 د.ل')
  step('العرض الشغال يبقى كما هو عند حفظ المنتج')
 }else throw o

 // ---------------------------------------------------------------- النصوص والصور
 await cycle('تغيير نص',[{do:'text',o:'تحميل مشغل الميزو (APK)',t:'نزّل المشغل',size:18,color:'#FF0000'}],async c=>assert.deepEqual(c.texts.find(x=>x.o==='تحميل مشغل الميزو (APK)'),{o:'تحميل مشغل الميزو (APK)',t:'نزّل المشغل',size:18,color:'#ff0000'}))
 await cycle('نص فيه أماكن متغيرة',[{do:'text',o:'الوقت المتبقي للدفع: {1}',t:'بقي {1}',n:['الوقت المتبقي للدفع: قليل']}],async c=>assert.equal(c.texts.find(x=>/^الوقت/.test(x.o)).t,'بقي {1}'))
 await fails(ops({do:'text',o:'السعر: {1}',t:'{2}'}),/رمز غير موجود/);await fails(ops({do:'text',o:'السعر: {1}',t:'  '}),/اكتب النص الجديد/)
 await cycle('إخفاء نص',[{do:'text',o:'يوجد عرض',t:'',hide:true}],async c=>assert.deepEqual(c.texts.find(x=>x.o==='يوجد عرض'),{o:'يوجد عرض',hide:true}))
 await cycle('نص معدّل بالاستوديو السابق ينتقل إلى الطريقة الجديدة',[{do:'text',o:'العنوان الأصلي',t:'عنوان جديد',legacy:'smart.part0'}],async c=>{assert.deepEqual(c.elements['smart.part0'],{size:'20'});assert.equal(c.texts.find(x=>x.o==='العنوان الأصلي').t,'عنوان جديد')})
 await cycle('إرجاع النص الأصلي',[{do:'text',o:'يوجد عرض'}],async c=>assert.ok(!c.texts.some(x=>x.o==='يوجد عرض')),{loose:true})
 await cycle('تغيير صورة ثابتة',[{do:'image',o:'photo/logo.png',src:PIX,w:60}],async c=>assert.deepEqual(c.images,[{o:'photo/logo.png',src:PIX,w:60}]),{loose:true})
 await cycle('إخفاء صورة',[{do:'image',o:'photo/logo.png',hide:true}],async c=>assert.deepEqual(c.images,[{o:'photo/logo.png',hide:true}]))

 // ---------------------------------------------------------------- الأقسام
 await cycle('قسم رئيسي: اسم وإيقاف برسالة',[{do:'card',key:'iptv',set:{name:'السيرفرات',mode:'stop',reason:'صيانة'}}],async()=>{const c=(await get('siteConfig/homeCards')).iptv;assert.deepEqual(c,{name:'السيرفرات',enabled:false,reason:'صيانة'})},{loose:true})
 await cycle('قسم رئيسي: إخفاء',[{do:'card',key:'iptv',set:{mode:'hide'}}],async()=>{const c=(await get('siteConfig/homeCards')).iptv;assert.equal(c.hidden,true);assert.equal(c.enabled,false)})
 await ops({do:'card',key:'iptv',set:{mode:'on'}});assert.ok(!(await get('siteConfig/homeCards')).iptv.hidden)
 const sec='sec_'+hex('d').slice(0,8)
 await cycle('قسم جديد',[{do:'section',id:sec,set:{name:'قسم التجربة',image:PIX,desc:'وصف'}}],async c=>{assert.equal(c.sections[sec].name,'قسم التجربة');assert.equal(c.elements['index.card.'+sec+'.image'].pic,'95')},{loose:true})
 await cycle('ترتيب الأقسام مع قسم جديد',[{do:'cards.order',keys:[sec,'player','iptv','smart','vip','devices']}],async c=>{assert.deepEqual(c.order['index-cards'].slice(0,2),['index.card.'+sec,'index.card.web-player']);assert.deepEqual((await get('siteConfig/homeCards'))._order,['player','iptv','smart','vip','devices'])},{loose:true})
 await cycle('حجم الشعارات',[{do:'logos',size:88}],async c=>assert.ok(['iptv','smart','vip','devices','web-player',sec].every(k=>c.elements['index.card.'+k+'.image'].pic==='88')))
 const pid='studio_'+hex('e')
 await ops({do:'product.new',id:pid,category:sec,set:{name:'منتج القسم',logo:PIX,plans:[{duration:'شهر واحد',price:'5'}]}})
 await fails(ops({do:'section.del',id:sec}),/في هذا القسم منتجات/)
 await ops({do:'product.del',id:pid});await ops({do:'section.del',id:sec});assert.equal(((await content()).sections||{})[sec],undefined)
 await fails(ops({do:'product.back',id:pid}),/قسم هذا المنتج محذوف/)
 step('لا يُحذف قسم فيه منتجات، ولا يرجع منتج قسمه محذوف')

 // ---------------------------------------------------------------- الإضافات والأجهزة والتواصل
 const b='block.'+hex('f')
 for(const [kind,set] of [['text',{text:'مرحبًا'}],['image',{src:PIX,href:'iptv.html'}],['button',{label:'اتصل',href:'tel:+218900000000'}],['ad',{text:'إعلان',body:'سطر',src:PIX,label:'شاهد',href:'https://a.example/'}]])
  await cycle('إضافة إلى الصفحة: '+kind,[{do:'block',id:'block.'+hex({text:'1',image:'2',button:'3',ad:'4'}[kind]),set:{page:'index',kind,at:1,...set}}],async c=>assert.equal(c.blocks['block.'+hex({text:'1',image:'2',button:'3',ad:'4'}[kind])].kind,kind))
 await fails(ops({do:'block',id:b,set:{page:'index',kind:'button',label:'أ',href:'javascript:alert(1)'}}),/الرابط/)
 await fails(ops({do:'block',id:b,set:{page:'admin-dashboard',kind:'text',text:'أ'}}),/اختر الصفحة/)
 await cycle('حذف إضافة',[{do:'block.del',id:'block.'+hex('1')}],async c=>assert.equal(c.blocks['block.'+hex('1')],undefined))
 await cycle('الأجهزة الإلكترونية',[{do:'devices',catalog:[{id:'tv',name:'أجهزة TV',items:[{id:'d1',name:'جهاز',price:'250',sale:200,status:'ready',href:'https://a.example/'}]}],note:'إضافة جهاز'}],async c=>assert.equal(c.pages.devices.catalog[0].items[0].sale,200))
 await cycle('أرقام التواصل',[{do:'contact',phone:'0900000000',facebook:'https://facebook.com/x',whatsapp:'0900000000'}],async c=>assert.equal(c.elements['global.contact2'].href,'https://wa.me/218900000000'))
 await cycle('الأزرار العائمة للمدير',[{do:'fabs',right:['a'],left:['b','c']}],async()=>assert.deepEqual((await get('siteConfig/adminLayout')).left,['b','c']),{loose:true})
 await fails(ops({do:'element',key:'x.y',value:{hide:true}}),/عملية غير معروفة/);await fails(ops({do:'constructor'}),/عملية غير معروفة/);await fails(save({}),/غير صالحة/)

 // ---------------------------------------------------------------- التراجع والتزامن
 const a=await ops({do:'text',o:'نص مشترك',t:'أول'}),z=await ops({do:'text',o:'نص مشترك',t:'ثان'}),other=await ops({do:'text',o:'نص آخر',t:'مستقل'})
 await fails(save({undo:a.id}),/التعديل الأحدث أولًا/)
 await save({undo:z.id});await fails(save({undo:z.id}),/سبق التراجع/);await save({undo:a.id})
 {const c=await content();assert.ok(!c.texts.some(x=>x.o==='نص مشترك'));assert.ok(c.texts.some(x=>x.o==='نص آخر'))}
 await fails(save({undo:'x'.repeat(20)}),/سبق التراجع|غير صالح|لا يمكن/);await fails(save({undo:'../a'}),/غير صالحة/)
 step('التراجع بالترتيب: الأحدث أولًا، ولا يمس غيره')

 const v=(await get('studioPublished/current')).version
 await Promise.all([1,2,3,4].map(i=>ops({do:'text',o:'متزامن '+i,t:'قيمة '+i})))
 {const p=await get('studioPublished/current');assert.equal(p.version,v+4);for(const i of [1,2,3,4])assert.ok(p.content.texts.some(x=>x.o==='متزامن '+i))}
 step('أربعة حفظ في اللحظة نفسها: كلها محفوظة')

 await db.doc('studioLog/old').set({at:Date.now()-130*86400000,lines:['قديم'],keys:[],undone:false});await ops({do:'text',o:'نص آخر',t:'بعد شهور'})
 assert.equal(await get('studioLog/old'),null)
 step('السجل الأقدم من 120 يومًا يُنظَّف')

 const big='data:image/png;base64,'+'A'.repeat(450000),n=await dump()
 await ops({do:'image',o:'photo/big1.png',src:big});await fails(ops({do:'image',o:'photo/big2.png',src:big}),/امتلأت المساحة/)
 await ops({do:'image',o:'photo/big1.png'});assert.deepEqual((await dump()).content.images,n.content.images)
 step('حد المساحة برسالة واضحة، والتراجع عن الصورة الكبيرة يعمل')

 // ---------------------------------------------------------------- نسخة استوديو قديمة ما زالت مثبتة
 {
  const p=await get('studioPublished/current'),{texts,images,...old}=p.content
  await db.doc('studioDrafts/current').set({rev:1,base:p.version,original:{},content:old})
  await S.studioPublish.run({data:{base:p.version,rev:1},auth:{uid:OWNER,token:{}},rawRequest:{}})
  const c=await content();assert.deepEqual(c.texts,texts);assert.deepEqual(c.images,images)
  step('النشر من نسخة قديمة لا يمحو نصوص وصور الاستوديو الجديد')
 }

 // ---------------------------------------------------------------- قواعد القراءة والكتابة
 const as=async(name,email)=>{const app=firebase.initializeApp({apiKey:'demo',projectId:PROJECT,authDomain:'x'},name);app.auth().useEmulator('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST);const [h,p]=process.env.FIRESTORE_EMULATOR_HOST.split(':');app.firestore().useEmulator(h,Number(p));if(email)await app.auth().signInWithEmailAndPassword(email,'secret123');return app.firestore()}
 const denied=async p=>{let ok=false;try{await p}catch(e){ok=e.code==='permission-denied'}assert.ok(ok,'كان يجب أن تمنعه القواعد')}
 const own=await as('owner','owner@t.com')
 assert.ok((await own.collection('studioLog').orderBy('at','desc').limit(60).get()).size>5)
 await denied(own.doc('studioLog/zz').set({at:1}));await denied(own.doc('studioPublished/current').set({version:1}))
 for(const [k,e] of [['admin','admin@t.com'],['staff','staff@t.com'],['cust','cust@t.com'],['guest','']]){
  const c=await as(k,e);await denied(c.collection('studioLog').limit(1).get());assert.ok((await c.doc('studioPublished/current').get()).exists)
  await denied(c.doc('products/x').update({state:'out'}))
 }
 step('السجل للمدير العام وحده، والمحتوى المنشور يقرؤه الجميع، ولا يغيّر الحالة غيره')

 console.log('✅ '+passed.length+'/'+passed.length);passed.forEach((p,i)=>console.log('  '+(i+1)+'. '+p));process.exit(0)
})().catch(e=>{console.error('❌ بعد '+passed.length+' خطوة ('+passed.at(-1)+'):',e);process.exit(1)})
