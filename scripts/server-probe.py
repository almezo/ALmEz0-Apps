"""
فحص جودات البث في سيرفرات IPTV (خطوة دراسة قبل أي "جودة ذكية").

يجيب عن سؤالين لكل سيرفر:
  1) هل روابط m3u8 للبث المباشر فيها أكثر من جودة (يقدر المشغل يبدّل وحده)؟
  2) هل القنوات مكررة بأسماء جودات (FHD / HD / SD ...)؟ وكم تستهلك كل واحدة فعلاً؟

الحسابات في scripts/server-probe-accounts.json (لا يُرفع لقت هب ولا للموقع):
  {
    "001": {"user": "...", "pass": "..."},
    "002": {"user": "...", "pass": "...", "host": "http://اختياري-لو-تغيّر-الهوست"},
    "003": {"user": "...", "pass": "...", "names_only": true}
  }
  names_only = تحليل أسماء القنوات فقط بدون فتح أي بث (للسيرفر الحساس للحظر).

حدود هادئة حتى لا يحظر السيرفر الـIP (راجع xtream-panel-rate-limits):
  - سيرفر واحد في كل مرة، وطلب واحد في كل مرة.
  - قناتان كحد أقصى لكل سيرفر، و20 ثانية بين كل فتح بث.
  - لا فحص للبث إلا إذا كان الحساب فاضي تماماً (active_cons = 0) قبل كل عينة.
  - سيرفر 001 أسماء فقط دائماً. معدل البث من مقطع واحد = تقديري.
لا تُطبع كلمات المرور ولا روابط البث الكاملة أبداً.

التشغيل:  python scripts/server-probe.py            (كل السيرفرات في الملف)
          python scripts/server-probe.py 001 004   (سيرفرات محددة)
"""
import json, os, re, sys, time, urllib.request, urllib.parse
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ACC_FILE = os.path.join(ROOT, 'scripts', 'server-probe-accounts.json')
REPORT = os.path.join(ROOT, 'scripts', 'server-probe-report.json')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ALmEz0/Probe'
STREAM_GAP = 20      # ثوانٍ بين كل فتح بث
MAX_SAMPLES = 2      # قنوات لكل سيرفر
NAMES_ONLY_ALWAYS = {'001'}  # سيرفر اكس يحظر بسرعة: أسماء فقط مهما كان في ملف الحسابات

QUALITY_TOKENS = [
    ('4K', r'4K|UHD|2160P?'),
    ('FHD', r'FHD|FULL\s*HD|1080P?|1080I'),
    ('HD', r'HD|720P?'),
    ('SD', r'SD|480P?|576P?'),
    ('LOW', r'LOW|LQ|360P?|240P?|MOBILE'),
]
CODEC_TOKENS = r'HEVC|H\.?265|X265'


def say(*a):
    print(*a, flush=True)


def get(url, limit=262144, timeout=20):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.geturl(), r.read(limit)


def api(host, user, pw, action=None):
    q = {'username': user, 'password': pw}
    if action:
        q['action'] = action
    st, _, body = get(host.rstrip('/') + '/player_api.php?' + urllib.parse.urlencode(q), limit=200 * 1024 * 1024, timeout=60)
    return json.loads(body.decode('utf-8', 'replace'))


def quality_of(name):
    n = ' ' + name.upper() + ' '
    for label, rx in QUALITY_TOKENS:
        if re.search(r'(?<![A-Z0-9])(' + rx + r')(?![A-Z0-9])', n):
            # "HD" وحدها جزء من FHD/UHD؛ الحدود أعلاه تمنع ذلك
            return label
    return ''


def base_name(name):
    n = name.upper()
    n = re.sub(r'^[^A-Z؀-ۿ0-9]*', '', n)                 # رموز وأعلام في البداية
    n = re.sub(r'^([A-Z]{2,3}|VIP|\|[A-Z]{2,3}\|)\s*[:|\-]\s*', '', n)  # AR: / VIP - / |AR|
    n = re.sub(r'[\[\(].*?[\]\)]', ' ', n)                          # [1080P] (HD)
    for _, rx in QUALITY_TOKENS:
        n = re.sub(r'(?<![A-Z0-9])(' + rx + r')(?![A-Z0-9])', ' ', n)
    n = re.sub(r'(?<![A-Z0-9])(' + CODEC_TOKENS + r'|RAW|BACKUP|ᴴᴰ|ᶠᴴᴰ|ᵁᴴᴰ)(?![A-Z0-9])', ' ', n)
    n = re.sub(r'[^A-Z0-9؀-ۿ]+', ' ', n)
    n = re.sub(r'\b0+(\d)', r'\1', n)                               # 01 -> 1
    return re.sub(r'\s+', ' ', n).strip()


def analyse_names(streams):
    groups = defaultdict(list)
    tagged = 0
    for s in streams:
        name = str(s.get('name') or '')
        q = quality_of(name)
        if q:
            tagged += 1
        b = base_name(name)
        if b:
            groups[b].append((q or '?', name, s.get('stream_id')))
    multi = {b: v for b, v in groups.items() if len({q for q, _, _ in v if q != '?'}) >= 2}
    examples = sorted(multi.items(), key=lambda kv: -len(kv[1]))[:6]
    return {
        'channels': len(streams),
        'with_quality_tag': tagged,
        'multi_quality_groups': len(multi),
        'channels_in_those_groups': sum(len(v) for v in multi.values()),
        'examples': [{'base': b, 'versions': sorted({q for q, _, _ in v})} for b, v in examples],
    }, multi


def parse_attrs(line):
    return dict(re.findall(r'([A-Z\-]+)=("[^"]*"|[^,]*)', line))


def probe_stream(host, user, pw, sid):
    """يفتح قائمة m3u8 لقناة واحدة: هل هي متعددة الجودات؟ وإلا يقيس معدل البث من مقطع واحد."""
    url = '%s/live/%s/%s/%s.m3u8' % (host.rstrip('/'), urllib.parse.quote(user), urllib.parse.quote(pw), sid)
    out = {'stream_id': sid}
    try:
        st, final, body = get(url, limit=262144, timeout=20)
    except Exception as e:
        out['error'] = type(e).__name__ + (' %s' % e.code if hasattr(e, 'code') else '')
        return out
    text = body.decode('utf-8', 'replace')
    if '#EXTM3U' not in text[:200]:
        out['kind'] = 'ليست قائمة m3u8 (السيرفر يبعث بث TS مباشر غالباً)'
        return out
    if '#EXT-X-STREAM-INF' in text:
        variants = []
        lines = text.splitlines()
        for i, l in enumerate(lines):
            if l.startswith('#EXT-X-STREAM-INF'):
                a = parse_attrs(l.split(':', 1)[1])
                variants.append({'bandwidth_mbps': round(int(a.get('BANDWIDTH', '0') or 0) / 1e6, 2), 'resolution': a.get('RESOLUTION', '?').strip('"')})
        # قائمة رئيسية فيها نسخة وحدة (أو نسخ بنفس الدقة والسرعة تقريباً) مش تعدد جودات حقيقي
        distinct = []
        for v in variants:
            if not any(v['resolution'] == d['resolution'] and abs(v['bandwidth_mbps'] - d['bandwidth_mbps']) <= 0.2 * max(d['bandwidth_mbps'], 0.1) for d in distinct):
                distinct.append(v)
        out['variants'] = variants
        out['kind'] = 'متعددة الجودات (%d نسخ مختلفة)' % len(distinct) if len(distinct) >= 2 else 'قائمة رئيسية لكن جودة وحدة فعلياً'
        return out
    out['kind'] = 'جودة واحدة'
    segs = []
    dur = None
    for l in text.splitlines():
        if l.startswith('#EXTINF:'):
            try:
                dur = float(l.split(':', 1)[1].split(',')[0])
            except ValueError:
                dur = None
        elif l and not l.startswith('#') and dur:
            segs.append((dur, l.strip()))
            dur = None
    if not segs:
        return out
    d, seg = segs[-1]
    seg_url = urllib.parse.urljoin(final, seg)
    try:
        t0 = time.time()
        _, _, data = get(seg_url, limit=25 * 1024 * 1024, timeout=30)
        out['segment_seconds'] = round(d, 1)
        out['bitrate_mbps_estimate'] = round(len(data) * 8 / d / 1e6, 2)  # من مقطع واحد: تقديري، اللقطات السريعة أعلى
        out['download_seconds'] = round(time.time() - t0, 1)
        res = re.search(rb'\x00\x00\x00\x01\x67', data[:200000])  # وجود H.264 تقريبي
        out['h264_seen'] = bool(res)
    except Exception as e:
        out['segment_error'] = type(e).__name__
    return out


def pick_samples(streams, multi):
    picks = []
    sporty = re.compile(r'BEIN|SPORT|رياض|SSC|ALKASS|AD SPORT', re.I)
    for b, v in sorted(multi.items(), key=lambda kv: (not sporty.search(kv[0]), -len(kv[1]))):
        byq = {}
        for q, name, sid in v:
            byq.setdefault(q, (name, sid))
        order = [q for q in ('FHD', '4K', 'HD', 'SD', 'LOW') if q in byq]
        if len(order) >= 2:
            hi, lo = byq[order[0]], byq[order[-1]]
            picks = [(order[0], hi[0], hi[1]), (order[-1], lo[0], lo[1])]
            break
    if not picks:
        for s in streams:
            if sporty.search(str(s.get('name') or '')):
                picks.append((quality_of(str(s.get('name'))) or '?', s.get('name'), s.get('stream_id')))
                break
        if not picks and streams:
            picks.append(('?', streams[0].get('name'), streams[0].get('stream_id')))
    return picks[:MAX_SAMPLES]


def main():
    if not os.path.exists(ACC_FILE):
        say('ما لقيتش ملف الحسابات:', ACC_FILE)
        say('اعمله بالشكل المكتوب أعلى هذا السكربت (حساب تجريبي واحد لكل سيرفر).')
        return 1
    accounts = json.load(open(ACC_FILE, encoding='utf-8'))
    hosts = json.load(open(os.path.join(ROOT, 'servers.json'), encoding='utf-8'))
    only = sys.argv[1:]
    report = {}
    for code, acc in accounts.items():
        if only and code not in only:
            continue
        host = (acc.get('host') or hosts.get(code) or '').rstrip('/')
        say('\n==== سيرفر %s  (%s) ====' % (code, host))
        r = report[code] = {'host': host}
        try:
            info = api(host, acc['user'], acc['pass'])
            ui = info.get('user_info') or {}
            r['login'] = {k: ui.get(k) for k in ('auth', 'status', 'max_connections', 'active_cons', 'allowed_output_formats')}
            say('الدخول:', json.dumps(r['login'], ensure_ascii=False))
            if str(ui.get('auth')) != '1':
                say('الحساب ما دخلش، نتخطى السيرفر.')
                continue
            time.sleep(2)
            streams = api(host, acc['user'], acc['pass'], 'get_live_streams')
            if not isinstance(streams, list):
                streams = []
            names, multi = analyse_names(streams)
            r['names'] = names
            say('القنوات: %d | عليها اسم جودة: %d | مجموعات بأكثر من جودة: %d' % (
                names['channels'], names['with_quality_tag'], names['multi_quality_groups']))
            for ex in names['examples']:
                say('   مثال:', ex['base'], '←', ' / '.join(ex['versions']))
            if acc.get('names_only') or code in NAMES_ONLY_ALWAYS:
                say('أسماء فقط: بدون فتح بث.')
                continue
            r['streams'] = []
            for q, name, sid in pick_samples(streams, multi):
                time.sleep(STREAM_GAP)
                # قبل كل عينة: الحساب لازم يكون فاضي تماماً (صفر اتصالات). أي شك = نوقف
                try:
                    ui = (api(host, acc['user'], acc['pass']).get('user_info') or {})
                    active = int(ui.get('active_cons'))
                except Exception:
                    active = None
                if active != 0:
                    say('الحساب مستخدم أو حالته مش واضحة (active_cons=%s)، نوقف فتح البث في هذا السيرفر.' % active)
                    r['streams_stopped'] = 'account busy or unknown'
                    break
                time.sleep(3)
                res = probe_stream(host, acc['user'], acc['pass'], sid)
                res['label'] = q
                res['name'] = name
                r['streams'].append(res)
                say('   قناة [%s] %s → %s' % (q, name, json.dumps({k: v for k, v in res.items() if k not in ('name', 'label', 'stream_id')}, ensure_ascii=False)))
        except Exception as e:
            r['error'] = type(e).__name__ + ': ' + str(e)[:120].replace(acc.get('pass', '\x00'), '***')
            say('خطأ:', r['error'])
        time.sleep(STREAM_GAP)
    json.dump(report, open(REPORT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    say('\nالتقرير محفوظ في', REPORT)
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
