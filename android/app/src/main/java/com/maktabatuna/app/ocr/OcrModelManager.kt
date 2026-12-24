package com.maktabatuna.app.ocr

import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * Centralized single-owner manager for ONNX Runtime models, SHA-256 integrity checks,
 * session reuse, lifecycle states, experimental backend switching, and idle unloading.
 *
 * Guarantees:
 * - Never creates duplicate OrtSessions for the same active model/backend.
 * - Verifies exact byte size + SHA-256 before loading any model file.
 * - Copies assets atomically (.tmp -> rename) and re-verifies integrity.
 * - Exposes explicit OcrEngineState transitions and fallback reasons.
 */
class OcrModelManager(private val context: Context) {

    data class LoadedBundle(
        val spec: OcrModelSpec,
        val detSession: OrtSession,
        val recSession: OrtSession,
        val decoder: WaraqaDecoder,
        val requestedBackend: OcrExecutionBackend,
        val actualBackend: OcrExecutionBackend,
        val fallbackReason: String?,
        val loadMs: Double
    )

    private val lock = ReentrantLock()
    private val env: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }

    @Volatile private var activeBundle: LoadedBundle? = null
    @Volatile private var cachedDefaultSpec: OcrModelSpec? = null
    @Volatile private var state: OcrEngineState = OcrEngineState.UNINITIALIZED
    @Volatile private var lastError: String? = null
    @Volatile private var lastUsedAtMs: Long = 0L

    fun currentStatus(requestedBackend: OcrExecutionBackend): OcrSessionStatus = lock.withLock {
        val b = activeBundle
        OcrSessionStatus(
            state = state,
            modelVersion = b?.spec?.modelVersion ?: cachedDefaultSpec?.modelVersion,
            requestedBackend = b?.requestedBackend ?: requestedBackend,
            actualBackend = b?.actualBackend,
            fallbackReason = b?.fallbackReason,
            loadMs = b?.loadMs ?: 0.0,
            lastError = lastError
        )
    }

    fun getState(): OcrEngineState = state

    fun markPaused() {
        lock.withLock {
            if (state == OcrEngineState.READY || state == OcrEngineState.LOADING) {
                state = OcrEngineState.PAUSED
            }
        }
    }

    fun markReadyIfLoaded() {
        lock.withLock {
            if (activeBundle != null && state == OcrEngineState.PAUSED) {
                state = OcrEngineState.READY
            }
        }
    }

    fun markUsedNow() {
        lastUsedAtMs = System.currentTimeMillis()
    }

    fun loadDefaultSpecFromAssets(): StageResult<OcrModelSpec> {
        cachedDefaultSpec?.let { return StageResult.Ok(it) }
        return lock.withLock {
            cachedDefaultSpec?.let { return StageResult.Ok(it) }
            try {
                val baseDir = "ocr/waraqa-v1"
                val manifestText = context.assets.open("$baseDir/manifest.json")
                    .bufferedReader(Charsets.UTF_8).use { it.readText() }
                val root = JSONObject(manifestText)
                val files = root.getJSONObject("files")
                fun parseFile(key: String): OcrModelFileSpec {
                    val obj = files.getJSONObject(key)
                    return OcrModelFileSpec(
                        assetPath = "$baseDir/${obj.getString("file")}",
                        expectedBytes = obj.getLong("bytes"),
                        expectedSha256 = obj.getString("sha256").lowercase()
                    )
                }
                val parsed = OcrModelSpec(
                    modelId = root.getString("modelId"),
                    modelVersion = root.getString("modelVersion"),
                    license = root.optString("license", "Apache-2.0"),
                    detector = parseFile("detector"),
                    recognizer = parseFile("recognizer"),
                    alphabet = parseFile("alphabet"),
                    lineHeight = root.optInt("lineHeight", 64),
                    maxWidth = root.optInt("maxWidth", 2048),
                    padRight = root.optInt("padRight", 16),
                    isVisualLtrOrder = root.optBoolean("isVisualLtrOrder", true)
                )
                cachedDefaultSpec = parsed
                StageResult.Ok(parsed)
            } catch (e: Exception) {
                StageResult.Err(OcrErrorCode.MODEL_LOAD_FAILED, "فشل قراءة بيان نموذج OCR: ${e.message}", e)
            }
        }
    }

    fun getManifestInfo(requestedBackend: OcrExecutionBackend): JSONObject {
        val status = currentStatus(requestedBackend)
        val obj = JSONObject()
        obj.put("state", status.state.name)
        obj.put("requestedBackend", status.requestedBackend.name)
        obj.put("actualBackend", status.actualBackend?.name ?: JSONObject.NULL)
        obj.put("fallbackReason", status.fallbackReason ?: JSONObject.NULL)
        obj.put("loadMs", status.loadMs)
        obj.put("lastError", status.lastError ?: JSONObject.NULL)
        obj.put("gate0VerifiedOnDevice", false)
        obj.put("experimentalBackends", org.json.JSONArray().put("XNNPACK").put("NNAPI"))

        val specRes = loadDefaultSpecFromAssets()
        if (specRes is StageResult.Ok) {
            val s = specRes.value
            obj.put("modelId", s.modelId)
            obj.put("modelVersion", s.modelVersion)
            obj.put("license", s.license)
            obj.put("lineHeight", s.lineHeight)
            obj.put("maxWidth", s.maxWidth)
            obj.put("isVisualLtrOrder", s.isVisualLtrOrder)
            val files = JSONObject()
            fun fileObj(f: OcrModelFileSpec) = JSONObject().apply {
                put("file", f.assetPath.substringAfterLast('/'))
                put("assetPath", f.assetPath)
                put("bytes", f.expectedBytes)
                put("sha256", f.expectedSha256)
            }
            files.put("detector", fileObj(s.detector))
            files.put("recognizer", fileObj(s.recognizer))
            files.put("alphabet", fileObj(s.alphabet))
            obj.put("files", files)
            obj.put("totalBytes", s.detector.expectedBytes + s.recognizer.expectedBytes + s.alphabet.expectedBytes)
        } else if (specRes is StageResult.Err) {
            obj.put("manifestError", specRes.message)
        }
        return obj
    }

    fun getOrLoad(config: OcrEngineConfig): StageResult<LoadedBundle> = lock.withLock {
        val spec = config.modelSpec ?: when (val res = loadDefaultSpecFromAssets()) {
            is StageResult.Ok -> res.value
            is StageResult.Err -> {
                state = OcrEngineState.ERROR_DISABLED
                lastError = res.message
                return res
            }
        }

        val existing = activeBundle
        if (existing != null &&
            existing.spec.modelVersion == spec.modelVersion &&
            existing.requestedBackend == config.requestedBackend
        ) {
            state = OcrEngineState.READY
            lastUsedAtMs = System.currentTimeMillis()
            return StageResult.Ok(existing)
        }

        // Release any previous session before creating a new one (prevents duplicate sessions / memory spike).
        releaseLocked(nextState = OcrEngineState.LOADING)
        val t0 = System.nanoTime()

        return try {
            val detFile = materializeAndVerify(spec.modelVersion, spec.detector)
            val recFile = materializeAndVerify(spec.modelVersion, spec.recognizer)
            val alphaFile = materializeAndVerify(spec.modelVersion, spec.alphabet)

            val decoder = WaraqaDecoder.fromAlphabetJson(alphaFile.readText(Charsets.UTF_8))

            val (detSess, detActual, detFallback) = createSessionWithFallback(detFile, config)
            val (recSess, recActual, recFallback) = try {
                createSessionWithFallback(recFile, config)
            } catch (t: Throwable) {
                try { detSess.close() } catch (_: Throwable) {}
                throw t
            }

            val actualBackend = if (detActual == config.requestedBackend && recActual == config.requestedBackend) {
                config.requestedBackend
            } else {
                OcrExecutionBackend.CPU
            }
            val fallbackReason = listOfNotNull(
                detFallback?.let { "det: $it" },
                recFallback?.let { "rec: $it" }
            ).joinToString(" | ").ifBlank { null }

            val loadMs = (System.nanoTime() - t0) / 1_000_000.0
            val bundle = LoadedBundle(
                spec = spec,
                detSession = detSess,
                recSession = recSess,
                decoder = decoder,
                requestedBackend = config.requestedBackend,
                actualBackend = actualBackend,
                fallbackReason = fallbackReason,
                loadMs = loadMs
            )
            activeBundle = bundle
            state = OcrEngineState.READY
            lastError = null
            lastUsedAtMs = System.currentTimeMillis()
            StageResult.Ok(bundle)
        } catch (ie: IntegrityException) {
            state = OcrEngineState.ERROR_DISABLED
            lastError = ie.message
            StageResult.Err(OcrErrorCode.MODEL_INTEGRITY_FAILED, ie.message ?: "فشل التحقق من بصمة النموذج", ie)
        } catch (t: Throwable) {
            state = OcrEngineState.ERROR_DISABLED
            lastError = "${t.javaClass.simpleName}: ${t.message}"
            StageResult.Err(OcrErrorCode.MODEL_LOAD_FAILED, "فشل تحميل جلسات ONNX: $lastError", t)
        }
    }

    fun getEnvironment(): OrtEnvironment = env

    fun releaseIfIdle(idleThresholdMs: Long): Boolean = lock.withLock {
        if (activeBundle == null) return false
        val idle = System.currentTimeMillis() - lastUsedAtMs
        if (idle >= idleThresholdMs) {
            releaseLocked(nextState = OcrEngineState.UNINITIALIZED)
            return true
        }
        false
    }

    fun releaseAll() = lock.withLock {
        releaseLocked(nextState = OcrEngineState.UNINITIALIZED)
    }

    private fun releaseLocked(nextState: OcrEngineState) {
        val prev = activeBundle
        activeBundle = null
        if (prev != null) {
            try { prev.detSession.close() } catch (_: Throwable) {}
            try { prev.recSession.close() } catch (_: Throwable) {}
        }
        state = nextState
    }

    private fun createSessionWithFallback(
        modelFile: File,
        config: OcrEngineConfig
    ): Triple<OrtSession, OcrExecutionBackend, String?> {
        val threads = config.intraOpThreads.coerceIn(1, 4)
        fun baseOpts(): OrtSession.SessionOptions = OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setIntraOpNumThreads(threads)
            setInterOpNumThreads(1)
        }

        if (config.requestedBackend == OcrExecutionBackend.XNNPACK) {
            try {
                baseOpts().use { opts ->
                    opts.addXnnpack(mapOf("intra_op_num_threads" to threads.toString()))
                    return Triple(env.createSession(modelFile.absolutePath, opts), OcrExecutionBackend.XNNPACK, null)
                }
            } catch (t: Throwable) {
                val reason = "XNNPACK unavailable (${t.javaClass.simpleName}: ${t.message}); fallback CPU"
                baseOpts().use { opts ->
                    return Triple(env.createSession(modelFile.absolutePath, opts), OcrExecutionBackend.CPU, reason)
                }
            }
        }

        if (config.requestedBackend == OcrExecutionBackend.NNAPI) {
            try {
                baseOpts().use { opts ->
                    opts.addNnapi()
                    return Triple(env.createSession(modelFile.absolutePath, opts), OcrExecutionBackend.NNAPI, null)
                }
            } catch (t: Throwable) {
                val reason = "NNAPI unavailable (${t.javaClass.simpleName}: ${t.message}); fallback CPU"
                baseOpts().use { opts ->
                    return Triple(env.createSession(modelFile.absolutePath, opts), OcrExecutionBackend.CPU, reason)
                }
            }
        }

        baseOpts().use { opts ->
            return Triple(env.createSession(modelFile.absolutePath, opts), OcrExecutionBackend.CPU, null)
        }
    }

    private class IntegrityException(msg: String) : Exception(msg)

    private fun materializeAndVerify(modelVersion: String, spec: OcrModelFileSpec): File {
        val safeVer = modelVersion.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        val dir = File(context.filesDir, "ocr_models/$safeVer").apply { mkdirs() }
        val fileName = spec.assetPath.substringAfterLast('/')
        val target = File(dir, fileName)
        val stampFile = File(dir, "$fileName.sha256")

        if (target.exists() && target.length() == spec.expectedBytes && stampFile.exists()) {
            val savedStamp = stampFile.readText(Charsets.UTF_8).trim().lowercase()
            if (savedStamp == spec.expectedSha256) {
                // Re-verify actual bytes on disk to catch silent corruption
                val actualHash = sha256File(target)
                if (actualHash == spec.expectedSha256) return target
            }
        }

        val tmp = File(dir, "$fileName.tmp")
        if (tmp.exists()) tmp.delete()
        try {
            val md = MessageDigest.getInstance("SHA-256")
            var totalBytes = 0L
            context.assets.open(spec.assetPath).use { input ->
                FileOutputStream(tmp).use { output ->
                    val buf = ByteArray(32 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        md.update(buf, 0, n)
                        output.write(buf, 0, n)
                        totalBytes += n
                    }
                    output.fd.sync()
                }
            }
            val actualHash = md.digest().joinToString("") { "%02x".format(it) }
            if (totalBytes != spec.expectedBytes) {
                throw IntegrityException("حجم النموذج $fileName غير مطابق ($totalBytes != ${spec.expectedBytes})")
            }
            if (actualHash != spec.expectedSha256) {
                throw IntegrityException("بصمة SHA-256 للنموذج $fileName غير مطابقة")
            }
            if (target.exists()) target.delete()
            if (!tmp.renameTo(target)) {
                throw IntegrityException("تعذر نقل النموذج المؤقت $fileName إلى المسار النهائي")
            }
            stampFile.writeText(actualHash, Charsets.UTF_8)
            return target
        } catch (t: Throwable) {
            tmp.delete()
            throw t
        }
    }

    private fun sha256File(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { fis ->
            val buf = ByteArray(32 * 1024)
            while (true) {
                val n = fis.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}
