package com.jclab.choseongquiz

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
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
import com.jclab.choseongquiz.databinding.ActivityMainBinding

/**
 * 초성상식 — WebView 껍데기 액티비티.
 *
 * 웹 자산(app/src/main/assets/www)을 WebViewAssetLoader로 https://appassets.androidplatform.net
 * 아래에서 제공한다(file:// 를 쓰지 않으므로 localStorage·fetch·모듈이 모두 정상 동작).
 * 게임 로직·화면·문제은행은 전부 웹 쪽에 있고, 이 클래스는 다음만 담당한다.
 *   · 흰 상태바 + 어두운 아이콘
 *   · 하드웨어 뒤로가기 → 웹 라우터(window.AndroidBack)
 *   · window.AndroidBridge: 배너/전면/보상형 광고, 진동, 공유, 외부 링크
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val HOST = "appassets.androidplatform.net"
        private const val START_URL = "https://$HOST/assets/www/index.html"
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        setupWindow()
        setupWebView()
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
        window.statusBarColor = Color.WHITE
        window.navigationBarColor = Color.WHITE
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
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
                adUnitId = getString(R.string.ad_banner)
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
            getString(R.string.ad_interstitial),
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
            getString(R.string.ad_rewarded),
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
    }

    private fun runJs(script: String) {
        runOnUiThread { binding.webview.evaluateJavascript(script, null) }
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
