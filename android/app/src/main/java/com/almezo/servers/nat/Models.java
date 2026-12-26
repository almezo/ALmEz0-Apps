package com.almezo.servers.nat;

/** نماذج بيانات خفيفة جداً (حقول قليلة فقط) لتقليل استهلاك الذاكرة مع عشرات آلاف العناصر. */
public final class Models {

    private Models() { }

    public static final String LIVE = "live";
    public static final String VOD = "vod";
    public static final String SERIES = "series";

    public static final class Category {
        public final String id;
        public final String name;
        public int count;
        /** أقسام خاصة: الكل، المفضلة، متابعة المشاهدة، المضافة حديثاً */
        public final boolean special;

        public Category(String id, String name, int count, boolean special) {
            this.id = id;
            this.name = name;
            this.count = count;
            this.special = special;
        }
    }

    public static final class Item {
        /** stream_id للقنوات والأفلام، series_id للمسلسلات */
        public String id;
        public String name;
        public String icon;
        public String categoryId;
        /** أقسام أخرى للعمل نفسه غير categoryId (لوحات حديثة تضع الفيلم في أكثر من قسم)، أو null. */
        private String[] moreCats;
        public String extension;
        public float rating;
        public long added;
        /** سنة الإصدار (0 = غير معروفة): من القائمة أو الاسم أو MetaCache */
        public int year;
        /** التصنيف كما يرسله السيرفر (متوفر غالباً في قائمة المسلسلات، ونادراً في قائمة الأفلام) */
        public String genre;

        public String safeName() {
            return name == null ? "" : name;
        }

        void setMoreCats(java.util.List<String> all) {
            java.util.LinkedHashSet<String> s = new java.util.LinkedHashSet<>(all);
            if (categoryId == null || categoryId.isEmpty()) categoryId = all.get(0);
            s.remove(categoryId);
            moreCats = s.isEmpty() ? null : s.toArray(new String[0]);
        }

        /** هل العمل في هذا القسم؟ */
        public boolean in(String cat) {
            if (cat == null) return false;
            if (cat.equals(categoryId)) return true;
            if (moreCats != null) for (String c : moreCats) if (cat.equals(c)) return true;
            return false;
        }

        /** هل العمل في واحد من هذه الأقسام؟ */
        public boolean inAny(java.util.Set<String> cats) {
            if (cats.contains(categoryId)) return true;
            if (moreCats != null) for (String c : moreCats) if (cats.contains(c)) return true;
            return false;
        }

        /** يزيد عدّاد كل قسم فيه هذا العمل. */
        public void countIn(java.util.Map<String, Integer> counts) {
            if (categoryId != null) counts.merge(categoryId, 1, Integer::sum);
            if (moreCats != null) for (String c : moreCats) counts.merge(c, 1, Integer::sum);
        }
    }

    public static final class Account {
        public String id;
        public String serverCode;
        public String host;
        public String username;
        public String password;
        public String userInfoJson;
        public long savedAt;
    }
}
