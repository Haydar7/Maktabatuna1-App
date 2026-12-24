package com.maktabatuna.app.ai

/**
 * Safe JNI wrapper for `libmaktabatuna_llama.so`.
 * If the native library was not compiled into this APK (e.g. llama.cpp source not fetched),
 * `isAvailable` stays `false` and the app continues running normally without crashing.
 */
object LlamaNativeBridge {

    interface TokenCallback {
        /** Return false to abort generation immediately. */
        fun onToken(piece: String): Boolean
    }

    val isAvailable: Boolean
    val loadError: String?

    init {
        var ok = false
        var err: String? = null
        try {
            System.loadLibrary("maktabatuna_llama")
            ok = true
        } catch (t: UnsatisfiedLinkError) {
            err = t.message ?: "libmaktabatuna_llama.so not bundled"
        } catch (t: Throwable) {
            err = t.message ?: "Native library load failed"
        }
        isAvailable = ok
        loadError = err
    }

    external fun nativeInit(nativeLibDir: String)
    external fun nativeSystemInfo(): String
    external fun nativeLoadModel(
        path: String,
        nCtx: Int,
        nBatch: Int,
        nThreads: Int,
        nThreadsBatch: Int,
        kvType: String,
        loadMode: String
    ): Int

    external fun nativeUnloadModel()
    external fun nativeClearMemory()
    external fun nativeCancel()
    external fun nativeSetThreads(nThreads: Int, nThreadsBatch: Int)

    /**
     * Deadlock-free cached metadata/capabilities snapshot.
     * Safe to call concurrently while nativeGenerate is running.
     */
    external fun nativeGetModelInfo(): String

    /**
     * Multi-turn generation with real llama.cpp sampling controls.
     * Return codes: 0 = stop/eog, 1 = cancelled, 2 = length limit, 3 = stop sequence matched, <0 = error.
     */
    external fun nativeGenerate(
        messagesJson: String,
        maxTokens: Int,
        temp: Float,
        topP: Float,
        topK: Int,
        minP: Float,
        repeatPenalty: Float,
        repeatLastN: Int,
        stopSequencesJson: String,
        callback: TokenCallback
    ): Int

    external fun nativeShutdown()
}
