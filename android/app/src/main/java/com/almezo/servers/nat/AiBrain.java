package com.almezo.servers.nat;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * عقل مساعد الميزو في المشغل الأصلي.
 *
 * لكل سؤال:
 * 1) فهم الطلب بالنموذج نفسه (نوعه، الأعمال أو القنوات المقصودة بالإنجليزية والعربية، التصنيف، اللغة)،
 *    حتى تُفهم اللهجات والأسماء المكتوبة بالعربية مثل "فيلم انسبشن".
 * 2) البحث في قوائم السيرفر النشط فعلياً (أفلام، مسلسلات، قنوات) عن المطابق والمناسب.
 * 3) إرسال النتائج مع معرفاتها للنموذج، مع بحث Google للمعلومات الخارجية (مواعيد المباريات والقناة الناقلة).
 * 4) النموذج يضع وسماً [[movie:ID]] بعد كل عمل يذكره من السيرفر، فتتحول إلى بطاقات تفتح صفحة الفيلم
 *    أو المسلسل أو تشغّل القناة. أي معرف غير موجود فعلاً في السيرفر يُتجاهل، فلا تظهر بطاقة لعمل وهمي.
 */
public final class AiBrain {

    private static final int MAX_CARDS = 8;

    public static final class Card {
        public final String type;
        public final Models.Item item;
        Card(String type, Models.Item item) { this.type = type; this.item = item; }
    }

    public static final class Source {
        public final String title, uri;
        Source(String title, String uri) { this.title = title; this.uri = uri; }
    }

    /**
     * وصل رد من الخادم لكنه بلا نص (انتهت حدود الإخراج مثلاً). نميّزه عن أعطال الشبكة حتى
     * لا تظهر للعميل رسالة "تحقق من اتصال الإنترنت" وهو متصل فعلاً.
     */
    public static final class EmptyReplyException extends Exception {
        EmptyReplyException() { super("empty reply"); }
    }

    public static final class Reply {
        public final String text;
        public final List<Card> cards;
        public final List<Source> sources;
        Reply(String text, List<Card> cards, List<Source> sources) {
            this.text = text;
            this.cards = cards;
            this.sources = sources;
        }
    }

    private final Context app;
    private final Xtream api;
    private final Models.Account account;
    private final AiClient client;
    private final String serverName;
    /** سجل المحادثة بصيغة Gemini (السؤال بدون بيانات السيرفر + الرد بوسومه)، آخر 8 رسائل. */
    private final List<JSONObject> history = new ArrayList<>();
    /**
     * يتغيّر مع كل تبديل للمحادثة (جديدة/مسح/فتح من السجل). رد يصل بعد التبديل لا يُضاف
     * إلى سياق المحادثة الأخرى — كان يدخل في ذاكرة النموذج لمحادثة لا علاقة لها بالسؤال.
     */
    private int epoch = 0;
    private final Random random = new Random();

    public AiBrain(Context ctx, Xtream api, Models.Account account) {
        this.app = ctx.getApplicationContext();
        this.api = api;
        this.account = account;
        this.client = new AiClient(ctx);
        Servers.Server s = Servers.find(account.serverCode);
        this.serverName = s != null ? s.name : "سيرفر العميل";
    }

    public void clearHistory() {
        synchronized (history) { history.clear(); epoch++; }
    }

    public void restoreTurns(List<JSONObject> turns) {
        synchronized (history) {
            history.clear();
            epoch++;
            if (turns != null) {
                history.addAll(turns);
                while (history.size() > 12) history.remove(0);
            }
        }
    }

    public static JSONObject createTurn(String role, String text) {
        try {
            return new JSONObject().put("role", role).put("parts",
                    new org.json.JSONArray().put(new JSONObject().put("text", text)));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** يُستدعى من خيط خلفي. */
    public Reply ask(String question) throws Exception {
        Catalog cat = new Catalog();
        JSONObject intent = understand(question);
        Map<String, Models.Item> known = new LinkedHashMap<>();
        // أسئلة الموقع والتحية: بلا قوائم السيرفر (أسرع بكثير). المنتجات والأسعار يضيفها السيرفر نفسه (نفس الكمبيوتر)
        boolean light = intent.optBoolean("quick") || "site".equals(intent.optString("intent"));
        String context = light ? "" : buildContext(question, intent, cat, known);

        // التعليمات وإعدادات النموذج في السيرفر (العقل المشترك مع نسخة الكمبيوتر)، والجهاز يرسل
        // السؤال وبيانات سيرفر العميل والمحادثة السابقة فقط.
        JSONObject payload = new JSONObject();
        payload.put("mode", "answer");
        payload.put("caps", new JSONArray().put("product")); // النسخة هذي تعرض وسم المنتج زراً يفتح صفحته
        if (Lang.isEnglish(app)) payload.put("lang", "en"); // المشغل بالإنجليزية: الرد بالإنجليزية
        payload.put("question", question);
        payload.put("context", context);
        JSONArray hist = new JSONArray();
        final int askedIn;
        synchronized (history) {
            askedIn = epoch;
            for (JSONObject h : history) {
                String t = h.getJSONArray("parts").getJSONObject(0).optString("text", "");
                hist.put(new JSONObject().put("role", h.optString("role")).put("text", t));
            }
        }
        payload.put("history", hist);

        // بحث جوجل له حصة يومية صغيرة: فقط لما يحتاج معلومة حيّة (المباريات والمعلومات عن الأعمال)
        String intentName = intent.optString("intent", "chat");
        payload.put("useSearch", "sports".equals(intentName) || "info".equals(intentName));

        JSONObject result = client.generate(payload);
        String raw = result.optString("text", "").trim();
        if (raw.isEmpty()) throw new EmptyReplyException();

        synchronized (history) {
            if (askedIn == epoch) {
                history.add(userTurn(question));
                history.add(new JSONObject().put("role", "model").put("parts",
                        new JSONArray().put(new JSONObject().put("text", raw))));
                while (history.size() > 12) history.remove(0);
            }
        }

        List<Card> cards = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        // منتجات الموقع اللي ذكرها الرد (السيرفر يرجّع اسمها وصفحتها): زر «صفحة المنتج»
        JSONArray prods = result.optJSONArray("products");
        if (prods != null) {
            for (int i = 0; i < prods.length() && i < 6; i++) {
                JSONObject p = prods.optJSONObject(i);
                if (p == null || !PRODUCT_PAGE.matcher(p.optString("page")).matches() || !seen.add("product:" + p.optString("page"))) continue;
                Models.Item it = new Models.Item();
                it.id = p.optString("page");
                it.name = p.optString("name", "");
                it.icon = "";
                cards.add(new Card("product", it));
            }
        }
        Matcher m = TAG.matcher(raw);
        while (m.find() && cards.size() < MAX_CARDS) {
            String key = m.group(1).toLowerCase(Locale.ROOT) + ":" + m.group(2).trim();
            Models.Item it = known.get(key);
            if (it == null) it = cat.lookup(m.group(1).toLowerCase(Locale.ROOT), m.group(2).trim());
            if (it != null && seen.add(key)) cards.add(new Card(m.group(1).toLowerCase(Locale.ROOT), it));
        }
        String text = TAG.matcher(raw).replaceAll("").replaceAll("\\[\\[[^\\]]*\\]\\]", "").replaceAll("[ \\t]+\\n", "\n").replaceAll("\\n{3,}", "\n\n").trim();
        int remaining = result.optInt("remaining", 99);
        if (remaining <= 5) {
            text += "\n\n" + (remaining == 0 ? "ℹ️ هذا آخر سؤال متاح لك اليوم، ويتجدد الحد غداً."
                    : "ℹ️ متبقٍ لك اليوم " + remaining + " أسئلة.");
        }

        List<Source> sources = new ArrayList<>();
        JSONArray src = result.optJSONArray("sources");
        if (src != null) {
            for (int i = 0; i < src.length(); i++) {
                JSONObject o = src.optJSONObject(i);
                if (o == null || o.optString("uri").isEmpty()) continue;
                sources.add(new Source(o.optString("title", o.optString("uri")), o.optString("uri")));
            }
        }
        return new Reply(text, cards, sources);
    }

    /** صفحات منتجات الموقع المسموحة (نفس PRODUCT_PAGE_RE في ai-assistant.js وgo= في index.html) */
    public static final Pattern PRODUCT_PAGE = Pattern.compile("^(server-details|app-details|vip-details|section-details)\\.html\\?id=[A-Za-z0-9_-]{1,64}$");

    private static final Pattern TAG = Pattern.compile("\\[\\[\\s*(movie|series|channel)\\s*:\\s*([^\\]\\s]+)\\s*\\]\\]", Pattern.CASE_INSENSITIVE);

    private static JSONObject userTurn(String text) throws Exception {
        return new JSONObject().put("role", "user").put("parts",
                new JSONArray().put(new JSONObject().put("text", text)));
    }

    // ------------------------------------------------------------------ فهم الطلب

    private JSONObject understand(String question) {
        JSONObject local = guessIntent(question);
        boolean hasHistory;
        synchronized (history) { hasHistory = !history.isEmpty(); }
        // تحية/شكر وأسئلة الموقع، والطلبات الواضحة في أول المحادثة: التخمين المحلي يكفي (طلب أقل = رد أسرع، نفس الكمبيوتر)
        String li = local.optString("intent");
        if (local.optBoolean("quick") || "site".equals(li)
                || (!hasHistory && ("recommend".equals(li) || "sports".equals(li) || "channel".equals(li)))) return local;
        try {
            StringBuilder prev = new StringBuilder();
            synchronized (history) {
                int from = Math.max(0, history.size() - 2);
                for (int i = from; i < history.size(); i++) {
                    JSONObject h = history.get(i);
                    String t = h.getJSONArray("parts").getJSONObject(0).optString("text", "");
                    if (t.length() > 600) t = t.substring(0, 600);
                    prev.append(h.optString("role")).append(": ").append(t).append('\n');
                }
            }
            JSONObject payload = new JSONObject()
                    .put("mode", "understand")
                    .put("question", question)
                    .put("prev", prev.toString());
            JSONObject intent = client.generate(payload).optJSONObject("intent");
            if (intent != null && intent.has("intent")) return intent;
            return guessIntent(question);
        } catch (AiClient.AuthRequiredException e) {
            // يُعالج في الطلب الرئيسي برسالة واضحة
        } catch (Exception ignored) { }
        return guessIntent(question);
    }

    /** تخمين محلي بسيط إن تعذر فهم الطلب عبر النموذج. */
    // نفس SITE_RE / MEDIA_RE / QUICK_RE / DESCRIPTOR_WORDS في ai-assistant.js
    private static final Pattern SITE = Pattern.compile("(سعر|اسعار|بكم|بقداش|قداش|ثمن|تكلف|اشتراك|اشترك|نشترك|باقه|باقات|عروض|تخفيض|خصم|دفع|ندفع|تجديد|جدد|نجدد|مندوب|شراء|اشتري|نشري|نشتري|price|cost|subscri|renew|buy|offer|discount)");
    private static final Pattern MEDIA = Pattern.compile("(فيلم|افلام|مسلسل|حلقه|قناه|قنوات|مباراه|مباريات|ماتش|movie|series|channel|match)");
    private static final Pattern QUICK = Pattern.compile("^(السلام عليكم|سلام|مرحبا|اهلا|اهلين|هلا|اهلا وسهلا|شكرا|شكرا لك|مشكور|تسلم|يعطيك العافيه|صباح الخير|مساء الخير|كيفك|كيف حالك|شن حالك|hi|hello|hey|thanks|thank you)( (يا )?(صاحبي|خوي|اخي|حبيبي))?$");
    private static final Pattern TITLE = Pattern.compile("(?:فيلم|مسلسل|قناة|قناه|عرض|شغل)\\s+([a-zA-Z0-9\\u0621-\\u064A\\s:]{2,30})", Pattern.CASE_INSENSITIVE);
    private static final Set<String> DESCRIPTOR = new HashSet<>(java.util.Arrays.asList("سهره", "اكشن", "رعب", "كوميدي", "كوميديا", "دراما", "رومانسي", "رومانسيه", "جديد", "جديده", "حلو", "حلوه",
            "زين", "باهي", "مميز", "قوي", "عربي", "تركي", "هندي", "اجنبي", "كوري", "مصري", "خليجي", "سوري", "متوفر", "موجود", "في", "على", "عندكم",
            "سيرفري", "السيرفر", "سيرفر", "الليله", "اليوم", "للعائله", "عائلي", "حماسي", "افضل", "احسن", "اقوي", "اقوى", "نشوفه", "نتفرج", "خيال", "علمي",
            "وثائقي", "انمي", "كرتون", "لي", "ليا", "عن", "من", "نوع", "شي", "حاجه", "مضحك", "مخيف", "جميل", "ممتع", "مشوق", "قصير", "طويل", "كامل", "مترجم", "مدبلج"));

    private static JSONObject guessIntent(String q) {
        String n = BrowseActivity.normalize(q).trim();
        String intent = "chat", type = "any";
        try {
            if (QUICK.matcher(n).matches()) return new JSONObject().put("intent", "chat").put("type", "any").put("quick", true).put("titles", new JSONArray()).put("genres", new JSONArray());
            if (SITE.matcher(n).find() && !MEDIA.matcher(n).find()) return new JSONObject().put("intent", "site").put("type", "any").put("titles", new JSONArray()).put("genres", new JSONArray());
        } catch (Exception ignored) { }
        // اسم عمل بعد «فيلم/مسلسل/قناة…»، بلا كلمات الوصف («فيلم سهرة أكشن» = بلا عنوان)
        JSONArray titles = new JSONArray();
        Matcher tm = TITLE.matcher(q);
        if (tm.find()) {
            StringBuilder t = new StringBuilder();
            for (String w : BrowseActivity.normalize(tm.group(1)).trim().split(" ")) {
                if (w.isEmpty() || DESCRIPTOR.contains(w) || (w.startsWith("ال") && w.length() > 3 && DESCRIPTOR.contains(w.substring(2)))) continue;
                if (t.length() > 0) t.append(' ');
                t.append(w);
            }
            if (t.length() > 0) titles.put(t.toString());
        }
        if (containsAny(n, "مباراه", "مباريات", "ماتش", "دوري", "كاس", "بطوله", "match", "league")) { intent = "sports"; type = "channel"; }
        else if (containsAny(n, "قناه", "قنوات", "channel")) { intent = "channel"; type = "channel"; }
        else if (containsAny(n, "مسلسل", "حلقه", "series")) { intent = "recommend"; type = "series"; }
        else if (containsAny(n, "فيلم", "افلام", "سهره", "movie")) { intent = "recommend"; type = "movie"; }
        try {
            return new JSONObject().put("intent", intent).put("type", type)
                    .put("titles", titles).put("genres", new JSONArray(new ArrayList<>(Related.genres(q))))
                    .put("language", language(n)).put("country", "").put("keywords", new JSONArray());
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** لغة العمل من كلمات واضحة (نفس guessLanguage في ai-assistant.js) */
    private static String language(String n) {
        if (n.contains("تركي")) return "turkish";
        if (n.contains("هندي")) return "indian";
        if (n.contains("كوري")) return "korean";
        if (containsAny(n, "ياباني", "انمي")) return "japanese";
        if (containsAny(n, "عربي", "مصري", "خليجي", "سوري", "ليبي", "شامي")) return "arabic";
        if (containsAny(n, "اجنبي", "امريكي", "انجليزي")) return "english";
        return "";
    }

    private static boolean containsAny(String s, String... words) {
        for (String w : words) if (s.contains(w)) return true;
        return false;
    }

    // ------------------------------------------------------------------ بيانات السيرفر

    /** قوائم السيرفر النشط (من الكاش الذي حمّلته لوحة التحكم مسبقاً). */
    private final class Catalog {
        List<Models.Item> vod, series, live;
        Map<String, String> vodCats, seriesCats, liveCats;

        List<Models.Item> list(String type) {
            try {
                if (Models.VOD.equals(type)) { if (vod == null) vod = api.streams(Models.VOD, false); return vod; }
                if (Models.SERIES.equals(type)) { if (series == null) series = api.streams(Models.SERIES, false); return series; }
                if (live == null) live = api.streams(Models.LIVE, false);
                return live;
            } catch (Exception e) {
                return new ArrayList<>();
            }
        }

        Map<String, String> cats(String type) {
            Map<String, String> m = Models.VOD.equals(type) ? vodCats : Models.SERIES.equals(type) ? seriesCats : liveCats;
            if (m != null) return m;
            m = new LinkedHashMap<>();
            try {
                for (Models.Category c : api.categories(type, false)) m.put(c.id, c.name);
            } catch (Exception ignored) { }
            if (Models.VOD.equals(type)) vodCats = m;
            else if (Models.SERIES.equals(type)) seriesCats = m;
            else liveCats = m;
            return m;
        }

        Models.Item lookup(String tagType, String id) {
            String type = typeOfTag(tagType);
            for (Models.Item it : list(type)) if (id.equals(it.id)) return it;
            return null;
        }
    }

    private static String typeOfTag(String tag) {
        if ("movie".equals(tag)) return Models.VOD;
        if ("series".equals(tag)) return Models.SERIES;
        return Models.LIVE;
    }

    private static String tagOfType(String type) {
        if (Models.VOD.equals(type)) return "movie";
        if (Models.SERIES.equals(type)) return "series";
        return "channel";
    }

    private String buildContext(String question, JSONObject intent, Catalog cat, Map<String, Models.Item> known) {
        String kind = intent.optString("intent", "chat");
        String type = intent.optString("type", "any");
        List<String> titles = strings(intent.optJSONArray("titles"));
        List<String> keywords = strings(intent.optJSONArray("keywords"));
        Set<String> genres = new HashSet<>();
        for (String g : strings(intent.optJSONArray("genres"))) genres.addAll(Related.genres(g));
        String language = intent.optString("language", "").trim().toLowerCase(Locale.ROOT);
        String country = Related.country(intent.optString("country", ""));

        StringBuilder sb = new StringBuilder();
        sb.append("[بيانات سيرفر العميل: ").append(serverName).append("]\n");
        sb.append("- المحتوى الكلي: ").append(cat.list(Models.VOD).size()).append(" فيلم، ")
                .append(cat.list(Models.SERIES).size()).append(" مسلسل، ")
                .append(cat.list(Models.LIVE).size()).append(" قناة مباشرة.\n");

        boolean wantMovies = "movie".equals(type) || "any".equals(type);
        boolean wantSeries = "series".equals(type) || "any".equals(type);
        boolean wantLive = "channel".equals(type) || "sports".equals(kind) || "channel".equals(kind);

        // 1) أعمال أو قنوات محددة بالاسم
        List<String> searchTerms = new ArrayList<>(titles);
        if (searchTerms.isEmpty() && ("availability".equals(kind) || "info".equals(kind))) searchTerms.add(question);
        if (!searchTerms.isEmpty()) {
            sb.append("\n[نتائج البحث بالاسم في السيرفر]\n");
            String[] types = wantLive && !"any".equals(type) ? new String[]{Models.LIVE}
                    : "any".equals(type) ? new String[]{Models.VOD, Models.SERIES, Models.LIVE}
                    : new String[]{"movie".equals(type) ? Models.VOD : Models.SERIES};
            boolean any = false;
            for (String t : types) {
                List<Models.Item> found = new ArrayList<>();
                for (String term : searchTerms) {
                    for (Models.Item it : searchByName(cat.list(t), term, 5)) if (!found.contains(it)) found.add(it);
                }
                if (found.isEmpty()) continue;
                any = true;
                appendItems(sb, t, found.subList(0, Math.min(8, found.size())), cat, known);
            }
            if (!any) {
                sb.append("- لا يوجد في السيرفر أي عمل أو قناة بهذا الاسم: ").append(join(searchTerms)).append(".\n");
            }
        }

        // 2) مباريات: القنوات الرياضية المتوفرة لربط القناة الناقلة بقناة في السيرفر
        if ("sports".equals(kind)) {
            List<Models.Item> sports = sportsChannels(cat.list(Models.LIVE), keywords);
            sb.append("\n[القنوات الرياضية المتوفرة في السيرفر]\n");
            if (sports.isEmpty()) sb.append("- لا توجد قنوات رياضية في هذا السيرفر.\n");
            else appendItems(sb, Models.LIVE, sports, cat, known);
        } else if ("channel".equals(kind) && titles.isEmpty()) {
            List<Models.Item> found = new ArrayList<>();
            for (String k : keywords) for (Models.Item it : searchByName(cat.list(Models.LIVE), k, 10)) if (!found.contains(it)) found.add(it);
            for (Models.Item it : channelsInCategories(cat.list(Models.LIVE), cat.cats(Models.LIVE), keywords, 20)) if (!found.contains(it)) found.add(it);
            if (!found.isEmpty()) {
                sb.append("\n[قنوات مطابقة في السيرفر]\n");
                appendItems(sb, Models.LIVE, found.subList(0, Math.min(25, found.size())), cat, known);
            }
        }

        // 3) اقتراحات من السيرفر حسب النوع والتصنيف واللغة
        if ("recommend".equals(kind) || (("chat".equals(kind) || "info".equals(kind)) && !genres.isEmpty())) {
            final boolean newest = NEWEST.matcher(BrowseActivity.normalize(question)).find();
            if (wantMovies || !wantSeries) {
                sb.append("\n[أفلام مرشحة من السيرفر تناسب الطلب").append(describe(genres, language, country, newest)).append("]\n");
                appendCandidates(sb, Models.VOD, genres, language, country, newest, cat, known);
            }
            if (wantSeries) {
                sb.append("\n[مسلسلات مرشحة من السيرفر تناسب الطلب").append(describe(genres, language, country, newest)).append("]\n");
                appendCandidates(sb, Models.SERIES, genres, language, country, newest, cat, known);
            }
        }

        // أسماء الأقسام تساعد النموذج على الإجابة عن أسئلة عامة ("هل عندكم أفلام تركية؟")
        String catType = "movie".equals(type) ? Models.VOD : "series".equals(type) ? Models.SERIES : wantLive ? Models.LIVE : Models.VOD;
        List<String> catNames = new ArrayList<>(cat.cats(catType).values());
        if (!catNames.isEmpty()) {
            sb.append("\n- أقسام ").append(Models.VOD.equals(catType) ? "الأفلام" : Models.SERIES.equals(catType) ? "المسلسلات" : "القنوات")
                    .append(" في السيرفر: ").append(join(catNames.subList(0, Math.min(40, catNames.size())))).append(".\n");
        }
        return sb.toString();
    }

    /**
     * «أحدث المسلسلات»، «ما الجديد؟»، «آخر الأفلام»: السؤال عن الأحدث، لا «فيلم آخر» أي غيره.
     * النص مطبَّع (ا بدل أ، ه بدل ة). ونفسها في ai-assistant.js.
     */
    private static final java.util.regex.Pattern NEWEST = java.util.regex.Pattern.compile(
            "(^|\\s)(و|ب|ل)?((ال)?(احدث|جديد|جديده|جدد)(\\s|$)|اخر (ال|اصدار|ما )|(newest|latest|recent|new)(\\s|$))");

    private void appendCandidates(StringBuilder sb, String type, Set<String> genres, String language, String country,
                                  boolean newest, Catalog cat, Map<String, Models.Item> known) {
        List<Models.Item> pool = filterLanguage(cat.list(type), cat.cats(type), language);
        if (pool.isEmpty()) {
            sb.append("- لا يوجد في السيرفر محتوى بهذه اللغة.\n");
            return;
        }
        // الأحدث أولاً مع تقديم الأعلى تقييماً، ثم خلط خفيف حتى تتنوع الاقتراحات بين الطلبات
        List<Models.Item> recent = new ArrayList<>(pool);
        Collections.sort(recent, (a, b) -> Long.compare(b.added, a.added));
        List<Models.Item> ordered = new ArrayList<>(recent.subList(0, Math.min(400, recent.size())));
        Collections.sort(ordered, (a, b) -> Float.compare(b.rating, a.rating));
        List<Models.Item> head = new ArrayList<>(ordered.subList(0, Math.min(90, ordered.size())));
        Collections.shuffle(head, random);

        // أقسام السيرفر التي يدل اسمها على التصنيف المطلوب (مثل "رعب | Horror") تُفحص أعمالها أولاً
        List<Models.Item> candidates = new ArrayList<>();
        // السؤال عن الأحدث: بترتيب الإضافة وحده (كان الخلط يقترح أعمالاً قديمة على من سأل عن الجديد)
        if (!newest && !genres.isEmpty()) {
            Set<String> genreCats = new HashSet<>();
            for (Map.Entry<String, String> c : cat.cats(type).entrySet()) {
                for (String g : Related.genres(c.getValue())) if (genres.contains(g)) { genreCats.add(c.getKey()); break; }
            }
            if (!genreCats.isEmpty()) {
                for (Models.Item it : recent) if (it.inAny(genreCats)) candidates.add(it);
                Collections.shuffle(candidates.subList(0, Math.min(60, candidates.size())), random);
            }
        }
        Set<Models.Item> added = new HashSet<>(candidates);
        if (!newest) for (Models.Item it : head) if (added.add(it)) candidates.add(it);
        for (Models.Item it : recent) if (added.add(it)) candidates.add(it);

        // قائمة المسلسلات تحمل التصنيف غالباً فيُفحص عدد كبير مجاناً، والأفلام تُسأل عنها TMDB (Related.rankByGenre)
        int withGenre = 0;
        for (int i = 0; i < Math.min(50, recent.size()); i++) if (recent.get(i).genre != null && !recent.get(i).genre.isEmpty()) withGenre++;
        int maxChecks = withGenre >= 25 ? 400 : 64;

        List<Models.Item> picked = Related.rankByGenre(app, api, account.id, type, candidates, genres, country, null, 30, maxChecks);
        if (picked.isEmpty()) {
            sb.append("- لا يوجد في السيرفر ما يطابق هذا الطلب بدقة.\n");
            return;
        }
        appendItems(sb, type, picked, cat, known);
    }

    private static String describe(Set<String> genres, String language, String country, boolean newest) {
        StringBuilder d = new StringBuilder();
        if (!genres.isEmpty()) d.append(" | التصنيف: ").append(join(new ArrayList<>(genres)));
        if (!language.isEmpty()) d.append(" | اللغة: ").append(language);
        if (country != null) d.append(" | البلد: ").append(country);
        if (newest) d.append(" | مرتبة من الأحدث إضافةً إلى السيرفر");
        return d.toString();
    }

    private static void appendItems(StringBuilder sb, String type, List<Models.Item> items, Catalog cat, Map<String, Models.Item> known) {
        Map<String, String> cats = cat.cats(type);
        String label = Models.VOD.equals(type) ? "فيلم" : Models.SERIES.equals(type) ? "مسلسل" : "قناة";
        for (Models.Item it : items) {
            String key = tagOfType(type) + ":" + it.id;
            known.put(key, it);
            sb.append("- ").append(label).append(": \"").append(it.safeName()).append("\"");
            if (it.rating > 0) sb.append(" | التقييم ").append(Ui.ratingText(it.rating).replace("★ ", ""));
            String cn = it.categoryId != null ? cats.get(it.categoryId) : null;
            if (cn != null && !cn.isEmpty()) sb.append(" | القسم: ").append(cn);
            if (it.genre != null && !it.genre.trim().isEmpty()) sb.append(" | النوع: ").append(it.genre.trim());
            sb.append(" | الوسم: [[").append(key).append("]]\n");
        }
    }

    // ------------------------------------------------------------------ البحث

    /** مطابقة الاسم بعد التطبيع: الاسم كاملاً أو 75% من كلماته على الأقل. */
    static List<Models.Item> searchByName(List<Models.Item> list, String term, int limit) {
        String q = clean(term);
        List<String> words = new ArrayList<>();
        for (String w : q.split(" ")) if (w.length() >= 2 || w.matches("\\d")) words.add(w);
        if (words.isEmpty()) return new ArrayList<>();
        List<Models.Item> exact = new ArrayList<>(), strong = new ArrayList<>();
        for (Models.Item it : list) {
            String n = clean(it.safeName());
            if (n.isEmpty()) continue;
            if ((" " + n + " ").contains(" " + q + " ")) { exact.add(it); continue; }
            int hit = 0;
            for (String w : words) if ((" " + n + " ").contains(" " + w + " ")) hit++;
            if (words.size() >= 2 && hit * 4 >= words.size() * 3) strong.add(it);
        }
        Collections.sort(exact, (a, b) -> Integer.compare(a.safeName().length(), b.safeName().length()));
        List<Models.Item> out = new ArrayList<>(exact);
        for (Models.Item it : strong) if (!out.contains(it)) out.add(it);
        return new ArrayList<>(out.subList(0, Math.min(limit, out.size())));
    }

    private static String clean(String s) {
        return BrowseActivity.normalize(s)
                .replaceAll("\\b(4k|uhd|fhd|hd|sd|hevc|h265|1080p|720p|cam|vip)\\b", " ")
                .replaceAll("[^\\p{L}\\p{N} ]", " ")
                .replaceAll("^(فيلم|مسلسل|قناه|افلام)\\s+", "")
                .replaceAll("\\s+", " ").trim();
    }

    private static final String[] SPORT_WORDS = {"bein", "ssc", "alkass", "al kass", "كاس", "ad sport", "abu dhabi sport", "ابوظبي الرياض",
            "dubai sport", "دبي الرياض", "sharjah sport", "on time sport", "ontime sport", "starz sport", "sport", "رياض", "كوره"};

    /** القنوات الرياضية (نسخة واحدة لكل قناة بدون تكرار الجودات)، مع أولوية لما يطابق الكلمات المفتاحية. */
    private static List<Models.Item> sportsChannels(List<Models.Item> live, List<String> keywords) {
        Map<String, Models.Item> byBase = new LinkedHashMap<>();
        for (Models.Item it : live) {
            String n = BrowseActivity.normalize(it.safeName());
            if (!containsAny(n, SPORT_WORDS)) continue;
            String base = n.replaceAll("\\b(4k|uhd|fhd|hd|sd|hevc|h265|1080p|720p|low|\\+)\\b", " ").replaceAll("\\s+", " ").trim();
            if (!byBase.containsKey(base)) byBase.put(base, it);
        }
        List<Models.Item> all = new ArrayList<>(byBase.values());
        if (!keywords.isEmpty()) {
            List<Models.Item> first = new ArrayList<>();
            for (Models.Item it : all) {
                String n = BrowseActivity.normalize(it.safeName());
                for (String k : keywords) if (n.contains(BrowseActivity.normalize(k))) { first.add(it); break; }
            }
            all.removeAll(first);
            first.addAll(all);
            all = first;
        }
        return new ArrayList<>(all.subList(0, Math.min(45, all.size())));
    }

    private static List<Models.Item> channelsInCategories(List<Models.Item> live, Map<String, String> cats, List<String> keywords, int limit) {
        Set<String> ids = new HashSet<>();
        for (Map.Entry<String, String> e : cats.entrySet()) {
            String n = BrowseActivity.normalize(e.getValue());
            for (String k : keywords) if (!k.trim().isEmpty() && n.contains(BrowseActivity.normalize(k))) { ids.add(e.getKey()); break; }
        }
        List<Models.Item> out = new ArrayList<>();
        if (ids.isEmpty()) return out;
        for (Models.Item it : live) {
            if (it.inAny(ids)) out.add(it);
            if (out.size() >= limit) break;
        }
        return out;
    }

    private static final Map<String, String[]> LANGUAGE_CATS = new HashMap<>();
    static {
        LANGUAGE_CATS.put("arabic", new String[]{"arab", "عرب", "مصر", "خليج", "سوري", "لبنان", "مغرب", "عراق", "رمضان"});
        LANGUAGE_CATS.put("turkish", new String[]{"turk", "ترك"});
        LANGUAGE_CATS.put("indian", new String[]{"india", "hindi", "bollywood", "هند"});
        LANGUAGE_CATS.put("korean", new String[]{"korea", "كوري", "asia", "اسيو"});
        LANGUAGE_CATS.put("japanese", new String[]{"japan", "ياباني", "anime", "انمي"});
        LANGUAGE_CATS.put("spanish", new String[]{"spain", "spanish", "latino", "اسبان", "مكسيك"});
        LANGUAGE_CATS.put("french", new String[]{"france", "french", "فرنس"});
    }

    /** تصفية حسب اللغة: بأسماء الأقسام (عربي، تركي، هندي...) أو بحروف العنوان للعربي/الأجنبي. */
    private static List<Models.Item> filterLanguage(List<Models.Item> list, Map<String, String> cats, String language) {
        if (language == null || language.isEmpty()) return list;
        Set<String> langCats = new HashSet<>();
        Set<String> otherLangCats = new HashSet<>();
        for (Map.Entry<String, String[]> lang : LANGUAGE_CATS.entrySet()) {
            for (Map.Entry<String, String> c : cats.entrySet()) {
                String n = BrowseActivity.normalize(c.getValue());
                if (containsAny(n, lang.getValue())) {
                    if (lang.getKey().equals(language)) langCats.add(c.getKey());
                    else otherLangCats.add(c.getKey());
                }
            }
        }
        List<Models.Item> out = new ArrayList<>();
        for (Models.Item it : list) {
            boolean arabicName = Related.hasArabic(it.safeName());
            if ("arabic".equals(language)) {
                if (it.inAny(langCats) || arabicName) out.add(it);
            } else if ("english".equals(language)) {
                if (!arabicName && !it.inAny(otherLangCats)) out.add(it);
            } else if (it.inAny(langCats)) {
                out.add(it);
            }
        }
        return out;
    }

    private static List<String> strings(JSONArray arr) {
        List<String> out = new ArrayList<>();
        if (arr == null) return out;
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "").trim();
            if (!s.isEmpty()) out.add(s);
        }
        return out;
    }

    private static String join(List<String> items) {
        StringBuilder sb = new StringBuilder();
        for (String s : items) {
            if (sb.length() > 0) sb.append("، ");
            sb.append(s);
        }
        return sb.toString();
    }
}
