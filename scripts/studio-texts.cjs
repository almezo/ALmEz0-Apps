// يولّد studio-texts.js: جرد كل نص عربي يراه الزبون في الموقع (الصفحات، النوافذ، الرسائل، الواتساب) ليعدّله
// المدير من الاستوديو ← «النصوص». النص يُحفظ بأصله كما هو في الملف، والجزء المتغير منه يصير {1} و{2}،
// والمحرك في studio-render.js يستبدله أينما ظهر. يُشغَّل تلقائياً مع npm run prepare:app، ويدوياً بعد تعديل النصوص:
//   node scripts/studio-texts.cjs
// دوال المدير والسجلات ورسائل وحدة التحكم والنصوص المستعملة في المقارنة لا تدخل الجرد.
const fs = require('node:fs'), path = require('node:path')
const root = process.env.STUDIO_ROOT || path.join(__dirname,'..'), over = process.env.STUDIO_OVERLAY
const out = process.env.STUDIO_OUT_TEXTS || path.join(root,'studio-texts.js')
let acorn
try { acorn = require(path.join(root,'functions/node_modules/acorn')) } catch (e) {
 console.log('studio-texts.js: المكتبة acorn غير مثبتة (functions/node_modules)، نُبقي الملف الموجود كما هو')
 module.exports = null
 return
}
const read = name => fs.readFileSync(over && fs.existsSync(path.join(over,name)) ? path.join(over,name) : path.join(root,name),'utf8').replace(/\r\n/g,'\n')
const HOLE = '\u0001', AR = /[\u0621-\u064A]/
const norm = s => s.replace(/[\s\u00a0]+/g,' ').trim()

// الأماكن: المفتاح ← [اسمه للمدير، الصفحة التي تظهر فيها في المعاينة]
const GROUPS = {
 common:['أعلى الصفحة وأسفلها','index'], index:['الصفحة الرئيسية','index'], iptv:['قائمة اشتراكات IPTV','iptv'], smart:['قائمة مشغلات الشاشات','smart'],
 vip:['قائمة باقات VIP','vip'], devices:['الأجهزة الإلكترونية','devices'], 'server-details':['صفحة السيرفر','server-details'], 'app-details':['صفحة مشغل الشاشات','app-details'],
 'vip-details':['صفحة باقة VIP','vip-details'], section:['الأقسام التي أضفتها',''], product:['حالة المنتج والعروض','server-details'],
 'w-checkout':['نافذة إتمام الطلب','w-checkout'], buy:['رسائل الشراء وطرق الدفع','w-checkout'], pay:['صندوق الدفع',''], 'w-cart':['السلة','w-cart'],
 'w-login':['نافذة تسجيل الدخول','w-login'], 'w-register':['نافذة حساب جديد','w-register'], login:['رسائل الدخول والتسجيل','w-login'],
 'w-account':['نافذة الحساب','w-account'], 'w-password':['نافذة تغيير كلمة المرور','w-password'], wa:['رسائل الواتساب الجاهزة',''],
 install:['تنزيل التطبيق وفتحه','index'], update:['نافذة تحديث البرنامج',''], notif:['الإشعارات',''], general:['تنبيهات عامة',''],
 titles:['اسم الصفحة في أعلى المتصفح','']
}
// ملف ← مكان ← الدوال (أو المتغيرات) التي تكتب نصوص الزبون. '*' = كل الملف ما عدا المذكور في أماكن أخرى
const MAP = {
 'ui.js':{
  section:['renderSectionList'], index:['renderHomeCards'], 'server-details':['renderDetails','getAppList'], product:['mzUnavailableToast'],
  buy:['updatePaymentMethodsOptions','selectPaymentMethod','mzPriceText','mzRefreshMethodPrices','mzPaintConfirmLabel','openModal','MZ_PAY_METHODS'],
  'w-cart':['mzMyOrderAwaitHint','mzMyOrderPrice','mzMyOrdersNone','mzRenderMyOrders','mzMyOrderRemoveBtn','mzCartPaint','mzOpenCart','mzLoadMyOrders','mzMyOrdersMessage','MZ_MY_ORDER_STATUS','MZ_MY_PAY_STATUS'],
  login:['openLoginModal','mzForgotPin','formatLockoutSeconds','startLockoutCountdown','check','tick','getAuthErrorMessage','handleLogin','renderAgeList','selectAge','renderCityList','completeOrphanRegistration','handleRegistration','OTHER_CITY'],
  'w-account':['openLogoutModal','confirmLogout','updateHeaderLoginState'], 'w-password':['handleChangePassword'],
  wa:['mzMyOrdersFoot'], install:['initSmartInstallBanner'], notif:['showGlobalBroadcastBanner'],
  general:['showConfirm','showAlert','showPrompt','showOfflineNotification','showOnlineNotification','showLoadingState']
 },
 'paybox.js':{ wa:['talkWa','waMessage','askWa'], pay:['*'] },
 'whatsapp.js':{ wa:['mzLegacyConfirm','mzBonusLine','mzOrderMessage'], buy:['mzOrderErrorText','mzShowOrderUnconfirmed','mzShowOrderDoneLegacy','ok','confirmBtn'], product:['requestTrial'] },
 'studio-render.js':{ wa:['deviceOrderText'], product:['STATES','offerLabel','decorate','paintStates','tick'], devices:['catalogTypes','DEVICE_STATUS','deviceGroups','renderDevices'] },
 'validation.js':{ login:['*'] },
 'distributors.js':{ index:['showLinkBox'] },
 'app-bridge.js':{ update:['renderUpdateResult','showInAppUpdateBanner','resetPauseButton','bindNativeCallbacks','onAndroidUpdateComplete','onAndroidInstallState','onAndroidUpdateError','startDownload'], notif:['showBroadcastPushBanner'], general:['promptAppExit','handleUniversalBackButton'] },
 'firebase-config.js':{ login:['showSecurityEvictionModal','applySiteLockdownUi','mzPromptCompleteProfile','mzForceChangePassword','unlockUiImmediately'], notif:['openPanel','togglePrefs','build','render','renderInto','mzDeleteNotification'] }
}
// أجزاء كلمات تُركّب داخل نصوص أخرى، أو نصوص لا يراها الزبون: تعديلها وحدها لا يفعل شيئاً
const DROP = new Set(['🕒 الخدمة', // للمناديب
 'د.ل','بك','سيرفر','تطبيق','المستخدم','مستخدم','مانجو','لي','الميزو','تفاصيل','تفعيل تطبيق','ليبيانا','المدار','رقم الحساب أو','تم','خطأ','فشل','تعذر','بنجاح','تنبيه','يرجى','الرجاء','يجب','غير مدخل',
 'ابراهيم المزوغي','مصرف الصحاري', // قيم يغيّرها المدير من «المناوبات والدفع»
 'سداد','تحويل رصيد / كروت','ادفع عبر «» إلى:','● المنتج: — {1}','{1}هدية العرض: {2} مجانًا',
 '+ {1} مجانًا','+ 🎁 {1} مجانًا','(يُؤكَّد السعر معك)','(السعر يحتاج إلى تأكيد)','(بـ{1}: {2} د.ل)','(بـ{1}: السعر يحتاج إلى تأكيد)','كروت {1}','تحويل رصيد {1}',
 'تنزيل تطبيق سيرفرات الميزو','تطبيق سيرفرات الميزو - ALmEz0','قم بتنزيل التطبيق للوصول السريع والمباشر', // عناصر مخفية دائماً (زر التنزيل)
 'يوم','يومين','{1} أيام','{1} يومًا','{1} و {2} س','قسم جديد','قسم جديد | سيرفرات الميزو','{1} | سيرفرات الميزو',
 'نص','صورة','زر','رابط','قسم','بطاقة','منتج','جهاز','اشتراك','عنصر','مخفي عن الزبائن','مرفق','مدن ليبيا','كروت',
 'تعذر حذف الإشعار: خطأ في الاتصال','هل أنت متأكد من حذف هذا التنبيه الأمني؟','هل أنت متأكد من رغبتك في حذف هذا الإشعار؟ سيتم حذفه من قاعدة البيانات ومن جميع أجهزة وتطبيقات العملاء فوراً.',
 '🧪 طلب حساب تجريبي من الموقع 🙂 👤 الاسم: {1} 📦 الخدمة: {2} 📱 الهاتف: {3} 📅 التاريخ: {4}','حظر الدخول المؤقت · المستوى {1}1','حظر الدخول المؤقت · المستوى 01',
 'حذف الإشعار','حذف الإشعار نهائياً؟','نعم، احذف','قاعدة البيانات غير متصلة','تم حذف الإشعار نهائياً من جميع الأجهزة','تعذر حذف الإشعار: {1}','حذف هذا الإشعار نهائياً (يُحذف من جميع الأجهزة)'])

// نصوص تركّبها الملفات من متغيرات، فلا يراها الجرد كاملة
const EXTRA = {'server-details':['تفاصيل {1}','{1} + {2} مجانًا'],'vip-details':['تفاصيل {1}','{1} + {2} مجانًا'],'app-details':['تفعيل تطبيق {1}','{1} + {2} مجانًا'],pay:['{1} + {2} مجانًا'],'w-cart':['{1} + {2} مجانًا'],login:['حظر الدخول المؤقت · المستوى {1}']}

const items = new Map() // النص ← أماكنه
const left = [] // ما لم يدخل الجرد (للمراجعة: STUDIO_LEFT=ملف)
function add(group,text,lines){
 for (const one of lines?String(text).split('\n'):[text]) {
  let n = 0, t = norm(one).replace(/\u0001(?:\s*\u0001)*/g,HOLE)
  if (lines) t = t.replace(/^\u0001(?=●)/,'') // «سطر اختياري»: المتغير هنا رمز بداية السطر فقط
  t = t.replace(/\u0001/g,() => '{'+(++n)+'}')
  const fixed = t.replace(/\{\d\}/g,'')
  if (n>9 || (fixed.match(/[\u0621-\u064A]/g)||[]).length<(n?3:2) || t.length>1500 || DROP.has(t)) continue
  if (!items.has(t)) items.set(t,new Set())
  items.get(t).add(group)
 }
}
const ENT = {'&times;':'×','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'",'&nbsp;':' '}
const decode = s => s.replace(/&(?:times|amp|lt|gt|quot|nbsp|#39);/g,e => ENT[e])
// نص فيه وسوم HTML: كل نص بين وسمين عنصر مستقل، ومعه placeholder وtitle وaria-label
function addHtml(group,html,lines){
 if (!/<[a-z!/][^>]*>/i.test(html)) return add(group,decode(html),lines)
 html = html.replace(/<style\b[\s\S]*?<\/style>|<script\b[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi,'<br>')
 for (const tag of html.match(/<[a-z][^>]*>/gi)||[]) for (const m of tag.matchAll(/\s(placeholder|title|aria-label)="([^"]*)"/g)) if (AR.test(m[2])) add(group,decode(m[2]))
 for (const part of html.split(/<[^>]*>/)) add(group,decode(part))
}
// كل الصيغ الممكنة لتعبير نصي: 'أ'+(س?'ب':'ج') ← «أب» و«أج»، والمتغيرات ← مكان فارغ
function forms(n,depth){
 if (!n || depth>40) return null
 const mix = (a,b) => { const r=[]; for (const x of a) for (const y of b) r.push(x+y); return r.length>16?null:r }
 if (n.type==='Literal') return typeof n.value==='string'?[n.value]:typeof n.value==='number'?[String(n.value)]:null
 if (n.type==='TemplateLiteral') {
  let r=['']
  n.quasis.forEach((q,i) => { r=mix(r,[q.value.cooked])||r.map(x => x+q.value.cooked); if (i<n.expressions.length) { const f=forms(n.expressions[i],depth+1)||[HOLE]; r=mix(r,f)||r.map(x => x+HOLE) } })
  return r
 }
 if (n.type==='BinaryExpression' && n.operator==='+') {
  const a=forms(n.left,depth+1), b=forms(n.right,depth+1)
  if (!a && !b) return null
  return mix(a||[HOLE],b||[HOLE])||mix(a&&a.length===1?a:[HOLE],b&&b.length===1?b:[HOLE])
 }
 if (n.type==='ConditionalExpression') { const a=forms(n.consequent,depth+1), b=forms(n.alternate,depth+1); return a||b?[...new Set([...(a||[HOLE]),...(b||[HOLE])])]:null }
 if (n.type==='LogicalExpression' && n.operator==='||') { const a=forms(n.left,depth+1), b=forms(n.right,depth+1); return b?[...new Set([...(a||[HOLE]),...b])]:null }
 if (n.type==='CallExpression' && n.callee.type==='MemberExpression' && !n.callee.computed) {
  const f=n.callee.property.name, o=n.callee.object
  if (f==='join' && o.type==='ArrayExpression') { const sep=n.arguments[0]&&n.arguments[0].type==='Literal'?String(n.arguments[0].value):','; let r=null; for (const e of o.elements) { const x=forms(e,depth+1)||[HOLE]; r=r?mix(r.map(y => y+sep),x)||r.map(y => y+sep+HOLE):x } return r }
  if (f==='trim' && !n.arguments.length) return forms(o,depth+1)
 }
 return null
}
const SKIP_CALL = /^(?:console|logActivity|logSecurityEvent|logEvent|fireCallMeBotRequest|escEdit|escapeHtml|encodeURIComponent)$/
const COMPARE = /^(?:indexOf|includes|startsWith|endsWith|test|match|replace|split|exec|search|querySelector|querySelectorAll|getElementById|getItem|setItem|removeItem)$/
function script(file,source){
 const map = MAP[file], find = name => { let star=''; for (const g of Object.keys(map)) { if (map[g].includes(name)) return g; if (map[g].includes('*')) star=g } return star }
 const ast = acorn.parse(source,{ecmaVersion:'latest',sourceType:'script',allowReturnOutsideFunction:true})
 const nameOf = l => l.type==='MemberExpression'?(l.property.name||l.property.value):l.name
 ;(function walk(n,stack){
  if (!n || typeof n.type!=='string') return
  let here = stack
  if (/^Function/.test(n.type) && n.id) here=[n.id.name,...stack]
  else if (n.type==='VariableDeclarator' && n.id.name) here=[n.id.name,...stack]
  else if (n.type==='AssignmentExpression') here=[nameOf(n.left),...stack]
  else if (n.type==='CallExpression') {
   const c=n.callee, who=c.type==='Identifier'?c.name:c.type==='MemberExpression'&&c.object.type==='Identifier'&&c.object.name==='console'?'console':'', how=c.type==='MemberExpression'?nameOf(c):''
   if (SKIP_CALL.test(who)) return
   if (how==='addEventListener' && c.object.name) here=[c.object.name,...stack]
   if (COMPARE.test(how)) { walk(c.object,here); n.arguments.filter(a => /Function/.test(a.type)).forEach(a => walk(a,here)); return }
  }
  if (n.type==='BinaryExpression' && /^[!=]==?$/.test(n.operator)) return
  if (n.type==='Property' && !n.computed) { walk(n.value,stack); return }
  const f = ['Literal','TemplateLiteral','BinaryExpression','ConditionalExpression','LogicalExpression','CallExpression'].includes(n.type)?forms(n,0):null
  if (f && f.some(x => AR.test(x))) {
   const g = here.map(find).find(Boolean)
   if (!g) for (const x of f) { if (AR.test(x)) left.push([file,here.slice(0,3).join(' < '),x.replace(/\u0001/g,'{}')]) }
   if (g) for (const x of f) if (AR.test(x)) { if (/السلام عليكم|^● |\n● /.test(x)) add('wa',x,true); else addHtml(g,x,g==='wa') }
  }
  // داخل التعبير قد توجد دوال أو نصوص مستقلة (معاملات دالة داخلية)
  for (const k in n) {
   if (k==='type'||k==='start'||k==='end') continue
   const v=n[k]
   const go = x => { if (x && typeof x==='object' && typeof x.type==='string' && !(f && ['Literal','TemplateLiteral','BinaryExpression','ConditionalExpression','LogicalExpression'].includes(x.type) && forms(x,0))) walk(x,here) }
   if (Array.isArray(v)) v.forEach(go); else go(v)
  }
 })(ast,[])
}

// 1) الصفحات والنوافذ من هياكلها الثابتة
const templates = {}
new Function('window',read('studio-templates.js').replace(/^﻿/,''))(templates)
const T = templates.MZTemplates
const page = key => T[key].markup
const cutOut = (html,from,to) => { const a=html.search(from), b=html.search(to); return a===-1||b===-1?'':html.slice(a,b) }
addHtml('common',cutOut(page('index'),/<header>/,/<main/)); addHtml('common',cutOut(page('index'),/<footer>/,/$/))
for (const key of ['index','iptv','smart','vip','devices','server-details','app-details','vip-details']) {
 // بطاقات الأقسام في الرئيسية وأسماء الموزعين لها أماكنها: «الأقسام» في الاستوديو، و«موزّعونا» في لوحة المدير
 const html = cutOut(page(key),/<main/,/<footer>/)
 addHtml(key,key==='index'?cutOut(html,/^/,/<div class="main-categories-grid"/)+cutOut(html,/<h2 class="mz-dist-title"/,/<div class="mz-dist-list"/):html); add('titles',T[key].title)
}
for (const key of ['section','section-details']) addHtml('section',cutOut(page(key),/<main/,/<footer>/))
for (const key of ['w-login','w-register','w-checkout','w-account','w-password','w-cart']) {
 // النافذة الواحدة فيها واجهات مخفية: كل نص يُنسب لواجهته
 const html=page(key), hide=/<div id="(\w+)" class="[^"]*" style="display:none">/g
 let shown=html
 for (const m of html.matchAll(hide)) { // نقتطع الواجهة المخفية حتى نهايتها
  if (!/View$/.test(m[1])) continue
  const at=shown.indexOf(m[0]); let depth=0, i=at
  const re=/<\/?div\b[^>]*>/g; re.lastIndex=at
  for (let x; (x=re.exec(shown));) { depth+=x[0][1]==='/'?-1:1; if (!depth) { i=re.lastIndex; break } }
  shown=shown.slice(0,at)+shown.slice(i)
 }
 addHtml(key,shown)
}
// 2) الملفات البرمجية، وسكربتات index.html الداخلية
for (const file of Object.keys(MAP)) script(file,read(file))
MAP['index.html']={install:['*']}
const index = read('index.html').split('</footer>')[1]||''
addHtml('install',cutOut(read('index.html'),/<div id="mzAppGate"/,/<div id="app-launch-splash"/)) // شاشة الدخول داخل التطبيق
addHtml('install',index.replace(/<script\b[\s\S]*?<\/script>/gi,''))
for (const m of index.matchAll(/<script>([\s\S]*?)<\/script>/g)) script('index.html',m[1])

for (const g in EXTRA) for (const t of EXTRA[g]) { if (!items.has(t)) items.set(t,new Set()); items.get(t).add(g) }
// سطر رسالة ينتهي بنقطتين بلا قيمة («● المدينة:») هو نفس السطر الذي فيه القيمة
for (const t of [...items.keys()]) if (/^●.*:$/.test(t) && items.has(t+' {1}')) items.delete(t)
// 3) صور الموقع الثابتة (صور المنتجات والأقسام لها أماكنها)
const IMAGES = [
 ['photo/logo.ico','شعار الموقع أعلى كل صفحة','index'],
 ['photo/iptv-icon.png','أيقونة صفحة اشتراكات IPTV','iptv'],['photo/smart-icon.png','أيقونة صفحة مشغلات الشاشات','smart'],['photo/mango-icon.png','أيقونة صفحة باقات VIP','vip'],
 ['photo/lib_mad-icon.png','طريقة الدفع: تحويل رصيد أو كروت','w-checkout'],['photo/sadad-icon.png','طريقة الدفع: سداد','w-checkout'],['photo/onepay-icon.png','طريقة الدفع: وان باي','w-checkout'],
 ['photo/lypay-icon.png','طريقة الدفع: لي باي','w-checkout'],['photo/usdt-icon.png','طريقة الدفع: USDT','w-checkout']]
const everything = Object.values(T).map(x => x.markup).join('')+read('ui.js')
for (const [src] of IMAGES) if (!everything.includes(src)) throw Error('الصورة '+src+' لم تعد مستعملة في الموقع: حدّث قائمة IMAGES')
const keys = Object.keys(GROUPS)
const list = [...items].map(([t,g]) => [t,...[...g].map(x => keys.indexOf(x)).sort((a,b) => a-b)])
list.sort((a,b) => a[1]-b[1])
fs.writeFileSync(out,'window.MZTexts='+JSON.stringify({places:keys.map(k => [k,...GROUPS[k]]),images:IMAGES,items:list}).replace(/\],\[/g,'],\n[')+';\n')
console.log('studio-texts.js:',list.length,'نص')
if (process.env.STUDIO_LEFT) fs.writeFileSync(process.env.STUDIO_LEFT,left.map(x => x.join('\t').replace(/\n/g,'⏎')).join('\n'))
module.exports = list
