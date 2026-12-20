package com.almezo.servers.nat;

import android.app.Activity;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.*;
import com.almezo.servers.R;
import org.json.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.zip.GZIPInputStream;
import static com.almezo.servers.nat.PlayerPanel.*;

final class WeatherPanel {
    private final Activity a;
    private final TextView clock,date,summary;
    private final SharedPreferences prefs;
    private final boolean en;
    private final SharedPreferences.OnSharedPreferenceChangeListener listener=(p,k)->render();
    private PlayerPanel panel;
    private static final Set<String> pending=Collections.synchronizedSet(new HashSet<>());
    private static final String MET="https://api.met.no/weatherapi/locationforecast/2.0/compact";
    private boolean running;
    private int request;
    WeatherPanel(Activity a, TextView clock,TextView date) {
        this.a=a;this.clock=clock;this.date=date;summary=a.findViewById(R.id.nav_weather);
        prefs=a.getSharedPreferences("player-weather",0);en=Lang.isEnglish(a);
    }
    void start(){running=true;prefs.registerOnSharedPreferenceChangeListener(listener);}
    void stop(){running=false;prefs.unregisterOnSharedPreferenceChangeListener(listener);}
    private String t(String ar,String other){return en?other:ar;}
    private boolean on(String key){return prefs.getBoolean(key,false);}
    private JSONObject get(String key){
        try{return new JSONObject(prefs.getString(key,""));}catch(Exception e){return null;}
    }
    private String city(JSONObject c) {
        String country=c.optString("country");
        if(country.length()==2)country=new Locale("",country).getDisplayCountry(new Locale(en?"en":"ar"));
        return (!en&&!c.optString("ar").isEmpty()?c.optString("ar"):c.optString("en"))+" · "+country;
    }
    private String format(long ms,String pattern,JSONObject c) {
        SimpleDateFormat fmt=new SimpleDateFormat(pattern,Locale.US);
        if(on("cityTime")&&c!=null&&!c.optString("zone").isEmpty())fmt.setTimeZone(TimeZone.getTimeZone(c.optString("zone")));
        return fmt.format(new Date(ms)).replace("AM",t("صباحاً","AM")).replace("PM",t("مساءً","PM"));
    }
    private String temp(double n){return Math.round(on("f")?n*1.8+32:n)+(on("f")?"°F":"°C");}
    private String symbol(String code){
        if(code.contains("thunder"))return "⚡";
        if(code.contains("rain"))return "☔";
        if(code.contains("snow")||code.contains("sleet"))return "❄";
        if(code.contains("cloud")||code.contains("fog"))return "☁";
        return code.contains("night")?"☾":"☀";
    }
    private String key(JSONObject c){return c==null?"":c.optString("lat")+","+c.optString("lon")+"|"+c.optString("zone");}
    private JSONObject recent(JSONObject c){
        JSONObject w=get("forecast");
        if(c==null||w==null||!key(c).equals(w.optString("key"))||System.currentTimeMillis()-w.optLong("time")>21600000)return null;
        return w;
    }
    void render(){
        if(!running)return;
        JSONObject c=get("city"),w=recent(c);
        long now=System.currentTimeMillis();
        clock.setText(format(now,on("h24")?"HH:mm":"hh:mm a",c));
        date.setText(format(now,"dd/MM/yyyy",c));
        String line=c==null?t("اختر مدينتك للطقس","Choose city for weather"):on("noPlace")?"":city(c);
        if(w!=null&&!on("noTemp"))line=symbol(w.optString("icon"))+" "+temp(w.optDouble("temp"))+(now>w.optLong("until")?" *  ":"  ")+line;
        summary.setVisibility(on("hide")||line.isEmpty()?View.GONE:View.VISIBLE);
        summary.setText(line);
        if(c!=null&&(!on("hide")||panel!=null)&&(w==null||now>w.optLong("until"))&&now>prefs.getLong("retry",0)){
            String id=key(c);
            if(pending.add(id)) IO.execute(()->{
                JSONObject result=null;
                try {result=forecast(c,id);} catch(Exception ignored){}
                JSONObject data=result;
                a.runOnUiThread(()->{
                    pending.remove(id);
                    if(!id.equals(key(get("city"))))return;
                    if(data!=null)prefs.edit().putString("forecast",data.toString()).remove("retry").apply();
                    else prefs.edit().putLong("retry",System.currentTimeMillis()+300000).apply();
                    if(panel!=null&&panel.active())details(panel);
                });
            });
        }
    }
    private static JSONObject forecast(JSONObject c,String id)throws Exception{
        long[] expiry={0};
        double lat=c.getDouble("lat"),lon=c.getDouble("lon");
        if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180))throw new IOException();
        String url=MET+String.format(Locale.US,"?lat=%.2f&lon=%.2f",lat,lon);
        JSONArray rows=json(fetch(url,512000,expiry)).getJSONObject("properties").getJSONArray("timeseries");
        SimpleDateFormat utc=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'",Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        SimpleDateFormat day=new SimpleDateFormat("yyyy-MM-dd",Locale.US);
        if(!c.optString("zone").isEmpty())day.setTimeZone(TimeZone.getTimeZone(c.optString("zone")));
        long now=System.currentTimeMillis(),diff=Long.MAX_VALUE;
        String today=day.format(new Date(now));
        Map<String,double[]> days=new LinkedHashMap<>();
        JSONObject result=new JSONObject();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i),data=row.getJSONObject("data");
            Date stamp=utc.parse(row.getString("time"));
            String d=day.format(stamp);
            JSONObject details=data.getJSONObject("instant").getJSONObject("details");
            double temp=details.getDouble("air_temperature");
            if(d.compareTo(today)>=0){
                if(days.size()>=5&&!days.containsKey(d))break;
                double[] minmax=days.get(d);
                if(minmax==null)days.put(d,new double[]{temp,temp});
                else {minmax[0]=Math.min(minmax[0],temp);minmax[1]=Math.max(minmax[1],temp);}
            }
            long distance=Math.abs(stamp.getTime()-now);
            if(distance<diff){
                diff=distance;
                result.put("temp",temp).put("humidity",details.getDouble("relative_humidity")).put("wind",details.getDouble("wind_speed"));
                result.put("icon",data.has("next_1_hours")?data.getJSONObject("next_1_hours").getJSONObject("summary").optString("symbol_code"):"");
            }
        }
        if(diff>10800000||days.isEmpty())throw new IOException();
        JSONArray list=new JSONArray();
        for(Map.Entry<String,double[]> e:days.entrySet()){
            list.put(new JSONArray().put(e.getKey().substring(8)+"/"+e.getKey().substring(5,7)).put(e.getValue()[0]).put(e.getValue()[1]));
        }
        return result.put("days",list).put("time",now).put("key",id).put("until",Math.max(now+1800000,expiry[0]));
    }
    private LinearLayout info;
    private void details(PlayerPanel p){
        info.removeAllViews();
        JSONObject c=get("city"),w=recent(c);
        if(c==null)return;
        p.text(info,city(c)+(c.optBoolean("approx")?t(" (تقريبي)"," (approx.)"):""),20,0xffffffff,false);
        if(w==null){
            p.text(info,pending.contains(key(c))?t("جارٍ تحديث الطقس","Loading…"):t("الطقس غير متاح الآن","Weather unavailable"),16,0xffffbe9b,false);
            return;
        }
        p.text(info,symbol(w.optString("icon"))+" "+temp(w.optDouble("temp"))+t("   الرطوبة ","   Humidity ")+Math.round(w.optDouble("humidity"))+"%"+
                t("   الرياح ","   Wind ")+Math.round(3.6*w.optDouble("wind"))+" km/h   "+
                (System.currentTimeMillis()>w.optLong("until")?t("* محفوظ ","* Cached "):t("آخر تحديث ","Updated "))+format(w.optLong("time"),"HH:mm",c),16,0xffaff7e2,false);
        LinearLayout r=p.row(info);
        JSONArray days=w.optJSONArray("days");
        for(int i=0;days!=null&&i<days.length();i++){
            JSONArray day=days.optJSONArray(i);
            TextView v=p.text(r,day.optString(0)+"\n"+temp(day.optDouble(1))+" – "+temp(day.optDouble(2)),16,0xffffffff,true);
            v.setGravity(android.view.Gravity.CENTER);v.setBackground(shape(0xff183146,0xff345068));
        }
    }
    private void select(JSONObject c){
        ++request;
        prefs.edit().putString("city",c==null?null:c.toString()).remove("forecast").remove("retry").putBoolean("hide",false).apply();
        render();show();
    }
    private static String norm(String s){
        return s.trim().toLowerCase(Locale.US).replace('أ','ا').replace('إ','ا').replace('آ','ا').replace('ة','ه');
    }
    private List<JSONObject> search(String term,int token)throws Exception {
        List<JSONObject> first=new ArrayList<>(),rest=new ArrayList<>();
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(new GZIPInputStream(a.getAssets().open("cities.bin")),"UTF-8"))){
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
    private void locate(PlayerPanel p) {
        new android.app.AlertDialog.Builder(a).setMessage(t("تحديد تقريبي مرة واحدة عبر عنوان الإنترنت باستخدام ipapi.is. قد يؤثر VPN على النتيجة. بدون GPS.","Detect once via IP using ipapi.is. VPN can affect accuracy. No GPS."))
            .setNegativeButton(android.R.string.cancel,null).setPositiveButton(android.R.string.ok,(d,v)->{
                int token=++request;
                p.message(t("جارٍ التحديد…","Locating…"));
                IO.execute(()->{
                    try{
                        JSONObject data=json(fetch("https://api.ipapi.is/",64000,null));
                        JSONObject raw=data.has("location")?data.getJSONObject("location"):data;
                        JSONObject c=new JSONObject().put("en",raw.getString("city")).put("country",raw.optString("country_code",raw.optString("country")))
                                .put("zone",raw.optString("timezone")).put("approx",true);
                        double lat=raw.getDouble(raw.has("latitude")?"latitude":"lat"), lon=raw.getDouble(raw.has("longitude")?"longitude":"lon");
                        if(Math.abs(lat)>90||Math.abs(lon)>180||c.getString("en").isEmpty())throw new IOException();
                        c.put("lat",Math.round(lat*100)/100d).put("lon",Math.round(lon*100)/100d);
                        a.runOnUiThread(()->{if(p.active()&&token==request)select(c);});
                    }catch(Exception e){a.runOnUiThread(()->{if(p.active()&&token==request)p.message(t("اختر المدينة يدوياً","Select a city manually"));});}
                });
            }).show();
    }
    void show(){
        if(panel!=null)panel.dismiss();
        PlayerPanel p=new PlayerPanel(a,t("الساعة والطقس","Time & weather"));
        panel=p;
        p.setOnDismissListener(d->{if(panel==p){panel=null;++request;}});
        info=new LinearLayout(a);info.setOrientation(LinearLayout.VERTICAL);p.content.addView(info);
        // فتح اللوحة محاولة جديدة ولو فشل التحديث قبل قليل
        prefs.edit().remove("retry").apply();
        render();details(p);
        LinearLayout controls=p.row(p.content);
        EditText field=p.search(controls,t("ابحث بالعربية أو الإنجليزية","Search by city"));
        LinearLayout results=new LinearLayout(a);results.setOrientation(LinearLayout.VERTICAL);p.content.addView(results);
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
                    p.message(matches.isEmpty()?t("جرّب مدينة قريبة","Try a nearby city"):"");
                    for(JSONObject c:matches)p.button(p.row(results),city(c),false,()->select(c));
                    if(!matches.isEmpty())results.getChildAt(0).requestFocus();
                });
            });
        };
        field.setOnEditorActionListener((v,action,e)->{search.run();return true;});
        p.button(controls,t("بحث","Search"),true,search);
        p.button(controls,t("تحديد تقريبي","Detect city"),false,()->locate(p));
        if(get("city")!=null)p.button(controls,t("مسح المدينة","Forget city"),false,()->select(null));
        LinearLayout line=p.row(p.content);
        String[][] options={{"h24","24 ساعة","24 hours"},{"f","فهرنهايت","Fahrenheit"},{"cityTime","توقيت المدينة","City time"},
            {"hide","إخفاء الطقس والموقع","Hide weather & city"},{"noPlace","إخفاء المدينة","Hide city"},{"noTemp","إخفاء الحرارة","Hide temperature"}};
        for(int i=0;i<options.length;i++){
            if(i==3)line=p.row(p.content);
            String[] o=options[i];
            p.button(line,(on(o[0])?"✓ ":"")+t(o[1],o[2]),on(o[0]),()->{
                prefs.edit().putBoolean(o[0],!on(o[0])).apply();show();
            });
        }
        p.text(p.content,t("اختيار مدينة يرسل إحداثيات وسطها إلى خدمة الطقس. المدى اليومي محسوب من الساعات المتاحة.","City coordinates go to the forecast provider. Ranges use available hours."),15,0xffb4c7da,false);
        TextView credits=p.text(p.content,"MET Norway • GeoNames • CC BY 4.0\nhttps://api.met.no/     https://www.geonames.org/     https://creativecommons.org/licenses/by/4.0/",14,0xff9ed4ff,false);
        android.text.util.Linkify.addLinks(credits,android.text.util.Linkify.WEB_URLS);
        p.show();
    }
}
