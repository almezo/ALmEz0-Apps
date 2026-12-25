(() => {
'use strict'
// أدوات بناء واجهة الاستوديو: عناصر وأيقونات وحقول ونوافذ وتنبيهات. لا تعرف شيئًا عن بيانات الموقع.
const PATHS={
 box:'<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
 grid:'<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
 text:'<path d="M4 7V4.5h16V7M12 4.5v15M8.5 19.5h7"/>',
 image:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.7" cy="9.3" r="1.6"/><path d="M20.5 15.5l-5-5L5 20"/>',
 tag:'<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2.5 12.5v-10h10l8.1 8.1a2 2 0 0 1 0 2.8z"/><circle cx="7.4" cy="7.4" r="1.3"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.4 2"/>',
 undo:'<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
 redo:'<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/>',
 trash:'<path d="M4 6.5h16M9 6.5V4h6v2.5M6.5 6.5L7.5 20h9l1-13.5M10 10.5v6M14 10.5v6"/>',
 up:'<path d="M12 19V5M6 11l6-6 6 6"/>',down:'<path d="M12 5v14M6 13l6 6 6-6"/>',
 check:'<path d="M4.5 12.5l5 5 10-11"/>',close:'<path d="M6 6l12 12M18 6L6 18"/>',back:'<path d="M9 5l7 7-7 7"/>',
 phone:'<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',desktop:'<rect x="2.5" y="4" width="19" height="12.5" rx="2"/><path d="M8.5 20.5h7M12 16.5v4"/>',
 exit:'<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h9"/>',
 eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 hide:'<path d="M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8M6.2 6.6A16.6 16.6 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.5-1.7M3 3l18 18"/>',
 edit:'<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l3 3"/>',
 alert:'<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.3v.2"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.2"/>',
 sort:'<path d="M7 4v16M3.5 7.5L7 4l3.5 3.5M17 20V4M13.5 16.5L17 20l3.5-3.5"/>',link:'<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
 block:'<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>',bell:'<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21h4"/>',gift:'<path d="M20 12v8.5H4V12M2.5 7.5h19V12h-19zM12 20.5v-13"/><path d="M12 7.5H8a2.3 2.3 0 1 1 0-4.6c3 0 4 4.6 4 4.6zM12 7.5h4a2.3 2.3 0 1 0 0-4.6c-3 0-4 4.6-4 4.6z"/>'
}
function h(tag,props,...kids){
 const e=document.createElement(tag)
 for(const [k,v] of Object.entries(props||{})){
  if(v==null||v===false)continue
  if(k==='class')e.className=v
  else if(k==='data')Object.assign(e.dataset,v)
  else if(k.startsWith('on')&&typeof v==='function')e.addEventListener(k.slice(2),v)
  else if(k==='style'||k==='list'||k==='for'||k.includes('-')||!(k in e))e.setAttribute(k,v===true?'':v)
  else e[k]=v
 }
 for(const x of kids.flat(9))if(x!=null&&x!==false)e.append(x)
 return e
}
const icon=(name,cls='')=>{
 const s=h('span',{class:'ic '+cls,'aria-hidden':'true'})
 s.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+(PATHS[name]||'')+'</svg>'
 return s
}
/** زر. fn قد تكون غير متزامنة: يُقفل الزر حتى تنتهي حتى لا تتكرر الضغطة. */
function btn(label,name,fn,cls='',props={}){
 const e=h('button',{type:'button',class:'btn '+cls,...props},name?icon(name):null,label?h('span',{},label):null)
 e.addEventListener('click',async()=>{
  if(e.dataset.wait)return
  const r=fn(e)
  if(r&&typeof r.then==='function'){e.dataset.wait='1';e.classList.add('wait');try{await r}finally{delete e.dataset.wait;e.classList.remove('wait')}}
 })
 return e
}
const iconBtn=(name,title,fn,cls='')=>btn('',name,fn,'icon '+cls,{title,'aria-label':title})
const note=(text,kind='')=>h('p',{class:'st-note '+kind},text)
const empty=(text,name='info')=>h('div',{class:'empty'},icon(name),h('p',{},text))
const field=(label,control,hint)=>h('label',{class:'st-field'},h('span',{class:'st-label'},label),control,hint?h('span',{class:'st-hint'},hint):null)
const group=(label,control,hint)=>h('div',{class:'st-field'},h('span',{class:'st-label'},label),control,hint?h('span',{class:'st-hint'},hint):null)
const input=(value,fn,props={})=>{const e=h('input',{type:'text',class:'in',value:value==null?'':String(value),...props});e.addEventListener('input',()=>fn(e.value,e));return e}
const number=(value,fn,props={})=>input(value,fn,{inputMode:'decimal',dir:'ltr',autocomplete:'off',...props})
function area(value,fn,props={}){
 const e=h('textarea',{class:'in',rows:4,...props})
 e.value=value==null?'':String(value)
 const grow=()=>{e.style.height='auto';e.style.height=Math.min(420,Math.max(e.scrollHeight+2,48))+'px'}
 e.addEventListener('input',()=>{grow();fn(e.value,e)});requestAnimationFrame(grow)
 return e
}
/** options: [[القيمة، الاسم]] أو [{group:'اسم', options:[[…]]}] */
function select(options,value,fn,props={}){
 const e=h('select',{class:'in',...props}),one=([v,t])=>h('option',{value:v},t)
 for(const o of options)e.append(Array.isArray(o)?one(o):h('optgroup',{label:o.group},o.options.map(one)))
 e.value=value==null?'':String(value)
 e.addEventListener('change',()=>fn(e.value,e))
 return e
}
function toggle(label,checked,fn,hint){
 const e=h('input',{type:'checkbox',checked:!!checked,role:'switch'})
 e.addEventListener('change',()=>fn(e.checked,e))
 return h('label',{class:'st-toggle'},e,h('span',{class:'knob','aria-hidden':'true'}),h('span',{class:'st-toggle-text'},h('b',{},label),hint?h('small',{},hint):null))
}
/** اختيار واحد من بطاقات واضحة: [{value,label,hint,icon,tone}] */
function tiles(options,value,fn,cls=''){
 const box=h('div',{class:'tiles '+cls,role:'radiogroup'})
 for(const o of options)box.append(h('button',{type:'button',class:'tile '+(o.tone||''),role:'radio','aria-checked':String(o.value===value),onclick:e=>{
  for(const x of box.children)x.setAttribute('aria-checked',String(x===e.currentTarget));fn(o.value)
 }},o.icon?icon(o.icon):null,h('span',{class:'tile-text'},h('b',{},o.label),o.hint?h('small',{},o.hint):null)))
 return box
}
/** رقم بزرّي زيادة ونقصان. القيمة null = كما في الأصل. */
function stepper({value,base,min,max,step=1,unit='',onChange,resetLabel='الأصلي'}){
 let now=value==null?null:+value
 const out=h('output',{}),reset=btn(resetLabel,'',()=>set(null),'small ghost')
 const set=v=>{now=v==null?null:Math.max(min,Math.min(max,Math.round(v)));paint();onChange(now)}
 const paint=()=>{out.textContent=now==null?'كما هو':now+unit;reset.hidden=now==null}
 const hold=(name,title,by)=>{ // ضغطة مطوّلة = تغيير متواصل
  const b=iconBtn(name,title,()=>{},'small');let t,first
  const run=()=>set((now==null?base():now)+by)
  b.addEventListener('pointerdown',e=>{if(e.button)return;run();first=setTimeout(()=>{t=setInterval(run,70)},380)})
  for(const ev of ['pointerup','pointerleave','pointercancel'])b.addEventListener(ev,()=>{clearTimeout(first);clearInterval(t)})
  b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();run()}})
  return b
 }
 paint()
 return h('div',{class:'stepper'},hold('plus','أكبر',step),out,hold('minus','أصغر',-step),reset)
}
PATHS.minus='<path d="M5 12h14"/>'
function color({value,base,onChange}){
 const e=h('input',{type:'color',value:value||base||'#ffffff'}),reset=btn('الأصلي','',()=>{e.value=base||'#ffffff';reset.hidden=true;onChange('')},'small ghost')
 reset.hidden=!value
 e.addEventListener('input',()=>{reset.hidden=false;onChange(e.value)})
 return h('div',{class:'color-line'},e,reset)
}
/** صورة مع زر تغييرها، وزر إزالتها إن كان ذلك ممكنًا. */
function picture({src,empty:none='لا توجد صورة',onPick,onClear,clearLabel='إزالة الصورة',label='تغيير الصورة'}){
 const box=h('div',{class:'picture'}),img=h('img',{alt:'',src:src||''}),blank=h('span',{class:'picture-none'},icon('image'),none)
 const clear=onClear?btn(clearLabel,'trash',()=>{onClear();put('')},'small ghost'):null
 const change=btn(src?label:'اختيار صورة','image',async()=>{const x=await onPick();if(x)put(x)},'small')
 const put=v=>{img.src=v||'';img.hidden=!v;blank.hidden=!!v;if(clear)clear.hidden=!v;change.querySelector('span:last-child').textContent=v?label:'اختيار صورة'}
 box.append(h('div',{class:'picture-view'},img,blank),h('div',{class:'picture-act'},change,clear))
 put(src);box.put=put
 return box
}
const card=(title,name,...kids)=>h('section',{class:'st-card'},title?h('h3',{},name?icon(name):null,h('span',{},title)):null,...kids)
const fold=(title,open,...kids)=>h('details',{class:'st-fold',open:!!open},h('summary',{},h('span',{},title)),h('div',{class:'st-fold-in'},...kids))

/** سؤال في نافذة: buttons=[{label,value,cls}] ‏← القيمة المختارة، أو undefined عند الإغلاق. */
function ask({title,text,lines,buttons}){
 return new Promise(done=>{
  let answer
  const box=h('dialog',{class:'st-dialog'})
  box.append(h('header',{class:'st-dialog-head'},h('h2',{},title)),h('div',{class:'st-dialog-body'},text?h('p',{},text):null,lines?h('ul',{},lines.map(x=>h('li',{},x))):null),
   h('footer',{class:'st-dialog-foot'},buttons.map(b=>btn(b.label,b.icon||'',()=>{answer=b.value;box.close()},b.cls||''))))
  box.addEventListener('close',()=>{box.remove();done(answer)})
  box.addEventListener('click',e=>{if(e.target===box)box.close()})
  document.body.append(box);box.showModal()
 })
}
let timer
/** تنبيه قصير أسفل الشاشة، ومعه زر اختياري (مثل «تراجع»). */
function toast(text,action,kind=''){
 const box=document.getElementById('toasts');clearTimeout(timer)
 const e=h('div',{class:'toast '+kind},icon(kind==='bad'?'alert':kind==='info'?'info':'check'),h('span',{},text),action?btn(action.label,'',()=>{e.remove();action.fn()},'small'):null,iconBtn('close','إغلاق',()=>e.remove(),'small ghost'))
 box.replaceChildren(e);timer=setTimeout(()=>e.remove(),kind==='bad'?12000:action?8000:4500)
}
window.StudioUI={h,icon,btn,iconBtn,note,empty,field,group,input,number,area,select,toggle,tiles,stepper,color,picture,card,fold,ask,toast}
})()
