package com.maktabatuna.app.ocr

import android.content.Context

/**
 * Single process-wide wiring owner for Maktabatuna's native OCR subsystem.
 * Guarantees exactly one ModelManager, one OcrDatabase, one ResourceCoordinator,
 * one OcrPipeline, and one OcrJobManager exist across the process lifecycle.
 *
 * NOTE: Deliberately does NOT attach any automatic background indexing or WebView UI
 * in Phase 5. Ready for controlled wiring after Gate 0 hardware verification.
 */
object OcrRuntime {

    @Volatile private var initialized = false
    @Volatile private var activeConfig: OcrEngineConfig = OcrEngineConfig()

    lateinit var modelManager: OcrModelManager
        private set
    lateinit var database: OcrDatabase
        private set
    lateinit var resourceCoordinator: OcrResourceCoordinator
        private set
    lateinit var pipeline: OcrPipeline
        private set
    lateinit var jobManager: OcrJobManager
        private set

    @Synchronized
    fun init(context: Context, config: OcrEngineConfig = OcrEngineConfig()) {
        if (initialized) return
        val appCtx = context.applicationContext
        activeConfig = config
        modelManager = OcrModelManager(appCtx)
        database = OcrDatabase(appCtx)
        resourceCoordinator = OcrResourceCoordinator(appCtx, config)
        pipeline = OcrPipeline(modelManager, database, resourceCoordinator)
        jobManager = OcrJobManager(appCtx, config, modelManager, database, resourceCoordinator, pipeline)
        initialized = true
    }

    fun isInitialized(): Boolean = initialized

    fun getConfig(): OcrEngineConfig = activeConfig

    @Synchronized
    fun updateConfig(newConfig: OcrEngineConfig) {
        activeConfig = newConfig
        if (initialized) {
            resourceCoordinator.updateConfig(newConfig)
            jobManager.updateConfig(newConfig)
        }
    }

    fun onTrimMemory(level: Int) {
        if (!initialized) return
        jobManager.onTrimMemory(level)
    }

    @Synchronized
    fun shutdown() {
        if (!initialized) return
        jobManager.shutdown()
        database.close()
        initialized = false
    }
}
