// 루트 빌드 파일 — 플러그인 버전만 선언하고 app 모듈에서 적용한다.
plugins {
    id("com.android.application") version "8.13.2" apply false
    // Firebase BoM 35 안의 play-services-measurement가 Kotlin 2.4 메타데이터로 빌드되어 있어
    // Kotlin 컴파일러도 2.4 계열을 쓴다(2.0으로는 "incompatible version of Kotlin metadata" 오류).
    id("org.jetbrains.kotlin.android") version "2.4.21" apply false
    // Firebase (google-services.json → 리소스 생성, Crashlytics 매핑 업로드)
    id("com.google.gms.google-services") version "4.6.0" apply false
    id("com.google.firebase.crashlytics") version "3.0.3" apply false
}
