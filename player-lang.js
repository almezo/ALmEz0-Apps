/**
 * لغة مشغل الميزو: عربي (الافتراضي) أو إنجليزي.
 *
 * الترجمة تعمل على الصفحة نفسها: قاموس عربي ← إنجليزي يُطبَّق على النصوص والعناوين
 * والـplaceholder، ويتابع ما يضيفه المشغل لاحقاً (MutationObserver)، فلا حاجة لتعديل
 * مئات المواضع في splayer.js. وعند الإنجليزية ينقلب اتجاه الواجهة كلها إلى LTR،
 * بما في ذلك شريط التحكم في الفيديو وترتيب أزراره (انظر splayer.css: html[dir="ltr"]).
 *
 * أسماء الأقسام والقنوات والأفلام تأتي من سيرفر العميل ولا تُترجم، تبقى بلغتها.
 */
(function () {
    var KEY = 'mizo_player_lang';

    // ---------------------------------------------------------------- القاموس
    var DICT = {
        // الشاشات والتنقل
        'مشغل الميزو': 'ALmEz0 Player',
        'سيرفرات الميزو': 'ALmEz0 Servers',
        'سيرفرات الميزو - ALmEz0': 'ALmEz0 Servers',
        'ALmEz0 Player | مشغل الميزو': 'ALmEz0 Player',
        'الشاشة الرئيسية للمشغل': 'Player home',
        'الأفلام': 'Movies',
        'المسلسلات': 'Series',
        'القنوات': 'Channels',
        'البث المباشر': 'Live TV',
        'الأقسام': 'Categories',
        'المفضلة': 'Favorites',
        'المضافة حديثاً': 'Recently added',
        'المضاف حديثا': 'Recently added',
        'الترتيب': 'Sort',
        'الترتيب حسب :': 'Sort by:',
        'الافتراضي': 'Default',
        'أ-ي': 'A-Z',
        'ي-أ': 'Z-A',
        'المصدر: TMDB': 'Source: TMDB',
        '▶ شغّل الآن': '▶ Play now',
        'الأعلى تقييماً': 'Highest rated',
        'الأحدث إصداراً': 'Newest release',
        'جاري تعريب القصة...': 'Loading the story...',
        'تعذّرت ترجمة القصة إلى العربية الآن.': 'The story could not be translated right now.',
        'عرض الكل': 'View all',
        'الرجوع': 'Back',
        'الرجوع للأعلى': 'Back to top',
        'الرجوع للرئيسية': 'Back to home',
        'إغلاق': 'Close',
        'إغلاق المشغل': 'Close player',
        'إغلاق والرجوع': 'Close and go back',
        'إغلاق ومسح البحث': 'Close and clear search',
        'خيارات': 'Options',
        'حفظ': 'Save',
        'الآن': 'Now',
        'تلقائي': 'Auto',
        'آخر تحديث:': 'Last update:',

        // فحص سرعة الإنترنت
        'قياس سرعة الإنترنت': 'Internet Speed Test',
        'قياس السرعة': 'Speed Test',
        'فحص قدرة الاتصال وتحديد جودة البث الموصى بها لمشغل الميزو': 'Check connection speed and recommended streaming quality',
        'سرعة التحميل': 'Download Speed',
        'سرعة الاستجابة (Ping)': 'Latency (Ping)',
        'التحميل': 'Download',
        'الاستجابة': 'Ping',
        'التقلب': 'Jitter',
        'بدء الفحص': 'Start Test',
        'إعادة الفحص': 'Test Again',
        'جاهز لبدء الفحص': 'Ready to test',
        'في انتظار الفحص...': 'Awaiting test...',
        'اضغط على زر الفحص لمعرفة جودة البث الأنسب لسرعتك الحالية.': 'Press Start Test to check your streaming capability.',
        'جاري الفحص...': 'Testing...',

        // البحث
        'بحث في الأفلام والمسلسلات': 'Search movies and series',
        'البحث في القنوات': 'Search channels',
        'ابحث في جميع الأفلام والمسلسلات (الكل)...': 'Search all movies and series...',
        'ابحث في جميع القنوات (الكل)...': 'Search all channels...',

        // الدخول والحساب
        'تسجيل الدخول': 'Sign in',
        'تسجيل الخروج': 'Sign out',
        'اسم المستخدم': 'Username',
        'كلمة المرور': 'Password',
        'إظهار/إخفاء كلمة المرور': 'Show / hide password',
        'إخفاء الاسم': 'Hide name',
        'السيرفر': 'Server',
        'الاتصال بالسيرفر': 'Connecting to server',
        'أدخل كود السيرفر للمتابعة': 'Enter the server code to continue',
        'مثال: 123': 'Example: 123',
        'إضافة سيرفر جديد': 'Add a new server',
        'قوائم التشغيل والسيرفرات': 'Playlists and servers',
        'قوائم التشغيل وتبديل السيرفر': 'Playlists and switch server',
        'الحسابات المحفوظة وتبديل السيرفر': 'Saved accounts and switch server',

        // الملف الشخصي
        'الملف الشخصي': 'Profile',
        'معلومات الحساب': 'Account information',
        'إعادة جولة المشغل': 'Replay the player tour',
        'حالة الحساب': 'Account status',
        'حساب نشط': 'Active account',
        'متصل': 'Online',
        'الحد الأقصى للاتصالات': 'Maximum connections',
        'الاتصالات النشطة حالياً': 'Active connections',
        'تاريخ بدء الاشتراك': 'Subscription start date',
        'تاريخ انتهاء الاشتراك': 'Subscription end date',

        // المحتوى
        'القصة': 'Storyline',
        'التقييم:': 'Rating:',
        'المخرج:': 'Director:',
        'الممثلون:': 'Cast:',
        'الحلقات والمواسم': 'Episodes and seasons',
        'شاهد الآن': 'Watch now',
        'شاهد القنوات مباشرة': 'Watch channels live',
        'اسم القناة': 'Channel name',
        'جاري تشغيل القناة...': 'Starting channel...',
        'أفلام رائجة للمشاهدة الآن': 'Trending movies to watch now',
        'مسلسلات رائجة للمشاهدة الآن': 'Trending series to watch now',
        'الأفلام الأكثر مشاهدة واختياراً': 'Most watched movies',
        'المسلسلات الأكثر متابعة وتقييماً': 'Top rated series',
        'تصفح جميع الأفلام': 'Browse all movies',
        'تصفح المسلسلات والحلقات': 'Browse series and episodes',
        'تحديث الأفلام': 'Refresh movies',
        'تحديث المسلسلات': 'Refresh series',
        'تحديث البث المباشر': 'Refresh live TV',
        'الإعلان الترويجي': 'Trailer',
        'مشاهدة الإعلان الترويجي': 'Watch trailer',
        'ملء الشاشة / تصغير': 'Fullscreen / exit',

        // نمط الجهاز
        'نمط الجهاز ونظام التحكم': 'Device mode and controls',
        'نمط الجهاز ونظام التحكم (تلفزيون / لمس / كمبيوتر)': 'Device mode (TV / touch / desktop)',
        'اختيار نمط الجهاز ونظام التحكم': 'Choose device mode and controls',
        'للحصول على أفضل تجربة مشاهدة للمشغل': 'For the best viewing experience',
        'شاشة أندرويد أو رسيفر': 'Android TV or receiver',
        'ريموت كنترول': 'Remote control',
        'شاشة لمس': 'Touch screen',
        'هاتف أو تابلت': 'Phone or tablet',
        'كمبيوتر مكتبي أو لابتوب': 'Desktop or laptop',
        'ماوس وكيبورد': 'Mouse and keyboard',
        'تفعيل النمط': 'Apply mode',
        'تدوير الشاشة تلقائياً': 'Auto-rotate screen',
        'يرجى تدوير الهاتف بالعرض': 'Please rotate your phone to landscape',
        'تشغيل بمشغل أندرويد النيتف (ExoPlayer 60fps عتادي)': 'Play with the native Android player (ExoPlayer 60fps)',
        'OK القائمة': 'OK Menu',
        '▲▼ القنوات': '▲▼ Channels',

        'الإشعارات': 'Notifications',
        'لا توجد إشعارات خلال آخر 30 يوماً': 'No notifications in the last 30 days',
        'جديد': 'New',
        'فتح الرابط': 'Open link',
        'جاري جلب الإشعارات...': 'Loading notifications...',
        'تمت الإضافة إلى المفضلة': 'Added to favorites',
        'تمت الإزالة من المفضلة': 'Removed from favorites',
        'عذراً، المفضلة ممتلئة (الحد الأقصى 30)': 'Sorry, favorites are full (max 30)',
        'تم استكمال المشاهدة من حيث توقفت': 'Resumed from where you stopped',
        'تم تسجيل الخروج من السيرفر بنجاح': 'Signed out of the server successfully',
        'جاري التحديث...': 'Refreshing...',
        'لا توجد قصة متاحة.': 'No storyline available.',
        'بيانات الحلقة غير صالحة': 'Invalid episode data',
        'حذف السيرفر': 'Delete server',
        'تنبيه أمني': 'Security notice',
        'حسناً، فهمت': 'OK, got it',
        // المساعد واللغة
        'مساعد الميزو': 'AI Assistant',
        'مساعد الميزو الذكي': 'ALmEz0 AI Assistant',
        'تغيير اللغة': 'Change language',
        'جميع الحقوق محفوظة © 2026': 'All rights reserved © 2026',
        'جميع الحقوق محفوظة &copy; 2026': 'All rights reserved © 2026',

        // ---- إضافات 2.3.4: كل نصوص المشغل الظاهرة (القوالب: {n} رقم، {s} نص)
        'فتح لوحة تحكم السيرفر': 'Open the server panel',
        'التبديل إلى هذا السيرفر': 'Switch to this server',
        'دخول وتشغيل السيرفر': 'Sign in and open the server',
        'حذف من المحفوظات': 'Remove from saved',
        'احفظ اللحظة ⭐': 'Save this moment ⭐',
        'احفظ اللحظة': 'Save this moment',
        'معلومات البث': 'Stream info',
        'حذف من متابعة المشاهدة': 'Remove from continue watching',
        'مشاهدة': 'Watch',
        'إظهار في المجلد': 'Show in folder',
        'تكبير / استعادة الحجم': 'Maximize / restore',
        'تكبير': 'Maximize',
        'شاشة أندرويد ورسيفر': 'Android TV & receiver',
        'هاتف وتابلت (لمس)': 'Phone & tablet (touch)',
        'كمبيوتر ولابتوب': 'Computer & laptop',
        'تم تفعيل النمط بنجاح': 'Mode enabled',
        'نمط التشغيل الحالي: {s}': 'Current mode: {s}',
        'الآن: {s}': 'Now: {s}',
        'الآن: {s} • التالي: {s}': 'Now: {s} • Next: {s}',
        'هذه آخر حلقة في الموسم': 'This is the last episode of the season',
        'هذه أول حلقة في الموسم': 'This is the first episode of the season',
        'جاري فتح {s}': 'Opening {s}',
        'القناة السابقة': 'Previous channel',
        'القناة التالية': 'Next channel',
        'الحلقة السابقة': 'Previous episode',
        'الحلقة التالية': 'Next episode',
        'غير متوفر': 'Not available',
        'سيرفر IPTV': 'IPTV server',
        'تصفح قنوات البث المباشر (Live TV)': 'Browse live TV channels',
        'قنوات البث المباشر': 'Live TV channels',
        'تصفح مكتبة الأفلام (Movies VOD)': 'Browse the movie library',
        'مكتبة الأفلام': 'Movie library',
        'تصفح مكتبة المسلسلات (Series)': 'Browse the series library',
        'مكتبة المسلسلات': 'Series library',
        'سيرفر اكس': 'X Server',
        'سيرفر نوفا': 'Nova Server',
        'سيرفر مارفل': 'Marvel Server',
        'سيرفر مافين': 'Maven Server',
        'سيرفر ميجا': 'Mega Server',
        'سيرفر نينجا': 'Ninja Server',
        'سيرفر MH': 'MH Server',
        'سيرفر ميزو': 'ALmEz0 Server',
        'سيرفر ({s})': 'Server ({s})',
        'المتجر': 'Store',
        'الرجوع للمشغل': 'Back to the player',
        'اضغط مرة أخرى للخروج من البرنامج': 'Press again to exit',
        'الرجوع للشاشة الرئيسية للمشغل': 'Back to the player home',
        'تم بنجاح': 'Done',
        'معلومة': 'Info',
        'حسناً': 'OK',
        'نعم، متأكد': 'Yes, I\'m sure',
        'إدخال بيانات': 'Enter details',
        'هل أنت متأكد من رغبتك في حذف {s} من قوائم التشغيل؟': 'Are you sure you want to delete {s} from your playlists?',
        'هذا السيرفر': 'this server',
        'تم حذف جميع الحسابات المحفوظة': 'All saved accounts were deleted',
        'تم حذف السيرفر بنجاح': 'Server deleted',
        'تم الدخول بنجاح إلى: {s}': 'Signed in to: {s}',
        'أدخل كود السيرفر الجديد لإضافته كقائمة تشغيل إضافية': 'Enter the new server code to add it as another playlist',
        'إدارة وتغيير سيرفرات IPTV المحفوظة بسهولة دون الحاجة لإعادة كتابة البيانات': 'Manage and switch your saved IPTV servers without typing your details again',
        'لا توجد سيرفرات أو قوائم تشغيل محفوظة حالياً': 'No saved servers or playlists yet',
        'اضغط على زر "إضافة سيرفر جديد" لإدخال بيانات اشتراكك وحفظه للرجوع إليه في أي وقت.': 'Press "Add new server" to enter your subscription details and save them for later.',
        'متصل حالياً': 'Connected now',
        'آخر استخدام': 'Last used',
        'متصل حالياً (فتح اللوحة)': 'Connected now (open)',
        'التبديل لهذا السيرفر': 'Switch to this server',
        'دخول للسيرفر': 'Sign in',
        'الانتهاء: {s}': 'Expires: {s}',
        'الانتهاء:': 'Expires:',
        'يرجى إدخال كود السيرفر للمتابعة': 'Please enter the server code to continue',
        'جاري الاتصال...': 'Connecting...',
        'كود السيرفر غير صحيح، يرجى التأكد من الكود والمحاولة مجدداً.': 'The server code is not correct. Please check it and try again.',
        'حدث خطأ أثناء محاولة الاتصال بالسيرفر: {s}': 'An error occurred while connecting to the server: {s}',
        'يرجى إدخال اسم المستخدم وكلمة المرور': 'Please enter the username and password',
        'حدث خطأ في بيانات السيرفر، يرجى إعادة إدخال الكود': 'Server details error. Please enter the code again',
        'جاري تسجيل الدخول...': 'Signing in...',
        'بيانات الدخول غير صحيحة، يرجى التحقق من اسم المستخدم وكلمة المرور': 'Wrong sign-in details. Please check the username and password',
        'قناة': 'Channel',
        'محتوى': 'Content',
        'بث مباشر': 'Live',
        'فيلم': 'Movie',
        'مسلسل': 'Series',
        'أفلام VOD': 'Movies',
        'مسلسلات': 'Series',
        'أفلام': 'Movies',
        'جاري تشغيل {s}...': 'Playing {s}...',
        '⭐ أعدناك إلى لحظتك المحفوظة': '⭐ Back to your saved moment',
        'الصوت والترجمة': 'Audio & subtitles',
        'تغيير الأبعاد': 'Aspect ratio',
        'تناسب أصلي (Fit)': 'Original (Fit)',
        '16:9 (عريضة)': '16:9 (wide)',
        '4:3 (تلفزيون)': '4:3 (TV)',
        'ملء الشاشة (تمديد)': 'Fill screen (stretch)',
        'تكبير وقص (Zoom)': 'Zoom & crop',
        'الأبعاد: {s}': 'Aspect: {s}',
        'ملء الشاشة': 'Fullscreen',
        'تصغير الشاشة': 'Exit fullscreen',
        'انقطع الاتصال، جاري إعادة الاتصال تلقائياً...': 'Connection lost, reconnecting automatically...',
        'تعذر تشغيل هذا المقطع داخل المشغل المدمج': 'This video could not be played in the built-in player',
        'لم يتمكن المشغل الداخلي من قراءة هذا الملف من السيرفر، يمكنك تجربة تشغيله في مشغل خارجي.': 'The built-in player could not read this file from the server. You can try an external player.',
        'تشغيل عبر مشغل خارجي (VLC)': 'Play in an external player (VLC)',
        'لا تفتح': 'Won\'t open',
        'هل أنت متأكد أنك تريد تسجيل الخروج من السيرفر الحالي؟': 'Are you sure you want to sign out of the current server?',
        'نعم، خروج': 'Yes, sign out',
        'المستخدم': 'User',
        'غير محدود (دائم)': 'Unlimited (permanent)',
        'حساب تجريبي': 'Trial account',
        'حساب نشط ✓': 'Active account ✓',
        'منتهي': 'Expired',
        'حساب منتهي الصلاحية': 'Expired account',
        'معطل': 'Disabled',
        'حساب غير نشط': 'Inactive account',
        'منذ ثوانٍ': 'Seconds ago',
        'قبل دقيقة': 'A minute ago',
        'قبل دقيقتين': '2 minutes ago',
        'قبل {n} دقائق': '{n} minutes ago',
        'قبل {n} دقيقة': '{n} minutes ago',
        'قبل ساعة': 'An hour ago',
        'قبل ساعتين': '2 hours ago',
        'قبل {n} ساعات': '{n} hours ago',
        'قبل {n} ساعة': '{n} hours ago',
        'قبل يوم': 'A day ago',
        'قبل يومين': '2 days ago',
        'قبل {n} أيام': '{n} days ago',
        'قبل {n} يوماً': '{n} days ago',
        'في الانتظار...': 'Waiting...',
        'تم تحديث باقة {s} بنجاح ({n} عنصر)': '{s} list updated ({n} items)',
        'تم تحديث باقة {s} بنجاح': '{s} list updated',
        'تعذر تحديث باقة {s}': 'Could not update the {s} list',
        'الكل': 'All',
        '⭐ لحظاتي': '⭐ My moments',
        'حديث': 'New',
        'جاري تحميل {s}...': 'Loading {s}...',
        'إعادة المحاولة': 'Retry',
        'اختر قناة لبدء المشاهدة': 'Choose a channel to start watching',
        'جاري تحميل الحلقات...': 'Loading episodes...',
        'الحلقة {n}': 'Episode {n}',
        'حلقة {n}': 'Episode {n}',
        'موسم {n}': 'Season {n}',
        'الموسم {n}': 'Season {n}',
        'الموسم {n} · الحلقة {n}': 'Season {n} · Episode {n}',
        'تنزيل الحلقة': 'Download episode',
        'تنزيل الموسم {n}': 'Download season {n}',
        'غير معروف': 'Unknown',
        'ممتاز': 'Excellent',
        'متوسط': 'Fair',
        'متذبذب': 'Unstable',
        'ضعيف': 'Weak',
        'يتقطع الآن': 'Buffering now',
        'جاري قياس السرعة…': 'Measuring speed…',
        'اضغط لشرح الأرقام': 'Press to explain the numbers',
        'عدنا إلى وضع المشاهدة العادي': 'Back to normal viewing mode',
        '📶 وضع الإنترنت الضعيف: نجمع مخزونًا احتياطيًا كبيرًا لتعمل القناة دون تقطيع (متأخرة قليلًا عن البث المباشر)': '📶 Weak internet mode: building a large buffer so the channel plays without cuts (slightly behind live)',
        '📶 وضع الإنترنت الضعيف: يجمع مخزونًا احتياطيًا ويستمر دون توقف قدر الإمكان': '📶 Weak internet mode: building a buffer to keep playing without stops as much as possible',
        '📶 جاري تحويل القناة لوضع الإنترنت الضعيف...': '📶 Switching the channel to weak internet mode...',
        'جاري الرجوع للوضع العادي...': 'Returning to normal mode...',
        '✅ استقر الإنترنت — أعدناك إلى الوضع العادي. اضغط هنا إن أردت العودة إلى وضع الإنترنت الضعيف': '✅ Your internet is stable again — you are back in normal mode. Press here to return to weak internet mode',
        '📶 هل يتقطع البث؟ اضغط هنا لتفعيل وضع الإنترنت الضعيف': '📶 Is the stream cutting out? Press here to turn on weak internet mode',
        'تم تفعيل وضع الإنترنت الضعيف لهذه المشاهدة — يعود إلى الوضع العادي تلقائيًا عند إغلاق المشغل': 'Weak internet mode is on for this viewing — it goes back to normal when you close the player',
        'وضع المشاهدة: إنترنت ضعيف لهذه المشاهدة (اضغط للعودة إلى العادي)': 'Viewing mode: weak internet for this viewing (press to go back to normal)',
        'وضع المشاهدة: عادي (اضغط لتفعيل وضع الإنترنت الضعيف لهذه المشاهدة)': 'Viewing mode: normal (press to turn on weak internet mode for this viewing)',
        'إنترنت ضعيف': 'Weak internet',
        'تعذّر تصغير الفيديو هنا — جرّب بعد بدء التشغيل': 'Could not shrink the video here — try after playback starts',
        'تصغير الفيديو إلى نافذة عائمة (يمكنك استخدام برامج أخرى أثناء تشغيله)': 'Shrink the video to a floating window (you can use other programs while it plays)',
        'تصغير الفيديو إلى نافذة عائمة': 'Shrink to a floating window',
        'شغّل الآن': 'Play now',
        '⚠ يوجد تنزيل جارٍ الآن، ستظهر السرعة أقل من سرعتك الحقيقية': '⚠ A download is running now, so the speed will look lower than it really is',
        '⚠ يوجد فيديو يعمل الآن، أوقفه للحصول على نتيجة دقيقة': '⚠ A video is playing now. Stop it for an accurate result',
        'انتهى اشتراكك في {s}': 'Your {s} subscription has ended',
        'اشتراكك في {s} ينتهي خلال يوم': 'Your {s} subscription ends within a day',
        'اشتراكك في {s} ينتهي بعد {n} أيام': 'Your {s} subscription ends in {n} days',
        'اشتراكك في {s} ينتهي بعد {n} يوماً': 'Your {s} subscription ends in {n} days',
        'تجديد الاشتراك': 'Renew subscription',
        'آخر قناة: {s}': 'Last channel: {s}',
        'آخر قناة': 'Last channel',
        'لا توجد قناة سابقة بعد': 'No previous channel yet',
        'تشغيل الآن ({n})': 'Play now ({n})',
        'مؤقت النوم': 'Sleep timer',
        'مؤقت النوم: يتبقى {n} دقيقة': 'Sleep timer: {n} min left',
        '{n}د': '{n}m',
        'ساعة': '1 hour',
        'ساعتان': '2 hours',
        'ساعة ونصف': '1.5 hours',
        '{n} دقيقة': '{n} minutes',
        'مؤقت النوم: سيتوقف المشغل بعد {s}': 'Sleep timer: the player will stop in {s}',
        'تم إيقاف مؤقت النوم': 'Sleep timer turned off',
        'سيتوقف المشغل خلال دقيقة (مؤقت النوم)': 'The player will stop within a minute (sleep timer)',
        'تم إيقاف المشغل (مؤقت النوم) 🌙': 'The player was stopped (sleep timer) 🌙',
        'رأيك يهمنا': 'We value your opinion',
        'رأيك يهمنا — أرسل ملاحظة أو مشكلة أو فكرة': 'We value your opinion — send a note, a problem or an idea',
        'الساعة والطقس': 'Clock & weather',
        'الثيمات': 'Themes',
        'الثبات': 'Stability',
        'Switch language / تغيير اللغة': 'Switch language',
        'قياس سرعة الإنترنت / Speed Test': 'Internet speed test',
        'تصغير إلى شريط المهام': 'Minimize to the taskbar',
        'تصغير': 'Minimize',
        'إغلاق البرنامج': 'Close the app',
        'مساعد الميزو الذكي ✨': 'ALmEz0 Smart Assistant ✨',
        'جاهز لمساعدتك في الترفيه والرياضة': 'Ready to help with entertainment and sports',
        'مرحباً بك في': 'Welcome to',
        'أنا مساعدك الترفيهي والرياضي الذكي. يمكنك سؤالي صوتياً أو كتابياً عن:': 'I am your smart entertainment and sports assistant. Ask me by voice or text about:',
        'مواعيد مباريات اليوم والقنوات الناقلة ومعلقيها.': 'Today\'s match times, the channels showing them and their commentators.',
        'هل فيلم أو مسلسل معين متوفر في سيرفرك وتشغيله لك فوراً.': 'Whether a movie or series is on your server, and playing it right away.',
        'طلب تشغيل أي قناة بالجودة التي تختارها (4K / FHD / SD).': 'Playing any channel in the quality you choose (4K / FHD / SD).',
        'بدأنا محادثة جديدة، تفضل بسؤالي عن أي فيلم، مسلسل، مباراة اليوم أو تشغيل أي قناة.': 'New chat started. Ask me about any movie, series, today\'s matches, or to play any channel.',
        '⚽ مباريات الليلة': '⚽ Tonight\'s matches',
        '🎬 فيلم سهرة': '🎬 Movie night',
        '📺 أحدث المسلسلات': '📺 Newest series',
        '🏆 القنوات الرياضية': '🏆 Sports channels',
        'سجل المحادثات السابقة': 'Chat history',
        'سجل المحادثات': 'Chat history',
        'جديدة': 'New',
        'مسح المحادثة': 'Clear chat',
        'إغلاق (Esc)': 'Close (Esc)',
        'تحدث بالصوت': 'Talk',
        'اكتب سؤالك أو اضغط على الميكروفون للتحدث...': 'Type your question or press the microphone to talk...',
        'إرسال': 'Send',
        'لا توجد محادثات سابقة محفوظة': 'No saved chats yet',
        'منتج في موقع الميزو': 'Product on the ALmEz0 website',
        'صفحة المنتج': 'Product page',
        'فيلم متوفر': 'Movie available',
        'مسلسل متوفر': 'Series available',
        'قناة مباشرة': 'Live channel',
        'تشغيل الآن': 'Play now',
        'عرض الحلقات': 'Show episodes',
        'اختر الجودة للتشغيل:': 'Choose the quality to play:',
        '▶ تشغيل القناة': '▶ Play channel',
        'حذف الملف': 'Delete file',
        'إلغاء التنزيل': 'Cancel download',
        'تراجع': 'Keep',
        'حلقة تالية': 'Next episode',
        'التنزيل': 'Download',
        'كل التنزيلات': 'All downloads',
        'إخفاء — يستمر في الخلفية': 'Hide — keeps going in the background',
        'تم التنزيل': 'Downloaded',
        'التنزيلات': 'Downloads',
        'فتح المجلد': 'Open folder',
        'تغيير مكان الحفظ': 'Change save location',
        'لا توجد تنزيلات بعد': 'No downloads yet',
        'اضغط زر "تنزيل" في صفحة أي فيلم أو حلقة لتشاهدها لاحقاً بدون إنترنت': 'Press "Download" on any movie or episode page to watch it later without internet',
        'متوقف أثناء المشاهدة': 'Paused while watching',
        'متاح': 'Available',
        'تنزيل': 'Download',
        'تم التنزيل ✓ — بدون إنترنت': 'Downloaded ✓ — works offline',
        'جاري التنزيل': 'Downloading',
        'التنزيل متوقف': 'Download paused',
        'فشل التنزيل — اضغط للتفاصيل': 'Download failed — press for details',
        'في قائمة التنزيل': 'In the download queue',
        'التنزيلات — المشاهدة بدون إنترنت': 'Downloads — watch without internet',
        'الميزو': 'ALmEz0',
        '✨ ما الجديد': '✨ What\'s new',
        'يتوفر إصدار جديد ومطلوب للبرنامج': 'A new required version of the app is available',
        'يتوفر إصدار جديد للبرنامج': 'A new version of the app is available',
        'إغلاق والتحديث لاحقاً': 'Close and update later',
        'ما الجديد في هذا الإصدار': 'What\'s new in this version',
        'إيقاف مؤقت / استئناف': 'Pause / resume',
        'إيقاف مؤقت': 'Pause',
        'استئناف': 'Resume',
        'التنزيل متوقف مؤقتاً': 'Download paused',
        'فتح الرابط / التفاصيل': 'Open link / details',
        'افتح صفحة الفيلم': 'Open the movie page',
        'افتح صفحة المسلسل': 'Open the series page',
        'صفحة الفيلم': 'Movie page',
        'صفحة المسلسل': 'Series page',
        'جارٍ الاتصال': 'Connecting',
        'جارٍ الاتصال بالسيرفر': 'Connecting to the server',

        // السيرفرات المحفوظة والقوائم والتنزيلات
        'لا توجد سيرفرات محفوظة': 'No saved servers',
        'سيرفر واحد محفوظ': '1 saved server',
        'سيرفران محفوظان': '2 saved servers',
        '{n} سيرفرات محفوظة': '{n} saved servers',
        '{n} سيرفراً محفوظاً': '{n} saved servers',
        '{n} سيرفر محفوظ': '{n} saved servers',
        'حذف السيرفر المحفوظ': 'Delete the saved server',
        'هل أنت متأكد من رغبتك في حذف {s} من قوائم التشغيل؟ لإضافته من جديد ستحتاج إلى اسم المستخدم وكلمة المرور.': 'Are you sure you want to delete {s} from your playlists? To add it again you will need the username and password.',
        'سيرفر': 'Server',
        'محظور': 'Banned',
        'موقوف': 'Suspended',
        'لم يتم بعد': 'Not yet',
        'اشتراكك في {s} ينتهي بعد يومين': 'Your {s} subscription ends in 2 days',
        'التحديث مستمر — اضغط لفتح النسخة المحفوظة': 'Still refreshing — press to open the saved copy',
        'تعذر التحديث - تُعرض آخر نسخة محفوظة': 'Could not refresh — showing the last saved copy',
        'تعذر التحديث - اضغط زر التحديث للمحاولة': 'Could not refresh — press the refresh button to try again',
        'آخر القنوات المشاهدة': 'Recently watched channels',
        'جاري تحميل القصة...': 'Loading the story...',
        'تعذر تحميل تفاصيل الفيلم الآن، ويمكنك مشاهدته مباشرة.': 'Could not load the movie details right now. You can still watch it.',
        'تعذر تحميل تفاصيل المسلسل الآن.': 'Could not load the series details right now.',
        'لا توجد حلقات لهذا المسلسل في السيرفر حتى الآن': 'This series has no episodes on the server yet',
        '{s} - الحلقة {n}': '{s} - Episode {n}',
        'في قائمة الانتظار': 'Queued',
        'متوقف مؤقتاً': 'Paused',
        'متوقف أثناء المشاهدة — يُستكمل بعد إغلاق المشغل': 'Paused while you watch — it continues after you close the player',
        'تم التنزيل — جاهز للمشاهدة بدون إنترنت': 'Downloaded — ready to watch offline',
        'فشل: {s}': 'Failed: {s}',
        'الملف غير موجود في مكانه — أوصل القرص الذي حُفظ عليه': 'The file is not in its place — connect the drive it was saved on',
        'بانتظار عودة الإنترنت — يكمل وحده من حيث توقف': 'Waiting for the internet — it continues from where it stopped',
        'السيرفر مشغول، إعادة المحاولة…': 'The server is busy, retrying…',
        'انقطع الاتصال، إعادة المحاولة…': 'Connection lost, retrying…',
        'انتهى اشتراك هذا الحساب — جدّده ثم اضغط استئناف': 'This account\'s subscription has ended — renew it, then press Resume',
        'السيرفر أرسل رسالة بدل الفيديو — حاول لاحقاً': 'The server sent a message instead of the video — try again later',
        'السيرفر رفض التنزيل ({n}) — قد يكون مشغولاً باتصال آخر أو انتهى الاشتراك': 'The server refused the download ({n}) — it may be busy with another connection, or the subscription ended',
        'خطأ من السيرفر ({n})': 'Server error ({n})',
        'الملف غير موجود على السيرفر': 'The file is not on the server',
        'تعذّر الاتصال بالسيرفر': 'Could not connect to the server',
        'تعذّر حفظ الملف': 'Could not save the file',
        'المساحة غير كافية على الجهاز': 'Not enough space on the device',
        'امتلأ القرص — احذف ملفات ثم اضغط استئناف، وما تم تنزيله محفوظ': 'The disk is full — delete some files, then press Resume; what was downloaded is kept',
        'لا يمكن الكتابة في مكان الحفظ — غيّر مكان التنزيل': 'Cannot write to the save location — change the download location',
        'تعذّرت الكتابة في مكان الحفظ (هل فُصل الفلاش أو القرص؟) — ما تم تنزيله محفوظ': 'Could not write to the save location (was the USB drive or disk unplugged?) — what was downloaded is kept'
    };

    // نصوص المشغل الديناميكية (رسائل وتنبيهات يبنيها splayer.js)
    var DICT_DYNAMIC = {
        'جاري التحميل...': 'Loading...',
        'جاري التحميل': 'Loading',
        'جاري تجهيز البث...': 'Preparing stream...',
        'جاري تجهيز الفيلم...': 'Preparing movie...',
        'لا توجد نتائج': 'No results',
        'لا توجد نتائج مطابقة': 'No matching results',
        'لا توجد عناصر': 'No items',
        'لا توجد قنوات': 'No channels',
        'لا توجد أفلام': 'No movies',
        'لا توجد مسلسلات': 'No series',
        'الموسم': 'Season',
        'الحلقة': 'Episode',
        'حلقة': 'Episode',
        'مواسم': 'Seasons',
        'حلقات': 'Episodes',
        'متابعة المشاهدة': 'Continue watching',
        'إضافة للمفضلة': 'Add to favorites',
        'إزالة من المفضلة': 'Remove from favorites',
        'تشغيل': 'Play',
        'إيقاف': 'Pause',
        'الصوت': 'Audio',
        'الترجمة': 'Subtitles',
        'الجودة': 'Quality',
        'السرعة': 'Speed',
        'حذف': 'Delete',
        'إلغاء': 'Cancel',
        'تأكيد': 'Confirm',
        'نعم': 'Yes',
        'لا': 'No',
        'خطأ': 'Error',
        'تنبيه': 'Notice',
        'تم': 'Done'
    };

    Object.keys(DICT_DYNAMIC).forEach(function (k) { if (!DICT[k]) DICT[k] = DICT_DYNAMIC[k]; });

    function norm(s) {
        return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    }

    var lookup = {};
    // قوالب فيها متغيرات: {n} رقم، {s} أي نص (اسم قناة أو سيرفر) ويُترجم هو نفسه إن كان في القاموس
    // مثال: 'تم تحديث باقة {s} بنجاح ({n} عنصر)' ← 'The {s} list was updated ({n} items)'
    var templates = [];
    function esc(s) { return s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'); }
    function addEntry(k, v) {
        var nk = norm(k);
        if (nk.indexOf('{n}') < 0 && nk.indexOf('{s}') < 0) { lookup[nk] = v; return; }
        var src = esc(nk).replace(/\{(n|s)\}/g, function (m, kind) {
            return kind === 'n' ? '([0-9][0-9.,:]*)' : '(.+?)';
        });
        templates.push({ re: new RegExp('^' + src + '$'), out: v });
    }
    Object.keys(DICT).forEach(function (k) { addEntry(k, DICT[k]); });
    // قوالب أطول أولاً حتى لا يلتقط قالب عام جملة لها قالب أدق
    templates.sort(function (a, b) { return b.re.source.length - a.re.source.length; });
    var AR_RE = /[\u0600-\u06FF]/;

    // ---------------------------------------------------------------- الحالة
    function current() {
        try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch (e) { return 'ar'; }
    }

    function isEnglish() { return current() === 'en'; }

    /** ترجمة نص واحد: يعيد النص كما هو إن لم يكن في القاموس (أسماء الأفلام والقنوات مثلاً). */
    function t(text, depth, name) {
        var n = norm(text);
        if (!n || !AR_RE.test(n)) return text;
        if (!name) {
            var hit = lookup[n];
            if (hit) return hit;
            // نص يحوي رقماً متغيراً: "5 حلقات" ← "5 Episodes"
            var m = n.match(/^(\d+)\s+(.+)$/);
            if (m && lookup[m[2]]) return m[1] + ' ' + lookup[m[2]];
            if ((depth || 0) > 1) return text;
        }
        for (var i = 0; i < templates.length; i++) {
            var tp = templates[i];
            if (name && !/حلقة|موسم/.test(tp.re.source)) continue;
            var mm = n.match(tp.re);
            if (!mm) continue;
            var k = 0, vals = mm.slice(1);
            return tp.out.replace(/\{(n|s)\}/g, function () {
                var v = vals[k++];
                return v == null ? '' : name ? v : t(v, (depth || 0) + 1);
            });
        }
        return text;
    }

    // ---------------------------------------------------------------- التطبيق على الصفحة
    var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1 };

    // أسماء الأفلام والمسلسلات والقنوات: تبقى كما هي وإن طابقت كلمة في القاموس («الصوت»، «خطأ»)، ولا يُترجم فيها إلا «الحلقة 5»
    var NAMES = '.vod-title, .movie-main-title, .vjs-custom-title, .mz-next-name, .mdl-title, .ai-card-name, .ai-channel-name, .ai-history-item-title';
    function isName(el) { return !!(el && el.closest && el.closest(NAMES)); }

    function translateNode(node, name) {
        if (name === undefined) name = isName(node.nodeType === 1 ? node : node.parentElement);
        if (node.nodeType === 3) {
            var out = t(node.nodeValue, 0, name);
            if (out !== node.nodeValue && norm(out) !== norm(node.nodeValue)) {
                // نحافظ على المسافات المحيطة بالنص الأصلي
                node.nodeValue = node.nodeValue.replace(norm(node.nodeValue), norm(out));
            }
            return;
        }
        if (node.nodeType !== 1 || SKIP_TAGS[node.tagName]) return;
        ['title', 'placeholder', 'aria-label', 'alt', 'data-label'].forEach(function (attr) {
            var v = node.getAttribute && node.getAttribute(attr);
            if (!v) return;
            var tr = t(v, 0, name);
            if (tr !== v) node.setAttribute(attr, tr);
        });
        for (var i = 0; i < node.childNodes.length; i++) {
            var c = node.childNodes[i];
            translateNode(c, name || (c.nodeType === 1 && !!c.matches && c.matches(NAMES)));
        }
    }

    var observer = null;

    function startObserver() {
        if (observer || !window.MutationObserver) return;
        observer = new MutationObserver(function (list) {
            if (!isEnglish()) return;
            for (var i = 0; i < list.length; i++) {
                var mu = list[i];
                for (var j = 0; j < mu.addedNodes.length; j++) translateNode(mu.addedNodes[j]);
                if (mu.type === 'characterData' && mu.target) translateNode(mu.target);
                // عنوان أو placeholder تغيّر بعد الرسم (زر الوضع الضعيف، مؤقت النوم...): كان يرجع عربي
                if (mu.type === 'attributes' && mu.target && mu.target.getAttribute) {
                    var v = mu.target.getAttribute(mu.attributeName);
                    if (v && AR_RE.test(v)) {
                        var tv = t(v, 0, isName(mu.target));
                        if (tv !== v) mu.target.setAttribute(mu.attributeName, tv);
                    }
                }
            }
            if (document.title && AR_RE.test(document.title)) {
                var dt = t(document.title);
                if (dt !== document.title) document.title = dt;
            }
        });
        observer.observe(document.documentElement, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label', 'alt', 'data-label']
        });
    }

    /** يطبّق اللغة على الصفحة: الاتجاه والقاموس ومتابعة المحتوى الجديد. */
    function apply() {
        var en = isEnglish();
        var html = document.documentElement;
        html.setAttribute('lang', en ? 'en' : 'ar');
        html.setAttribute('dir', en ? 'ltr' : 'rtl');
        html.classList.toggle('lang-en', en);
        document.body && document.body.classList.toggle('lang-en', en);
        if (en) {
            translateNode(document.body || document.documentElement);
            startObserver();
        }
        updateButton();
    }

    // ---------------------------------------------------------------- زر اللغة وزر قياس السرعة
    function updateButton() {
        var btn = document.getElementById('mizoLangBtn');
        var en = isEnglish();
        if (btn) {
            // زر دائري صغير (مثل الجرس والكرة): حرفان فقط بدل الكلمة الكاملة
            btn.querySelector('.lang-btn-label').textContent = en ? 'ع' : 'EN';
            btn.title = en ? 'التبديل إلى العربية' : 'Switch to English';
        }
        var speedBtn = document.getElementById('mizoSpeedBtn');
        if (speedBtn) {
            var label = speedBtn.querySelector('.speed-btn-label');
            if (label) label.textContent = en ? 'Speed Test' : 'قياس السرعة';
            speedBtn.title = en ? 'Internet Speed Test' : 'قياس سرعة الإنترنت / Speed Test';
        }
    }

    function buildButton() {
        var btn = document.getElementById('mizoLangBtn');
        if (!btn) {
            var ai = document.getElementById('aiFloatingTrigger');
            if (!ai || !ai.parentNode) return;
            btn = document.createElement('button');
            btn.id = 'mizoLangBtn';
            btn.type = 'button';
            btn.className = 'lang-floating-trigger';
            btn.setAttribute('tabindex', '0');
            btn.innerHTML = '<span class="lang-btn-icon"><i class="fas fa-language"></i></span>' +
                '<span class="lang-btn-label">EN</span>';
            ai.parentNode.insertBefore(btn, ai.nextSibling);
        }
        btn.onclick = function (e) {
            if (e) e.preventDefault();
            toggle();
        };
        updateButton();
    }

    /** تبديل اللغة: افتتاحية المشغل ثم إعادة تحميل الصفحة باللغة الجديدة. */
    function toggle() {
        var next = isEnglish() ? 'ar' : 'en';
        try { localStorage.setItem(KEY, next); } catch (e) { }
        try { apply(); } catch (e) { }
        var reload = function () { window.location.reload(); };
        try {
            if (window.MizoIntro && typeof window.MizoIntro.show === 'function') {
                window.MizoIntro.show('player', reload);
                setTimeout(reload, 2600);   // احتياط إن لم تُنهِ الافتتاحية نفسها
                return;
            }
        } catch (e) { }
        reload();
    }

    window.MizoLang = {
        get: current,
        isEnglish: isEnglish,
        t: t,
        apply: apply,
        toggle: toggle
    };

    // اللغة تُطبَّق قبل الرسم قدر الإمكان حتى لا تظهر العربية ثم تتبدّل
    apply();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { apply(); buildButton(); });
    } else {
        apply();
        buildButton();
    }
})();
