package com.maktabatuna.app.plugins

import android.app.ActivityManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.maktabatuna.app.BuildConfig

@CapacitorPlugin(name = "MaktabatunaDevice")
class MaktabatunaDevicePlugin : Plugin() {

    @PluginMethod
    fun setKeepScreenOn(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        val act = activity ?: return call.resolve(JSObject().put("enabled", false))
        act.runOnUiThread {
            if (!act.isFinishing && !act.isDestroyed) {
                if (enabled) {
                    act.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    act.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
            call.resolve(JSObject().put("enabled", enabled))
        }
    }

    @PluginMethod
    fun setSystemBarTheme(call: PluginCall) {
        val colorStr = call.getString("color") ?: "#f3f0e7"
        val isDark = call.getBoolean("dark", false) ?: false
        val act = activity ?: return call.resolve(JSObject().put("ok", false))
        act.runOnUiThread {
            try {
                if (!act.isFinishing && !act.isDestroyed) {
                    val color = Color.parseColor(colorStr)
                    // Paint decorView background so edge-to-edge inset regions match on Android 15 (API 35)
                    act.window.decorView.setBackgroundColor(color)
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                        @Suppress("DEPRECATION")
                        act.window.statusBarColor = color
                        @Suppress("DEPRECATION")
                        act.window.navigationBarColor = color
                    }
                    val controller = WindowInsetsControllerCompat(act.window, act.window.decorView)
                    controller.isAppearanceLightStatusBars = !isDark
                    controller.isAppearanceLightNavigationBars = !isDark
                }
                call.resolve(JSObject().put("ok", true))
            } catch (_: Exception) {
                call.resolve(JSObject().put("ok", false))
            }
        }
    }

    @PluginMethod
    fun getRuntimeInfo(call: PluginCall) {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am.getMemoryInfo(memInfo)
        val wvPkg = WebViewCompat.getCurrentWebViewPackage(context)
        val wvMajor = wvPkg?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
        val abis = JSArray()
        Build.SUPPORTED_ABIS?.forEach { abis.put(it) }
        call.resolve(
            JSObject()
                .put("applicationId", BuildConfig.APPLICATION_ID)
                .put("versionName", BuildConfig.VERSION_NAME)
                .put("versionCode", BuildConfig.VERSION_CODE)
                .put("llamaNativeEnabled", BuildConfig.LLAMA_NATIVE_ENABLED)
                .put("supportedAbis", abis)
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("release", Build.VERSION.RELEASE ?: "")
                .put("manufacturer", Build.MANUFACTURER ?: "")
                .put("model", Build.MODEL ?: "")
                .put("webViewVersion", wvPkg?.versionName ?: "")
                .put("webViewMajor", wvMajor)
                .put("totalRamMB", memInfo.totalMem / (1024L * 1024L))
                .put("availRamMB", memInfo.availMem / (1024L * 1024L))
                .put("lowMemory", memInfo.lowMemory)
        )
    }

    @PluginMethod
    fun openExternalUrl(call: PluginCall) {
        val raw = call.getString("url")?.trim() ?: return call.reject("Missing URL", "INVALID_URL")
        val uri = try {
            Uri.parse(raw)
        } catch (_: Exception) {
            return call.reject("Invalid URL", "INVALID_URL")
        }
        if ((uri.scheme != "https" && uri.scheme != "http") || uri.host.isNullOrBlank()) {
            return call.reject("Only http/https external links are allowed", "BLOCKED_SCHEME")
        }
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().put("ok", true))
        } catch (e: ActivityNotFoundException) {
            call.reject("No browser app found to open this link", "NO_HANDLER", e)
        } catch (e: Exception) {
            call.reject("Could not open browser: ${e.message}", "OPEN_FAILED", e)
        }
    }

    @PluginMethod
    fun exitApp(call: PluginCall) {
        val act = activity ?: return call.resolve(JSObject().put("ok", true))
        act.runOnUiThread {
            call.resolve(JSObject().put("ok", true))
            if (!act.isFinishing && !act.isDestroyed) {
                act.finish()
            }
        }
    }
}
