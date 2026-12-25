// يولّد studio-templates.js: هياكل صفحات الموقع ونوافذه كما هي في ملفاتها، لمعاينة الاستوديو.
// يعمل وحده في npm run prepare:app؛ ويُشغَّل يدوياً بعد تعديل أي صفحة: node scripts/studio-templates.js
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const root = process.env.STUDIO_ROOT || path.join(__dirname,'..')
const over = process.env.STUDIO_OVERLAY // للاختبار: ملفات جديدة لم تُنسخ إلى المشروع بعد
const read = name => fs.readFileSync(over && fs.existsSync(path.join(over,name)) ? path.join(over,name) : path.join(root,name),'utf8').replace(/\r\n/g,'\n') // ويندوز وخادم البناء يعطيان الملف نفسه
const clean = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi,'').replace(/\son[a-z]+="[^"]*"/gi,'')
const pages = {}
for (const key of ['index','iptv','smart','vip','devices','server-details','app-details','vip-details','section','section-details']) {
 const html = read(key+'.html')
 pages[key]={title:html.match(/<title>(.*?)<\/title>/)[1],markup:clean(html.match(/<header>[\s\S]*?<\/footer>/)[0])}
}
// نوافذ الموقع من injectModals في ui.js: مصفوفات نصوص ثابتة تُجمع بـ join
const ui = read('ui.js')
const windowOf = name => {
 const m = ui.match(new RegExp('var '+name+' = (\\[[\\s\\S]*?\\n    \\])\\.join\\('))
 if (!m) throw Error('لم أجد نافذة '+name+' في ui.js')
 return clean(vm.runInNewContext(m[1]).join('\n'))
}
const show = (html,on,off) => {
 // نفس النافذة بواجهات مختلفة: نظهر المطلوبة ونخفي الباقي
 for (const id of off) html = html.replace(new RegExp('(<div id="'+id+'"[^>]*?)( style="display:none;")?>'),'$1 style="display:none">')
 for (const id of on) html = html.replace(new RegExp('(<div id="'+id+'"[^>]*?)( style="display:none;")?>'),'$1>')
 return html.replace(/(<div id="\w+Modal" class="modal")>/,'$1 style="display:flex">')
}
const login = windowOf('authHTML'), checkout = windowOf('checkoutHTML'), account = windowOf('logoutHTML')
const registerTabs = login.replace('auth-tab-btn active" id="tabLoginBtn"','auth-tab-btn" id="tabLoginBtn"').replace('auth-tab-btn" id="tabRegisterBtn"','auth-tab-btn active" id="tabRegisterBtn"')
const windows = {
 'w-login':['نافذة تسجيل الدخول',show(login,['loginView'],['registerView'])],
 'w-register':['نافذة حساب جديد',show(registerTabs,['registerView'],['loginView'])],
 'w-checkout':['نافذة إتمام الطلب',show(checkout,['loggedInUserInfo'],[])],
 'w-account':['نافذة إدارة الحساب',show(account,['accountMainView'],['accountOrdersView','accountChangePassView'])],
 'w-password':['نافذة تغيير كلمة المرور',show(account,['accountChangePassView'],['accountMainView','accountOrdersView'])],
 'w-cart':['نافذة السلة',show(account,['accountOrdersView'],['accountMainView','accountChangePassView'])]
}
for (const [key,[title,markup]] of Object.entries(windows)) pages[key]={title,window:true,markup:'<main hidden></main>'+markup}
// أوراق الأنماط بأرقام إصداراتها كما في الموقع، حتى تكون المعاينة مطابقة له
const styles = [...read('index.html').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1])
fs.writeFileSync(process.env.STUDIO_OUT || path.join(root,'studio-templates.js'),'window.MZTemplates='+JSON.stringify(pages)+';\nwindow.MZStyles='+JSON.stringify(styles)+';\n')
console.log('studio-templates.js:',Object.keys(pages).length,'صفحة ونافذة')
