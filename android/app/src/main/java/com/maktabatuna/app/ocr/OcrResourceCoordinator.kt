package com.maktabatuna.app.ocr

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.os.Build
import android.os.PowerManager
import com.maktabatuna.app.plugins.MaktabatunaTtsService

/**
 * Single authoritative resource & TTS coordinator for OCR.
 *
 * Strictly reuses `MaktabatunaTtsService.isServiceRunning` and `isActivelyPlaying`
 * as the ONLY source of truth for TTS state — zero duplicate TTS trackers!
 */
class OcrResourceCoordinator(
    context: Context,
    @Volatile private var config: OcrEngineConfig
) {
    data class ResourceSnapshot(
        val thermalStatus: Int,
        val thermalLabel: String,
        val lowMemory: Boolean,
        val availMemMb: Long,
        val criticalMemoryPressure: Boolean,
        val userPaused: Boolean,
        val ttsActive: Boolean,
        val decision: ResourceDecision
    )

    private val appContext = context.applicationContext
    private val powerManager = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
    private val activityManager = appContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager

    @Volatile private var currentThermalStatus: Int = PowerManager.THERMAL_STATUS_NONE
    @Volatile private var criticalMemoryPressure: Boolean = false
    @Volatile private var userPaused: Boolean = false
    @Volatile private var lastMemoryTrimAtMs: Long = 0L

    private var onStateChanged: ((ResourceDecision) -> Unit)? = null
    private var thermalListenerRegistered = false

    private val thermalListener: Any? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && powerManager != null) {
        PowerManager.OnThermalStatusChangedListener { status ->
            currentThermalStatus = status
            onStateChanged?.invoke(evaluate())
        }
    } else {
        null
    }

    private val ttsListener: (Boolean, Boolean) -> Unit = { _, _ ->
        onStateChanged?.invoke(evaluate())
    }

    fun updateConfig(newConfig: OcrEngineConfig) {
        config = newConfig
    }

    fun start(listener: (ResourceDecision) -> Unit) {
        onStateChanged = listener
        MaktabatunaTtsService.playbackStateListener = ttsListener
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && powerManager != null && thermalListener != null && !thermalListenerRegistered) {
            try {
                currentThermalStatus = powerManager.currentThermalStatus
                val tl = thermalListener as PowerManager.OnThermalStatusChangedListener
                powerManager.addThermalStatusListener(tl)
                thermalListenerRegistered = true
            } catch (_: Throwable) {
                thermalListenerRegistered = false
            }
        }
    }

    fun stop() {
        onStateChanged = null
        if (MaktabatunaTtsService.playbackStateListener === ttsListener) {
            MaktabatunaTtsService.playbackStateListener = null
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && powerManager != null && thermalListener != null && thermalListenerRegistered) {
            try {
                val tl = thermalListener as PowerManager.OnThermalStatusChangedListener
                powerManager.removeThermalStatusListener(tl)
            } catch (_: Throwable) {
                // Ignore unregister failure on vendor ROMs
            } finally {
                thermalListenerRegistered = false
            }
        }
    }

    fun setUserPaused(paused: Boolean) {
        userPaused = paused
        onStateChanged?.invoke(evaluate())
    }

    fun isUserPaused(): Boolean = userPaused

    /**
     * Responds ONLY to genuine memory pressure — explicitly ignores TRIM_MEMORY_UI_HIDDEN (20)
     * and TRIM_MEMORY_BACKGROUND (40) which fire during normal background TTS listening.
     */
    fun onTrimMemory(level: Int): ResourceDecision {
        val isGenuinePressure =
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
                level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE
        if (isGenuinePressure) {
            lastMemoryTrimAtMs = System.currentTimeMillis()
            criticalMemoryPressure =
                level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                    level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE
        }
        val decision = evaluate()
        onStateChanged?.invoke(decision)
        return decision
    }

    fun currentSnapshot(): ResourceSnapshot {
        val memInfo = ActivityManager.MemoryInfo()
        activityManager?.getMemoryInfo(memInfo)
        val thermalNow = readThermalStatus()
        val ttsActive = MaktabatunaTtsService.isServiceRunning && MaktabatunaTtsService.isActivelyPlaying
        return ResourceSnapshot(
            thermalStatus = thermalNow,
            thermalLabel = thermalLabelOf(thermalNow),
            lowMemory = memInfo.lowMemory,
            availMemMb = memInfo.availMem / (1024L * 1024L),
            criticalMemoryPressure = criticalMemoryPressure,
            userPaused = userPaused,
            ttsActive = ttsActive,
            decision = evaluate()
        )
    }

    private fun readThermalStatus(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && powerManager != null) {
            try {
                powerManager.currentThermalStatus
            } catch (_: Throwable) {
                currentThermalStatus
            }
        } else {
            currentThermalStatus
        }
    }

    private fun thermalLabelOf(status: Int): String = when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q -> "غير مدعوم (API < 29)"
        status == PowerManager.THERMAL_STATUS_NONE -> "طبيعية"
        status == PowerManager.THERMAL_STATUS_LIGHT -> "خفيفة"
        status == PowerManager.THERMAL_STATUS_MODERATE -> "متوسطة"
        status == PowerManager.THERMAL_STATUS_SEVERE -> "مرتفعة"
        status == PowerManager.THERMAL_STATUS_CRITICAL -> "حرجة"
        status >= PowerManager.THERMAL_STATUS_EMERGENCY -> "طارئة"
        else -> "غير معروفة"
    }

    fun evaluate(): ResourceDecision {
        if (userPaused) {
            return ResourceDecision(
                canRun = false,
                allowP2P3 = false,
                maxConcurrency = 0,
                interBatchDelayMs = 0L,
                shouldReleaseIdleSessions = false,
                pauseReason = OcrPauseReason.USER
            )
        }

        // 1. Memory check
        val memInfo = ActivityManager.MemoryInfo()
        activityManager?.getMemoryInfo(memInfo)
        val recentlyTrimmedCritical = criticalMemoryPressure &&
            (System.currentTimeMillis() - lastMemoryTrimAtMs) < 30_000L
        if (memInfo.lowMemory || recentlyTrimmedCritical) {
            return ResourceDecision(
                canRun = false,
                allowP2P3 = false,
                maxConcurrency = 0,
                interBatchDelayMs = 0L,
                shouldReleaseIdleSessions = true,
                pauseReason = OcrPauseReason.LOW_MEMORY
            )
        } else if (criticalMemoryPressure) {
            criticalMemoryPressure = false
        }

        // 2. Thermal status (API 29+)
        val thermalNow = readThermalStatus()
        if (thermalNow >= PowerManager.THERMAL_STATUS_SEVERE) {
            return ResourceDecision(
                canRun = false,
                allowP2P3 = false,
                maxConcurrency = 0,
                interBatchDelayMs = 0L,
                shouldReleaseIdleSessions = true,
                pauseReason = OcrPauseReason.THERMAL_PRESSURE
            )
        }
        if (thermalNow >= PowerManager.THERMAL_STATUS_MODERATE) {
            return ResourceDecision(
                canRun = true,
                allowP2P3 = false, // Pause non-urgent P2/P3 under moderate heat
                maxConcurrency = 1,
                interBatchDelayMs = config.thermalModerateYieldMs,
                shouldReleaseIdleSessions = false,
                pauseReason = OcrPauseReason.THERMAL_PRESSURE
            )
        }

        // 3. Authoritative TTS coordination (no second TTS state source!)
        val ttsActive = MaktabatunaTtsService.isServiceRunning && MaktabatunaTtsService.isActivelyPlaying
        if (ttsActive) {
            return ResourceDecision(
                canRun = true, // NEVER silently drop P0 requests during TTS!
                allowP2P3 = false, // Defer non-urgent book/background indexing so audio never stutters
                maxConcurrency = 1,
                interBatchDelayMs = config.ttsBatchYieldMs,
                shouldReleaseIdleSessions = false,
                pauseReason = OcrPauseReason.TTS_PLAYING
            )
        }

        return ResourceDecision(
            canRun = true,
            allowP2P3 = true,
            maxConcurrency = 1,
            interBatchDelayMs = 0L,
            shouldReleaseIdleSessions = false,
            pauseReason = OcrPauseReason.NONE
        )
    }
}
