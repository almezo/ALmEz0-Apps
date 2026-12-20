package com.almezo.servers.nat;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.*;
import android.widget.*;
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
        shell.setBackground(shape(0xff0b1524,0xff32495e));
        shell.setPadding(dp(20),dp(12),dp(20),dp(15));
        LinearLayout head=row(shell);
        text(head,title,23,0xffffffff,true);
        button(head,t("إغلاق","Close"),false,this::dismiss);
        status=text(shell,"",16,0xff9bf3d9,false);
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
        View decor=a.getWindow().getDecorView();
        getWindow().setLayout(Math.min(dp(1000),(int)(decor.getWidth()*.94)),(int)(decor.getHeight()*.93));
    }
    String t(String ar,String other){return en?other:ar;}
    int dp(int units){return Math.round(units*a.getResources().getDisplayMetrics().density);}
    boolean active(){return isShowing()&&!a.isFinishing()&&!a.isDestroyed();}
    void message(String s){status.setText(s);status.setVisibility(s.isEmpty()?View.GONE:View.VISIBLE);}
    static GradientDrawable shape(int bg,int edge){
        GradientDrawable g=new GradientDrawable();
        g.setCornerRadius(16);g.setColor(bg);g.setStroke(2,edge);
        return g;
    }
    static StateListDrawable outline(int bg){
        StateListDrawable s=new StateListDrawable();
        s.addState(new int[]{android.R.attr.state_focused},shape(0xff376c83,Color.WHITE));
        s.addState(new int[]{android.R.attr.state_pressed},shape(0xff376c83,Color.WHITE));
        s.addState(new int[]{},shape(bg,0xff40576c));
        return s;
    }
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
        v.setText(value);v.setTextColor(color);v.setTextSize(size);
        if(size>=18)v.setTypeface(Typeface.DEFAULT_BOLD);
        place(parent,v,flex);
        return v;
    }
    TextView button(LinearLayout parent,String label,boolean on,Runnable run){
        TextView v=text(parent,label,17,Color.WHITE,parent!=content);
        v.setBackground(outline(on?0xff086654:0xff16273b));
        v.setMinHeight(dp(53));v.setPadding(dp(10),dp(7),dp(10),dp(7));
        v.setGravity(Gravity.CENTER);v.setFocusable(true);
        v.setOnClickListener(x->run.run());
        return v;
    }
    EditText search(LinearLayout line,String hint){
        EditText e=new EditText(a);
        e.setTextSize(18);e.setTextColor(Color.WHITE);e.setHintTextColor(0xffabc0d0);
        e.setHint(hint);e.setSingleLine(true);e.setBackground(outline(0xff101d2b));
        e.setPadding(dp(12),dp(8),dp(12),dp(8));e.setMinHeight(dp(54));
        e.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(50)});
        e.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,WRAP_CONTENT,2);
        p.setMargins(dp(4),dp(4),dp(4),dp(4));line.addView(e,p);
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
