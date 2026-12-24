package com.maktabatuna.app.plugins

import android.content.Intent
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "MaktabatunaTTS")
class MaktabatunaTTSPlugin : Plugin() {

    private val listener: (String) -> Unit = { cmd ->
        val payload = JSObject().put("action", cmd)
        notifyListeners("mediaAction", payload)
    }

    override fun load() {
        MaktabatunaTtsService.commandListener = listener
    }

    private fun readIntArg(call: PluginCall, key: String, defaultValue: Int = 0): Int {
        val raw = call.data.opt(key) ?: return defaultValue
        val longVal = when (raw) {
            is Long -> raw
            is Int -> raw.toLong()
            is Number -> {
                val d = raw.toDouble()
                if (d.isFinite()) d.toLong() else defaultValue.toLong()
            }
            is String -> raw.trim().toLongOrNull() ?: defaultValue.toLong()
            else -> defaultValue.toLong()
        }
        return longVal.coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()
    }

    @PluginMethod
    fun updatePlaybackState(call: PluginCall) {
        val title = (call.getString("title") ?: "مكتبتنا — قارئ صوتي").take(140)
        val subtitle = (call.getString("subtitle") ?: "").take(180)
        val playing = call.getBoolean("playing", false) ?: false
        val paused = call.getBoolean("paused", false) ?: false
        val position = readIntArg(call, "position", 0).coerceAtLeast(0)
        val total = readIntArg(call, "total", 0).coerceAtLeast(0)

        if (!playing && !paused) {
            // Neither playing nor paused — stop service cleanly if running
            if (MaktabatunaTtsService.isServiceRunning) {
                try {
                    context.stopService(Intent(context, MaktabatunaTtsService::class.java))
                } catch (_: Exception) {
                }
            }
            call.resolve(JSObject().put("ok", true))
            return
        }

        // Avoid startForegroundService contract violation when only pausing an already-running service
        if (!playing && !MaktabatunaTtsService.isServiceRunning) {
            call.resolve(JSObject().put("ok", true))
            return
        }

        val intent = Intent(context, MaktabatunaTtsService::class.java).apply {
            action = MaktabatunaTtsService.ACTION_UPDATE
            putExtra(MaktabatunaTtsService.EXTRA_TITLE, title)
            putExtra(MaktabatunaTtsService.EXTRA_SUBTITLE, subtitle)
            putExtra(MaktabatunaTtsService.EXTRA_PLAYING, playing)
            putExtra(MaktabatunaTtsService.EXTRA_PAUSED, paused)
            putExtra(MaktabatunaTtsService.EXTRA_POSITION, position)
            putExtra(MaktabatunaTtsService.EXTRA_TOTAL, total)
        }
        try {
            if (playing) {
                ContextCompat.startForegroundService(context, intent)
            } else {
                context.startService(intent)
            }
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) {
            call.reject("Could not update TTS playback service: ${e.message}", "SERVICE_FAILED", e)
        }
    }

    @PluginMethod
    fun stopService(call: PluginCall) {
        if (MaktabatunaTtsService.isServiceRunning) {
            try {
                context.stopService(Intent(context, MaktabatunaTtsService::class.java))
            } catch (_: Exception) {
            }
        }
        call.resolve(JSObject().put("ok", true))
    }

    override fun handleOnDestroy() {
        if (MaktabatunaTtsService.commandListener === listener) {
            MaktabatunaTtsService.commandListener = null
        }
        super.handleOnDestroy()
    }
}
