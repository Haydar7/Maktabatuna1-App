package com.maktabatuna.app.plugins

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.maktabatuna.app.ai.InstalledModelRecord
import com.maktabatuna.app.ai.LlamaChatMessage
import com.maktabatuna.app.ai.LlamaConfig
import com.maktabatuna.app.ai.LlamaGenerationOptions
import com.maktabatuna.app.ai.LlamaKvCacheType
import com.maktabatuna.app.ai.LlamaLoadMode
import com.maktabatuna.app.ai.LlamaRuntime

/**
 * Capacitor 7 bridge for Maktabatuna's Local-Only llama.cpp engine (`MaktabatunaLlama`).
 *
 * Improvements:
 * - Throttled token event streaming (~60ms window) to protect WebView bridge throughput.
 * - Eliminates duplicate full-text accumulation in `call.resolve` unless explicitly requested.
 * - Multi-turn `messages[]`, `minP`, `repeatPenalty`, `repeatLastN`, `stopSequences`, `timeoutMs`.
 * - Adds `renameModel`, `verifyModel`, and `getCapabilities`.
 */
@CapacitorPlugin(name = "MaktabatunaLlama")
class MaktabatunaLlamaPlugin : Plugin() {

    override fun load() {
        super.load()
        LlamaRuntime.init(context)
        LlamaRuntime.setStateListener { st, err ->
            val payload = JSObject()
                .put("state", st.wireValue)
                .put("error", err ?: "")
                .put("activeModelId", LlamaRuntime.getActiveModelId() ?: "")
            notifyListeners("llamaStateChanged", payload)
        }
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

    private fun readIntArg(call: PluginCall, key: String, defaultValue: Int = 0): Int {
        val v = readLongArg(call, key, defaultValue.toLong())
        return v.coerceIn(Int.MIN_VALUE.toLong(), Int.MAX_VALUE.toLong()).toInt()
    }

    private fun readDoubleArg(call: PluginCall, key: String, defaultValue: Double): Double {
        val raw = call.data.opt(key) ?: return defaultValue
        val d = when (raw) {
            is Number -> raw.toDouble()
            is String -> raw.trim().toDoubleOrNull() ?: return defaultValue
            else -> return defaultValue
        }
        return if (d.isFinite()) d else defaultValue
    }

    private fun parseSafeContentUri(raw: String?): Uri? {
        if (raw.isNullOrBlank() || raw.length > 2048) return null
        if (raw.contains('\u0000') || raw.contains('\r') || raw.contains('\n')) return null
        val uri = try { Uri.parse(raw.trim()) } catch (_: Exception) { return null }
        if (uri.scheme != "content" || uri.authority.isNullOrBlank()) return null
        val decoded = try { Uri.decode(raw) } catch (_: Exception) { raw }
        if (Regex("(^|/)\\.\\.(/|$)").containsMatchIn(decoded)) return null
        return uri
    }

    private fun recordToJs(rec: InstalledModelRecord): JSObject {
        val m = rec.metadata
        return JSObject()
            .put("id", rec.id)
            .put("displayName", rec.displayName)
            .put("fileName", rec.fileName)
            .put("sizeBytes", rec.sizeBytes)
            .put("sha256", rec.sha256)
            .put("importedAtMs", rec.importedAtMs)
            .put("isDefault", rec.isDefault)
            .put("architecture", m.architecture)
            .put("sizeLabel", m.sizeLabel)
            .put("quantizationLabel", m.quantizationLabel)
            .put("contextLength", m.contextLength)
            .put("tokenizerModel", m.tokenizerModel)
            .put("hasChatTemplate", m.hasChatTemplate)
            .put("supportsToolTemplate", m.supportsToolTemplate)
            .put("estimatedRamMbAt2k", m.estimatedRamMbAt2k)
            .put("estimatedRamMbAt4k", m.estimatedRamMbAt4k)
            .put("blockCount", m.blockCount)
            .put("headCount", m.headCount)
            .put("headCountKv", m.headCountKv)
            .put("embeddingLength", m.embeddingLength)
            .put("keyLength", m.keyLength)
            .put("valueLength", m.valueLength)
            .put("ggufVersion", m.ggufVersion)
            .put("tensorCount", m.tensorCount)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        LlamaRuntime.init(context)
        call.resolve(JSObject(LlamaRuntime.getStatusJson().toString()))
    }

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        LlamaRuntime.init(context)
        call.resolve(JSObject(LlamaRuntime.getCapabilitiesJson().toString()))
    }

    @PluginMethod
    fun listModels(call: PluginCall) {
        LlamaRuntime.init(context)
        val arr = JSArray()
        for (rec in LlamaRuntime.modelStore.listModels()) {
            arr.put(recordToJs(rec))
        }
        call.resolve(JSObject().put("models", arr))
    }

    @PluginMethod
    fun pickAndImportModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivityForResult(call, intent, "onModelPicked")
    }

    @ActivityCallback
    private fun onModelPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data?.data
        if (uri == null || uri.scheme != "content") {
            call.reject("Invalid content URI selected", "INVALID_URI")
            return
        }
        performImport(call, uri)
    }

    @PluginMethod
    fun importModelUri(call: PluginCall) {
        LlamaRuntime.init(context)
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("Only validated content:// URIs are allowed", "INVALID_URI")
        performImport(call, uri)
    }

    private fun performImport(call: PluginCall, uri: Uri) {
        LlamaRuntime.submitImport(
            uri,
            onProgress = { copied, total, stage ->
                notifyListeners(
                    "llamaImportProgress",
                    JSObject()
                        .put("copiedBytes", copied)
                        .put("totalBytes", total)
                        .put("stage", stage)
                )
            },
            onDone = { res ->
                res.onSuccess { rec ->
                    call.resolve(
                        JSObject()
                            .put("cancelled", false)
                            .put("model", recordToJs(rec))
                    )
                }.onFailure { err ->
                    val code = when {
                        err is InterruptedException -> "IMPORT_CANCELLED"
                        err.message?.startsWith("INSUFFICIENT_STORAGE") == true -> "INSUFFICIENT_STORAGE"
                        err.message?.startsWith("NOT_GGUF_MAGIC") == true -> "INVALID_GGUF"
                        else -> "IMPORT_FAILED"
                    }
                    call.reject(err.message ?: "Import failed", code)
                }
            }
        )
    }

    @PluginMethod
    fun cancelImport(call: PluginCall) {
        LlamaRuntime.cancelImport()
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setDefaultModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val id = call.getString("modelId")?.trim() ?: return call.reject("Missing modelId", "INVALID_ARGS")
        val ok = LlamaRuntime.modelStore.setDefaultModel(id)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun renameModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val id = call.getString("modelId")?.trim() ?: return call.reject("Missing modelId", "INVALID_ARGS")
        val name = call.getString("displayName")?.trim() ?: return call.reject("Missing displayName", "INVALID_ARGS")
        val ok = LlamaRuntime.modelStore.renameModel(id, name)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun verifyModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val id = call.getString("modelId")?.trim() ?: return call.reject("Missing modelId", "INVALID_ARGS")
        val fullSha = call.getBoolean("fullSha256", false) ?: false
        val res = LlamaRuntime.modelStore.verifyModelIntegrity(id, fullSha)
        call.resolve(JSObject(res.toString()))
    }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val id = call.getString("modelId")?.trim() ?: return call.reject("Missing modelId", "INVALID_ARGS")
        if (LlamaRuntime.getActiveModelId() == id) {
            LlamaRuntime.unloadModel {
                val ok = LlamaRuntime.modelStore.deleteModel(id)
                call.resolve(JSObject().put("ok", ok).put("unloadedFirst", true))
            }
            return
        }
        val ok = LlamaRuntime.modelStore.deleteModel(id)
        call.resolve(JSObject().put("ok", ok).put("unloadedFirst", false))
    }

    @PluginMethod
    fun updateConfig(call: PluginCall) {
        LlamaRuntime.init(context)
        val cur = LlamaRuntime.getConfig()
        val next = LlamaConfig(
            contextSize = readIntArg(call, "contextSize", cur.contextSize),
            batchSize = readIntArg(call, "batchSize", cur.batchSize),
            threads = readIntArg(call, "threads", cur.threads),
            kvCacheType = LlamaKvCacheType.fromWire(call.getString("kvCacheType") ?: cur.kvCacheType.wireValue),
            loadMode = LlamaLoadMode.fromWire(call.getString("loadMode") ?: cur.loadMode.wireValue),
            idleUnloadMs = readLongArg(call, "idleUnloadMs", cur.idleUnloadMs).coerceIn(30_000L, 1_800_000L),
            yieldOnTtsPlayback = call.getBoolean("yieldOnTtsPlayback", cur.yieldOnTtsPlayback) ?: cur.yieldOnTtsPlayback
        )
        LlamaRuntime.updateConfig(next)
        call.resolve(JSObject(LlamaRuntime.getStatusJson().toString()))
    }

    @PluginMethod
    fun loadModel(call: PluginCall) {
        LlamaRuntime.init(context)
        val modelId = call.getString("modelId")
        LlamaRuntime.loadModel(modelId) { res ->
            res.onSuccess { st -> call.resolve(JSObject(st.toString())) }
                .onFailure { err -> call.reject(err.message ?: "Load failed", "LOAD_FAILED") }
        }
    }

    @PluginMethod
    fun unloadModel(call: PluginCall) {
        LlamaRuntime.init(context)
        LlamaRuntime.unloadModel {
            call.resolve(JSObject(LlamaRuntime.getStatusJson().toString()))
        }
    }

    @PluginMethod
    fun clearMemory(call: PluginCall) {
        LlamaRuntime.init(context)
        LlamaRuntime.clearMemory {
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun cancelGeneration(call: PluginCall) {
        LlamaRuntime.cancelGeneration()
        call.resolve(JSObject().put("ok", true))
    }

    private fun parseMessages(call: PluginCall): List<LlamaChatMessage> {
        val rawArr = call.getArray("messages")
        if (rawArr != null && rawArr.length() > 0) {
            return buildList {
                for (i in 0 until minOf(rawArr.length(), 64)) {
                    val obj = rawArr.optJSONObject(i) ?: continue
                    val role = obj.optString("role", "").trim().lowercase()
                    val content = obj.optString("content", "")
                    if (role in setOf("system", "user", "assistant") && content.isNotBlank()) {
                        add(LlamaChatMessage(role, content))
                    }
                }
            }
        }
        val sys = call.getString("systemPrompt") ?: ""
        val usr = call.getString("userPrompt")?.trim() ?: ""
        return buildList {
            if (sys.isNotBlank()) add(LlamaChatMessage("system", sys))
            if (usr.isNotBlank()) add(LlamaChatMessage("user", usr))
        }
    }

    private fun parseStopSequences(call: PluginCall): List<String> {
        val rawArr = call.getArray("stopSequences") ?: return emptyList()
        return buildList {
            for (i in 0 until minOf(rawArr.length(), 12)) {
                val s = rawArr.optString(i, "")
                if (s.isNotEmpty() && s.length <= 64) add(s)
            }
        }
    }

    @PluginMethod
    fun generate(call: PluginCall) {
        LlamaRuntime.init(context)
        val requestId = call.getString("requestId") ?: System.currentTimeMillis().toString()
        val messages = parseMessages(call)
        if (messages.isEmpty()) {
            return call.reject("Empty prompt/messages", "INVALID_ARGS")
        }
        val options = LlamaGenerationOptions(
            maxTokens = readIntArg(call, "maxTokens", 512),
            temperature = readDoubleArg(call, "temperature", 0.3).toFloat(),
            topP = readDoubleArg(call, "topP", 0.9).toFloat(),
            topK = readIntArg(call, "topK", 40),
            minP = readDoubleArg(call, "minP", 0.05).toFloat(),
            repeatPenalty = readDoubleArg(call, "repeatPenalty", 1.1).toFloat(),
            repeatLastN = readIntArg(call, "repeatLastN", 64),
            stopSequences = parseStopSequences(call),
            timeoutMs = readLongArg(call, "timeoutMs", 180_000L)
        )
        val includeFullText = call.getBoolean("includeFullText", false) ?: false
        val fullOut = if (includeFullText) StringBuilder() else null
        val streamBuf = StringBuilder()
        var lastEmitAt = 0L
        val flushLock = Any()

        fun flushStream(force: Boolean) {
            val payloadText: String
            synchronized(flushLock) {
                if (streamBuf.isEmpty()) return
                val now = System.currentTimeMillis()
                if (!force && lastEmitAt > 0L && (now - lastEmitAt) < 60L) return
                payloadText = streamBuf.toString()
                streamBuf.setLength(0)
                lastEmitAt = now
            }
            notifyListeners(
                "llamaToken",
                JSObject()
                    .put("requestId", requestId)
                    .put("token", payloadText)
            )
        }

        LlamaRuntime.generate(
            messages = messages,
            options = options,
            onToken = { piece ->
                fullOut?.append(piece)
                synchronized(flushLock) {
                    streamBuf.append(piece)
                }
                flushStream(force = lastEmitAt == 0L)
                true
            },
            onDone = { res ->
                flushStream(force = true)
                res.onSuccess { genRes ->
                    val outObj = JSObject()
                        .put("requestId", requestId)
                        .put("cancelled", genRes.cancelled)
                        .put("finishReason", genRes.finishReason)
                        .put("elapsedMs", genRes.elapsedMs)
                        .put("ttftMs", genRes.ttftMs)
                        .put("emittedChunks", genRes.emittedChunks)
                        .put("charCount", genRes.charCount)
                    if (fullOut != null) outObj.put("text", fullOut.toString())
                    call.resolve(outObj)
                }.onFailure { err ->
                    call.reject(err.message ?: "Generation failed", "GENERATE_FAILED")
                }
            }
        )
    }
}
