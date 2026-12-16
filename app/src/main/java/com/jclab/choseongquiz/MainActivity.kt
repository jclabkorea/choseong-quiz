package com.jclab.choseongquiz

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import androidx.webkit.WebResourceErrorCompat
import com.google.android.gms.ads.AdError
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.crashlytics.FirebaseCrashlytics
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes
import com.google.android.gms.common.api.ApiException
import com.jclab.choseongquiz.databinding.ActivityMainBinding
import org.json.JSONObject

/**
 * 초성상식 — WebView 껍데기 액티비티.
 *
 * 웹 자산(app/src/main/assets/www)을 WebViewAssetLoader로 https://appassets.androidplatform.net
 * 아래에서 제공한다(file:// 를 쓰지 않으므로 localStorage·fetch·모듈이 모두 정상 동작).
 * 게임 로직·화면·문제은행은 전부 웹 쪽에 있고, 이 클래스는 다음을 담당한다.
 *   · 흰 상태바 + 어두운 아이콘 + 시스템 바(상단·하단) 인셋 패딩 → 하단 버튼/배너가 잘리지 않게
 *   · 하드웨어 뒤로가기 → 웹 라우터(window.AndroidBack)
 *   · window.AndroidBridge: 광고, 진동, 공유, 외부 링크, 분석 이벤트, 오류 제보, 알림 권한
 *   · Firebase: Analytics/Crashlytics 초기화, Firestore 원격 설정 주입, FCM 채널
 *   · 최초 1회 "앱 접근 권한 안내" 팝업 → 알림 권한 요청(Android 13+)
 */
class MainActivity : AppCompatActivity() {

    companion object {
        /** 로컬 자산(오프라인 폴백) — WebViewAssetLoader 가 https 로 제공한다. */
        private const val HOST = "appassets.androidplatform.net"
        private const val LOCAL_URL = "https://$HOST/assets/www/index.html"
        /** 원격 웹 — 앱을 다시 올리지 않고 웹만 고쳐도 다음 실행에 반영된다(GitHub Pages). */
        private const val REMOTE_HOST = "jclabkorea.github.io"
        private const val REMOTE_BASE = "https://jclabkorea.github.io/choseong-quiz/app/src/main/assets/www/"
        /**
         * 웹 자원·캐시 쿼리 버전 (v1.5.1).
         * 앱 versionName 은 박종철 님 지시로 1.0.0 고정이지만, HTML·JS 캐시는 기능 배포 단위로 끊어야
         * 새 웹을 받는다. 그래서 versionName 대신 이 값을 ?app= / ?v= 에 쓴다.
         */
        private const val ASSET_VERSION = "1.5.1"
        private const val PREFS = "choseong_prefs"
        private const val KEY_PERM_GUIDE = "perm_guide_shown"
        private const val TAG = "ChoseongQuiz"
    }

    private lateinit var binding: ActivityMainBinding
    private val assetLoader: WebViewAssetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    private var bannerAd: AdView? = null
    private var interstitialAd: InterstitialAd? = null
    private var rewardedAd: RewardedAd? = null
    private var rewardedEarned = false

    /* AdMob 광고 단위 — 기본값은 strings.xml, Firestore(config/app.ads.*UnitId)가 있으면 그것을 쓴다. */
    private var adUnitBanner = ""
    private var adUnitInterstitial = ""
    private var adUnitRewarded = ""

    private var analytics: FirebaseAnalytics? = null
    private var remotePayload: String? = null
    private var pageReady = false
    private var guideShown = false

    /* 구글 로그인 · 1:1 대결 */
    private lateinit var googleClient: GoogleSignInClient
    private var pvp: PvpManager? = null

    /** Google 로그인 결과 → Firebase Auth → JS */
    private val googleSignInLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
            if (!task.isSuccessful) {
                val e = task.exception as? ApiException
                val canceled = e?.statusCode == GoogleSignInStatusCodes.SIGN_IN_CANCELLED
                authResult(false, canceled, e?.statusCode, e?.message)
                return@registerForActivityResult
            }
            val account = task.result
            val idToken = account?.idToken
            if (idToken.isNullOrBlank()) {
                authResult(false, false, null, "id-token 없음")
                return@registerForActivityResult
            }
            val credential = GoogleAuthProvider.getCredential(idToken, null)
            FirebaseAuth.getInstance().signInWithCredential(credential).addOnCompleteListener { t ->
                if (t.isSuccessful) {
                    val u = t.result?.user
                    val o = JSONObject().apply {
                        put("ok", true)
                        put("uid", u?.uid ?: "")
                        put("email", u?.email ?: "")
                        put("nick", (u?.displayName ?: "").ifBlank { account?.displayName ?: "" })
                        put("photo", u?.photoUrl?.toString() ?: "")
                    }
                    runJs("window.ChoseongNative && window.ChoseongNative.onAuthResult($o);")
                    injectUserState()
                } else {
                    authResult(false, false, null, t.exception?.message)
                }
            }
        }

    /** Android 13+ 알림 권한 요청 결과 */
    private val notifPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            logEvent(
                "notification_permission",
                Bundle().apply { putString("result", if (granted) "granted" else "denied") }
            )
            applyNotificationChoice(granted)
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setupWindow()
        setupInsets()
        setupWebView()
        setupFirebase()
        setupAuth()
        pvp = PvpManager(this) { event, json -> pvpEmit(event, json) }

        adUnitBanner = getString(R.string.ad_banner)
        adUnitInterstitial = getString(R.string.ad_interstitial)
        adUnitRewarded = getString(R.string.ad_rewarded)

        MobileAds.initialize(this) {
            loadInterstitial()
            loadRewarded()
        }

        binding.webview.loadUrl(remoteUrl())

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // 웹이 처리하면 true를 돌려준다(시트 닫기 → 이전 화면 → 홈).
                binding.webview.evaluateJavascript("(window.AndroidBack && window.AndroidBack()) === true") { result ->
                    if (result != "true") {
                        if (binding.webview.canGoBack()) binding.webview.goBack() else finish()
                    }
                }
            }
        })
    }

    /** 원격 주소 + 버전 쿼리(업데이트 때 HTML 캐시를 새로 받게 한다). */
    private fun remoteUrl(): String = REMOTE_BASE + "index.html?app=" + ASSET_VERSION

    private var localFallbackUsed = false

    /**
     * 원격 로드 실패(오프라인·타임아웃·HTTP 오류) → 로컬 자산으로 한 번만 갈아탄다.
     * 로컬은 앱에 들어 있는 같은 웹 게임이라 화면·기능이 그대로 동작한다(문제은행도 번들).
     */
    private fun loadLocalFallback(reason: String) {
        if (localFallbackUsed) return
        localFallbackUsed = true
        runCatching {
            FirebaseCrashlytics.getInstance().log("WebView remote 실패 → 로컬 폴백: $reason")
            analytics?.logEvent("webview_fallback", Bundle().apply { putString("reason", reason.take(80)) })
        }
        binding.webview.loadUrl(LOCAL_URL)
    }

    /* ── 화면 ─────────────────────────────────────────────── */

    private fun setupWindow() {
        // Android 15+(targetSdk 35)는 엣지-투-엣지가 강제된다.
        // 직접 인셋을 다루기 위해 decorFitsSystemWindows를 끄고, 아래 setupInsets()에서 패딩을 준다.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        /* v1.5.4 — 상태표시줄·내비게이션 바를 게임 배경(warm cream #FDF8F0)과 같은 색으로.
           흰색으로 두면 상태표시줄 아래에 흰 띠가 생겨 게임 화면과 끊긴다. */
        val cream = Color.parseColor("#FDF8F0")
        window.statusBarColor = cream
        window.navigationBarColor = cream
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
    }

    /**
     * 시스템 바(상태 표시줄·내비게이션 바·컷아웃) 높이만큼 루트 레이아웃에 패딩을 준다.
     * 이게 없으면 하단 AdMob 배너가 내비게이션 바에 반쯤 가리고, 퀴즈 화면의
     * '힌트 / 직접 입력 / 모르겠어요' 버튼 줄이 화면 밖으로 밀린다.
     */
    private fun setupInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.updatePadding(
                left = bars.left,
                top = bars.top,
                right = bars.right,
                bottom = bars.bottom
            )
            insets
        }
        ViewCompat.requestApplyInsets(binding.root)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val web = binding.webview
        web.setBackgroundColor(Color.parseColor("#FDF8F0"))
        web.isVerticalScrollBarEnabled = false
        web.overScrollMode = View.OVER_SCROLL_NEVER

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100                     // 시스템 글자 크기와 곱해지지 않게 고정
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
            useWideViewPort = true
            loadWithOverviewMode = false
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        web.addJavascriptInterface(WebAppInterface(), "AndroidBridge")

        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                /* 로컬 자산과 우리 원격 페이지는 WebView 안에서 그대로 연다(브리지·로그인·광고 유지).
                   그 밖의 링크(개인정보 방침 등)는 외부 브라우저로 넘긴다. */
                if (url.host == HOST || url.host == REMOTE_HOST) return false
                openExternalUrl(url.toString())
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                pageReady = true
                injectRemote()
                injectUserState()
                maybeShowPermissionGuide()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceErrorCompat
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    FirebaseCrashlytics.getInstance().log("WebView main frame error: ${request.url}")
                    FirebaseCrashlytics.getInstance().recordException(
                        IllegalStateException("WebView load failed: ${error.description} (${error.errorCode}) ${request.url}")
                    )
                    /* 원격에서 실패했으면 로컬 번들로 폴백 — 앱이 멈추지 않는다 */
                    if (request.url.toString().contains(REMOTE_HOST)) {
                        loadLocalFallback("error:${error.errorCode}")
                    }
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                FirebaseCrashlytics.getInstance().log(
                    "WebView HTTP ${errorResponse.statusCode}: ${request.url}"
                )
                if (request.isForMainFrame && errorResponse.statusCode >= 400 &&
                    request.url.toString().contains(REMOTE_HOST)
                ) {
                    loadLocalFallback("http:${errorResponse.statusCode}")
                }
            }
        }
    }

    /* ── Firebase ─────────────────────────────────────────── */

    private fun setupFirebase() {
        analytics = runCatching { FirebaseAnalytics.getInstance(this) }.getOrNull()
        logEvent(FirebaseAnalytics.Event.APP_OPEN, Bundle().apply {
            putString("app_version", BuildConfig.VERSION_NAME)
        })
        FirebaseSync.logStat(this, "app_open", JSONObject().put("version", BuildConfig.VERSION_NAME))

        ChoseongFirebaseMessagingService.ensureChannel(this)
        if (notificationsEnabled()) ChoseongFirebaseMessagingService.subscribeTopics(this)

        // 원격 설정(config/app, config/daily_schedule, questions) → 웹에 적용. 실패해도 번들 문항으로 동작.
        FirebaseSync.load(this, onStatus = { ok, code ->
            if (!ok) {
                runJs("window.ChoseongNative && window.ChoseongNative.onRemoteStatus && window.ChoseongNative.onRemoteStatus('{\"ok\":false,\"code\":\"$code\"}');")
            }
        }) { payload ->
            remotePayload = payload.toString()
            injectRemote()
        }
    }

    /* ── 구글 로그인 ────────────────────────────────────────── */

    private fun setupAuth() {
        val webClientId = getString(R.string.google_web_client_id)
        val options = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(webClientId)
            .requestEmail()
            .build()
        googleClient = GoogleSignIn.getClient(this, options)
    }

    private fun startGoogleSignIn() {
        if (!pageReady) return
        try {
            googleSignInLauncher.launch(googleClient.signInIntent)
        } catch (e: Exception) {
            authResult(false, false, null, e.message)
        }
    }

    private fun signOutGoogleNow() {
        runCatching { FirebaseAuth.getInstance().signOut() }
        runCatching { googleClient.signOut() }
    }

    private fun authStateJson(): String {
        val u = runCatching { FirebaseAuth.getInstance().currentUser }.getOrNull() ?: return "{}"
        return JSONObject().apply {
            put("uid", u.uid)
            put("email", u.email ?: "")
            put("nick", u.displayName ?: "")
            put("photo", u.photoUrl?.toString() ?: "")
        }.toString()
    }

    private fun authResult(ok: Boolean, canceled: Boolean, code: Int?, message: String?) {
        val o = JSONObject().apply {
            put("ok", ok)
            put("canceled", canceled)
            if (code != null) put("code", code)
            if (!message.isNullOrBlank()) put("message", message.take(200))
        }
        runJs("window.ChoseongNative && window.ChoseongNative.onAuthResult($o);")
    }

    /* ── PvP 이벤트 → JS ───────────────────────────────────── */

    private fun pvpEmit(event: String, json: String) {
        val fn = when (event) {
            "matched" -> "onPvpMatched"
            "opponent" -> "onPvpOpponent"
            else -> "onPvpError"
        }
        val safe = json.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ")
        runJs("window.ChoseongNative && window.ChoseongNative.$fn && window.ChoseongNative.$fn('$safe');")
    }

    private fun injectRemote() {
        val payload = remotePayload ?: return
        if (!pageReady) return
        runJs("window.ChoseongRemote && window.ChoseongRemote.applyAll($payload);")
        applyRemoteAdUnits(payload)
    }

    /** 로그인 사용자의 users/{uid} (차단·지급 아이템) 를 읽어 웹에 알린다. */
    private fun injectUserState() {
        if (!pageReady) return
        FirebaseSync.loadUserState(this) { data ->
            if (data == null) return@loadUserState
            val safe = data.toString().replace("\\", "\\\\").replace("'", "\\'")
            runJs("window.ChoseongNative && window.ChoseongNative.onUserState && window.ChoseongNative.onUserState('$safe');")
        }
    }

    /**
     * 관리자 사이트가 config/app.ads.{banner,interstitial,rewarded}UnitId 를 채워 두면
     * 앱을 다시 빌드하지 않고도 AdMob 광고 단위를 바꿀 수 있다.
     * 값이 비어 있거나 형식이 틀리면 strings.xml 기본값을 그대로 쓴다.
     */
    private fun applyRemoteAdUnits(payload: String) {
        val ads = runCatching {
            JSONObject(payload).optJSONObject("config")?.optJSONObject("ads")
        }.getOrNull() ?: return

        val nextBanner = pickUnit(ads.optString("bannerUnitId"), R.string.ad_banner)
        val nextInterstitial = pickUnit(ads.optString("interstitialUnitId"), R.string.ad_interstitial)
        val nextRewarded = pickUnit(ads.optString("rewardedUnitId"), R.string.ad_rewarded)
        if (nextBanner == adUnitBanner && nextInterstitial == adUnitInterstitial && nextRewarded == adUnitRewarded) return

        adUnitBanner = nextBanner
        adUnitInterstitial = nextInterstitial
        adUnitRewarded = nextRewarded
        Log.i(TAG, "원격 광고 단위 적용: $adUnitBanner｜$adUnitInterstitial｜$adUnitRewarded")

        runOnUiThread {
            val bannerVisible = binding.bannerContainer.visibility == View.VISIBLE
            binding.bannerContainer.removeAllViews()
            bannerAd?.destroy()
            bannerAd = null
            if (bannerVisible) {
                binding.bannerContainer.visibility = View.GONE
                showBanner(true)
            }
            interstitialAd = null
            rewardedAd = null
            loadInterstitial()
            loadRewarded()
        }
    }

    private fun pickUnit(raw: String?, fallbackRes: Int): String {
        val v = (raw ?: "").trim()
        return if (v.startsWith("ca-app-pub-")) v else getString(fallbackRes)
    }

    private fun logEvent(name: String, params: Bundle?) {
        runCatching { analytics?.logEvent(name, params) }
    }

    private fun notificationsAllowed(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            this, Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    /**
     * 최초 1회 "앱 접근 권한 안내" 팝업.
     *  · 창 배경은 투명으로 비우고, 루트 카드의 불투명 흰색 둥근 배경(bg_dialog_card)이 실제 배경이 된다.
     *  · 버튼은 '나중에'/'확인' 두 개뿐이며, 뒤로가기·바깥 터치로는 닫히지 않는다.
     *  · '나중에' → 권한 요청 없이 진행.  '확인' → 저장 후 Android 13+ 시스템 알림 권한 팝업.
     */
    private fun maybeShowPermissionGuide() {
        if (guideShown) return
        val prefs = getSharedPreferences(PREFS, MODE_PRIVATE)
        if (prefs.getBoolean(KEY_PERM_GUIDE, false)) return
        guideShown = true

        binding.root.postDelayed({
            if (isFinishing || isDestroyed) return@postDelayed
            val view = layoutInflater.inflate(R.layout.dialog_permission_guide, null)

            val dialog = Dialog(this)
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
            dialog.setContentView(view)
            dialog.setCancelable(false)
            dialog.setCanceledOnTouchOutside(false)
            dialog.window?.apply {
                // 기본 창 배경(사각 회색/투명)을 지우고 카드 배경만 남긴다.
                setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                setDimAmount(0.6f)
                val margin = (20 * resources.displayMetrics.density).toInt()
                val maxWidth = (560 * resources.displayMetrics.density).toInt()
                val width = (resources.displayMetrics.widthPixels - margin * 2).coerceAtMost(maxWidth)
                setLayout(width, ViewGroup.LayoutParams.WRAP_CONTENT)
            }

            view.findViewById<View>(R.id.btn_cancel).setOnClickListener {
                prefs.edit().putBoolean(KEY_PERM_GUIDE, true).apply()
                logEvent("permission_guide", Bundle().apply { putString("action", "later") })
                dialog.dismiss()
                applyNotificationChoice(false)
            }
            view.findViewById<View>(R.id.btn_confirm).setOnClickListener {
                prefs.edit().putBoolean(KEY_PERM_GUIDE, true).apply()
                logEvent("permission_guide", Bundle().apply { putString("action", "confirm") })
                dialog.dismiss()
                // 허용·거부와 관계없이 앱은 그대로 진행한다.
                requestNotificationPermission()
            }
            dialog.show()
            logEvent("permission_guide", Bundle().apply { putString("action", "shown") })
        }, 700)
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationsAllowed()) {
            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            applyNotificationChoice(true)
        }
    }

    private fun notificationsEnabled(): Boolean =
        ChoseongFirebaseMessagingService.topicsEnabled(this) &&
            notificationsAllowed() && ChoseongFirebaseMessagingService.systemEnabled(this)

    private fun applyNotificationChoice(requested: Boolean) {
        val enabled = requested && notificationsAllowed() && ChoseongFirebaseMessagingService.systemEnabled(this)
        if (enabled) ChoseongFirebaseMessagingService.subscribeTopics(this)
        else ChoseongFirebaseMessagingService.unsubscribeTopics(this)
        runJs("window.ChoseongNative && window.ChoseongNative.onNotificationPermission($enabled);")
    }

    /* ── 광고 ─────────────────────────────────────────────── */

    private fun showBanner(visible: Boolean) {
        val container = binding.bannerContainer
        if (!visible) {
            container.visibility = View.GONE
            return
        }
        container.visibility = View.VISIBLE
        if (bannerAd != null) return

        container.post {
            val widthDp = (container.width / resources.displayMetrics.density).toInt().coerceAtLeast(320)
            val adSize = AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(this, widthDp)
            val ad = AdView(this).apply {
                adUnitId = adUnitBanner.ifEmpty { getString(R.string.ad_banner) }
                setAdSize(adSize)
            }
            ad.loadAd(AdRequest.Builder().build())
            container.removeAllViews()
            container.addView(
                ad,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            )
            bannerAd = ad
        }
    }

    private fun loadInterstitial() {
        InterstitialAd.load(
            this,
            adUnitInterstitial.ifEmpty { getString(R.string.ad_interstitial) },
            AdRequest.Builder().build(),
            object : InterstitialAdLoadCallback() {
                override fun onAdLoaded(ad: InterstitialAd) {
                    interstitialAd = ad
                    ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                        override fun onAdDismissedFullScreenContent() {
                            interstitialAd = null
                            runJs("window.__onInterstitialClosed && window.__onInterstitialClosed();")
                            loadInterstitial()
                        }

                        override fun onAdFailedToShowFullScreenContent(error: AdError) {
                            interstitialAd = null
                            runJs("window.__onInterstitialClosed && window.__onInterstitialClosed();")
                            loadInterstitial()
                        }
                    }
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    interstitialAd = null
                }
            }
        )
    }

    private fun showInterstitial() {
        val ad = interstitialAd
        if (ad == null) {
            runJs("window.__onInterstitialClosed && window.__onInterstitialClosed();")
            loadInterstitial()
            return
        }
        ad.show(this)
    }

    private fun loadRewarded() {
        RewardedAd.load(
            this,
            adUnitRewarded.ifEmpty { getString(R.string.ad_rewarded) },
            AdRequest.Builder().build(),
            object : RewardedAdLoadCallback() {
                override fun onAdLoaded(ad: RewardedAd) {
                    rewardedAd = ad
                    ad.fullScreenContentCallback = object : FullScreenContentCallback() {
                        override fun onAdDismissedFullScreenContent() {
                            rewardedAd = null
                            if (!rewardedEarned) {
                                runJs("window.__onAdClosed && window.__onAdClosed('rewarded');")
                            }
                            loadRewarded()
                        }

                        override fun onAdFailedToShowFullScreenContent(error: AdError) {
                            rewardedAd = null
                            runJs("window.__onAdClosed && window.__onAdClosed('rewarded');")
                            loadRewarded()
                        }
                    }
                }

                override fun onAdFailedToLoad(error: LoadAdError) {
                    rewardedAd = null
                }
            }
        )
    }

    private fun showRewarded() {
        val ad = rewardedAd
        if (ad == null) {
            // 아직 준비되지 않았으면 웹에 "보상 없이 닫힘"을 알리고 다시 로드한다.
            runJs("window.__onAdClosed && window.__onAdClosed('rewarded');")
            loadRewarded()
            return
        }
        rewardedEarned = false
        ad.show(this) {
            rewardedEarned = true
            logEvent("ad_watched", Bundle().apply { putString("type", "rewarded") })
            runJs("window.__onRewarded && window.__onRewarded();")
        }
    }

    /* ── 웹 브리지 ────────────────────────────────────────── */

    inner class WebAppInterface {

        @JavascriptInterface
        fun showBanner(visible: Boolean) = runOnUiThread { this@MainActivity.showBanner(visible) }

        @JavascriptInterface
        fun hideBanner() = runOnUiThread { this@MainActivity.showBanner(false) }

        @JavascriptInterface
        fun showInterstitial() = runOnUiThread { this@MainActivity.showInterstitial() }

        @JavascriptInterface
        fun showRewarded(rewardType: String) = runOnUiThread { this@MainActivity.showRewarded() }

        @JavascriptInterface
        fun vibrate(ms: Int) = runOnUiThread { this@MainActivity.vibrate(ms) }

        @JavascriptInterface
        fun shareText(text: String) = runOnUiThread { this@MainActivity.shareText(text) }

        @JavascriptInterface
        fun openExternal(url: String) = runOnUiThread { this@MainActivity.openExternalUrl(url) }

        @JavascriptInterface
        fun appVersion(): String = BuildConfig.VERSION_NAME

        /** v1.8.2 — 강제/선택 업데이트 판단용. 스토어가 쓰는 versionCode(정수)를 그대로 돌려준다. */
        @JavascriptInterface
        fun appVersionCode(): Int = BuildConfig.VERSION_CODE

        /** 웹 게임의 주요 이벤트를 Firebase Analytics로 보낸다. paramsJson 은 JSON 문자열(없으면 "{}"). */
        @JavascriptInterface
        fun logEvent(name: String, paramsJson: String?) {
            val params = Bundle()
            if (!paramsJson.isNullOrBlank()) {
                runCatching {
                    val o = JSONObject(paramsJson)
                    o.keys().forEach { k ->
                        val v = o.opt(k)
                        when (v) {
                            is Int -> params.putInt(k, v)
                            is Long -> params.putLong(k, v)
                            is Double -> params.putDouble(k, v)
                            is Boolean -> params.putString(k, v.toString())
                            else -> params.putString(k, v?.toString() ?: "")
                        }
                    }
                }
            }
            logEvent(name.take(40), params)
        }

        /** Firebase Analytics 사용자 ID — 로그인·게스트 식별(누가 언제 접속했는지). */
        @JavascriptInterface
        fun setUserId(uid: String?) {
            val id = (uid ?: "").take(64)
            runOnUiThread {
                runCatching {
                    if (id.isBlank()) FirebaseAnalytics.getInstance(this@MainActivity).setUserId(null)
                    else FirebaseAnalytics.getInstance(this@MainActivity).setUserId(id)
                }
            }
        }

        /** Firebase Analytics 사용자 속성 — level / rating / login_type 등. */
        @JavascriptInterface
        fun setUserProperty(key: String?, value: String?) {
            val k = (key ?: "").take(24)
            if (k.isBlank()) return
            val v = (value ?: "").take(36)
            runOnUiThread {
                runCatching { FirebaseAnalytics.getInstance(this@MainActivity).setUserProperty(k, v) }
            }
        }

        /** 전체 랭킹 상위 50명 — 결과는 window.ChoseongNative.onLeaderboard(json) 로 돌려준다. */
        @JavascriptInterface
        fun leaderboard(sort: String?) {
            FirebaseSync.fetchLeaderboard((sort ?: "rating").take(12), 50) { json ->
                val safe = json.replace("\\", "\\\\").replace("'", "\\'")
                runJs("window.ChoseongNative && window.ChoseongNative.onLeaderboard('" + safe + "');")
            }
        }

        /** 문제 오류 신고 → Firestore reports. 결과는 window.ChoseongNative.onReportResult(success, id)로 돌려준다. */
        @JavascriptInterface
        fun submitReport(json: String?) {
            val data = runCatching { JSONObject(json ?: "{}") }.getOrDefault(JSONObject())
            FirebaseSync.submitReport(this@MainActivity, data) { ok, idOrError ->
                runOnUiThread {
                    val id = (idOrError ?: "").replace("'", " ")
                    runJs("window.ChoseongNative && window.ChoseongNative.onReportResult($ok, '$id');")
                }
            }
        }

        /** 웹의 경량 통계 — stats_daily / stats_questions 카운터 증가(보안 규칙 허용 범위). */
        @JavascriptInterface
        fun logStat(name: String?, json: String?) {
            val data = runCatching { JSONObject(json ?: "{}") }.getOrDefault(JSONObject())
            FirebaseSync.logStat(this@MainActivity, name, data)
        }

        /** v1.5.1 — 편지함 새로고침. config/app 을 다시 읽어 웹에 적용한다(편지·버전 문구). */
        @JavascriptInterface
        fun refreshRemote() {
            FirebaseSync.load(this@MainActivity, onStatus = { _, _ -> }) { payload ->
                remotePayload = payload.toString()
                injectRemote()
            }
            runOnUiThread { toast("편지함을 새로 고쳤어요") }
        }

        /** 앱이 시작할 때 받아 둔 원격 설정 payload(JSON). 웹이 필요할 때 직접 읽어 갈 수도 있다. */
        @JavascriptInterface
        fun remotePayload(): String = remotePayload ?: "{}"

        /** 설정 화면의 '알림 받기' 스위치 → Android 13+ 시스템 권한 팝업. */
        @JavascriptInterface
        fun requestNotificationPermission() = runOnUiThread { this@MainActivity.requestNotificationPermission() }

        @JavascriptInterface
        fun notificationEnabled(): Boolean = notificationsAllowed()

        @JavascriptInterface
        fun notificationOptedIn(): Boolean = notificationsEnabled()

        /** 설정 화면의 알림 스위치 — FCM 토픽(all_users, daily_quiz) 구독을 끄고 켜다. */
        @JavascriptInterface
        fun setNotificationTopics(enabled: Boolean) {
            if (enabled && notificationsAllowed() && ChoseongFirebaseMessagingService.systemEnabled(this@MainActivity))
                ChoseongFirebaseMessagingService.subscribeTopics(this@MainActivity)
            else ChoseongFirebaseMessagingService.unsubscribeTopics(this@MainActivity)
        }

        @JavascriptInterface
        fun toastMessage(msg: String) = runOnUiThread { toast(msg) }

        /* ── 구글 로그인 ── */

        @JavascriptInterface
        fun signInGoogle() = runOnUiThread { this@MainActivity.startGoogleSignIn() }

        @JavascriptInterface
        fun signOutGoogle() = runOnUiThread { this@MainActivity.signOutGoogleNow() }

        /** 현재 FirebaseAuth 사용자(없으면 "{}") */
        @JavascriptInterface
        fun authState(): String = authStateJson()

        /** users/{uid} 동기화 (닉네임·레벨·XP·레이팅·전적) */
        @JavascriptInterface
        fun syncUser(json: String?) {
            val data = runCatching { JSONObject(json ?: "{}") }.getOrDefault(JSONObject())
            FirebaseSync.upsertUser(this@MainActivity, data)
        }

        /* ── 1:1 대결 ── */

        @JavascriptInterface
        fun pvpJoin(level: Int, nick: String, rating: Int, idsJson: String?) =
            runOnUiThread { pvp?.join(level, nick, rating, idsJson ?: "[]") }

        @JavascriptInterface
        fun pvpSubmit(matchId: String?, score: Int, progress: Int, done: Boolean) =
            runOnUiThread { pvp?.submit(matchId ?: "", score, progress, done) }

        @JavascriptInterface
        fun pvpLeave(matchId: String?) = runOnUiThread { pvp?.leave() }

        /** 친구 방 만들기 — 초대 코드로 같은 방에 모인다(Firestore pvp_queue 의 matchId = room:CODE). */
        @JavascriptInterface
        fun pvpCreateRoom(code: String?, level: Int, nick: String, rating: Int, idsJson: String?) =
            runOnUiThread { pvp?.createRoom(code ?: "", level, nick, rating, idsJson ?: "[]") }

        /** 친구 코드로 입장. */
        @JavascriptInterface
        fun pvpJoinRoom(code: String?, level: Int, nick: String, rating: Int, idsJson: String?) =
            runOnUiThread { pvp?.joinRoom(code ?: "", level, nick, rating, idsJson ?: "[]") }
    }

    private fun runJs(script: String) {
        runOnUiThread { binding.webview.evaluateJavascript(script, null) }
    }

    private fun toast(msg: String) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
    }

    private fun vibrate(ms: Int) {
        val duration = ms.coerceIn(10, 200).toLong()
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (getSystemService(VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(VIBRATOR_SERVICE) as? Vibrator
        }
        if (vibrator == null || !vibrator.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createOneShot(duration, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(duration)
        }
    }

    private fun shareText(text: String) {
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        try {
            startActivity(Intent.createChooser(send, "공유"))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "공유할 앱을 찾을 수 없어요", Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternalUrl(url: String) {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        val scheme = uri.scheme?.lowercase() ?: return
        if (scheme != "http" && scheme != "https" && scheme != "mailto") return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "열 수 있는 앱이 없어요", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onDestroy() {
        runCatching { pvp?.leave() }
        binding.bannerContainer.removeAllViews()
        bannerAd?.destroy()
        bannerAd = null
        binding.webview.destroy()
        super.onDestroy()
    }
}
