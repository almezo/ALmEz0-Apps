// Offline, loopback-only preview. No Firebase scripts, login or production pages.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path')
const root=path.resolve(__dirname,'..')
const types={html:'text/html',js:'text/javascript',css:'text/css',webp:'image/webp',png:'image/png',ico:'image/x-icon',jpg:'image/jpeg',jpeg:'image/jpeg'}
http.createServer((req,res)=>{
 const file=req.url.split('?')[0].slice(1)||'studio.html'
 const site=/^(index|iptv|smart|vip|devices|server-details|app-details|vip-details|section|section-details)\.html$/.test(file)
 if(req.headers.host!=='127.0.0.1:4178'||!site&&!/^((studio(-[a-z]+)?\.(js|css|html)|data\.js|style\.css|keyboard-fit\.js)|photo\/[\w.-]+\.(png|webp|jpeg|jpg|ico))$/.test(file)){
  res.writeHead(403).end(); return
 }
 fs.readFile(path.join(root,file==='studio-site.js'?'scripts/studio-site.js':file),(err,data)=>{
  if(err){res.writeHead(404).end();return}
  if(site){
   const scripts=['data','studio-local','studio-render','studio-templates','studio-store','studio-site']
   data='<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="photo/logo.ico"><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="studio-blocks.css"></head><body>'+scripts.map(x=>'<script src="'+x+'.js"></script>').join('')+'</body></html>'
  }
  if(file==='studio.html')data=data.toString().replace(/<!-- remote -->[\s\S]*?<!-- end -->/,'<script src="data.js"></script><script src="studio-local.js"></script>')
  if(file==='style.css')data=data.toString().replace(/@import[^\n]+/g,'')
  res.writeHead(200,{'Content-Type':types[file.split('.').pop()]+'; charset=utf-8','Cache-Control':'no-store',
   'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' about:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"})
  res.end(data)
 })
}).listen(4178,'127.0.0.1',()=>console.log('http://127.0.0.1:4178/'))

