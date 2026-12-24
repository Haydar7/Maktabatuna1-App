package com.maktabatuna.app.plugins

import android.content.Context
import android.print.PrintAttributes
import android.print.PrintManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "MaktabatunaPrint")
class MaktabatunaPrintPlugin : Plugin() {

    @PluginMethod
    fun printCurrentPage(call: PluginCall) {
        val rawTitle = (call.getString("title") ?: "مكتبتنا")
            .replace(Regex("[\\x00-\\x1f\\x7f]"), "")
            .trim()
            .take(80)
            .ifEmpty { "مكتبتنا" }

        activity.runOnUiThread {
            try {
                val wv = bridge?.webView ?: return@runOnUiThread call.reject("WebView unavailable")
                val printManager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val adapter = wv.createPrintDocumentAdapter(rawTitle)
                printManager.print(rawTitle, adapter, PrintAttributes.Builder().build())
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call.reject("Print failed: ${e.message}", "PRINT_FAILED", e)
            }
        }
    }
}
