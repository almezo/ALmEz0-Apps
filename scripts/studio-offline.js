// Generate an offline-only launcher outside the hosting and app export lists.
const fs=require('node:fs')
fs.mkdirSync('scratch',{recursive:true})
const read=p=>fs.readFileSync(p,'utf8')
const html=read('studio.html')
 .replace(/<!-- remote -->[\s\S]*?<!-- end -->/,'<script src="data.js"></script><script src="studio-local.js"></script>')
 .replace('<head>','<head><base href="../"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src file:; style-src file: \'unsafe-inline\'; img-src file: data: blob:; frame-src about: file:; connect-src \'none\'; form-action \'none\'">')
 .replace('src="studio.js?v=216"','src="scratch/offline.js"')
fs.writeFileSync('scratch/Studio.html',html)
fs.writeFileSync('scratch/style.css',read('style.css').replace(/@import[^\n]+/g,'').replaceAll('photo/','../photo/'))
fs.writeFileSync('scratch/offline.js',read('studio.js').replace('href="style.css"','href="scratch/style.css"'))

