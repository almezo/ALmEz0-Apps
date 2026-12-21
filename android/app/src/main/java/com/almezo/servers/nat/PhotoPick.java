package com.almezo.servers.nat;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * شاشة شفافة تفتح منتقي الصور حق الجهاز وترجّع الصورة المختارة كنسخة في ذاكرة التطبيق المؤقتة.
 * النسخة تخلي القراءة تشتغل حتى بعد ما صلاحية المنتقي تنتهي. منتقي الصور يختلف من جهاز لجهاز:
 * نجرّبو منتقي الملفات حق أندرويد، وبعده «اختيار محتوى» (معارض الصور ومديري الملفات في البوكسات).
 */
public final class PhotoPick extends Activity {
    interface Done { void picked(Uri photo); }
    /** null = ما فيش برنامج يختار صور في الجهاز. */
    private static Done pending;
    private static final int REQ = 7301;
    /** صور أكبر من هذا ما نقبلوهاش (ذاكرة البوكسات). */
    private static final long MAX_BYTES = 40L * 1024 * 1024;

    /** يفتح المنتقي. done يتنادى دايماً على الخيط الرئيسي: بالصورة، أو null لو ما اختارش/ما فيش منتقي. */
    static void open(Activity a, Done done) {
        pending = done;
        a.startActivity(new Intent(a, PhotoPick.class));
    }

    /** في الجهاز برنامج يقدر يختار صورة؟ (بوكسات أندرويد 7 أحياناً ما فيهاش). */
    static boolean available(Activity a) {
        return intent(true).resolveActivity(a.getPackageManager()) != null
                || intent(false).resolveActivity(a.getPackageManager()) != null;
    }

    private static Intent intent(boolean document) {
        Intent i = new Intent(document ? Intent.ACTION_OPEN_DOCUMENT : Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("image/*");
        return i;
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) return; // رجعنا بعد ما النظام سكّر الشاشة: النتيجة جاية في onActivityResult
        for (boolean document : new boolean[]{true, false}) {
            Intent i = intent(document);
            if (i.resolveActivity(getPackageManager()) == null) continue;
            try { startActivityForResult(i, REQ); return; } catch (ActivityNotFoundException | SecurityException ignored) { }
        }
        finishWith(null);
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) { finishWith(null); return; }
        PlayerPanel.IO.execute(() -> {
            Uri copy = null;
            File out;
            try { out = File.createTempFile("photo-theme-pick", null, getCacheDir()); } // ملف لكل اختيار
            catch (java.io.IOException e) { runOnUiThread(() -> finishWith(null)); return; }
            try (InputStream in = getContentResolver().openInputStream(uri); OutputStream o = new FileOutputStream(out)) {
                if (in == null) throw new java.io.IOException();
                byte[] buf = new byte[64 * 1024];
                long total = 0;
                for (int n; (n = in.read(buf)) > 0; ) {
                    total += n;
                    if (total > MAX_BYTES) throw new java.io.IOException("too big");
                    o.write(buf, 0, n);
                }
                copy = Uri.fromFile(out);
            } catch (Exception e) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
            }
            Uri done = copy;
            runOnUiThread(() -> finishWith(done));
        });
    }

    private void finishWith(Uri photo) {
        Done d = pending;
        pending = null;
        finish();
        overridePendingTransition(0, 0);
        if (d != null) d.picked(photo);
        else if (photo != null && "file".equals(photo.getScheme()) && photo.getPath() != null) {
            // ما فيش حد يستنّى الصورة (النظام سكّر الشاشة وفتحها من جديد): النسخة ما تقعدش في الجهاز
            //noinspection ResultOfMethodCallIgnored
            new File(photo.getPath()).delete();
        }
    }
}
