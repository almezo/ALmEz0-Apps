package com.almezo.servers.nat;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import androidx.annotation.NonNull;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import com.almezo.servers.R;
import com.bumptech.glide.Glide;
import com.bumptech.glide.RequestBuilder;
import com.bumptech.glide.load.DecodeFormat;
import com.bumptech.glide.load.engine.DiskCacheStrategy;
import com.bumptech.glide.load.resource.bitmap.CenterCrop;
import com.bumptech.glide.load.resource.bitmap.RoundedCorners;
import org.json.*;
import java.util.*;
import static com.almezo.servers.nat.PlayerPanel.*;

/**
 * ثيمات المشغل: خلفية + ثلاث صور للبطاقات + لون واحد + شعار النادي إن وُجد.
 * المكتبة تعرض الثيم المختار بعرض الشاشة، وتحته شريط مصغّرات لشكل الشاشة الرئيسية الحقيقي.
 * الثيم الأصلي صوره داخل التطبيق (null في هذا الكلاس = الأصلي).
 */
final class ThemeGallery {
    private static final String DEFAULTS="file:///android_asset/public/photo/player/";
    private static final String[] CARDS={"live","movie","series"};
    private static final int ACCENT=0xffc01f3c;
    private static final String[][] TABS={{"all","الكل","All"},{"sport","الأندية","Clubs"},{"movie","الأفلام","Movies"},
            {"series","المسلسلات","Series"},{"design","أماكن","Places"},{"star","المفضلة","Favorites"}};

    // ------------------------------------------------------------ الثيم على الشاشات
    private static SharedPreferences prefs(Activity a){return a.getSharedPreferences("player-themes",0);}
    /** ثيم الزبون، أو null (الأصلي) لو ما فيهش صور بطاقات أو ناقصة منه صورة: هكي يقدر يعاود ينزّله من المكتبة. */
    private static JSONObject active(Activity a){
        try{
            JSONObject t=new JSONObject(prefs(a).getString("active",""));
            List<JSONObject> parts=ThemeStore.parts(t,t.optBoolean("small"));
            if(t.optJSONObject("cards")==null||parts.size()<4)return null;
            ThemeStore store=new ThemeStore(a);
            for(JSONObject p:parts)if(!store.present(p))return null;
            return t;
        }catch(Exception e){return null;}
    }
    private static void load(Activity a,ImageView view,Object model,int radius){
        RequestBuilder<Drawable> r=Glide.with(a).load(model).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate();
        // الخلفية بلا شفافية: نص الذاكرة يكفيها. والبطاقة زواياها المدوّرة تنعمل هنا مرة واحدة
        if(radius==0)r.format(DecodeFormat.PREFER_RGB_565).centerCrop().into(view);
        else r.transform(new CenterCrop(),new RoundedCorners(radius)).into(view);
    }
    static void apply(Activity a){
        if(a.isFinishing()||a.isDestroyed())return;
        ImageView photo=a.findViewById(R.id.theme_photo);
        if(photo==null)return;
        boolean dash=a instanceof DashboardActivity;
        JSONObject t=active(a);
        ThemeStore store=new ThemeStore(a);
        List<JSONObject> parts=t==null?null:ThemeStore.parts(t,t.optBoolean("small"));
        String key=t==null?"default":t.optString("id")+t.optBoolean("small")+parts.get(0).optString("id");
        // onResume يتكرر مع كل رجوع للشاشة: لا نعيد تحميل نفس الصور
        if(key.equals(photo.getTag(R.id.theme_photo)))return;
        photo.setTag(R.id.theme_photo,key);
        a.findViewById(R.id.theme_shade).setVisibility(dash||t!=null?View.VISIBLE:View.GONE);
        if(t!=null)load(a,photo,store.file(parts.get(0)),0);
        else if(dash)load(a,photo,DEFAULTS+"bg.webp",0);
        else{Glide.with(a).clear(photo);photo.setImageDrawable(null);}
        if(!dash)return;
        float density=a.getResources().getDisplayMetrics().density;
        int accent=t==null?ACCENT:color(t);
        int[] ids={R.id.card_live,R.id.card_movies,R.id.card_series};
        for(int i=0;i<3;i++){
            View card=a.findViewById(ids[i]);
            Object model=t==null?DEFAULTS+CARDS[i]+".webp":store.file(parts.get(i+1));
            load(a,card.findViewById(R.id.card_photo),model,Math.round(24*density));
            GradientDrawable chip=new GradientDrawable();
            chip.setColor(accent);chip.setCornerRadius(18*density);
            card.findViewById(R.id.card_icon).setBackground(chip);
        }
        ImageView badge=a.findViewById(R.id.theme_badge);
        JSONObject logo=t==null?null:t.optJSONObject("logo");
        badge.setVisibility(logo==null?View.GONE:View.VISIBLE);
        if(logo!=null)Glide.with(a).load(store.file(logo)).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().into(badge);
    }
    private static int color(JSONObject t){
        try{return Color.parseColor(t.optString("accent"));}catch(Exception e){return ACCENT;}
    }

    // ------------------------------------------------------------ المكتبة
    static void open(Activity a){new ThemeGallery(a).show();}
    private final Activity a;
    private final ThemeStore store;
    private final SharedPreferences prefs;
    private final boolean lite;
    private final NatDialog d;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Tiles tiles=new Tiles();
    private final List<JSONObject> items=new ArrayList<>(),shown=new ArrayList<>();
    private String group="all";
    private JSONObject sel;
    private boolean picked,busy;
    private int step;
    private TextView name,note,use,star,status;
    private ImageView hero;
    private LinearLayout tabs;
    private RecyclerView rail;

    private ThemeGallery(Activity a){
        this.a=a;prefs=prefs(a);store=new ThemeStore(a);lite=DisplayPolicy.lite(a);d=new NatDialog(a);
    }
    private String tr(String ar,String en){return Lang.isEnglish(a)?en:ar;}
    private String title(JSONObject t){return t==null?tr("الميزو الأصلي","ALmEz0 Original"):t.optString(Lang.isEnglish(a)?"en":"name");}
    private static String id(JSONObject t){return t==null?"default":t.optString("id");}
    private boolean starred(JSONObject t){return prefs.getBoolean("star."+id(t),false);}
    private boolean current(JSONObject t){return id(t).equals(id(active(a)));}
    private boolean alive(){return d.isShowing()&&!a.isFinishing()&&!a.isDestroyed();}
    private List<JSONObject> missing(JSONObject t){
        List<JSONObject> list=new ArrayList<>();
        if(t!=null)for(JSONObject p:ThemeStore.parts(t,lite))if(!store.present(p))list.add(p);
        return list;
    }
    private String kind(JSONObject t){
        if(current(t))return tr("الحالي","Current");
        if(t!=null)for(String[] tab:TABS)if(tab[0].equals(t.optString("group")))return tr(tab[1],tab[2]);
        return tr("الأصلي","Original");
    }

    private void show(){
        d.setContentView(R.layout.nat_dialog_themes);
        View root=d.findViewById(R.id.lib_hero).getRootView();
        root.setLayoutDirection(Lang.direction(a));
        hero=d.findViewById(R.id.lib_hero);name=d.findViewById(R.id.lib_name);note=d.findViewById(R.id.lib_note);
        use=d.findViewById(R.id.lib_use);star=d.findViewById(R.id.lib_star);status=d.findViewById(R.id.lib_status);
        tabs=d.findViewById(R.id.lib_tabs);rail=d.findViewById(R.id.lib_rail);
        ((TextView)d.findViewById(R.id.lib_title)).setText(tr("ثيمات الميزو","ALmEz0 themes"));
        TextView back=d.findViewById(R.id.lib_back),credits=d.findViewById(R.id.lib_credits);
        back.setText(tr("رجوع","Back"));back.setOnClickListener(v->d.dismiss());
        credits.setText(tr("مصادر الصور","Photo credits"));credits.setOnClickListener(v->credits());
        use.setOnClickListener(v->install());
        star.setOnClickListener(v->{prefs.edit().putBoolean("star."+id(sel),!starred(sel)).apply();info();});
        rail.setLayoutManager(new LinearLayoutManager(a,RecyclerView.HORIZONTAL,false));
        rail.setItemAnimator(null);rail.setAdapter(tiles);
        Window w=d.getWindow();
        d.setOnDismissListener(x->ui.removeCallbacksAndMessages(null));
        d.show();
        w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        try{items.addAll(list(store.catalog(false)));}catch(Exception e){status.setText(tr("تعذّر فتح المكتبة","Library unavailable"));}
        JSONObject now=null;
        for(JSONObject t:items)if(current(t))now=t;
        tabs();render();select(now);use.requestFocus();
        rail.scrollToPosition(Math.max(0,shown.indexOf(now)-1));
        // تحديث هادئ من الموقع: ثيمات جديدة تظهر وحدها، وبلا نت تبقى المحفوظة
        IO.execute(()->{
            try{
                List<JSONObject> fresh=list(store.catalog(true));
                a.runOnUiThread(()->{
                    if(!alive()||busy)return;
                    if(!marks(fresh).equals(marks(items))){
                        items.clear();items.addAll(fresh);
                        boolean inRail=rail.hasFocus();
                        JSONObject keep=null;
                        for(JSONObject t:items)if(id(t).equals(id(sel)))keep=t;
                        render();picked=false;select(keep);
                        if(inRail){ // القائمة انبنت من جديد: نرجّعو التركيز لنفس المصغّرة
                            int at=Math.max(0,shown.indexOf(keep));
                            rail.scrollToPosition(at);
                            rail.post(()->{
                                RecyclerView.ViewHolder h=rail.findViewHolderForAdapterPosition(at);
                                (h==null?use:h.itemView).requestFocus();
                            });
                        }
                    }
                    IO.execute(()->store.clean(items,active(a)));
                });
            }catch(Exception ignored){}
        });
    }
    private static String marks(List<JSONObject> l){
        StringBuilder s=new StringBuilder();
        for(JSONObject t:l)s.append(t.optString("id")).append(t.optJSONObject("thumb").optString("id"));
        return s.toString();
    }
    private static List<JSONObject> list(JSONObject catalog)throws JSONException{
        List<JSONObject> l=new ArrayList<>();
        JSONArray array=catalog.getJSONArray("items");
        for(int i=0;i<array.length();i++){
            JSONObject t=array.getJSONObject(i);
            if(t.optJSONObject("cards")!=null&&t.optJSONObject("thumb")!=null)l.add(t);
        }
        return l;
    }
    private void tabs(){
        float density=a.getResources().getDisplayMetrics().density;
        for(String[] tab:TABS){
            TextView v=new TextView(new ContextThemeWrapper(a,R.style.NatPanelButton),null,0,R.style.NatPanelButton);
            Ui.font(v,R.font.tajawal_extrabold);
            v.setText(tr(tab[1],tab[2]));v.setTag(tab[0]);
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,Math.round(42*density));
            p.setMarginStart(Math.round(10*density));
            tabs.addView(v,p);
            v.setOnClickListener(x->{group=tab[0];render();});
        }
    }
    /** شريط المصغّرات حسب التبويب المفتوح. */
    private void render(){
        shown.clear();
        if(group.equals("all"))shown.add(null);
        for(JSONObject t:items)if(group.equals("all")||group.equals(t.optString("group"))||group.equals("star")&&starred(t))shown.add(t);
        tiles.notifyDataSetChanged();
        for(int i=0;i<tabs.getChildCount();i++){
            TextView v=(TextView)tabs.getChildAt(i);
            boolean on=group.equals(v.getTag());
            v.setBackgroundResource(on?R.drawable.nat_tab_on:R.drawable.nat_tab);
        }
        status.setText(shown.isEmpty()?tr("ما اخترتش ثيمات مفضلة لتوا","No favorites yet"):"");
    }
    private void info(){
        name.setText(title(sel));
        note.setText(sel==null?tr("الخلفية اللي تعرفها، بترتيب جديد","The look you know, with a new layout"):sel.optString(Lang.isEnglish(a)?"noteEn":"note"));
        int size=0;
        for(JSONObject p:missing(sel))size+=p.optInt("size");
        use.setText(current(sel)?tr("هذا ثيمك الحالي","Current theme"):size==0?tr("استعمل الثيم","Use theme"):
                tr("نزّل واستعمل","Download & use")+" · "+(size<1000*1024?(size+1023)/1024+" KB":String.format(Locale.US,"%.1f MB",size/1048576f)));
        star.setVisibility(sel==null?View.GONE:View.VISIBLE);
        star.setText(starred(sel)?tr("★ في المفضلة","★ Favorite"):tr("☆ للمفضلة","☆ Favorite"));
    }
    /** الخلفية الكبيرة: لون ناعم من المصغّرة فوراً، ثم الصورة الواضحة لمّا يثبت الاختيار. */
    private void select(JSONObject t){
        if(busy||picked&&id(t).equals(id(sel)))return;
        picked=true;sel=t;status.setText("");info();
        int mine=++step;
        Glide.with(a).load(thumb(t)).override(24,14).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().into(hero);
        ui.removeCallbacksAndMessages(null);
        ui.postDelayed(()->{
            if(t==null){sharp(DEFAULTS+"bg.webp");return;}
            JSONObject want=ThemeStore.parts(t,lite).get(0),pic=store.present(want)?want:ThemeStore.parts(t,true).get(0);
            IO.execute(()->{
                try{store.download(pic);}catch(Exception e){return;}
                a.runOnUiThread(()->{if(alive()&&mine==step){sharp(store.file(pic));if(!busy)info();}});
            });
        },320);
    }
    private void sharp(Object model){
        if(alive())Glide.with(a).load(model).diskCacheStrategy(DiskCacheStrategy.NONE).format(DecodeFormat.PREFER_RGB_565)
                .placeholder(hero.getDrawable()).centerCrop().dontAnimate().into(hero);
    }
    private Object thumb(JSONObject t){
        if(t==null)return DEFAULTS+"thumb.webp";
        JSONObject p=t.optJSONObject("thumb");
        return store.bundled(p)?"file:///android_asset/thumbs/"+p.optString("id")+".webp":store.file(p);
    }
    private void install(){
        if(busy)return;
        JSONObject t=sel;
        if(current(t)){d.dismiss();return;}
        busy=true;
        use.requestFocus();rail.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS); // الاختيار ثابت وقت التنزيل
        List<JSONObject> left=missing(t);
        IO.execute(()->{
            boolean ok=true;
            try{
                for(int i=0;i<left.size();i++){
                    String text=tr("جارٍ التنزيل ","Downloading ")+(i+1)+" / "+left.size();
                    a.runOnUiThread(()->{if(alive())use.setText(text);});
                    if(!d.isShowing())return;
                    store.download(left.get(i));
                }
            }catch(Exception e){ok=false;}
            boolean done=ok;
            a.runOnUiThread(()->{
                busy=false;rail.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
                if(!alive())return;
                if(!done){info();status.setText(tr("ما نزلش الثيم. شوف النت وعاود. ثيمك الحالي زي ما هو.","Download failed. Check your connection. Your theme is unchanged."));return;}
                try{
                    prefs.edit().putString("active",t==null?null:new JSONObject(t.toString()).put("small",lite).toString()).apply();
                }catch(JSONException ignored){}
                apply(a);d.dismiss();
            });
        });
    }
    private void credits(){
        PlayerPanel p=new PlayerPanel(a,tr("مصادر الصور","Photo credits"));
        p.text(p.content,tr("الصور برخص مفتوحة، وقصّيناها وعدّلنا ألوانها. شعارات الأندية ملك لأصحابها.","Photos are openly licensed, cropped and color graded. Club crests belong to their owners."),16,0xffdfe6ef,false);
        Set<String> seen=new HashSet<>();
        for(JSONObject t:items){
            JSONArray list=t.optJSONArray("credits");
            for(int i=0;list!=null&&i<list.length();i++){
                JSONObject c=list.optJSONObject(i);
                if(!seen.add(c.optString("source")))continue;
                TextView v=p.text(p.content,c.optString("artist")+" · "+c.optString("license")+"\n"+c.optString("source"),13,0xffabc1d9,false);
                android.text.util.Linkify.addLinks(v,android.text.util.Linkify.WEB_URLS);
            }
        }
        p.show();
    }

    private final class Tiles extends RecyclerView.Adapter<Tiles.Tile> {
        final class Tile extends RecyclerView.ViewHolder {
            final ImageView photo;final TextView name,kind;
            Tile(View v){
                super(v);photo=v.findViewById(R.id.tile_photo);name=v.findViewById(R.id.tile_name);kind=v.findViewById(R.id.tile_kind);
                BaseActivity.applyFocusScale(v,1.04f);Fx.noRing(v);
            }
        }
        @NonNull @Override public Tile onCreateViewHolder(@NonNull ViewGroup parent,int type){
            return new Tile(LayoutInflater.from(a).inflate(R.layout.nat_item_theme,parent,false));
        }
        @Override public int getItemCount(){return shown.size();}
        @Override public void onBindViewHolder(@NonNull Tile h,int pos){
            JSONObject t=shown.get(pos);
            h.name.setText(title(t));h.kind.setText(kind(t));
            picture(h.photo,t);
            // الريموت: التنقل يعرض الثيم والضغط يستعمله. اللمس: أول لمسة تعرضه
            h.itemView.setOnFocusChangeListener((v,on)->{if(on&&!v.isInTouchMode())select(t);});
            h.itemView.setOnClickListener(v->{
                if(!v.isInTouchMode()&&id(t).equals(id(sel)))install();else select(t);
            });
        }
        private void picture(ImageView view,JSONObject t){
            view.setTag(id(t));
            JSONObject p=t==null?null:t.optJSONObject("thumb");
            if(p==null||store.bundled(p)||store.present(p)){set(view,t);return;}
            Glide.with(a).clear(view);
            // ثيم أضيف بعد تثبيت هذه النسخة: مصغّرته تنزل من الموقع
            IO.execute(()->{
                try{store.download(p);}catch(Exception e){return;}
                a.runOnUiThread(()->{if(alive()&&id(t).equals(view.getTag()))set(view,t);});
            });
        }
        private void set(ImageView view,JSONObject t){
            Glide.with(a).load(thumb(t)).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate()
                    .transform(new CenterCrop(),new RoundedCorners(Math.round(14*a.getResources().getDisplayMetrics().density))).into(view);
        }
    }
}
