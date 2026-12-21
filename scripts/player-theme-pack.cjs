/* Local-only publishing tool. No network. Images and signing key stay outside the web root.
   node scripts/player-theme-pack.cjs <pack-folder> <folder-with-key> [--bundle] [--testers]
   <pack-folder> comes from pack.py: collection.json and, for each theme id,
   <id>-bg.jpg, <id>-live.jpg, <id>-movie.jpg, <id>-series.jpg and <id>-thumb.jpg.
   --bundle also updates the catalog and thumbnails that ship inside the apps. */
'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const sharp=require('../functions/node_modules/sharp');
const root=path.resolve(__dirname,'..'), out=path.join(root,'player-themes');
const src=path.resolve(process.argv[2]||'.'), keys=path.resolve(process.argv[3]||'.');
const bundle=process.argv.includes('--bundle'), testers=process.argv.includes('--testers');
const base=path.join(root,'player-data','catalog.json');
const thumbs=path.join(root,'player-data','thumbs');
const priv=path.join(keys,'catalog-private.pem');
function ensure(b,msg) {if(!b) throw Error(msg)}
function sign(data,key) {
    const bytes=Buffer.from(JSON.stringify(data));
    return JSON.stringify({content:bytes.toString('base64'),signature:crypto.sign('sha256',bytes,key).toString('base64')});
}
async function pack() {
    for(const dir of [src,keys])ensure(!(dir+path.sep).toLowerCase().startsWith((root+path.sep).toLowerCase()),'Use a folder outside the site');
    const input=JSON.parse(fs.readFileSync(path.join(src,'collection.json')));
    const key=crypto.createPrivateKey(fs.readFileSync(priv));
    const pub=crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64');
    ensure(JSON.parse(fs.readFileSync(base)).key===pub,'Wrong key');
    fs.mkdirSync(out,{recursive:true});fs.mkdirSync(thumbs,{recursive:true});
    const items=[], ids=new Set(), used=new Set();
    async function convert(file,width,height,quality,dir=out) {
        ensure(/^[\w.-]+\.(jpe?g|png|webp|svg)$/i.test(path.basename(file)),'Invalid file');
        const bytes=await sharp(file,{limitInputPixels:50000000})
            .resize(width,height,{fit:'inside',withoutEnlargement:true}).webp({quality,effort:6}).toBuffer();
        ensure(bytes.length<=1100000,'Reduce image size '+file);
        const id=crypto.createHash('sha256').update(bytes).digest('hex');
        used.add(id+'.webp');
        for(const d of new Set([dir,out]))fs.writeFileSync(path.join(d,id+'.webp'),bytes);
        return {id,size:bytes.length};
    }
    for(const t of input) {
        ensure(/^[a-z0-9-]{1,32}$/.test(t.id)&&!ids.has(t.id)&&t.id!=='default','Duplicate / invalid id');
        ids.add(t.id);
        ensure(['design','sport','movie','series','nature'].includes(t.group)&&t.name.length<=48&&t.en.length<=48&&t.note.length<150&&t.noteEn.length<150,'Check title');
        ensure(/^#[\da-f]{6}$/i.test(t.accent),'Check accent');
        ensure(t.credits.length&&t.credits.every(c=>c.license&&c.source&&c.artist),'Missing credit '+t.id);
        const file=k=>path.join(src,t.id+'-'+k+'.jpg'), cards={full:[],lite:[]};
        for(const k of ['live','movie','series']) {
            cards.full.push(await convert(file(k),640,760,78));
            cards.lite.push(await convert(file(k),400,475,74));
        }
        const full=[await convert(file('bg'),1920,1080,78)], lite=[await convert(file('bg'),1280,720,70)];
        const thumb=await convert(file('thumb'),480,270,78,bundle?thumbs:out);
        const logo=t.badge?await convert(path.join(keys,t.badge),200,200,92):null;
        // colors: only version 2.2.2 reads it (solid cards). Newer apps use accent + cards.
        items.push({id:t.id,group:t.group,name:t.name,en:t.en,note:t.note,noteEn:t.noteEn,accent:t.accent,
            colors:[t.accent,'#1b2230',t.accent],full,lite,cards,thumb,logo,credits:t.credits});
    }
    ensure(items.length<=120,'Too many themes');
    const catalog={schema:1,version:Date.now(),items};
    const signed=sign(catalog,key);
    ensure(Buffer.byteLength(signed)<512000,'Catalog is too large');
    const target=path.join(out,testers?'preview.signed':'catalog.signed');
    fs.writeFileSync(target+'.tmp',signed);
    fs.renameSync(target+'.tmp',target);
    if(bundle) {
        fs.writeFileSync(base,JSON.stringify({...catalog,key:pub})+'\n');
        for(const dir of [out,thumbs])for(const f of fs.readdirSync(dir))
            if(/^[a-f0-9]{64}\.webp$/.test(f)&&!(dir===thumbs?items.some(t=>t.thumb.id+'.webp'===f):used.has(f)))fs.unlinkSync(path.join(dir,f));
    }
    console.log(items.length,'themes. Local files only.',target,Buffer.byteLength(signed),'bytes');
    for(const t of items)console.log(t.id,[...t.full,...t.lite,...t.cards.full,...t.cards.lite,t.thumb].map(p=>Math.round(p.size/1024)).join(' '));
}
pack().catch(e=>{console.error(e.message);process.exitCode=1});
