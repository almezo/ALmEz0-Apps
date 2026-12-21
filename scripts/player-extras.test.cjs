'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os'),path=require('node:path');
const {service,verify,search,forecast,locate}=require('../electron/player-extras');
const base=require('../player-data/catalog.json');

test('catalog signature and complete offline packages',async t=>{
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'almezo-test-'));
    t.after(()=>fs.rm(dir,{recursive:true,force:true}));
    const local=service(dir,true),offline=service(dir,false);
    const body=await fs.readFile(path.join(__dirname,'../player-themes/catalog.signed'));
    const catalog=verify(body,base.key);
    const forged=JSON.parse(body);forged.content=Buffer.from('{}').toString('base64');
    assert.throws(()=>verify(JSON.stringify(forged),base.key));
    assert.equal((await local('catalog',true)).version,catalog.version);
    assert.ok(catalog.items.length>=15);
    const assets=new Set();
    for(const t of catalog.items){
        assert.equal(t.full.length,1);assert.equal(t.lite.length,1);
        assert.equal(t.cards.full.length,3);assert.equal(t.cards.lite.length,3);
        assert.match(t.accent,/^#[0-9a-f]{6}$/i);
        assert.equal(t.colors.length,3); // النسخة 2.2.2 تقرأ الألوان الثلاثة
        assert.ok(t.name&&t.en&&t.note&&t.noteEn&&t.credits.length);
        await fs.access(path.join(__dirname,'../player-data/thumbs',t.thumb.id+'.webp'));
        for(const part of [...t.lite,...t.full,...t.cards.full,...t.cards.lite,t.thumb,t.logo].filter(Boolean)){
            if(assets.has(part.id))continue;
            assets.add(part.id);
            await local('download',part.id);
            const bytes=Buffer.from((await offline('image',part.id)).split(',')[1],'base64');
            assert.equal(bytes.length,part.size);assert.equal(bytes.toString('ascii',8,12),'WEBP');
        }
    }
    assert.equal((await offline('installed')).length,assets.size);
    const id=[...assets][0];
    await fs.writeFile(path.join(dir,id),'damaged');
    await assert.rejects(offline('image',id));
    await assert.rejects(offline('download','a'.repeat(64)));
    await assert.rejects(offline('remove','../file'));
    await local('download',id);
    await offline('remove',id);
    assert.equal((await offline('installed')).length,assets.size-1);
});
test('local Arabic and English city search',async()=>{
    assert.equal((await search('الزاوية'))[0].country,'LY');
    assert.equal((await search('London'))[0].ar,'لندن');
    assert.equal((await search('طرابلس'))[0].zone,'Africa/Tripoli');
    assert.deepEqual(await search(''),[]);
});
test('forecast aggregation, units, stale responses and limits',async t=>{
    const original=global.fetch;
    t.after(()=>{global.fetch=original});
    const city={lat:32.89,lon:13.19,zone:'Africa/Tripoli'};
    const now=Date.now();
    let offset=0;
    global.fetch=async url=>{
        assert.equal(url,'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=32.89&lon=13.19');
        const timeseries=Array.from({length:130},(_,i)=>({time:new Date(now+(i+offset)*3600000).toISOString(),
            data:{instant:{details:{air_temperature:i%20,wind_speed:2.2,relative_humidity:60}},next_6_hours:{summary:{symbol_code:'rain'}}}}));
        return Response.json({properties:{timeseries}});
    };
    const w=await forecast(city);
    assert.equal(w.days.length,5);assert.equal(w.temp,0);
    assert.equal(w.days[1].max,19);assert.equal(w.days[1].icon,'rain');assert.equal(w.icon,'rain');assert.ok(w.until>=now+1800000);
    offset=10;
    await assert.rejects(forecast(city));
    await assert.rejects(forecast({...city,lat:1000}));
});
test('city detection: Arabic name from the local list, bad answers rejected',async t=>{
    const original=global.fetch;
    t.after(()=>{global.fetch=original});
    let location={city:'Zawiya',country_code:'LY',latitude:32.75,longitude:12.72,timezone:'Africa/Tripoli'};
    global.fetch=async()=>Response.json({location});
    assert.equal((await locate()).ar,'الزاوية');
    location={...location,city:'Somewhere',latitude:0,longitude:-30};
    assert.equal((await locate()).ar,undefined);
    location={...location,city:''};
    await assert.rejects(locate());
    // الرد المجاني الجديد: الحقول في الأعلى واسم الدولة مش رمزها → الرمز من أقرب مدينة (المواقيت تختار الطريقة بالرمز)
    global.fetch=async()=>Response.json({city:'Zawiya',country:'Libya',lat:32.75,lon:12.72,timezone:'Africa/Tripoli'});
    const free=await locate();
    assert.equal(free.country,'LY');
    assert.equal(free.ar,'الزاوية');
});
