// Deterministic local-only tests. No user profile, Firebase or network.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const source=fs.readFileSync('studio-store.js','utf8')
let now=1000,full=false
const db=new Map()
const key='studio.212.test'
const localStorage={
 getItem:k=>db.get(k)??null,
 setItem:(k,v)=>{
  if(full&&k.endsWith('published'))throw new DOMException('Full','QuotaExceededError')
  db.set(k,v)
 }
}
function open(){
 const window={offlineCatalog:[]}
 vm.runInNewContext(source,{window,localStorage,Date:{now:()=>now},crypto,structuredClone,addEventListener(){}})
 return window.StudioStore
}
const get=x=>JSON.parse(db.get(key+x))
async function test(){
 const store=open(),d=await store.start()
 d.pages.devices={catalog:[{items:[{name:'Screen',price:'300',sale:'225'}]}]}
 d.products.test={plans:[{price:'40',originalPrice:'50'}]}
 d.trash={old:{at:now,device:{name:'Old'}}}
 await store.publish(d,2000,3000)
 assert.equal(store.jobs.length,2)
 await store.cancel(store.jobs[0].id)
 assert.equal(store.jobs.length,0)
 await store.publish(d,2000,3000)
 now=2500;store.runJobs()
 assert.equal(store.version,1)
 assert.equal(store.published.trash,undefined)
 assert.equal(store.published.pages.devices.catalog[0].items[0].sale,'225')
 assert.equal(store.jobs.length,1)
 now=3100;store.runJobs()
 assert.equal(store.version,2)
 assert.equal(store.published.pages.devices.catalog[0].items[0].sale,undefined)
 assert.equal(store.published.products.test.plans[0].price,'50')
 assert.equal(get('draft').content.trash.old.device.name,'Old')
 assert.equal(get('draft').content.pages.devices.catalog[0].items[0].sale,undefined)
 const original=db.get(key+'published')
 full=true
 await assert.rejects(store.publish(d,0,5000),/مساحة المتصفح/)
 assert.equal(db.get(key+'published'),original)
 full=false
 await store.publish(d,0,5000)
 const newer=structuredClone(d)
 newer.pages.devices.title='Updated'
 await store.save(newer)
 now=5100;store.runJobs()
 assert.equal(get('draft').content.pages.devices.title,'Updated')
 assert.equal(store.jobs.length,0)
 const other=open()
 await other.start()
 await store.save(d)
 await assert.rejects(other.save(newer),/المسودة تغيرت/)
 console.log('Storage tests passed: cancellation, expiry, trash, quota, newer edits and concurrent revisions.')
}
test().catch(e=>{console.error(e);process.exitCode=1})
