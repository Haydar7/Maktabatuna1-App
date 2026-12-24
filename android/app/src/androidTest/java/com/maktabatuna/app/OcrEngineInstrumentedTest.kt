package com.maktabatuna.app

import android.content.ComponentCallbacks2
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.maktabatuna.app.ocr.OcrDatabase
import com.maktabatuna.app.ocr.OcrEngineConfig
import com.maktabatuna.app.ocr.OcrExecutionBackend
import com.maktabatuna.app.ocr.OcrProcessingProfile
import com.maktabatuna.app.ocr.OcrRuntime
import com.maktabatuna.app.ocr.OcrSourceType
import com.maktabatuna.app.ocr.PageSourceFactory
import com.maktabatuna.app.ocr.PageSourceRef
import com.maktabatuna.app.ocr.StageResult
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileOutputStream

/**
 * Real on-emulator instrumentation test for Maktabatuna's native offline OCR engine
 * (`waraqa-v1` INT8 via onnxruntime-android) and SQLite/FTS5 persistence (`maktabatuna_ocr.db` v3).
 */
@RunWith(AndroidJUnit4::class)
class OcrEngineInstrumentedTest {

    private lateinit var ctx: Context
    private lateinit var tempImage: File
    private val testBookKey = "__ci_ocr_test_book__"

    @Before
    fun setUp() {
        ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val dir = File(ctx.cacheDir, "mkt_test_saf_fixtures").apply { mkdirs() }
        tempImage = File(dir, "arabic_ocr_sample.png")
        // Render a crisp real Arabic sentence onto a white page so OCR runs against real pixels
        val bmp = Bitmap.createBitmap(1024, 320, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        canvas.drawColor(Color.WHITE)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.BLACK
            textSize = 56f
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText("بسم الله الرحمن الرحيم", 960f, 120f, paint)
        canvas.drawText("مكتبتنا قارئ عربي محلي", 960f, 220f, paint)
        FileOutputStream(tempImage).use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        bmp.recycle()
    }

    @After
    fun tearDown() {
        if (OcrRuntime.isInitialized()) {
            OcrRuntime.database.deleteBookResults(testBookKey)
            OcrRuntime.database.deleteBookJobs(testBookKey)
        }
        if (tempImage.exists()) tempImage.delete()
    }

    @Test
    fun ocrManifestPipelineFts5AndUserEditWorkEndToEnd() = runBlocking {
        val cfg = OcrEngineConfig(
            requestedBackend = OcrExecutionBackend.CPU,
            p3BackgroundEnabled = false,
            intraOpThreads = 2
        )
        OcrRuntime.init(ctx, cfg)

        // 1. Verify bundled waraqa-v1 manifest parses and loads SHA-256 verified ONNX models
        val specRes = OcrRuntime.modelManager.loadDefaultSpecFromAssets()
        assertTrue("Failed to load waraqa-v1 manifest: $specRes", specRes is StageResult.Ok)

        // 2. Run REAL 12-stage OCR pipeline off main thread against real PNG file URI via TestDocumentsProvider
        val docUri: Uri = Uri.fromFile(tempImage)
        // Use TestDocumentsProvider content:// URI when androidTest provider is active
        val contentUri = TestDocumentsProvider.docUri(tempImage.name)
        val ref = PageSourceRef(
            bookKey = testBookKey,
            sourceUri = contentUri,
            sourceType = OcrSourceType.SINGLE_IMAGE
        )
        val result = try {
            PageSourceFactory.open(ctx, ref).use { src ->
                OcrRuntime.pipeline.processPage(
                    source = src,
                    pageNo = 1,
                    profile = OcrProcessingProfile.CLEAN_PRINT,
                    config = cfg
                )
            }
        } catch (se: SecurityException) {
            // Fallback to direct FileProvider-free check if provider access denied under isolated uid
            throw AssertionError("TestDocumentsProvider URI inaccessible ($contentUri, fallback=$docUri): ${se.message}", se)
        }

        assertTrue("OCR pipeline failed: $result", result is StageResult.Ok)
        val output = (result as StageResult.Ok).value
        assertEquals(testBookKey, output.identity.bookKey)
        assertTrue("Expected positive image dimensions", output.imageWidth > 0 && output.imageHeight > 0)

        // 3. Persist atomically into maktabatuna_ocr.db v3 and verify read-back + FTS5 + user edit
        val pageId = OcrRuntime.database.commitPageAtomic(output)
        assertTrue("commitPageAtomic must return valid rowId", pageId > 0L)

        val stored = OcrRuntime.database.getActivePage(testBookKey, 1)
        assertNotNull("Committed OCR page must be readable back", stored)
        assertEquals(OcrDatabase.DB_VERSION, 3)

        val editedText = "نص معدّل للاختبار مكتبتنا"
        assertTrue("saveUserEdit must succeed", OcrRuntime.database.saveUserEdit(testBookKey, 1, editedText))
        val afterEdit = OcrRuntime.database.getActivePage(testBookKey, 1)
        assertNotNull(afterEdit)
        assertTrue("isUserEdited must persist", afterEdit!!.isUserEdited)
        assertEquals(editedText, afterEdit.effectiveText)

        // 4. Verify Arabic search works (FTS5 preferred; fallback handled transparently)
        val hits = OcrRuntime.database.searchFts("مكتبتنا", testBookKey, "all", 10)
        assertTrue("Search must locate user-edited Arabic text (fts5=${OcrRuntime.database.isFts5Available()})", hits.isNotEmpty())

        // 5. Verify DB survives close/reopen without losing records
        val statsBefore = OcrRuntime.database.getStorageStats()
        assertTrue("processedPages must be >= 1", statsBefore.processedPages >= 1)
        val reopenedDb = OcrDatabase(ctx)
        try {
            val reloaded = reopenedDb.getActivePage(testBookKey, 1)
            assertNotNull("Record must persist across OcrDatabase reopen", reloaded)
            assertEquals(editedText, reloaded!!.effectiveText)
        } finally {
            reopenedDb.close()
        }

        // 6. Verify memory pressure handler does not crash or drop DB data
        OcrRuntime.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL)
        assertNotNull(OcrRuntime.database.getActivePage(testBookKey, 1))
    }
}
