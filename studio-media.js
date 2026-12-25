(() => {
'use strict'
// صور الاستوديو: اختيار من الجهاز، ثم تصغير تلقائي (الصورة الخفيفة تفتح أسرع عند الزبون)، مع قص وتدوير لمن يحتاجهما.
// الصور السابقة تبقى في هذا الجهاز وحده (IndexedDB) لإعادة استعمالها.
const store=new Promise((ok,no)=>{
 try{
  const r=indexedDB.open('ALmEz0-Studio-Media',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'id'})
  r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)
 }catch(e){no(e)}
})
store.catch(()=>{})
async function run(method,value){
 const db=await store
 return new Promise((ok,no)=>{
  const t=db.transaction('files',method==='getAll'?'readonly':'readwrite'),op=t.objectStore('files')[method](value)
  t.oncomplete=()=>ok(op.result);t.onabort=()=>no(t.error)
 })
}
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
const button=(text,cls,fn)=>{const b=make('button',cls,text);b.type='button';b.onclick=fn;return b}

async function open(file){
 if(!file||!/^image\//.test(file.type))throw Error('الملف الذي اخترته ليس صورة.')
 if(file.size>25000000)throw Error('الصورة كبيرة جدًا. اختر صورة أصغر من 25 ميجابايت.')
 let bitmap
 try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})}
 catch(e){throw Error('لم نتمكن من فتح هذه الصورة. اختر صورة من نوع PNG أو JPG أو WebP.')}
 return bitmap
}
/** يرسم الصورة بالقص والتدوير المطلوبين، ويصغّرها حتى لا يتجاوز وزنها الحد. */
function shrink(bitmap,{max,limit},{angle=0,x=0,y=0}={}){
 const canvas=make('canvas'),ctx=canvas.getContext('2d')
 const w=bitmap.width*(1-x/100),h=bitmap.height*(1-y/100),side=angle%180!==0
 let size=Math.min(1,max/Math.max(w,h)),src=''
 for(let step=0;step<9;step++){
  canvas.width=Math.max(1,Math.round((side?h:w)*size));canvas.height=Math.max(1,Math.round((side?w:h)*size))
  ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(bitmap,(bitmap.width-w)/2,(bitmap.height-h)/2,w,h,-w*size/2,-h*size/2,w*size,h*size)
  for(const q of [.88,.78,.66]){
   src=canvas.toDataURL('image/webp',q)
   if(!/^data:image\/webp/.test(src))src=canvas.toDataURL('image/png') // متصفح لا يكتب WebP
   if(src.length<=limit*4/3)return {src,width:canvas.width,height:canvas.height}
  }
  size*=.82
 }
 return {src,width:canvas.width,height:canvas.height}
}
const kb=src=>Math.max(1,Math.round(src.length*3/4/1024))

/** نافذة اختيار الصورة. ترجع الصورة جاهزة (data:) أو null عند الإلغاء. */
async function pick({max=1000,limit=150000,title='اختيار صورة'}={}){
 const old=await run('getAll').catch(()=>[])
 return new Promise(done=>{
  const box=make('dialog','st-dialog st-media');let result=null,bitmap=null
  const head=make('header','st-dialog-head'),body=make('div','st-dialog-body'),foot=make('footer','st-dialog-foot')
  head.append(make('h2','',title));box.append(head,body,foot)
  const input=make('input');input.type='file';input.accept='image/png,image/jpeg,image/webp,image/*';input.hidden=true;box.append(input)
  const problem=make('p','st-note bad');problem.hidden=true
  const fail=e=>{problem.textContent=e.message;problem.hidden=false}
  const cancel=()=>button('إلغاء','btn',()=>box.close())
  function choose(){
   body.replaceChildren();foot.replaceChildren(cancel())
   const drop=button('','st-drop',()=>input.click())
   drop.append(make('b','','اختيار صورة من الجهاز'),make('span','','تُصغَّر تلقائيًا لتفتح بسرعة عند الزبون'))
   drop.ondragover=e=>{e.preventDefault();drop.classList.add('on')};drop.ondragleave=()=>drop.classList.remove('on')
   drop.ondrop=e=>{e.preventDefault();drop.classList.remove('on');take(e.dataTransfer.files[0])}
   body.append(drop,problem)
   const list=old.filter(x=>x&&/^data:image\//.test(x.src||'')).sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,24)
   if(!list.length)return
   body.append(make('h3','st-sub','من صورك السابقة'))
   const grid=make('div','st-thumbs')
   for(const x of list){
    const cell=make('div','st-thumb'),img=make('img');img.src=x.src;img.alt=x.name||''
    const use=button('','st-thumb-use',()=>{result=x.src;box.close()});use.title='استعمال هذه الصورة';use.append(img)
    const del=button('×','st-thumb-del',()=>{run('delete',x.id).catch(()=>{});cell.remove()});del.title='حذفها من هذه القائمة'
    cell.append(use,del);grid.append(cell)
   }
   body.append(grid)
  }
  async function take(file){
   if(!file)return
   problem.hidden=true
   try{bitmap=await open(file)}catch(e){fail(e);return}
   adjust(file.name)
  }
  function adjust(name){
   const look={angle:0,x:0,y:0},view=make('div','st-canvas'),img=make('img'),info=make('p','st-note');img.alt='';view.append(img)
   let out
   const draw=()=>{out=shrink(bitmap,{max,limit},look);img.src=out.src;info.textContent=out.width+' × '+out.height+' بكسل · '+kb(out.src)+' كيلوبايت'}
   const slider=(label,key)=>{const l=make('label','st-field'),r=make('input');r.type='range';r.min=0;r.max=80;r.value=0;r.oninput=()=>{look[key]=+r.value;draw()};l.append(make('span','st-label',label),r);return l}
   body.replaceChildren(view,info,slider('قص من الجانبين','x'),slider('قص من الأعلى والأسفل','y'))
   foot.replaceChildren(
    button('استعمال هذه الصورة','btn primary',()=>{result=out.src;run('put',{id:crypto.randomUUID(),src:out.src,name,at:Date.now()}).catch(()=>{});box.close()}),
    button('تدوير','btn',()=>{look.angle=(look.angle+90)%360;draw()}),button('صورة أخرى','btn',()=>{bitmap=null;choose()}),cancel())
   draw()
  }
  input.onchange=()=>{take(input.files[0]);input.value=''}
  box.onclose=()=>{box.remove();if(bitmap&&bitmap.close)bitmap.close();done(result)}
  document.body.append(box);choose();box.showModal()
 })
}
window.StudioMedia={pick,shrink}
})()
