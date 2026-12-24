package com.maktabatuna.app

import android.content.ComponentCallbacks2
import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.maktabatuna.app.ai.GgufMetadataReader
import com.maktabatuna.app.ai.LlamaChatMessage
import com.maktabatuna.app.ai.LlamaGenerationOptions
import com.maktabatuna.app.ai.LlamaNativeBridge
import com.maktabatuna.app.ai.LlamaRuntime
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * Real JNI & C++ instrumentation test for `libmaktabatuna_llama.so` (`llama.cpp v1.2.0`).
 *
 * Tests:
 * 1. Native library loads cleanly (`LlamaNativeBridge.isAvailable == true`).
 * 2. `nativeSystemInfo()` returns valid JSON hardware/ABI capabilities.
 * 3. Corrupt / non-GGUF file is rejected cleanly by both `GgufMetadataReader` and `nativeLoadModel`.
 * 4. If a real test GGUF model is provided (default `/data/local/tmp/maktabatuna-test.gguf`
 *    or `-e testGgufPath ...`), executes REAL load -> generate -> cancel -> clearMemory -> unload.
 *    Passes `-e requireGgufModel true` in CI so a missing test model fails loudly instead of skipping.
 */
@RunWith(AndroidJUnit4::class)
class LlamaEngineInstrumentedTest {

    private lateinit var ctx: Context
    private lateinit var corruptFile: File

    @Before
    fun setUp() {
        ctx = InstrumentationRegistry.getInstrumentation().targetContext
        LlamaRuntime.init(ctx)
        corruptFile = File(ctx.cacheDir, "ci_corrupt_not_gguf.gguf")
        corruptFile.writeBytes("NOT_A_REAL_GGUF_FILE_PAYLOAD_1234567890".toByteArray())
    }

    @After
    fun tearDown() {
        if (LlamaNativeBridge.isAvailable) {
            try { LlamaNativeBridge.nativeUnloadModel() } catch (_: Throwable) {}
        }
        if (corruptFile.exists()) corruptFile.delete()
    }

    @Test
    fun nativeLibraryLoadsAndReportsValidSystemInfo() {
        assertTrue(
            "libmaktabatuna_llama.so failed to load: ${LlamaNativeBridge.loadError}",
            LlamaNativeBridge.isAvailable
        )
        LlamaNativeBridge.nativeInit(ctx.applicationInfo?.nativeLibraryDir ?: "")
        val infoStr = LlamaNativeBridge.nativeSystemInfo()
        assertTrue("nativeSystemInfo() must return non-empty JSON", infoStr.isNotBlank())
        val obj = JSONObject(infoStr)
        assertNotNull("JSON must parse cleanly", obj)
    }

    @Test
    fun corruptGgufIsRejectedSafelyWithoutCrash() {
        assertTrue(LlamaNativeBridge.isAvailable)
        var readerRejected = false
        try {
            GgufMetadataReader.readFromFile(corruptFile)
        } catch (_: Throwable) {
            readerRejected = true
        }
        assertTrue("GgufMetadataReader must reject non-GGUF magic", readerRejected)

        val rc = LlamaNativeBridge.nativeLoadModel(
            corruptFile.absolutePath,
            512,
            128,
            2,
            2,
            "f16",
            "mmap"
        )
        assertTrue("nativeLoadModel must return < 0 on corrupt file (got $rc)", rc < 0)
    }

    @Test
    fun realTinyGgufLoadGenerateCancelClearUnload() {
        assertTrue(LlamaNativeBridge.isAvailable)
        val args = InstrumentationRegistry.getArguments()
        val ggufPath = args.getString("testGgufPath") ?: "/data/local/tmp/maktabatuna-test.gguf"
        val requireModel = args.getString("requireGgufModel")?.equals("true", ignoreCase = true) == true
        val modelFile = File(ggufPath)

        if (!modelFile.exists() || !modelFile.canRead()) {
            if (requireModel) {
                fail("Required CI test GGUF model missing or unreadable at $ggufPath")
            }
            // Local manual runs without pushed test GGUF skip only the real-inference assertion
            return
        }

        // 1. Parse real GGUF header metadata
        val meta = GgufMetadataReader.readFromFile(modelFile)
        assertTrue("GGUF version must be >= 2", meta.ggufVersion >= 2)
        assertTrue("Tensor count must be > 0", meta.tensorCount > 0)

        // 2. Real native load
        val loadRc = LlamaNativeBridge.nativeLoadModel(
            modelFile.absolutePath,
            512,
            128,
            2,
            2,
            "f16",
            "mmap"
        )
        assertEquals("nativeLoadModel failed with rc=$loadRc on ${modelFile.name}", 0, loadRc)

        val modelInfo = JSONObject(LlamaNativeBridge.nativeGetModelInfo())
        assertTrue("Model info JSON must be non-empty", modelInfo.length() > 0)

        // 3. Real token generation (short cap for CI speed)
        val outBuf = StringBuilder()
        val tokenCount = AtomicInteger(0)
        val genRc = LlamaNativeBridge.nativeGenerate(
            messagesJson = """[{"role":"user","content":"Once upon a time"}]""",
            maxTokens = 16,
            temp = 0.0f,
            topP = 0.9f,
            topK = 20,
            minP = 0.05f,
            repeatPenalty = 1.05f,
            repeatLastN = 32,
            stopSequencesJson = "[]",
            callback = object : LlamaNativeBridge.TokenCallback {
                override fun onToken(piece: String): Boolean {
                    outBuf.append(piece)
                    tokenCount.incrementAndGet()
                    return true
                }
            }
        )
        assertTrue("nativeGenerate returned error rc=$genRc", genRc in 0..3)
        assertTrue("Expected at least 1 generated token (got ${tokenCount.get()}, text='$outBuf')", tokenCount.get() >= 1)

        // 4. Real cancellation via callback returning false
        val cancelLatch = CountDownLatch(1)
        val sawCancel = AtomicBoolean(false)
        val errRef = AtomicReference<Throwable?>(null)
        val worker = Thread {
            try {
                val rc = LlamaNativeBridge.nativeGenerate(
                    messagesJson = """[{"role":"user","content":"Tell a very long story about a library."}]""",
                    maxTokens = 128,
                    temp = 0.2f,
                    topP = 0.9f,
                    topK = 40,
                    minP = 0.05f,
                    repeatPenalty = 1.1f,
                    repeatLastN = 32,
                    stopSequencesJson = "[]",
                    callback = object : LlamaNativeBridge.TokenCallback {
                        private var seen = 0
                        override fun onToken(piece: String): Boolean {
                            seen++
                            return seen < 2
                        }
                    }
                )
                sawCancel.set(rc == 1 || rc == 0 || rc == 3)
            } catch (t: Throwable) {
                errRef.set(t)
            } finally {
                cancelLatch.countDown()
            }
        }
        worker.start()
        assertTrue("Cancelled generation timed out", cancelLatch.await(30, TimeUnit.SECONDS))
        if (errRef.get() != null) throw errRef.get()!!
        assertTrue("Expected clean cancel/stop return code", sawCancel.get())

        // 5. Clear KV memory + trimMemory + unload
        LlamaNativeBridge.nativeClearMemory()
        LlamaRuntime.onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL)
        LlamaNativeBridge.nativeUnloadModel()

        // Verify LlamaRuntime status stays healthy & deadlock-free
        val st = LlamaRuntime.getStatusJson()
        assertTrue("Status JSON must report nativeAvailable=true", st.optBoolean("nativeAvailable", false))
    }
}
