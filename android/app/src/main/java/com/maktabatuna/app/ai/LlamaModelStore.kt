package com.maktabatuna.app.ai

import android.content.Context
import android.net.Uri
import android.os.StatFs
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Unified internal model store for user-imported GGUF models.
 *
 * Guarantees:
 * - Never stores model weights inside IndexedDB.
 * - Never modifies or deletes the user's original SAF file.
 * - Copies safely via streaming into `filesDir/ai_models/<id>.gguf.part`, verifies
 *   exact byte count + SHA-256 + GGUF header, then atomically renames.
 * - Checks free storage (`StatFs`) with a 512 MiB safety reserve before copying.
 * - Deduplicates identical models by `(sizeBytes, headerSha256)` or full `sha256`.
 * - Persists metadata ONLY inside `filesDir/ai_models/registry.json` (atomic replace).
 */
class LlamaModelStore(context: Context) {

    private val appContext = context.applicationContext
    private val modelsDir = File(appContext.filesDir, "ai_models").apply { mkdirs() }
    private val registryFile = File(modelsDir, "registry.json")
    private val lock = Any()

    companion object {
        private const val SAFETY_FREE_BYTES = 512L * 1024L * 1024L // 512 MiB reserve
        private const val HEADER_HASH_BYTES = 1024 * 1024 // First 1 MiB quick fingerprint
        private const val COPY_BUF_BYTES = 256 * 1024
    }

    fun getModelsDir(): File = modelsDir

    fun getFreeSpaceBytes(): Long {
        return try {
            val st = StatFs(modelsDir.absolutePath)
            st.availableBytes
        } catch (_: Throwable) {
            0L
        }
    }

    fun listModels(): List<InstalledModelRecord> = synchronized(lock) {
        readRegistryLocked().filter { File(it.internalPath).exists() }
    }

    fun getModel(id: String): InstalledModelRecord? = synchronized(lock) {
        readRegistryLocked().firstOrNull { it.id == id && File(it.internalPath).exists() }
    }

    fun getDefaultModel(): InstalledModelRecord? = synchronized(lock) {
        val list = readRegistryLocked().filter { File(it.internalPath).exists() }
        list.firstOrNull { it.isDefault } ?: list.firstOrNull()
    }

    fun setDefaultModel(id: String): Boolean = synchronized(lock) {
        val list = readRegistryLocked()
        if (list.none { it.id == id && File(it.internalPath).exists() }) return false
        val updated = list.map { it.copy(isDefault = (it.id == id)) }
        writeRegistryLocked(updated)
        true
    }

    /**
     * Deletes ONLY the app-private internal copy — never touches the user's original SAF file.
     */
    fun deleteModel(id: String): Boolean = synchronized(lock) {
        val list = readRegistryLocked()
        val target = list.firstOrNull { it.id == id } ?: return false
        val f = File(target.internalPath)
        // Strict path confinement check inside filesDir/ai_models/
        if (f.canonicalPath.startsWith(modelsDir.canonicalPath + File.separator)) {
            if (f.exists()) f.delete()
        }
        val remaining = list.filterNot { it.id == id }
        val normalized = if (remaining.isNotEmpty() && remaining.none { it.isDefault }) {
            remaining.mapIndexed { idx, rec -> if (idx == 0) rec.copy(isDefault = true) else rec }
        } else {
            remaining
        }
        writeRegistryLocked(normalized)
        true
    }

    fun renameModel(id: String, newDisplayName: String): Boolean = synchronized(lock) {
        val cleaned = newDisplayName.replace(Regex("[\\x00-\\x1f\\x7f]"), " ").trim().take(120)
        if (cleaned.isEmpty()) return false
        val list = readRegistryLocked()
        if (list.none { it.id == id && File(it.internalPath).exists() }) return false
        val updated = list.map { if (it.id == id) it.copy(displayName = cleaned) else it }
        writeRegistryLocked(updated)
        true
    }

    fun verifyModelIntegrity(id: String, verifyFullSha256: Boolean = false): JSONObject {
        val rec = getModel(id) ?: return JSONObject().put("ok", false).put("reason", "MODEL_NOT_FOUND")
        val f = File(rec.internalPath)
        if (!f.exists() || !f.isFile) {
            return JSONObject().put("ok", false).put("reason", "FILE_MISSING")
        }
        if (rec.sizeBytes > 0L && f.length() != rec.sizeBytes) {
            return JSONObject().put("ok", false).put("reason", "SIZE_MISMATCH")
                .put("expectedBytes", rec.sizeBytes).put("actualBytes", f.length())
        }
        return try {
            val meta = GgufMetadataReader.readFromFile(f)
            val shaOk = if (verifyFullSha256 && rec.sha256.isNotBlank()) {
                val md = MessageDigest.getInstance("SHA-256")
                val buf = ByteArray(COPY_BUF_BYTES)
                FileInputStream(f).use { input ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        md.update(buf, 0, n)
                    }
                }
                md.digest().joinToString("") { "%02x".format(it) } == rec.sha256
            } else {
                true
            }
            JSONObject()
                .put("ok", meta.magicValid && shaOk)
                .put("sizeBytes", f.length())
                .put("ggufVersion", meta.ggufVersion)
                .put("architecture", meta.architecture)
                .put("sha256Verified", verifyFullSha256)
                .put("sha256Match", shaOk)
                .put("reason", if (shaOk) "OK" else "SHA256_MISMATCH")
        } catch (t: Throwable) {
            JSONObject().put("ok", false).put("reason", t.message ?: "VERIFY_FAILED")
        }
    }

    fun importFromSafUri(
        uri: Uri,
        cancelFlag: AtomicBoolean,
        onProgress: (copiedBytes: Long, totalBytes: Long, stage: String) -> Unit
    ): InstalledModelRecord {
        val resolver = appContext.contentResolver
        val (displayName, queriedSize) = queryDisplayNameAndSize(uri)
        val safeName = sanitizeDisplayName(displayName)

        // 1. Validate GGUF header directly from SAF stream before copying gigabytes
        onProgress(0L, queriedSize, "validating")
        val preMeta = resolver.openInputStream(uri)?.use { stream ->
            GgufMetadataReader.readFromStream(stream, queriedSize)
        } ?: throw IllegalStateException("OPEN_FAILED: تعذر فتح الملف المختار عبر ContentResolver")

        // 2. Quick partial-hash fingerprint to avoid copying duplicate multi-GB files
        val headerSha = resolver.openInputStream(uri)?.use { stream ->
            sha256FirstBytes(stream, HEADER_HASH_BYTES)
        } ?: ""

        if (queriedSize > 0L) {
            synchronized(lock) {
                val dup = readRegistryLocked().firstOrNull {
                    it.sizeBytes == queriedSize &&
                        it.headerSha256.isNotEmpty() &&
                        it.headerSha256 == headerSha &&
                        File(it.internalPath).exists()
                }
                if (dup != null) {
                    onProgress(dup.sizeBytes, dup.sizeBytes, "duplicate")
                    return dup
                }
            }
        }

        // 3. Free space safety check
        val freeBytes = getFreeSpaceBytes()
        if (queriedSize > 0L && freeBytes < queriedSize + SAFETY_FREE_BYTES) {
            val needMb = (queriedSize + SAFETY_FREE_BYTES) / (1024L * 1024L)
            val haveMb = freeBytes / (1024L * 1024L)
            throw IllegalStateException("INSUFFICIENT_STORAGE: المساحة المتاحة ($haveMb MB) غير كافية؛ المطلوب نحو $needMb MB مع هامش أمان.")
        }

        // 4. Streaming copy into .part file with SHA-256 verification
        val modelId = "mdl_" + UUID.randomUUID().toString().replace("-", "").take(12)
        val partFile = File(modelsDir, "$modelId.gguf.part")
        val finalFile = File(modelsDir, "$modelId.gguf")
        val digest = MessageDigest.getInstance("SHA-256")
        var totalCopied = 0L

        try {
            onProgress(0L, queriedSize, "copying")
            val buf = ByteArray(COPY_BUF_BYTES)
            var lastEmitAt = 0L
            var nextSpaceCheckAt = 16L * 1024L * 1024L
            resolver.openInputStream(uri)?.use { input ->
                FileOutputStream(partFile).use { output ->
                    while (true) {
                        if (cancelFlag.get()) {
                            throw InterruptedException("IMPORT_CANCELLED")
                        }
                        val n = input.read(buf)
                        if (n < 0) break
                        if (n == 0) continue
                        output.write(buf, 0, n)
                        digest.update(buf, 0, n)
                        totalCopied += n
                        if (totalCopied >= nextSpaceCheckAt) {
                            nextSpaceCheckAt = totalCopied + 16L * 1024L * 1024L
                            if (getFreeSpaceBytes() < SAFETY_FREE_BYTES) {
                                throw IllegalStateException("INSUFFICIENT_STORAGE: انخفضت المساحة المتاحة عن هامش الأمان (512 MB) أثناء النسخ.")
                            }
                        }
                        val now = System.currentTimeMillis()
                        if (now - lastEmitAt >= 200L) {
                            lastEmitAt = now
                            onProgress(totalCopied, maxOf(queriedSize, totalCopied), "copying")
                        }
                    }
                    output.fd.sync()
                }
            } ?: throw IllegalStateException("OPEN_FAILED: تعذر قراءة الملف أثناء النسخ")

            if (queriedSize > 0L && totalCopied != queriedSize) {
                throw IllegalStateException("INCOMPLETE_COPY: اكتمل نسخ $totalCopied من أصل $queriedSize بايت")
            }

            // 5. Re-verify GGUF header on the internal copy before atomic rename
            onProgress(totalCopied, totalCopied, "verifying")
            val verifiedMeta = GgufMetadataReader.readFromFile(partFile)
            val fullSha = digest.digest().joinToString("") { "%02x".format(it) }

            // Check exact SHA-256 deduplication in case provider didn't supply size upfront
            synchronized(lock) {
                val exactDup = readRegistryLocked().firstOrNull {
                    it.sha256 == fullSha && File(it.internalPath).exists()
                }
                if (exactDup != null) {
                    partFile.delete()
                    onProgress(exactDup.sizeBytes, exactDup.sizeBytes, "duplicate")
                    return exactDup
                }
            }

            if (!partFile.renameTo(finalFile)) {
                throw IllegalStateException("RENAME_FAILED: تعذر اعتماد نسخة النموذج الداخلية")
            }

            val record = InstalledModelRecord(
                id = modelId,
                displayName = verifiedMeta.name.ifBlank { safeName },
                fileName = safeName,
                internalPath = finalFile.absolutePath,
                sourceUri = uri.toString(),
                sizeBytes = totalCopied,
                sha256 = fullSha,
                headerSha256 = headerSha,
                importedAtMs = System.currentTimeMillis(),
                metadata = verifiedMeta.copy(fileSizeBytes = totalCopied),
                isDefault = false
            )

            synchronized(lock) {
                val current = readRegistryLocked().filter { File(it.internalPath).exists() }
                val shouldBeDefault = current.isEmpty()
                val finalRec = record.copy(isDefault = shouldBeDefault)
                writeRegistryLocked(current + finalRec)
                onProgress(totalCopied, totalCopied, "done")
                return finalRec
            }
        } catch (t: Throwable) {
            if (partFile.exists()) partFile.delete()
            if (finalFile.exists() && !isRegistered(finalFile.absolutePath)) finalFile.delete()
            throw t
        }
    }

    private fun isRegistered(absPath: String): Boolean = synchronized(lock) {
        readRegistryLocked().any { it.internalPath == absPath }
    }

    private fun queryDisplayNameAndSize(uri: Uri): Pair<String, Long> {
        var name = "model.gguf"
        var size = -1L
        try {
            appContext.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val ni = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val si = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (ni >= 0 && !cursor.isNull(ni)) name = cursor.getString(ni) ?: name
                    if (si >= 0 && !cursor.isNull(si)) size = cursor.getLong(si)
                }
            }
        } catch (_: Throwable) {
            // Best-effort metadata query
        }
        return name to size
    }

    private fun sanitizeDisplayName(raw: String): String {
        val cleaned = raw
            .replace(Regex("[\\x00-\\x1f\\x7f\\\\/:*?\"<>|]"), "_")
            .replace(Regex("\\.\\.+"), ".")
            .trim()
            .take(120)
        return cleaned.ifBlank { "model.gguf" }
    }

    private fun sha256FirstBytes(input: java.io.InputStream, maxBytes: Int): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        var left = maxBytes
        while (left > 0) {
            val r = input.read(buf, 0, minOf(buf.size, left))
            if (r <= 0) break
            md.update(buf, 0, r)
            left -= r
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun readRegistryLocked(): List<InstalledModelRecord> {
        if (!registryFile.exists()) return emptyList()
        return try {
            val arr = JSONArray(registryFile.readText(Charsets.UTF_8))
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val m = o.optJSONObject("metadata") ?: JSONObject()
                    val meta = GgufMetadata(
                        magicValid = m.optBoolean("magicValid", true),
                        ggufVersion = m.optInt("ggufVersion", 3),
                        tensorCount = m.optLong("tensorCount", 0L),
                        kvCount = m.optLong("kvCount", 0L),
                        fileSizeBytes = m.optLong("fileSizeBytes", o.optLong("sizeBytes", 0L)),
                        architecture = m.optString("architecture", "unknown"),
                        name = m.optString("name", ""),
                        sizeLabel = m.optString("sizeLabel", ""),
                        fileTypeCode = m.optInt("fileTypeCode", -1),
                        quantizationLabel = m.optString("quantizationLabel", "UNKNOWN"),
                        contextLength = m.optInt("contextLength", 0),
                        tokenizerModel = m.optString("tokenizerModel", ""),
                        hasChatTemplate = m.optBoolean("hasChatTemplate", false),
                        supportsToolTemplate = m.optBoolean("supportsToolTemplate", false),
                        estimatedRamMbAt2k = m.optLong("estimatedRamMbAt2k", 0L),
                        blockCount = m.optInt("blockCount", 0),
                        headCount = m.optInt("headCount", 0),
                        headCountKv = m.optInt("headCountKv", 0),
                        embeddingLength = m.optInt("embeddingLength", 0),
                        keyLength = m.optInt("keyLength", 0),
                        valueLength = m.optInt("valueLength", 0),
                        estimatedRamMbAt4k = m.optLong("estimatedRamMbAt4k", 0L)
                    )
                    add(
                        InstalledModelRecord(
                            id = o.getString("id"),
                            displayName = o.optString("displayName", "model.gguf"),
                            fileName = o.optString("fileName", "model.gguf"),
                            internalPath = o.getString("internalPath"),
                            sourceUri = o.optString("sourceUri", "").ifBlank { null },
                            sizeBytes = o.optLong("sizeBytes", 0L),
                            sha256 = o.optString("sha256", ""),
                            headerSha256 = o.optString("headerSha256", ""),
                            importedAtMs = o.optLong("importedAtMs", 0L),
                            metadata = meta,
                            isDefault = o.optBoolean("isDefault", false)
                        )
                    )
                }
            }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun writeRegistryLocked(list: List<InstalledModelRecord>) {
        val arr = JSONArray()
        for (rec in list) {
            val m = rec.metadata
            val mj = JSONObject()
                .put("magicValid", m.magicValid)
                .put("ggufVersion", m.ggufVersion)
                .put("tensorCount", m.tensorCount)
                .put("kvCount", m.kvCount)
                .put("fileSizeBytes", m.fileSizeBytes)
                .put("architecture", m.architecture)
                .put("name", m.name)
                .put("sizeLabel", m.sizeLabel)
                .put("fileTypeCode", m.fileTypeCode)
                .put("quantizationLabel", m.quantizationLabel)
                .put("contextLength", m.contextLength)
                .put("tokenizerModel", m.tokenizerModel)
                .put("hasChatTemplate", m.hasChatTemplate)
                .put("supportsToolTemplate", m.supportsToolTemplate)
                .put("estimatedRamMbAt2k", m.estimatedRamMbAt2k)
                .put("blockCount", m.blockCount)
                .put("headCount", m.headCount)
                .put("headCountKv", m.headCountKv)
                .put("embeddingLength", m.embeddingLength)
                .put("keyLength", m.keyLength)
                .put("valueLength", m.valueLength)
                .put("estimatedRamMbAt4k", m.estimatedRamMbAt4k)
            arr.put(
                JSONObject()
                    .put("id", rec.id)
                    .put("displayName", rec.displayName)
                    .put("fileName", rec.fileName)
                    .put("internalPath", rec.internalPath)
                    .put("sourceUri", rec.sourceUri ?: "")
                    .put("sizeBytes", rec.sizeBytes)
                    .put("sha256", rec.sha256)
                    .put("headerSha256", rec.headerSha256)
                    .put("importedAtMs", rec.importedAtMs)
                    .put("isDefault", rec.isDefault)
                    .put("metadata", mj)
            )
        }
        val tmp = File(modelsDir, "registry.json.tmp")
        val bytes = arr.toString().toByteArray(Charsets.UTF_8)
        FileOutputStream(tmp).use { out ->
            out.write(bytes)
            out.fd.sync()
        }
        if (!tmp.renameTo(registryFile)) {
            tmp.delete()
            throw IllegalStateException("REGISTRY_COMMIT_FAILED: تعذر تحديث سجل النماذج بأمان")
        }
    }

    fun cleanupOrphanParts() {
        val files = modelsDir.listFiles() ?: return
        for (f in files) {
            if (f.isFile && f.name.endsWith(".gguf.part")) {
                f.delete()
            }
        }
    }
}
