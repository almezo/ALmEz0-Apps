package com.almezo.servers.nat;

/**
 * افتتاحية "سيرفرات الميزو" — نفس تصميم افتتاحية المشغل تماماً، لكن بشاشة مستقلة في المانيفست
 * بلا توجيه مفروض.
 *
 * السبب: IntroActivity مُعلَنة أفقية (sensorLandscape) لأن المشغل أفقي، فكان النظام يفتح
 * الافتتاحية الرئيسية أفقية ثم يقلبها الكود طولياً، فيرى المستخدم دورة كاملة لأجزاء من الثانية.
 * هنا تُفتح مباشرة بتوجيه الجهاز الحالي: طولية على الهاتف، وأفقية على التلفاز، بلا أي دوران.
 */
public class HomeIntroActivity extends IntroActivity {
    @Override protected boolean insidePlayer() { return false; }
}
