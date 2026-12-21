"""
مواقيت الصلاة الرسمية للمدن الليبية (الهيئة العامة للأوقاف والشؤون الإسلامية) → ملف صغير داخل البرنامج.

المصدر: https://github.com/Jawad18750/libya-prayer-times (CC BY 4.0)
النسب المطلوب: «الهيئة العامة للأوقاف والشؤون الإسلامية» و«ذكر · dhikr.ly». غيّرنا شكل الملف بس (ضغط)، الأوقات كما هي.

الاستعمال (بعد تنزيل data/cities.json و data/libya-prayer-times.csv من المستودع في مجلد واحد):
    python scripts/prayer-ly-pack.py <مجلد البيانات>

الناتج:
    player-data/prayer-ly.js                      (برنامج الكمبيوتر: window.MZ_PRAYER_LY)
    android/app/src/main/assets/prayer-ly.txt     (أندرويد: سطر لكل مدينة، الحقول بينها Tab:
                                                   slug، عربي، إنجليزي، lat، lon، أول يوم «f,f,f,f,f,f»، الفروق)

الشكل: لكل مدينة [slug, الاسم بالعربي, الاسم بالإنجليزي, lat, lon]، وأول يوم (1 يناير) لكل صلاة بالدقايق
من منتصف الليل بتوقيت ليبيا، وبعدها 365 حرف لكل صلاة: فرق كل يوم عن اللي قبله (-5..+5) كحرف من 'a' إلى 'k'.
الأيام بترتيب سنة كبيسة (فيها 29 فبراير)؛ السنة العادية تتخطاه.
"""
import csv
import json
import os
import sys

NAMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']


def main():
    src = sys.argv[1]
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cities = json.load(open(os.path.join(src, 'cities.json'), encoding='utf-8'))
    rows = list(csv.DictReader(open(os.path.join(src, 'libya-prayer-times.csv'), encoding='utf-8-sig')))
    by = {}
    for r in rows:
        by.setdefault(r['city'], []).append(r)
    out = {'v': 1, 'src': 'الهيئة العامة للأوقاف والشؤون الإسلامية · dhikr.ly (CC BY 4.0)',
           'cities': [], 'first': [], 'days': []}
    for c in cities:
        days = sorted(by[c['slug']], key=lambda r: (int(r['month']), int(r['day'])))
        assert len(days) == 366, c['slug']
        first, deltas = [], []
        for n in NAMES:
            v = [int(r[n][:2]) * 60 + int(r[n][3:]) for r in days]
            first.append(v[0])
            for a, b in zip(v, v[1:]):
                assert -5 <= b - a <= 5, (c['slug'], n, a, b)
                deltas.append(chr(ord('f') + b - a))
        for r in days:  # ترتيب الأوقات في كل يوم
            v = [int(r[n][:2]) * 60 + int(r[n][3:]) for n in NAMES]
            assert v == sorted(v), (c['slug'], r['month'], r['day'])
        out['cities'].append([c['slug'], c['name_ar'], c['name_en'], round(c['lat'], 5), round(c['lng'], 5)])
        out['first'].append(first)
        out['days'].append(''.join(deltas))
    text = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(root, 'player-data', 'prayer-ly.js'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('// مواقيت الأوقاف الليبية — مولّد من scripts/prayer-ly-pack.py، لا تعدّله بيدك\n')
        f.write('window.MZ_PRAYER_LY=' + text + ';\n')
    with open(os.path.join(root, 'android', 'app', 'src', 'main', 'assets', 'prayer-ly.txt'), 'w', encoding='utf-8', newline='\n') as f:
        for c, first, days in zip(out['cities'], out['first'], out['days']):
            f.write('\t'.join([c[0], c[1], c[2], repr(c[3]), repr(c[4]), ','.join(map(str, first)), days]) + '\n')
    print('cities', len(out['cities']), 'bytes', len(text.encode('utf-8')))


if __name__ == '__main__':
    main()
