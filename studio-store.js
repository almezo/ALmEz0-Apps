(() => {
'use strict'
// بيانات استوديو الميزو (طلب المالك 2026-12-25: لا مسودة ولا نشر). كل شيء يُقرأ حيًّا من الموقع، وكل حفظ عملية
// صغيرة تمر بدالة الخادم studioSave (functions/studiosave.js) وتظهر للزبائن فورًا، ومعها سجل يتيح التراجع.
const OWNER='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'
const S={products:[],content:{},version:0,cards:{},trash:[],layout:null,offers:null,log:null}
const listeners=[],waiting=[]
let db
function changed(part){
 for(const w of waiting.splice(0)){w.parts.delete(part);if(w.parts.size)waiting.push(w);else w.done()}
 for(const f of listeners)f(part)
}
S.onChange=f=>listeners.push(f)

const err=(message,kind)=>Object.assign(Error(message),{kind})
S.signIn=()=>new Promise((ok,no)=>{
 if(!window.firebase||!firebase.auth)return no(err('تعذّر تحميل خدمات الموقع. تأكد من اتصال الإنترنت، ثم أعد فتح الاستوديو.','net'))
 const late=setTimeout(()=>no(err('تأخر التحقق من حسابك. تأكد من اتصال الإنترنت، ثم أعد فتح الاستوديو.','net')),25000)
 let asked
 firebase.auth().onAuthStateChanged(user=>{
  clearTimeout(asked)
  if(user&&user.uid===OWNER){clearTimeout(late);ok();S.signedOut&&S.signedOut(false);return}
  // قد يصل «لا يوجد مستخدم» لحظة قبل استرجاع الجلسة المحفوظة: ننتظر قليلًا قبل الحكم
  asked=setTimeout(()=>{
   clearTimeout(late)
   no(err(user?'هذه الصفحة للمدير العام فقط.':'سجّل الدخول في الموقع بحساب المدير العام، ثم افتح الاستوديو.','login'))
   if(S.signedOut)S.signedOut(true)
  },user?0:3500)
 })
})

const rows=snap=>snap.docs.map(x=>({...x.data(),id:x.id}))
S.load=()=>{
 db=firebase.firestore()
 // المنتجات والمحتوى والأقسام ضرورية؛ والباقي يغيب بهدوء إن لم تُنشر قواعده بعد
 const need=(part,query,take)=>new Promise((ok,no)=>query.onSnapshot(s=>{take(s);ok();changed(part)},no))
 const extra=(part,query,take)=>new Promise(ok=>query.onSnapshot(s=>{take(s);ok();changed(part)},()=>{S[part]=null;ok();changed(part)}))
 const soon=p=>Promise.race([p,new Promise(ok=>setTimeout(ok,6000))])
 return Promise.all([
  need('products',db.collection('products').orderBy('sortOrder'),s=>{S.products=rows(s).filter(p=>!p.deleted&&MZContent.detailsOf(p.category))}),
  need('content',db.doc('studioPublished/current'),s=>{const x=s.data()||{};S.content=x.content||{};S.version=x.version||0}),
  need('cards',db.doc('siteConfig/homeCards'),s=>{S.cards=s.data()||{}}),
  soon(extra('trash',db.collection('studioTrash').orderBy('at','desc').limit(50),s=>{S.trash=rows(s)})),
  soon(extra('layout',db.doc('siteConfig/adminLayout'),s=>{S.layout=s.data()||{}})),
  soon(extra('offers',db.collection('offers').orderBy('createdAt','desc').limit(40),s=>{S.offers=rows(s)})),
  soon(extra('log',db.collection('studioLog').orderBy('at','desc').limit(60),s=>{S.log=rows(s)}))
 ])
}

/** أخطاء الخادم بكلام مفهوم. رسائلنا نحن (failed-precondition) تأتي بالعربية كما هي. */
S.explain=e=>{
 const code=String(e&&e.code||'').replace(/^functions\//,''),msg=String(e&&e.message||'')
 if(navigator.onLine===false)return 'لا يوجد اتصال بالإنترنت. تعديلك باقٍ هنا، فأعد الحفظ عند عودة الاتصال.'
 if(code==='permission-denied')return 'هذه العملية للمدير العام فقط. سجّل الدخول بحسابك، ثم أعد المحاولة.'
 if(code==='unauthenticated')return 'انتهت جلستك. سجّل الدخول من جديد، ثم أعد المحاولة.'
 if(code==='unavailable'||code==='deadline-exceeded'||/network|offline|failed to fetch/i.test(msg))return 'الاتصال ضعيف ولم يصل الحفظ إلى الخادم. أعد المحاولة بعد قليل.'
 if(code==='resource-exhausted')return 'بلغ الخادم حد الاستعمال المؤقت. أعد المحاولة بعد دقائق.'
 if(code==='internal'||code==='not-found'||code==='unimplemented'||/^internal$/i.test(msg))return 'لم يُحفظ التعديل: دالة الحفظ على الخادم غير منشورة بعد، أو توقفت. انشر دوال الخادم المذكورة مع التحديث، ثم أعد المحاولة.'
 return /[\u0600-\u06ff]/.test(msg)?msg:'حدث خطأ غير متوقع. أعد المحاولة، وإن تكرر فأغلق الاستوديو وافتحه من جديد.'
}

const PART={product:'products',prices:'content',card:'cards',fabs:'layout'}
const partOf=op=>PART[op.do]||PART[op.do.split('.')[0]]||(op.do==='cards.order'?'cards':'content')
async function call(name,data,parts=[]){
 // نسجّل الانتظار قبل الطلب: قد تصل البيانات الجديدة قبل رد الخادم
 let done
 const arrived=new Promise(ok=>{done=ok}),w={parts:new Set(parts),done}
 if(parts.length)waiting.push(w);else done()
 try{
  const out=(await firebase.functions().httpsCallable(name)(data)).data||{}
  if(!out.nothing)await Promise.race([arrived,new Promise(ok=>setTimeout(ok,3500))])
  return out
 }finally{const i=waiting.indexOf(w);if(i!==-1)waiting.splice(i,1)}
}
S.save=ops=>call('studioSave',{ops},[...new Set(ops.map(partOf))])
S.undo=id=>call('studioSave',{undo:id},['log'])
S.redo=id=>call('studioSave',{redo:id},['log'])
S.offer=data=>call('studioOffer',data,['offers'])
window.StudioStore=S
})()
