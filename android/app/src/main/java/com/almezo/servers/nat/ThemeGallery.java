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
 * «الميزو العصري» صوره داخل التطبيق (null في هذا الكلاس = العصري). الكلاسيكي هو الافتراضي.
 */
final class ThemeGallery {
    private static final String DEFAULTS="file:///android_asset/public/photo/player/";
    /** «الكلاسيكي»: شكل الميزو قبل 2.2.3 بالضبط (خلفية البوسترات، بطاقات أحمر/أسود/أخضر، أزرار ملوّنة). داخل التطبيق بلا تنزيل */
    static final String CLASSIC_ID="mz-classic";
    private static final String CLASSIC_BG="file:///android_asset/public/photo/player-bg.jpg";
    private static final int[] CLASSIC_CARDS={R.drawable.nat_card_live,R.drawable.nat_card_movies,R.drawable.nat_card_series};
    private static JSONObject classic(){
        try{
            return new JSONObject().put("id",CLASSIC_ID).put("name","الكلاسيكي").put("en","Classic")
                    .put("note","ألوان الميزو الأولى: بطاقات ملوّنة وخلفية البوسترات").put("noteEn","The first ALmEz0 colors: colored cards and the poster background");
        }catch(JSONException e){return null;}
    }
    static boolean isClassic(JSONObject t){return t!=null&&CLASSIC_ID.equals(t.optString("id"));}
    private static final String[] CARDS={"live","movie","series"};
    private static final int ACCENT=0xffc01f3c;
    private static final String[][] TABS={{"all","الكل","All"},{"sport","الأندية","Clubs"},{"movie","الأفلام","Movies"},
            {"series","المسلسلات","Series"},{"design","أماكن","Places"},{"nature","طبيعة","Nature"},{"mine","صوري","My photos"},{"star","المفضلة","Favorites"}};

    // ------------------------------------------------------------ الثيم على الشاشات
    private static SharedPreferences prefs(Activity a){return a.getSharedPreferences("player-themes",0);}
    static final String MODERN_ID="default";
    /**
     * ثيم الزبون. null = «الميزو العصري» (محفوظ باسمه {"id":"default"}). الكلاسيكي هو اللي يظهر لأي واحد ما اختارش
     * حتى شي (طلب المالك 21/12/2026)، ولثيم ناقص منه صورة: هكي يقدر يعاود ينزّله من المكتبة.
     */
    private static JSONObject active(Activity a){
        try{
            String saved=prefs(a).getString("active",null);
            if(saved==null||saved.isEmpty())return classic();
            JSONObject t=new JSONObject(saved);
            if(MODERN_ID.equals(t.optString("id")))return null;
            if(isClassic(t))return classic();
            List<JSONObject> parts=ThemeStore.parts(t,t.optBoolean("small"));
            if(t.optJSONObject("cards")==null||parts.size()<4)return classic();
            ThemeStore store=new ThemeStore(a);
            for(JSONObject p:parts)if(!store.present(p))return classic();
            return t;
        }catch(Exception e){return classic();}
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
        // خصوصية: صورة العميل الشخصية (عيلة مثلاً) ما تبانش في شاشة الدخول، تبان بعد الدخول بس
        if(!dash&&PhotoTheme.mine(t))t=classic();
        boolean classic=isClassic(t);
        paintButtons(a,classic);
        ThemeStore store=new ThemeStore(a);
        List<JSONObject> parts=t==null||classic?null:ThemeStore.parts(t,t.optBoolean("small"));
        // المفتاح فيه كل الصور: تبديل صورة بطاقة وحدة (ثيم من صورة العميل) لازم يعاود الرسم
        StringBuilder sig=new StringBuilder();
        if(parts!=null)for(JSONObject p:parts)sig.append(p.optString("id"),0,Math.min(12,p.optString("id").length()));
        String key=t==null?"default":classic?CLASSIC_ID:t.optString("id")+t.optBoolean("small")+sig;
        // onResume يتكرر مع كل رجوع للشاشة: لا نعيد تحميل نفس الصور
        if(key.equals(photo.getTag(R.id.theme_photo)))return;
        photo.setTag(R.id.theme_photo,key);
        View shade=a.findViewById(R.id.theme_shade);
        shade.setVisibility(dash||t!=null?View.VISIBLE:View.GONE);
        if(dash)shade.setBackgroundResource(classic?R.drawable.nat_player_bg_scrim:R.drawable.nat_home_shade);
        if(classic)load(a,photo,CLASSIC_BG,0);
        else if(t!=null)load(a,photo,store.file(parts.get(0)),0);
        else if(dash)load(a,photo,DEFAULTS+"bg.webp",0);
        else{Glide.with(a).clear(photo);photo.setImageDrawable(null);}
        if(!dash)return;
        float density=a.getResources().getDisplayMetrics().density;
        int accent=t==null?ACCENT:color(t);
        int[] ids={R.id.card_live,R.id.card_movies,R.id.card_series};
        for(int i=0;i<3;i++){
            View card=a.findViewById(ids[i]);
            ImageView pic=card.findViewById(R.id.card_photo),icon=card.findViewById(R.id.card_icon);
            pic.setVisibility(classic?View.GONE:View.VISIBLE);
            card.findViewById(R.id.card_shade).setVisibility(classic?View.GONE:View.VISIBLE);
            if(classic){
                // البطاقة الملوّنة القديمة: التدرّج هو الخلفية، والأيقونة كبيرة بلا مربع
                Glide.with(a).clear(pic);pic.setImageDrawable(null);
                card.setBackgroundResource(CLASSIC_CARDS[i]);
                icon.setBackground(null);
                int pad=Math.round(4*density);icon.setPadding(pad,pad,pad,pad);
                continue;
            }
            card.setBackgroundResource(R.drawable.nat_card_base);
            int pad=Math.round(15*density);icon.setPadding(pad,pad,pad,pad);
            Object model=t==null?DEFAULTS+CARDS[i]+".webp":store.file(parts.get(i+1));
            load(a,pic,model,Math.round(24*density));
            GradientDrawable chip=new GradientDrawable();
            chip.setColor(accent);chip.setCornerRadius(18*density);
            icon.setBackground(chip);
        }
        ImageView badge=a.findViewById(R.id.theme_badge);
        JSONObject logo=t==null?null:t.optJSONObject("logo");
        badge.setVisibility(logo==null?View.GONE:View.VISIBLE);
        if(logo!=null)Glide.with(a).load(store.file(logo)).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().into(badge);
    }
    /**
     * الكلاسيكي بس: كل زر بلونه (هوية الميزو من الأول، طلب المالك 21/12/2026). العصري وباقي الثيمات: أزرار موحّدة
     * غامقة والمختار أبيض. يتنادى من الترويسة في كل شاشة ومن apply لمّا الثيم يتبدّل.
     */
    static void paintButtons(Activity a,boolean colorful){
        android.content.res.ColorStateList onPill=a.getResources().getColorStateList(R.color.nat_on_pill);
        // المتجر (عربة) أبيض، والتنزيلات خذت الأخضر (طلب المالك 2026-12-22)؛ سهم الرجوع يبقى أخضر
        Object[][] nav={{R.id.nav_btn_home,R.drawable.nat_nav_btn_downloads,0xFFFFFFFF},{R.id.nav_btn_accounts,R.drawable.nat_nav_btn_accounts,R.color.nat_nav_accounts},
                {R.id.nav_btn_downloads,R.drawable.nat_nav_btn_home,R.color.nat_nav_home},{R.id.nav_btn_device,R.drawable.nat_nav_btn_device,0xFF8B5CF6},
                {R.id.nav_btn_profile,R.drawable.nat_nav_btn_profile,R.color.nat_nav_profile},{R.id.nav_btn_logout,R.drawable.nat_nav_btn_logout,R.color.nat_nav_logout},
                {R.id.nav_btn_back,R.drawable.nat_nav_btn_home,R.color.nat_nav_home}};
        for(Object[] b:nav){
            View v=a.findViewById((Integer)b[0]);
            if(!(v instanceof ImageView))continue;
            int c=(Integer)b[2];
            v.setBackgroundResource(colorful?(Integer)b[1]:R.drawable.nat_pill);
            androidx.core.widget.ImageViewCompat.setImageTintList((ImageView)v,!colorful?onPill:
                    android.content.res.ColorStateList.valueOf((c>>>24)==0xFF?c:a.getResources().getColor(c)));
        }
        int[][] dash={{R.id.dash_btn_ai,R.drawable.nat_btn_ai},{R.id.dash_btn_notif,R.drawable.nat_btn_notif},{R.id.dash_btn_speed,R.drawable.nat_btn_speed},
                {R.id.dash_btn_feedback,R.drawable.nat_btn_feedback},{R.id.dash_btn_lang,R.drawable.nat_btn_lang}};
        android.content.res.ColorStateList white=android.content.res.ColorStateList.valueOf(Color.WHITE);
        for(int[] b:dash){
            View v=a.findViewById(b[0]);
            if(!(v instanceof ViewGroup))continue;
            v.setBackgroundResource(colorful?b[1]:R.drawable.nat_pill);
            ViewGroup g=(ViewGroup)v;
            for(int i=0;i<g.getChildCount();i++){
                View c=g.getChildAt(i);
                if(c.getId()==R.id.dash_notif_badge||b[0]==R.id.dash_btn_feedback)continue; // العدّاد بلونه، وأيقونة «رأيك يهمنا» ملوّنة من نفسها
                if(c instanceof TextView)((TextView)c).setTextColor(colorful?white:onPill);
                else if(c instanceof ImageView)androidx.core.widget.ImageViewCompat.setImageTintList((ImageView)c,colorful?white:onPill);
            }
        }
    }
    static void paintButtons(Activity a){
        JSONObject t=active(a);
        paintButtons(a,isClassic(t));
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
    private TextView name,note,use,star,status,edit,remove;
    /** ثيمات العميل من صوره، وخانة «ثيم من صورتك» اللي تفتح اختيار صورة جديدة. */
    private final List<JSONObject> mine=new ArrayList<>();
    private final JSONObject addT=pseudo("add-photo");
    private static JSONObject pseudo(String id){try{return new JSONObject().put("id",id);}catch(JSONException e){throw new IllegalStateException(e);}}
    private boolean isAdd(JSONObject t){return t==addT;}
    private boolean confirmDelete;
    /** ثيم من صورة لسه ما اعتمدهوش (معاينة): يتحفظ بـ «استعمل الثيم»، وينمسح لو خرج بلا اعتماد. */
    private JSONObject draft;
    /**
     * المكتبة مفتوحة من شاشة الدخول (مش من الرئيسية): صور العميل الشخصية ما تبانش ولا تتعدّل
     * (أي واحد ماسك الجهاز يقدر يفتحها من هناك). تبان بس بعد الدخول.
     */
    private final boolean priv;
    private void reloadMine(){
        mine.clear();
        if(priv)return;
        if(draft!=null)mine.add(draft);
        mine.addAll(PhotoTheme.list(a));
    }
    private void setDraft(JSONObject t){draft=t;PhotoTheme.draft=t;}
    private ImageView hero;
    private LinearLayout tabs;
    private RecyclerView rail;

    private ThemeGallery(Activity a){
        this.a=a;prefs=prefs(a);store=new ThemeStore(a);lite=DisplayPolicy.lite(a);d=new NatDialog(a);
        priv=!(a instanceof DashboardActivity);
    }
    private String tr(String ar,String en){return Lang.isEnglish(a)?en:ar;}
    private String title(JSONObject t){
        if(isAdd(t))return tr("ثيم من صورتك","Theme from your photo");
        return t==null?tr("الميزو العصري","ALmEz0 Modern"):t.optString(Lang.isEnglish(a)?"en":"name");
    }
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
        if(isAdd(t))return tr("جديد","New");
        if(current(t))return tr("الحالي","Current");
        if(t==null||isClassic(t))return tr("من الميزو","By ALmEz0");
        if(t!=null)for(String[] tab:TABS)if(tab[0].equals(t.optString("group")))return tr(tab[1],tab[2]);
        return tr("من الميزو","By ALmEz0");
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
        edit=d.findViewById(R.id.lib_edit);remove=d.findViewById(R.id.lib_delete);
        edit.setText(tr("غيّر صورة بطاقة","Change a card photo"));edit.setOnClickListener(v->editCard());
        remove.setOnClickListener(v->deleteMine());
        reloadMine();
        star.setOnClickListener(v->{prefs.edit().putBoolean("star."+id(sel),!starred(sel)).apply();info();});
        rail.setLayoutManager(new LinearLayoutManager(a,RecyclerView.HORIZONTAL,false));
        rail.setItemAnimator(null);rail.setAdapter(tiles);
        Window w=d.getWindow();
        d.setOnDismissListener(x->{
            ui.removeCallbacksAndMessages(null);
            JSONObject left=draft; // خرج بلا اعتماد: صور المعاينة تنمسح
            setDraft(null);
            if(left!=null)PhotoTheme.discard(a,left);
        });
        d.show();
        w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        try{items.addAll(list(store.catalog(false)));}catch(Exception e){status.setText(tr("تعذّر فتح المكتبة","Library unavailable"));}
        JSONObject now=isClassic(active(a))?classicT:null; // الكلاسيكي مفعّل: يفتح عليه مش على العصري
        for(JSONObject t:items)if(current(t))now=t;
        for(JSONObject t:mine)if(current(t))now=t; // ثيم من صورة العميل
        if(priv&&PhotoTheme.mine(active(a)))now=classicT; // شاشة الدخول تعرض الكلاسيكي مكانه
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
                        JSONObject keep=isClassic(sel)?classicT:isAdd(sel)?addT:null;
                        for(JSONObject t:items)if(id(t).equals(id(sel)))keep=t;
                        for(JSONObject t:mine)if(id(t).equals(id(sel)))keep=t;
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
                    PhotoTheme.FILES.execute(()->store.clean(items,active(a)));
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
            if(priv&&tab[0].equals("mine"))continue;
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
    /** نسخة وحدة من الكلاسيكي في المعرض: البحث عنه في الشريط (indexOf) يلقاه */
    private final JSONObject classicT=classic();
    private void render(){
        shown.clear();
        boolean canAdd=!priv&&mine.size()<PhotoTheme.MAX;
        if(group.equals("all")){shown.add(classicT);shown.add(null);shown.addAll(mine);if(canAdd)shown.add(addT);}
        else if(group.equals("mine")){shown.addAll(mine);if(canAdd)shown.add(addT);}
        else if(group.equals("star")){
            if(starred(classicT))shown.add(classicT);
            for(JSONObject t:mine)if(starred(t))shown.add(t);
        }
        for(JSONObject t:items)if(group.equals("all")||group.equals(t.optString("group"))||group.equals("star")&&starred(t))shown.add(t);
        tiles.notifyDataSetChanged();
        for(int i=0;i<tabs.getChildCount();i++){
            TextView v=(TextView)tabs.getChildAt(i);
            boolean on=group.equals(v.getTag());
            v.setBackgroundResource(on?R.drawable.nat_tab_on:R.drawable.nat_tab);
        }
        status.setText(shown.isEmpty()?tr("لم تختر ثيمات مفضلة بعد","No favorites yet"):"");
    }
    private void info(){
        name.setText(title(sel));
        boolean own=PhotoTheme.mine(sel);
        edit.setVisibility(own?View.VISIBLE:View.GONE);remove.setVisibility(own?View.VISIBLE:View.GONE);
        remove.setText(confirmDelete?tr("اضغط مرة ثانية للحذف","Press again to delete"):tr("احذف","Delete"));
        if(isAdd(sel)){
            note.setText(tr("اختر صورة من جهازك (نادٍ، عائلة، منظر…) وسنصنع منها الخلفية والبطاقات والألوان. تبقى الصورة في جهازك فقط.",
                    "Pick a photo from your device (a club, family, a view…). We build the background, cards and colors from it. It stays on this device only."));
            use.setText(tr("اختر صورة","Pick a photo"));
            star.setVisibility(View.GONE);
            return;
        }
        note.setText(sel==null?tr("صور حقيقية وشكل عصري","Real photos with a modern look"):sel.optString(Lang.isEnglish(a)?"noteEn":"note"));
        int size=0;
        for(JSONObject p:missing(sel))size+=p.optInt("size");
        use.setText(current(sel)?tr("هذا ثيمك الحالي","Current theme"):size==0?tr("استعمل الثيم","Use theme"):
                tr("نزّل واستعمل","Download & use")+" · "+(size<1000*1024?(size+1023)/1024+" KB":String.format(Locale.US,"%.1f MB",size/1048576f)));
        star.setVisibility(sel==null?View.GONE:View.VISIBLE);
        if(isClassic(sel)&&size==0&&!current(sel))use.setText(tr("استعمل الثيم","Use theme"));
        star.setText(starred(sel)?tr("★ في المفضلة","★ Favorite"):tr("☆ للمفضلة","☆ Favorite"));
    }
    /** الخلفية الكبيرة: لون ناعم من المصغّرة فوراً، ثم الصورة الواضحة لمّا يثبت الاختيار. */
    private void select(JSONObject t){
        if(busy||picked&&id(t).equals(id(sel)))return;
        if(sel!=t)confirmDelete=false;
        picked=true;sel=t;status.setText("");info();
        int ticket=++step;
        Glide.with(a).load(thumb(t)).override(24,14).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate().into(hero);
        ui.removeCallbacksAndMessages(null);
        ui.postDelayed(()->{
            if(t==null){sharp(DEFAULTS+"bg.webp");return;}
            if(isClassic(t)){sharp(CLASSIC_BG);return;}
            if(isAdd(t)){sharp(DEFAULTS+"bg.webp");return;}
            JSONObject want=ThemeStore.parts(t,lite).get(0),pic=store.present(want)?want:ThemeStore.parts(t,true).get(0);
            IO.execute(()->{
                try{store.download(pic);}catch(Exception e){return;}
                a.runOnUiThread(()->{if(alive()&&ticket==step){sharp(store.file(pic));if(!busy)info();}});
            });
        },320);
    }
    private void sharp(Object model){
        if(alive())Glide.with(a).load(model).diskCacheStrategy(DiskCacheStrategy.NONE).format(DecodeFormat.PREFER_RGB_565)
                .placeholder(hero.getDrawable()).centerCrop().dontAnimate().into(hero);
    }
    private Object thumb(JSONObject t){
        if(t==null)return DEFAULTS+"thumb.webp";
        if(isClassic(t))return DEFAULTS+"classic.webp";
        if(isAdd(t))return R.drawable.nat_theme_add;
        JSONObject p=t.optJSONObject("thumb");
        return store.bundled(p)?"file:///android_asset/thumbs/"+p.optString("id")+".webp":store.file(p);
    }
    private void install(){
        if(busy)return;
        if(isAdd(sel)){pickNew();return;}
        JSONObject t=sel;
        if(draft!=null&&t==draft){ // المعاينة عجبته: تولّي ثيم محفوظ من ثيماته
            PhotoTheme.commit(a,draft);
            setDraft(null);
        }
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
                if(!done){info();status.setText(tr("لم يُنزَّل الثيم. تحقق من الإنترنت وأعد المحاولة. ثيمك الحالي كما هو.","Download failed. Check your connection. Your theme is unchanged."));return;}
                try{
                    prefs.edit().putString("active",t==null?new JSONObject().put("id",MODERN_ID).toString():new JSONObject(t.toString()).put("small",lite).toString()).apply();
                }catch(JSONException ignored){}
                apply(a);d.dismiss();
            });
        });
    }
    // ------------------------------------------------------------ ثيم من صورة العميل
    private void pickNew(){
        if(!PhotoPick.available(a)){
            status.setText(tr("لا يوجد في جهازك برنامج لاختيار الصور. جرّب من الهاتف أو الكمبيوتر.","No photo picker on this device. Try from a phone or PC."));
            return;
        }
        PhotoPick.open(a,uri->{
            if(uri==null)return;
            if(!alive()){deletePick(uri);return;} // المكتبة تسكّرت: نسخة الصورة ما تقعدش
            busy=true;status.setText(tr("جاري تجهيز الثيم من صورتك…","Building your theme…"));
            PhotoTheme.FILES.execute(()->{
                JSONObject made=null;String err=null;
                try{made=PhotoTheme.create(a,uri);}
                catch(IllegalStateException e){err=tr("لديك 3 ثيمات من صورك. احذف واحدًا لتضيف غيره.","You already have 3 photo themes. Delete one first.");}
                catch(Throwable e){err=tr("تعذّرت قراءة هذه الصورة. جرّب صورة أخرى.","Couldn't read this photo. Try another one.");}
                finally{deletePick(uri);}
                JSONObject t=made;String msg=err;
                a.runOnUiThread(()->{
                    busy=false;
                    if(!alive()){PhotoTheme.discard(a,t);return;} // المكتبة تسكّرت وهو يتبني: صوره تنمسح
                    if(t==null){status.setText(msg);return;}
                    JSONObject old=draft;
                    setDraft(t);
                    if(old!=null)PhotoTheme.discard(a,old); // معاينة قبلها ما اعتمدهاش
                    reloadMine();
                    picked=false;render();select(firstMine(t));
                    status.setText(tr("جاهز! هذه معاينة ثيمك. اضغط «استعمل الثيم» إن أعجبك.","Ready! This is a preview. Press «Use theme» if you like it."));
                    int at=shown.indexOf(sel);if(at>=0)rail.scrollToPosition(at);
                    use.requestFocus();
                });
            });
        });
    }
    /** نسخة الصورة المختارة (ذاكرة التطبيق المؤقتة) تنمسح بعد ما نبنيو منها، نجح ولا لا. */
    private static void deletePick(android.net.Uri uri){
        try{
            //noinspection ResultOfMethodCallIgnored
            if("file".equals(uri.getScheme())&&uri.getPath()!=null)new java.io.File(uri.getPath()).delete();
        }catch(Exception ignored){}
    }
    private JSONObject firstMine(JSONObject t){
        for(JSONObject x:mine)if(x.optString("id").equals(t.optString("id")))return x;
        return t;
    }
    private void editCard(){
        JSONObject t=sel;
        if(!PhotoTheme.mine(t)||busy)return;
        if(!PhotoPick.available(a)){
            status.setText(tr("لا يوجد في جهازك برنامج لاختيار الصور.","No photo picker on this device."));return;
        }
        PlayerPanel p=new PlayerPanel(a,tr("أي بطاقة تريد تغيير صورتها؟","Which card photo?"));
        String[][] cards={{"البث المباشر","Live TV"},{"الأفلام","Movies"},{"المسلسلات","Series"}};
        for(int i=0;i<3;i++){
            int card=i;
            p.item(p.content,tr(cards[i][0],cards[i][1]),()->{p.dismiss();replace(t,card);});
        }
        p.show();
    }
    private void replace(JSONObject t,int card){
        PhotoPick.open(a,uri->{
            if(uri==null)return;
            if(!alive()){deletePick(uri);return;} // المكتبة تسكّرت: نسخة الصورة ما تقعدش
            boolean wasCurrent=current(t); // قبل التبديل: بعده صورة البطاقة القديمة تنمسح
            busy=true;status.setText(tr("جاري تبديل الصورة…","Changing the photo…"));
            PhotoTheme.FILES.execute(()->{
                JSONObject next=null;
                try{next=PhotoTheme.replaceCard(a,t,card,uri,wasCurrent);}catch(Throwable ignored){}
                finally{deletePick(uri);}
                JSONObject n=next;
                a.runOnUiThread(()->{
                    busy=false;
                    // المكتبة تسكّرت وهو يبدّل: لو كانت مسودّة صورها الجديدة تنمسح (المحفوظ صوره محمية)
                    if(!alive()){PhotoTheme.discard(a,n);return;}
                    if(n==null){status.setText(tr("تعذّرت قراءة هذه الصورة. جرّب صورة أخرى.","Couldn't read this photo. Try another one."));return;}
                    if(draft!=null&&draft.optString("id").equals(t.optString("id")))setDraft(n);
                    reloadMine();
                    if(wasCurrent)apply(a); // الثيم مستعمل (اتحفظ في replaceCard): الشاشة الرئيسية تتبدّل معاه
                    picked=false;render();select(firstMine(n));
                    status.setText(tr("تم تغيير الصورة.","Photo changed."));
                });
            });
        });
    }
    private void deleteMine(){
        JSONObject t=sel;
        if(!PhotoTheme.mine(t)||busy)return;
        if(!confirmDelete){confirmDelete=true;info();return;}
        confirmDelete=false;
        boolean wasCurrent=current(t);
        // يرجع للكلاسيكي قبل الحذف: صور الثيم المستعمل ما تنمسحش وهو لسا مستعمل
        if(wasCurrent)prefs.edit().remove("active").apply(); // في الذاكرة فوراً، وخيط الملفات يقراها بعده
        if(draft!=null&&draft.optString("id").equals(t.optString("id"))){setDraft(null);PhotoTheme.discard(a,t);}
        else PhotoTheme.delete(a,t);
        prefs.edit().remove("star."+id(t)).apply();
        if(wasCurrent)apply(a);
        reloadMine();
        picked=false;render();select(classicT);
        status.setText(tr("حُذف الثيم وصوره من جهازك.","Theme and its photos deleted from this device."));
    }

    private void credits(){
        PlayerPanel p=new PlayerPanel(a,tr("مصادر الصور","Photo credits"));
        p.text(p.content,tr("الصور برخص مفتوحة، وقد قصصناها وعدّلنا ألوانها. شعارات الأندية ملك لأصحابها.","Photos are openly licensed, cropped and color graded. Club crests belong to their owners."),16,0xffdfe6ef,false);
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
            JSONObject p=t==null||isAdd(t)?null:t.optJSONObject("thumb");
            if(p==null||PhotoTheme.mine(t)||store.bundled(p)||store.present(p)){set(view,t);return;}
            Glide.with(a).clear(view);
            // ثيم أضيف بعد تثبيت هذه النسخة: مصغّرته تنزل من الموقع
            IO.execute(()->{
                try{store.download(p);}catch(Exception e){return;}
                a.runOnUiThread(()->{if(alive()&&id(t).equals(view.getTag()))set(view,t);});
            });
        }
        private void set(ImageView view,JSONObject t){
            if(isAdd(t)){Glide.with(a).clear(view);view.setImageResource(R.drawable.nat_theme_add);return;} // رسمة «+» بزواياها
            Glide.with(a).load(thumb(t)).diskCacheStrategy(DiskCacheStrategy.NONE).dontAnimate()
                    .transform(new CenterCrop(),new RoundedCorners(Math.round(14*a.getResources().getDisplayMetrics().density))).into(view);
        }
    }
}
