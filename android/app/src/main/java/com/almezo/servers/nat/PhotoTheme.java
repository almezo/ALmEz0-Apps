package com.almezo.servers.nat;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * «ثيم من صورتك» (طلب المالك 21/12/2026): العميل يختار صورة وحدة، والبرنامج يبني منها الثيم كامل:
 * الخلفية = الصورة، والبطاقات الثلاثة = ثلاث قصّات مختلفة منها (الأماكن اللي فيها تفاصيل أكثر)
 * بلمسة لون خفيفة مختلفة لكل بطاقة، واللون الأساسي من ألوان الصورة نفسها. يقدر يبدّل صورة أي بطاقة.
 * الصور تقعد في جهازه بس (نفس مجلد صور الثيمات، باسم بصمتها SHA-256)، وما تطلعش لأي سيرفر.
 */
final class PhotoTheme {
    static final int MAX = 3;
    static final String PREFIX = "mine-";
    private static final String KEY = "mine";
    /** مقاسات صور الثيمات من الموقع نفسها. */
    private static final int BG_W = 1920, BG_H = 1080, BG_LW = 1280, BG_LH = 720;
    private static final int CARD_W = 640, CARD_H = 760, CARD_LW = 400, CARD_LH = 475, THUMB_W = 480, THUMB_H = 270;
    /** الصورة الأصلية تتصغّر لهذا قبل أي شغل (ذاكرة البوكسات الضعيفة). */
    private static final int MAX_SIDE = 2400;

    private PhotoTheme() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("player-themes", 0); }

    /** المسودّة المعروضة في مكتبة الثيمات الآن: تنظيف المكتبة ما يمسحش صورها. */
    static volatile JSONObject draft;

    /**
     * كل شغل ملفات الثيمات (بناء، تبديل، حذف، تنظيف المكتبة) على خيط واحد بالدور: التنظيف ما يقدرش
     * يمسح صور ثيم لسه يتبني، والحذف ما يعلّقش الشاشة على البوكسات اللي تخزينها بطيء.
     */
    static final java.util.concurrent.ExecutorService FILES = java.util.concurrent.Executors.newSingleThreadExecutor();

    static boolean mine(JSONObject t) { return t != null && t.optString("id").startsWith(PREFIX); }

    /** ثيمات العميل المحفوظة (الأحدث أولاً). */
    static List<JSONObject> list(Context c) {
        List<JSONObject> l = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(c).getString(KEY, "[]"));
            for (int i = 0; i < a.length(); i++) if (mine(a.optJSONObject(i))) l.add(a.getJSONObject(i));
        } catch (JSONException ignored) { }
        return l;
    }

    private static void save(Context c, List<JSONObject> l) {
        JSONArray a = new JSONArray();
        for (JSONObject t : l) a.put(t);
        prefs(c).edit().putString(KEY, a.toString()).apply();
    }

    /**
     * يحذف ثيم من ثيمات العميل: من القائمة فوراً، وصوره بعدها على خيط الملفات
     * (صورة يستعملها ثيم ثاني من ثيماته أو المسودّة تبقى).
     */
    static void delete(Context c, JSONObject t) {
        List<JSONObject> l = list(c), keep = new ArrayList<>();
        for (JSONObject x : l) if (!x.optString("id").equals(t.optString("id"))) keep.add(x);
        save(c, keep);
        List<JSONObject> old = files(t);
        Context app = c.getApplicationContext();
        FILES.execute(() -> dropUnused(app, old));
    }

    /** كل صور الثيم (بالحجمين + المصغّرة). */
    static List<JSONObject> files(JSONObject t) {
        List<JSONObject> l = new ArrayList<>(ThemeStore.parts(t, false));
        l.addAll(ThemeStore.parts(t, true));
        if (t.optJSONObject("thumb") != null) l.add(t.optJSONObject("thumb"));
        return l;
    }

    // ------------------------------------------------------------------ البناء

    /**
     * يبني ثيم جديد من صورة كمسودّة (صوره محفوظة، لكن الثيم مش في القائمة): يتحفظ بـ commit لما العميل
     * يضغط «استعمل الثيم»، ولو خرج بلا اعتماد discard يمسح صوره. يرمي استثناء لو الصورة ما تنقراش أو الحد وصل.
     */
    static JSONObject create(Context c, Uri uri) throws Exception {
        List<JSONObject> l = list(c);
        if (l.size() >= MAX) throw new IllegalStateException("max");
        Bitmap src = decode(c, uri);
        List<JSONObject> made = new ArrayList<>(); // لو فشل في النص: الصور اللي انكتبت تنمسح
        try {
            Energy e = new Energy(src);
            int accent = accent(src);
            ThemeStore store = new ThemeStore(c);
            Rect bg = e.best(BG_W / (float) BG_H, new ArrayList<>(), 1f);
            // ثلاث قصّات بمقاس البطاقة: الأحسن، وبعدين أماكن ثانية ما تتكرّرش (وحدة منهم مقرّبة)
            List<Rect> taken = new ArrayList<>();
            float aspect = CARD_W / (float) CARD_H;
            Rect[] cards = new Rect[3];
            float[] zooms = {1f, 1.6f, 1f};
            for (int i = 0; i < 3; i++) {
                cards[i] = e.best(aspect, taken, zooms[i]);
                taken.add(cards[i]);
            }
            int n = nextNumber(l);
            JSONObject t = new JSONObject()
                    .put("id", PREFIX + System.currentTimeMillis())
                    .put("group", "mine")
                    .put("name", "صورتي " + n).put("en", "My photo " + n)
                    .put("note", "ثيم من صورتك، محفوظ في جهازك فقط").put("noteEn", "Made from your photo, kept on this device only")
                    .put("accent", hex(accent))
                    .put("colors", new JSONArray().put(hex(accent)).put("#1b2230").put(hex(accent)))
                    .put("full", new JSONArray().put(put(store, crop(src, bg, BG_W, BG_H, 0, 0f), made)))
                    .put("lite", new JSONArray().put(put(store, crop(src, bg, BG_LW, BG_LH, 0, 0f), made)))
                    .put("thumb", put(store, crop(src, bg, THUMB_W, THUMB_H, 0, 0f), made));
            JSONArray full = new JSONArray(), lite = new JSONArray();
            for (int i = 0; i < 3; i++) {
                int tint = shift(accent, i == 0 ? 0f : i == 1 ? 32f : -32f);
                full.put(put(store, crop(src, cards[i], CARD_W, CARD_H, tint, 0.16f), made));
                lite.put(put(store, crop(src, cards[i], CARD_LW, CARD_LH, tint, 0.16f), made));
            }
            t.put("cards", new JSONObject().put("full", full).put("lite", lite));
            draft = t; // من هنا (قبل ما يرجع للشاشة) تنظيف المكتبة يعرف إن صورها مستعملة
            return t;
        } catch (Exception | Error e) {
            dropUnused(c, made);
            throw e;
        } finally {
            src.recycle();
        }
    }

    /** المسودّة تولّي ثيم محفوظ (أو تتحدّث لو كانت محفوظة). */
    static void commit(Context c, JSONObject t) {
        List<JSONObject> l = list(c);
        boolean found = false;
        for (int i = 0; i < l.size(); i++) if (l.get(i).optString("id").equals(t.optString("id"))) { l.set(i, t); found = true; }
        if (!found) l.add(0, t);
        save(c, l);
    }

    /**
     * مسودّة ما اعتمدهاش: صورها تنمسح على خيط الملفات (إلا اللي يستعملها ثيم محفوظ أو المسودّة الحالية).
     */
    static void discard(Context c, JSONObject t) {
        if (t == null) return;
        JSONObject d = draft;
        if (d != null && d.optString("id").equals(t.optString("id"))) draft = null;
        List<JSONObject> old = files(t);
        Context app = c.getApplicationContext();
        FILES.execute(() -> dropUnused(app, old));
    }

    private static void dropUnused(Context c, List<JSONObject> old) {
        java.util.Set<String> used = new java.util.HashSet<>();
        for (JSONObject x : list(c)) for (JSONObject p : files(x)) used.add(p.optString("id"));
        // المسودّة المعروضة الآن (نفس الصورة مرتين = نفس البصمة ونفس الملف)
        JSONObject d = draft;
        if (d != null) for (JSONObject p : files(d)) used.add(p.optString("id"));
        // الثيم المستعمل على الشاشة: صوره ما تنمسحش هنا (تنظيف المكتبة يمسحها بعد ما يتبدّل)
        try {
            JSONObject active = new JSONObject(prefs(c).getString("active", "{}"));
            if (active.optJSONObject("cards") != null) for (JSONObject p : files(active)) used.add(p.optString("id"));
        } catch (JSONException ignored) { }
        ThemeStore store = new ThemeStore(c);
        for (JSONObject p : old) if (!used.contains(p.optString("id"))) {
            try { //noinspection ResultOfMethodCallIgnored
                store.file(p).delete(); } catch (Exception ignored) { }
        }
    }

    /**
     * يغيّر صورة بطاقة وحدة (0 مباشر، 1 أفلام، 2 مسلسلات) بصورة ثانية، ويرجّع الثيم بعد التعديل.
     * ثيم محفوظ يتحفظ بالتعديل، والمسودّة تبقى مسودّة.
     */
    static JSONObject replaceCard(Context c, JSONObject t, int card, Uri uri, boolean current) throws Exception {
        Bitmap src = decode(c, uri);
        try {
            List<JSONObject> made = new ArrayList<>();
            Rect r = new Energy(src).best(CARD_W / (float) CARD_H, new ArrayList<>(), 1f);
            ThemeStore store = new ThemeStore(c);
            int tint = shift(Color.parseColor(t.optString("accent", "#c01f3c")), card == 0 ? 0f : card == 1 ? 32f : -32f);
            JSONObject next = new JSONObject(t.toString());
            JSONObject cards = next.getJSONObject("cards");
            try {
                cards.getJSONArray("full").put(card, put(store, crop(src, r, CARD_W, CARD_H, tint, 0.16f), made));
                cards.getJSONArray("lite").put(card, put(store, crop(src, r, CARD_LW, CARD_LH, tint, 0.16f), made));
            } catch (Exception | Error e) {
                dropUnused(c, made);
                throw e;
            }
            JSONObject d = draft;
            if (d != null && d.optString("id").equals(t.optString("id"))) draft = next; // المسودّة تبقى محمية
            List<JSONObject> l = list(c);
            boolean saved = false;
            for (int i = 0; i < l.size(); i++) if (l.get(i).optString("id").equals(t.optString("id"))) { l.set(i, next); saved = true; }
            if (saved) save(c, l);
            if (current) { // الثيم المستعمل يتبدّل قبل مسح الصورة القديمة (وإلا يبقى يأشّر على ملف ممسوح)
                JSONObject act = new JSONObject(next.toString());
                try { act.put("small", new JSONObject(prefs(c).getString("active", "{}")).optBoolean("small")); } catch (JSONException ignored) { }
                prefs(c).edit().putString("active", act.toString()).commit();
            }
            // الصورة القديمة للبطاقة: تنمسح لو ما عادش حد يستعملها (لا الثيم الجديد ولا غيره)
            List<JSONObject> old = new ArrayList<>(files(t));
            java.util.Set<String> now = new java.util.HashSet<>();
            for (JSONObject p : files(next)) now.add(p.optString("id"));
            List<JSONObject> gone = new ArrayList<>();
            for (JSONObject p : old) if (!now.contains(p.optString("id"))) gone.add(p);
            dropUnused(c, gone);
            return next;
        } finally {
            src.recycle();
        }
    }

    private static int nextNumber(List<JSONObject> l) {
        for (int n = 1; ; n++) {
            boolean used = false;
            for (JSONObject t : l) if (t.optString("name").equals("صورتي " + n)) used = true;
            if (!used) return n;
        }
    }

    /** يقرا الصورة مصغّرة لحد 2400 بكسل، ومعدولة حسب اتجاه الكاميرا (EXIF). */
    static Bitmap decode(Context c, Uri uri) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = c.getContentResolver().openInputStream(uri)) { BitmapFactory.decodeStream(in, null, o); }
        if (o.outWidth <= 0 || o.outHeight <= 0) throw new IOException("not an image");
        int sample = 1;
        // يتصغّر وقت القراءة نفسها (صورة تلفون 4032 بكسل كانت تنقرا كاملة ≈ 46 ميجا ذاكرة)
        while (Math.max(o.outWidth, o.outHeight) / sample > MAX_SIDE) sample *= 2;
        BitmapFactory.Options d = new BitmapFactory.Options();
        d.inSampleSize = sample;
        d.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap b;
        try (InputStream in = c.getContentResolver().openInputStream(uri)) { b = BitmapFactory.decodeStream(in, null, d); }
        if (b == null) throw new IOException("decode");
        int rotate = 0;
        try (InputStream in = c.getContentResolver().openInputStream(uri)) {
            int or = new android.media.ExifInterface(in).getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION, 1);
            rotate = or == 6 ? 90 : or == 3 ? 180 : or == 8 ? 270 : 0;
        } catch (Exception ignored) { }
        float scale = Math.min(1f, MAX_SIDE / (float) Math.max(b.getWidth(), b.getHeight()));
        if (rotate != 0 || scale < 1f) {
            Matrix m = new Matrix();
            m.postScale(scale, scale);
            m.postRotate(rotate);
            Bitmap r = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            if (r != b) b.recycle();
            b = r;
        }
        return b;
    }

    /** قصّة بالمقاس المطلوب + لمسة لون خفيفة (amount=0 بلا لون). */
    private static Bitmap crop(Bitmap src, Rect r, int w, int h, int tint, float amount) {
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        cv.drawBitmap(src, r, new Rect(0, 0, w, h), p);
        if (amount > 0) cv.drawColor(Color.argb(Math.round(255 * amount), Color.red(tint), Color.green(tint), Color.blue(tint)));
        return out;
    }

    /** يحفظ الصورة WebP باسم بصمتها في مجلد الثيمات، ويرجّع {id,size} زي صور الموقع. */
    @SuppressWarnings("deprecation")
    private static JSONObject put(ThemeStore store, Bitmap b, List<JSONObject> made) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Bitmap.CompressFormat f = Build.VERSION.SDK_INT >= 30 ? Bitmap.CompressFormat.WEBP_LOSSY : Bitmap.CompressFormat.WEBP;
        int q = 84;
        b.compress(f, q, out);
        while (out.size() > 1_000_000 && q > 50) { out.reset(); q -= 12; b.compress(f, q, out); }
        b.recycle();
        byte[] bytes = out.toByteArray();
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder hex = new StringBuilder();
        for (byte x : digest) hex.append(Integer.toHexString((x & 255) + 256).substring(1));
        JSONObject part = new JSONObject().put("id", hex.toString()).put("size", bytes.length);
        File file = store.file(part);
        //noinspection ResultOfMethodCallIgnored
        file.getParentFile().mkdirs();
        if (!store.present(part)) {
            File tmp = new File(file.getPath() + ".tmp");
            try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(bytes); }
            catch (IOException e) { //noinspection ResultOfMethodCallIgnored
                tmp.delete(); throw e; } // التخزين مليان: ما يقعدش ملف ناقص
            if (!tmp.renameTo(file)) { //noinspection ResultOfMethodCallIgnored
                tmp.delete(); throw new IOException("save"); }
            made.add(part);
        }
        return part;
    }

    // ------------------------------------------------------------------ الألوان

    /** اللون الغالب الحيّ في الصورة (مش الرمادي ولا الأسود)، بدرجة تنفع للأزرار والكتابة البيضاء. */
    static int accent(Bitmap src) {
        Bitmap s = Bitmap.createScaledBitmap(src, 64, Math.max(1, 64 * src.getHeight() / src.getWidth()), true);
        float[] weight = new float[24], hsv = new float[3];
        for (int y = 0; y < s.getHeight(); y++)
            for (int x = 0; x < s.getWidth(); x++) {
                Color.colorToHSV(s.getPixel(x, y), hsv);
                if (hsv[1] < 0.28f || hsv[2] < 0.25f) continue;
                weight[(int) (hsv[0] / 15f) % 24] += hsv[1] * hsv[2];
            }
        if (s != src) s.recycle();
        int best = -1;
        for (int i = 0; i < 24; i++) if (weight[i] > 0 && (best < 0 || weight[i] > weight[best])) best = i;
        if (best < 0 || weight[best] < 2f) return 0xffc01f3c; // صورة بلا ألوان: أحمر الميزو
        return Color.HSVToColor(new float[]{best * 15f + 7.5f, 0.78f, 0.7f});
    }

    private static int shift(int color, float degrees) {
        float[] hsv = new float[3];
        Color.colorToHSV(color, hsv);
        hsv[0] = (hsv[0] + degrees + 360f) % 360f;
        return Color.HSVToColor(hsv);
    }

    private static String hex(int c) { return String.format(Locale.US, "#%06x", c & 0xffffff); }

    // ------------------------------------------------------------------ القصّ الذكي

    /**
     * خريطة «التفاصيل» في الصورة: فرق الإضاءة بين البكسلات (حواف ووجوه وشعارات) + الألوان الحيّة،
     * مع ميل خفيف للنص. القصّة الأحسن = النافذة اللي فيها أكثر تفاصيل لكل بكسل.
     */
    static final class Energy {
        private final int w, h;
        private final float sx, sy;
        private final double[] sum; // مجموع تراكمي (w+1)*(h+1)
        private final int srcW, srcH;

        Energy(Bitmap src) {
            srcW = src.getWidth(); srcH = src.getHeight();
            int work = 160;
            w = srcW >= srcH ? work : Math.max(8, work * srcW / srcH);
            h = srcW >= srcH ? Math.max(8, work * srcH / srcW) : work;
            sx = srcW / (float) w; sy = srcH / (float) h;
            Bitmap s = Bitmap.createScaledBitmap(src, w, h, true);
            float[] lum = new float[w * h], sat = new float[w * h], hsv = new float[3];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++) {
                    int p = s.getPixel(x, y);
                    lum[y * w + x] = 0.299f * Color.red(p) + 0.587f * Color.green(p) + 0.114f * Color.blue(p);
                    Color.colorToHSV(p, hsv);
                    sat[y * w + x] = hsv[1] * hsv[2];
                }
            if (s != src) s.recycle();
            sum = new double[(w + 1) * (h + 1)];
            for (int y = 0; y < h; y++) {
                double row = 0;
                for (int x = 0; x < w; x++) {
                    int i = y * w + x;
                    float gx = Math.abs(lum[y * w + Math.min(w - 1, x + 1)] - lum[y * w + Math.max(0, x - 1)]);
                    float gy = Math.abs(lum[Math.min(h - 1, y + 1) * w + x] - lum[Math.max(0, y - 1) * w + x]);
                    float dx = (x + 0.5f) / w - 0.5f, dy = (y + 0.5f) / h - 0.45f;
                    float bias = 1f - 0.5f * (float) Math.sqrt(dx * dx + dy * dy);
                    row += (gx + gy + 40f * sat[i]) * bias;
                    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
                }
            }
        }

        private double area(int x, int y, int ww, int hh) {
            int W = w + 1;
            return sum[(y + hh) * W + x + ww] - sum[y * W + x + ww] - sum[(y + hh) * W + x] + sum[y * W + x];
        }

        /** أحسن نافذة بالنسبة المطلوبة (عرض/طول) والتقريب المطلوب، بعيدة عن القصّات المختارة قبلها. */
        Rect best(float aspect, List<Rect> avoid, float zoom) {
            int hh = Math.round(Math.min(h, w / aspect) / zoom), ww = Math.round(hh * aspect);
            hh = Math.max(4, Math.min(h, hh)); ww = Math.max(4, Math.min(w, ww));
            Rect bestR = null;
            double bestScore = -1;
            int step = Math.max(1, Math.min(w, h) / 40);
            for (int y = 0; y + hh <= h; y += step)
                for (int x = 0; x + ww <= w; x += step) {
                    Rect r = toSource(x, y, ww, hh);
                    double over = 0;
                    for (Rect o : avoid) over = Math.max(over, overlap(r, o));
                    double score = area(x, y, ww, hh) / (ww * hh) * (1.0 - 0.85 * over);
                    if (score > bestScore) { bestScore = score; bestR = r; }
                }
            return bestR != null ? bestR : toSource((w - ww) / 2, (h - hh) / 2, ww, hh);
        }

        private Rect toSource(int x, int y, int ww, int hh) {
            int l = Math.round(x * sx), t = Math.round(y * sy);
            return new Rect(l, t, Math.min(srcW, l + Math.round(ww * sx)), Math.min(srcH, t + Math.round(hh * sy)));
        }

        /** نسبة التداخل من القصّة الأصغر (0 بلا تداخل، 1 وحدة داخل الثانية). */
        private static double overlap(Rect a, Rect b) {
            int iw = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            int ih = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (iw <= 0 || ih <= 0) return 0;
            double small = Math.min(a.width() * (double) a.height(), b.width() * (double) b.height());
            return iw * (double) ih / small;
        }
    }
}
