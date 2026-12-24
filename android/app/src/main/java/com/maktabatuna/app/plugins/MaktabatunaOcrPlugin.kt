package com.maktabatuna.app.plugins

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.maktabatuna.app.ocr.ArabicImageOps
import com.maktabatuna.app.ocr.OcrDatabase
import com.maktabatuna.app.ocr.OcrEngineConfig
import com.maktabatuna.app.ocr.OcrExecutionBackend
import com.maktabatuna.app.ocr.OcrJobManager
import com.maktabatuna.app.ocr.OcrJobRequest
import com.maktabatuna.app.ocr.OcrPriority
import com.maktabatuna.app.ocr.OcrProcessingProfile
import com.maktabatuna.app.ocr.OcrRuntime
import com.maktabatuna.app.ocr.OcrSourceType
import com.maktabatuna.app.ocr.PageSourceFactory
import com.maktabatuna.app.ocr.PageSourceRef
import com.maktabatuna.app.ocr.SafUriPermissionHelper
import com.maktabatuna.app.ocr.StageResult
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.ArrayDeque
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/**
 * Capacitor 7 bridge for Maktabatuna's native offline Arabic OCR subsystem (Waraqa v1 INT8).
 *
 * Architecture guarantees:
 * - Lazy initialization: does NOT load ONNX Runtime models during app launch.
 * - Single owner: delegates strictly to `OcrRuntime` (no duplicate engines/queues/DBs).
 * - Zero large binary IPC: never passes whole PDFs or full-res bitmaps over JS bridge.
 *   `renderPagePreview` serves at most ONE bounded JPEG thumbnail on explicit reader request.
 * - Safe against WebView recreation: maintains a small monotonic event ring (`drainEvents`)
 *   while SQLite (`maktabatuna_ocr.db`) remains the single authoritative source of truth.
 */
@CapacitorPlugin(name = "MaktabatunaOCR")
class MaktabatunaOcrPlugin : Plugin() {

    private val bridgeExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "mkt-ocr-bridge").apply { isDaemon = true }
    }
    private val previewExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "mkt-ocr-preview").apply { isDaemon = true }
    }

    private val eventSeq = AtomicLong(0L)
    private val eventRing = ArrayDeque<JSObject>(MAX_EVENT_RING)
    private val eventLock = Any()
    @Volatile private var listenerAttached = false

    private companion object {
        const val MAX_EVENT_RING = 64
        const val MAX_PREVIEW_SIDE = 1280
        const val PREVIEW_JPEG_QUALITY = 80
        const val MAX_ENQUEUE_BATCH = 64
    }

    private fun readLongArg(call: PluginCall, key: String, defaultValue: Long = 0L): Long {
        val raw = call.data.opt(key) ?: return defaultValue
        return when (raw) {
            is Long -> raw
            is Int -> raw.toLong()
            is Number -> {
                val d = raw.toDouble()
                if (d.isFinite()) d.toLong() else defaultValue
            }
            is String -> raw.trim().toLongOrNull()
                ?: raw.trim().toDoubleOrNull()?.takeIf { it.isFinite() }?.toLong()
                ?: defaultValue
            else -> defaultValue
        }
    }

    private fun readIntArg(call: PluginCall, key: String, defaultValue: Int = 0): Int =
        readLongArg(call, key, defaultValue.toLong())
            .coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong())
            .toInt()

    private fun parseSafeContentUri(raw: String?): Uri? {
        if (raw.isNullOrBlank() || raw.length > 2048) return null
        if (raw.contains('\u0000') || raw.contains('\r') || raw.contains('\n')) return null
        val uri = try {
            Uri.parse(raw.trim())
        } catch (_: Exception) {
            return null
        }
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) return null
        val decoded = try {
            Uri.decode(raw)
        } catch (_: Exception) {
            raw
        }
        if (Regex("(^|/)\\.\\.(/|$)").containsMatchIn(decoded)) return null
        return uri
    }

    private fun parseSourceType(raw: String?): OcrSourceType =
        if (raw.equals("pdf_renderer", ignoreCase = true) || raw.equals("pdf", ignoreCase = true)) {
            OcrSourceType.PDF_RENDERER
        } else {
            OcrSourceType.SINGLE_IMAGE
        }

    private fun parsePriority(raw: Int): OcrPriority = when (raw) {
        0 -> OcrPriority.P0_ACTIVE_PAGE
        1 -> OcrPriority.P1_SEARCH
        2 -> OcrPriority.P2_USER_BOOK
        3 -> OcrPriority.P3_BACKGROUND_ALL
        else -> OcrPriority.P2_USER_BOOK
    }

    private fun parseBackend(raw: String?): OcrExecutionBackend = when (raw?.uppercase()) {
        "XNNPACK" -> OcrExecutionBackend.XNNPACK
        "NNAPI" -> OcrExecutionBackend.NNAPI
        else -> OcrExecutionBackend.CPU
    }

    @Synchronized
    private fun ensureRuntimeReady(startQueue: Boolean = false) {
        if (!OcrRuntime.isInitialized()) {
            OcrRuntime.init(context.applicationContext, OcrEngineConfig())
        }
        if (!listenerAttached) {
            OcrRuntime.jobManager.eventListener = { ev -> forwardQueueEvent(ev) }
            listenerAttached = true
        }
        if (startQueue) {
            OcrRuntime.jobManager.start()
        }
    }

    private fun forwardQueueEvent(ev: OcrJobManager.QueueEvent) {
        val seq = eventSeq.incrementAndGet()
        val payload = JSObject()
            .put("seq", seq)
            .put("dedupKey", ev.dedupKey)
            .put("bookKey", ev.bookKey)
            .put("pageNo", ev.pageNo)
            .put("status", ev.status.dbValue)
            .put("pauseReason", ev.pauseReason.dbValue)
            .put("stage", ev.stage)
            .put("stageLabel", ev.stageLabel)
            .put("errorMessage", ev.errorMessage ?: JSONObject.NULL)
            .put("ts", System.currentTimeMillis())

        val out = ev.output
        if (out != null) {
            payload
                .put("avgConfidence", out.avgConfidence.toDouble())
                .put("pageStatus", out.status.dbValue)
                .put("latencyMs", out.latencyMs)
                .put("textPreview", out.rawText.take(240))
        }

        synchronized(eventLock) {
            if (eventRing.size >= MAX_EVENT_RING) eventRing.removeFirst()
            eventRing.addLast(payload)
        }

        val eventName = when {
            out != null -> "ocrPageReady"
            ev.status.dbValue == "paused" || ev.status.dbValue == "failed" -> "ocrStateChanged"
            else -> "ocrProgress"
        }
        try {
            notifyListeners(eventName, payload)
        } catch (_: Throwable) {
            // Safe if WebView is temporarily detached
        }
    }

    private fun pageToJson(p: OcrDatabase.StoredPage): JSObject {
        val blocks = JSArray()
        for (b in p.blocks) {
            blocks.put(
                JSObject()
                    .put("order", b.blockOrder)
                    .put("rowIndex", b.rowIndex)
                    .put("regionId", b.regionId)
                    .put("regionType", b.regionType.dbValue)
                    .put("x0", b.x0.toDouble())
                    .put("y0", b.y0.toDouble())
                    .put("x1", b.x1.toDouble())
                    .put("y1", b.y1.toDouble())
                    .put("text", b.text)
                    .put("avgConfidence", b.avgConfidence.toDouble())
                    .put("minConfidence", b.minConfidence.toDouble())
            )
        }
        return JSObject()
            .put("found", true)
            .put("pageId", p.pageId)
            .put("bookKey", p.bookKey)
            .put("pageNo", p.pageNo)
            .put("pageHash", p.pageHash)
            .put("modelVersion", p.modelVersion)
            .put("profileId", p.profileId)
            .put("rawText", p.rawText)
            .put("userEditedText", p.userEditedText ?: JSONObject.NULL)
            .put("isUserEdited", p.isUserEdited)
            .put("effectiveText", p.effectiveText)
            .put("avgConfidence", p.avgConfidence.toDouble())
            .put("minConfidence", p.minConfidence.toDouble())
            .put("status", p.status.dbValue)
            .put("errorCode", p.errorCode.name)
            .put("errorMessage", p.errorMessage ?: JSONObject.NULL)
            .put("imageWidth", p.imageWidth)
            .put("imageHeight", p.imageHeight)
            .put("quality", p.qualityJson?.let { try { JSObject(it) } catch (_: Exception) { null } } ?: JSONObject.NULL)
            .put("preprocess", p.preprocessJson?.let { try { JSObject(it) } catch (_: Exception) { null } } ?: JSONObject.NULL)
            .put("latencyMs", p.latencyMs)
            .put("updatedAt", p.updatedAt)
            .put("document", p.documentJson?.let { try { JSObject(it) } catch (_: Exception) { null } } ?: JSONObject.NULL)
            .put("blocks", blocks)
    }

    private fun resolveProfile(call: PluginCall): OcrProcessingProfile {
        val base = OcrProcessingProfile.byId(call.getString("profileId"))
        val heritageMode = call.getBoolean("heritageMode", false) ?: false
        val lowConf = call.data.opt("lowConfidenceThreshold")?.let {
            val d = when (it) {
                is Number -> it.toDouble()
                is String -> it.trim().toDoubleOrNull()
                else -> null
            }
            if (d != null && d.isFinite()) d.toFloat().coerceIn(0.2f, 0.9f) else base.lowConfidenceThreshold
        } ?: base.lowConfidenceThreshold
        return base.copy(
            enableAutoInvert = call.getBoolean("enableAutoInvert", base.enableAutoInvert) ?: base.enableAutoInvert,
            enableDeskew = call.getBoolean("enableDeskew", heritageMode || base.enableDeskew) ?: base.enableDeskew,
            enableShadowRemoval = call.getBoolean("enableShadowRemoval", heritageMode || base.enableShadowRemoval) ?: base.enableShadowRemoval,
            enableLocalContrast = call.getBoolean("enableLocalContrast", base.enableLocalContrast) ?: base.enableLocalContrast,
            enableDenoise = call.getBoolean("enableDenoise", base.enableDenoise) ?: base.enableDenoise,
            enableSmallTextUpscale = call.getBoolean("enableSmallTextUpscale", base.enableSmallTextUpscale) ?: base.enableSmallTextUpscale,
            lowConfidenceThreshold = lowConf,
            isolateFigures = call.getBoolean("isolateFigures", base.isolateFigures) ?: base.isolateFigures,
            isolateTables = call.getBoolean("isolateTables", base.isolateTables) ?: base.isolateTables,
            excludeChrome = call.getBoolean("excludeChrome", base.excludeChrome) ?: base.excludeChrome,
            detectPoetry = call.getBoolean("detectPoetry", base.detectPoetry) ?: base.detectPoetry,
            detectMarginalia = call.getBoolean("detectMarginalia", base.detectMarginalia) ?: base.detectMarginalia
        )
    }

    private fun jsonObjectToJsObject(src: JSONObject): JSObject {
        return try {
            JSObject(src.toString())
        } catch (_: Exception) {
            JSObject()
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                if (!OcrRuntime.isInitialized()) {
                    call.resolve(
                        JSObject()
                            .put("initialized", false)
                            .put("engineState", "UNINITIALIZED")
                            .put("p3BackgroundEnabled", false)
                            .put("requestedBackend", "CPU")
                            .put("actualBackend", JSONObject.NULL)
                            .put("userPaused", false)
                            .put("ttsActive", false)
                            .put("thermalLabel", "غير مهيّأ")
                            .put("activeQueue", 0)
                            .put("queuedCount", 0)
                            .put("runningCount", 0)
                            .put("pausedCount", 0)
                            .put("gate0VerifiedOnDevice", false)
                            .put("lastSeq", eventSeq.get())
                    )
                    return@execute
                }
                val cfg = OcrRuntime.getConfig()
                val status = OcrRuntime.modelManager.currentStatus(cfg.requestedBackend)
                val res = OcrRuntime.resourceCoordinator.currentSnapshot()
                val queue = runBlocking { OcrRuntime.jobManager.getQueueSummary() }
                call.resolve(
                    JSObject()
                        .put("initialized", true)
                        .put("engineState", status.state.name)
                        .put("modelVersion", status.modelVersion ?: JSONObject.NULL)
                        .put("requestedBackend", status.requestedBackend.name)
                        .put("actualBackend", status.actualBackend?.name ?: JSONObject.NULL)
                        .put("fallbackReason", status.fallbackReason ?: JSONObject.NULL)
                        .put("lastError", status.lastError ?: JSONObject.NULL)
                        .put("loadMs", status.loadMs)
                        .put("p3BackgroundEnabled", cfg.p3BackgroundEnabled)
                        .put("intraOpThreads", cfg.intraOpThreads)
                        .put("idleUnloadMs", cfg.idleUnloadMs)
                        .put("userPaused", res.userPaused)
                        .put("ttsActive", res.ttsActive)
                        .put("lowMemory", res.lowMemory)
                        .put("availMemMb", res.availMemMb)
                        .put("thermalStatus", res.thermalStatus)
                        .put("thermalLabel", res.thermalLabel)
                        .put("pauseReason", res.decision.pauseReason.dbValue)
                        .put("canRun", res.decision.canRun)
                        .put("activeQueue", queue.activeCount)
                        .put("queuedCount", queue.queuedCount)
                        .put("runningCount", queue.runningCount)
                        .put("pausedCount", queue.pausedCount)
                        .put("runningBookKey", queue.runningBookKey ?: JSONObject.NULL)
                        .put("runningPageNo", queue.runningPageNo)
                        .put("gate0VerifiedOnDevice", false)
                        .put("lastSeq", eventSeq.get())
                )
            } catch (e: Exception) {
                call.reject("فشل قراءة حالة OCR: ${e.message}", "STATUS_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getModelInfo(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val info = OcrRuntime.modelManager.getManifestInfo(OcrRuntime.getConfig().requestedBackend)
                call.resolve(jsonObjectToJsObject(info))
            } catch (e: Exception) {
                call.reject("فشل قراءة بيانات النموذج: ${e.message}", "MODEL_INFO_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun updateConfig(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val prev = OcrRuntime.getConfig()
                val next = prev.copy(
                    requestedBackend = if (call.data.has("requestedBackend")) parseBackend(call.getString("requestedBackend")) else prev.requestedBackend,
                    intraOpThreads = if (call.data.has("intraOpThreads")) readIntArg(call, "intraOpThreads", prev.intraOpThreads).coerceIn(1, 4) else prev.intraOpThreads,
                    idleUnloadMs = if (call.data.has("idleUnloadMs")) readLongArg(call, "idleUnloadMs", prev.idleUnloadMs).coerceIn(15_000L, 600_000L) else prev.idleUnloadMs,
                    p3BackgroundEnabled = if (call.data.has("p3BackgroundEnabled")) call.getBoolean("p3BackgroundEnabled", false) ?: false else prev.p3BackgroundEnabled,
                    ttsBatchYieldMs = if (call.data.has("ttsBatchYieldMs")) readLongArg(call, "ttsBatchYieldMs", prev.ttsBatchYieldMs).coerceIn(0L, 1_000L) else prev.ttsBatchYieldMs,
                    thermalModerateYieldMs = if (call.data.has("thermalModerateYieldMs")) readLongArg(call, "thermalModerateYieldMs", prev.thermalModerateYieldMs).coerceIn(0L, 1_500L) else prev.thermalModerateYieldMs
                )
                OcrRuntime.updateConfig(next)
                call.resolve(
                    JSObject()
                        .put("ok", true)
                        .put("requestedBackend", next.requestedBackend.name)
                        .put("intraOpThreads", next.intraOpThreads)
                        .put("p3BackgroundEnabled", next.p3BackgroundEnabled)
                        .put("idleUnloadMs", next.idleUnloadMs)
                )
            } catch (e: Exception) {
                call.reject("فشل تحديث إعدادات OCR: ${e.message}", "CONFIG_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun inspectSource(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("رابط SAF غير صالح", "INVALID_URI")
        if (bookKey.isEmpty()) return call.reject("معرّف الكتاب مفقود", "INVALID_BOOK_KEY")
        val sourceType = parseSourceType(call.getString("sourceType"))

        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val granted = SafUriPermissionHelper.hasReadPermission(context, uri)
                val exists = SafUriPermissionHelper.checkExists(context, uri)
                if (!granted && !exists) {
                    call.resolve(
                        JSObject()
                            .put("bookKey", bookKey)
                            .put("exists", false)
                            .put("permissionGranted", false)
                            .put("status", "permission_lost")
                    )
                    return@execute
                }
                val ref = PageSourceRef(bookKey = bookKey, sourceUri = uri, sourceType = sourceType)
                PageSourceFactory.open(context, ref).use { src ->
                    val valRes = src.validate()
                    if (valRes is StageResult.Err) {
                        call.resolve(
                            JSObject()
                                .put("bookKey", bookKey)
                                .put("exists", exists)
                                .put("permissionGranted", granted)
                                .put("status", valRes.code.name)
                                .put("message", valRes.message)
                        )
                        return@execute
                    }
                    val (size, fp) = (valRes as StageResult.Ok).value
                    val countRes = src.pageCount()
                    val pageCount = if (countRes is StageResult.Ok) countRes.value else 0
                    val prevSrc = OcrRuntime.database.getSource(bookKey)
                    val changed = prevSrc != null && prevSrc.contentFingerprint != null && prevSrc.contentFingerprint != fp
                    OcrRuntime.database.upsertSource(
                        ref = ref,
                        sizeBytes = size,
                        fingerprint = fp,
                        pageCount = pageCount,
                        status = if (changed) "changed" else "active"
                    )
                    val processed = OcrRuntime.database.getProcessedPageNumbers(bookKey)
                    val arr = JSArray()
                    for (p in processed) arr.put(p)
                    call.resolve(
                        JSObject()
                            .put("bookKey", bookKey)
                            .put("exists", true)
                            .put("permissionGranted", granted)
                            .put("sourceType", sourceType.dbValue)
                            .put("sizeBytes", size)
                            .put("fingerprint", fp)
                            .put("pageCount", pageCount)
                            .put("processedPages", arr)
                            .put("processedCount", processed.size)
                            .put("sourceChanged", changed)
                            .put("status", if (changed) "source_changed" else "active")
                    )
                }
            } catch (e: Exception) {
                call.reject("فشل فحص مصدر الكتاب: ${e.message}", "INSPECT_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun enqueuePages(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("رابط SAF غير صالح", "INVALID_URI")
        if (bookKey.isEmpty()) return call.reject("معرّف الكتاب مفقود", "INVALID_BOOK_KEY")

        val sourceType = parseSourceType(call.getString("sourceType"))
        val priority = parsePriority(readIntArg(call, "priority", 2))
        val profile = resolveProfile(call)
        val subscriberId = call.getString("subscriberId")?.ifBlank { "default" } ?: "default"
        val forceReprocess = call.getBoolean("forceReprocess", false) ?: false

        val pagesArr = call.getArray("pageNos") ?: JSArray()
        val pageNos = ArrayList<Int>(minOf(pagesArr.length(), MAX_ENQUEUE_BATCH))
        for (i in 0 until minOf(pagesArr.length(), MAX_ENQUEUE_BATCH)) {
            val n = pagesArr.optInt(i, -1)
            if (n >= 1) pageNos.add(n)
        }
        if (pageNos.isEmpty()) pageNos.add(1)

        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = true)
                val storedSrc = OcrRuntime.database.getSource(bookKey)
                val ref = PageSourceRef(
                    bookKey = bookKey,
                    sourceUri = uri,
                    sourceType = sourceType,
                    expectedSizeBytes = storedSrc?.sizeBytes ?: -1L,
                    expectedFingerprint = storedSrc?.contentFingerprint
                )
                val keys = JSArray()
                runBlocking {
                    for (pno in pageNos) {
                        val key = OcrRuntime.jobManager.enqueue(
                            OcrJobRequest(
                                sourceRef = ref,
                                pageNo = pno,
                                pageHash = "src:${ref.expectedSizeBytes}:${ref.expectedFingerprint ?: "none"}:p$pno",
                                priority = priority,
                                profile = profile,
                                subscriberId = subscriberId
                            ),
                            forceReprocess = forceReprocess
                        )
                        if (key != null) keys.put(key)
                    }
                }
                call.resolve(JSObject().put("enqueued", keys.length()).put("dedupKeys", keys))
            } catch (e: Exception) {
                call.reject("فشل إضافة صفحات OCR إلى الطابور: ${e.message}", "ENQUEUE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun unsubscribe(call: PluginCall) {
        val subscriberId = call.getString("subscriberId")?.trim().orEmpty()
        val dedupKey = call.getString("dedupKey")?.trim()
        if (subscriberId.isEmpty()) return call.resolve(JSObject().put("removed", 0))

        bridgeExecutor.execute {
            try {
                if (!OcrRuntime.isInitialized()) {
                    call.resolve(JSObject().put("removed", 0))
                    return@execute
                }
                val removed = runBlocking {
                    if (!dedupKey.isNullOrEmpty()) {
                        OcrRuntime.jobManager.unsubscribe(dedupKey, subscriberId)
                        1
                    } else {
                        OcrRuntime.jobManager.cancelSubscriber(subscriberId)
                    }
                }
                call.resolve(JSObject().put("removed", removed))
            } catch (e: Exception) {
                call.reject("فشل إلغاء اشتراك البحث: ${e.message}", "UNSUBSCRIBE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getPageResult(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        val pageNo = readIntArg(call, "pageNo", 1)
        if (bookKey.isEmpty() || pageNo < 1) {
            return call.resolve(JSObject().put("found", false))
        }
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val page = OcrRuntime.database.getActivePage(bookKey, pageNo)
                if (page == null) {
                    call.resolve(JSObject().put("found", false))
                } else {
                    call.resolve(pageToJson(page))
                }
            } catch (e: Exception) {
                call.reject("فشل قراءة نتيجة الصفحة: ${e.message}", "READ_PAGE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getBookSummary(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        if (bookKey.isEmpty()) return call.resolve(JSObject().put("found", false))
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val src = OcrRuntime.database.getSource(bookKey)
                val pages = OcrRuntime.database.getActivePagesForBook(bookKey, includeBlocks = false)
                val pageNos = JSArray()
                var lowCount = 0
                var editedCount = 0
                for (p in pages) {
                    pageNos.put(p.pageNo)
                    if (p.status.dbValue == "low_confidence") lowCount++
                    if (p.isUserEdited) editedCount++
                }
                call.resolve(
                    JSObject()
                        .put("found", src != null || pages.isNotEmpty())
                        .put("bookKey", bookKey)
                        .put("pageCount", src?.pageCount ?: pages.size)
                        .put("processedCount", pages.size)
                        .put("lowConfidenceCount", lowCount)
                        .put("userEditedCount", editedCount)
                        .put("sourceStatus", src?.status ?: "unknown")
                        .put("processedPages", pageNos)
                )
            } catch (e: Exception) {
                call.reject("فشل قراءة ملخص الكتاب: ${e.message}", "SUMMARY_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun search(call: PluginCall) {
        val query = call.getString("query")?.trim().orEmpty()
        val bookKey = call.getString("bookKey")?.trim()?.ifEmpty { null }
        val zone = call.getString("zone")?.trim().orEmpty().ifEmpty { "all" }
        val limit = readIntArg(call, "limit", 60).coerceIn(1, 200)
        if (query.length < 2) {
            return call.resolve(JSObject().put("hits", JSArray()).put("fts5Available", false))
        }
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val hits = OcrRuntime.database.searchFts(query, bookKey, zone, limit)
                val arr = JSArray()
                for (h in hits) {
                    arr.put(
                        JSObject()
                            .put("pageId", h.pageId)
                            .put("bookKey", h.bookKey)
                            .put("pageNo", h.pageNo)
                            .put("snippet", h.snippet)
                            .put("matchedZone", h.matchedZone)
                            .put("avgConfidence", h.avgConfidence.toDouble())
                            .put("isLowConfidence", h.isLowConfidence)
                            .put("isUserEdited", h.isUserEdited)
                            .put("status", h.status.dbValue)
                            .put("score", h.score)
                    )
                }
                call.resolve(
                    JSObject()
                        .put("hits", arr)
                        .put("fts5Available", OcrRuntime.database.isFts5Available())
                        .put("tokenizer", OcrRuntime.database.getFts5Tokenizer())
                )
            } catch (e: Exception) {
                call.reject("فشل البحث في نتائج OCR: ${e.message}", "SEARCH_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun saveUserEdit(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        val pageNo = readIntArg(call, "pageNo", 1)
        val editedText = call.getString("editedText")
        if (bookKey.isEmpty() || pageNo < 1) {
            return call.reject("بيانات الصفحة غير صالحة", "INVALID_ARGS")
        }
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val ok = OcrRuntime.database.saveUserEdit(bookKey, pageNo, editedText)
                call.resolve(JSObject().put("ok", ok))
            } catch (e: Exception) {
                call.reject("فشل حفظ التعديل اليدوي: ${e.message}", "SAVE_EDIT_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        bridgeExecutor.execute {
            if (OcrRuntime.isInitialized()) OcrRuntime.jobManager.pauseAllByUser()
            call.resolve(JSObject().put("paused", true))
        }
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        bridgeExecutor.execute {
            ensureRuntimeReady(startQueue = true)
            OcrRuntime.jobManager.resumeFromUserPause()
            call.resolve(JSObject().put("paused", false))
        }
    }

    @PluginMethod
    fun cancelBook(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        if (bookKey.isEmpty()) return call.resolve(JSObject().put("cancelled", 0))
        bridgeExecutor.execute {
            val n = if (OcrRuntime.isInitialized()) {
                runBlocking { OcrRuntime.jobManager.cancelBook(bookKey) }
            } else 0
            call.resolve(JSObject().put("cancelled", n))
        }
    }

    @PluginMethod
    fun reprocessPages(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("رابط SAF غير صالح", "INVALID_URI")
        if (bookKey.isEmpty()) return call.reject("معرّف الكتاب مفقود", "INVALID_BOOK_KEY")
        val sourceType = parseSourceType(call.getString("sourceType"))
        val profile = resolveProfile(call)
        val priority = parsePriority(readIntArg(call, "priority", 2))
        val subscriberId = call.getString("subscriberId")?.ifBlank { "reprocess" } ?: "reprocess"

        val pagesArr = call.getArray("pageNos") ?: JSArray()
        val pageNos = ArrayList<Int>()
        for (i in 0 until minOf(pagesArr.length(), MAX_ENQUEUE_BATCH)) {
            val n = pagesArr.optInt(i, -1)
            if (n >= 1) pageNos.add(n)
        }
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = true)
                val targetPages = if (pageNos.isNotEmpty()) pageNos else OcrRuntime.database.getProcessedPageNumbers(bookKey).ifEmpty { listOf(1) }
                val ref = PageSourceRef(bookKey = bookKey, sourceUri = uri, sourceType = sourceType)
                val keys = runBlocking {
                    OcrRuntime.jobManager.reprocessPages(ref, targetPages, profile, priority, subscriberId)
                }
                val out = JSArray()
                keys.forEach { out.put(it) }
                call.resolve(JSObject().put("enqueued", keys.size).put("dedupKeys", out))
            } catch (e: Exception) {
                call.reject("فشل إعادة معالجة الصفحات: ${e.message}", "REPROCESS_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun exportBook(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        if (bookKey.isEmpty()) return call.reject("معرّف الكتاب مفقود", "INVALID_BOOK_KEY")
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val json = OcrRuntime.database.exportBook(bookKey)
                call.resolve(jsonObjectToJsObject(json))
            } catch (e: Exception) {
                call.reject("فشل تصدير نص OCR: ${e.message}", "EXPORT_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getStorageStats(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val s = OcrRuntime.database.getStorageStats()
                call.resolve(
                    JSObject()
                        .put("dbName", OcrDatabase.DB_NAME)
                        .put("dbBytes", s.dbBytes)
                        .put("processedPages", s.processedPages)
                        .put("lowConfidencePages", s.lowConfidencePages)
                        .put("userEditedPages", s.userEditedPages)
                        .put("sourceCount", s.sourceCount)
                        .put("queuedJobs", s.queuedJobs)
                        .put("runningJobs", s.runningJobs)
                        .put("pausedJobs", s.pausedJobs)
                        .put("failedJobs", s.failedJobs)
                        .put("fts5Available", s.fts5Available)
                        .put("fts5Tokenizer", s.fts5Tokenizer)
                )
            } catch (e: Exception) {
                call.reject("فشل قراءة إحصاءات التخزين: ${e.message}", "STATS_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun clearBookResults(call: PluginCall) {
        val bookKey = call.getString("bookKey")?.trim().orEmpty()
        if (bookKey.isEmpty()) return call.resolve(JSObject().put("deleted", 0))
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                runBlocking { OcrRuntime.jobManager.cancelBook(bookKey) }
                val deleted = OcrRuntime.database.deleteBookResults(bookKey)
                call.resolve(JSObject().put("deleted", deleted))
            } catch (e: Exception) {
                call.reject("فشل حذف نتائج OCR للكتاب: ${e.message}", "CLEAR_BOOK_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun clearAllResults(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val deleted = OcrRuntime.database.clearAllResults()
                call.resolve(JSObject().put("deleted", deleted))
            } catch (e: Exception) {
                call.reject("فشل حذف نتائج OCR: ${e.message}", "CLEAR_ALL_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun retryFailedJobs(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = true)
                val count = runBlocking { OcrRuntime.jobManager.retryFailedJobs() }
                call.resolve(JSObject().put("requeued", count))
            } catch (e: Exception) {
                call.reject("فشل إعادة محاولة المهام الفاشلة: ${e.message}", "RETRY_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun cancelLowPriority(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val removed = runBlocking { OcrRuntime.jobManager.cancelLowPriority() }
                call.resolve(JSObject().put("cancelled", removed))
            } catch (e: Exception) {
                call.reject("فشل إيقاف المهام منخفضة الأولوية: ${e.message}", "CANCEL_LOW_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun getDiagnostics(call: PluginCall) {
        bridgeExecutor.execute {
            try {
                ensureRuntimeReady(startQueue = false)
                val cfg = OcrRuntime.getConfig()
                val status = OcrRuntime.modelManager.currentStatus(cfg.requestedBackend)
                val res = OcrRuntime.resourceCoordinator.currentSnapshot()
                val stats = OcrRuntime.database.getStorageStats()
                val errs = OcrRuntime.database.getRecentJobErrors(20)
                val errArr = JSArray()
                for (r in errs) {
                    errArr.put(
                        JSObject()
                            .put("bookKey", r.bookKey)
                            .put("pageNo", r.pageNo)
                            .put("status", r.status.dbValue)
                            .put("errorCode", r.errorCode.name)
                            .put("errorMessage", r.errorMessage ?: JSONObject.NULL)
                            .put("attempts", r.attemptCount)
                            .put("updatedAt", r.updatedAt)
                    )
                }
                call.resolve(
                    JSObject()
                        .put("dbName", OcrDatabase.DB_NAME)
                        .put("dbVersion", OcrDatabase.DB_VERSION)
                        .put("engineState", status.state.name)
                        .put("requestedBackend", status.requestedBackend.name)
                        .put("actualBackend", status.actualBackend?.name ?: JSONObject.NULL)
                        .put("fallbackReason", status.fallbackReason ?: JSONObject.NULL)
                        .put("lastError", status.lastError ?: JSONObject.NULL)
                        .put("thermalLabel", res.thermalLabel)
                        .put("availMemMb", res.availMemMb)
                        .put("lowMemory", res.lowMemory)
                        .put("ttsActive", res.ttsActive)
                        .put("fts5Available", stats.fts5Available)
                        .put("fts5Tokenizer", stats.fts5Tokenizer)
                        .put("failedCount", stats.failedJobs)
                        .put("errors", errArr)
                )
            } catch (e: Exception) {
                call.reject("فشل قراءة سجل التشخيص: ${e.message}", "DIAGNOSTICS_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun drainEvents(call: PluginCall) {
        val sinceSeq = readLongArg(call, "sinceSeq", 0L)
        val out = JSArray()
        synchronized(eventLock) {
            for (ev in eventRing) {
                if (ev.optLong("seq", 0L) > sinceSeq) out.put(ev)
            }
        }
        call.resolve(JSObject().put("events", out).put("lastSeq", eventSeq.get()))
    }

    /**
     * Renders at most ONE bounded JPEG preview of a single scanned PDF page or image
     * strictly on explicit reader demand (never sends raw PDF bytes or huge bitmaps across IPC).
     */
    @PluginMethod
    fun renderPagePreview(call: PluginCall) {
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("رابط SAF غير صالح", "INVALID_URI")
        val sourceType = parseSourceType(call.getString("sourceType"))
        val pageNo = readIntArg(call, "pageNo", 1).coerceAtLeast(1)
        val maxSide = readIntArg(call, "maxSide", 1024).coerceIn(320, MAX_PREVIEW_SIDE)

        previewExecutor.execute {
            var bmp: Bitmap? = null
            try {
                val decoded: Bitmap? = if (sourceType == OcrSourceType.SINGLE_IMAGE) {
                    ArabicImageOps.decodeSafBitmap(context.contentResolver, uri, maxSide)
                } else {
                    context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                        PdfRenderer(pfd).use { renderer ->
                            val idx = pageNo - 1
                            if (idx < 0 || idx >= renderer.pageCount) null
                            else renderer.openPage(idx).use { page ->
                                val rawW = page.width.coerceAtLeast(1)
                                val rawH = page.height.coerceAtLeast(1)
                                val scale = (maxSide.toFloat() / maxOf(rawW, rawH).toFloat()).coerceIn(0.4f, 2.5f)
                                val dstW = (rawW * scale).toInt().coerceIn(64, maxSide)
                                val dstH = (rawH * scale).toInt().coerceIn(64, maxSide)
                                Bitmap.createBitmap(dstW, dstH, Bitmap.Config.ARGB_8888).also {
                                    it.eraseColor(Color.WHITE)
                                    page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                }
                            }
                        }
                    }
                }
                bmp = decoded ?: return@execute call.reject("تعذر تصيير معاينة الصفحة", "PREVIEW_FAILED")
                val baos = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.JPEG, PREVIEW_JPEG_QUALITY, baos)
                val bytes = baos.toByteArray()
                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                call.resolve(
                    JSObject()
                        .put("pageNo", pageNo)
                        .put("width", bmp.width)
                        .put("height", bmp.height)
                        .put("mimeType", "image/jpeg")
                        .put("dataUrl", "data:image/jpeg;base64,$b64")
                        .put("byteLength", bytes.size)
                )
            } catch (se: SecurityException) {
                call.reject("فقدت صلاحية الوصول لملف المصدر", "PERMISSION_DENIED", se)
            } catch (oom: OutOfMemoryError) {
                call.reject("نفدت الذاكرة أثناء تصيير المعاينة", "OUT_OF_MEMORY")
            } catch (e: Exception) {
                call.reject("فشل تصيير معاينة الصفحة: ${e.message}", "PREVIEW_FAILED", e)
            } finally {
                bmp?.recycle()
            }
        }
    }

    override fun handleOnDestroy() {
        if (OcrRuntime.isInitialized() && listenerAttached) {
            OcrRuntime.jobManager.eventListener = null
            listenerAttached = false
        }
        bridgeExecutor.shutdownNow()
        previewExecutor.shutdownNow()
        super.handleOnDestroy()
    }
}
