# WebView 자바스크립트 인터페이스는 리플렉션으로 호출되므로 이름을 유지한다.
-keepclassmembers class com.jclab.choseongquiz.MainActivity$WebAppInterface {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.google.android.gms.ads.** { *; }
