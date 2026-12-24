package com.maktabatuna.app

import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import java.io.File
import java.io.FileNotFoundException

/**
 * Test-only read-only DocumentsProvider exposing real fixture files over `content://`
 * so SAF, OCR, and llama.cpp import paths can be verified end-to-end on CI emulators
 * without brittle interactive system picker UIs.
 */
class TestDocumentsProvider : DocumentsProvider() {

    companion object {
        const val AUTHORITY = "com.maktabatuna.app.test.documents"
        const val ROOT_ID = "maktabatuna_test_root"
        const val DOC_ROOT = "root"

        fun docUri(docId: String): Uri =
            DocumentsContract.buildDocumentUri(AUTHORITY, docId)

        fun treeUri(): Uri =
            DocumentsContract.buildTreeDocumentUri(AUTHORITY, DOC_ROOT)
    }

    private val defaultRootProjection = arrayOf(
        Root.COLUMN_ROOT_ID,
        Root.COLUMN_DOCUMENT_ID,
        Root.COLUMN_TITLE,
        Root.COLUMN_FLAGS,
        Root.COLUMN_MIME_TYPES
    )

    private val defaultDocProjection = arrayOf(
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_FLAGS,
        Document.COLUMN_SIZE
    )

    private fun fixtureDir(ctx: Context): File {
        val dir = File(ctx.cacheDir, "mkt_test_saf_fixtures")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun safeFile(docId: String): File {
        val ctx = context ?: throw FileNotFoundException("Context unavailable")
        if (docId == DOC_ROOT) return fixtureDir(ctx)
        val clean = docId.replace('\\', '/')
        if (clean.contains("..") || clean.startsWith("/")) {
            throw SecurityException("Invalid docId: $docId")
        }
        val base = fixtureDir(ctx).canonicalFile
        val target = File(base, clean).canonicalFile
        if (!target.path.startsWith(base.path + File.separator)) {
            throw SecurityException("Escaped fixture directory: $docId")
        }
        return target
    }

    private fun mimeFor(file: File): String = when (file.extension.lowercase()) {
        "pdf" -> "application/pdf"
        "epub" -> "application/epub+zip"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "txt" -> "text/plain"
        "md" -> "text/markdown"
        "json" -> "application/json"
        "zip" -> "application/zip"
        "gguf" -> "application/octet-stream"
        else -> "application/octet-stream"
    }

    override fun onCreate(): Boolean = true

    override fun queryRoots(projection: Array<out String>?): Cursor {
        val result = MatrixCursor(projection ?: defaultRootProjection)
        result.newRow()
            .add(Root.COLUMN_ROOT_ID, ROOT_ID)
            .add(Root.COLUMN_DOCUMENT_ID, DOC_ROOT)
            .add(Root.COLUMN_TITLE, "Maktabatuna CI Fixtures")
            .add(Root.COLUMN_FLAGS, Root.FLAG_LOCAL_ONLY)
            .add(Root.COLUMN_MIME_TYPES, "*/*")
        return result
    }

    override fun queryDocument(documentId: String, projection: Array<out String>?): Cursor {
        val result = MatrixCursor(projection ?: defaultDocProjection)
        val f = safeFile(documentId)
        if (!f.exists()) throw FileNotFoundException("Missing doc: $documentId")
        result.newRow()
            .add(Document.COLUMN_DOCUMENT_ID, documentId)
            .add(Document.COLUMN_MIME_TYPE, if (f.isDirectory) Document.MIME_TYPE_DIR else mimeFor(f))
            .add(Document.COLUMN_DISPLAY_NAME, f.name)
            .add(Document.COLUMN_LAST_MODIFIED, f.lastModified())
            .add(Document.COLUMN_FLAGS, 0)
            .add(Document.COLUMN_SIZE, f.length())
        return result
    }

    override fun queryChildDocuments(
        parentDocumentId: String,
        projection: Array<out String>?,
        sortOrder: String?
    ): Cursor {
        val result = MatrixCursor(projection ?: defaultDocProjection)
        val parent = safeFile(parentDocumentId)
        val children = parent.listFiles()?.sortedBy { it.name } ?: emptyList()
        for (child in children) {
            val childId = if (parentDocumentId == DOC_ROOT) child.name else "$parentDocumentId/${child.name}"
            result.newRow()
                .add(Document.COLUMN_DOCUMENT_ID, childId)
                .add(Document.COLUMN_MIME_TYPE, if (child.isDirectory) Document.MIME_TYPE_DIR else mimeFor(child))
                .add(Document.COLUMN_DISPLAY_NAME, child.name)
                .add(Document.COLUMN_LAST_MODIFIED, child.lastModified())
                .add(Document.COLUMN_FLAGS, 0)
                .add(Document.COLUMN_SIZE, child.length())
        }
        return result
    }

    override fun openDocument(
        documentId: String,
        mode: String,
        signal: CancellationSignal?
    ): ParcelFileDescriptor {
        val f = safeFile(documentId)
        if (!f.exists()) throw FileNotFoundException("Missing doc: $documentId")
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY)
    }
}
