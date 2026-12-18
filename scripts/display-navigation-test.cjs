// Run with node scripts/display-navigation-test.cjs. No network, accounts or live media.
'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = readFileSync(path.join(__dirname, '..', 'site-performance.js'), 'utf8');

function run(userAgent, maxTouchPoints, options = {}) {
    const props = {}, events = {}, frames = [];
    let now = 10000;
    const storage = new Map([['mz.site.performance', 'lite']]);
    const window = {
        screen: options.screen || {width: 1920, height: 1080},
        matchMedia: q => ({matches: options.media ? options.media(q) : !!options.noPointer}),
        addEventListener: (key, listener) => (events[key] ||= []).push(listener),
        AndroidNativeBridge: options.bridge
    };
    const document = {
        documentElement: {setAttribute: (k,v) => props[k] = v, removeAttribute: k => delete props[k]},
        addEventListener() {},
        getElementsByTagName: () => options.playing ? [{paused:false,ended:false}] : [],
        querySelector: () => null
    };
    vm.runInNewContext(source, {
        window, document, screen: window.screen,
        location: {pathname: options.website ? '/index.html' : '/player.html'}, Date: {now: () => now},
        navigator: Object.assign({userAgent,maxTouchPoints}, options.nav || {}),
        getComputedStyle: el => el.style,
        localStorage: {
            getItem: key => { if (options.blocked) throw Error('blocked'); return storage.get(key) ?? null; },
            setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)
        },
        requestAnimationFrame: window.requestAnimationFrame = f => frames.push(f)
    });
    if (!options.blocked) assert.equal(storage.has('mz.site.performance'), false);
    return {
        api: window.MizoDisplay, mode: () => props['data-site-performance'],
        economy: () => 'data-site-economy' in props,
        key: key => events.keydown[0]({key}),
        sample(step, type = 'scroll') {
            now += 7000;
            events[type][0]();
            while (frames.length) frames.shift()(now += step);
        }
    };
}
for (const ua of ['Android TV', 'GoogleTV', 'Android TV Box', 'Android AFTMM',
    'Smart-TV Tizen', 'WebOS', 'Android 11 Rockchip', 'Android 10']) {
    assert.equal(run(ua,0).mode(),'lite',ua);
}
for (const [ua,touch] of [['Windows NT 10.0',0],['Macintosh',5],['Android Rockchip',10],
    ['iPad',5],['iPhone',1],['Android 12 Mobile',1],['Electron/44.0',0]]) {
    assert.equal(run(ua,touch,{noPointer:true,screen:/Mobile/.test(ua)?{width:412,height:915}:undefined}).mode(),'full',ua);
}
assert.equal(run('Android TV',0,{blocked:true}).mode(),'lite');
assert.equal(run('Android 14',5,{bridge:{isPhysicalTv:()=>true,isTvDevice:()=>false}}).mode(),'lite');
assert.equal(run('Android 14',5,{bridge:{isPhysicalTv:()=>false,isTvDevice:()=>true}}).mode(),'full');
assert.equal(run('Unknown',0).mode(),'balanced');
// Boxes often claim touch points; the primary pointer decides. A real desktop has a mouse.
const finger = q => /coarse/.test(q), mouse = q => /fine|hover: hover/.test(q);
assert.equal(run('Linux; Android 9; X96Max',1).mode(),'lite','box with fake touch');
// صناديق تعلن لمس «إصبع» وهمي: اسم الموديل يكشفها
assert.equal(run('Linux; Android 9; X96Max',1,{media:finger}).mode(),'lite','box model with fake finger');
assert.equal(run('Linux; Android 7.1.2; TX9 Pro Build/NHG47L) Chrome/99 Mobile Safari',1,{media:finger,screen:{width:1280,height:720}}).mode(),'lite','TX9 Pro Chrome');
// موديل مجهول بمعرّف نقال لكن الشاشة بالعرض في وضعها الطبيعي = بوكس/رسيفر
assert.equal(run('Linux; Android 9; XYZ-100 Mobile',1,{media:finger,screen:{width:1280,height:720,orientation:{angle:0}}}).mode(),'lite','unknown box, phone UA');
// النقال المقلوب بالعرض (زاوية 90) يبقى نقال
assert.equal(run('Linux; Android 14; Pixel 8 Mobile',5,{media:finger,screen:{width:915,height:412,orientation:{angle:90}}}).mode(),'full','phone rotated');
assert.equal(run('Linux; Android 14; Pixel 8 Mobile',5,{media:finger,screen:{width:412,height:915,orientation:{angle:0}}}).mode(),'full','phone');
// تابلت قوي بالعرض بلا «Mobile» يبقى كامل، والضعيف خفيف
assert.equal(run('Linux; Android 13; SM-X200',5,{media:finger,screen:{width:1280,height:800},nav:{deviceMemory:8,hardwareConcurrency:8}}).mode(),'full','good tablet');
assert.equal(run('Linux; Android 10; Box-Q',1,{media:finger,screen:{width:1920,height:1080},nav:{deviceMemory:2,hardwareConcurrency:4}}).mode(),'lite','weak landscape android');
// أي جهاز ضعيف (ذاكرة 2 جيجا) خفيف، إلا تطبيق الكمبيوتر
assert.equal(run('Linux; Android 11; Cheap Mobile',5,{media:finger,screen:{width:360,height:780},nav:{deviceMemory:2}}).mode(),'lite','low memory phone');
assert.equal(run('Electron/44.0',0,{nav:{deviceMemory:2}}).mode(),'full','desktop app stays full');
assert.equal(run('Mozilla/5.0 (Web0S; Linux/SmartTV)',0).mode(),'lite','LG');
assert.equal(run('Windows NT 10.0; Win64',0).mode(),'lite','TV browser in desktop mode');
assert.equal(run('Windows NT 10.0; Win64',0,{media:mouse}).mode(),'full','real desktop');
const slow = run('Android',5,{media:finger}), video = run('Android',5,{playing:true,media:finger});
slow.sample(55); slow.sample(16); slow.sample(55); slow.sample(55);
assert.equal(slow.mode(),'full');
slow.sample(55);
assert.equal(slow.mode(),'lite');
for (let i=0;i<6;i++) video.sample(60);
assert.equal(video.mode(),'full');
console.log('PASS detection, old settings, optional storage, input independence and repeated slow frames');

const browser = (ua, nav = {}, options = {}) => run(ua, 0, {website:true, media:mouse, nav, ...options});
const masked = browser('Linux x86_64', {userAgentData:{platform:'Android'}});
assert.equal(masked.mode(),'lite');
assert.equal(masked.api.mayUseScreenKeyboard(),true);
assert.equal(browser('Linux x86_64',{deviceMemory:2}).mode(),'lite');
assert.equal(browser('Linux x86_64',{hardwareConcurrency:2}).mode(),'lite');
assert.equal(browser('Android Mobile',{}, {screen:{width:1280,height:720,orientation:{angle:90}}}).mode(),'lite');
assert.equal(browser('Linux x86_64',{deviceMemory:1},{blocked:true}).economy(),true);
assert.equal(browser('Linux x86_64',{hardwareConcurrency:1}).economy(),true);
assert.equal(browser('Windows NT 10.0',{deviceMemory:2}).api.mayUseScreenKeyboard(),false);
assert.equal(run('Android 14',5,{website:true,media:finger,nav:{deviceMemory:8,hardwareConcurrency:8}}).mode(),'full');
assert.equal(browser('Electron/44.0',{deviceMemory:1}).mode(),'full');
assert.equal(browser('Android TV',{deviceMemory:1},{bridge:{isPhysicalTv:()=>true}}).economy(),false);
const arm = browser('Linux armv8l');
assert.equal(arm.mode(),'full');
for(const key of ['ArrowDown','ArrowDown','ArrowRight','Enter']) arm.key(key);
assert.equal(arm.mode(),'lite');
assert.equal(arm.api.mayUseScreenKeyboard(),true);
const pc = browser('Windows NT 10.0');
for(const key of ['ArrowDown','ArrowDown','ArrowRight','Enter']) pc.key(key);
assert.equal(pc.mode(),'full');
for(let i=0;i<3;i++) pc.sample(60,'input');
assert.equal(pc.mode(),'lite');
assert.equal(pc.economy(),false);
for(let i=0;i<3;i++) pc.sample(60);
assert.equal(pc.economy(),true);
const activeVideo = browser('Android TV',{}, {playing:true});
for(let i=0;i<6;i++) activeVideo.sample(60);
assert.equal(activeVideo.economy(),false);
console.log('PASS browser resources, masked TVs, remote, typing delays, economy and app isolation');

function box(x,y,cls='',w=50,h=50) {
    return {
        style: {}, classList: {contains: c=>c===cls},
        getAttribute:()=>null, closest:()=>null, contains:()=>false,
        getBoundingClientRect:()=>({left:x,top:y,width:w,height:h,right:x+w,bottom:y+h})
    };
}
const {neighbor} = run('Android TV',0).api;
const origin=box(0,0), upRight=box(80,-150), downRight=box(80,160), down=box(0,170);
const aligned=box(430,0), disabled=box(70,0), hidden=box(65,0);
hidden.style.display='none'; disabled.disabled=true;
assert.equal(neighbor(origin,[hidden,disabled,upRight],'right'),upRight);
assert.equal(neighbor(origin,[downRight,hidden],'right'),downRight);
assert.equal(neighbor(origin,[upRight,downRight,aligned],'right'),aligned);
assert.equal(neighbor(origin,[upRight,downRight,down],'down'),down);
assert.equal(neighbor(origin,[upRight,downRight],'left'),null);
const card=box(0,0,'dash-card',260,270), refresh=box(190,210,'card-refresh-btn');
card.contains = el => el===refresh;
assert.equal(neighbor(card,[refresh,aligned],'right'),aligned);
assert.equal(neighbor(card,[refresh,downRight],'down'),refresh);
assert.equal(neighbor(refresh,[card,aligned],'up'),card);
console.log('PASS diagonal shortcuts, row preference, disabled controls and nested refresh');
