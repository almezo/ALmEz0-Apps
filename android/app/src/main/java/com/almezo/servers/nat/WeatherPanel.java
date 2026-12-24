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
    private static final String MET="https://api.met.no/weatherapi/locationforecast/2.0/complete";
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
        // v2 (2026-12-24): الساعات والتفاصيل الجديدة؛ المحفوظ بالشكل القديم يتنزل من جديد
        JSONArray days=w.optJSONArray("days");
        return w.optInt("v")>=2&&days!=null&&days.length()>0&&days.optJSONObject(0)!=null?w:null;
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
    /** نفس forecast في electron/player-extras.js (2026-12-24): الآن + 24 ساعة + 7 أيام (رمز النهار والليل، المطر، الأشعة) */
    private static JSONObject forecast(JSONObject c,String id)throws Exception{
        long[] expiry={0};
        double lat=c.getDouble("lat"),lon=c.getDouble("lon");
        if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))throw new IOException();
        String url=MET+String.format(Locale.US,"?lat=%.2f&lon=%.2f",lat,lon);
        JSONArray rows=json(fetch(url,1048576,expiry)).getJSONObject("properties").getJSONArray("timeseries");
        SimpleDateFormat utc=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'",Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        SimpleDateFormat day=new SimpleDateFormat("yyyy-MM-dd",Locale.US),hour=new SimpleDateFormat("H",Locale.US);
        if(!c.optString("zone").isEmpty()){
            TimeZone zone=TimeZone.getTimeZone(c.optString("zone"));
            day.setTimeZone(zone);hour.setTimeZone(zone);
        }
        long now=System.currentTimeMillis();
        String today=day.format(new Date(now));
        Map<String,double[]> nums=new LinkedHashMap<>(); // اليوم ← {أقل، أعلى، البعد عن الظهر، البعد عن نص الليل، المطر، الأشعة}
        Map<String,String[]> codes=new HashMap<>();      // اليوم ← {رمز النهار، رمز الليل}
        long[] times=new long[rows.length()];
        int at=-1;
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i),data=row.getJSONObject("data");
            long ms=utc.parse(row.getString("time")).getTime();times[i]=ms;
            if(at<0&&ms>now-1800000)at=i;
            JSONObject det=data.getJSONObject("instant").getJSONObject("details");
            double t=det.optDouble("air_temperature");
            if(Double.isNaN(t))continue;
            String d=day.format(new Date(ms));
            double[] v=nums.get(d);String[] k=codes.get(d);
            if(v==null){nums.put(d,v=new double[]{t,t,99,99,0,0});codes.put(d,k=new String[]{"",""});}
            // رمز اليوم: أقرب توقّع لوقت الظهر بتوقيت المدينة، ورمز الليل: أقرب توقّع لنص الليل
            int hr=Integer.parseInt(hour.format(new Date(ms)))%24,noon=Math.abs(hr-12),night=Math.min(hr,24-hr);
            String icon=icon(data,"next_6_hours","next_1_hours","next_12_hours");
            if(!icon.isEmpty()&&noon<v[2]){v[2]=noon;k[0]=icon;}
            if(!icon.isEmpty()&&night<v[3]){v[3]=night;k[1]=icon;}
            // المطر: الساعة القادمة لو موجودة، وإلا الست ساعات (الأيام البعيدة كل 6 ساعات)
            JSONObject h1=data.optJSONObject("next_1_hours"),h6=data.optJSONObject("next_6_hours");
            JSONObject pd=h1!=null?h1.optJSONObject("details"):h6!=null?h6.optJSONObject("details"):null;
            double mm=pd==null?Double.NaN:pd.optDouble("precipitation_amount");
            if(!Double.isNaN(mm))v[4]+=mm;
            double uv=det.optDouble("ultraviolet_index_clear_sky");
            if(!Double.isNaN(uv))v[5]=Math.max(v[5],uv);
            v[0]=Math.min(v[0],t);v[1]=Math.max(v[1],t);
        }
        if(at<0||nums.isEmpty())throw new IOException();
        JSONObject data=rows.getJSONObject(at).getJSONObject("data"),det=data.getJSONObject("instant").getJSONObject("details");
        double temp=det.optDouble("air_temperature");
        if(Double.isNaN(temp)||Math.abs(times[at]-now)>10800000)throw new IOException();
        JSONObject r=new JSONObject();
        r.put("temp",temp).put("wind",det.optDouble("wind_speed",0)).put("humidity",det.optDouble("relative_humidity",0));
        String[][] extra={{"feels","apparent_air_temperature"},{"dew","dew_point_temperature"},{"dir","wind_from_direction"},
                {"pressure","air_pressure_at_sea_level"},{"uv","ultraviolet_index_clear_sky"},{"cloud","cloud_area_fraction"}};
        for(String[] e:extra){double x=det.optDouble(e[1]);if(!Double.isNaN(x))r.put(e[0],round1(x));}
        // الضغط بعد 3 ساعات: يرتفع / ينخفض / مستقر (فرق ساعة ونص هكتوباسكال)
        double p=det.optDouble("air_pressure_at_sea_level"),later=Double.NaN;
        for(int i=at;i<rows.length();i++)if(times[i]>=times[at]+10800000){
            later=rows.getJSONObject(i).getJSONObject("data").getJSONObject("instant").getJSONObject("details").optDouble("air_pressure_at_sea_level");break;
        }
        r.put("ptrend",!Double.isNaN(p)&&!Double.isNaN(later)?(later-p>=1.5?1:p-later>=1.5?-1:0):0);
        r.put("icon",icon(data,"next_1_hours","next_6_hours"));
        // الساعات الـ 24 القادمة: [الوقت، الحرارة، الرمز، المطر مم]
        JSONArray hours=new JSONArray();
        for(int i=at;i<rows.length()&&hours.length()<24;i++){
            JSONObject dd=rows.getJSONObject(i).getJSONObject("data"),h1=dd.optJSONObject("next_1_hours");
            if(h1==null)break;
            double ht=dd.getJSONObject("instant").getJSONObject("details").optDouble("air_temperature");
            if(Double.isNaN(ht))break;
            JSONObject hd=h1.optJSONObject("details"),hs=h1.optJSONObject("summary");
            double mm=hd==null?0:hd.optDouble("precipitation_amount",0);
            hours.put(new JSONArray().put(times[i]).put(round1(ht)).put(hs==null?"":hs.optString("symbol_code")).put(round1(Double.isNaN(mm)?0:mm)));
        }
        JSONArray list=new JSONArray();
        for(Map.Entry<String,double[]> e:nums.entrySet()){
            if(e.getKey().compareTo(today)<0||list.length()>=7)continue;
            double[] v=e.getValue();String[] k=codes.get(e.getKey());
            list.put(new JSONObject().put("day",e.getKey()).put("min",v[0]).put("max",v[1]).put("icon",k[0]).put("nicon",k[1])
                    .put("rain",round1(v[4])).put("uv",round1(v[5])));
        }
        if(list.length()==0)throw new IOException();
        return r.put("hours",hours).put("days",list).put("v",2).put("time",now).put("key",id).put("until",Math.max(now+1800000,expiry[0]));
    }
    private static double round1(double x){return Math.round(x*10)/10d;}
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
    // (2026-12-24، ملاحظات المجرّبين) الأزرار فوق، بطاقة الآن، الساعات القادمة، جدول أيام واضح (↑ العظمى ↓ الصغرى بدل
    // الأشرطة)، بطاقات التفاصيل، الشمس والقمر، صلاة جاية أوضح، وشريط أذكار. نفس player-extras.js settings() في الكمبيوتر.
    private static final int WHITE=0xFFFFFFFF,MUTED=0xFFCFE0F2,GOLD=0xFFFFE7A8,RAIN=0xFF9FD3FF;
    private static final int[] ADHAN={0,2,3,4,5};
    private static final String[] DIRS_AR={"شمالية","شمالية شرقية","شرقية","جنوبية شرقية","جنوبية","جنوبية غربية","غربية","شمالية غربية"};
    private static final String[] DIRS_EN={"North","Northeast","East","Southeast","South","Southwest","West","Northwest"};
    private static final String[] HIJRI_AR={"محرم","صفر","ربيع الأول","ربيع الآخر","جمادى الأولى","جمادى الآخرة","رجب","شعبان","رمضان","شوال","ذو القعدة","ذو الحجة"};
    private static final String[] HIJRI_EN={"Muharram","Safar","Rabi al-Awwal","Rabi al-Thani","Jumada al-Ula","Jumada al-Akhirah","Rajab","Shaban","Ramadan","Shawwal","Dhu al-Qadah","Dhu al-Hijjah"};
    /** الشروق والغروب الفلكيان (نفس معادلات المواقيت بلا أي تعديل، نفس wxSun في الكمبيوتر) */
    private static final PrayerCalc.Method SUN=new PrayerCalc.Method("","",18,17,0,0,null,false);
    private int dp(float v){return Math.round(v*a.getResources().getDisplayMetrics().density);}
    private int adhkarAt=-1;
    void show(){
        if(panel!=null)panel.dismiss();
        NatDialog d=new NatDialog(a);
        d.setContentView(R.layout.nat_dialog_weather);
        panel=d;
        d.findViewById(R.id.wx_root).setLayoutDirection(Lang.direction(a));
        ((TextView)d.findViewById(R.id.wx_title)).setText(t("الطقس","Weather"));
        TextView back=d.findViewById(R.id.wx_back);
        back.setText(t("رجوع","Back"));back.setOnClickListener(v->d.dismiss());
        LinearLayout prayer=d.findViewById(R.id.wx_prayer);
        prayer.setBackground(glass(true,0x12FFFFFF,22));prayer.setFocusable(true);prayer.setTag("prayer");
        Runnable stopTicker=ticker(prayer);
        d.setOnDismissListener(x->{stopTicker.run();if(panel==d)panel=null;});
        // الريموت على شريط الساعات: يمين/يسار يمشّي الساعات، ولمّا يوصل لطرفه يمشي للبطاقة اللي جنبه
        d.setKeyInterceptor(e->{
            if(e.getAction()!=KeyEvent.ACTION_DOWN)return false;
            int k=e.getKeyCode();
            if(k!=KeyEvent.KEYCODE_DPAD_LEFT&&k!=KeyEvent.KEYCODE_DPAD_RIGHT)return false;
            View f=d.getCurrentFocus();
            if(f==null||!"hours".equals(f.getTag()))return false;
            HorizontalScrollView s=f.findViewWithTag("strip");
            int dir=k==KeyEvent.KEYCODE_DPAD_LEFT?-1:1;
            if(s==null||!s.canScrollHorizontally(dir))return false;
            s.smoothScrollBy(dir*dp(240),0);return true;
        });
        d.show();
        d.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
        prefs.edit().remove("retry").apply(); // فتح اللوحة محاولة جديدة ولو فشل التحديث قبل قليل
        render();fill();
        ((ViewGroup)d.findViewById(R.id.wx_buttons)).getChildAt(0).requestFocus();
    }
    private TextView option(LinearLayout row,String label,Runnable run){
        TextView v=new TextView(new ContextThemeWrapper(a,R.style.NatPanelButton),null,0,R.style.NatPanelButton);
        Ui.font(v,R.font.tajawal_extrabold);
        v.setText(label);v.setOnClickListener(x->run.run());
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-2,dp(44));
        p.setMarginStart(dp(12));row.addView(v,p);
        return v;
    }
    private TextView label(ViewGroup parent,String s,float size,int color,boolean bold){
        int st=bold?R.style.NatText_ExtraBold:R.style.NatText;
        TextView v=new TextView(new ContextThemeWrapper(a,st),null,0,st);
        Ui.font(v,bold?R.font.tajawal_extrabold:R.font.tajawal_bold);
        v.setText(s);v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,dp(size));v.setTextColor(color);
        v.setIncludeFontPadding(false);v.setPadding(0,dp(2),0,dp(2));
        if(parent!=null)parent.addView(v);
        return v;
    }
    /** خلفية زجاجية؛ focusable = إطار أبيض لمّا الريموت يوقف عليها */
    private android.graphics.drawable.Drawable glass(boolean focusable,int fill,int radius){
        GradientDrawable g=new GradientDrawable();g.setColor(fill);g.setCornerRadius(dp(radius));g.setStroke(dp(1),0x1FFFFFFF);
        if(!focusable)return g;
        GradientDrawable f=new GradientDrawable();f.setColor(fill);f.setCornerRadius(dp(radius));f.setStroke(dp(3),WHITE);
        android.graphics.drawable.StateListDrawable s=new android.graphics.drawable.StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused},f);s.addState(new int[0],g);
        return s;
    }
    private LinearLayout card(String key){
        LinearLayout v=new LinearLayout(a);
        v.setOrientation(LinearLayout.VERTICAL);
        v.setBackground(glass(true,0x17FFFFFF,22));v.setPadding(dp(18),dp(14),dp(18),dp(14));
        v.setFocusable(true);v.setTag(key);
        return v;
    }
    private ImageView icon(ViewGroup parent,String code,int size){
        ImageView v=new ImageView(a);
        v.setImageDrawable(a.getDrawable((int)sky(code)[0]).mutate()); // نسخة مستقلة عن أيقونة الشريط الصغيرة، وإلا تتكبر وتتشوه
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        parent.addView(v,new LinearLayout.LayoutParams(dp(size),dp(size)));
        return v;
    }
    private static boolean has(JSONObject o,String k){return o.has(k)&&!Double.isNaN(o.optDouble(k));}
    /** «5 م» / «5 PM» بساعة المدينة */
    private String hourLabel(long ms,JSONObject c){
        SimpleDateFormat f=new SimpleDateFormat("H",Locale.US);f.setTimeZone(PrayerCalc.zone(c.optString("zone")));
        int h=Integer.parseInt(f.format(new Date(ms)))%24,x=h%12==0?12:h%12;
        return en?x+(h<12?" AM":" PM"):x+(h<12?" ص":" م");
    }
    private long[] sun(JSONObject c,int[] ymd){
        long[] t=PrayerCalc.calc(c.optDouble("lat"),c.optDouble("lon"),ymd,SUN);
        return new long[]{t[1],t[4]};
    }
    /** التاريخ الهجري (أم القرى) */
    private String hijri(int[] ymd){
        try{
            android.icu.util.IslamicCalendar cal=new android.icu.util.IslamicCalendar(android.icu.util.TimeZone.getTimeZone("UTC"));
            cal.setCalculationType(android.icu.util.IslamicCalendar.CalculationType.ISLAMIC_UMALQURA);
            Calendar g=Calendar.getInstance(TimeZone.getTimeZone("UTC"),Locale.US);
            g.clear();g.set(ymd[0],ymd[1]-1,ymd[2],12,0);
            cal.setTimeInMillis(g.getTimeInMillis());
            int dd=cal.get(android.icu.util.Calendar.DAY_OF_MONTH),m=cal.get(android.icu.util.Calendar.MONTH),y=cal.get(android.icu.util.Calendar.YEAR);
            return en?HIJRI_EN[m]+" "+dd+", "+y+" AH":dd+" "+HIJRI_AR[m]+" "+y+" هـ";
        }catch(Throwable e){return "";}
    }
    private void fill(){
        NatDialog d=panel;
        JSONObject c=get("city"),w=recent(c);
        View had=d.getCurrentFocus();
        Object focusKey=had==null?null:had.getTag();
        String code=w==null?"":w.optString("icon");
        d.findViewById(R.id.wx_root).setBackgroundResource(code.contains("night")?R.drawable.nat_sky_night:R.drawable.nat_sky_day);
        ((TextView)d.findViewById(R.id.wx_city)).setText(c==null?t("أين تسكن؟","Where are you?"):city(c));
        ((TextView)d.findViewById(R.id.wx_text)).setText(w!=null?sky(code)[1]+(System.currentTimeMillis()>w.optLong("until")?t(" · بيانات محفوظة"," · Saved data"):"")
                +(c!=null&&c.optBoolean("approx")?t(" · موقع تقريبي"," · Approximate location"):""):
                c==null?t("اختر مدينتك ليظهر لك الطقس","Choose your city to see the weather"):
                pending.contains(key(c))?t("جارٍ تحديث الطقس…","Updating…"):t("الطقس غير متاح الآن، سنعيد المحاولة بعد قليل","Weather unavailable, retrying soon"));
        LinearLayout row=d.findViewById(R.id.wx_buttons);
        row.removeAllViews();
        option(row,c==null?t("اختر المدينة","Choose city"):t("غيّر المدينة","Change city"),this::pick).setTag("city");
        // تنبيه الأذان داخل المشغل: تكبير ونص (الافتراضي) ← نص بس ← مطفي
        String mode=Prayer.mode(a);
        option(row,t("تنبيه الأذان: ","Adhan alert: ")+("off".equals(mode)?t("متوقف","Off"):"text".equals(mode)?t("نص فقط","Text only"):t("تكبير ونص","Takbir + text")),()->{
            Prayer.setMode(a,"takbir".equals(mode)?"text":"text".equals(mode)?"off":"takbir");fill();
        }).setTag("adhan");
        LinearLayout cards=d.findViewById(R.id.wx_cards);
        cards.removeAllViews();
        if(w!=null)build(cards,w,c);
        prayers(d,c);
        // المصادر والرخص في صفحة صغيرة وحدها (طلب المالك 2026-12-24: بلا سطور زايدة)، والرخصة تطلب ذكرها
        LinearLayout more=d.findViewById(R.id.wx_more);
        more.removeAllViews();
        option(more,t("ⓘ المصادر","ⓘ Sources"),()->sources(w)).setTag("src");
        if(focusKey!=null){View v=d.findViewById(R.id.wx_body).findViewWithTag(focusKey);if(v!=null&&v.isShown())v.requestFocus();}
    }
    /** صفّان: (الآن، الساعات) و(الأيام، التفاصيل) جنب بعض في الشاشات العريضة، وتحت بعض في الضيقة */
    private void build(LinearLayout cards,JSONObject w,JSONObject c){
        boolean wide=Ui.screenW(a)/a.getResources().getDisplayMetrics().density>=700;
        JSONArray saved=w.optJSONArray("days"),days=new JSONArray(),hours=new JSONArray(),all=w.optJSONArray("hours");
        SimpleDateFormat local=new SimpleDateFormat("yyyy-MM-dd",Locale.US);local.setTimeZone(PrayerCalc.zone(c.optString("zone")));
        String today=local.format(new Date());
        // بيانات محفوظة من قبل نص الليل: يوم أمس ما يطلعش باسم «اليوم»
        for(int i=0;i<saved.length();i++)if(i==saved.length()-1||saved.optJSONObject(i).optString("day").compareTo(today)>=0)days.put(saved.optJSONObject(i));
        long now=System.currentTimeMillis();
        if(all!=null)for(int i=0;i<all.length();i++)if(all.optJSONArray(i).optLong(0)>now-3600000)hours.put(all.optJSONArray(i));
        LinearLayout r1=pair(cards,wide,0),r2=pair(cards,wide,14);
        put(r1,nowCard(w,days.optJSONObject(0)),1,wide,true);
        if(hours.length()>0)put(r1,hoursCard(hours,c),2,wide,false);
        put(r2,daysCard(days),1,wide,true);
        put(r2,details(w,c,days.optJSONObject(0),wide),2,wide,false);
    }
    private LinearLayout pair(LinearLayout parent,boolean wide,int top){
        LinearLayout r=new LinearLayout(a);
        r.setOrientation(wide?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);r.setBaselineAligned(false);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(top);
        parent.addView(r,p);
        return r;
    }
    private void put(LinearLayout row,View v,float weight,boolean wide,boolean first){
        LinearLayout.LayoutParams p=wide?new LinearLayout.LayoutParams(0,-1,weight):new LinearLayout.LayoutParams(-1,-2);
        if(!first){if(wide)p.setMarginStart(dp(14));else p.topMargin=dp(14);}
        row.addView(v,p);
    }
    private View nowCard(JSONObject w,JSONObject d0){
        LinearLayout v=card("now");v.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout big=new LinearLayout(a);big.setGravity(Gravity.CENTER_VERTICAL);v.addView(big);
        icon(big,w.optString("icon"),92);
        TextView deg=label(big,temp(w.optDouble("temp")),72,WHITE,true);
        deg.setTextDirection(View.TEXT_DIRECTION_LTR);((LinearLayout.LayoutParams)deg.getLayoutParams()).setMarginStart(dp(12));
        LinearLayout sub=new LinearLayout(a);v.addView(sub);
        List<String> parts=new ArrayList<>();
        if(d0!=null){parts.add("↑ "+temp(d0.optDouble("max")));parts.add("↓ "+temp(d0.optDouble("min")));}
        if(has(w,"feels"))parts.add(t("الإحساس بها ","Feels like ")+temp(w.optDouble("feels")));
        for(String s:parts){TextView x=label(sub,s,17,WHITE,true);((LinearLayout.LayoutParams)x.getLayoutParams()).setMarginEnd(dp(14));}
        label(v,day(System.currentTimeMillis())+" · "+time(System.currentTimeMillis()),14,MUTED,false);
        return v;
    }
    private View hoursCard(JSONArray hours,JSONObject c){
        LinearLayout v=card("hours");
        label(v,t("الساعات القادمة","Next hours"),15,MUTED,true);
        HorizontalScrollView s=new HorizontalScrollView(a);
        s.setHorizontalScrollBarEnabled(false);s.setTag("strip");s.setFocusable(false);
        LinearLayout strip=new LinearLayout(a);s.addView(strip);
        v.addView(s,new LinearLayout.LayoutParams(-1,-2));
        // الساعات، ومعها الشروق والغروب في وقتهم
        long from=hours.optJSONArray(0).optLong(0),to=hours.optJSONArray(hours.length()-1).optLong(0)+3600000;
        List<long[]> items=new ArrayList<>(); // {الوقت، النوع: 0 ساعة/1 شروق/2 غروب، رقم الساعة}
        for(int i=0;i<hours.length();i++)items.add(new long[]{hours.optJSONArray(i).optLong(0),0,i});
        int[] today=PrayerCalc.cityDay(c.optString("zone"),System.currentTimeMillis());
        for(int off=0;off<2;off++){
            long[] rs=sun(c,PrayerCalc.addDay(today,off));
            if(rs[0]!=PrayerCalc.NONE&&rs[0]>from&&rs[0]<to)items.add(new long[]{rs[0],1,0});
            if(rs[1]!=PrayerCalc.NONE&&rs[1]>from&&rs[1]<to)items.add(new long[]{rs[1],2,0});
        }
        Collections.sort(items,(x,y)->Long.compare(x[0],y[0]));
        boolean first=true;
        for(long[] it:items){
            LinearLayout cell=new LinearLayout(a);cell.setOrientation(LinearLayout.VERTICAL);cell.setGravity(Gravity.CENTER_HORIZONTAL);
            cell.setPadding(0,dp(6),0,dp(6));
            if(first||it[1]!=0){GradientDrawable g=new GradientDrawable();g.setColor(it[1]!=0?0x1FFFD36B:0x1AFFFFFF);g.setCornerRadius(dp(14));cell.setBackground(g);}
            first=false;
            if(it[1]==0){
                JSONArray h=hours.optJSONArray((int)it[2]);
                label(cell,hourLabel(h.optLong(0),c),14,MUTED,true).setTextDirection(View.TEXT_DIRECTION_LTR);
                icon(cell,h.optString(2),40);
                label(cell,temp(h.optDouble(1)),19,WHITE,true).setTextDirection(View.TEXT_DIRECTION_LTR);
                double mm=h.optDouble(3,0);
                label(cell,mm>0?"💧 "+mm+t(" مم"," mm"):" ",12,RAIN,false);
            }else{
                label(cell,prayerTime(it[0],c),12,MUTED,true).setTextDirection(View.TEXT_DIRECTION_LTR);
                TextView e=label(cell,it[1]==1?"🌅":"🌇",26,WHITE,false);e.setGravity(Gravity.CENTER);
                e.setLayoutParams(new LinearLayout.LayoutParams(-2,dp(40)));
                label(cell,it[1]==1?t("الشروق","Sunrise"):t("الغروب","Sunset"),14,GOLD,true);
                label(cell," ",12,RAIN,false);
            }
            for(int k=0;k<cell.getChildCount();k++)if(cell.getChildAt(k) instanceof TextView)((TextView)cell.getChildAt(k)).setGravity(Gravity.CENTER);
            strip.addView(cell,new LinearLayout.LayoutParams(dp(it[1]==0?70:86),-2));
        }
        // العربي: أول الساعات على اليمين
        if(!en)s.post(()->s.scrollTo(strip.getWidth(),0));
        return v;
    }
    private View daysCard(JSONArray days){
        LinearLayout v=card("days");
        label(v,t("الأيام القادمة","Next days"),15,MUTED,true);
        SimpleDateFormat iso=new SimpleDateFormat("yyyy-MM-dd",Locale.US),weekday=new SimpleDateFormat("EEEE",locale());
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));weekday.setTimeZone(TimeZone.getTimeZone("UTC"));
        for(int i=0;i<days.length();i++){
            JSONObject d=days.optJSONObject(i);
            if(i>0){View line=new View(a);line.setBackgroundColor(0x21FFFFFF);v.addView(line,new LinearLayout.LayoutParams(-1,1));}
            LinearLayout r=new LinearLayout(a);r.setGravity(Gravity.CENTER_VERTICAL);r.setPadding(0,dp(5),0,dp(5));
            v.addView(r,new LinearLayout.LayoutParams(-1,-2));
            // اسم اليوم وتحته المطر (لو فيه)
            LinearLayout name=new LinearLayout(a);name.setOrientation(LinearLayout.VERTICAL);
            r.addView(name,new LinearLayout.LayoutParams(0,-2,1));
            String n=t("اليوم","Today");
            try{if(i>0)n=weekday.format(iso.parse(d.optString("day")));}catch(Exception ignored){}
            TextView nv=label(name,n,17,WHITE,true);nv.setSingleLine(true);nv.setEllipsize(android.text.TextUtils.TruncateAt.END);
            if(d.optDouble("rain",0)>=0.1)label(name,"💧 "+d.optDouble("rain")+t(" مم"," mm"),12,RAIN,false);
            String dayIcon=d.optString("icon").isEmpty()?"cloudy":d.optString("icon");
            String nightIcon=(d.optString("nicon").isEmpty()?dayIcon:d.optString("nicon")).replace("_day","_night");
            icon(r,dayIcon,36);
            ((LinearLayout.LayoutParams)icon(r,nightIcon,36).getLayoutParams()).setMarginStart(dp(4));
            TextView hi=label(r,"↑ "+temp(d.optDouble("max")),17,WHITE,true),lo=label(r,"↓ "+temp(d.optDouble("min")),17,0xFFA9C4E0,true);
            for(TextView x:new TextView[]{hi,lo}){x.setGravity(Gravity.CENTER);x.setTextDirection(View.TEXT_DIRECTION_LTR);x.setLayoutParams(new LinearLayout.LayoutParams(dp(58),-2));}
        }
        return v;
    }
    private LinearLayout tile(String key,String title){
        LinearLayout v=card(key);
        label(v,title,14,MUTED,true);
        return v;
    }
    private View details(JSONObject w,JSONObject c,JSONObject d0,boolean wide){
        List<View> tiles=new ArrayList<>();
        // الرطوبة
        LinearLayout hum=tile("hum",t("💧 الرطوبة","💧 Humidity"));
        label(hum,Math.round(w.optDouble("humidity"))+"%",26,WHITE,true);
        if(has(w,"dew"))label(hum,t("نقطة الندى ","Dew point ")+temp(w.optDouble("dew")),14,0xFFE3EDF8,false);
        tiles.add(hum);
        // الرياح، والسهم باتجاه هبوبها (المصدر يعطي «من وين تهب»)
        LinearLayout wind=tile("wind",t("🌬️ الرياح","🌬️ Wind"));
        LinearLayout wr=new LinearLayout(a);wr.setGravity(Gravity.CENTER_VERTICAL);wind.addView(wr);
        TextView speed=label(wr,Math.round(w.optDouble("wind")*3.6)+t(" كم/س"," km/h"),26,WHITE,true);
        speed.setLayoutParams(new LinearLayout.LayoutParams(0,-2,1));
        if(has(w,"dir")){
            double dir=w.optDouble("dir");
            TextView arrow=label(wr,"↑",22,WHITE,true);arrow.setGravity(Gravity.CENTER);
            GradientDrawable ring=new GradientDrawable();ring.setShape(GradientDrawable.OVAL);ring.setStroke(dp(2),0x40FFFFFF);arrow.setBackground(ring);
            arrow.setLayoutParams(new LinearLayout.LayoutParams(dp(40),dp(40)));arrow.setRotation((float)((dir+180)%360));
            int i=(int)Math.round((((dir%360)+360)%360)/45)%8;
            label(wind,t("رياح ","From ")+(en?DIRS_EN:DIRS_AR)[i],14,0xFFE3EDF8,false);
        }
        tiles.add(wind);
        if(has(w,"pressure")){
            LinearLayout pr=tile("pres",t("🧭 الضغط الجوي","🧭 Pressure"));
            label(pr,Math.round(w.optDouble("pressure"))+t(" هـ.ب"," hPa"),26,WHITE,true);
            int tr=w.optInt("ptrend");
            label(pr,tr>0?t("يرتفع","Rising"):tr<0?t("ينخفض","Falling"):t("مستقر","Steady"),14,0xFFE3EDF8,false);
            tiles.add(pr);
        }
        // الأشعة فوق البنفسجية: أعلى قيمة اليوم، وإلا قيمة الآن
        double uv=d0!=null&&d0.optDouble("uv",0)>0?d0.optDouble("uv"):w.optDouble("uv");
        if(!Double.isNaN(uv)){
            LinearLayout u=tile("uv",t("☀️ الأشعة فوق البنفسجية","☀️ UV index"));
            long x=Math.round(uv);
            label(u,String.valueOf(x),26,WHITE,true);
            String level=x<=2?t("منخفض","Low"):x<=5?t("متوسط","Moderate"):x<=7?t("مرتفع","High"):x<=10?t("مرتفع جدًا","Very high"):t("شديد","Extreme");
            label(u,t("أعلى اليوم: ","Today max: ")+level,14,0xFFE3EDF8,false);
            FrameLayout bar=new FrameLayout(a);
            View track=new View(a);
            GradientDrawable g=new GradientDrawable(en?GradientDrawable.Orientation.LEFT_RIGHT:GradientDrawable.Orientation.RIGHT_LEFT,new int[]{0xFF4ADE80,0xFFFACC15,0xFFFB923C,0xFFF87171,0xFFC084FC});
            g.setCornerRadius(dp(4));track.setBackground(g);
            bar.addView(track,new FrameLayout.LayoutParams(-1,dp(8),Gravity.CENTER_VERTICAL));
            LinearLayout pos=new LinearLayout(a);pos.setGravity(Gravity.CENTER_VERTICAL);
            float f=(float)Math.min(1,uv/11);
            View dot=new View(a);GradientDrawable dg=new GradientDrawable();dg.setShape(GradientDrawable.OVAL);dg.setColor(WHITE);dg.setStroke(dp(2),0x55000000);dot.setBackground(dg);
            pos.addView(new Space(a),new LinearLayout.LayoutParams(0,1,f));
            pos.addView(dot,new LinearLayout.LayoutParams(dp(16),dp(16)));
            pos.addView(new Space(a),new LinearLayout.LayoutParams(0,1,1-f));
            bar.addView(pos,new FrameLayout.LayoutParams(-1,-1));
            LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-1,dp(18));bp.topMargin=dp(8);
            u.addView(bar,bp);
            tiles.add(u);
        }
        // الشمس: قوس من الشروق للغروب ونقطة مكانها الآن
        long[] rs=sun(c,PrayerCalc.cityDay(c.optString("zone"),System.currentTimeMillis()));
        if(rs[0]!=PrayerCalc.NONE&&rs[1]!=PrayerCalc.NONE){
            LinearLayout s=tile("sun",t("🌅 الشمس","🌅 Sun"));
            long now=System.currentTimeMillis();
            float f=Math.min(1,Math.max(0,(float)(now-rs[0])/(rs[1]-rs[0])));
            s.addView(new SunArc(a,f,now>rs[0]&&now<rs[1],!en),new LinearLayout.LayoutParams(-1,dp(64)));
            LinearLayout times=new LinearLayout(a);s.addView(times);
            String[][] two={{t("الشروق","Sunrise"),prayerTime(rs[0],c)},{t("الغروب","Sunset"),prayerTime(rs[1],c)}};
            for(int i=0;i<2;i++){
                LinearLayout col=new LinearLayout(a);col.setOrientation(LinearLayout.VERTICAL);
                col.setGravity(i==0?Gravity.START:Gravity.END);
                label(col,two[i][0],12,MUTED,false);
                label(col,two[i][1],15,WHITE,true).setTextDirection(View.TEXT_DIRECTION_LTR);
                times.addView(col,new LinearLayout.LayoutParams(0,-2,1));
            }
            tiles.add(s);
        }
        // القمر: عمره من محاق معروف (6 يناير 2000 18:14 UTC) والشهر القمري 29.53 يوم (نفس wxMoon)
        {
            double P=29.530588853,base=947182440000d; // 2000-01-06 18:14 UTC
            double age=(((System.currentTimeMillis()-base)/864e5)%P+P)%P,lit=(1-Math.cos(2*Math.PI*age/P))/2;
            int i=age<1.85||age>P-1.85?0:age<5.54?1:age<9.23?2:age<12.92?3:age<16.61?4:age<20.30?5:age<23.99?6:7;
            String[] names=en?new String[]{"New moon","Waxing crescent","First quarter","Waxing gibbous","Full moon","Waning gibbous","Last quarter","Waning crescent"}
                    :new String[]{"محاق","هلال متزايد","تربيع أول","أحدب متزايد","بدر","أحدب متناقص","تربيع أخير","هلال متناقص"};
            String[] faces={"🌑","🌒","🌓","🌔","🌕","🌖","🌗","🌘"};
            LinearLayout m=tile("moon",t("🌙 القمر","🌙 Moon"));
            LinearLayout mr=new LinearLayout(a);mr.setGravity(Gravity.CENTER_VERTICAL);m.addView(mr);
            label(mr,faces[i],40,WHITE,false);
            LinearLayout mx=new LinearLayout(a);mx.setOrientation(LinearLayout.VERTICAL);mx.setPaddingRelative(dp(12),0,0,0);mr.addView(mx);
            label(mx,names[i],18,WHITE,true);
            label(mx,t("الجزء المضيء ","Illuminated ")+Math.round(lit*100)+"%",13,MUTED,false);
            tiles.add(m);
        }
        int cols=wide?3:2;
        LinearLayout grid=new LinearLayout(a);grid.setOrientation(LinearLayout.VERTICAL);
        for(int i=0;i<tiles.size();i+=cols){
            LinearLayout r=new LinearLayout(a);r.setBaselineAligned(false);
            LinearLayout.LayoutParams rp=new LinearLayout.LayoutParams(-1,-2);if(i>0)rp.topMargin=dp(14);
            grid.addView(r,rp);
            for(int k=0;k<cols;k++){
                LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-1,1);if(k>0)p.setMarginStart(dp(14));
                if(i+k<tiles.size())r.addView(tiles.get(i+k),p);else r.addView(new Space(a),p);
            }
        }
        return grid;
    }
    /** قوس الشمس: الشروق في البداية (يمين بالعربي) والغروب في النهاية، والنقطة مكانها الآن */
    private static final class SunArc extends View{
        private final float f;private final boolean up,rtl;
        private final android.graphics.Paint arc=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG),
                line=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG),dot=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        SunArc(android.content.Context c,float f,boolean up,boolean rtl){
            super(c);this.f=f;this.up=up;this.rtl=rtl;
            float d=c.getResources().getDisplayMetrics().density;
            arc.setStyle(android.graphics.Paint.Style.STROKE);arc.setColor(0x3DFFFFFF);arc.setStrokeWidth(3*d);
            arc.setPathEffect(new android.graphics.DashPathEffect(new float[]{6*d,6*d},0));
            line.setColor(0x30FFFFFF);line.setStrokeWidth(2*d);dot.setColor(0xFFFFD36B);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(android.graphics.Canvas cv){
            float d=getResources().getDisplayMetrics().density,W=getWidth(),base=getHeight()-4*d,pad=12*d;
            float rx=W/2-pad,ry=base-10*d,cx=W/2;
            cv.drawLine(0,base,W,base,line);
            cv.drawArc(new android.graphics.RectF(cx-rx,base-ry,cx+rx,base+ry),180,180,false,arc);
            if(!up)return;
            double th=Math.PI*f;
            float x=(float)(rtl?cx+rx*Math.cos(th):cx-rx*Math.cos(th)),y=(float)(base-ry*Math.sin(th));
            cv.drawCircle(x,y,8*d,dot);
        }
    }
    /** صفحة «المصادر»: كل مرجع ورخصته (MET Norway وGeoNames وجدول الأوقاف الليبي كلها CC BY 4.0) */
    private void sources(JSONObject w){
        PlayerPanel p=new PlayerPanel(a,t("مصادر الطقس والمواقيت","Weather and prayer sources"));
        JSONObject c=get("city");
        int color=0xffdbe4ef;
        p.text(p.content,t("الطقس: MET Norway (api.met.no) · CC BY 4.0","Weather: MET Norway (api.met.no) · CC BY 4.0")+(w==null?"":t(" · آخر تحديث "," · Updated ")+time(w.optLong("time"))),16,color,false);
        p.text(p.content,t("أسماء المدن: GeoNames (geonames.org) · CC BY 4.0","City names: GeoNames (geonames.org) · CC BY 4.0"),16,color,false);
        if(c!=null){
            p.text(p.content,t("مواقيت الصلاة: ","Prayer times: ")+Prayer.source(a,c,en),16,color,false);
            if(c.optBoolean("approx"))p.text(p.content,t("المدينة تقريبية حسب اتصال الإنترنت: فعّل خدمة الموقع في الجهاز أو اختر مدينتك يدويًا.","City is approximate, based on your connection: turn on location or choose it yourself."),16,color,false);
        }
        p.text(p.content,t("الأذكار والأدعية: من القرآن الكريم، ومن أحاديث صحيح البخاري وصحيح مسلم.","Adhkar and supplications: from the Quran and from Sahih al-Bukhari and Sahih Muslim."),16,color,false);
        p.show();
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
    /** المواقيت: العنوان والتاريخ الهجري، بطاقة الصلاة الجاية بالعدّاد وشريط التقدم، والمواقيت الستة. يتجدد كل دقيقة */
    private void prayers(NatDialog d,JSONObject c){
        LinearLayout card=d.findViewById(R.id.wx_prayer),live=d.findViewById(R.id.wx_prayer_live);
        live.removeAllViews();
        long now=System.currentTimeMillis();
        long[] t=c==null?null:Prayer.today(a,c,now);
        card.setVisibility(t==null?View.GONE:View.VISIBLE);
        if(t==null)return;
        int[] ymd=PrayerCalc.cityDay(c.optString("zone"),now);
        label(live,"🕌  "+t("مواقيت الصلاة في ","Prayer times in ")+town(c),19,WHITE,true);
        String hj=hijri(ymd);
        label(live,day(now)+(hj.isEmpty()?"":"  ·  "+hj),14,MUTED,false);
        long[] up=Prayer.next(a,c,now);
        int coming=up!=null&&up[1]==t[(int)up[0]]?(int)up[0]:-1;
        if(up!=null){
            // شريط التقدم: من آخر أذان فات للأذان الجاي (الشروق مش أذان)
            long prev=0;
            for(int off=-1;off<=0;off++){
                long[] x=Prayer.times(a,c,PrayerCalc.addDay(ymd,off));
                for(int i:ADHAN)if(x[i]!=PrayerCalc.NONE&&x[i]<=now&&x[i]>prev)prev=x[i];
            }
            LinearLayout nx=new LinearLayout(a);nx.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable g=new GradientDrawable(en?GradientDrawable.Orientation.LEFT_RIGHT:GradientDrawable.Orientation.RIGHT_LEFT,new int[]{0x2EFFD36B,0x12FFD36B});
            g.setCornerRadius(dp(18));g.setStroke(dp(2),0x8CFFD36B);nx.setBackground(g);
            nx.setPadding(dp(18),dp(10),dp(18),dp(12));
            LinearLayout.LayoutParams np=new LinearLayout.LayoutParams(-1,-2);np.topMargin=dp(10);
            live.addView(nx,np);
            label(nx,t("الصلاة القادمة","Next prayer"),13,0xFFF5E2B0,false);
            LinearLayout line=new LinearLayout(a);line.setGravity(Gravity.CENTER_VERTICAL);nx.addView(line);
            label(line,en?Prayer.EN[(int)up[0]]:Prayer.AR[(int)up[0]],26,GOLD,true);
            TextView at=label(line,prayerTime(up[1],c),18,WHITE,true);at.setTextDirection(View.TEXT_DIRECTION_LTR);at.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); // جنب اسم الصلاة، مش لاصق في العدّاد
            LinearLayout.LayoutParams ap=new LinearLayout.LayoutParams(0,-2,1);ap.setMarginStart(dp(14));at.setLayoutParams(ap);
            label(line,left(up[1]-now),22,WHITE,true); // نفس عدّاد الشريط
            if(prev>0&&up[1]>prev){
                float f=Math.min(1,Math.max(.02f,(float)(now-prev)/(up[1]-prev)));
                LinearLayout bar=new LinearLayout(a);
                GradientDrawable track=new GradientDrawable();track.setColor(0x3D000000);track.setCornerRadius(dp(4));bar.setBackground(track);
                View fillBar=new View(a);
                GradientDrawable fg=new GradientDrawable(en?GradientDrawable.Orientation.LEFT_RIGHT:GradientDrawable.Orientation.RIGHT_LEFT,new int[]{0xFFFFD36B,0xFFFFB23E});
                fg.setCornerRadius(dp(4));fillBar.setBackground(fg);
                bar.addView(fillBar,new LinearLayout.LayoutParams(0,-1,f));
                bar.addView(new Space(a),new LinearLayout.LayoutParams(0,1,1-f));
                LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-1,dp(8));bp.topMargin=dp(10);
                nx.addView(bar,bp);
            }
        }
        LinearLayout row=new LinearLayout(a);row.setBaselineAligned(false);
        GradientDrawable rb=new GradientDrawable();rb.setColor(0x1F000000);rb.setCornerRadius(dp(18));row.setBackground(rb);
        row.setPadding(dp(6),dp(8),dp(6),dp(8));
        LinearLayout.LayoutParams rp=new LinearLayout.LayoutParams(-1,-2);rp.topMargin=dp(10);
        live.addView(row,rp);
        for(int i=0;i<6;i++){
            LinearLayout box=new LinearLayout(a);
            box.setOrientation(LinearLayout.VERTICAL);box.setGravity(Gravity.CENTER);
            boolean on=i==coming;
            if(on){GradientDrawable g=new GradientDrawable();g.setColor(0x33FFD36B);g.setCornerRadius(dp(14));g.setStroke(dp(2),0xFFFFD36B);box.setBackground(g);}
            box.setPadding(0,dp(6),0,dp(6));
            TextView n=label(box,en?Prayer.EN[i]:Prayer.AR[i],16,on?GOLD:MUTED,false);
            TextView v=label(box,t[i]==PrayerCalc.NONE?"--":prayerTime(t[i],c),21,on?GOLD:WHITE,true);
            v.setTextDirection(View.TEXT_DIRECTION_LTR);
            for(TextView x:new TextView[]{n,v}){x.setGravity(Gravity.CENTER);x.setSingleLine(true);}
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);
            p.setMargins(dp(4),0,dp(4),0);
            row.addView(box,p);
        }
    }
    /**
     * شريط الأذكار تحت المواقيت (نفس adhkarTicker في الكمبيوتر): ذكر واحد كل مرة يدخل من اليسار ويمشي لليمين
     * (اتجاه الشريط العربي: أول الكلام يطلع أول)، واللمس يوقفه. لو الحركة مطفية في إعدادات الجهاز: يتبدل كل 12 ثانية.
     * يرجّع اللي يوقفه لمّا اللوحة تتسكر.
     */
    private Runnable ticker(LinearLayout parent){
        LinearLayout box=new LinearLayout(a);box.setGravity(Gravity.CENTER_VERTICAL);
        box.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        GradientDrawable bg=new GradientDrawable();bg.setColor(0x590B5D3B);bg.setStroke(dp(1),0x595FD39A);bg.setCornerRadius(dp(27));box.setBackground(bg);
        box.setPadding(dp(14),0,dp(14),0);
        LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-1,dp(52));bp.topMargin=dp(12);
        parent.addView(box,bp);
        label(box,"📿",20,WHITE,false);
        FrameLayout lane=new FrameLayout(a);lane.setClipChildren(true);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-1,1);lp.setMarginStart(dp(10));
        box.addView(lane,lp);
        TextView line=label(null,"",17,WHITE,true);
        line.setSingleLine(true);line.setGravity(Gravity.CENTER_VERTICAL);line.setTextDirection(View.TEXT_DIRECTION_RTL);
        lane.addView(line,new FrameLayout.LayoutParams(-2,-1,Gravity.LEFT|Gravity.CENTER_VERTICAL));
        if(adhkarAt<0)adhkarAt=new Random().nextInt(Adhkar.LIST.length);
        boolean still=false;
        try{still=android.provider.Settings.Global.getFloat(a.getContentResolver(),android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,1f)==0f;}catch(Throwable ignored){}
        final boolean noMotion=still;
        android.animation.ValueAnimator[] anim={null};
        boolean[] stopped={false};
        Runnable[] next={null};
        next[0]=()->{
            if(stopped[0]||!line.isAttachedToWindow())return;
            String[] item=Adhkar.LIST[adhkarAt];adhkarAt=(adhkarAt+1)%Adhkar.LIST.length;
            android.text.SpannableString s=new android.text.SpannableString(item[0]+"   — "+item[1]);
            int at=item[0].length()+3;
            s.setSpan(new android.text.style.ForegroundColorSpan(0xFFB8F0D2),at,s.length(),0);
            s.setSpan(new android.text.style.RelativeSizeSpan(.8f),at,s.length(),0);
            line.setText(s);
            if(noMotion){
                line.setSingleLine(false);line.setMaxLines(2);line.setEllipsize(android.text.TextUtils.TruncateAt.END);
                line.setLayoutParams(new FrameLayout.LayoutParams(-1,-1));line.setTranslationX(0);
                line.postDelayed(next[0],12000);return;
            }
            line.measure(View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED),View.MeasureSpec.makeMeasureSpec(lane.getHeight(),View.MeasureSpec.EXACTLY));
            int tw=line.getMeasuredWidth(),lw=lane.getWidth();
            line.setLayoutParams(new FrameLayout.LayoutParams(tw,-1,Gravity.LEFT|Gravity.CENTER_VERTICAL));
            android.animation.ValueAnimator va=android.animation.ValueAnimator.ofFloat(-tw,lw);
            va.setInterpolator(new android.view.animation.LinearInterpolator());
            va.setDuration(Math.max(8000,(long)((tw+lw)/(a.getResources().getDisplayMetrics().density*55)*1000)));
            va.addUpdateListener(x->line.setTranslationX((float)x.getAnimatedValue()));
            va.addListener(new android.animation.AnimatorListenerAdapter(){
                boolean cancelled;
                @Override public void onAnimationCancel(android.animation.Animator x){cancelled=true;}
                @Override public void onAnimationEnd(android.animation.Animator x){if(!cancelled)line.post(next[0]);}
            });
            anim[0]=va;va.start();
        };
        // اللمس يوقف الذكر لين يرفع صبعه
        box.setOnTouchListener((v,e)->{
            android.animation.ValueAnimator va=anim[0];
            if(va==null)return false;
            if(e.getAction()==MotionEvent.ACTION_DOWN)va.pause();
            else if(e.getAction()==MotionEvent.ACTION_UP||e.getAction()==MotionEvent.ACTION_CANCEL)va.resume();
            return true;
        });
        lane.post(next[0]); // بعد ما يتقاس عرض الشريط
        return ()->{stopped[0]=true;if(anim[0]!=null)anim[0].cancel();line.removeCallbacks(next[0]);};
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
