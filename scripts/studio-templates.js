const fs = require('node:fs')
const root = require('node:path').join(__dirname,'..')
const pages = {}
for (const key of ['index','iptv','smart','vip','devices','server-details','app-details','vip-details','section','section-details']) {
 const html = fs.readFileSync(root+'/'+key+'.html','utf8')
 const markup = html.match(/<header>[\s\S]*?<\/footer>/)[0]
   .replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi,'')
   .replace(/\son[a-z]+="[^"]*"/gi,'')
 pages[key]={title:html.match(/<title>(.*?)<\/title>/)[1],markup}
}
fs.writeFileSync(root+'/studio-templates.js','window.MZTemplates='+JSON.stringify(pages)+';\n')

