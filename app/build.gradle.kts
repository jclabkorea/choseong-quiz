import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
    id("com.google.firebase.crashlytics")
}

/* ── 릴리스 서명 ────────────────────────────────────────────────────────
   keystore.properties(루트 또는 그 상위 폴더, git 제외) 또는 환경변수가 있을 때만 서명한다.
   아무것도 없으면 서명 설정 없이 빌드되므로 CI/외부 빌드가 깨지지 않는다(assembleDebug 는 그대로).

   keystore.properties 예시
     storeFile=/workspace/keystores/choseong-quiz-release.jks
     storePassword=********
     keyAlias=choseongquiz
     keyPassword=********
   환경변수: KEYSTORE_FILE / KEYSTORE_PASSWORD / KEY_ALIAS / KEY_PASSWORD
   ──────────────────────────────────────────────────────────────────── */
val keystoreProps = Properties().apply {
    listOf(
        rootProject.file("keystore.properties"),
        rootProject.file("../keystore.properties")
    ).firstOrNull { it.exists() }?.inputStream()?.use { load(it) }
}
fun signingValue(env: String, prop: String): String? =
    (System.getenv(env) ?: keystoreProps.getProperty(prop))?.takeIf { it.isNotBlank() }

val releaseStoreFile = signingValue("KEYSTORE_FILE", "storeFile")
val releaseStorePassword = signingValue("KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = signingValue("KEY_ALIAS", "keyAlias")
val releaseKeyPassword = signingValue("KEY_PASSWORD", "keyPassword")
val hasReleaseSigning = releaseStoreFile != null && releaseStorePassword != null &&
    releaseKeyAlias != null && releaseKeyPassword != null

android {
    namespace = "com.jclab.choseongquiz"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.jclab.choseongquiz"
        minSdk = 24
        targetSdk = 37
        versionCode = 1
        versionName = "1.0.0"

        resourceConfigurations += listOf("ko")
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStoreFile!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module")
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
    }

    /* 릴리스 빌드에서 lintVital(치명 오류 검사)을 돌리지 않는다.
       4GB 컨테이너에서 lint 데몬까지 뜨면 JVM 이 메모리 부족으로 죽는다(실측).
       코드 검사는 GitHub Actions·개발 PC 에서 따로 한다. */
    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.gms:play-services-ads:23.6.0")
    implementation("com.google.android.gms:play-services-auth:21.2.0")

    /* ─ Firestore가 java.time 계열 API를 쓰므로 코어 라이브러리 디슈가링이 필요하다 ─ */
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.3")

    /* ─ Firebase (BoM으로 버전 고정) ─
       주의: firebase-*-ktx 묶음은 BoM 34부터 더 이상 배포되지 않는다(firebase-analytics-ktx 22.5.0에서 중단).
       지금은 같은 기능이 기본 모듈에 Kotlin 확장까지 포함되어 있어 firebase-analytics 처럼 기본 모듈을 쓴다. */
    implementation(platform("com.google.firebase:firebase-bom:35.2.0"))
    implementation("com.google.firebase:firebase-analytics")
    implementation("com.google.firebase:firebase-crashlytics")
    implementation("com.google.firebase:firebase-messaging")
    implementation("com.google.firebase:firebase-firestore")
    implementation("com.google.firebase:firebase-auth")
}
