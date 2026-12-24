package com.maktabatuna.app.plugins

import android.app.Activity
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.DocumentsContract
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.maktabatuna.app.MainActivity
import com.maktabatuna.app.ocr.SafUriPermissionHelper
import java.io.FileInputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Provides zero-copy access to user books & folders via Android Storage Access Framework (SAF).
 * - Only accepts validated `content://` URIs (no `file://`, no MANAGE_EXTERNAL_STORAGE).
 * - Persists read-only URI permissions across app restarts & device reboots.
 * - Supports lazy bounded `readRange(uri, offset, length)` using looping FileChannel reads
 *   with safe sequential stream fallback for non-seekable cloud/virtual providers.
 */
@CapacitorPlugin(name = "MaktabatunaSAF")
class MaktabatunaSafPlugin : Plugin() {

    private val ioExecutor = Executors.newFixedThreadPool(2) { r ->
        Thread(r, "mkt-saf-io").apply { isDaemon = true }
    }

    private companion object {
        const val MAX_RANGE_BYTES = 4 * 1024 * 1024 // 4 MB IPC cap
        const val MAX_DEPTH_LIMIT = 8
        const val MAX_ENTRIES_LIMIT = 50_000
    }

    /**
     * Capacitor 7's PluginCall.getLong/getInt only accept exact boxed Long/Integer instances.
     * Android's org.json.JSONObject decodes every integer <= Int.MAX_VALUE (all files < 2 GiB)
     * as Integer, causing call.getLong("offset", 0L) to silently return 0L!
     */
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

    private fun resolveDocumentFile(uri: Uri): DocumentFile? {
        return try {
            if (DocumentsContract.isTreeUri(uri)) {
                DocumentFile.fromTreeUri(context, uri)
            } else {
                DocumentFile.fromSingleUri(context, uri)
            }
        } catch (_: IllegalArgumentException) {
            try {
                DocumentFile.fromSingleUri(context, uri)
            } catch (_: Exception) {
                null
            }
        }
    }

    @PluginMethod
    fun pickDirectory(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "onDirectoryPicked")
    }

    @ActivityCallback
    private fun onDirectoryPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data?.data
        if (uri == null || uri.scheme != "content") {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val persisted = try {
            val takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(uri, takeFlags)
            true
        } catch (_: SecurityException) {
            false
        }
        val doc = resolveDocumentFile(uri)
        val res = JSObject()
            .put("cancelled", false)
            .put("uri", uri.toString())
            .put("name", doc?.name ?: "مجلد خارجي")
            .put("persisted", persisted)
        call.resolve(res)
    }

    @PluginMethod
    fun pickFiles(call: PluginCall) {
        val multiple = call.getBoolean("multiple", true) ?: true
        val rawMimes = call.getArray("mimeTypes")
        val mimeList = mutableListOf<String>()
        if (rawMimes != null) {
            for (i in 0 until rawMimes.length()) {
                val v = rawMimes.optString(i)
                if (!v.isNullOrBlank()) mimeList.add(v)
            }
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (mimeList.size == 1) mimeList[0] else "*/*"
            if (mimeList.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, mimeList.toTypedArray())
            }
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "onFilesPicked")
    }

    @ActivityCallback
    private fun onFilesPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } ?: data?.data?.let { uris.add(it) }

        val out = JSArray()
        for (uri in uris) {
            if (uri.scheme != "content") continue
            try {
                context.contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // Single-session permission still works if provider refuses persistence
            }
            queryDocumentMeta(uri)?.let { out.put(it) }
        }
        call.resolve(JSObject().put("cancelled", false).put("files", out))
    }

    private fun resolveFileSize(uri: Uri, reportedSize: Long): Long {
        if (reportedSize > 0L) return reportedSize
        return try {
            context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                pfd.statSize.coerceAtLeast(0L)
            } ?: 0L
        } catch (_: Exception) {
            0L
        }
    }

    private fun queryDocumentMeta(uri: Uri): JSObject? {
        val doc = resolveDocumentFile(uri) ?: return null
        val size = resolveFileSize(uri, doc.length())
        return JSObject()
            .put("uri", uri.toString())
            .put("name", doc.name ?: "book")
            .put("relPath", doc.name ?: "book")
            .put("size", size)
            .put("lastModified", doc.lastModified())
            .put("mimeType", doc.type ?: "application/octet-stream")
    }

    @PluginMethod
    fun listTree(call: PluginCall) {
        val treeUri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("Invalid content URI", "INVALID_URI")
        if (!DocumentsContract.isTreeUri(treeUri)) {
            return call.reject("URI is not a SAF tree URI", "INVALID_TREE_URI")
        }
        val maxDepth = readIntArg(call, "maxDepth", 6).coerceIn(1, MAX_DEPTH_LIMIT)
        val maxEntries = readIntArg(call, "maxEntries", 20_000).coerceIn(1, MAX_ENTRIES_LIMIT)
        val extFilter = mutableSetOf<String>()
        call.getArray("extensions")?.let { arr ->
            for (i in 0 until arr.length()) {
                val e = arr.optString(i).lowercase(Locale.ROOT).trim().removePrefix(".")
                if (e.isNotEmpty()) extFilter.add(e)
            }
        }

        if (ioExecutor.isShutdown) {
            return call.reject("SAF service shutting down", "SHUTDOWN")
        }

        ioExecutor.execute {
            try {
                val out = JSArray()
                val rootDocId = DocumentsContract.getTreeDocumentId(treeUri)
                var count = 0

                fun walk(parentDocId: String, prefix: String, depth: Int) {
                    if (depth > maxDepth || count >= maxEntries) return
                    val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
                    val projection = arrayOf(
                        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_SIZE,
                        DocumentsContract.Document.COLUMN_LAST_MODIFIED
                    )
                    var cursor: Cursor? = null
                    try {
                        cursor = context.contentResolver.query(childrenUri, projection, null, null, null)
                        if (cursor == null) return
                        val idCol = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                        val nameCol = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                        val mimeCol = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                        val sizeCol = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                        val modCol = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED)

                        while (cursor.moveToNext() && count < maxEntries) {
                            val docId = if (idCol >= 0) cursor.getString(idCol) else continue
                            val name = if (nameCol >= 0) cursor.getString(nameCol) ?: "" else ""
                            // Reject traversal segments only; allow legitimate titles containing dots (e.g. "كتاب..1.zip")
                            if (name.isEmpty() || name == "." || name == ".." || name.contains('/') || name.contains('\\')) {
                                continue
                            }
                            val mime = if (mimeCol >= 0) cursor.getString(mimeCol) ?: "" else ""
                            val relPath = if (prefix.isEmpty()) name else "$prefix/$name"
                            if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                                walk(docId, relPath, depth + 1)
                            } else {
                                if (extFilter.isNotEmpty()) {
                                    val ext = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
                                    val isZipMime = "zip" in extFilter && (
                                        mime.equals("application/zip", ignoreCase = true) ||
                                            mime.equals("application/x-zip-compressed", ignoreCase = true) ||
                                            mime.equals("application/x-zip", ignoreCase = true)
                                    )
                                    if (ext !in extFilter && !isZipMime) continue
                                }
                                val fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
                                val rawSize = if (sizeCol >= 0 && !cursor.isNull(sizeCol)) cursor.getLong(sizeCol).coerceAtLeast(0L) else 0L
                                val size = resolveFileSize(fileUri, rawSize)
                                val mod = if (modCol >= 0 && !cursor.isNull(modCol)) cursor.getLong(modCol) else 0L
                                out.put(
                                    JSObject()
                                        .put("uri", fileUri.toString())
                                        .put("name", name)
                                        .put("relPath", relPath)
                                        .put("size", size)
                                        .put("lastModified", mod)
                                        .put("mimeType", mime.ifEmpty { "application/octet-stream" })
                                )
                                count++
                            }
                        }
                    } finally {
                        cursor?.close()
                    }
                }

                walk(rootDocId, "", 0)
                call.resolve(JSObject().put("files", out).put("count", count))
            } catch (e: SecurityException) {
                call.reject("Permission denied for SAF tree", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject("Failed to list directory: ${e.message}", "LIST_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun stat(call: PluginCall) {
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.resolve(JSObject().put("exists", false).put("reason", "INVALID_URI"))
        if (ioExecutor.isShutdown) {
            return call.resolve(JSObject().put("exists", false).put("reason", "SHUTDOWN"))
        }
        ioExecutor.execute {
            try {
                val doc = resolveDocumentFile(uri)
                if (doc == null || !doc.exists()) {
                    call.resolve(JSObject().put("exists", false))
                } else {
                    call.resolve(
                        JSObject()
                            .put("exists", true)
                            .put("name", doc.name ?: "")
                            .put("size", resolveFileSize(uri, doc.length()))
                            .put("lastModified", doc.lastModified())
                            .put("mimeType", doc.type ?: "application/octet-stream")
                    )
                }
            } catch (e: SecurityException) {
                call.resolve(JSObject().put("exists", false).put("reason", "PERMISSION_DENIED"))
            } catch (e: Exception) {
                call.resolve(JSObject().put("exists", false).put("reason", e.message ?: "STAT_FAILED"))
            }
        }
    }

    @PluginMethod
    fun readRange(call: PluginCall) {
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.reject("Invalid content URI", "INVALID_URI")
        val rawOffset = call.data.opt("offset")
        val offset = readLongArg(call, "offset", 0L)
        if (rawOffset != null && offset < 0L) {
            return call.reject("Negative offset is not allowed", "INVALID_OFFSET")
        }
        val safeOffset = offset.coerceAtLeast(0L)
        val requestedLen = readIntArg(call, "length", 0).coerceIn(0, MAX_RANGE_BYTES)
        if (requestedLen == 0) {
            return call.resolve(JSObject().put("data", "").put("bytesRead", 0).put("offset", safeOffset))
        }
        if (ioExecutor.isShutdown) {
            return call.reject("SAF service shutting down", "SHUTDOWN")
        }

        ioExecutor.execute {
            try {
                val slice = try {
                    val seekable = readRangeSeekable(uri, safeOffset, requestedLen)
                    if (seekable.isEmpty() && safeOffset > 0L) {
                        val pfdStat = try {
                            context.contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize } ?: -1L
                        } catch (_: Exception) {
                            -1L
                        }
                        if (pfdStat <= 0L) {
                            readRangeSequential(uri, safeOffset, requestedLen)
                        } else {
                            seekable
                        }
                    } else {
                        seekable
                    }
                } catch (e: SecurityException) {
                    throw e
                } catch (_: IOException) {
                    // Some cloud/virtual DocumentProviders return pipe fds where FileChannel.read(pos) fails.
                    readRangeSequential(uri, safeOffset, requestedLen)
                } catch (_: UnsupportedOperationException) {
                    readRangeSequential(uri, safeOffset, requestedLen)
                } catch (_: IllegalArgumentException) {
                    readRangeSequential(uri, safeOffset, requestedLen)
                }
                val b64 = Base64.encodeToString(slice, Base64.NO_WRAP)
                call.resolve(
                    JSObject()
                        .put("data", b64)
                        .put("bytesRead", slice.size)
                        .put("offset", safeOffset)
                )
            } catch (e: SecurityException) {
                call.reject("Permission lost for URI", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject("Range read failed: ${e.message}", "READ_FAILED", e)
            }
        }
    }

    private fun readRangeSeekable(uri: Uri, offset: Long, requestedLen: Int): ByteArray {
        context.contentResolver.openFileDescriptor(uri, "r").use { pfd ->
            if (pfd == null) {
                throw IOException("Unable to open file descriptor")
            }
            val statSize = pfd.statSize
            if (statSize > 0L && offset >= statSize) {
                return ByteArray(0)
            }
            FileInputStream(pfd.fileDescriptor).use { fis ->
                val channel = fis.channel
                val buffer = ByteBuffer.allocate(requestedLen)
                var totalRead = 0
                // Loop until full slice is read or EOF (guards against short reads on SD/virtual storage)
                while (totalRead < requestedLen) {
                    val n = channel.read(buffer, offset + totalRead.toLong())
                    if (n <= 0) break
                    totalRead += n
                }
                return if (totalRead == requestedLen) {
                    buffer.array()
                } else {
                    buffer.array().copyOf(totalRead)
                }
            }
        }
    }

    private fun readRangeSequential(uri: Uri, offset: Long, requestedLen: Int): ByteArray {
        context.contentResolver.openInputStream(uri).use { stream ->
            if (stream == null) {
                throw IOException("Unable to open input stream")
            }
            var remainingSkip = offset
            val scratch = ByteArray(16 * 1024)
            while (remainingSkip > 0L) {
                val skipped = stream.skip(remainingSkip)
                if (skipped > 0L) {
                    remainingSkip -= skipped
                } else {
                    val toRead = minOf(remainingSkip, scratch.size.toLong()).toInt()
                    val n = stream.read(scratch, 0, toRead)
                    if (n <= 0) {
                        return ByteArray(0)
                    }
                    remainingSkip -= n.toLong()
                }
            }
            val out = ByteArray(requestedLen)
            var totalRead = 0
            while (totalRead < requestedLen) {
                val n = stream.read(out, totalRead, requestedLen - totalRead)
                if (n <= 0) break
                totalRead += n
            }
            return if (totalRead == requestedLen) out else out.copyOf(totalRead)
        }
    }

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.resolve(JSObject().put("granted", false).put("exists", false))
        val granted = SafUriPermissionHelper.hasReadPermission(context, uri)
        val exists = SafUriPermissionHelper.checkExists(context, uri)
        call.resolve(JSObject().put("granted", granted).put("exists", exists))
    }

    @PluginMethod
    fun releasePermission(call: PluginCall) {
        val uri = parseSafeContentUri(call.getString("uri"))
            ?: return call.resolve(JSObject().put("released", false))
        val released = try {
            context.contentResolver.releasePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
            true
        } catch (_: Exception) {
            false
        }
        call.resolve(JSObject().put("released", released))
    }

    @PluginMethod
    fun consumePendingExternalFile(call: PluginCall) {
        val uri = MainActivity.consumePendingExternalUri()
            ?: return call.resolve(JSObject().put("pending", false))
        val safeUri = parseSafeContentUri(uri.toString())
            ?: return call.resolve(JSObject().put("pending", false))
        if (ioExecutor.isShutdown) {
            return call.resolve(JSObject().put("pending", false))
        }
        ioExecutor.execute {
            try {
                val meta = queryDocumentMeta(safeUri)
                if (meta == null) {
                    call.resolve(JSObject().put("pending", false))
                } else {
                    call.resolve(JSObject().put("pending", true).put("file", meta))
                }
            } catch (_: Exception) {
                call.resolve(JSObject().put("pending", false))
            }
        }
    }

    override fun handleOnDestroy() {
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }
}
