package com.maktabatuna.app.ai

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.os.Build
import android.os.PowerManager
import com.maktabatuna.app.ocr.OcrRuntime
import com.maktabatuna.app.plugins.MaktabatunaTtsService
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Single process-wide runtime owner for Maktabatuna's Local-Only llama.cpp engine.
 *
 * Key guarantees:
 * - Deadlock-free status/info snapshots (never blocks on inference mutex).
 * - Conservative RAM admission check (even when availMem == 0).
 * - Multi-turn chat generation with real min_p, repeat_penalty, stop sequences & timeout guard.
 * - Reuses existing TTS playback & PowerManager thermal state (zero duplicate trackers).
 */
object LlamaRuntime {

    @Volatile private var initialized = false
    @Volatile private var state: LlamaEngineState = LlamaEngineState.UNINITIALIZED
    @Volatile private var lastError: String? = null
    @Volatile private var activeModelId: String? = null
    @Volatile private var config: LlamaConfig = LlamaConfig()
    @Volatile private var lastUsedAtMs: Long = 0L

    @Volatile private var configuredThreads: Int = 2
    @Volatile private var configuredThreadsBatch: Int = 2
    @Volatile private var ttsYieldApplied: Boolean = false

    private var appContext: Context? = null
    lateinit var modelStore: LlamaModelStore
        private set

    private val importCancelFlag = AtomicBoolean(false)
    private val genCancelFlag = AtomicBoolean(false)
    private val executor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "mkt-llama-exec").apply {
            isDaemon = true
            priority = Thread.NORM_PRIORITY - 1
        }
    }
    private val importExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "mkt-llama-import").apply { isDaemon = true }
    }
    private val scheduler = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "mkt-llama-idle").apply { isDaemon = true }
    }
    private var idleFuture: ScheduledFuture<*>? = null
    private var timeoutFuture: ScheduledFuture<*>? = null
    private var stateListener: ((LlamaEngineState, String?) -> Unit)? = null

    @Synchronized
    fun init(context: Context) {
        if (initialized) return
        val appCtx = context.applicationContext
        appContext = appCtx
        modelStore = LlamaModelStore(appCtx)
        modelStore.cleanupOrphanParts()
        if (LlamaNativeBridge.isAvailable) {
            try {
                val nativeLibDir = appCtx.applicationInfo?.nativeLibraryDir ?: ""
                LlamaNativeBridge.nativeInit(nativeLibDir)
                setState(LlamaEngineState.IDLE, null)
            } catch (t: Throwable) {
                setState(LlamaEngineState.ERROR, t.message)
            }
        } else {
            setState(LlamaEngineState.NATIVE_UNAVAILABLE, LlamaNativeBridge.loadError)
        }
        initialized = true
    }

    fun setStateListener(listener: ((LlamaEngineState, String?) -> Unit)?) {
        stateListener = listener
    }

    private fun setState(next: LlamaEngineState, err: String?) {
        state = next
        lastError = err
        stateListener?.invoke(next, err)
    }

    fun getState(): LlamaEngineState = state
    fun getConfig(): LlamaConfig = config
    fun getActiveModelId(): String? = activeModelId
    fun getLastError(): String? = lastError

    fun updateConfig(next: LlamaConfig) {
        val safeCtx = if (next.contextSize <= 0) 0 else next.contextSize.coerceIn(512, 8192)
        val safeBatch = if (next.batchSize <= 0) 0 else next.batchSize.coerceIn(64, 1024)
        config = next.copy(
            contextSize = safeCtx,
            batchSize = safeBatch,
            threads = next.threads.coerceIn(0, 8),
            idleUnloadMs = next.idleUnloadMs.coerceIn(30_000L, 1_800_000L)
        )
        scheduleIdleUnload()
    }

    fun getDeviceProfile(): AdaptiveDeviceProfile {
        val ctx = appContext
        val am = ctx?.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(memInfo)
        val totalMb = memInfo.totalMem / (1024L * 1024L)
        val availMb = memInfo.availMem / (1024L * 1024L)
        val cpus = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
        val perfCores = detectPerfCoreCount(cpus)
        return LlamaPolicy.computeAdaptiveProfile(totalMb, availMb, cpus, perfCores)
    }

    private fun detectPerfCoreCount(fallbackCpus: Int): Int {
        return try {
            val freqs = (0 until fallbackCpus).mapNotNull { idx ->
                val f = File("/sys/devices/system/cpu/cpu$idx/cpufreq/cpuinfo_max_freq")
                if (f.exists() && f.canRead()) f.readText().trim().toLongOrNull() else null
            }
            if (freqs.isEmpty()) return fallbackCpus.coerceAtMost(4)
            val maxFreq = freqs.maxOrNull() ?: return fallbackCpus.coerceAtMost(4)
            val threshold = (maxFreq * 70L) / 100L
            freqs.count { it >= threshold }.coerceAtLeast(1)
        } catch (_: Throwable) {
            fallbackCpus.coerceAtMost(4)
        }
    }

    fun isTtsActive(): Boolean =
        MaktabatunaTtsService.isServiceRunning && MaktabatunaTtsService.isActivelyPlaying

    fun readThermalStatus(): Int {
        val ctx = appContext ?: return PowerManager.THERMAL_STATUS_NONE
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
                pm?.currentThermalStatus ?: PowerManager.THERMAL_STATUS_NONE
            } catch (_: Throwable) {
                PowerManager.THERMAL_STATUS_NONE
            }
        } else {
            PowerManager.THERMAL_STATUS_NONE
        }
    }

    fun getCapabilitiesJson(): JSONObject {
        val loadedInfo = if (LlamaNativeBridge.isAvailable && activeModelId != null) {
            try { JSONObject(LlamaNativeBridge.nativeGetModelInfo()) } catch (_: Throwable) { JSONObject() }
        } else {
            JSONObject()
        }
        val nativeOk = LlamaNativeBridge.isAvailable
        val modelLoaded = nativeOk && activeModelId != null && loadedInfo.optBoolean("loaded", false)
        return JSONObject()
            .put("localOnly", true)
            .put("nativeAvailable", nativeOk)
            .put("modelLoaded", modelLoaded)
            .put("canImportGguf", initialized)
            .put("canLoadGguf", nativeOk)
            .put("canGenerate", modelLoaded)
            .put("supportsMultiTurn", nativeOk)
            .put("supportsTemperature", nativeOk)
            .put("supportsTopP", nativeOk)
            .put("supportsTopK", nativeOk)
            .put("supportsMinP", nativeOk)
            .put("supportsRepeatPenalty", nativeOk)
            .put("supportsRepeatLastN", nativeOk)
            .put("supportsStopSequences", nativeOk)
            .put("supportsContextSize", nativeOk)
            .put("supportsKvCacheType", nativeOk)
            .put("supportsThreads", nativeOk)
            .put("supportsToolTemplate", loadedInfo.optBoolean("supportsToolTemplate", false))
            .put("supportsGrammar", false)
            .put("supportsEmbeddings", false)
            .put("supportsVision", false)
    }

    fun getStatusJson(): JSONObject {
        val prof = getDeviceProfile()
        val thermal = readThermalStatus()
        // Deadlock-free: nativeGetModelInfo reads cached snapshot guarded by info_mu
        val nativeInfo = if (LlamaNativeBridge.isAvailable && activeModelId != null) {
            try { JSONObject(LlamaNativeBridge.nativeGetModelInfo()) } catch (_: Throwable) { JSONObject().put("loaded", false) }
        } else {
            JSONObject().put("loaded", false)
        }
        return JSONObject()
            .put("initialized", initialized)
            .put("localOnly", true)
            .put("nativeAvailable", LlamaNativeBridge.isAvailable)
            .put("nativeLoadError", LlamaNativeBridge.loadError ?: "")
            .put("state", state.wireValue)
            .put("lastError", lastError ?: "")
            .put("activeModelId", activeModelId ?: "")
            .put("ttsActive", isTtsActive())
            .put("ocrInitialized", OcrRuntime.isInitialized())
            .put("thermalStatus", thermal)
            .put("freeStorageMb", if (initialized) modelStore.getFreeSpaceBytes() / (1024L * 1024L) else 0L)
            .put("modelInfo", nativeInfo)
            .put("capabilities", getCapabilitiesJson())
            .put(
                "config",
                JSONObject()
                    .put("contextSize", config.contextSize)
                    .put("batchSize", config.batchSize)
                    .put("threads", config.threads)
                    .put("kvCacheType", config.kvCacheType.wireValue)
                    .put("loadMode", config.loadMode.wireValue)
                    .put("idleUnloadMs", config.idleUnloadMs)
                    .put("yieldOnTtsPlayback", config.yieldOnTtsPlayback)
            )
            .put(
                "deviceProfile",
                JSONObject()
                    .put("totalRamMb", prof.totalRamMb)
                    .put("availRamMb", prof.availRamMb)
                    .put("cpuCount", prof.cpuCount)
                    .put("perfCoreCount", prof.perfCoreCount)
                    .put("recommendedContextSize", prof.recommendedContextSize)
                    .put("recommendedBatchSize", prof.recommendedBatchSize)
                    .put("recommendedThreads", prof.recommendedThreads)
                    .put("recommendedKvCache", prof.recommendedKvCache.wireValue)
                    .put("maxSafeModelBytes", prof.maxSafeModelBytes)
                    .put("deviceTier", prof.deviceTier)
                    .put("warningAr", prof.warningAr ?: "")
            )
    }

    fun submitImport(
        uri: android.net.Uri,
        onProgress: (Long, Long, String) -> Unit,
        onDone: (Result<InstalledModelRecord>) -> Unit
    ) {
        importCancelFlag.set(false)
        importExecutor.execute {
            val res = runCatching {
                modelStore.importFromSafUri(uri, importCancelFlag, onProgress)
            }
            onDone(res)
        }
    }

    fun cancelImport() {
        importCancelFlag.set(true)
    }

    fun loadModel(modelId: String?, onDone: (Result<JSONObject>) -> Unit) {
        if (!LlamaNativeBridge.isAvailable) {
            onDone(Result.failure(IllegalStateException("NATIVE_UNAVAILABLE: مكتبة libmaktabatuna_llama غير مجمّعة في هذه النسخة.")))
            return
        }
        executor.execute {
            try {
                val rec = if (modelId.isNullOrBlank()) modelStore.getDefaultModel() else modelStore.getModel(modelId)
                if (rec == null) {
                    throw IllegalStateException("MODEL_NOT_FOUND: لم يُعثر على النموذج المطلوب.")
                }
                val prof = getDeviceProfile()
                val thermal = readThermalStatus()
                if (thermal >= PowerManager.THERMAL_STATUS_SEVERE) {
                    setState(LlamaEngineState.PAUSED_THERMAL, "حرارة الجهاز مرتفعة حالياً؛ تم تأجيل تحميل النموذج.")
                    throw IllegalStateException("THERMAL_PRESSURE: حرارة الجهاز مرتفعة.")
                }
                val targetCtx = if (config.contextSize > 0) config.contextSize else prof.recommendedContextSize
                val targetKv = if (config.kvCacheType == LlamaKvCacheType.AUTO) prof.recommendedKvCache else config.kvCacheType
                val estRamMb = LlamaPolicy.estimateRuntimeRamMb(rec.sizeBytes, targetCtx, targetKv, rec.metadata)
                val (ramOk, ramReason) = LlamaPolicy.checkRamSafety(prof.totalRamMb, prof.availRamMb, estRamMb, 256L)
                if (!ramOk) {
                    setState(LlamaEngineState.PAUSED_MEMORY, "الذاكرة المتاحة غير كافية لتحميل النموذج بأمان.")
                    throw IllegalStateException(ramReason)
                }

                val threads = if (config.threads > 0) config.threads else prof.recommendedThreads
                val threadsBatch = if (config.threads > 0) threads else maxOf(threads, prof.recommendedThreadsBatch)
                val baseBatch = if (config.batchSize > 0) config.batchSize else prof.recommendedBatchSize
                val batchSize = baseBatch.coerceIn(64, targetCtx)

                setState(LlamaEngineState.LOADING, null)
                val rc = LlamaNativeBridge.nativeLoadModel(
                    rec.internalPath,
                    targetCtx,
                    batchSize,
                    threads,
                    threadsBatch,
                    targetKv.wireValue,
                    config.loadMode.wireValue
                )
                if (rc != 0) {
                    setState(LlamaEngineState.ERROR, "فشل تحميل النموذج (رمز $rc)")
                    throw IllegalStateException("LOAD_FAILED:$rc")
                }
                activeModelId = rec.id
                configuredThreads = threads
                configuredThreadsBatch = threadsBatch
                ttsYieldApplied = false
                lastUsedAtMs = System.currentTimeMillis()
                setState(LlamaEngineState.READY, null)
                scheduleIdleUnload()
                onDone(Result.success(getStatusJson()))
            } catch (t: Throwable) {
                onDone(Result.failure(t))
            }
        }
    }

    fun unloadModel(
        targetState: LlamaEngineState = LlamaEngineState.IDLE,
        targetMessage: String? = null,
        onDone: (() -> Unit)? = null
    ) {
        cancelGeneration()
        executor.execute {
            if (LlamaNativeBridge.isAvailable) {
                try { LlamaNativeBridge.nativeUnloadModel() } catch (_: Throwable) {}
            }
            activeModelId = null
            ttsYieldApplied = false
            cancelIdleTimer()
            if (LlamaNativeBridge.isAvailable) setState(targetState, targetMessage)
            onDone?.invoke()
        }
    }

    fun clearMemory(onDone: (() -> Unit)? = null) {
        executor.execute {
            if (LlamaNativeBridge.isAvailable && activeModelId != null) {
                try { LlamaNativeBridge.nativeClearMemory() } catch (_: Throwable) {}
            }
            onDone?.invoke()
        }
    }

    fun cancelGeneration() {
        genCancelFlag.set(true)
        cancelTimeoutTimer()
        if (LlamaNativeBridge.isAvailable) {
            try { LlamaNativeBridge.nativeCancel() } catch (_: Throwable) {}
        }
    }

    fun generate(
        messages: List<LlamaChatMessage>,
        options: LlamaGenerationOptions,
        onToken: (String) -> Boolean,
        onDone: (Result<LlamaGenerationResult>) -> Unit
    ) {
        if (!LlamaNativeBridge.isAvailable) {
            onDone(Result.failure(IllegalStateException("NATIVE_UNAVAILABLE")))
            return
        }
        val cleanMessages = messages.filter {
            it.role in setOf("system", "user", "assistant") && it.content.isNotBlank()
        }
        if (cleanMessages.isEmpty()) {
            onDone(Result.failure(IllegalArgumentException("INVALID_ARGS: empty messages")))
            return
        }
        val msgArr = JSONArray()
        cleanMessages.forEach { m ->
            msgArr.put(JSONObject().put("role", m.role).put("content", m.content))
        }
        val stopArr = JSONArray()
        options.stopSequences.take(12).forEach { sq ->
            if (sq.isNotEmpty() && sq.length <= 64) stopArr.put(sq)
        }

        executor.execute {
            if (activeModelId == null) {
                onDone(Result.failure(IllegalStateException("MODEL_NOT_LOADED")))
                return@execute
            }
            val thermal = readThermalStatus()
            if (thermal >= PowerManager.THERMAL_STATUS_SEVERE) {
                setState(LlamaEngineState.PAUSED_THERMAL, "توقّف التوليد مؤقتاً بسبب ارتفاع حرارة الجهاز.")
                onDone(Result.failure(IllegalStateException("THERMAL_PRESSURE")))
                return@execute
            }
            val shouldYield = config.yieldOnTtsPlayback && isTtsActive()
            if (shouldYield && !ttsYieldApplied) {
                try {
                    LlamaNativeBridge.nativeSetThreads(1, 1)
                    ttsYieldApplied = true
                } catch (_: Throwable) {}
            } else if (!shouldYield && ttsYieldApplied) {
                try {
                    LlamaNativeBridge.nativeSetThreads(configuredThreads, configuredThreadsBatch)
                    ttsYieldApplied = false
                } catch (_: Throwable) {}
            }

            genCancelFlag.set(false)
            val startMs = System.currentTimeMillis()
            var ttftMs = -1L
            var chunks = 0
            var chars = 0
            val timeoutMs = options.timeoutMs.coerceIn(5_000L, 600_000L)
            val timedOut = AtomicBoolean(false)
            scheduleTimeoutTimer(timeoutMs) {
                timedOut.set(true)
                cancelGeneration()
            }

            lastUsedAtMs = startMs
            setState(LlamaEngineState.GENERATING, null)
            try {
                val rc = LlamaNativeBridge.nativeGenerate(
                    msgArr.toString(),
                    options.maxTokens.coerceIn(16, 4096),
                    options.temperature.coerceIn(0.0f, 2.0f),
                    options.topP.coerceIn(0.05f, 1.0f),
                    options.topK.coerceIn(0, 200),
                    options.minP.coerceIn(0.0f, 1.0f),
                    options.repeatPenalty.coerceIn(0.9f, 2.0f),
                    options.repeatLastN.coerceIn(0, 512),
                    stopArr.toString(),
                    object : LlamaNativeBridge.TokenCallback {
                        override fun onToken(piece: String): Boolean {
                            if (genCancelFlag.get()) return false
                            if (ttftMs < 0L) ttftMs = System.currentTimeMillis() - startMs
                            chunks += 1
                            chars += piece.length
                            return onToken(piece)
                        }
                    }
                )
                cancelTimeoutTimer()
                val elapsed = System.currentTimeMillis() - startMs
                lastUsedAtMs = System.currentTimeMillis()
                if (activeModelId != null && state == LlamaEngineState.GENERATING) {
                    setState(LlamaEngineState.READY, null)
                }
                scheduleIdleUnload()
                if (rc < 0) {
                    onDone(Result.failure(IllegalStateException("GENERATE_FAILED:$rc")))
                } else {
                    val finishReason = when {
                        timedOut.get() -> "timeout"
                        rc == 1 -> "cancelled"
                        rc == 2 -> "length"
                        rc == 3 -> "stop_sequence"
                        else -> "stop"
                    }
                    onDone(
                        Result.success(
                            LlamaGenerationResult(
                                statusCode = rc,
                                finishReason = finishReason,
                                elapsedMs = elapsed,
                                ttftMs = if (ttftMs < 0L) elapsed else ttftMs,
                                emittedChunks = chunks,
                                charCount = chars,
                                cancelled = (rc == 1)
                            )
                        )
                    )
                }
            } catch (t: Throwable) {
                cancelTimeoutTimer()
                if (activeModelId != null && state == LlamaEngineState.GENERATING) {
                    setState(LlamaEngineState.READY, t.message)
                }
                onDone(Result.failure(t))
            }
        }
    }

    fun onTrimMemory(level: Int) {
        // Never unload model merely because the app UI moved to the background.
        if (level == ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) return

        val isGenuinePressure =
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
                level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE
        if (!isGenuinePressure || !initialized || activeModelId == null) return

        val isCritical =
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE

        if (state == LlamaEngineState.GENERATING && !isCritical) {
            return
        }
        unloadModel(
            targetState = LlamaEngineState.PAUSED_MEMORY,
            targetMessage = "تم تحرير نموذج الذكاء المحلي مؤقتاً استجابةً لضغط الذاكرة."
        )
    }

    private fun scheduleTimeoutTimer(timeoutMs: Long, onTimeout: () -> Unit) {
        cancelTimeoutTimer()
        timeoutFuture = scheduler.schedule({
            if (state == LlamaEngineState.GENERATING) onTimeout()
        }, timeoutMs, TimeUnit.MILLISECONDS)
    }

    private fun cancelTimeoutTimer() {
        timeoutFuture?.cancel(false)
        timeoutFuture = null
    }

    private fun scheduleIdleUnload() {
        cancelIdleTimer()
        if (activeModelId == null) return
        val delayMs = config.idleUnloadMs.coerceAtLeast(30_000L)
        idleFuture = scheduler.schedule({
            val idleFor = System.currentTimeMillis() - lastUsedAtMs
            if (activeModelId != null && state == LlamaEngineState.READY && idleFor >= delayMs) {
                unloadModel()
            } else if (activeModelId != null) {
                scheduleIdleUnload()
            }
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun cancelIdleTimer() {
        idleFuture?.cancel(false)
        idleFuture = null
    }

    @Synchronized
    fun shutdown() {
        cancelIdleTimer()
        cancelTimeoutTimer()
        cancelImport()
        cancelGeneration()
        if (initialized && LlamaNativeBridge.isAvailable) {
            try { LlamaNativeBridge.nativeShutdown() } catch (_: Throwable) {}
        }
        activeModelId = null
        initialized = false
        setState(LlamaEngineState.UNINITIALIZED, null)
    }
}
