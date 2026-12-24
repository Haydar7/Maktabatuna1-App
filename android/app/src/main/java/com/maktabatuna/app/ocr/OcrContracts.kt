package com.maktabatuna.app.ocr

import android.net.Uri
import java.security.MessageDigest

/**
 * Canonical data contracts for the native Maktabatuna OCR subsystem (Architecture v2.0).
 * Pure contracts only — no Android Context or ONNX runtime singletons inside this file.
 */
enum class OcrEngineState {
    UNINITIALIZED,
    LOADING,
    READY,
    PAUSED,
    ERROR_DISABLED
}

enum class OcrExecutionBackend(val label: String) {
    /** Experimental / configurable options — do NOT hardcode a final winner before Gate 0 on ARM64. */
    CPU("CPU"),
    XNNPACK("XNNPACK"),
    NNAPI("NNAPI")
}

enum class OcrPriority(val rank: Int) {
    /** Active open page or explicit copy-page request. Never silently dropped during TTS. */
    P0_ACTIVE_PAGE(0),

    /** Pages requested progressively during user search. */
    P1_SEARCH(1),

    /** Explicit user request to prepare/index a specific book. */
    P2_USER_BOOK(2),

    /** Full background library indexing — MUST remain disabled by default. */
    P3_BACKGROUND_ALL(3)
}

enum class OcrJobStatus(val dbValue: String) {
    QUEUED("queued"),
    RUNNING("running"),
    PAUSED("paused"),
    SUCCEEDED("succeeded"),
    FAILED("failed"),
    CANCELLED("cancelled");

    companion object {
        fun fromDb(raw: String?): OcrJobStatus =
            entries.firstOrNull { it.dbValue == raw } ?: QUEUED
    }
}

enum class OcrPageStatus(val dbValue: String) {
    SUCCEEDED("succeeded"),
    LOW_CONFIDENCE("low_confidence"),
    EMPTY_PAGE("empty_page"),
    FAILED("failed");

    companion object {
        fun fromDb(raw: String?): OcrPageStatus =
            entries.firstOrNull { it.dbValue == raw } ?: FAILED
    }
}

enum class OcrPauseReason(val dbValue: String) {
    NONE("none"),
    USER("user"),
    TTS_PLAYING("tts_playing"),
    LOW_MEMORY("low_memory"),
    THERMAL_PRESSURE("thermal_pressure"),
    CPU_PRESSURE("cpu_pressure"),
    SOURCE_PERMISSION_LOST("source_permission_lost"),
    SOURCE_CHANGED("source_changed"),
    MODEL_ERROR("model_error");

    companion object {
        fun fromDb(raw: String?): OcrPauseReason =
            entries.firstOrNull { it.dbValue == raw } ?: NONE
    }
}

enum class OcrErrorCode(val retryable: Boolean) {
    NONE(false),
    SOURCE_INVALID(false),
    SOURCE_PERMISSION_LOST(false),
    SOURCE_CHANGED(false),
    SOURCE_NOT_FOUND(false),
    DECODE_FAILED(false),
    OUT_OF_MEMORY(true),
    MODEL_INTEGRITY_FAILED(false),
    MODEL_LOAD_FAILED(false),
    INFERENCE_FAILED(true),
    CANCELLED(false),
    STORAGE_FAILED(true),
    UNKNOWN(false)
}

/**
 * Strictly geometric region classification (kept backward-compatible with v2 DB rows).
 * NOTE: Linguistic footnote separation and anchor linking belong EXCLUSIVELY to
 * MaktabatunaFootnoteEngine; PageLayoutAnalyzer emits geometric candidates only.
 */
enum class OcrRegionType(val dbValue: String) {
    LINE("line"),
    COLUMN_REGION("column_region"),
    TABLE_CANDIDATE("table_candidate"),
    MARGIN_OR_FOOTNOTE_CANDIDATE("margin_or_footnote_candidate"),
    MARGINAL_NOTE_CANDIDATE("marginal_note_candidate"),
    FIGURE_CANDIDATE("figure_candidate"),
    DIAGRAM_CANDIDATE("diagram_candidate"),
    CAPTION_CANDIDATE("caption_candidate"),
    HEADER_CANDIDATE("header_candidate"),
    FOOTER_CANDIDATE("footer_candidate"),
    PAGE_NUMBER_CANDIDATE("page_number_candidate"),
    HEADING_CANDIDATE("heading_candidate"),
    POETRY_CANDIDATE("poetry_candidate"),
    QUOTE_CANDIDATE("quote_candidate"),
    EQUATION_CANDIDATE("equation_candidate"),
    UNKNOWN("unknown");

    companion object {
        fun fromDb(raw: String?): OcrRegionType =
            entries.firstOrNull { it.dbValue == raw } ?: LINE
    }
}

/**
 * Unified Arabic Document Intelligence v3 logical element types.
 * Keeps original image, geometric regions, raw text, logical DOM, formatted outputs,
 * and manual user edits strictly separated.
 */
enum class OcrElementType(val dbValue: String) {
    PAGE("page"),
    MAIN_TEXT("main_text"),
    PARAGRAPH("paragraph"),
    HEADING("heading"),
    FOOTNOTE("footnote"),
    MARGINAL_NOTE("marginal_note"),
    IMAGE("image"),
    FIGURE("figure"),
    TABLE("table"),
    TABLE_CELL("table_cell"),
    DIAGRAM("diagram"),
    CAPTION("caption"),
    HEADER("header"),
    FOOTER("footer"),
    PAGE_NUMBER("page_number"),
    QUOTE("quote"),
    POETRY("poetry"),
    EQUATION("equation"),
    UNKNOWN_REGION("unknown_region");

    companion object {
        fun fromDb(raw: String?): OcrElementType =
            entries.firstOrNull { it.dbValue == raw } ?: UNKNOWN_REGION
    }
}

enum class OcrFigureSubtype(val dbValue: String) {
    PHOTO("photo"),
    ILLUSTRATION("illustration"),
    MAP("map"),
    GEOMETRIC_SHAPE("geometric_shape"),
    SCIENTIFIC_DIAGRAM("scientific_diagram"),
    CHART("chart"),
    SCREENSHOT("screenshot"),
    TEXT_IMAGE("text_image"),
    ORNAMENT("ornament"),
    UNKNOWN("unknown")
}

enum class OcrRelationType(val dbValue: String) {
    FOOTNOTE_OF("footnote_of"),
    CAPTION_OF("caption_of"),
    MARGIN_OF("margin_of"),
    INSIDE_FIGURE("inside_figure"),
    IN_TABLE("in_table"),
    FOLLOWS("follows"),
    CHILD_OF("child_of"),
    CONTINUES_FROM_PREV("continues_from_prev")
}

data class VisualRule(
    val x0: Float,
    val y0: Float,
    val x1: Float,
    val y1: Float,
    val isHorizontal: Boolean,
    val role: String = "rule" // "footnote_divider" | "table_grid" | "frame_border" | "rule"
)

data class VisualRegionCandidate(
    val regionId: String,
    val elementType: OcrElementType,
    val subtype: OcrFigureSubtype,
    val pixelBox: PixelBox,
    val normalizedBox: NormalizedBox,
    val edgeDensity: Float,
    val colorVariance: Float,
    val inkCoverage: Float,
    val confidence: Float
)

data class OcrTableCell(
    val row: Int,
    val col: Int,
    val rowSpan: Int = 1,
    val colSpan: Int = 1,
    val isHeader: Boolean = false,
    val text: String,
    val box: NormalizedBox,
    val confidence: Float
)

data class OcrTableModel(
    val tableId: String,
    val box: NormalizedBox,
    val rowCount: Int,
    val colCount: Int,
    val isRtl: Boolean = true,
    val hasExplicitGrid: Boolean = false,
    val headers: List<String> = emptyList(),
    val rows: List<List<String>> = emptyList(),
    val cells: List<OcrTableCell> = emptyList(),
    val markdown: String = "",
    val html: String = "",
    val confidence: Float = 0f,
    val needsReview: Boolean = false,
    val issues: List<String> = emptyList()
)

data class OcrFigureModel(
    val figureId: String,
    val elementType: OcrElementType, // IMAGE | FIGURE | DIAGRAM
    val subtype: OcrFigureSubtype,
    val box: NormalizedBox,
    val readingOrder: Int,
    val captionId: String? = null,
    val captionText: String? = null,
    val internalText: String? = null,
    val description: String? = null, // Never fabricated; null unless verified source exists
    val confidence: Float = 0f
)

data class OcrElement(
    val id: String,
    val type: OcrElementType,
    val pageNo: Int,
    val box: NormalizedBox,
    val text: String,
    val rawText: String = text,
    val readingOrder: Int,
    val confidence: Float,
    val status: String = "ok",
    val source: String = "ocr_waraqa_v1",
    val modelVersion: String = "waraqa-v1-int8-2026",
    val metadata: Map<String, String> = emptyMap()
)

data class OcrRelation(
    val fromId: String,
    val toId: String,
    val type: OcrRelationType,
    val confidence: Float = 1f
)

data class OcrPageDocument(
    val schemaVersion: Int = 3,
    val bookKey: String,
    val pageNo: Int,
    val imageWidth: Int,
    val imageHeight: Int,
    val readingDirection: String = "rtl",
    val hasFrameBorder: Boolean = false,
    val hasFootnoteDivider: Boolean = false,
    val elements: List<OcrElement> = emptyList(),
    val relations: List<OcrRelation> = emptyList(),
    val tables: List<OcrTableModel> = emptyList(),
    val figures: List<OcrFigureModel> = emptyList(),
    val rules: List<VisualRule> = emptyList(),
    val formattedText: String = "",
    val markdown: String = "",
    val html: String = "",
    val rawText: String = "",
    val ttsBodyText: String = "",
    val warnings: List<String> = emptyList()
)

enum class OcrSourceType(val dbValue: String) {
    PDF_RENDERER("pdf_renderer"),
    SINGLE_IMAGE("single_image");

    companion object {
        fun fromDb(raw: String?): OcrSourceType =
            entries.firstOrNull { it.dbValue == raw } ?: SINGLE_IMAGE
    }
}

data class OcrModelFileSpec(
    val assetPath: String,
    val expectedBytes: Long,
    val expectedSha256: String
)

/**
 * Decoupled model specification so experimental configs / future model versions
 * can be swapped without modifying pipeline or job-manager logic.
 */
data class OcrModelSpec(
    val modelId: String,
    val modelVersion: String,
    val license: String,
    val detector: OcrModelFileSpec,
    val recognizer: OcrModelFileSpec,
    val alphabet: OcrModelFileSpec,
    val lineHeight: Int = 64,
    val maxWidth: Int = 2048,
    val padRight: Int = 16,
    val isVisualLtrOrder: Boolean = true
)

/**
 * Named, reproducible preprocessing and detection profile.
 * Profile id participates directly in OcrJobKey deduplication and DB versioning.
 */
data class OcrProcessingProfile(
    val profileId: String,
    val adaptiveMode: Boolean = true,
    val enableAutoInvert: Boolean = true,
    val enableDeskew: Boolean = true,
    val enableShadowRemoval: Boolean = false,
    val enableLocalContrast: Boolean = false,
    val enableDenoise: Boolean = false,
    val enableSmallTextUpscale: Boolean = false,
    val detLongSide: Int = 960,
    val detProbThreshold: Float = 0.30f,
    val detBoxMinScore: Float = 0.55f,
    val detUnclipRatio: Float = 1.50f,
    val recBatchSize: Int = 8,
    val maxImageSide: Int = 2200,
    val columnsFactor: Float = 1.0f,
    val tableWidthFactor: Float = 18.0f,
    val tablePairRatio: Float = 0.60f,
    val lowConfidenceThreshold: Float = 0.55f,
    val isolateFigures: Boolean = true,
    val isolateTables: Boolean = true,
    val excludeChrome: Boolean = true,
    val detectPoetry: Boolean = true,
    val detectMarginalia: Boolean = true
) {
    companion object {
        /** Adaptive default: applies corrective filters ONLY when PageQualityAnalyzer flags a defect. */
        val AUTO_ADAPTIVE = OcrProcessingProfile(
            profileId = "auto_adaptive_v1",
            adaptiveMode = true,
            enableAutoInvert = true,
            enableDeskew = true,
            enableShadowRemoval = true,
            enableLocalContrast = true,
            enableDenoise = true,
            enableSmallTextUpscale = true
        )

        /** Clean digital/modern printed scans — zero aggressive filtering. */
        val CLEAN_PRINT = OcrProcessingProfile(
            profileId = "clean_print_v1",
            adaptiveMode = false,
            enableAutoInvert = true,
            enableDeskew = false,
            enableShadowRemoval = false,
            enableLocalContrast = false,
            enableDenoise = false,
            enableSmallTextUpscale = false
        )

        /** Classical heritage scans with yellowed paper and occasional subtle tilt. */
        val HERITAGE_BALANCED = OcrProcessingProfile(
            profileId = "heritage_balanced_v1",
            adaptiveMode = true,
            enableAutoInvert = true,
            enableDeskew = true,
            enableShadowRemoval = true,
            enableLocalContrast = false,
            enableDenoise = false,
            enableSmallTextUpscale = false
        )

        /** Phone-camera captures: deskew, shadow flattening, gentle local contrast & denoise. */
        val CAMERA_RECOVERY = OcrProcessingProfile(
            profileId = "camera_recovery_v1",
            adaptiveMode = false,
            enableAutoInvert = true,
            enableDeskew = true,
            enableShadowRemoval = true,
            enableLocalContrast = true,
            enableDenoise = true,
            enableSmallTextUpscale = true
        )

        fun byId(id: String?): OcrProcessingProfile = when (id) {
            CLEAN_PRINT.profileId -> CLEAN_PRINT
            HERITAGE_BALANCED.profileId -> HERITAGE_BALANCED
            CAMERA_RECOVERY.profileId -> CAMERA_RECOVERY
            else -> AUTO_ADAPTIVE
        }
    }
}

data class OcrEngineConfig(
    val modelSpec: OcrModelSpec? = null,
    val requestedBackend: OcrExecutionBackend = OcrExecutionBackend.CPU,
    val intraOpThreads: Int = 2,
    val idleUnloadMs: Long = 90_000L,
    val p3BackgroundEnabled: Boolean = false,
    val maxQueueSize: Int = 256,
    val starvationAgeMs: Long = 45_000L,
    val maxTransientRetries: Int = 2,
    val ttsBatchYieldMs: Long = 120L,
    val thermalModerateYieldMs: Long = 200L
)

data class PixelBox(val x0: Int, val y0: Int, val x1: Int, val y1: Int) {
    val width: Int get() = (x1 - x0).coerceAtLeast(0)
    val height: Int get() = (y1 - y0).coerceAtLeast(0)
    val centerX: Float get() = (x0 + x1) * 0.5f
    val centerY: Float get() = (y0 + y1) * 0.5f

    fun normalize(imgW: Int, imgH: Int): NormalizedBox {
        val w = imgW.coerceAtLeast(1).toFloat()
        val h = imgH.coerceAtLeast(1).toFloat()
        return NormalizedBox(
            x0 = (x0 / w).coerceIn(0f, 1f),
            y0 = (y0 / h).coerceIn(0f, 1f),
            x1 = (x1 / w).coerceIn(0f, 1f),
            y1 = (y1 / h).coerceIn(0f, 1f)
        )
    }
}

data class NormalizedBox(val x0: Float, val y0: Float, val x1: Float, val y1: Float)

data class PageSourceRef(
    val bookKey: String,
    val sourceUri: Uri,
    val sourceType: OcrSourceType,
    val expectedSizeBytes: Long = -1L,
    val expectedFingerprint: String? = null
)

data class PageIdentity(
    val bookKey: String,
    val pageNo: Int,
    val pageHash: String,
    val modelVersion: String,
    val profileId: String
) {
    /** Canonical deduplication key locked in Architecture v2.0. */
    val dedupKey: String
        get() = OcrJobKey.compute(bookKey, pageNo, pageHash, modelVersion, profileId)
}

object OcrJobKey {
    fun compute(
        bookKey: String,
        pageNo: Int,
        pageHash: String,
        modelVersion: String,
        profileId: String
    ): String {
        val payload = "$bookKey|$pageNo|$pageHash|$modelVersion|$profileId"
        return sha256Hex(payload.toByteArray(Charsets.UTF_8))
    }

    fun sha256Hex(bytes: ByteArray): String {
        val md = MessageDigest.getInstance("SHA-256")
        val digest = md.digest(bytes)
        val hex = CharArray(digest.size * 2)
        val chars = "0123456789abcdef"
        for (i in digest.indices) {
            val v = digest[i].toInt() and 0xFF
            hex[i * 2] = chars[v ushr 4]
            hex[i * 2 + 1] = chars[v and 0x0F]
        }
        return String(hex)
    }
}

data class ImageQualityReport(
    val width: Int,
    val height: Int,
    val medianBackground: Int,
    val contrastStd: Float,
    val yellownessScore: Float,
    val shadowGradientScore: Float,
    val noiseScore: Float,
    val estimatedSkewDeg: Float,
    val isDarkBackground: Boolean,
    val isLowResolution: Boolean,
    val isYellowOrAged: Boolean,
    val hasUnevenShadow: Boolean,
    val isNoisy: Boolean,
    val needsDeskew: Boolean
)

data class AppliedPreprocessReport(
    val inverted: Boolean,
    val deskewDeg: Float,
    val shadowRemoved: Boolean,
    val localContrastApplied: Boolean,
    val denoised: Boolean,
    val upscaledFactor: Float,
    val profileId: String
)

data class DetectedLine(
    val rowIndex: Int,
    val regionId: String,
    val regionType: OcrRegionType,
    val pixelBox: PixelBox,
    val normalizedBox: NormalizedBox,
    val detScore: Float
)

data class RecognizedLine(
    val rowIndex: Int,
    val regionId: String,
    val regionType: OcrRegionType,
    val pixelBox: PixelBox,
    val normalizedBox: NormalizedBox,
    val text: String,
    val avgConfidence: Float,
    val minConfidence: Float
)

data class OcrPageOutput(
    val identity: PageIdentity,
    val status: OcrPageStatus,
    val rawText: String,
    val normalizedText: String,
    val avgConfidence: Float,
    val minConfidence: Float,
    val imageWidth: Int,
    val imageHeight: Int,
    val quality: ImageQualityReport,
    val preprocess: AppliedPreprocessReport,
    val lines: List<RecognizedLine>,
    val latencyMs: Long,
    val detMs: Long,
    val recMs: Long,
    val document: OcrPageDocument? = null,
    val errorCode: OcrErrorCode = OcrErrorCode.NONE,
    val errorMessage: String? = null
)

sealed class StageResult<out T> {
    data class Ok<T>(val value: T) : StageResult<T>()
    data class Err(
        val code: OcrErrorCode,
        val message: String,
        val cause: Throwable? = null
    ) : StageResult<Nothing>()
}

data class OcrSessionStatus(
    val state: OcrEngineState,
    val modelVersion: String?,
    val requestedBackend: OcrExecutionBackend,
    val actualBackend: OcrExecutionBackend?,
    val fallbackReason: String?,
    val loadMs: Double,
    val lastError: String?
)

data class OcrJobRecord(
    val dedupKey: String,
    val bookKey: String,
    val pageNo: Int,
    val pageHash: String,
    val modelVersion: String,
    val profileId: String,
    val sourceUri: String,
    val sourceType: OcrSourceType,
    val priority: OcrPriority,
    val status: OcrJobStatus,
    val pauseReason: OcrPauseReason,
    val attemptCount: Int,
    val maxAttempts: Int,
    val subscribers: Set<String>,
    val errorCode: OcrErrorCode,
    val errorMessage: String?,
    val createdAt: Long,
    val updatedAt: Long
)

data class OcrJobRequest(
    val sourceRef: PageSourceRef,
    val pageNo: Int,
    val pageHash: String,
    val priority: OcrPriority,
    val profile: OcrProcessingProfile = OcrProcessingProfile.AUTO_ADAPTIVE,
    val subscriberId: String
)

data class ResourceDecision(
    val canRun: Boolean,
    val allowP2P3: Boolean,
    val maxConcurrency: Int,
    val interBatchDelayMs: Long,
    val shouldReleaseIdleSessions: Boolean,
    val pauseReason: OcrPauseReason
)
