package com.almezo.servers.nat;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import com.almezo.servers.R;
import org.json.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.function.Consumer;
import java.util.zip.GZIPInputStream;
import static com.almezo.servers.nat.PlayerPanel.*;

/**
 * الساعة والطقس في الشريط العلوي، ولوحة الطقس ومواقيت الصلاة.
 * المدينة: موقع الجهاز أولاً (شبكة/واي فاي، يشتغل في الشاشات والبوكسات والتلفونات)، وإلا عنوان الإنترنت.
 * عنوان النت في ليبيا يطلع طرابلس لأغلب المدن (الزاوية مثلاً)، فلمّا يتسمح بالموقع، المدينة التقريبية تتبدل وحدها.
 * اللي يختارها الزبون بيده ما نلمسوهاش. الساعة 12 ساعة والحرارة مئوية دائماً (طلب المالك 21/12/2026).
 */
final class WeatherPanel {
    private final Activity a;
    private final TextView clock,half,date,degree,place,prayerName,prayerLeft;
    private final View prayer;
    private final ImageView sky;
    private final View summary;
    private final SharedPreferences prefs;
    private final boolean en;
    private final SharedPreferences.OnSharedPreferenceChangeListener listener=(p,k)->render();
    private static final Set<String> pending=Collections.synchronizedSet(new HashSet<>());
    private static volatile boolean finding;
    private static volatile long nextTry;
    // الزبون اللي طلب التحديد بيده ينتظر النتيجة، ومدينته وقت الطلب
    private static Consumer<Boolean> waiting;
    private static String asked;
    private static final String MET="https://api.met.no/weatherapi/locationforecast/2.0/compact";
    private boolean running;
    private int request;
    private NatDialog panel;

    WeatherPanel(Activity a){
        this.a=a;
        clock=a.findViewById(R.id.nav_clock);half=a.findViewById(R.id.nav_half);date=a.findViewById(R.id.nav_date);
        summary=a.findViewById(R.id.nav_weather);sky=a.findViewById(R.id.nav_sky);
        degree=a.findViewById(R.id.nav_degree);place=a.findViewById(R.id.nav_place);
        prayer=a.findViewById(R.id.nav_prayer);prayerName=a.findViewById(R.id.nav_prayer_name);prayerLeft=a.findViewById(R.id.nav_prayer_left);
        prefs=a.getSharedPreferences("player-weather",0);en=Lang.isEnglish(a);
    }
    void start(){running=true;prefs.registerOnSharedPreferenceChangeListener(listener);}
    void stop(){running=false;prefs.unregisterOnSharedPreferenceChangeListener(listener);}
    private String t(String ar,String other){return en?other:ar;}
    /** إعدادات 24 ساعة / فهرنهايت / توقيت المدينة / إخفاء الطقس انشالت: القيم القديمة المحفوظة ما عادش تأثر */
    private boolean on(String key){return false;}
    private static volatile boolean deviceTried;
    static final int LOCATION_REQUEST=7301;
    /** مرة وحدة من الشاشة الرئيسية: نطلبو إذن الموقع (المدينة الصحيحة للطقس والأذان) */
    static void askOnce(Activity a){
        if(android.os.Build.VERSION.SDK_INT<23||allowed(a))return;
        SharedPreferences p=a.getSharedPreferences("player-weather",0);
        if(p.getBoolean("locAsked",false))return;
        p.edit().putBoolean("locAsked",true).apply();
        try{a.requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION_REQUEST);}catch(Throwable ignored){}
    }
    /** الزبون سمح بالموقع: المدينة التقريبية تتبدل بمكانه الحقيقي */
    static void granted(android.content.Context c){
        deviceTried=false;
        c.getSharedPreferences("player-weather",0).edit().putLong("locAt",System.currentTimeMillis()).apply();
    }
    private JSONObject get(String key){
        try{return new JSONObject(prefs.getString(key,""));}catch(Exception e){return null;}
    }
    private Locale locale(){return new Locale(en?"en":"ar");}
    private String town(JSONObject c){return !en&&!c.optString("ar").isEmpty()?c.optString("ar"):c.optString("en");}
    private String city(JSONObject c){
        String country=c.optString("country");
        if(country.length()==2)country=new Locale("",country).getDisplayCountry(locale());
        // علامة اتجاه: اسم مدينة لاتيني وبعده الدولة بالعربي ما ينقلبش ترتيبهم
        return t("\u200F","")+town(c)+(country.isEmpty()?"":t("، ",", ")+country);
    }
    private String format(long ms,String pattern,Locale l){
        SimpleDateFormat fmt=new SimpleDateFormat(pattern,l);
        JSONObject c=get("city");
        if(on("cityTime")&&c!=null&&!c.optString("zone").isEmpty())fmt.setTimeZone(TimeZone.getTimeZone(c.optString("zone")));
        return fmt.format(new Date(ms));
    }
    private String halfDay(long ms){return on("h24")?"":Integer.parseInt(format(ms,"H",Locale.US))<12?t("صباحاً","AM"):t("مساءً","PM");}
    private String time(long ms){return (format(ms,on("h24")?"HH:mm":"hh:mm",Locale.US)+" "+halfDay(ms)).trim();}
    /** وقت صلاة بساعة المدينة نفسها (مدينة في منطقة زمنية غير الجهاز تطلع مواقيتها كيف أهلها يشوفوها) */
    private String prayerTime(long ms,JSONObject c){
        SimpleDateFormat f=new SimpleDateFormat("hh:mm",Locale.US),h=new SimpleDateFormat("H",Locale.US);
        TimeZone z=PrayerCalc.zone(c.optString("zone"));f.setTimeZone(z);h.setTimeZone(z);
        Date d=new Date(ms);
        return f.format(d)+" "+(Integer.parseInt(h.format(d))<12?t("صباحاً","AM"):t("مساءً","PM"));
    }
    /** «الأحد، 20 ديسمبر» بأرقام 0-9 على كل الأجهزة (بعض الأجهزة تكتب أرقاماً هندية بالعربي). */
    private String day(long ms){
        return format(ms,"EEEE",locale())+t("، "," ")+format(ms,"d",Locale.US)+" "+format(ms,"MMMM",locale());
    }
    private String temp(double n){return Math.round(on("f")?n*1.8+32:n)+"°";}
    /** رمز خدمة الطقس ← رسمة ووصف (نفس قائمة برنامج الكمبيوتر). */
    private Object[] sky(String code){
        boolean night=code.contains("night");
        if(code.contains("thunder"))return new Object[]{R.drawable.mz_w_thunder,t("رعد ومطر","Thunderstorm")};
        if(code.contains("snow")||code.contains("sleet"))return new Object[]{R.drawable.mz_w_snow,t("ثلج","Snow")};
        if(code.contains("heavyrain"))return new Object[]{R.drawable.mz_w_rain,t("مطر قوي","Heavy rain")};
        if(code.contains("lightrain"))return new Object[]{R.drawable.mz_w_rain,t("مطر خفيف","Light rain")};
        if(code.contains("rain"))return new Object[]{R.drawable.mz_w_rain,t("مطر","Rain")};
        if(code.contains("fog"))return new Object[]{R.drawable.mz_w_fog,t("ضباب","Fog")};
        if(code.startsWith("cloudy"))return new Object[]{R.drawable.mz_w_cloud,t("غائم","Cloudy")};
        int mixed=night?R.drawable.mz_w_partnight:R.drawable.mz_w_part;
        if(code.contains("partly"))return new Object[]{mixed,t("غائم جزئياً","Partly cloudy")};
        if(code.contains("fair"))return new Object[]{mixed,t("سحب خفيفة","Mostly clear")};
        if(code.contains("clear"))return night?new Object[]{R.drawable.mz_w_moon,t("سماء صافية","Clear")}:new Object[]{R.drawable.mz_w_sun,t("مشمس","Sunny")};
        return new Object[]{R.drawable.mz_w_cloud,""};
    }
    private String key(JSONObject c){return c==null?"":c.optString("lat")+","+c.optString("lon")+"|"+c.optString("zone");}
    private JSONObject recent(JSONObject c){
        JSONObject w=get("forecast");
        if(c==null||w==null||!key(c).equals(w.optString("key"))||System.currentTimeMillis()-w.optLong("time")>21600000)return null;
        // النسخة التجريبية السابقة ما كانتش تحفظ رمز كل يوم: نعاودو التنزيل
        JSONArray days=w.optJSONArray("days");
        return days!=null&&days.length()>0&&days.optJSONArray(0).length()==4?w:null;
    }

    // ------------------------------------------------------------ الشريط العلوي
    void render(){
        if(!running)return;
        JSONObject c=get("city"),w=recent(c);
        long now=System.currentTimeMillis();
        clock.setText(format(now,on("h24")?"HH:mm":"hh:mm",Locale.US));
        half.setText(halfDay(now));half.setVisibility(on("h24")?View.GONE:View.VISIBLE);
        date.setText(day(now));
        summary.setVisibility(on("hide")?View.GONE:View.VISIBLE);
        sky.setImageResource((int)sky(w==null?"partlycloudy_day":w.optString("icon"))[0]);
        degree.setVisibility(w==null?View.GONE:View.VISIBLE);
        if(w!=null)degree.setText(temp(w.optDouble("temp")));
        place.setText(c!=null?town(c):finding?t("جارٍ تحديد مدينتك…","Finding your city…"):t("اختر مدينتك","Choose your city"));
        nextPrayer(c,now);
        if(panel!=null&&panel.isShowing())prayers(panel,c); // اللوحة مفتوحة: العدّاد والصلاة المميزة يتحدثو كل دقيقة
        if(on("hide")&&panel==null)return;
        if(c==null){detect(null);return;}
        // مدينة من عنوان النت (تقريبية) والجهاز يسمح بالموقع: نجرّبو الموقع الحقيقي مرة
        if(c.optBoolean("approx")&&!deviceTried&&allowed(a)){deviceTried=true;detect(null,true);}
        if((w==null||now>w.optLong("until"))&&now>prefs.getLong("retry",0)){
            String id=key(c);
            if(pending.add(id))IO.execute(()->{
                JSONObject result=null;
                try{result=forecast(c,id);}catch(Exception ignored){}
                JSONObject data=result;
                a.runOnUiThread(()->{
                    pending.remove(id);
                    if(!id.equals(key(get("city"))))return;
                    if(data!=null)prefs.edit().putString("forecast",data.toString()).remove("retry").apply();
                    else prefs.edit().putLong("retry",System.currentTimeMillis()+300000).apply();
                    if(panel!=null&&panel.isShowing())fill();
                });
            });
        }
    }
    /** done = null في التحديد التلقائي؛ أو يُستدعى بالنتيجة لمّا يطلبه الزبون بنفسه. */
    private void detect(Consumer<Boolean> done){detect(done,false);}
    private void detect(Consumer<Boolean> done,boolean upgrade){
        if(done!=null){waiting=done;asked=prefs.getString("city","");} // لو فيه تحديد شغال، ننتظر نتيجته بدل ما نقولو فشل
        if(finding||done==null&&!upgrade&&System.currentTimeMillis()<nextTry)return;
        finding=true;
        if(done==null)place.setText(t("جارٍ تحديد مدينتك…","Finding your city…"));
        IO.execute(()->{
            JSONObject found=null;
            try{found=upgrade?device():locate();}catch(Exception e){if(!upgrade)nextTry=System.currentTimeMillis()+900000;}
            JSONObject c=found;
            a.runOnUiThread(()->{
                finding=false;
                Consumer<Boolean> answer=waiting;waiting=null;
                // مدينة اختارها الزبون بيده أثناء الانتظار ما نبدلوهاش
                JSONObject now=get("city");
                boolean better=c!=null&&c.optBoolean("device")&&now!=null&&now.optBoolean("approx"); // موقع الجهاز يبدّل تخمين النت بس
                if(c!=null&&(now==null||better||answer!=null&&prefs.getString("city","").equals(asked)))save(c);else render();
                if(answer!=null)answer.accept(c!=null);
                else if(panel!=null&&panel.isShowing())fill();
            });
        });
    }
    /** optString يرجّع كلمة "null" لو القيمة فاضية في الرد. */
    private static String value(JSONObject o,String k){return o.isNull(k)?"":o.optString(k);}
    /** فيه إذن بالموقع (أندرويد 6+ يطلبه مرة من الشاشة الرئيسية) */
    static boolean allowed(android.content.Context c){
        return android.os.Build.VERSION.SDK_INT<23||c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)==android.content.pm.PackageManager.PERMISSION_GRANTED
                ||c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    private JSONObject locate()throws Exception{
        try{JSONObject c=device();if(c!=null)return c;}catch(Exception ignored){}
        return network();
    }
    /** موقع الجهاز: آخر موقع معروف (أقل من 3 ساعات)، وإلا طلب واحد ننتظروه 15 ثانية. null = ما فيش إذن أو ما فيش خدمة موقع */
    @SuppressWarnings("MissingPermission")
    private JSONObject device()throws Exception{
        if(!allowed(a))return null;
        android.location.LocationManager lm=(android.location.LocationManager)a.getSystemService(android.content.Context.LOCATION_SERVICE);
        if(lm==null)return null;
        List<String> providers=lm.getProviders(true);
        android.location.Location best=null;
        for(String p:providers){
            try{
                android.location.Location l=lm.getLastKnownLocation(p);
                if(l!=null&&System.currentTimeMillis()-l.getTime()<3*3600_000L&&(best==null||l.getAccuracy()<best.getAccuracy()))best=l;
            }catch(Exception ignored){}
        }
        if(best==null){
            String p=providers.contains(android.location.LocationManager.NETWORK_PROVIDER)?android.location.LocationManager.NETWORK_PROVIDER
                    :providers.contains("fused")?"fused" // بعض الأجهزة ما فيهاش غير موفّر جوجل المدمج
                    :providers.contains(android.location.LocationManager.GPS_PROVIDER)?android.location.LocationManager.GPS_PROVIDER:null;
            if(p==null)return null;
            android.os.HandlerThread th=new android.os.HandlerThread("mz-locate");th.start();
            java.util.concurrent.CountDownLatch done=new java.util.concurrent.CountDownLatch(1);
            android.location.Location[] got={null};
            android.location.LocationListener l=new android.location.LocationListener(){
                @Override public void onLocationChanged(android.location.Location x){got[0]=x;done.countDown();}
                @Override public void onStatusChanged(String s,int i,android.os.Bundle b){}
                @Override public void onProviderEnabled(String s){}
                @Override public void onProviderDisabled(String s){done.countDown();}
            };
            try{
                lm.requestSingleUpdate(p,l,th.getLooper());
                done.await(15,java.util.concurrent.TimeUnit.SECONDS);
            }finally{lm.removeUpdates(l);th.quitSafely();}
            best=got[0];
        }
        if(best==null)return null;
        return nearest(best.getLatitude(),best.getLongitude(),3);
    }
    /** أقرب مدينة في قائمتنا (أسماء عربي/إنجليزي ومنطقة الوقت)، بإحداثيات الجهاز نفسها: المواقيت لمكانك بالضبط */
    private JSONObject nearest(double lat,double lon,double max)throws Exception{
        if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))return null;
        // max: موقع الجهاز 3 درجات (مواقع بعيدة في الصحراء، حقل السرير مثلاً، تاخذ اسم أقرب مدينة والمواقيت بإحداثياتها هي)،
        // ورمز الدولة من عنوان النت 1.5 بس (نفس الكمبيوتر: قرب الحدود ما ناخذوش دولة الجيران)
        double best=max;String[] row=null;
        try(BufferedReader reader=cities()){
            String line;
            while((line=reader.readLine())!=null){
                String[] r=line.split("\t");
                double far=Math.hypot(Double.parseDouble(r[4])-lat,(Double.parseDouble(r[5])-lon)*Math.cos(Math.toRadians(lat)));
                if(far<best){best=far;row=r;}
            }
        }
        if(row==null)return null;
        return new JSONObject().put("en",row[0]).put("ar",row[1]).put("country",row[2]).put("zone",row[3]).put("device",true)
                .put("lat",Math.round(lat*100)/100d).put("lon",Math.round(lon*100)/100d);
    }
    private JSONObject network()throws Exception{
        JSONObject data=json(fetch("https://api.ipapi.is/",64000,null));
        JSONObject raw=data.has("location")?data.getJSONObject("location"):data;
        double lat=raw.getDouble(raw.has("latitude")?"latitude":"lat"),lon=raw.getDouble(raw.has("longitude")?"longitude":"lon");
        String name=value(raw,"city"),country=value(raw,"country_code");
        if(country.isEmpty())country=value(raw,"country");
        if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180)||name.isEmpty()||country.isEmpty())throw new IOException();
        // الرد المجاني الجديد يعطي اسم الدولة («Libya») مش رمزها: الرمز من أقرب مدينة في قائمتنا
        // (طريقة حساب المواقيت تختار حسب الرمز: LY = الهيئة المصرية)
        if(!country.matches("[A-Z]{2}")){JSONObject n=nearest(lat,lon,1.5);if(n!=null)country=n.optString("country",country);}
        JSONObject c=new JSONObject().put("en",name).put("country",country).put("zone",value(raw,"timezone")).put("approx",true)
                .put("lat",Math.round(lat*100)/100d).put("lon",Math.round(lon*100)/100d);
        // الخدمة تعطي الاسم بالإنجليزية: الاسم العربي من أقرب مدينة في قائمتنا المحلية
        double best=.5;
        try(BufferedReader reader=cities()){
            String line;
            while((line=reader.readLine())!=null){
                String[] r=line.split("\t");
                if(!r[2].equals(country)||r[1].isEmpty())continue;
                double far=Math.hypot(Double.parseDouble(r[4])-lat,(Double.parseDouble(r[5])-lon)*Math.cos(Math.toRadians(lat)))
                        +(norm(r[0]).equals(norm(name))?0:.1);
                if(far<best){best=far;c.put("ar",r[1]);if(c.optString("zone").isEmpty())c.put("zone",r[3]);}
            }
        }
        return c;
    }
    private static JSONObject forecast(JSONObject c,String id)throws Exception{
        long[] expiry={0};
        double lat=c.getDouble("lat"),lon=c.getDouble("lon");
        if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))throw new IOException();
        String url=MET+String.format(Locale.US,"?lat=%.2f&lon=%.2f",lat,lon);
        JSONArray rows=json(fetch(url,512000,expiry)).getJSONObject("properties").getJSONArray("timeseries");
        SimpleDateFormat utc=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'",Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        SimpleDateFormat day=new SimpleDateFormat("yyyy-MM-dd",Locale.US),hour=new SimpleDateFormat("H",Locale.US);
        if(!c.optString("zone").isEmpty()){
            TimeZone zone=TimeZone.getTimeZone(c.optString("zone"));
            day.setTimeZone(zone);hour.setTimeZone(zone);
        }
        long now=System.currentTimeMillis(),diff=Long.MAX_VALUE;
        String today=day.format(new Date(now));
        Map<String,Object[]> days=new LinkedHashMap<>(); // اليوم ← {أقل، أعلى، البعد عن الظهر، الرمز}
        JSONObject result=new JSONObject();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i),data=row.getJSONObject("data");
            Date stamp=utc.parse(row.getString("time"));
            String d=day.format(stamp);
            JSONObject details=data.getJSONObject("instant").getJSONObject("details");
            double temp=details.getDouble("air_temperature");
            if(d.compareTo(today)>=0){
                Object[] v=days.get(d);
                if(v==null){
                    if(days.size()>=5)break;
                    days.put(d,v=new Object[]{temp,temp,99,""});
                }
                v[0]=Math.min((double)v[0],temp);v[1]=Math.max((double)v[1],temp);
                int noon=Math.abs(Integer.parseInt(hour.format(stamp))-12);
                String icon=icon(data,"next_6_hours","next_1_hours","next_12_hours");
                if(!icon.isEmpty()&&noon<(int)v[2]){v[2]=noon;v[3]=icon;}
            }
            long distance=Math.abs(stamp.getTime()-now);
            if(distance<diff){
                diff=distance;
                result.put("temp",temp).put("humidity",details.getDouble("relative_humidity")).put("wind",details.getDouble("wind_speed"));
                result.put("icon",icon(data,"next_1_hours","next_6_hours"));
            }
        }
        if(diff>10800000||days.isEmpty())throw new IOException();
        JSONArray list=new JSONArray();
        for(Map.Entry<String,Object[]> e:days.entrySet())
            list.put(new JSONArray().put(e.getKey()).put(e.getValue()[0]).put(e.getValue()[1]).put(e.getValue()[3]));
        return result.put("days",list).put("time",now).put("key",id).put("until",Math.max(now+1800000,expiry[0]));
    }
    private static String icon(JSONObject data,String... spans){
        for(String s:spans){
            JSONObject o=data.optJSONObject(s),sum=o==null?null:o.optJSONObject("summary");
            if(sum!=null&&!sum.optString("symbol_code").isEmpty())return sum.optString("symbol_code");
        }
        return "";
    }
    private void save(JSONObject c){
        ++request;
        prefs.edit().putString("city",c.toString()).remove("forecast").remove("retry").putBoolean("hide",false).apply();
        render();
    }

    // ------------------------------------------------------------ لوحة الطقس
    private int dp(float v){return Math.round(v*a.getResources().getDisplayMetrics().density);}
    void show(){
        if(panel!=null)panel.dismiss();
        NatDialog d=new NatDialog(a);
        d.setContentView(R.layout.nat_dialog_weather);
        panel=d;
        d.setOnDismissListener(x->{if(panel==d)panel=null;});
        d.findViewById(R.id.wx_root).setLayoutDirection(Lang.direction(a));
        ((TextView)d.findViewById(R.id.wx_title)).setText(t("الطقس","Weather"));
        TextView back=d.findViewById(R.id.wx_back);
        back.setText(t("رجوع","Back"));back.setOnClickListener(v->d.dismiss());
        d.show();
        d.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        prefs.edit().remove("retry").apply(); // فتح اللوحة محاولة جديدة ولو فشل التحديث قبل قليل
        render();fill();
        ((ViewGroup)d.findViewById(R.id.wx_buttons)).getChildAt(0).requestFocus();
    }
    private void option(LinearLayout row,String label,Runnable run){
        TextView v=new TextView(new ContextThemeWrapper(a,R.style.NatPanelButton),null,0,R.style.NatPanelButton);
        Ui.font(v,R.font.tajawal_extrabold);
        v.setText(label);v.setOnClickListener(x->run.run());
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,dp(46));
        p.setMarginStart(dp(12));row.addView(v,p);
    }
    private void fill(){
        NatDialog d=panel;
        JSONObject c=get("city"),w=recent(c);
        String code=w==null?"":w.optString("icon");
        d.findViewById(R.id.wx_root).setBackgroundResource(code.contains("night")?R.drawable.nat_sky_night:R.drawable.nat_sky_day);
        ((TextView)d.findViewById(R.id.wx_city)).setText(c==null?t("أين تسكن؟","Where are you?"):city(c));
        ((TextView)d.findViewById(R.id.wx_text)).setText(w!=null?(String)sky(code)[1]:c==null?t("اختر مدينتك ليظهر لك الطقس","Choose your city to see the weather"):
                pending.contains(key(c))?t("جارٍ تحديث الطقس…","Updating…"):t("الطقس غير متاح الآن، سنعيد المحاولة بعد قليل","Weather unavailable, retrying soon"));
        d.findViewById(R.id.wx_now).setVisibility(w==null?View.GONE:View.VISIBLE);
        LinearLayout days=d.findViewById(R.id.wx_days);
        days.setVisibility(w==null?View.INVISIBLE:View.VISIBLE);
        if(w!=null)forecast(d,days,w);
        LinearLayout row=d.findViewById(R.id.wx_buttons);
        int focused=row.indexOfChild(row.getFocusedChild());
        row.removeAllViews();
        option(row,c==null?t("اختر المدينة","Choose city"):t("غيّر المدينة","Change city"),this::pick);
        // تنبيه الأذان داخل المشغل: تكبير ونص (الافتراضي) ← نص بس ← مطفي
        String mode=Prayer.mode(a);
        option(row,t("تنبيه الأذان: ","Adhan alert: ")+("off".equals(mode)?t("متوقف","Off"):"text".equals(mode)?t("نص فقط","Text only"):t("تكبير ونص","Takbir + text")),()->{
            Prayer.setMode(a,"takbir".equals(mode)?"text":"text".equals(mode)?"off":"takbir");fill();
        });
        prayers(d,c);
        if(focused>=0)row.getChildAt(focused).requestFocus();
        ((TextView)d.findViewById(R.id.wx_foot)).setText((w==null?"":(System.currentTimeMillis()>w.optLong("until")?t("بيانات محفوظة، آخر تحديث ","Saved data, updated "):t("آخر تحديث ","Updated "))+time(w.optLong("time"))+" · ")+
                (c!=null&&c.optBoolean("approx")?t("المدينة تقريبية حسب اتصال الإنترنت، فعّل خدمة الموقع في الجهاز أو اخترها يدويًا · ","City is approximate, based on your connection · "):"")+"MET Norway (api.met.no) · GeoNames (geonames.org) · CC BY 4.0");
    }
    private void forecast(NatDialog d,LinearLayout days,JSONObject w){
        ((ImageView)d.findViewById(R.id.wx_icon)).setImageDrawable(a.getDrawable((int)sky(w.optString("icon"))[0]).mutate()); // نسخة مستقلة عن أيقونة الشريط الصغيرة، وإلا تتكبر وتتشوه
        ((TextView)d.findViewById(R.id.wx_degree)).setText(temp(w.optDouble("temp")));
        JSONArray list=new JSONArray(),saved=w.optJSONArray("days");
        SimpleDateFormat iso=new SimpleDateFormat("yyyy-MM-dd",Locale.US),weekday=new SimpleDateFormat("EEEE",locale()),local=new SimpleDateFormat("yyyy-MM-dd",Locale.US);
        String zone=get("city")==null?"":get("city").optString("zone");
        if(!zone.isEmpty())local.setTimeZone(TimeZone.getTimeZone(zone));
        String today=local.format(new Date());
        // بيانات محفوظة من قبل نص الليل: يوم أمس ما يطلعش باسم «اليوم»
        for(int i=0;i<saved.length();i++)if(i==saved.length()-1||saved.optJSONArray(i).optString(0).compareTo(today)>=0)list.put(saved.optJSONArray(i));
        double low=99,high=-99;
        for(int i=0;i<list.length();i++){low=Math.min(low,list.optJSONArray(i).optDouble(1));high=Math.max(high,list.optJSONArray(i).optDouble(2));}
        LinearLayout facts=d.findViewById(R.id.wx_facts);
        facts.removeAllViews();
        fact(facts,Math.round(w.optDouble("humidity"))+"%",t("الرطوبة","Humidity"));
        fact(facts,Math.round(3.6*w.optDouble("wind"))+t(" كم/س"," km/h"),t("الرياح","Wind"));
        fact(facts,temp(list.optJSONArray(0).optDouble(2))+" / "+temp(list.optJSONArray(0).optDouble(1)),t("اليوم","Today"));
        days.removeAllViews();
        float span=(float)Math.max(1,high-low);
        for(int i=0;i<list.length();i++){
            JSONArray day=list.optJSONArray(i);
            View v=LayoutInflater.from(a).inflate(R.layout.nat_item_day,days,false);
            String name=t("اليوم","Today");
            try{if(i>0)name=weekday.format(iso.parse(day.optString(0)));}catch(Exception ignored){}
            ((TextView)v.findViewById(R.id.day_name)).setText(name);
            ((ImageView)v.findViewById(R.id.day_icon)).setImageResource((int)sky(day.optString(3).replace("night","day"))[0]);
            ((TextView)v.findViewById(R.id.day_low)).setText(temp(day.optDouble(1)));
            ((TextView)v.findViewById(R.id.day_high)).setText(temp(day.optDouble(2)));
            // خط الحرارة: فراغ قبله، ثم المدى، ثم الباقي
            LinearLayout bar=v.findViewById(R.id.day_bar);
            GradientDrawable track=new GradientDrawable();
            track.setColor(0x3d000000);track.setCornerRadius(dp(4));bar.setBackground(track);
            float size=Math.max(.06f,(float)(day.optDouble(2)-day.optDouble(1))/span);
            float before=Math.min((float)(day.optDouble(1)-low)/span,1-size);
            View line=new View(a);
            GradientDrawable g=new GradientDrawable(en?GradientDrawable.Orientation.LEFT_RIGHT:GradientDrawable.Orientation.RIGHT_LEFT,new int[]{0xff7fd0ff,0xffffb23e});
            g.setCornerRadius(dp(4));line.setBackground(g);
            bar.addView(new Space(a),new LinearLayout.LayoutParams(0,1,before));
            bar.addView(line,new LinearLayout.LayoutParams(0,-1,size));
            bar.addView(new Space(a),new LinearLayout.LayoutParams(0,1,Math.max(0,1-before-size)));
            days.addView(v);
        }
    }
    /** الشريط: الشرط اللي يقرره NavBar.fit (الشريط ضيّق = تختفي بدل ما تغطي الأزرار) */
    boolean prayerRoom=true;
    /** فيه صلاة جاية نعرضوها (مدينة معروفة ومش عروض قطبية) */
    boolean prayerWanted;
    /** الصلاة الجاية في الشريط العلوي: الاسم، وتحته «باقي 1:24» أو «باقي 25 دقيقة» (يتحدث مع الساعة كل دقيقة). */
    private void nextPrayer(JSONObject c,long now){
        if(prayer==null)return;
        long[] up=c==null?null:Prayer.next(a,c,now);
        prayerWanted=up!=null;
        if(up==null){prayer.setVisibility(View.GONE);return;}
        prayerName.setText(en?Prayer.EN[(int)up[0]]:Prayer.AR[(int)up[0]]);
        prayerLeft.setText(left(up[1]-now));
        prayer.setVisibility(prayerRoom?View.VISIBLE:View.GONE);
    }
    /** الباقي بالدقائق للأعلى: الساعة 13:05 والعصر 15:47 = «باقي 2 س و 42 د» (طلب المالك 2026-12-22، نفس player-extras.js) */
    String left(long ms){
        long m=Math.max(1,(ms+59_999)/60_000);
        if(m>=60){
            long h=m/60,mm=m%60;
            if(en)return "In "+h+"h"+(mm>0?" "+mm+"m":"");
            return "بعد "+h+" س"+(mm>0?" و "+mm+" د":"");
        }
        if(en)return "In "+m+" min";
        return "بعد "+(m==1?"دقيقة":m==2?"دقيقتين":m<=10?m+" دقائق":m+" دقيقة");
    }
    /** المواقيت الستة؛ الصلاة الجاية بلون ذهبي و«باقي» عليها */
    private void prayers(NatDialog d,JSONObject c){
        LinearLayout row=d.findViewById(R.id.wx_prayers);
        TextView next=d.findViewById(R.id.wx_next);
        row.removeAllViews();
        long now=System.currentTimeMillis();
        long[] t=c==null?null:Prayer.today(a,c,now);
        TextView src=d.findViewById(R.id.wx_prayer_src);
        row.setVisibility(t==null?View.GONE:View.VISIBLE);next.setVisibility(row.getVisibility());src.setVisibility(row.getVisibility());
        if(t==null)return;
        src.setText(Prayer.source(a,c,en)); // مرجع المواقيت (ليبيا: جدول الأوقاف لأقرب مدينة، والنسب المطلوب CC BY)
        // الجاية: أول أذان بعد الآن (اليوم أو بكرة بالتقويم)؛ لو مش اليوم ما نلوّنوش مربع اليوم
        long[] up=Prayer.next(a,c,now);
        int coming=up!=null&&up[1]==t[(int)up[0]]?(int)up[0]:-1;
        String head=t("🕌  مواقيت الصلاة في "+town(c),"🕌  Prayer times in "+town(c));
        if(up!=null){
            String name=en?Prayer.EN[(int)up[0]]:Prayer.AR[(int)up[0]];
            head+="  ·  "+t("القادمة: "+name+" · ","Next: "+name+" · ")+left(up[1]-now); // نفس عدّاد الشريط
        }
        next.setText(head);
        for(int i=0;i<6;i++){
            LinearLayout box=new LinearLayout(a);
            box.setOrientation(LinearLayout.VERTICAL);box.setGravity(android.view.Gravity.CENTER);
            boolean on=i==coming;
            if(on){GradientDrawable g=new GradientDrawable();g.setColor(0x33FFD36B);g.setCornerRadius(dp(14));g.setStroke(dp(2),0xFFFFD36B);box.setBackground(g);}
            box.setPadding(0,dp(6),0,dp(6));
            String[] texts={en?Prayer.EN[i]:Prayer.AR[i],t[i]==PrayerCalc.NONE?"--":prayerTime(t[i],c)};
            for(int k=0;k<2;k++){
                int st=k==0?R.style.NatText:R.style.NatText_ExtraBold;
                TextView v=new TextView(new ContextThemeWrapper(a,st),null,0,st);
                Ui.font(v,k==0?R.font.tajawal_bold:R.font.tajawal_extrabold);
                v.setText(texts[k]);v.setGravity(android.view.Gravity.CENTER);v.setSingleLine(true);
                v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,dp(k==0?17:24));
                v.setTextColor(on?0xFFFFE7A8:k==0?0xFFCFE0F2:0xFFFFFFFF);
                if(k==1)v.setTextDirection(View.TEXT_DIRECTION_LTR);
                box.addView(v);
            }
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);
            p.setMargins(dp(6),0,dp(6),0);
            row.addView(box,p);
        }
    }
    private void fact(LinearLayout row,String value,String label){
        LinearLayout box=new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        int[] styles={R.style.NatText_ExtraBold,R.style.NatText};
        String[] texts={value,label};
        for(int i=0;i<2;i++){
            TextView v=new TextView(new ContextThemeWrapper(a,styles[i]),null,0,styles[i]);
            Ui.font(v,i==0?R.font.tajawal_extrabold:R.font.tajawal_bold);
            v.setText(texts[i]);
            v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,dp(i==0?25:16));
            if(i==1){v.setTextColor(0xffcfe0f2);v.setPadding(0,dp(4),0,0);}
            box.addView(v);
        }
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,-2);
        p.setMarginEnd(dp(34));row.addView(box,p);
    }

    // ------------------------------------------------------------ اختيار المدينة
    private static String norm(String s){
        return s.trim().toLowerCase(Locale.US).replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ة','ه');
    }
    private BufferedReader cities()throws IOException{
        return new BufferedReader(new InputStreamReader(new GZIPInputStream(a.getAssets().open("cities.bin")),"UTF-8"));
    }
    private List<JSONObject> search(String term,int token)throws Exception{
        List<JSONObject> first=new ArrayList<>(),rest=new ArrayList<>();
        try(BufferedReader reader=cities()){
            String line;
            while((line=reader.readLine())!=null&&token==request){
                int split=line.indexOf('\t',line.indexOf('\t')+1);
                if(!norm(line.substring(0,split)).contains(term))continue;
                String[] r=line.split("\t");
                List<JSONObject> list=norm(r[0]).equals(term)||norm(r[1]).equals(term)?first:rest;
                if(list.size()<10)list.add(new JSONObject().put("en",r[0]).put("ar",r[1]).put("country",r[2]).put("zone",r[3])
                        .put("lat",Double.parseDouble(r[4])).put("lon",Double.parseDouble(r[5])));
            }
        }
        first.addAll(rest);return first.subList(0,Math.min(first.size(),10));
    }
    private void pick(){
        PlayerPanel p=new PlayerPanel(a,t("اختر مدينتك","Choose your city"));
        p.setOnDismissListener(d->{++request;render();if(panel!=null&&panel.isShowing())fill();});
        LinearLayout controls=p.row(p.content);
        EditText field=p.search(controls,t("اكتب اسم المدينة بالعربي أو الإنجليزي","Type a city name"));
        LinearLayout results=new LinearLayout(a);results.setOrientation(LinearLayout.VERTICAL);
        Runnable search=()->{
            String q=norm(field.getText().toString());
            if(q.length()<2){p.message(t("اكتب حرفين على الأقل","Type at least two letters"));return;}
            int token=++request;
            results.removeAllViews();p.message(t("جارٍ البحث…","Searching…"));
            IO.execute(()->{
                List<JSONObject> matches=new ArrayList<>();
                try{matches.addAll(search(q,token));}catch(Exception ignored){}
                a.runOnUiThread(()->{
                    if(!p.active()||token!=request)return;
                    p.message(matches.isEmpty()?t("لم نجدها. جرّب مدينة قريبة منك.","Not found. Try a nearby city."):"");
                    for(JSONObject c:matches)p.item(results,city(c),()->{save(c);p.dismiss();});
                    if(!matches.isEmpty())results.getChildAt(0).requestFocus();
                });
            });
        };
        field.setOnEditorActionListener((v,action,e)->{search.run();return true;});
        p.button(controls,t("بحث","Search"),true,search);
        p.button(controls,t("حدد مدينتي تلقائياً","Detect my city"),false,()->{
            if(android.os.Build.VERSION.SDK_INT>=23&&!allowed(a)){
                try{a.requestPermissions(new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION},LOCATION_REQUEST);}catch(Throwable ignored){}
            }
            p.message(t("جارٍ تحديد مدينتك…","Finding your city…"));
            detect(ok->{
                if(!p.active())return;
                if(ok)p.dismiss();
                else p.message(t("تعذّر تحديدها. اكتب اسمها في الأعلى.","Could not detect it. Type its name above."));
            });
        });
        p.content.addView(results);
        p.text(p.content,t("التحديد التلقائي من موقع الجهاز (إن كان مسموحًا)، وإلا فهو تقريبي من عنوان الإنترنت (ipapi.is). الطقس من MET Norway، والمواقيت محسوبة لنفس المدينة.","Detection uses the device location when allowed, otherwise your internet address (ipapi.is). Weather by MET Norway; prayer times are calculated for the same city."),14,0xffb4c7da,false);
        p.show();
    }
}
