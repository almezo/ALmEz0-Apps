package com.almezo.servers.nat;

import android.content.Intent;
import android.graphics.Rect;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AlertDialog;
import androidx.recyclerview.widget.GridLayoutManager;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;

import com.almezo.servers.PlayerActivity;
import com.almezo.servers.R;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * شاشة التصفح الأصلية للبث المباشر والأفلام والمسلسلات (بديل #live-screen و #vod-screen).
 * RecyclerView يعيد استخدام نفس البطاقات أثناء التمرير بدل إنشاء آلاف العناصر، والريموت
 * يتنقل بين العناصر عبر نظام التركيز الأصلي في أندرويد مباشرة.
 */
public class BrowseActivity extends BaseActivity {

    public static final String EXTRA_TYPE = "type";
    /** بحث جاهز عند الفتح (جدول المباريات: "شاهد الآن" بلا تطابق مؤكد للقناة) */
    public static final String EXTRA_SEARCH = "search";
    private static final int COLUMNS = 5;

    private String type;
    private Store store;
    private Models.Account account;
    private Xtream api;
    private NavBar nav;

    private final List<Models.Item> allItems = new ArrayList<>();
    private Map<String, Models.Item> byId = new HashMap<>();
    private final List<Models.Category> categories = new ArrayList<>();
    private final List<Models.Item> shown = new ArrayList<>();
    private final Set<String> favIds = new HashSet<>();
    private boolean browsing;
    private boolean limitedMemory;
    private Thread searchWarmup;
    /** عدد عناصر خانة "المضافة حديثاً" (كان 20) */
    private static final int RECENT_ITEMS_LIMIT = 50;

    private String activeCatId = "all";
    private String sortMode = "default";
    private boolean hideNames = false;
    private String query = "";

    private RecyclerView catList, grid;
    private CategoryAdapter catAdapter;
    private PosterAdapter gridAdapter;
    private ProgressBar progress;
    private TextView empty, title;
    private View retry;
    private boolean loading, loadFailed;
    private View searchBox;
    private EditText searchInput;

    private final Runnable applySearch = this::applyFilter;

    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        type = getIntent().getStringExtra(EXTRA_TYPE);
        if (type == null) type = Models.LIVE;
        store = new Store(this);
        account = store.active();
        if (account == null) { finish(); return; }
        api = new Xtream(this, account);

        setContentView(R.layout.nat_activity_browse);
        nav = new NavBar(this).backOnly(this);

        title = findViewById(R.id.browse_title);
        progress = findViewById(R.id.browse_progress);
        empty = findViewById(R.id.browse_empty);
        retry = findViewById(R.id.browse_retry);
        applyFocusScale(retry, 1.06f);
        retry.setOnClickListener(v -> load(false));
        searchBox = findViewById(R.id.browse_search_box);
        searchInput = findViewById(R.id.browse_search);
        Ui.keyboardOnPressOnly(searchInput); // زر البحث يفتحها عمداً، ومرور التركيز لا يفتحها
        hideNames = "1".equals(store.getString("hide_names_" + type, "0"));
        sortMode = store.getString("sort_" + type, "default");
        // الأفلام والمسلسلات تُفتح دائماً على "المضافة حديثاً"؛ البث المباشر يتذكر آخر قسم
        activeCatId = Models.LIVE.equals(type) ? store.getString("last_cat_" + type, "all") : "recent";

        setupHeaderButtons();
        setupLists();
        String preSearch = getIntent().getStringExtra(EXTRA_SEARCH);
        if (preSearch != null && !preSearch.trim().isEmpty()) {
            searchBox.setVisibility(View.VISIBLE);
            searchInput.setText(preSearch.trim());
            query = normalize(preSearch.trim());
        }
        load(false);
    }

    // ------------------------------------------------------------------ الواجهة

    private void setupHeaderButtons() {
        ImageButton search = findViewById(R.id.browse_btn_search);
        ImageButton menu = findViewById(R.id.browse_btn_menu);
        applyFocusScale(search, 1.1f);
        applyFocusScale(menu, 1.1f);

        // نفس ترتيب الويب: في البث المباشر الأزرار فوق الشبكة، وفي الأفلام والمسلسلات في رأس الأقسام
        if (!Models.LIVE.equals(type)) {
            LinearLayout gridActions = findViewById(R.id.grid_actions);
            LinearLayout sideActions = findViewById(R.id.sidebar_actions);
            View voiceBtn = findViewById(R.id.browse_btn_voice);
            gridActions.removeView(search);
            if (voiceBtn != null) gridActions.removeView(voiceBtn);
            gridActions.removeView(menu);
            sideActions.addView(search);
            if (voiceBtn != null) sideActions.addView(voiceBtn);
            sideActions.addView(menu);
            View gridHeader = findViewById(R.id.browse_grid_header);
            if (gridHeader != null) gridHeader.setVisibility(View.GONE);
        }

        search.setOnClickListener(v -> toggleSearch());
        ImageButton voice = findViewById(R.id.browse_btn_voice);
        if (voice != null) {
            applyFocusScale(voice, 1.1f);
            voice.setOnClickListener(v -> startVoiceSearch());
        }
        menu.setOnClickListener(v -> showOptions());
        searchInput.setHint(Models.LIVE.equals(type) ? "ابحث في جميع القنوات..." : "ابحث في جميع الأفلام والمسلسلات (الكل)...");
        searchInput.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable s) {
                query = normalize(s.toString());
                ui.removeCallbacks(applySearch);
                ui.postDelayed(applySearch, 250);
            }
        });
        searchInput.setOnEditorActionListener((v, id, e) -> {
            if (id == EditorInfo.IME_ACTION_SEARCH) { hideKeyboard(); grid.requestFocus(); return true; }
            return false;
        });
        View clear = findViewById(R.id.browse_search_clear);
        applyFocusScale(clear, 1.12f);
        clear.setOnClickListener(v -> {
            searchInput.setText("");
            searchBox.setVisibility(View.GONE);
            hideKeyboard();
        });
    }

    private void toggleSearch() {
        if (searchBox.getVisibility() == View.VISIBLE) {
            searchInput.setText("");
            searchBox.setVisibility(View.GONE);
            hideKeyboard();
        } else {
            searchBox.setVisibility(View.VISIBLE);
            // طلب صريح (الزبون ضغط زر البحث) ويعاود لو الصندوق لسّا ما ترابطش بالكيبورد
            Ui.showKeyboard(searchInput);
        }
    }

    private static final int REQ_VOICE_SEARCH = 4071;

    /** البحث بالصوت: نافذة التعرف على الكلام في أندرويد، ثم يُكتب ما قيل في خانة البحث. */
    private void startVoiceSearch() {
        Intent intent = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, Lang.isEnglish(this) ? "en" : "ar");
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT,
                Models.LIVE.equals(type) ? Lang.t(this, "قل اسم القناة...") : Lang.t(this, "قل اسم الفيلم أو المسلسل..."));
        try {
            startActivityForResult(intent, REQ_VOICE_SEARCH);
        } catch (android.content.ActivityNotFoundException ex) {
            Ui.toast(this, Lang.t(this, "ميزة الإدخال الصوتي غير مدعومة على هذا الجهاز"));
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_VOICE_SEARCH || resultCode != RESULT_OK || data == null) return;
        java.util.ArrayList<String> r = data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
        if (r == null || r.isEmpty() || r.get(0) == null) return;
        String spoken = r.get(0).trim();
        if (spoken.isEmpty()) return;
        searchBox.setVisibility(View.VISIBLE);
        searchInput.setText(spoken);
        searchInput.setSelection(spoken.length());
        hideKeyboard();
        ui.removeCallbacks(applySearch);
        query = normalize(spoken);
        applyFilter();
        grid.requestFocus();
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
        if (imm != null) imm.hideSoftInputFromWindow(searchInput.getWindowToken(), 0);
    }

    private void showOptions() {
        SortDialog.show(this, type, sortMode, hideNames, (newSort, newHide) -> {
            sortMode = newSort;
            store.putString("sort_" + type, sortMode);
            boolean hideChanged = (hideNames != newHide);
            hideNames = newHide;
            store.putString("hide_names_" + type, hideNames ? "1" : "0");
            if (hideChanged && gridAdapter != null) gridAdapter.notifyDataSetChanged();
            applyFilter();
        });
    }

    private void setupLists() {
        catList = findViewById(R.id.browse_categories);
        catList.setLayoutManager(new LinearLayoutManager(this));
        catAdapter = new CategoryAdapter();
        catAdapter.setHasStableIds(true);
        catList.setAdapter(catAdapter);
        catList.setItemAnimator(null);

        grid = findViewById(R.id.browse_grid);
        GridLayoutManager glm = new GridLayoutManager(this, COLUMNS);
        grid.setLayoutManager(glm);
        grid.setHasFixedSize(true);
        grid.setItemAnimator(null);
        // الأداء الخفيف يخص الحركة والمؤثرات بس: تجهيز صف الصور الجاي يقعد على كل الشاشات
        limitedMemory = Ui.limitedMemory(this);
        grid.setItemViewCacheSize(COLUMNS * (limitedMemory ? 1 : 3));
        grid.addOnScrollListener(new RecyclerView.OnScrollListener() {
            @Override
            public void onScrollStateChanged(@NonNull RecyclerView view, int state) {
                if (state == RecyclerView.SCROLL_STATE_IDLE) schedulePreload();
                else ui.removeCallbacks(preloadNextRow);
            }
        });
        final int spacing = Math.round(14 * getResources().getDisplayMetrics().density);
        grid.addItemDecoration(new RecyclerView.ItemDecoration() {
            @Override
            public void getItemOffsets(@NonNull Rect outRect, @NonNull View view, @NonNull RecyclerView parent, @NonNull RecyclerView.State state) {
                outRect.left = spacing / 2;
                outRect.right = spacing / 2;
                outRect.bottom = spacing;
                outRect.top = 0;
            }
        });
        gridAdapter = new PosterAdapter();
        gridAdapter.setHasStableIds(true);
        grid.setAdapter(gridAdapter);
    }

    // ------------------------------------------------------------------ البيانات

    /** فشل التحميل بلا إنترنت: يُعاد وحده فور عودته. */
    private final Runnable retryWhenOnline = new Runnable() {
        @Override
        public void run() {
            if (isFinishing() || isDestroyed() || !loadFailed) return;
            if (!Work.online(BrowseActivity.this)) { ui.postDelayed(this, 3000); return; }
            // الجهاز متصل بالراوتر، والراوتر قد يكون بلا إنترنت: سؤال صغير لا يذهب إلى سيرفر الاشتراك
            Work.NET.execute(() -> {
                final boolean ok = PlayDoctor.internet();
                ui.post(() -> {
                    if (isFinishing() || isDestroyed() || !loadFailed) return;
                    if (ok) load(false);
                    else ui.postDelayed(this, 10_000);
                });
            });
        }
    };

    private void load(boolean force) {
        if (loading) return;
        loading = true;
        loadFailed = false;
        ui.removeCallbacks(retryWhenOnline);
        // فهرس شعارات القنوات يُحمَّل عند الحاجة فقط (البث المباشر) وفي الخلفية
        if (Models.LIVE.equals(type)) ChannelLogos.preload(this);
        progress.setVisibility(View.VISIBLE);
        empty.setVisibility(View.GONE);
        retry.setVisibility(View.GONE);
        Xtream.IO.execute(() -> {
            List<Models.Category> cats = null;
            List<Models.Item> items = null;
            String error = null;
            try {
                cats = api.categories(type, force);
                items = api.streams(type, force);
            } catch (Exception e) {
                android.util.Log.w("BrowseActivity", "load failed (" + type + ")", e);
                error = "تعذر تحميل المحتوى من السيرفر، أعد المحاولة بعد قليل";
            }
            final List<Models.Category> fc = cats;
            final List<Models.Item> fi = items;
            final String fe = error;
            // الفهرس وعدد كل قسم يُحسبان هنا (عشرات الآلاف من العناصر)، لا على خيط الواجهة
            final Map<String, Models.Item> ids = new HashMap<>(fe == null ? items.size() * 2 : 0);
            final Map<String, Integer> counts = new HashMap<>();
            if (fe == null) {
                for (Models.Item it : items) {
                    ids.put(it.id, it);
                    it.countIn(counts);
                }
            }
            ui.post(() -> {
                loading = false;
                if (isFinishing() || isDestroyed()) return;
                progress.setVisibility(View.GONE);
                if (fe != null) { showLoadError(fe); return; }
                onData(fc, fi, ids, counts);
                refreshOldQuietly();
            });
        });
    }

    private void showLoadError(String msg) {
        loadFailed = true;
        final String offline = "لا يوجد اتصال بالإنترنت — يُعاد التحميل وحده فور عودته";
        boolean online = Work.online(this);
        showEmpty(online ? msg : offline);
        retry.setVisibility(View.VISIBLE);
        retry.requestFocus();
        if (!online) { ui.postDelayed(retryWhenOnline, 3000); return; }
        PlayDoctor.explain(this, r -> {
            if (!loadFailed || isFinishing() || isDestroyed()) return;
            boolean noNet = PlayDoctor.OFFLINE.equals(r.why);
            showEmpty(noNet ? offline : FailPanel.lines(this, r));
            if (noNet) { ui.removeCallbacks(retryWhenOnline); ui.postDelayed(retryWhenOnline, 10_000); }
        });
    }

    /** آخر محاولة تجديد هادئة لكل قائمة: سيرفر متوقف لا يُسأل مع كل فتح للقسم. */
    private static final Map<String, Long> QUIET_TRIES = new HashMap<>();

    /** القائمة المعروضة أقدم من 12 ساعة: تُجدَّد في الخلفية مرة، ويراها العميل في الفتح التالي للقسم. */
    private void refreshOldQuietly() {
        final String key = account.id + "|" + type;
        Long last = QUIET_TRIES.get(key);
        final long now = android.os.SystemClock.elapsedRealtime();
        if ((last != null && now - last < 10 * 60_000L) || !Work.online(this) || api.resting()) return;
        QUIET_TRIES.put(key, now);
        final Store st = store;
        Xtream.IO.execute(() -> {
            if (!api.savedIsOld(type)) return;
            try {
                api.categories(type, true);
                api.streams(type, true);
                st.setLastUpdated(type, System.currentTimeMillis());
            } catch (Exception ignored) { }
        });
    }

    private void onData(List<Models.Category> serverCats, List<Models.Item> items, Map<String, Models.Item> ids, Map<String, Integer> counts) {
        allItems.clear();
        allItems.addAll(items);
        normNames = new java.util.IdentityHashMap<>();
        if (!items.isEmpty()) warmSearchNames(items);
        byId = ids;
        favIds.clear();
        favIds.addAll(store.favorites(type));
        rebuildCategories(serverCats, counts);
        applyFilter();
        focusActiveCategory();
    }

    private void rebuildCategories(List<Models.Category> serverCats, Map<String, Integer> counts) {
        categories.clear();
        categories.add(new Models.Category("all", Lang.t(this, "الكل"), allItems.size(), true));
        categories.add(new Models.Category("favs", Lang.t(this, "المفضلة"), shownCount(store.favorites(type)), true));
        if (Models.LIVE.equals(type)) {
            categories.add(new Models.Category("continue", Lang.t(this, "آخر القنوات المشاهدة"), shownCount(store.continueWatching(type)), true));
        } else {
            categories.add(new Models.Category("continue", Lang.t(this, "متابعة المشاهدة"), shownCount(store.continueWatching(type)), true));
            categories.add(new Models.Category("recent", Lang.t(this, "المضافة حديثاً"), Math.min(RECENT_ITEMS_LIMIT, allItems.size()), true));
            // «⭐ لحظاتي» نافذة مستقلة (زي الويب): ما تبدّلش القسم المعروض
            categories.add(new Models.Category("moments", Lang.isEnglish(this) ? "⭐ My moments" : "⭐ لحظاتي", Moments.count(this), true));
        }
        if (serverCats != null) {
            for (Models.Category c : serverCats) {
                Integer n = counts.get(c.id);
                categories.add(new Models.Category(c.id, c.name, n == null ? 0 : n, false));
            }
        }
        boolean found = false;
        for (Models.Category c : categories) if (c.id.equals(activeCatId)) { found = true; break; }
        if (!found || "moments".equals(activeCatId)) activeCatId = "all";
        catAdapter.notifyDataSetChanged();
    }

    /** عدد ما يظهر فعلاً: الأعمال اللي انحذفت من السيرفر ما تنحسبش (العداد كان يقول 2 والقائمة فاضية). */
    private int shownCount(List<String> ids) {
        if (byId.isEmpty()) return ids.size();
        int n = 0;
        for (String id : ids) if (byId.containsKey(id)) n++;
        return n;
    }

    private void refreshSpecialCounts() {
        favIds.clear();
        favIds.addAll(store.favorites(type));
        for (Models.Category c : categories) {
            if ("favs".equals(c.id)) c.count = shownCount(store.favorites(type));
            else if ("continue".equals(c.id)) c.count = shownCount(store.continueWatching(type));
            else if ("moments".equals(c.id)) c.count = Moments.count(this);
        }
        catAdapter.notifyDataSetChanged();
    }

    // Prefetch only the next row once scrolling settles. Clear obsolete requests
    // on a category change or before playback, without clearing the shared disk cache.
    private final Map<String, com.bumptech.glide.request.target.Target<java.io.File>> previews = new HashMap<>();
    private final Runnable preloadNextRow = () -> {
        if (!browsing || grid == null || grid.getScrollState() != RecyclerView.SCROLL_STATE_IDLE) return;
        GridLayoutManager layout = (GridLayoutManager) grid.getLayoutManager();
        if (layout == null) return;
        int last = layout.findLastVisibleItemPosition();
        if (last == RecyclerView.NO_POSITION) return;
        boolean live = Models.LIVE.equals(type);
        Set<String> next = new java.util.LinkedHashSet<>();
        for (int i = last + 1; i < shown.size() && i <= last + COLUMNS; i++) {
            Models.Item item = shown.get(i);
            String icon = item.icon;
            if (live && (icon == null || icon.trim().isEmpty())) icon = ChannelLogos.logoFor(item.safeName());
            if (icon != null && !icon.trim().isEmpty()) next.add(icon);
        }
        java.util.Iterator<Map.Entry<String, com.bumptech.glide.request.target.Target<java.io.File>>> it =
                previews.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, com.bumptech.glide.request.target.Target<java.io.File>> old = it.next();
            if (!next.contains(old.getKey())) {
                com.bumptech.glide.Glide.with(this).clear(old.getValue());
                it.remove();
            }
        }
        for (String icon : next) {
            if (previews.containsKey(icon)) continue;
            com.bumptech.glide.request.target.Target<java.io.File> target = Ui.prefetch(this, icon, live);
            if (target != null) previews.put(icon, target);
        }
    };

    private void schedulePreload() {
        ui.removeCallbacks(preloadNextRow);
        if (browsing && !limitedMemory) ui.postDelayed(preloadNextRow, 140);
    }

    private void cancelPreload() {
        ui.removeCallbacks(preloadNextRow);
        for (com.bumptech.glide.request.target.Target<java.io.File> target : previews.values()) {
            com.bumptech.glide.Glide.with(this).clear(target);
        }
        previews.clear();
    }

    private void applyFilter() {
        cancelPreload();
        List<Models.Item> base = new ArrayList<>();
        if (!query.isEmpty()) {
            // البحث يشمل كل عناصر النوع (الكل) كما في مشغل الويب
            for (Models.Item it : allItems) if (normName(it).contains(query)) base.add(it);
        } else if ("all".equals(activeCatId)) {
            base.addAll(allItems);
        } else if ("favs".equals(activeCatId)) {
            for (String id : store.favorites(type)) { Models.Item it = byId.get(id); if (it != null) base.add(it); }
        } else if ("continue".equals(activeCatId)) {
            for (String id : store.continueWatching(type)) { Models.Item it = byId.get(id); if (it != null) base.add(it); }
        } else if ("recent".equals(activeCatId)) {
            base.addAll(newest(allItems, RECENT_ITEMS_LIMIT));
        } else {
            for (Models.Item it : allItems) if (it.in(activeCatId)) base.add(it);
        }

        // التقييم والسنة الناقصة من المحفوظ (صفحات الأعمال المفتوحة سابقاً / TMDB) قبل العرض والترتيب
        final String acc = store.activeId();
        MetaCache.fill(this, acc, type, base);
        if ("added".equals(sortMode)) Collections.sort(base, (a, b) -> Long.compare(b.added, a.added));
        // الأعلى تقييماً / الأحدث إصداراً أولاً؛ ما لا يُعرف تقييمه أو سنته في الآخر بترتيبه الأصلي (sort ثابت)
        else if ("rating".equals(sortMode)) Collections.sort(base, (a, b) -> Float.compare(b.rating, a.rating));
        else if ("year".equals(sortMode)) Collections.sort(base, (a, b) -> Integer.compare(b.year, a.year));
        else if ("asc".equals(sortMode)) Collections.sort(base, (a, b) -> a.safeName().compareToIgnoreCase(b.safeName()));
        else if ("desc".equals(sortMode)) Collections.sort(base, (a, b) -> b.safeName().compareToIgnoreCase(a.safeName()));

        shown.clear();
        shown.addAll(base);
        gridAdapter.notifyDataSetChanged();
        grid.scrollToPosition(0);
        schedulePreload();
        // أول 20 بطاقة ناقصة التقييم أو السنة تُكمل من TMDB (مرة لكل عمل في الجلسة)
        ContentMeta.enrichCards(this, acc, type, base, () -> {
            if (gridAdapter != null) gridAdapter.notifyDataSetChanged();
        });

        Models.Category active = null;
        for (Models.Category c : categories) if (c.id.equals(activeCatId)) { active = c; break; }
        title.setText(!query.isEmpty() ? "نتائج البحث" : (active != null ? active.name : "الكل"));
        if (shown.isEmpty()) showEmpty(!query.isEmpty() ? "لا توجد نتائج مطابقة لبحثك" : "لا توجد عناصر في هذا القسم");
        else empty.setVisibility(View.GONE);
    }

    private void showEmpty(String msg) {
        empty.setText(msg);
        empty.setVisibility(View.VISIBLE);
    }

    /**
     * أحدث عناصر القائمة بترتيب الإضافة (والمتساوية بترتيبها في السيرفر). مرور واحد مع كومة صغيرة: كانت
     * القائمة كلها (عشرات الآلاف) تُرتَّب على خيط الواجهة لعرض 50 بطاقة، وهو قسم فتح الأفلام والمسلسلات.
     */
    static List<Models.Item> newest(List<Models.Item> all, int limit) {
        final java.util.PriorityQueue<int[]> heap = new java.util.PriorityQueue<>(limit + 1, (x, y) -> {
            int c = Long.compare(all.get(x[0]).added, all.get(y[0]).added);
            return c != 0 ? c : Integer.compare(y[0], x[0]);
        });
        long worst = Long.MIN_VALUE;
        for (int i = 0; i < all.size(); i++) {
            if (heap.size() >= limit) {
                if (all.get(i).added <= worst) continue;
                heap.poll();
            }
            heap.add(new int[]{i});
            if (heap.size() >= limit) worst = all.get(heap.peek()[0]).added;
        }
        List<Models.Item> out = new ArrayList<>(heap.size());
        while (!heap.isEmpty()) out.add(all.get(heap.poll()[0]));
        Collections.reverse(out);
        return out;
    }

    private void focusActiveCategory() {
        for (int i = 0; i < categories.size(); i++) {
            if (categories.get(i).id.equals(activeCatId)) {
                final int pos = i;
                // الأقسام الخاصة في الأعلى (الكل، المفضلة، متابعة المشاهدة، المضافة حديثاً): تبقى القائمة من
                // أولها فتظهر كلها، بدل أن تُمرَّر إلى "المضافة حديثاً" وتختفي الأقسام فوقها
                catList.scrollToPosition(pos < 6 ? 0 : pos);
                catList.post(() -> {
                    RecyclerView.ViewHolder vh = catList.findViewHolderForAdapterPosition(pos);
                    if (vh != null) vh.itemView.requestFocus();
                });
                return;
            }
        }
    }

    /** نفس تطبيع النص العربي في مساعد الميزو/البحث بالويب. */
    // الأنماط مُجمَّعة مرة واحدة: replaceAll كان يعيد تجميع 4 تعابير لكل اسم مع كل حرف يُكتب في البحث
    private static final java.util.regex.Pattern P_ALEF = java.util.regex.Pattern.compile("[أإآ]");
    private static final java.util.regex.Pattern P_TASHKEEL = java.util.regex.Pattern.compile("[\\u064B-\\u0652]");
    private static final java.util.regex.Pattern P_PUNCT = java.util.regex.Pattern.compile("[-_.:]");
    private static final java.util.regex.Pattern P_SPACES = java.util.regex.Pattern.compile("\\s+");

    static String normalize(String s) {
        if (s == null) return "";
        String t = s.trim().toLowerCase(Locale.ROOT).replace('ة', 'ه').replace('ى', 'ي');
        t = P_ALEF.matcher(t).replaceAll("ا");
        t = P_TASHKEEL.matcher(t).replaceAll("");
        t = P_PUNCT.matcher(t).replaceAll(" ");
        return P_SPACES.matcher(t).replaceAll(" ");
    }

    /** الأسماء المطبَّعة تُحسب مرة واحدة لكل عنصر، لا لكل العناصر مع كل حرف يُكتب في البحث. */
    private java.util.IdentityHashMap<Models.Item, String> normNames = new java.util.IdentityHashMap<>();

    private String normName(Models.Item it) {
        String n = normNames.get(it);
        if (n == null) { n = normalize(it.safeName()); normNames.put(it, n); }
        return n;
    }

    /** تُجهَّز الأسماء المطبَّعة في الخلفية فور التحميل، فلا يتحمل أول حرف في البحث كلفتها على أجهزة TV الضعيفة. */
    private void warmSearchNames(final List<Models.Item> items) {
        if (searchWarmup != null) searchWarmup.interrupt();
        final List<Models.Item> copy = new ArrayList<>(items);
        // خيط منفصل منخفض الأولوية، لا خيوط Xtream.IO (اثنان فقط): لا يؤخر تحميل القوائم ولا التشغيل
        Thread warm = new Thread(() -> {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            final java.util.IdentityHashMap<Models.Item, String> m = new java.util.IdentityHashMap<>(copy.size());
            for (Models.Item it : copy) {
                if (Thread.currentThread().isInterrupted()) return;
                m.put(it, normalize(it.safeName()));
            }
            ui.post(() -> {
                if (isFinishing() || isDestroyed() || allItems.isEmpty() || allItems.get(0) != copy.get(0)) return;
                normNames = m;
            });
        }, "search-warm");
        searchWarmup = warm;
        warm.setDaemon(true);
        warm.start();
    }

    // ------------------------------------------------------------------ الإجراءات

    private long openedAt;

    private void open(Models.Item it) {
        // نقرتان سريعتان على البطاقة كانتا تفتحان الصفحة مرتين (الرجوع يعيد للصفحة نفسها)
        long now = android.os.SystemClock.elapsedRealtime();
        if (now - openedAt < 700) return;
        openedAt = now;
        if (Models.LIVE.equals(type)) {
            List<PlayQueue.Entry> list = new ArrayList<>(shown.size());
            int index = 0;
            final String base = api.liveBase(), ext = "." + api.liveExt();
            for (int n = 0; n < shown.size(); n++) {
                Models.Item c = shown.get(n);
                if (c == it) index = n;
                list.add(new PlayQueue.Entry(base + c.id + ext, c.safeName(), c.icon,
                        "live:" + c.id, c.id, Models.LIVE));
            }
            PlayQueue.set(list, index);
            store.recordContinueWatching(Models.LIVE, it.id);
            Intent i = new Intent(this, PlayerActivity.class);
            i.putExtra("videoUrl", api.streamUrl(Models.LIVE, it.id, "m3u8"));
            i.putExtra("title", it.safeName());
            i.putExtra("posterUrl", it.icon == null ? "" : it.icon);
            i.putExtra("isLive", true);
            i.putExtra("isTv", Store.isTvMode(this));
            i.putExtra("queue", true);
            startActivity(i);
        } else if (Models.VOD.equals(type)) {
            Intent i = new Intent(this, MovieDetailsActivity.class);
            i.putExtra("id", it.id);
            i.putExtra("name", it.safeName());
            i.putExtra("cover", it.icon);
            i.putExtra("ext", it.extension);
            i.putExtra("rating", it.rating);
            startActivity(i);
        } else {
            Intent i = new Intent(this, SeriesDetailsActivity.class);
            i.putExtra("id", it.id);
            i.putExtra("name", it.safeName());
            i.putExtra("cover", it.icon);
            i.putExtra("rating", it.rating);
            startActivity(i);
        }
    }

    private void toggleFavorite(Models.Item it, int position) {
        boolean fav = store.toggleFavorite(type, it.id);
        toast(fav ? "تمت الإضافة إلى المفضلة" : "تمت الإزالة من المفضلة");
        refreshSpecialCounts();
        if ("favs".equals(activeCatId) && query.isEmpty()) applyFilter();
        else if (position >= 0) gridAdapter.notifyItemChanged(position); // -1: البطاقة خرجت من الشاشة في اللحظة نفسها
        else gridAdapter.notifyDataSetChanged();
    }

    private void confirmRemoveFromContinue(Models.Item it, int focusAt) {
        Ui.confirm(this, Lang.t(this, "حذف من متابعة المشاهدة"), "«" + it.safeName() + "»",
                Lang.t(this, "حذف"), () -> removeFromContinue(it, focusAt));
    }

    /** يحذف العمل من «متابعة المشاهدة» ويحدّث القائمة والعداد. */
    private void removeFromContinue(Models.Item it) {
        removeFromContinue(it, -1);
    }

    /**
     * focusAt >= 0: الحذف صار بالريموت من الـ✕، فالتركيز يمشي للبطاقة اللي جات مكان المحذوفة
     * (أو اللي قبلها لو كانت الأخيرة)، ولو القائمة فضت يرجع لقائمة الأقسام، بدل ما يضيع.
     */
    private void removeFromContinue(Models.Item it, int focusAt) {
        store.removeContinueWatching(type, it.id);
        TvHome.forget(this, type, it.id);
        refreshSpecialCounts();
        if ("continue".equals(activeCatId)) {
            applyFilter();
            if (focusAt >= 0) {
                if (shown.isEmpty()) {
                    focusActiveCategory();
                } else {
                    int target = Math.min(focusAt, shown.size() - 1);
                    grid.scrollToPosition(target);
                    focusGridWhenReady(target, 0);
                }
            }
        }
        toast(Lang.t(this, "تم الحذف من متابعة المشاهدة"));
    }

    /** البطاقة ما تكونش مرسومة لحظة التمرير؛ نحاول نركّز عليها في إطارات الرسم الجاية. */
    private void focusGridWhenReady(int pos, int tries) {
        grid.postOnAnimation(() -> {
            if (isFinishing() || !"continue".equals(activeCatId) || !query.isEmpty() || pos >= shown.size()) return;
            RecyclerView.ViewHolder vh = grid.findViewHolderForAdapterPosition(pos);
            if (vh != null && vh.itemView.isShown() && vh.itemView.requestFocus()) return;
            if (tries < 30) focusGridWhenReady(pos, tries + 1);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        browsing = true;
        schedulePreload();
        if (nav != null) nav.start();
        // قد تكون المفضلة أو متابعة المشاهدة تغيّرت من شاشة التفاصيل
        if (!categories.isEmpty()) {
            refreshSpecialCounts();
            if (specialChanged()) applyFilter();
            else gridAdapter.notifyDataSetChanged();
        }
    }

    /**
     * هل تغيّرت القائمة المعروضة (المفضلة أو متابعة المشاهدة) في شاشة أخرى؟ كان الرجوع من أي فيلم يعيد
     * القائمة لأولها حتى بلا تغيير، وكذلك نتائج البحث.
     */
    private boolean specialChanged() {
        if (!query.isEmpty()) return false;
        List<String> ids;
        if ("favs".equals(activeCatId)) ids = store.favorites(type);
        else if ("continue".equals(activeCatId)) ids = store.continueWatching(type);
        else return false;
        List<String> now = new ArrayList<>();
        for (String id : ids) if (byId.containsKey(id)) now.add(id);
        List<String> before = new ArrayList<>();
        for (Models.Item it : shown) before.add(it.id);
        return "default".equals(sortMode) ? !now.equals(before) : now.size() != before.size() || !new HashSet<>(now).equals(new HashSet<>(before));
    }

    @Override
    protected void onPause() {
        browsing = false;
        cancelPreload();
        super.onPause();
        if (nav != null) nav.stop();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacks(applySearch);
        ui.removeCallbacks(retryWhenOnline);
        ui.removeCallbacks(preloadNextRow);
        if (searchWarmup != null) searchWarmup.interrupt();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (searchBox.getVisibility() == View.VISIBLE) {
            searchInput.setText("");
            searchBox.setVisibility(View.GONE);
            hideKeyboard();
            return;
        }
        super.onBackPressed();
    }

    // ------------------------------------------------------------------ المحوّلات

    private class CategoryAdapter extends RecyclerView.Adapter<CategoryAdapter.VH> {
        class VH extends RecyclerView.ViewHolder {
            final TextView name, count;
            VH(View v) {
                super(v);
                name = v.findViewById(R.id.cat_name);
                count = v.findViewById(R.id.cat_count);
            }
        }

        @NonNull
        @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.nat_item_category, parent, false);
            VH h = new VH(v);
            // بالإنجليزية: اسم قسم عربي من السيرفر يبدأ من اليسار مثل باقي الأسطر، لا يقفز لليمين
            if (Lang.isEnglish(BrowseActivity.this)) h.name.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
            return h;
        }

        @Override
        public void onBindViewHolder(@NonNull VH h, int position) {
            final Models.Category c = categories.get(position);
            Lang.keep(h.name, !c.special); // أقسام السيرفر كما هي، وأقسام المشغل (المفضلة، الكل...) تُترجم
            h.name.setText(Lang.isEnglish(BrowseActivity.this) ? c.name : "\u200F" + c.name);
            h.count.setText(c.count > 0 || c.special ? String.valueOf(c.count) : "");
            h.itemView.setActivated(c.id.equals(activeCatId));
            h.itemView.setOnClickListener(v -> {
                if ("moments".equals(c.id)) {
                    Moments.show(BrowseActivity.this, () -> { if (!isFinishing()) refreshSpecialCounts(); });
                    return;
                }
                int previous = -1;
                for (int n = 0; n < categories.size(); n++) if (categories.get(n).id.equals(activeCatId)) { previous = n; break; }
                activeCatId = c.id;
                store.putString("last_cat_" + type, activeCatId);
                if (!query.isEmpty()) {
                    searchInput.setText("");
                    searchBox.setVisibility(View.GONE);
                }
                if (previous >= 0) notifyItemChanged(previous);
                int at = h.getBindingAdapterPosition();
                if (at >= 0) notifyItemChanged(at);
                applyFilter();
            });
        }

        @Override
        public int getItemCount() {
            return categories.size();
        }

        @Override
        public long getItemId(int position) {
            return categories.get(position).id.hashCode();
        }
    }

    private class PosterAdapter extends RecyclerView.Adapter<PosterAdapter.VH> {
        class VH extends RecyclerView.ViewHolder {
            final ImageView img, fav, del;
            final TextView name, rating, year;
            final android.widget.ProgressBar progress;
            VH(View v) {
                super(v);
                progress = v.findViewById(R.id.poster_progress);
                Fx.noRing(v);
                img = v.findViewById(R.id.poster_img);
                fav = v.findViewById(R.id.poster_fav);
                del = v.findViewById(R.id.poster_del);
                name = v.findViewById(R.id.poster_title);
                rating = v.findViewById(R.id.poster_rating);
                year = v.findViewById(R.id.poster_year);
                applyFocusScale(v, 1.06f);
                applyFocusScale(del, 1.2f);
            }
        }

        @NonNull
        @Override
        public VH onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
            View v = LayoutInflater.from(parent.getContext()).inflate(R.layout.nat_item_poster, parent, false);
            return new VH(v);
        }

        @Override
        public void onBindViewHolder(@NonNull VH h, int position) {
            final Models.Item it = shown.get(position);
            boolean isLive = Models.LIVE.equals(type);
            // الشعارات تُعرض كاملة في منتصف الصندوق، والملصقات تملؤه (نفس الويب)
            h.img.setScaleType(isLive ? ImageView.ScaleType.FIT_CENTER : ImageView.ScaleType.CENTER_CROP);
            int pad = isLive ? Math.round(h.itemView.getResources().getDisplayMetrics().density * 22) : 0;
            h.img.setPadding(pad, pad, pad, pad);
            if (isLive) {
                // أغلب السيرفرات لا ترسل شعار القناة، فنكمله من الفهرس المدمج باسم القناة
                String logo = it.icon;
                if (logo == null || logo.trim().isEmpty()) logo = ChannelLogos.logoFor(it.safeName());
                Ui.loadChannelLogo(h.img, logo, Ui.logoPlaceholder());
            } else {
                Ui.loadImage(h.img, it.icon, Ui.logoPlaceholder());
            }
            Lang.title(h.name, it.safeName());
            h.name.setVisibility(hideNames ? View.GONE : View.VISIBLE);
            h.fav.setVisibility(favIds.contains(it.id) ? View.VISIBLE : View.GONE);
            // «متابعة المشاهدة» (أفلام/مسلسلات، بلا بحث): ✕ مكان التقييم
            final boolean contMode = !isLive && "continue".equals(activeCatId) && query.isEmpty();
            h.del.setVisibility(contMode ? View.VISIBLE : View.GONE);
            // الريموت يوصل للـ✕ بسهم فوق من البطاقة (Fx.move)، فيقبل التركيز في هذا القسم فقط
            h.del.setFocusable(contMode);
            h.del.setOnClickListener(contMode ? v -> removeFromContinue(it, v.isFocused() ? h.getBindingAdapterPosition() : -1) : null);
            if (!isLive && (it.rating <= 0 || it.year <= 0)) {
                // رجع العميل من صفحة العمل: ما حُفظ هناك يظهر على البطاقة فوراً
                MetaCache.fill(BrowseActivity.this, store.activeId(), type, java.util.Collections.singletonList(it));
            }
            if (!isLive && it.year > 0) {
                h.year.setText(String.valueOf(it.year));
                h.year.setVisibility(View.VISIBLE);
            } else {
                h.year.setVisibility(View.GONE);
            }
            if (!contMode && !isLive && it.rating > 0) {
                h.rating.setText(Ui.ratingText(it.rating));
                h.rating.setVisibility(View.VISIBLE);
            } else {
                h.rating.setVisibility(View.GONE);
            }
            long[] watched = Models.VOD.equals(type) ? store.position("vod:" + it.id) : null;
            if (watched != null && watched[1] > 0) {
                h.progress.setProgress((int) Math.min(1000, watched[0] * 1000 / watched[1]));
                h.progress.setVisibility(View.VISIBLE);
            } else {
                h.progress.setVisibility(View.GONE);
            }
            h.itemView.setOnClickListener(v -> open(it));
            // ضغطة طويلة / زر القائمة: في «متابعة المشاهدة» تأكيد الحذف، وفي غيرها المفضلة كالعادة
            h.itemView.setOnLongClickListener(v -> {
                if (contMode) confirmRemoveFromContinue(it, v.isFocused() ? h.getBindingAdapterPosition() : -1);
                else toggleFavorite(it, h.getBindingAdapterPosition());
                return true;
            });
            h.itemView.setOnKeyListener((v, keyCode, e) -> {
                if (e.getAction() == KeyEvent.ACTION_DOWN && keyCode == KeyEvent.KEYCODE_MENU) {
                    if (contMode) confirmRemoveFromContinue(it, h.getBindingAdapterPosition());
                    else toggleFavorite(it, h.getBindingAdapterPosition());
                    return true;
                }
                return false;
            });
        }

        @Override
        public int getItemCount() {
            return shown.size();
        }

        @Override
        public long getItemId(int position) {
            String id = shown.get(position).id;
            return id == null ? position : id.hashCode();
        }

        @Override
        public void onViewRecycled(@NonNull VH holder) {
            com.bumptech.glide.Glide.with(holder.img.getContext().getApplicationContext()).clear(holder.img);
            super.onViewRecycled(holder);
        }
    }
}
