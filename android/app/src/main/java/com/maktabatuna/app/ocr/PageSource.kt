package com.maktabatuna.app.ocr

import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import androidx.documentfile.provider.DocumentFile
import java.io.Closeable
import java.io.FileInputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.security.MessageDigest

/**
 * Shared SAF permission & multi-layer source-identity helper.
 * Fixes the root bug where MaktabatunaSafPlugin.checkPermission compared exact URI strings,
 * which breaks for child documents inside a persisted ACTION_OPEN_DOCUMENT_TREE grant.
 */
object SafUriPermissionHelper {
    private const val SAMPLE_CHUNK_BYTES = 64 * 1024 // 64 KiB head/mid/tail

    fun hasReadPermission(context: Context, targetUri: Uri): Boolean {
        return try {
            val persisted = context.contentResolver.persistedUriPermissions
            val targetStr = targetUri.toString()
            val targetDocId = safeTreeOrDocId(context, targetUri)

            persisted.any { perm ->
                if (!perm.isReadPermission) return@any false
                val pUri = perm.uri
                if (pUri.toString() == targetStr) return@any true
                if (DocumentsContract.isTreeUri(pUri) &&
                    targetUri.authority == pUri.authority &&
                    targetDocId != null
                ) {
                    val rootId = safeTreeId(pUri) ?: return@any false
                    // Matches exact root or child document inside the same persisted tree grant
                    targetDocId == rootId ||
                        targetDocId.startsWith("$rootId/") ||
                        (rootId.endsWith(":") && targetDocId.startsWith(rootId))
                } else {
                    false
                }
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun safeTreeId(uri: Uri): String? = try {
        DocumentsContract.getTreeDocumentId(uri)
    } catch (_: Exception) {
        null
    }

    private fun safeTreeOrDocId(context: Context, uri: Uri): String? {
        return try {
            if (DocumentsContract.isDocumentUri(context, uri)) {
                DocumentsContract.getDocumentId(uri)
            } else if (DocumentsContract.isTreeUri(uri)) {
                DocumentsContract.getTreeDocumentId(uri)
            } else {
                DocumentsContract.getDocumentId(uri)
            }
        } catch (_: Exception) {
            try {
                if (DocumentsContract.isTreeUri(uri)) DocumentsContract.getTreeDocumentId(uri) else null
            } catch (_: Exception) {
                null
            }
        }
    }

    /**
     * Computes a lightweight content fingerprint WITHOUT loading the entire book into RAM:
     * SHA-256(sizeBytes + head 64KiB + mid 64KiB + tail 64KiB).
     * Falls back cleanly to sequential prefix read if a virtual/cloud provider is non-seekable.
     */
    fun computeSourceFingerprint(resolver: ContentResolver, uri: Uri): Pair<Long, String> {
        val md = MessageDigest.getInstance("SHA-256")
        var size = -1L

        val seekableOk = try {
            resolver.openFileDescriptor(uri, "r")?.use { pfd ->
                size = pfd.statSize
                md.update(size.toString().toByteArray(Charsets.UTF_8))
                if (size > 0L) {
                    FileInputStream(pfd.fileDescriptor).use { fis ->
                        val ch = fis.channel
                        val offsets = if (size <= SAMPLE_CHUNK_BYTES * 3L) {
                            listOf(0L)
                        } else {
                            listOf(0L, (size - SAMPLE_CHUNK_BYTES) / 2L, size - SAMPLE_CHUNK_BYTES)
                        }
                        val len = if (size <= SAMPLE_CHUNK_BYTES * 3L) size.toInt() else SAMPLE_CHUNK_BYTES
                        val buf = ByteBuffer.allocate(len)
                        for (off in offsets) {
                            buf.clear()
                            var readTotal = 0
                            while (readTotal < len) {
                                val n = ch.read(buf, off + readTotal)
                                if (n <= 0) break
                                readTotal += n
                            }
                            if (readTotal > 0) md.update(buf.array(), 0, readTotal)
                        }
                    }
                }
                true
            } ?: false
        } catch (_: IOException) {
            false
        } catch (_: UnsupportedOperationException) {
            false
        } catch (_: IllegalArgumentException) {
            false
        }

        if (!seekableOk) {
            // Non-seekable stream fallback: hash first 64 KiB + known length
            md.reset()
            resolver.openInputStream(uri)?.use { stream ->
                val buf = ByteArray(SAMPLE_CHUNK_BYTES)
                var readTotal = 0
                while (readTotal < SAMPLE_CHUNK_BYTES) {
                    val n = stream.read(buf, readTotal, SAMPLE_CHUNK_BYTES - readTotal)
                    if (n <= 0) break
                    readTotal += n
                }
                if (size < 0L) size = readTotal.toLong()
                md.update(size.toString().toByteArray(Charsets.UTF_8))
                if (readTotal > 0) md.update(buf, 0, readTotal)
            } ?: throw IOException("Unable to open stream for source fingerprint")
        }

        val hex = md.digest().joinToString("") { "%02x".format(it) }
        return size to hex
    }

    fun checkExists(context: Context, uri: Uri): Boolean {
        return try {
            val doc = if (DocumentsContract.isTreeUri(uri)) {
                DocumentFile.fromTreeUri(context, uri)
            } else {
                DocumentFile.fromSingleUri(context, uri)
            }
            doc != null && doc.exists()
        } catch (_: Exception) {
            false
        }
    }
}

/**
 * Decoded page raster ready for OCR quality analysis. Caller owns releasing/clearing buffers.
 */
data class RenderedPage(
    val pageNo: Int,
    val width: Int,
    val height: Int,
    val gray: ArabicImageOps.GrayImage,
    val rgb: ArabicImageOps.RgbImage,
    val pageHash: String
)

/**
 * Source-independent interface separating OCR logic from PDF rendering or image storage.
 * NOTE: PdfRendererPageSource performs IMAGE RASTERIZATION only — NOT native PDF text extraction.
 */
interface PageSource : Closeable {
    val ref: PageSourceRef
    fun validate(): StageResult<Pair<Long, String>>
    fun pageCount(): StageResult<Int>
    fun renderPage(pageNo: Int, maxSide: Int): StageResult<RenderedPage>
}

class ImagePageSource(
    private val context: Context,
    override val ref: PageSourceRef
) : PageSource {

    override fun validate(): StageResult<Pair<Long, String>> {
        return try {
            if (!SafUriPermissionHelper.hasReadPermission(context, ref.sourceUri) &&
                !SafUriPermissionHelper.checkExists(context, ref.sourceUri)
            ) {
                return StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "فقدت صلاحية قراءة الصورة")
            }
            val (size, fp) = SafUriPermissionHelper.computeSourceFingerprint(context.contentResolver, ref.sourceUri)
            if (ref.expectedFingerprint != null && ref.expectedFingerprint != fp) {
                return StageResult.Err(OcrErrorCode.SOURCE_CHANGED, "تغير محتوى ملف الصورة المصدر")
            }
            if (ref.expectedSizeBytes >= 0L && size >= 0L && ref.expectedSizeBytes != size) {
                return StageResult.Err(OcrErrorCode.SOURCE_CHANGED, "تغير حجم ملف الصورة المصدر")
            }
            StageResult.Ok(size to fp)
        } catch (se: SecurityException) {
            StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "تم رفض صلاحية الوصول للصورة", se)
        } catch (e: Exception) {
            StageResult.Err(OcrErrorCode.SOURCE_NOT_FOUND, "تعذر التحقق من مصدر الصورة: ${e.message}", e)
        }
    }

    override fun pageCount(): StageResult<Int> {
        val tiffCount = countTiffPages(context.contentResolver, ref.sourceUri)
        return StageResult.Ok(if (tiffCount > 1) tiffCount else 1)
    }

    override fun renderPage(pageNo: Int, maxSide: Int): StageResult<RenderedPage> {
        val totalPages = countTiffPages(context.contentResolver, ref.sourceUri).coerceAtLeast(1)
        if (pageNo < 1 || pageNo > totalPages) {
            return StageResult.Err(OcrErrorCode.SOURCE_INVALID, "رقم صفحة الصورة غير صالح: $pageNo من $totalPages")
        }
        if (totalPages > 1 && pageNo > 1) {
            return StageResult.Err(
                OcrErrorCode.DECODE_FAILED,
                "ملف TIFF متعدد الصفحات ($totalPages صفحة): فكّ الصفحة $pageNo يتطلب مفكّك TIFF أصلياً إضافياً، بينما تُدعم الصفحة الأولى عبر BitmapFactory."
            )
        }
        var bmp: Bitmap? = null
        return try {
            bmp = ArabicImageOps.decodeSafBitmap(context.contentResolver, ref.sourceUri, maxSide)
                ?: return StageResult.Err(OcrErrorCode.DECODE_FAILED, "تعذر فك ترميز الصورة")
            val (gray, rgb) = ArabicImageOps.bitmapToGrayAndRgb(bmp)
            val hash = OcrJobKey.sha256Hex(gray.data)
            StageResult.Ok(RenderedPage(pageNo, gray.width, gray.height, gray, rgb, hash))
        } catch (oom: OutOfMemoryError) {
            StageResult.Err(OcrErrorCode.OUT_OF_MEMORY, "نفدت الذاكرة أثناء فك الصورة", oom)
        } catch (se: SecurityException) {
            StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "فقدت صلاحية SAF أثناء القراءة", se)
        } catch (e: Exception) {
            StageResult.Err(OcrErrorCode.DECODE_FAILED, "خطأ في فك الصورة: ${e.message}", e)
        } finally {
            bmp?.recycle()
        }
    }

    private fun countTiffPages(resolver: ContentResolver, uri: Uri): Int {
        return try {
            resolver.openFileDescriptor(uri, "r")?.use { pfd ->
                FileInputStream(pfd.fileDescriptor).use { fis ->
                    val ch = fis.channel
                    val size = pfd.statSize
                    if (size < 8L) return 1
                    val hdr = ByteBuffer.allocate(8)
                    if (ch.read(hdr, 0L) < 8) return 1
                    val b = hdr.array()
                    val le = b[0] == 0x49.toByte() && b[1] == 0x49.toByte() && b[2] == 0x2A.toByte() && b[3] == 0x00.toByte()
                    val be = b[0] == 0x4D.toByte() && b[1] == 0x4D.toByte() && b[2] == 0x00.toByte() && b[3] == 0x2A.toByte()
                    if (!le && !be) return 1

                    fun r16(arr: ByteArray, o: Int): Int = if (le) {
                        (arr[o].toInt() and 0xFF) or ((arr[o + 1].toInt() and 0xFF) shl 8)
                    } else {
                        ((arr[o].toInt() and 0xFF) shl 8) or (arr[o + 1].toInt() and 0xFF)
                    }
                    fun r32(arr: ByteArray, o: Int): Long = if (le) {
                        (arr[o].toLong() and 0xFFL) or
                            ((arr[o + 1].toLong() and 0xFFL) shl 8) or
                            ((arr[o + 2].toLong() and 0xFFL) shl 16) or
                            ((arr[o + 3].toLong() and 0xFFL) shl 24)
                    } else {
                        ((arr[o].toLong() and 0xFFL) shl 24) or
                            ((arr[o + 1].toLong() and 0xFFL) shl 16) or
                            ((arr[o + 2].toLong() and 0xFFL) shl 8) or
                            (arr[o + 3].toLong() and 0xFFL)
                    }

                    var ifdOff = r32(b, 4)
                    var count = 0
                    val visited = HashSet<Long>()
                    val cntBuf = ByteBuffer.allocate(2)
                    val nextBuf = ByteBuffer.allocate(4)
                    while (ifdOff > 0L && ifdOff + 2L <= size && count < 10000) {
                        if (!visited.add(ifdOff)) break
                        cntBuf.clear()
                        if (ch.read(cntBuf, ifdOff) < 2) break
                        val numEntries = r16(cntBuf.array(), 0)
                        count++
                        val nextOffPos = ifdOff + 2L + numEntries.toLong() * 12L
                        if (nextOffPos + 4L > size) break
                        nextBuf.clear()
                        if (ch.read(nextBuf, nextOffPos) < 4) break
                        ifdOff = r32(nextBuf.array(), 0)
                    }
                    if (count > 0) count else 1
                }
            } ?: 1
        } catch (_: Throwable) {
            1
        }
    }

    override fun close() = Unit
}

class PdfRendererPageSource(
    private val context: Context,
    override val ref: PageSourceRef
) : PageSource {

    private var pfd: ParcelFileDescriptor? = null
    private var renderer: PdfRenderer? = null

    private fun ensureOpen(): StageResult<PdfRenderer> {
        renderer?.let { return StageResult.Ok(it) }
        return try {
            val fd = context.contentResolver.openFileDescriptor(ref.sourceUri, "r")
                ?: return StageResult.Err(OcrErrorCode.SOURCE_NOT_FOUND, "تعذر فتح ملف PDF")
            pfd = fd
            val r = PdfRenderer(fd)
            renderer = r
            StageResult.Ok(r)
        } catch (se: SecurityException) {
            close()
            StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "فقدت صلاحية SAF لملف PDF", se)
        } catch (e: Exception) {
            close()
            StageResult.Err(OcrErrorCode.DECODE_FAILED, "تعذر تهيئة PdfRenderer: ${e.message}", e)
        }
    }

    override fun validate(): StageResult<Pair<Long, String>> {
        return try {
            if (!SafUriPermissionHelper.hasReadPermission(context, ref.sourceUri) &&
                !SafUriPermissionHelper.checkExists(context, ref.sourceUri)
            ) {
                return StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "فقدت صلاحية قراءة ملف PDF")
            }
            val (size, fp) = SafUriPermissionHelper.computeSourceFingerprint(context.contentResolver, ref.sourceUri)
            if (ref.expectedFingerprint != null && ref.expectedFingerprint != fp) {
                return StageResult.Err(OcrErrorCode.SOURCE_CHANGED, "تغير محتوى ملف PDF المصدر")
            }
            if (ref.expectedSizeBytes >= 0L && size >= 0L && ref.expectedSizeBytes != size) {
                return StageResult.Err(OcrErrorCode.SOURCE_CHANGED, "تغير حجم ملف PDF المصدر")
            }
            StageResult.Ok(size to fp)
        } catch (se: SecurityException) {
            StageResult.Err(OcrErrorCode.SOURCE_PERMISSION_LOST, "تم رفض صلاحية الوصول لملف PDF", se)
        } catch (e: Exception) {
            StageResult.Err(OcrErrorCode.SOURCE_NOT_FOUND, "تعذر التحقق من مصدر PDF: ${e.message}", e)
        }
    }

    override fun pageCount(): StageResult<Int> {
        return when (val opened = ensureOpen()) {
            is StageResult.Err -> opened
            is StageResult.Ok -> StageResult.Ok(opened.value.pageCount)
        }
    }

    override fun renderPage(pageNo: Int, maxSide: Int): StageResult<RenderedPage> {
        val opened = ensureOpen()
        if (opened is StageResult.Err) return opened
        val r = (opened as StageResult.Ok).value
        val pageIdx = pageNo - 1
        if (pageIdx < 0 || pageIdx >= r.pageCount) {
            return StageResult.Err(OcrErrorCode.SOURCE_INVALID, "رقم صفحة PDF غير صالح: $pageNo")
        }
        var bmp: Bitmap? = null
        return try {
            r.openPage(pageIdx).use { page ->
                val rawW = page.width.coerceAtLeast(1)
                val rawH = page.height.coerceAtLeast(1)
                // Target ~200 DPI equivalent clamped to maxSide (prevents OOM on huge scans)
                val scale = (maxSide.toFloat() / maxOf(rawW, rawH).toFloat()).coerceIn(1.0f, 3.0f)
                val dstW = (rawW * scale).toInt().coerceIn(64, maxSide)
                val dstH = (rawH * scale).toInt().coerceIn(64, maxSide)
                bmp = Bitmap.createBitmap(dstW, dstH, Bitmap.Config.ARGB_8888)
                bmp!!.eraseColor(Color.WHITE)
                page.render(bmp!!, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val (gray, rgb) = ArabicImageOps.bitmapToGrayAndRgb(bmp!!)
                val hash = OcrJobKey.sha256Hex(gray.data)
                StageResult.Ok(RenderedPage(pageNo, dstW, dstH, gray, rgb, hash))
            }
        } catch (oom: OutOfMemoryError) {
            StageResult.Err(OcrErrorCode.OUT_OF_MEMORY, "نفدت الذاكرة أثناء تصيير صفحة PDF", oom)
        } catch (e: Exception) {
            StageResult.Err(OcrErrorCode.DECODE_FAILED, "فشل تصيير صفحة PDF رقم $pageNo: ${e.message}", e)
        } finally {
            bmp?.recycle()
        }
    }

    override fun close() {
        try { renderer?.close() } catch (_: Throwable) {}
        try { pfd?.close() } catch (_: Throwable) {}
        renderer = null
        pfd = null
    }
}

object PageSourceFactory {
    fun open(context: Context, ref: PageSourceRef): PageSource = when (ref.sourceType) {
        OcrSourceType.PDF_RENDERER -> PdfRendererPageSource(context, ref)
        OcrSourceType.SINGLE_IMAGE -> ImagePageSource(context, ref)
    }
}
