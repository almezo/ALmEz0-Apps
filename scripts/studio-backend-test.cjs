// In-memory transactions, no Firebase app or network required.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const exportsUnderTest={},data=new Map()
const ref=path=>({path,id:path.split('/').pop()})
const snap=r=>({ref:r,exists:data.has(r.path),data:()=>structuredClone(data.get(r.path))})
const db={
 doc:ref,collection:k=>({
  doc:(id='job'+data.size)=>ref(k+'/'+id),
  where:(key,op,value)=>({get:async()=>({docs:[...data.keys()].filter(path=>path.startsWith(k+'/')&&data.get(path)[key]===value).map(path=>snap(ref(path)))})})
 }),
 runTransaction:async fn=>{
  const writes=new Map()
  const tx={
   get:async r=>{assert.equal(writes.size,0);return snap(r)},
   set:(r,v)=>writes.set(r.path,v),
   create:(r,v)=>{assert(!data.has(r.path));writes.set(r.path,v)},
   update:(r,v)=>{assert(data.has(r.path));writes.set(r.path,{...data.get(r.path),...v})}
  }
  const result=await fn(tx)
  for(const [k,v] of writes)data.set(k,structuredClone(v))
  return result
 }
}
class LocalError extends Error{constructor(code,msg){super(msg);this.code=code}}
const modules={
 'firebase-functions/v2/https':{onCall:(...args)=>args.at(-1),HttpsError:LocalError},
 'firebase-functions/v2/scheduler':{onSchedule:(_,fn)=>fn},
 'firebase-admin/firestore':{getFirestore:()=>db},
 'firebase-functions/params':{defineSecret:()=>null},
 'node:util':require('node:util')
}
vm.runInNewContext(fs.readFileSync('functions/studio.js','utf8'),{exports:exportsUnderTest,require:name=>modules[name],structuredClone,Buffer})
const auth={uid:'7Rfvdr6GpwPcY9uDQwX0fIuWeRv1'}
const publish=(base,rev,due=0)=>exportsUnderTest.studioPublish({auth,data:{base,rev,due}})
const plan=n=>[{duration:'شهر',price:n+' د.ل'}]
const current='studioDrafts/current',pub='studioPublished/current'
async function run(){
 for(const actor of [null,{uid:'staff'},{uid:'admin'}])
  await assert.rejects(exportsUnderTest.studioPublish({auth:actor,data:{}}),{code:'permission-denied'})
 const initial={name:'A',plans:plan(55),sortOrder:20}
 data.set('products/test',initial)
 const draft={rev:1,base:0,original:{test:initial},content:{elements:{},blocks:{},order:{},pages:{},theme:{},products:{test:{name:'B',plans:plan(45)}},trash:{private:true}}}
 data.set(current,draft)
 await assert.rejects(publish(0,0))
 await publish(0,1)
 assert.equal(data.get(pub).version,1)
 assert.equal(data.get(pub).content.trash,undefined)
 assert.equal(data.get(pub).content.products.test.name,'B')
 assert.equal(data.get('products/test').name,'A')
 assert.deepEqual(data.get('products/test').plans,plan(45))
 assert.deepEqual(data.get('studioVersions/0').content.products.test.plans,plan(55))
 const second=data.get(current)
 second.original={test:{plans:plan(45)}}
 second.content.products.test.plans=plan(-1)
 await assert.rejects(publish(1,2))
 second.content.products.test.plans=plan(30)
 second.original.test.plans=plan(60)
 await assert.rejects(publish(1,2))
 assert.equal(data.get(pub).version,1)
 second.original.test.plans=plan(45)
 const scheduled=await publish(1,2,Date.now()+60000)
 assert.equal(data.get(pub).version,1)
 data.get('studioJobs/'+scheduled.id).due=Date.now()-1000
 await exportsUnderTest.studioSchedule()
 assert.equal(data.get(pub).version,2)
 assert.equal(data.get('studioJobs/'+scheduled.id).status,'published')
 assert.deepEqual(data.get('products/test').plans,plan(30))
 await exportsUnderTest.studioSchedule()
 assert.equal(data.get(pub).version,2)
 const sale=data.get(current)
 sale.original={test:{plans:plan(30)}}
 sale.content.products.test.plans=[{duration:'شهر',price:'23 د.ل',originalPrice:'30 د.ل'}]
 await exportsUnderTest.studioPublish({auth,data:{base:2,rev:sale.rev,expiry:Date.now()+60000}})
 assert.equal(data.get('products/test').plans[0].price,'23 د.ل')
 const restore=[...data.values()].find(x=>x.status==='pending')
 restore.due=Date.now()-1000
 await exportsUnderTest.studioSchedule()
 assert.equal(data.get('products/test').plans[0].price,'30 د.ل')
 assert.equal(data.get(pub).version,4)
 console.log('Owner, revisions, atomic price changes, history, scheduling and replay checks passed.')
}
run().catch(err=>{console.error(err);process.exitCode=1})

