"""
رفع ملفات الموقع إلى الاستضافة عبر FTP مشفّر (FTPS) مع إعادة استخدام جلسة التشفير في قناة النقل.

لماذا: إضافة الرفع في المحرّر كانت تفشل (Timeout ثم انقطاع TLS في قناة النقل) لأن سيرفر الاستضافة
(Pure-FTPd) يحتاج أن تعيد قناة نقل الملف استخدام جلسة التشفير نفسها التي فُتحت عند الدخول.

الاستخدام (من مجلد المشروع):
    python scripts/ftp-upload.py                 ← يرفع الملفات المتغيّرة منذ آخر رفع ناجح
    python scripts/ftp-upload.py index.html ui.js ← يرفع ملفات محددة فقط
    python scripts/ftp-upload.py --all            ← يرفع كل ملفات الموقع والصور

كلمة المرور تُطلب عند التشغيل بشكل مخفي، ولا تُحفظ في أي مكان.
"""
import ftplib
import getpass
import hashlib
import json
import os
import ssl
import sys
import time

HOST = "ls55.server.ly"           # نفس سيرفر almezo.store (102.213.180.4)، والاسم الذي تصدر له شهادة التشفير
USER = "admin@almezo.store"
REMOTE_ROOT = "/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE_FILE = os.path.join(ROOT, ".ftp-upload-state.json")   # بصمات آخر رفع ناجح (بلا أي كلمة مرور)

WEB_EXT = {".html", ".css", ".js", ".json", ".ico", ".png", ".jpg", ".jpeg", ".svg", ".webp", ".php"}
SPECIAL = {".htaccess", "php.ini"}
EXCLUDE = {"package.json", "package-lock.json", "firebase.json", "firestore.indexes.json",
           "capacitor.config.json", "firestore.rules", "jsconfig.json", ".ftp-upload-state.json"}


class ReusedSessionFTP(ftplib.FTP_TLS):
    """قناة النقل تعيد استخدام جلسة TLS الخاصة بقناة التحكم (يتطلبها Pure-FTPd)."""

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


def web_files():
    out = []
    for name in os.listdir(ROOT):
        p = os.path.join(ROOT, name)
        if not os.path.isfile(p) or name in EXCLUDE:
            continue
        if os.path.splitext(name)[1].lower() in WEB_EXT or name in SPECIAL:
            out.append(name)
    for folder in ("photo", "sounds", "vendor", "player-themes"):
        for dirpath, _, names in os.walk(os.path.join(ROOT, folder)):
            for n in names:
                out.append(os.path.relpath(os.path.join(dirpath, n), ROOT).replace("\\", "/"))
    return sorted(out)


def digest(rel):
    with open(os.path.join(ROOT, rel), "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()


def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(state):
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=1, sort_keys=True)


def ensure_dir(ftp, rel_dir, made):
    if not rel_dir or rel_dir in made:
        return
    cur = REMOTE_ROOT.rstrip("/")
    for part in rel_dir.split("/"):
        cur = cur + "/" + part
        try:
            ftp.mkd(cur)
        except ftplib.error_perm:
            pass  # موجود
    made.add(rel_dir)


def main():
    args = sys.argv[1:]
    state = load_state()
    if "--all" in args:
        files = web_files()
        if "--force" not in args:
            files = [f for f in files if state.get(f) != digest(f)]
    elif args:
        files = [a.replace("\\", "/") for a in args]
    else:
        files = [f for f in web_files() if state.get(f) != digest(f)]
        if not state:
            print("أول تشغيل: لا يوجد سجل رفع سابق، سيُرفع كل شيء مرة واحدة ثم المتغيّر فقط بعدها.")

    if not files:
        print("✅ لا توجد ملفات متغيّرة منذ آخر رفع.")
        return
    print(f"سيتم رفع {len(files)} ملف إلى {HOST}:")
    for f in files[:30]:
        print("  -", f)
    if len(files) > 30:
        print(f"  ... و {len(files) - 30} ملف آخر")

    password = getpass.getpass(f"كلمة مرور FTP للحساب {USER} (مخفية): ")

    def connect():
        c = ReusedSessionFTP(context=ssl.create_default_context(), timeout=90)
        c.connect(HOST, 21)
        c.auth()
        c.login(USER, password)
        c.prot_p()
        c.set_pasv(True)
        return c

    ftp = connect()
    print("🔐 تم الدخول بنجاح (اتصال مشفّر).")

    made, ok, failed = set(), 0, []
    for rel in files:
        local = os.path.join(ROOT, rel)
        if not os.path.isfile(local):
            failed.append((rel, "غير موجود محلياً"))
            continue
        last_err = None
        for attempt in range(1, 5):
            try:
                ensure_dir(ftp, os.path.dirname(rel), made)
                with open(local, "rb") as fh:
                    ftp.storbinary("STOR " + REMOTE_ROOT.rstrip("/") + "/" + rel, fh)
                state[rel] = digest(rel)
                save_state(state)  # يُحفظ بعد كل ملف: التشغيل التالي يكمل من حيث توقف
                ok += 1
                print("  ✓", rel + (f"  (بعد {attempt} محاولات)" if attempt > 1 else ""))
                last_err = None
                break
            except ftplib.error_perm as e:
                last_err = e  # رفض صريح من السيرفر (صلاحيات/مسار): لا فائدة من الإعادة
                break
            except Exception as e:
                last_err = e
                print(f"  … انقطع الاتصال عند {rel}، إعادة الاتصال ({attempt}/4)")
                try:
                    ftp.close()
                except Exception:
                    pass
                time.sleep(3 * attempt)
                try:
                    ftp = connect()
                    made = set()
                except Exception as ce:
                    last_err = ce
        if last_err is not None:
            failed.append((rel, str(last_err)[:120]))
            print("  ✗", rel, "-", str(last_err)[:120])
    try:
        ftp.quit()
    except Exception:
        pass
    save_state(state)

    print(f"\nتم رفع {ok} من {len(files)} ملف.")
    if failed:
        print("فشل:")
        for rel, why in failed:
            print("  -", rel, ":", why)
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except ftplib.error_perm as e:
        print("❌ رفض السيرفر:", e, "\n(530 = كلمة المرور أو اسم المستخدم غير صحيح)")
        sys.exit(1)
    except KeyboardInterrupt:
        print("\nتم الإلغاء.")
