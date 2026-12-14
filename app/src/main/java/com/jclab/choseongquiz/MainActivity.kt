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
import com.google.firebase.crashlytics.FirebaseCrashlytics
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
        private const val HOST = "appassets.androidplatform.net"
        private const val START_URL = "https://$HOST/assets/www/index.html"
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

    /** Android 13+ 알림 권한 요청 결과 */
    private val notifPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            logEvent(
                "notification_permission",
                Bundle().apply { putString("result", if (granted) "granted" else "denied") }
            )
            runJs("window.ChoseongNative && window.ChoseongNative.onNotificationPermission($granted);")
            if (granted) {
                ChoseongFirebaseMessagingService.ensureChannel(this)
                ChoseongFirebaseMessagingService.subscribeTopics(this)
                toast("알림을 받을 수 있어요")
            } else {
                toast("알림을 끈 상태로 이용해요")
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setupWindow()
        setupInsets()
        setupWebView()
        setupFirebase()

        adUnitBanner = getString(R.string.ad_banner)
        adUnitInterstitial = getString(R.string.ad_interstitial)
        adUnitRewarded = getString(R.string.ad_rewarded)

        MobileAds.initialize(this) {
            loadInterstitial()
            loadRewarded()
        }

        binding.webview.loadUrl(START_URL)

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

    /* ── 화면 ─────────────────────────────────────────────── */

    private fun setupWindow() {
        // Android 15+(targetSdk 35)는 엣지-투-엣지가 강제된다.
        // 직접 인셋을 다루기 위해 decorFitsSystemWindows를 끄고, 아래 setupInsets()에서 패딩을 준다.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.WHITE
        window.navigationBarColor = Color.WHITE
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
        web.setBackgroundColor(Color.WHITE)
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
                if (url.host == HOST) return false
                openExternalUrl(url.toString())
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                pageReady = true
                injectRemote()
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
        if (notificationsAllowed()) ChoseongFirebaseMessagingService.subscribeTopics(this)

        // 원격 설정(config/app, config/daily_schedule, questions) → 웹에 적용. 실패해도 번들 문항으로 동작.
        FirebaseSync.load(this) { payload ->
            remotePayload = payload.toString()
            injectRemote()
        }
    }

    private fun injectRemote() {
        val payload = remotePayload ?: return
        if (!pageReady) return
        runJs("window.ChoseongRemote && window.ChoseongRemote.applyAll($payload);")
        applyRemoteAdUnits(payload)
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
     *  · 버튼은 '취소'/'확인' 두 개뿐이며, 뒤로가기·바깥 터치로는 닫히지 않는다.
     *  · '취소' → 앱 종료(다음 실행 때 다시 안내).  '확인' → 저장 후 Android 13+ 시스템 알림 권한 팝업.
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
                // 앱 종료. perm_guide_shown 을 저장하지 않으므로 다음 실행 때 다시 안내가 뜬다.
                logEvent("permission_guide", Bundle().apply { putString("action", "cancel") })
                dialog.dismiss()
                finishAffinity()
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
            // 이미 허용됐거나 13 미만: 채널만 보장하고 웹에 상태를 알린다.
            ChoseongFirebaseMessagingService.ensureChannel(this)
            ChoseongFirebaseMessagingService.subscribeTopics(this)
            runJs("window.ChoseongNative && window.ChoseongNative.onNotificationPermission(true);")
        }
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

        /** 앱이 시작할 때 받아 둔 원격 설정 payload(JSON). 웹이 필요할 때 직접 읽어 갈 수도 있다. */
        @JavascriptInterface
        fun remotePayload(): String = remotePayload ?: "{}"

        /** 설정 화면의 '알림 받기' 스위치 → Android 13+ 시스템 권한 팝업. */
        @JavascriptInterface
        fun requestNotificationPermission() = runOnUiThread { this@MainActivity.requestNotificationPermission() }

        @JavascriptInterface
        fun notificationEnabled(): Boolean = notificationsAllowed()

        /** 설정 화면의 알림 스위치 — FCM 토픽(all_users, daily_quiz) 구독을 끄고 켜다. */
        @JavascriptInterface
        fun setNotificationTopics(enabled: Boolean) = runOnUiThread {
            if (enabled) ChoseongFirebaseMessagingService.subscribeTopics(this@MainActivity)
            else ChoseongFirebaseMessagingService.unsubscribeTopics(this@MainActivity)
        }

        @JavascriptInterface
        fun toastMessage(msg: String) = runOnUiThread { toast(msg) }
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
        binding.bannerContainer.removeAllViews()
        bannerAd?.destroy()
        bannerAd = null
        binding.webview.destroy()
        super.onDestroy()
    }
}
