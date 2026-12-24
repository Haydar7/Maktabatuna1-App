package com.maktabatuna.app.plugins

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Handles native file export (ACTION_CREATE_DOCUMENT, including chunked streaming
 * for large backups/PDFs/EPUBs) and secure sharing via tightly scoped FileProvider.
 * All Base64 decoding and file I/O run on a single-threaded daemon executor to keep
 * the UI responsive and preserve strict chunk write order.
 */
@CapacitorPlugin(name = "MaktabatunaExport")
class MaktabatunaExportPlugin : Plugin() {

    private data class SaveSession(val uri: Uri, val stream: OutputStream)

    private val ioExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "mkt-export-io").apply { isDaemon = true }
    }
    private val pendingBytes = ConcurrentHashMap<String, ByteArray>()
    private val saveSessions = ConcurrentHashMap<String, SaveSession>()

    private fun sanitizeName(raw: String?, fallback: String): String {
        val cleaned = (raw ?: "")
            .replace(Regex("[\\x00-\\x1f\\x7f\\\\/:*?\"<>|]"), "_")
            .replace(Regex("\\.\\.+"), ".")
            .trim()
            .trimStart('.')
            .take(120)
        return cleaned.ifEmpty { fallback }
    }

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val filename = sanitizeName(call.getString("filename"), "maktabatuna-export")
        val mime = call.getString("mimeType") ?: "application/octet-stream"
        val b64 = call.getString("data") ?: ""
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }
        ioExecutor.execute {
            val bytes = try {
                Base64.decode(b64, Base64.DEFAULT)
            } catch (e: IllegalArgumentException) {
                return@execute call.reject("Invalid base64 payload", "INVALID_DATA", e)
            }
            pendingBytes[call.callbackId] = bytes
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mime
                putExtra(Intent.EXTRA_TITLE, filename)
            }
            val act = activity ?: run {
                pendingBytes.remove(call.callbackId)
                return@execute call.reject("Activity unavailable", "ACTIVITY_DESTROYED")
            }
            act.runOnUiThread {
                if (act.isFinishing || act.isDestroyed) {
                    pendingBytes.remove(call.callbackId)
                    call.reject("Activity unavailable", "ACTIVITY_DESTROYED")
                    return@runOnUiThread
                }
                startActivityForResult(call, intent, "onSaveFilePicked")
            }
        }
    }

    @ActivityCallback
    private fun onSaveFilePicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val bytes = pendingBytes.remove(call.callbackId)
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        // Protect against silently writing an empty file if Activity was recreated under low memory
        if (bytes == null) {
            call.reject("Export session was interrupted by system memory pressure; please retry.", "SESSION_LOST")
            return
        }
        val uri = result.data!!.data!!
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }
        ioExecutor.execute {
            try {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: return@execute call.reject("Could not open output stream", "SAVE_FAILED")
                call.resolve(JSObject().put("cancelled", false).put("uri", uri.toString()))
            } catch (e: SecurityException) {
                call.reject("Permission denied for destination", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                call.reject("Save failed: ${e.message}", "SAVE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun beginSaveFile(call: PluginCall) {
        val filename = sanitizeName(call.getString("filename"), "maktabatuna-export")
        val mime = call.getString("mimeType") ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime
            putExtra(Intent.EXTRA_TITLE, filename)
        }
        startActivityForResult(call, intent, "onBeginSavePicked")
    }

    @ActivityCallback
    private fun onBeginSavePicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data!!.data!!
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }
        ioExecutor.execute {
            val stream = try {
                context.contentResolver.openOutputStream(uri)
            } catch (e: SecurityException) {
                return@execute call.reject("Permission denied: ${e.message}", "PERMISSION_DENIED", e)
            } catch (e: Exception) {
                return@execute call.reject("Could not open output stream: ${e.message}", "OPEN_FAILED", e)
            } ?: return@execute call.reject("Output stream unavailable", "OPEN_FAILED")
            val token = UUID.randomUUID().toString()
            saveSessions[token] = SaveSession(uri, stream)
            call.resolve(JSObject().put("cancelled", false).put("token", token))
        }
    }

    @PluginMethod
    fun writeSaveChunk(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("Missing token", "INVALID_TOKEN")
        val b64 = call.getString("data") ?: ""
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }
        ioExecutor.execute {
            val session = saveSessions[token] ?: return@execute call.reject("Unknown session", "INVALID_TOKEN")
            try {
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                session.stream.write(bytes)
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call.reject("Chunk write failed: ${e.message}", "WRITE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun finishSaveFile(call: PluginCall) {
        val token = call.getString("token") ?: return call.reject("Missing token", "INVALID_TOKEN")
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }
        ioExecutor.execute {
            val session = saveSessions.remove(token) ?: return@execute call.reject("Unknown session", "INVALID_TOKEN")
            try {
                session.stream.flush()
                session.stream.close()
                call.resolve(JSObject().put("uri", session.uri.toString()))
            } catch (e: Exception) {
                try { session.stream.close() } catch (_: Exception) {}
                call.reject("Finish failed: ${e.message}", "FINISH_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun abortSaveFile(call: PluginCall) {
        val token = call.getString("token") ?: return call.resolve()
        if (ioExecutor.isShutdown) {
            saveSessions.remove(token)?.let { try { it.stream.close() } catch (_: Exception) {} }
            return call.resolve()
        }
        ioExecutor.execute {
            saveSessions.remove(token)?.let {
                try { it.stream.close() } catch (_: Exception) {}
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun shareText(call: PluginCall) {
        val title = (call.getString("title") ?: "مكتبتنا").take(140)
        val text = call.getString("text") ?: ""
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, title)
            putExtra(Intent.EXTRA_TEXT, text)
        }
        val act = activity ?: return call.reject("Activity unavailable", "ACTIVITY_DESTROYED")
        act.runOnUiThread {
            try {
                if (!act.isFinishing && !act.isDestroyed) {
                    act.startActivity(Intent.createChooser(intent, title))
                }
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call.reject("Share failed: ${e.message}", "SHARE_FAILED", e)
            }
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val title = (call.getString("title") ?: "مكتبتنا").take(140)
        val filename = sanitizeName(call.getString("filename"), "export.bin")
        val mime = call.getString("mimeType") ?: "application/octet-stream"
        val b64 = call.getString("data") ?: ""
        if (ioExecutor.isShutdown) {
            return call.reject("Export service shutting down", "SHUTDOWN")
        }

        ioExecutor.execute {
            val exportDir = File(context.cacheDir, "shared_exports")
            if (!exportDir.exists()) exportDir.mkdirs()

            // Clean stale temporary exports older than 1 hour
            val cutoff = System.currentTimeMillis() - 3_600_000L
            exportDir.listFiles()?.forEach { f ->
                if (f.lastModified() < cutoff) f.delete()
            }

            val target = File(exportDir, filename)
            val baseCanonical = exportDir.canonicalPath + File.separator
            if (!target.canonicalPath.startsWith(baseCanonical)) {
                return@execute call.reject("Invalid export path", "INVALID_PATH")
            }
            try {
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                FileOutputStream(target).use { it.write(bytes) }
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", target)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = mime
                    putExtra(Intent.EXTRA_SUBJECT, title)
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val act = activity ?: return@execute call.reject("Activity unavailable", "ACTIVITY_DESTROYED")
                act.runOnUiThread {
                    try {
                        if (!act.isFinishing && !act.isDestroyed) {
                            act.startActivity(Intent.createChooser(intent, title))
                        }
                        call.resolve(JSObject().put("ok", true))
                    } catch (e: Exception) {
                        call.reject("Share failed: ${e.message}", "SHARE_FAILED", e)
                    }
                }
            } catch (e: Exception) {
                call.reject("Share failed: ${e.message}", "SHARE_FAILED", e)
            }
        }
    }

    override fun handleOnDestroy() {
        saveSessions.values.forEach { try { it.stream.close() } catch (_: Exception) {} }
        saveSessions.clear()
        pendingBytes.clear()
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }
}
