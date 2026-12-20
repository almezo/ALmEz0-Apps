/* Local-only publishing tool. No network. Images and signing key stay outside the web root.
   node scripts/player-theme-pack.cjs <source-folder> [--initial] [--testers] */
'use strict';
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const sharp=require('../functions/node_modules/sharp');
const root=path.resolve(__dirname,'..'), out=path.join(root,'player-themes');
const src=path.resolve(process.argv[2]||'.'), initial=process.argv.includes('--initial');
const testers=process.argv.includes('--testers');
const base=path.join(root,'player-data','catalog.json');
const priv=path.join(src,'catalog-private.pem');
function ensure(b,msg) {if(!b) throw Error(msg)}
function sign(data,key) {
    const bytes=Buffer.from(JSON.stringify(data));
    return JSON.stringify({content:bytes.toString('base64'),signature:crypto.sign('sha256',bytes,key).toString('base64')});
}
async function pack() {
    ensure(!src.toLowerCase().startsWith(root.toLowerCase()),'Use a folder outside the site');
    const input=JSON.parse(fs.readFileSync(path.join(src,'collection.json')));
    ensure(!initial||!fs.existsSync(base),'Initial catalog already exists');
    if(initial&&!fs.existsSync(priv)) {
        const {privateKey}=crypto.generateKeyPairSync('rsa',{modulusLength:3072});
        fs.writeFileSync(priv,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
    }
    const key=crypto.createPrivateKey(fs.readFileSync(priv));
    const pub=crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64');
    if(!initial) ensure(JSON.parse(fs.readFileSync(base)).key===pub,'Wrong key');
    fs.mkdirSync(out,{recursive:true});
    const items=[], ids=new Set();
    async function convert(file,width,logo=false) {
        ensure(/^[\w.-]+\.(jpe?g|png|webp|svg)$/i.test(file),'Invalid file');
        const img=sharp(path.join(src,file),{limitInputPixels:50000000}).rotate()
            .resize(width,logo?width:Math.round(width*.625),{fit:'inside',withoutEnlargement:true});
        const bytes=await img.webp({quality:logo?94:width>1000?84:74}).toBuffer();
        ensure(bytes.length<=1100000,'Reduce image size '+file);
        const id=crypto.createHash('sha256').update(bytes).digest('hex');
        fs.writeFileSync(path.join(out,id+'.webp'),bytes);
        return {id,size:bytes.length};
    }
    for(const t of input) {
        ensure(/^[a-z0-9-]{1,32}$/.test(t.id)&&!ids.has(t.id)&&t.id!=='default','Duplicate / invalid id');
        ids.add(t.id);
        ensure(['design','sport','movie','series'].includes(t.group)&&t.name.length<=48&&t.en.length<=48&&t.note.length<150,'Check title');
        ensure(t.colors.length===3&&t.colors.every(x=>/^#[\da-f]{6}$/i.test(x)),'Check palette');
        ensure(t.files.length&&t.files.length<=5,'Choose 1–5 photos');
        const full=[],lite=[],credits=[];
        for(const f of [...t.files,...(t.badge?[t.badge]:[])]) {
            const info=JSON.parse(fs.readFileSync(path.join(src,path.basename(f)+'.json')));
            const [name,,, ,artist,license,url,source]=info;
            ensure(license&&source&&(artist||license==='Public domain'),'Missing credit '+f);
            credits.push({name,artist:artist||"Unknown",license,url,source});
        }
        for(const f of t.files) {
            full.push(await convert(f,1920));
            lite.push(await convert(f,880));
        }
        const logo=t.badge?await convert(t.badge,156,true):null;
        items.push({id:t.id,group:t.group,name:t.name,en:t.en,note:t.note,colors:t.colors,full,lite,logo,credits});
    }
    ensure(items.length<=120,'Too many themes');
    const catalog={schema:1,version:Date.now(),items};
    const signed=sign(catalog,key);
    ensure(Buffer.byteLength(signed)<512000,'Catalog is too large');
    const target=path.join(out,testers?'preview.signed':'catalog.signed');
    fs.writeFileSync(target+'.tmp',signed);
    fs.renameSync(target+'.tmp',target);
    if(initial) fs.writeFileSync(base,JSON.stringify({...catalog,key:pub},null,2)+'\n');
    console.log(items.length,'themes. Local files only.',target);
}
pack().catch(e=>{console.error(e.message);process.exitCode=1});
