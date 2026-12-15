(() => {
'use strict'
const ready=new Promise((resolve,reject)=>{
 const r=indexedDB.open('ALmEz0-Studio-Media',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'id'})
 r.onsuccess=()=>resolve(r.result)
 r.onerror=()=>reject(Error('تعذّر فتح مكتبة الجهاز'))
})
async function run(method,value){
 const db=await ready
 return new Promise((resolve,reject)=>{
  const t=db.transaction('files',method==='getAll'?'readonly':'readwrite')
  const op=t.objectStore('files')[method](value)
  t.oncomplete=()=>resolve(op.result)
  t.onabort=()=>reject(Error('تعذّر حفظ الصورة محليًا'))
 })
}
const folders=['شعارات','سيرفرات','تطبيقات','باقات','إعلانات','خلفيات','أيقونات','أخرى']
async function crop(file){
 if(!file||file.size>12000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('اختر صورة PNG أو JPEG أو WebP أقل من 12 ميجابايت')
 const bitmap=await createImageBitmap(file)
 if(bitmap.width*bitmap.height>48000000){bitmap.close();throw Error('اختر صورة بأبعاد أصغر')}
 const dialog=document.createElement('dialog')
 document.body.append(dialog)
 dialog.innerHTML='<h3>تجهيز الصورة</h3><canvas style="width:100%;height:230px;object-fit:contain"></canvas><label>المجلد<select></select></label><div class="row"><label>قص أفقي ٪<input type="range" value="0" min="0" max="85"></label><label>قص عمودي ٪<input type="range" value="0" min="0" max="85"></label></div><label>الحجم الأقصى بالبكسل<input type="number" min="60" max="1600" value="900"></label><small></small><div class="row"><button>تدوير ↻</button><button class="primary">اعتماد</button><button>إلغاء</button></div>'
 const canvas=dialog.querySelector('canvas'),ctx=canvas.getContext('2d')
 const [x,y,size]=dialog.querySelectorAll('input'),[rotate,ok,cancel]=dialog.querySelectorAll('button')
 const select=dialog.querySelector('select')
 folders.forEach(v=>select.add(new Option(v,v)))
 let angle=0,src
 function redraw(){
  const w=bitmap.width*(1-x.value/100),h=bitmap.height*(1-y.value/100)
  const scale=Math.min(1,Math.min(1600,Math.max(60,+size.value))/Math.max(w,h))
  canvas.width=Math.max(1,(angle%180?h:w)*scale);canvas.height=Math.max(1,(angle%180?w:h)*scale)
  ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/180)
  ctx.drawImage(bitmap,(bitmap.width-w)/2,(bitmap.height-h)/2,w,h,-w*scale/2,-h*scale/2,w*scale,h*scale)
  src=canvas.toDataURL('image/webp',.8)
  dialog.querySelector('small').textContent=canvas.width+' × '+canvas.height+'  ·  '+Math.ceil(src.length/1024)+' كيلوبايت بعد الترميز'
  ok.disabled=src.length>420000
 }
 rotate.onclick=()=>{angle+=90;redraw()}
 dialog.oninput=redraw;redraw()
 cancel.onclick=()=>dialog.close()
 ok.onclick=()=>dialog.close('save')
 dialog.showModal()
 await new Promise(r=>dialog.onclose=r)
 bitmap.close();dialog.remove()
 if(dialog.returnValue!=='save')return
 await run('put',{id:crypto.randomUUID(),src,folder:select.value,name:file.name,at:Date.now()})
 return src
}
window.StudioMedia={crop,folders,list:()=>run('getAll'),remove:id=>run('delete',id)}
})()
