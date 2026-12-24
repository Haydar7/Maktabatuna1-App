package com.maktabatuna.app.ai

/**
 * Pure contracts and adaptive hardware policy for Maktabatuna's Local-Only llama.cpp engine.
 * Zero Android Context, network, or JNI singletons inside this file — safe for JVM unit testing.
 */
enum class LlamaEngineState(val wireValue: String) {
    UNINITIALIZED("uninitialized"),
    NATIVE_UNAVAILABLE("native_unavailable"),
    IDLE("idle"),
    LOADING("loading"),
    READY("ready"),
    GENERATING("generating"),
    PAUSED_THERMAL("paused_thermal"),
    PAUSED_MEMORY("paused_memory"),
    ERROR("error")
}

enum class LlamaKvCacheType(val wireValue: String) {
    AUTO("auto"),
    Q4_0("q4_0"),
    Q8_0("q8_0"),
    F16("f16");

    companion object {
        fun fromWire(raw: String?): LlamaKvCacheType =
            entries.firstOrNull { it.wireValue.equals(raw?.trim(), ignoreCase = true) } ?: AUTO
    }
}

enum class LlamaLoadMode(val wireValue: String) {
    MMAP("mmap"),
    AUTO("auto"),
    NONE("none");

    companion object {
        fun fromWire(raw: String?): LlamaLoadMode =
            entries.firstOrNull { it.wireValue.equals(raw?.trim(), ignoreCase = true) } ?: MMAP
    }
}

enum class LlamaTaskRole(val wireValue: String) {
    DEFAULT("default"),
    READER("reader"),
    ANALYSIS("analysis"),
    SUMMARIZATION("summarization"),
    QA("qa")
}

data class LlamaChatMessage(
    val role: String, // "system" | "user" | "assistant"
    val content: String
)

data class LlamaGenerationOptions(
    val maxTokens: Int = 512,
    val temperature: Float = 0.3f,
    val topP: Float = 0.9f,
    val topK: Int = 40,
    val minP: Float = 0.05f,
    val repeatPenalty: Float = 1.1f,
    val repeatLastN: Int = 64,
    val stopSequences: List<String> = emptyList(),
    val timeoutMs: Long = 180_000L
)

data class LlamaGenerationResult(
    val statusCode: Int, // 0=stop/eog, 1=cancelled, 2=length, 3=stop_sequence
    val finishReason: String,
    val elapsedMs: Long,
    val ttftMs: Long,
    val emittedChunks: Int,
    val charCount: Int,
    val cancelled: Boolean
)

data class LlamaConfig(
    val contextSize: Int = 0, // 0 = auto from adaptive device profile
    val batchSize: Int = 0,   // 0 = auto from adaptive device profile
    val threads: Int = 0,     // 0 = auto from adaptive device profile
    val kvCacheType: LlamaKvCacheType = LlamaKvCacheType.AUTO,
    val loadMode: LlamaLoadMode = LlamaLoadMode.MMAP,
    val idleUnloadMs: Long = 180_000L, // 3 minutes idle auto-unload
    val yieldOnTtsPlayback: Boolean = true
)

data class AdaptiveDeviceProfile(
    val totalRamMb: Long,
    val availRamMb: Long,
    val cpuCount: Int,
    val perfCoreCount: Int,
    val recommendedContextSize: Int,
    val recommendedBatchSize: Int,
    val recommendedThreads: Int,
    val recommendedThreadsBatch: Int,
    val recommendedKvCache: LlamaKvCacheType,
    val maxSafeModelBytes: Long,
    val deviceTier: String, // "limited" | "balanced" | "high"
    val warningAr: String?
)

data class GgufMetadata(
    val magicValid: Boolean,
    val ggufVersion: Int,
    val tensorCount: Long,
    val kvCount: Long,
    val fileSizeBytes: Long,
    val architecture: String,
    val name: String,
    val sizeLabel: String,
    val fileTypeCode: Int,
    val quantizationLabel: String,
    val contextLength: Int,
    val tokenizerModel: String,
    val hasChatTemplate: Boolean,
    val supportsToolTemplate: Boolean,
    val estimatedRamMbAt2k: Long,
    val blockCount: Int = 0,
    val headCount: Int = 0,
    val headCountKv: Int = 0,
    val embeddingLength: Int = 0,
    val keyLength: Int = 0,
    val valueLength: Int = 0,
    val estimatedRamMbAt4k: Long = 0L
)

data class InstalledModelRecord(
    val id: String,
    val displayName: String,
    val fileName: String,
    val internalPath: String,
    val sourceUri: String?,
    val sizeBytes: Long,
    val sha256: String,
    val headerSha256: String,
    val importedAtMs: Long,
    val metadata: GgufMetadata,
    val isDefault: Boolean = false
)

object LlamaPolicy {
    private const val MIN_HEADROOM_MB = 1536L

    /**
     * Maps GGUF `general.file_type` integer code to a human-readable quantization tag.
     * Based on llama.h `enum llama_ftype`.
     */
    fun fileTypeToLabel(code: Int): String = when (code) {
        0 -> "F32"
        1 -> "F16"
        2 -> "Q4_0"
        3 -> "Q4_1"
        7 -> "Q8_0"
        8 -> "Q5_0"
        9 -> "Q5_1"
        10 -> "Q2_K"
        11 -> "Q3_K_S"
        12 -> "Q3_K_M"
        13 -> "Q3_K_L"
        14 -> "Q4_K_S"
        15 -> "Q4_K_M"
        16 -> "Q5_K_S"
        17 -> "Q5_K_M"
        18 -> "Q6_K"
        19 -> "IQ2_XXS"
        20 -> "IQ2_XS"
        21 -> "Q2_K_S"
        22 -> "IQ3_XS"
        23 -> "IQ3_XXS"
        24 -> "IQ1_S"
        25 -> "IQ4_NL"
        26 -> "IQ3_S"
        27 -> "IQ3_M"
        28 -> "IQ2_S"
        29 -> "IQ2_M"
        30 -> "IQ4_XS"
        31 -> "IQ1_M"
        32 -> "BF16"
        else -> if (code >= 0) "FTYPE_$code" else "UNKNOWN"
    }

    /**
     * Estimates KV cache bytes per token using real GGUF GQA/MHA dimensions when available:
     *   bytes/token = block_count * head_count_kv * (key_length + value_length) * block_bytes/32
     * Falls back to conservative fixed per-token estimates when architecture metadata is absent.
     */
    fun estimateKvBytesPerToken(
        kvType: LlamaKvCacheType,
        blockCount: Int = 0,
        headCount: Int = 0,
        headCountKv: Int = 0,
        embeddingLength: Int = 0,
        keyLength: Int = 0,
        valueLength: Int = 0
    ): Long {
        val resolvedKvHeads = when {
            headCountKv > 0 -> headCountKv
            headCount > 0 -> headCount
            else -> 0
        }
        val resolvedKeyDim = when {
            keyLength > 0 -> keyLength
            headCount > 0 && embeddingLength > 0 -> (embeddingLength / headCount).coerceAtLeast(1)
            else -> 0
        }
        val resolvedValDim = if (valueLength > 0) valueLength else resolvedKeyDim

        if (blockCount > 0 && resolvedKvHeads > 0 && resolvedKeyDim > 0) {
            val elementsPerToken = blockCount.toLong() * resolvedKvHeads.toLong() * (resolvedKeyDim.toLong() + resolvedValDim.toLong())
            // GGML block sizes: Q4_0 = 18 B / 32 elems, Q8_0 = 34 B / 32 elems, F16 = 2 B / elem
            return when (kvType) {
                LlamaKvCacheType.Q4_0 -> (elementsPerToken * 18L + 31L) / 32L
                LlamaKvCacheType.Q8_0, LlamaKvCacheType.AUTO -> (elementsPerToken * 34L + 31L) / 32L
                LlamaKvCacheType.F16 -> elementsPerToken * 2L
            }
        }
        return when (kvType) {
            LlamaKvCacheType.Q4_0 -> 56_000L
            LlamaKvCacheType.Q8_0, LlamaKvCacheType.AUTO -> 104_000L
            LlamaKvCacheType.F16 -> 196_000L
        }
    }

    /**
     * Estimates total runtime RAM required (MB) for a GGUF file at target context size.
     * Weights (mmap still pages active weights into RAM) + KV cache (GQA-aware) + compute overhead.
     */
    fun estimateRuntimeRamMb(
        fileSizeBytes: Long,
        contextSize: Int,
        kvType: LlamaKvCacheType,
        meta: GgufMetadata? = null
    ): Long {
        val weightsMb = (fileSizeBytes / (1024L * 1024L)).coerceAtLeast(1L)
        val kvBytesPerToken = estimateKvBytesPerToken(
            kvType = kvType,
            blockCount = meta?.blockCount ?: 0,
            headCount = meta?.headCount ?: 0,
            headCountKv = meta?.headCountKv ?: 0,
            embeddingLength = meta?.embeddingLength ?: 0,
            keyLength = meta?.keyLength ?: 0,
            valueLength = meta?.valueLength ?: 0
        )
        val kvMb = (kvBytesPerToken * contextSize.coerceIn(512, 8192)) / (1024L * 1024L)
        val computeOverheadMb = 256L
        return weightsMb + kvMb + computeOverheadMb
    }

    /**
     * Conservative memory admission check that NEVER silently passes when availRamMb == 0.
     */
    fun checkRamSafety(
        totalRamMb: Long,
        availRamMb: Long,
        estimatedRequiredMb: Long,
        safetyMarginMb: Long = 256L
    ): Pair<Boolean, String> {
        val needed = estimatedRequiredMb + safetyMarginMb
        if (availRamMb > 0L) {
            return if (availRamMb >= needed) true to "exact_available"
            else false to "LOW_MEMORY: الذاكرة المتاحة ($availRamMb MB) أقل من المطلوب ($needed MB)."
        }
        if (totalRamMb > 0L) {
            val conservativeBudget = (totalRamMb * 60L) / 100L
            return if (conservativeBudget >= needed) true to "estimated_from_total"
            else false to "LOW_MEMORY: تقدير الذاكرة الآمنة ($conservativeBudget MB من أصل $totalRamMb MB) أقل من المطلوب ($needed MB)."
        }
        return true to "unknown_ram"
    }

    /**
     * Computes conservative, adaptive defaults from actual device RAM & CPU topology.
     */
    fun computeAdaptiveProfile(totalRamMb: Long, availRamMb: Long, cpuCount: Int, perfCores: Int): AdaptiveDeviceProfile {
        val safeCpus = cpuCount.coerceAtLeast(1)
        val safePerf = perfCores.coerceIn(1, safeCpus)
        val maxSafeModelMb = (totalRamMb - MIN_HEADROOM_MB).coerceAtLeast(512L)
        val maxSafeBytes = maxSafeModelMb * 1024L * 1024L

        return when {
            totalRamMb < 3600L -> AdaptiveDeviceProfile(
                totalRamMb = totalRamMb,
                availRamMb = availRamMb,
                cpuCount = safeCpus,
                perfCoreCount = safePerf,
                recommendedContextSize = 1024,
                recommendedBatchSize = 128,
                recommendedThreads = safePerf.coerceIn(1, 2),
                recommendedThreadsBatch = safePerf.coerceIn(1, 2),
                recommendedKvCache = LlamaKvCacheType.Q4_0,
                maxSafeModelBytes = minOf(maxSafeBytes, 1_100L * 1024L * 1024L),
                deviceTier = "limited",
                warningAr = "ذاكرة الجهاز محدودة (< 3.6 جيجابايت). يُنصح بنماذج صغيرة جداً (≤ 1B Q4_0/Q4_K_M) وسياق 1024 لتفادي إغلاق التطبيق."
            )
            totalRamMb < 5600L -> AdaptiveDeviceProfile(
                totalRamMb = totalRamMb,
                availRamMb = availRamMb,
                cpuCount = safeCpus,
                perfCoreCount = safePerf,
                recommendedContextSize = 2048,
                recommendedBatchSize = 256,
                recommendedThreads = safePerf.coerceIn(2, 4),
                recommendedThreadsBatch = safePerf.coerceIn(2, 4),
                recommendedKvCache = LlamaKvCacheType.Q8_0,
                maxSafeModelBytes = minOf(maxSafeBytes, 2_200L * 1024L * 1024L),
                deviceTier = "balanced",
                warningAr = null
            )
            totalRamMb < 8200L -> AdaptiveDeviceProfile(
                totalRamMb = totalRamMb,
                availRamMb = availRamMb,
                cpuCount = safeCpus,
                perfCoreCount = safePerf,
                recommendedContextSize = 2048,
                recommendedBatchSize = 256,
                recommendedThreads = safePerf.coerceIn(2, 4),
                recommendedThreadsBatch = safePerf.coerceIn(3, 6),
                recommendedKvCache = LlamaKvCacheType.Q8_0,
                maxSafeModelBytes = minOf(maxSafeBytes, 3_600L * 1024L * 1024L),
                deviceTier = "balanced",
                warningAr = null
            )
            else -> AdaptiveDeviceProfile(
                totalRamMb = totalRamMb,
                availRamMb = availRamMb,
                cpuCount = safeCpus,
                perfCoreCount = safePerf,
                recommendedContextSize = 4096,
                recommendedBatchSize = 512,
                recommendedThreads = safePerf.coerceIn(2, 6),
                recommendedThreadsBatch = safePerf.coerceIn(4, 6),
                recommendedKvCache = LlamaKvCacheType.Q8_0,
                maxSafeModelBytes = minOf(maxSafeBytes, 5_500L * 1024L * 1024L),
                deviceTier = "high",
                warningAr = null
            )
        }
    }
}
