package com.almezo.servers.nat;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.*;
import android.os.CountDownTimer;
import android.view.*;
import android.widget.*;
import com.almezo.servers.R;
import com.bumptech.glide.Glide;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import org.json.*;
import java.util.*;
import static com.almezo.servers.nat.PlayerPanel.*;

final class ThemeGallery {
    private static final int PICK=new Random().nextInt(100000);
    private final Activity a;
    private final ThemeStore store;
    private final SharedPreferences prefs;
    private final boolean lite;
    private PlayerPanel p;
    private JSONArray catalog;
    private String group="all",query="";
    private boolean sort;
    private LinearLayout grid;
    private static SharedPreferences prefs(Activity a){return a.getSharedPreferences("player-themes",0);}
    private ThemeGallery(Activity a){
        this.a=a;prefs=prefs(a);store=new ThemeStore(a);lite=DisplayPolicy.lite(a);
    }
    static void open(Activity a){new ThemeGallery(a).gallery(false);}
    private static JSONObject active(Activity a){
        try{return new JSONObject(prefs(a).getString("active",""));}
        catch(Exception e){return null;}
    }
    private static void picture(Activity a,ImageView target,JSONObject asset){
        Glide.with(a).load(new ThemeStore(a).file(asset)).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().into(target);
    }
    static void apply(Activity a){apply(a,active(a));}
    private static void apply(Activity a,JSONObject t){
        if(a.isFinishing()||a.isDestroyed())return;
        ImageView photo=a.findViewById(R.id.theme_photo),badge=a.findViewById(R.id.theme_badge);
        View shade=a.findViewById(R.id.theme_shade);
        if(photo==null)return;
        boolean dash=a instanceof DashboardActivity;
        JSONObject image=null;
        if(t!=null){
            JSONArray images=t.optJSONArray(t.optBoolean("small")?"lite":"full");
            int index=t.optInt("index");
            if(images!=null&&images.length()>0)image=images.optJSONObject(index<0?PICK%images.length():index);
            if(image==null||!new ThemeStore(a).present(image))t=null;
        }
        if(t!=null)picture(a,photo,image);
        else{
            Glide.with(a).clear(photo);
            photo.setImageResource(dash?R.drawable.nat_player_bg:0);
        }
        shade.setVisibility(dash||t!=null?View.VISIBLE:View.GONE);
        if(!dash)return;
        if(t==null)shade.setBackgroundResource(R.drawable.nat_player_bg_scrim);
        else shade.setBackgroundColor(0x73060f1a);
        int[] ids={R.id.card_live,R.id.card_movies,R.id.card_series};
        int[] orig={R.drawable.nat_card_live,R.drawable.nat_card_movies,R.drawable.nat_card_series};
        for(int i=0;i<3;i++){
            View card=a.findViewById(ids[i]);
            if(t==null)card.setBackgroundResource(orig[i]);
            else{
                StateListDrawable states=new StateListDrawable();
                int color=Color.parseColor(t.optJSONArray("colors").optString(i));
                for(int state:new int[]{android.R.attr.state_focused,android.R.attr.state_pressed,0}){
                    GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{color&0xdfffffff,0xd7091321});
                    float scale=a.getResources().getDisplayMetrics().density;
                    g.setCornerRadius(26*scale);
                    g.setStroke(Math.max(1,Math.round((state==0?1.5f:3)*scale)),state==0?0x7affffff:Color.WHITE);
                    states.addState(state==0?new int[]{}:new int[]{state},g);
                }
                card.setBackground(states);
            }
        }
        JSONObject logo=t==null?null:t.optJSONObject("logo");
        badge.setVisibility(logo==null?View.GONE:View.VISIBLE);
        if(logo!=null)picture(a,badge,logo);
    }
    private String tr(String ar,String en){return Lang.isEnglish(a)?en:ar;}
    private String name(JSONObject t){return t==null?tr("الميزو الأصلي","ALmEz0 Original"):t.optString(Lang.isEnglish(a)?"en":"name");}
    private String id(JSONObject t){return t==null?"default":t.optString("id");}
    private boolean star(JSONObject t){return prefs.getBoolean("star."+id(t),false);}
    private int remaining(JSONObject t){
        int size=0;
        if(t!=null)for(JSONObject item:ThemeStore.parts(t,lite))if(!store.present(item))size+=item.optInt("size");
        return (size+1023)/1024;
    }
    private PlayerPanel page(String title){
        if(p!=null)p.dismiss();
        p=new PlayerPanel(a,title);return p;
    }
    private void gallery(boolean refresh){
        PlayerPanel page=page(tr("ثيمات الميزو","Player themes"));
        LinearLayout head=p.row(p.content);
        EditText input=p.search(head,tr("اسم الثيم أو النادي","Search themes"));
        input.setText(query);
        Runnable find=()->{query=input.getText().toString().trim().toLowerCase(Locale.ROOT);render();};
        input.setOnEditorActionListener((v,act,e)->{find.run();return true;});
        p.button(head,tr("بحث","Search"),true,find);
        p.button(head,tr("ترتيب أبجدي","Sort A–Z"),sort,()->{sort=!sort;gallery(false);});
        p.button(head,tr("تحديث","Refresh"),false,()->gallery(true));
        String[][] tabs={{"all","الكل","All"},{"sport","الأندية","Clubs"},{"movie","الأفلام","Movies"},{"series","المسلسلات","Series"},
                {"design","تصاميم","Styles"},{"star","المفضلة","Favorites"},{"local","المنزّلة","Saved"}};
        LinearLayout line=p.row(p.content);
        for(String[] tab:tabs){
            TextView v=p.button(line,tr(tab[1],tab[2]),tab[0].equals(group),()->{group=tab[0];query="";gallery(false);});
            v.setTextSize(15);
            if(group.equals(tab[0]))v.requestFocus();
        }
        grid=new LinearLayout(a);grid.setOrientation(LinearLayout.VERTICAL);p.content.addView(grid);
        LinearLayout bottom=p.row(p.content);
        p.button(bottom,tr("استعادة الميزو الأصلي","Restore original"),false,()->confirm(null));
        p.button(bottom,tr("تنظيف الملفات القديمة","Clean old files"),false,()->{
            if(catalog!=null){store.clean(catalog,active(a),"");p.message(tr("تم التنظيف","Cleaned"));}
        });
        p.button(bottom,tr("نمط التحكم المتقدم","Input mode"),false,()->{p.dismiss();DeviceModeDialog.show(a);});
        p.show();
        if(catalog!=null&&!refresh){render();return;}
        p.message(tr("جارٍ تحميل المكتبة…","Loading…"));
        IO.execute(()->{
            try{
                JSONArray items=store.catalog(refresh).getJSONArray("items");
                a.runOnUiThread(()->{if(page.active()){catalog=items;p.message("");render();}});
            }catch(Exception ex){a.runOnUiThread(()->{
                if(!page.active())return;
                p.message(tr("المكتبة المحلية متاحة. تعذّر التحديث.","Update unavailable. Showing local catalog."));
                if(catalog!=null)render();
            });}
        });
    }
    private void render(){
        if(catalog==null)return;
        grid.removeAllViews();
        ArrayList<JSONObject> list=new ArrayList<>();
        for(int i=-1;i<catalog.length();i++){
            JSONObject t=i<0?null:catalog.optJSONObject(i);
            if(!"all".equals(group)&&!(t!=null&&group.equals(t.optString("group")))
                    &&!("star".equals(group)&&star(t))&&!("local".equals(group)&&remaining(t)==0))continue;
            if(t!=null&&!(t.optString("name")+" "+t.optString("en")).toLowerCase(Locale.ROOT).contains(query))continue;
            if(t==null&&!name(t).toLowerCase(Locale.ROOT).contains(query))continue;
            list.add(t);
        }
        if(sort)Collections.sort(list,(x,y)->name(x).compareTo(name(y)));
        String current=id(active(a));
        LinearLayout r=null;
        int count=0;
        for(JSONObject t:list){
            if(count++%3==0)r=p.row(grid);
            int size=remaining(t);
            TextView v=p.button(r,(current.equals(id(t))?"✓ ":"")+(star(t)?"★ ":"")+name(t)+"\n"+
                    (size==0?tr("جاهز","Ready"):size+" KB"),false,()->detail(t,0));
            v.setMinHeight(p.dp(102));
            int[] colors={0xff901a2d,0xff222433,0xff0b6947};
            if(t!=null)for(int i=0;i<3;i++)colors[i]=Color.parseColor(t.optJSONArray("colors").optString(i));
            GradientDrawable g=new GradientDrawable(GradientDrawable.Orientation.TL_BR,colors);
            g.setCornerRadius(p.dp(14));g.setStroke(p.dp(1),0x70ffffff);
            StateListDrawable states=new StateListDrawable();
            states.addState(new int[]{android.R.attr.state_focused},shape(0xff347e7e,Color.WHITE));
            states.addState(new int[]{},g);v.setBackground(states);
        }
        if(list.isEmpty())p.text(grid,tr("لا توجد نتائج","No results"),18,Color.WHITE,false);
    }
    private void detail(JSONObject t,int index){
        if(t==null){confirm(null);return;}
        PlayerPanel page=page(name(t));
        p.setOnCancelListener(d->gallery(false));
        LinearLayout h=p.row(p.content);
        p.button(h,tr("رجوع للمكتبة","Back"),false,()->gallery(false));
        p.button(h,star(t)?tr("★ إزالة من المفضلة","★ Unfavorite"):tr("☆ للمفضلة","☆ Favorite"),star(t),()->{
            prefs.edit().putBoolean("star."+id(t),!star(t)).apply();detail(t,index);
        });
        p.text(p.content,t.optString("note"),17,0xffbdd3e7,false);
        int size=remaining(t);
        JSONArray photos=t.optJSONArray(lite?"lite":"full");
        LinearLayout actions;
        TextView primary;
        if(size>0){
            primary=p.button(p.row(p.content),tr("تنزيل ومعاينة","Download and preview")+" · "+size+" KB",true,()->{
                p.content.setVisibility(View.GONE);
                List<JSONObject> parts=ThemeStore.parts(t,lite);
                IO.execute(()->{
                    try{
                        for(int i=0;i<parts.size();i++){
                            String progress=(i+1)+" / "+parts.size();
                            a.runOnUiThread(()->{if(page.active())page.message(tr("جارٍ التنزيل ","Downloading ")+progress);});
                            store.download(parts.get(i));
                        }
                        a.runOnUiThread(()->{if(page.active())detail(t,index);});
                    }catch(Exception e){a.runOnUiThread(()->{if(page.active()){
                        page.content.setVisibility(View.VISIBLE);
                        page.message(tr("تعذّر التنزيل. الثيم الحالي محفوظ.","Download failed. Previous theme kept."));
                    }});}
                });
            });
        }else{
            ImageView image=new ImageView(a);image.setScaleType(ImageView.ScaleType.CENTER_CROP);
            p.content.addView(image,new LinearLayout.LayoutParams(-1,p.dp(182)));
            picture(a,image,photos.optJSONObject(Math.max(index,0)));
            LinearLayout line=p.row(p.content);
            for(int i=0;i<photos.length();i++){
                int pos=i;
                p.button(line,tr("خلفية ","Photo ")+(i+1),index==i,()->detail(t,pos));
            }
            p.button(line,tr("تغيير عند التشغيل","Shuffle"),index<0,()->detail(t,-1));
            primary=p.button(p.row(p.content),tr("معاينة على المشغل","Try on player"),true,()->{
                try{
                    JSONObject choice=new JSONObject(t.toString()).put("index",index).put("small",lite);
                    confirm(choice);
                }catch(JSONException ignored){}
            });
        }
        boolean has=false;
        for(boolean small:new boolean[]{true,false})for(JSONObject part:ThemeStore.parts(t,small))has|=store.present(part);
        if(has&&!id(active(a)).equals(id(t))){
            actions=p.row(p.content);
            p.button(actions,tr("حذف التنزيل","Remove download"),false,()->{store.clean(catalog,active(a),id(t));gallery(false);});
        }
        p.text(p.content,tr("مصادر الصور • نسخ مصغّرة ومضغوطة","Images • resized and compressed"),15,0xffaed1df,false);
        JSONArray credits=t.optJSONArray("credits");
        for(int i=0;i<credits.length();i++){
            JSONObject c=credits.optJSONObject(i);
            TextView link=p.text(p.content,c.optString("artist")+" · "+c.optString("license")+"\n"+c.optString("source")+"\n"+c.optString("url"),14,0xffabc1d9,false);
            android.text.util.Linkify.addLinks(link,android.text.util.Linkify.WEB_URLS);
        }
        p.show();primary.requestFocus();
    }
    private void confirm(JSONObject choice){
        p.dismiss();apply(a,choice);
        NatDialog ask=new NatDialog(a);
        LinearLayout line=new LinearLayout(a);
        line.setPadding(22,12,22,12);
        line.setBackground(shape(0xff0d1f31,0xff689d98));
        line.setGravity(Gravity.CENTER);
        TextView seconds=p.text(line,"20",19,Color.WHITE,false);
        TextView keep=p.button(line,tr("حفظ الثيم","Keep"),true,()->{
            prefs.edit().putString("active",choice==null?null:choice.toString()).apply();
            ask.dismiss();
        });
        p.button(line,tr("تراجع","Undo"),false,ask::dismiss);
        ask.setContentView(line);
        Window w=ask.getWindow();
        w.setGravity(Gravity.BOTTOM);w.setDimAmount(0);
        CountDownTimer timer=new CountDownTimer(20000,1000){
            public void onTick(long ms){seconds.setText(String.valueOf((ms+999)/1000));}
            public void onFinish(){if(ask.isShowing()&&!a.isDestroyed())ask.dismiss();}
        };
        ask.setOnDismissListener(d->{timer.cancel();apply(a);});
        ask.show();w.setLayout(p.dp(490),-2);keep.requestFocus();timer.start();
    }
}
