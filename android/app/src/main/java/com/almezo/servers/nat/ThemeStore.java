package com.almezo.servers.nat;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.util.AtomicFile;
import android.util.Base64;
import org.json.*;
import java.io.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;
import static com.almezo.servers.nat.PlayerPanel.*;

final class ThemeStore {
    private static final String HOST="https://almezo.store/player-themes/";
    private final Context ctx;
    private final File dir;
    private final AtomicFile saved;
    ThemeStore(Context c){
        ctx=c.getApplicationContext();dir=new File(ctx.getNoBackupFilesDir(),"player-themes");
        saved=new AtomicFile(new File(dir,"catalog.signed"));
    }
    private static void write(AtomicFile target,byte[] b)throws IOException{
        FileOutputStream f=target.startWrite();
        try{f.write(b);target.finishWrite(f);}
        catch(IOException e){target.failWrite(f);throw e;}
    }
    private JSONObject verify(byte[] signed,String key)throws Exception{
        JSONObject obj=json(signed);
        byte[] bytes=Base64.decode(obj.getString("content"),Base64.DEFAULT);
        Signature sig=Signature.getInstance("SHA256withRSA");
        sig.initVerify(KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.decode(key,Base64.DEFAULT))));
        sig.update(bytes);
        if(!sig.verify(Base64.decode(obj.getString("signature"),Base64.DEFAULT)))throw new IOException();
        JSONObject result=json(bytes);
        if(result.getInt("schema")!=1||result.getJSONArray("items").length()>120)throw new IOException();
        return result;
    }
    JSONObject catalog(boolean refresh)throws Exception{
        JSONObject current=json(read(ctx.getAssets().open("catalog.json"),512000));
        String key=current.getString("key");
        try{
            JSONObject cached=verify(read(saved.openRead(),512000),key);
            if(cached.getLong("version")>current.getLong("version"))current=cached;
        }catch(Exception ignored){}
        if(refresh){
            byte[] signed=fetch(HOST+"catalog.signed",512000,null);
            JSONObject remote=verify(signed,key);
            if(remote.getLong("version")>current.getLong("version")){
                write(saved,signed);
                current=remote;
            }
        }
        return current;
    }
    private static void add(List<JSONObject> list,JSONArray pics){
        for(int i=0;pics!=null&&i<pics.length();i++)list.add(pics.optJSONObject(i));
    }
    /** صور الثيم بالترتيب: الخلفية، مباشر، أفلام، مسلسلات، ثم شعار النادي إن وُجد. */
    static List<JSONObject> parts(JSONObject t,boolean lite){
        String size=lite?"lite":"full";
        List<JSONObject> list=new ArrayList<>();
        add(list,t.optJSONArray(size));
        if(t.optJSONObject("cards")!=null)add(list,t.optJSONObject("cards").optJSONArray(size));
        if(t.optJSONObject("logo")!=null)list.add(t.optJSONObject("logo"));
        return list;
    }
    File file(JSONObject part){
        String id=part.optString("id");
        if(!id.matches("[a-f0-9]{64}"))throw new IllegalArgumentException();
        return new File(dir,id);
    }
    boolean present(JSONObject part){
        File f=file(part);
        return f.isFile()&&f.length()==part.optLong("size");
    }
    /** المصغّرات المرفقة داخل التطبيق (player-data/thumbs). */
    boolean bundled(JSONObject part){
        if(names==null)try{names=new HashSet<>(Arrays.asList(ctx.getAssets().list("thumbs")));}catch(IOException e){names=new HashSet<>();}
        return names.contains(part.optString("id")+".webp");
    }
    private static Set<String> names;
    private boolean valid(JSONObject p,byte[] bytes)throws Exception{
        byte[] digest=MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder hex=new StringBuilder();
        for(byte b:digest)hex.append(Integer.toHexString((b&255)+256).substring(1));
        return p.getInt("size")==bytes.length&&hex.toString().equals(p.getString("id"));
    }
    void download(JSONObject p)throws Exception{
        File f=file(p);
        if(present(p)&&valid(p,read(new FileInputStream(f),1100000)))return;
        String name=f.getName()+".webp";
        byte[] b=null;
        if((ctx.getApplicationInfo().flags&ApplicationInfo.FLAG_DEBUGGABLE)!=0){
            try{b=read(ctx.getAssets().open(name),1100000);}catch(IOException ignored){}
        }
        if(b==null)b=fetch(HOST+name,1100000,null);
        if(!valid(p,b))throw new IOException();
        write(new AtomicFile(f),b);
    }
    /** يمسح صور الثيمات اللي ما عادش في المكتبة، ويخلي ثيم الزبون الحالي دائماً. */
    void clean(List<JSONObject> themes,JSONObject current){
        if(themes.isEmpty())return;
        Set<String> keep=new HashSet<>();
        for(int i=-1;i<themes.size();i++){
            JSONObject t=i==-1?current:themes.get(i);
            if(t==null)continue;
            if(t.optJSONObject("thumb")!=null)keep.add(t.optJSONObject("thumb").optString("id"));
            for(boolean lite:new boolean[]{true,false})for(JSONObject part:parts(t,lite))keep.add(part.optString("id"));
        }
        // ثيمات العميل من صوره: صورها في نفس المجلد وما تنمسحش أبداً هنا (تنمسح بس لما يحذف الثيم)
        for(JSONObject t:PhotoTheme.list(ctx))for(JSONObject part:PhotoTheme.files(t))keep.add(part.optString("id"));
        JSONObject draft=PhotoTheme.draft;
        if(draft!=null)for(JSONObject part:PhotoTheme.files(draft))keep.add(part.optString("id"));
        File[] files=dir.listFiles();
        if(files!=null)for(File f:files){
            String n=f.getName();
            if(n.matches("[a-f0-9]{64}")&&!keep.contains(n))f.delete();
        }
    }
}
