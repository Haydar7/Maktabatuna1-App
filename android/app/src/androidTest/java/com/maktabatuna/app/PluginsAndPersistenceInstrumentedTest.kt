package com.maktabatuna.app

import android.content.ComponentCallbacks2
import android.content.Context
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.maktabatuna.app.ocr.OcrDatabase
import com.maktabatuna.app.ocr.OcrSourceType
import com.maktabatuna.app.ocr.PageSourceRef
import com.maktabatuna.app.ocr.SafUriPermissionHelper
import com.maktabatuna.app.plugins.MaktabatunaTtsService
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Tests native plugin contracts, SAF content:// reading via TestDocumentsProvider,
 * FileProvider export path constraints, TTS service state safety, and OcrDatabase
 * durability across reopen & memory trim events.
 */
@RunWith(AndroidJUnit4::class)
class PluginsAndPersistenceInstrumentedTest {

    private lateinit var ctx: Context
    private lateinit var sampleFile: File

    @Before
    fun setUp() {
        ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val dir = File(ctx.cacheDir, "mkt_test_saf_fixtures").apply { mkdirs() }
        sampleFile = File(dir, "saf_range_sample.txt")
        sampleFile.writeText("مكتبتنا-بداية|0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ|مكتبتنا-نهاية")
    }

    @After
    fun tearDown() {
        if (sampleFile.exists()) sampleFile.delete()
    }

    @Test
    fun safReadsContentUriAndComputesStableFingerprint() {
        val uri: Uri = TestDocumentsProvider.docUri(sampleFile.name)
        assertTrue("TestDocumentsProvider URI must exist", SafUriPermissionHelper.checkExists(ctx, uri))
        val (size, fp1) = SafUriPermissionHelper.computeSourceFingerprint(ctx.contentResolver, uri)
        val (size2, fp2) = SafUriPermissionHelper.computeSourceFingerprint(ctx.contentResolver, uri)
        assertEquals(sampleFile.length(), size)
        assertEquals(size, size2)
        assertTrue("Fingerprint must be non-empty", fp1.isNotBlank())
        assertEquals("Fingerprint must be deterministic", fp1, fp2)

        // Verify partial byte reading matches exact payload
        ctx.contentResolver.openInputStream(uri)?.use { ins ->
            val buf = ins.readBytes()
            assertEquals(sampleFile.readText(), String(buf, Charsets.UTF_8))
        } ?: error("openInputStream returned null for $uri")
    }

    @Test
    fun fileProviderSharedExportsDirectoryMatchesManifestConfig() {
        val exportDir = File(ctx.cacheDir, "shared_exports").apply { mkdirs() }
        val tmp = File(exportDir, "ci_export_check.txt")
        try {
            tmp.writeText("ok")
            val authority = "${ctx.packageName}.fileprovider"
            val sharedUri = androidx.core.content.FileProvider.getUriForFile(ctx, authority, tmp)
            assertEquals("content", sharedUri.scheme)
            assertEquals(authority, sharedUri.authority)
        } finally {
            tmp.delete()
        }
    }

    @Test
    fun ocrDatabaseSourceMetadataPersistsAcrossCloseAndReopen() {
        val key = "__ci_db_persist_test__"
        val uri = TestDocumentsProvider.docUri(sampleFile.name)
        val db1 = OcrDatabase(ctx)
        try {
            db1.upsertSource(
                PageSourceRef(key, uri, OcrSourceType.SINGLE_IMAGE, sampleFile.length(), "ci-fp-1"),
                sizeBytes = sampleFile.length(),
                fingerprint = "ci-fp-1",
                pageCount = 1,
                status = "active"
            )
        } finally {
            db1.close()
        }

        val db2 = OcrDatabase(ctx)
        try {
            val loaded = db2.getSource(key)
            assertNotNull("Stored source must survive DB close/reopen", loaded)
            assertEquals("ci-fp-1", loaded!!.contentFingerprint)
            assertEquals(sampleFile.length(), loaded.sizeBytes)
            assertEquals(1, loaded.pageCount)
            assertEquals(OcrDatabase.DB_VERSION, 3)
            // Cleanup only the synthetic CI key
            db2.writableDatabase.delete("ocr_sources", "book_key = ?", arrayOf(key))
        } finally {
            db2.close()
        }
    }

    @Test
    fun ttsServiceDefaultsIdleAndTrimMemorySafe() {
        assertFalse("TTS service should not report active playback before play()", MaktabatunaTtsService.isActivelyPlaying)
        // Verify trimMemory callback on MainActivity companion runtimes does not throw
        com.maktabatuna.app.ocr.OcrRuntime.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW)
        com.maktabatuna.app.ai.LlamaRuntime.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW)
    }
}
