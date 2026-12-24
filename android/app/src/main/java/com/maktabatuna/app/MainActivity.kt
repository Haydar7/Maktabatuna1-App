package com.maktabatuna.app

import android.content.ComponentCallbacks2
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AlertDialog
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import com.getcapacitor.BridgeActivity
import com.maktabatuna.app.ai.LlamaRuntime
import com.maktabatuna.app.ocr.OcrRuntime
import com.maktabatuna.app.plugins.MaktabatunaDevicePlugin
import com.maktabatuna.app.plugins.MaktabatunaExportPlugin
import com.maktabatuna.app.plugins.MaktabatunaLlamaPlugin
import com.maktabatuna.app.plugins.MaktabatunaOcrPlugin
import com.maktabatuna.app.plugins.MaktabatunaPrintPlugin
import com.maktabatuna.app.plugins.MaktabatunaSafPlugin
import com.maktabatuna.app.plugins.MaktabatunaTTSPlugin

class MainActivity : BridgeActivity() {

    companion object {
        @Volatile
        private var pendingExternalUri: Uri? = null

        fun consumePendingExternalUri(): Uri? {
            val uri = pendingExternalUri
            pendingExternalUri = null
            return uri
        }
    }

    private var webViewChecked = false

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        // Register custom plugins before super.onCreate (Capacitor 7 contract)
        registerPlugin(MaktabatunaSafPlugin::class.java)
        registerPlugin(MaktabatunaExportPlugin::class.java)
        registerPlugin(MaktabatunaPrintPlugin::class.java)
        registerPlugin(MaktabatunaDevicePlugin::class.java)
        registerPlugin(MaktabatunaTTSPlugin::class.java)
        registerPlugin(MaktabatunaOcrPlugin::class.java)
        registerPlugin(MaktabatunaLlamaPlugin::class.java)

        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        applySafeEdgeInsets()
        hardenWebView()
        installBackHandler()
        checkWebViewVersion()
        captureExternalIntent(intent, notifyJs = false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureExternalIntent(intent, notifyJs = true)
    }

    private fun captureExternalIntent(incoming: Intent?, notifyJs: Boolean) {
        if (incoming?.action != Intent.ACTION_VIEW) return
        val uri = incoming.data ?: return
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) return
        val decoded = try { Uri.decode(uri.toString()) } catch (_: Exception) { uri.toString() }
        if (Regex("(^|/)\\.\\.(/|$)").containsMatchIn(decoded)) return
        if ((incoming.flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
            try {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: SecurityException) {
                // Single-session read permission remains valid for the opened document
            }
        }
        pendingExternalUri = uri
        if (notifyJs) {
            bridge?.webView?.post {
                if (!isFinishing && !isDestroyed) {
                    bridge?.webView?.evaluateJavascript(
                        "try{window.dispatchEvent(new Event('maktabatuna:external-file'));}catch(e){}",
                        null
                    )
                }
            }
        }
    }

    private fun applySafeEdgeInsets() {
        val root = window.decorView.findViewById<android.view.View>(android.R.id.content) ?: return
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val sysBars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val bottom = maxOf(sysBars.bottom, ime.bottom)
            view.setPadding(sysBars.left, sysBars.top, sysBars.right, bottom)
            insets
        }
    }

    @Suppress("DEPRECATION")
    private fun hardenWebView() {
        val wv = bridge?.webView ?: return
        // Enable Chrome DevTools Protocol ONLY in debug/test APKs; Release stays strictly disabled.
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(false)
            mediaPlaybackRequiresUserGesture = false
            safeBrowsingEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            builtInZoomControls = false
            displayZoomControls = false
        }
    }

    private fun installBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = bridge?.webView
                if (wv == null) {
                    moveTaskToBack(true)
                    return
                }
                wv.evaluateJavascript(
                    "(function(){try{return !!(window.MaktabatunaAndroidBridge&&window.MaktabatunaAndroidBridge.back.handleBackPress())}catch(e){return false}})()"
                ) { result ->
                    if (!isFinishing && !isDestroyed && result != "true") {
                        moveTaskToBack(true)
                    }
                }
            }
        })
    }

    private fun checkWebViewVersion() {
        if (webViewChecked) return
        webViewChecked = true
        val pkg = WebViewCompat.getCurrentWebViewPackage(this) ?: return
        val major = pkg.versionName?.substringBefore('.')?.toIntOrNull() ?: return
        if (major in 1 until 91 && !isFinishing && !isDestroyed) {
            AlertDialog.Builder(this)
                .setTitle("تحديث Android System WebView مطلوب")
                .setMessage(
                    "إصدار WebView الحالي ($major) قديم نسبياً وقد لا يدعم القارئ الصوتي أو فك ضغط الكتب. يُنصح بتحديث Android System WebView من متجر التطبيقات إلى الإصدار 91 أو أحدث."
                )
                .setPositiveButton("حسناً", null)
                .show()
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        // Only trim caches on genuine memory pressure — NOT on TRIM_MEMORY_UI_HIDDEN,
        // which fires whenever the screen turns off during background TTS listening.
        val isMemoryPressure =
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
                level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE
        if (isMemoryPressure) {
            OcrRuntime.onTrimMemory(level)
            LlamaRuntime.onTrimMemory(level)
            bridge?.webView?.post {
                if (!isFinishing && !isDestroyed) {
                    bridge?.webView?.evaluateJavascript(
                        "try{window.dispatchEvent(new Event('maktabatuna:low-memory'));}catch(e){}",
                        null
                    )
                }
            }
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            LlamaRuntime.shutdown()
            OcrRuntime.shutdown()
        }
        super.onDestroy()
    }
}
