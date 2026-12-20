package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.view.*;
import android.widget.*;
import com.almezo.servers.R;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

import static android.view.ViewGroup.LayoutParams.*;

final class PlayerPanel extends NatDialog {
    static final ExecutorService IO = Executors.newFixedThreadPool(4);
    final Activity a;
    final LinearLayout content;
    final TextView status;
    final boolean en;
    PlayerPanel(Activity a,String title) {
        super(a);
        this.a=a;
        en=Lang.isEnglish(a);
        LinearLayout shell=new LinearLayout(a);
        shell.setOrientation(LinearLayout.VERTICAL);
        shell.setLayoutDirection(en?View.LAYOUT_DIRECTION_LTR:View.LAYOUT_DIRECTION_RTL);
        shell.setBackgroundResource(R.drawable.nat_sky_night);
        shell.setPadding(dp(43),dp(17),dp(43),0);
        LinearLayout head=row(shell);
        text(head,title,25,0xffffffff,true);
        button(head,t("رجوع","Back"),false,this::dismiss);
        status=text(shell,"",18,0xffffd98a,false);
        status.setVisibility(View.GONE);
        ScrollView scroll=new ScrollView(a);
        scroll.setClipToPadding(false);
        scroll.setPadding(dp(5),dp(5),dp(5),dp(8));
        shell.addView(scroll,new LinearLayout.LayoutParams(MATCH_PARENT,0,1));
        content=new LinearLayout(a);
        content.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(content,new ScrollView.LayoutParams(MATCH_PARENT,WRAP_CONTENT));
        setContentView(shell);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }
    @Override public void show(){
        if(a.isFinishing()||a.isDestroyed())return;
        super.show();
        getWindow().setLayout(MATCH_PARENT,MATCH_PARENT);
    }
    String t(String ar,String other){return en?other:ar;}
    int dp(int units){return Math.round(units*a.getResources().getDisplayMetrics().density);}
    boolean active(){return isShowing()&&!a.isFinishing()&&!a.isDestroyed();}
    void message(String s){status.setText(s);status.setVisibility(s.isEmpty()?View.GONE:View.VISIBLE);}
    LinearLayout row(LinearLayout parent){
        LinearLayout r=new LinearLayout(a);
        r.setGravity(Gravity.CENTER_VERTICAL);
        parent.addView(r,new LinearLayout.LayoutParams(MATCH_PARENT,WRAP_CONTENT));
        return r;
    }
    void place(LinearLayout parent,View v,boolean flex){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(flex?0:WRAP_CONTENT,WRAP_CONTENT,flex?1:0);
        p.setMargins(dp(5),dp(5),dp(5),dp(5));
        parent.addView(v,p);
    }
    TextView text(LinearLayout parent,String value,int size,int color,boolean flex){
        TextView v=new TextView(a);
        v.setText(value);v.setTextColor(color);v.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,dp(size));
        v.setIncludeFontPadding(false);v.setLineSpacing(0,1.25f);
        Ui.font(v,size>=18?R.font.tajawal_extrabold:R.font.tajawal_bold);
        place(parent,v,flex);
        return v;
    }
    TextView button(LinearLayout parent,String label,boolean main,Runnable run){
        return button(text(parent,label,17,Color.WHITE,false),main,run);
    }
    /** سطر بعرض الشاشة في قائمة نتائج. */
    TextView item(LinearLayout parent,String label,Runnable run){
        TextView v=button(text(row(parent),label,20,Color.WHITE,true),false,run);
        v.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        return v;
    }
    private TextView button(TextView v,boolean main,Runnable run){
        v.setBackgroundResource(main?R.drawable.nat_use:R.drawable.nat_pill_soft);
        if(main)v.setTextColor(0xff0a0e16);else v.setTextColor(a.getResources().getColorStateList(R.color.nat_on_pill));
        v.setMinHeight(dp(48));v.setPadding(dp(20),0,dp(20),0);
        v.setGravity(Gravity.CENTER);v.setFocusable(true);
        v.setOnClickListener(x->run.run());
        return v;
    }
    EditText search(LinearLayout line,String hint){
        EditText e=new EditText(a);
        e.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,dp(19));e.setTextColor(Color.WHITE);e.setHintTextColor(0xffa9b6c8);
        Ui.font(e,R.font.tajawal_bold);
        e.setHint(hint);e.setSingleLine(true);e.setBackgroundResource(R.drawable.nat_field);
        e.setPadding(dp(20),0,dp(20),0);e.setMinHeight(dp(48));e.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        e.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(50)});
        e.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH|android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,WRAP_CONTENT,2);
        p.setMargins(dp(5),dp(5),dp(5),dp(5));line.addView(e,p);
        return e;
    }
    static byte[] read(InputStream source,int max)throws IOException{
        try(InputStream in=source;ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] b=new byte[16384];int len;
            while((len=in.read(b))!=-1){
                if(bytes.size()+len>max)throw new IOException("size");
                bytes.write(b,0,len);
            }
            return bytes.toByteArray();
        }
    }
    static byte[] fetch(String url,int max,long[] expiry)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
        c.setRequestProperty("User-Agent","ALmEz0Player/2.2 (+https://almezo.store)");
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(6500);c.setReadTimeout(12000);
        try{
            if(c.getResponseCode()!=200||c.getContentLength()>max)throw new IOException();
            if(expiry!=null)expiry[0]=c.getExpiration();
            return read(c.getInputStream(),max);
        }finally{c.disconnect();}
    }
    static JSONObject json(byte[] bytes)throws Exception{return new JSONObject(new String(bytes,StandardCharsets.UTF_8));}
}
