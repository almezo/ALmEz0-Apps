(() => {
'use strict'
// The offline sandbox tool keeps everything in this browser; the real site saves drafts and publishes through the server.
const sandbox=Boolean(window.offlineCatalog)
const local=sandbox
const owner='7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'
const empty=()=>({elements:{},blocks:{},order:{},pages:{},theme:{},products:{}})
let db,rev=0,queue=Promise.resolve(),conflict=false
const key='studio.212.'+(sandbox?'test':'owner')
const original={}
const store={local,empty,history:[],jobs:[],catalog:[],cards:{},published:empty(),version:0,trash:[],layout:null,offers:[]}
function read(name,def){return JSON.parse(localStorage.getItem(key+name)||'null')??def}
function write(name,v){
 try{localStorage.setItem(key+name,JSON.stringify(v))}
 catch(err){
  if(err.name==='QuotaExceededError')throw Error('مساحة المتصفح غير كافية. صدّر المسودة من الإصدارات، ثم قلّل حجم الصور وأعد المحاولة.')
  throw err
 }
}
function publicContent(value){
 const {trash,...content}=value
 return content
}
function current(){
 const state=read('published',{})
 store.published=state.content||empty();store.version=state.version||0;store.history=state.history||[]
 store.jobs=state.jobs??read('jobs',[])
}
// Keep publication, history and timers in one atomic localStorage write.
function commitLocal(content,base,jobs){
 if((read('published',{}).version||0)!==base)throw Error('تغير الإصدار المنشور. راجع النسخة الأحدث.')
 const version=content?base+1:base
 const history=content?[{version:base,at:Date.now(),content:publicContent(store.published)},...store.history].slice(0,30):store.history
 write('published',{version,content:content||store.published,history,jobs})
 current()
}
store.start=async()=>{
 if(local){
  current()
  if(sandbox)store.catalog=window.offlineCatalog
  else {
   if(!window.firebase)throw Error('تعذّر التحقق من حساب المدير العام')
   await new Promise((ok,no)=>firebase.auth().onAuthStateChanged(u=>{
    if(u?.uid===owner)ok()
    else if(db)location.replace('index.html')
    else no(Error('يلزم الدخول أولًا بحساب المدير العام'))
   }))
   db=firebase.firestore()
   const [products,cards]=await Promise.all([
    db.collection('products').orderBy('sortOrder').get(),db.doc('siteConfig/homeCards').get()
   ])
   store.catalog=products.docs.map(x=>({...x.data(),id:x.id})).filter(p=>!p.deleted&&MZContent.detailsOf(p.category))
   store.cards=cards.data()||{}
  }
  const draft=read('draft',{})
  rev=draft.rev||0
  addEventListener('storage',e=>{if(e.key===key+'draft')conflict=true})
  store.runJobs()
  return read('draft',{}).content||store.published
 }
 if(!window.firebase)throw Error('تعذّر تحميل خدمة التحقق')
 await new Promise((ok,no)=>firebase.auth().onAuthStateChanged(u=>{
  if(u?.uid===owner)ok()
  else {no(Error('هذه المساحة للمدير العام فقط'));if(db)location.replace('index.html')}
 }))
 db=firebase.firestore()
 const [draft,published,products,cards,versions,jobs,trash,layout,offerList]=await Promise.all([
  db.doc('studioDrafts/current').get(),db.doc('studioPublished/current').get(),
  db.collection('products').orderBy('sortOrder').get(),db.doc('siteConfig/homeCards').get(),
  db.collection('studioVersions').orderBy('version','desc').limit(30).get(),
  db.collection('studioJobs').where('status','==','pending').get(),
  // سلة المنتجات المحذوفة وترتيب أزرار المدير: لو القواعد الجديدة ما تنشرتش بعد، الاستوديو يفتح عادي بدونهم
  db.collection('studioTrash').orderBy('at','desc').limit(50).get().catch(()=>null),
  db.doc('siteConfig/adminLayout').get().catch(()=>null),
  // العروض والتخفيضات (offers.js على السيرفر): الشغالة والمجدولة وآخر المنتهية
  db.collection('offers').orderBy('createdAt','desc').limit(40).get().catch(()=>null)
 ])
 store.offers=offerList?offerList.docs.map(x=>({...x.data(),id:x.id})):[]
 store.trash=trash?trash.docs.map(x=>({...x.data(),id:x.id})):[]
 store.layout=layout&&layout.exists?layout.data():null
 store.catalog=products.docs.map(x=>({...x.data(),id:x.id})).filter(p=>!p.deleted&&MZContent.detailsOf(p.category))
 store.cards=cards.data()||{}
 store.history=versions.docs.map(v=>v.data());store.jobs=jobs.docs.map(j=>({...j.data(),id:j.id}))
 store.published=published.data()?.content||empty();store.version=published.data()?.version||0
 rev=draft.data()?.rev||0
 Object.assign(original,draft.data()?.original||{})
 const cache=read('fallback',{})
 if(cache.content&&cache.rev===rev&&cache.base===store.version)return cache.content
 if(draft.exists&&draft.data().base!==store.version&&draft.data().content){
  if(!confirm('تغير الإصدار المنشور. هل تريد مراجعة المسودة القديمة فوق الإصدار الجديد؟ إلغاء يفتح النسخة المنشورة.'))return store.published
 }
 return draft.data()?.content||store.published
}
// ترتيب أزرار المدير العائمة (كان في المحرر القديم): يتحفظ طول، مش جزء من نشر الموقع
store.saveLayout=async layout=>{
 if(local)throw Error('غير متاح في التجربة المحلية')
 await db.doc('siteConfig/adminLayout').set({right:layout.right,left:layout.left,updatedAt:Date.now()},{merge:true})
 store.layout=layout
}
// العروض تتنفذ طول على المنتجات (مش جزء من المسودة)، والصفحة تتحدث بعدها باش تبان الأسعار الجديدة
store.offer=async data=>{
 if(local)throw Error('العروض غير متاحة في التجربة المحلية')
 return (await firebase.functions().httpsCallable('studioOffer')(data)).data
}
store.save=(content)=>{
 const snapshot=structuredClone(content)
 for(const [key,item] of Object.entries(snapshot.trash||{})){
  if(item.at<Date.now()-30*86400000)delete snapshot.trash[key]
 }
 const task=async()=>{
  if(conflict)throw Error('تعديلات من نافذة أخرى. صدّر مسودتك قبل إعادة التحميل.')
  if(local){
   if((read('draft',{}).rev||0)!==rev)throw Error('المسودة تغيرت في نافذة أخرى')
   write('draft',{rev:rev+1,content:snapshot});rev++
  }else{
   write('fallback',{rev,base:store.version,content:snapshot})
   const ref=db.doc('studioDrafts/current')
   await db.runTransaction(async t=>{
    const old=await t.get(ref)
    if((old.data()?.rev||0)!==rev){conflict=true;throw Error('تعارض مسودات')}
    for(const [id,patch] of Object.entries(snapshot.products)){
     const p=store.catalog.find(x=>x.id===id)
     if(!p)continue
     for(const field of Object.keys(patch)){
      if(!Object.hasOwn(original[id]??={},field))original[id][field]=p[field]??''
     }
    }
    t.set(ref,{content:snapshot,rev:rev+1,base:store.version,original})
   })
   rev++;localStorage.removeItem(key+'fallback')
  }
 }
 queue=queue.catch(()=>{}).then(task)
 return queue
}
function withoutOffers(content){
 const result=structuredClone(content)
 for(const group of result.pages?.devices?.catalog||[])for(const item of group.items)delete item.sale
 for(const p of Object.values(result.products))for(const x of p.plans||[])if(x.originalPrice){
  x.price=x.originalPrice;delete x.originalPrice
 }
 return result
}
store.publish=async(content,due,expiry=0)=>{
 await store.save(content)
 if(local){
  const base=store.version
  current()
  const jobs=[...store.jobs],id=crypto.randomUUID()
  const visible=publicContent(content)
  if(due)jobs.push({id,due,base,content:visible})
  if(expiry)jobs.push({id:crypto.randomUUID(),parent:due?id:null,due:expiry,base:base+1,content:withoutOffers(visible),offer:visible})
  commitLocal(due?null:visible,base,jobs)
 }else{
  await firebase.functions().httpsCallable('studioPublish')({rev,base:store.version,due:due||0,expiry})
  location.reload()
 }
}
store.cancel=async id=>{
 if(local){current();commitLocal(null,store.version,store.jobs.filter(j=>j.id!==id&&j.parent!==id))}
 else {await firebase.functions().httpsCallable('studioPublish')({cancel:id});location.reload()}
}
store.runJobs=()=>{
 if(!local)return
 current()
 for(const j of store.jobs.filter(j=>j.due<=Date.now()).sort((a,b)=>a.due-b.due)){
  if(j.base!==store.version||j.offer&&JSON.stringify(store.published)!==JSON.stringify(j.offer))continue
  const draft=read('draft',{}),remaining=store.jobs.filter(x=>x.id!==j.id)
  commitLocal(publicContent(j.content),j.base,remaining)
  // Preserve unrelated edits and deleted items.
  if(j.offer&&draft.content&&draft.rev===rev&&JSON.stringify(publicContent(draft.content))===JSON.stringify(j.offer)){
   const next={...j.content,trash:draft.content.trash||{}}
   write('draft',{rev:rev+1,content:next});rev++
   store.onExpiry?.(j.offer,next)
  }
 }
}
store.ai=async prompt=>{
 if(local)throw Error('التجربة المحلية لا تتصل بأي خدمة خارجية')
 return (await firebase.functions().httpsCallable('studioSuggest')({prompt})).data
}
window.StudioStore=store
})()
