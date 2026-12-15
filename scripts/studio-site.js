// Served only by the loopback preview server, never by the public site.
(async()=>{
 const page=location.pathname.slice(1,-5)
 if(!Object.hasOwn(MZTemplates,page))return
 const template=MZTemplates[page]
 const query=new URLSearchParams(location.search)
 const state=StudioStore
 await state.start()
 const content=state.published
 const custom=query.get('studioPage')
 const key=page==='index'&&/^custom-\w+$/.test(custom)&&content.pages[custom]&&!content.pages[custom].hide?custom:page
 const products=state.catalog.map(p=>({...p,...content.products[p.id]}))
 for(const [id,p] of Object.entries(content.products)){
  if(p.created&&!products.some(x=>x.id===id))products.push({...p,id})
 }
 document.title=template.title
 document.body.innerHTML=template.markup
 MZContent.fill(document,key,products,query.get('id'),state.cards)
 MZContent.apply(document,key,content,products,query.get('id'))
 setInterval(()=>MZContent.tick(document),1000)
 const pencil=document.createElement('a')
 pencil.id='adminFab'
 pencil.href='studio.html?from='+encodeURIComponent(page+'.html'+location.search)
 pencil.textContent='✎ تعديل · محلي'
 pencil.style.cssText='position:fixed;bottom:24px;right:20px;z-index:2147483647;border-radius:30px;padding:12px 18px;background:#74e7bc;color:#09261b;font:bold 16px Tahoma;text-decoration:none;box-shadow:0 4px 20px #0006'
 document.body.append(pencil)
 document.addEventListener('click',e=>{
  const a=e.target.closest('a')
  if(a===pencil)return
  if(a?.hasAttribute('href')&&a.origin===location.origin&&Object.hasOwn(MZTemplates,a.pathname.slice(1,-5))&&a.pathname.endsWith('.html'))return
  if(a||e.target.closest('button:not(.mz-block button)')){
   e.preventDefault()
   pencil.textContent='العملية معطّلة في التجربة'
   setTimeout(()=>pencil.textContent='✎ تعديل · محلي',1800)
  }
 },true)
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
})()
