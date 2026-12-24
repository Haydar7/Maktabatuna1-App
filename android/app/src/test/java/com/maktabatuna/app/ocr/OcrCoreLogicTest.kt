package com.maktabatuna.app.ocr

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure JVM JUnit 4 tests for Maktabatuna's native OCR core contracts, decoder,
 * layout ordering, and deduplication logic.
 *
 * No Android Context or ONNX native binary required.
 */
class OcrCoreLogicTest {

    @Test
    fun dedupKey_isDeterministicAndSensitiveToAllFiveDimensions() {
        val base = OcrJobKey.compute("book-1", 12, "hash-a", "waraqa-v1-int8-2026", "auto_adaptive_v1")
        val same = OcrJobKey.compute("book-1", 12, "hash-a", "waraqa-v1-int8-2026", "auto_adaptive_v1")
        assertEquals(base, same)
        assertEquals(64, base.length)

        assertNotEquals(base, OcrJobKey.compute("book-2", 12, "hash-a", "waraqa-v1-int8-2026", "auto_adaptive_v1"))
        assertNotEquals(base, OcrJobKey.compute("book-1", 13, "hash-a", "waraqa-v1-int8-2026", "auto_adaptive_v1"))
        assertNotEquals(base, OcrJobKey.compute("book-1", 12, "hash-b", "waraqa-v1-int8-2026", "auto_adaptive_v1"))
        assertNotEquals(base, OcrJobKey.compute("book-1", 12, "hash-a", "waraqa-v2-int8-2027", "auto_adaptive_v1"))
        assertNotEquals(base, OcrJobKey.compute("book-1", 12, "hash-a", "waraqa-v1-int8-2026", "camera_recovery_v1"))
    }

    @Test
    fun defaults_keepBackgroundP3DisabledAndAutoAdaptiveSafe() {
        val cfg = OcrEngineConfig()
        assertFalse("Full library background P3 indexing MUST remain disabled by default", cfg.p3BackgroundEnabled)
        assertEquals(OcrExecutionBackend.CPU, cfg.requestedBackend)
        assertEquals(OcrProcessingProfile.AUTO_ADAPTIVE, OcrProcessingProfile.byId("unknown_profile"))
        assertEquals(OcrProcessingProfile.CLEAN_PRINT, OcrProcessingProfile.byId("clean_print_v1"))
        assertEquals(OcrProcessingProfile.HERITAGE_BALANCED, OcrProcessingProfile.byId("heritage_balanced_v1"))
        assertEquals(OcrProcessingProfile.CAMERA_RECOVERY, OcrProcessingProfile.byId("camera_recovery_v1"))
    }

    @Test
    fun decoder_reversesVisualLtrToLogicalRtlAndPreservesCombiningMarks() {
        // Visually LTR for logical "كِتَابٌ" is: ٌ ب َ ا ت ِ ك
        val visual = "\u064C\u0628\u0627\u064E\u062A\u0650\u0643"
        val logical = WaraqaDecoder.visualLtrToLogicalRtl(visual)
        assertEquals("كِتَابٌ", logical)
    }

    @Test
    fun decoder_preservesOrnateQuranicBracketsAndMirrorsStandardBrackets() {
        // Waraqa emits visual LTR with U+FD3E (﴾) on the left and U+FD3F (﴿) on the right.
        // Because U+FD3E/U+FD3F are NOT Bidi_Mirrored in Unicode UAX #9, reversal WITHOUT swapping
        // restores exact logical order ﴿رَحْمَةٍ﴾ (empirically verified on real_05_tafsir_grammar).
        val visualAyah = "\uFD3E\u064D\u0629\u064E\u0645\u0652\u062D\u064E\u0631\uFD3F"
        assertEquals("﴿رَحْمَةٍ﴾", WaraqaDecoder.visualLtrToLogicalRtl(visualAyah))

        // Visual LTR for logical "(١٣) «نعم»": «معن» on the left, mirrored "(" + LTR "١٣" + mirrored ")" on the right.
        val visualMixed = "«معن» (١٣)"
        assertEquals("(١٣) «نعم»", WaraqaDecoder.visualLtrToLogicalRtl(visualMixed))
    }

    @Test
    fun decoder_restoresMultiWordLatinAndDigitRuns() {
        val visualLatin = "PUBG MOBILE ةبعل"
        assertEquals("لعبة PUBG MOBILE", WaraqaDecoder.visualLtrToLogicalRtl(visualLatin))

        val visualDate = "2025/10/23 خيرات"
        assertEquals("تاريخ 2025/10/23", WaraqaDecoder.visualLtrToLogicalRtl(visualDate))

        val visualVol = "٥٣٩/١ ح"
        assertEquals("ح ٥٣٩/١", WaraqaDecoder.visualLtrToLogicalRtl(visualVol))
    }

    @Test
    fun decoder_greedyCollapseSelectsMaxProbAndSkipsRepeatsAndBlank() {
        val decoder = WaraqaDecoder(listOf("ا", "ب", "ت"))
        // T=5, V=4 (0=blank, 1="ا", 2="ب", 3="ت")
        // Sequence IDs: 0, 2, 2, 0, 1 -> visual "با" -> logical "اب"
        val logprobs = FloatArray(5 * 4) { -10f }
        fun set(t: Int, id: Int, lp: Float) { logprobs[t * 4 + id] = lp }
        set(0, 0, -0.05f)
        set(1, 2, -0.40f)
        set(2, 2, -0.10f)
        set(3, 0, -0.02f)
        set(4, 1, -0.20f)

        val decoded = decoder.decodeGreedyLogprobs(logprobs, 0, 5, 4, 5, isVisualLtrOrder = true)
        assertEquals("اب", decoded.text)
        assertTrue(decoded.avgConfidence in 0.80f..0.95f)
        assertTrue(decoded.minConfidence <= decoded.avgConfidence)
    }

    @Test
    fun decoder_searchNormalizationAndMetricsWorkConsistently() {
        assertEquals("احمد علي مدرسه 123", WaraqaDecoder.normalizeArabicForSearch("أَحْمَدٌ عَلَى مَدْرَسَةٍ ١٢٣"))
        assertEquals(0.0, WaraqaDecoder.computeCer("قَالَ ﷺ", "قال ﷺ", "norm"), 1e-6)
        assertEquals(0.0, WaraqaDecoder.computeWer("بِسْمِ اللَّهِ", "بسم الله", "norm"), 1e-6)
        assertEquals(1.0, WaraqaDecoder.computeWordRecall("كتب القارئ", "القارئ كتب"), 1e-6)
        assertEquals(0.5, WaraqaDecoder.computeWordRecall("كتب القارئ الدرس المفيد", "كتب القارئ"), 1e-6)
    }

    @Test
    fun layout_asymmetricTableOrdersRowByRowRtlNotColumnByColumn() {
        // Simulates real_05-style compact 3-row table: wide right cell | narrow middle | narrow left index
        val boxes = listOf(
            PageLayoutAnalyzer.RawBox(PixelBox(500, 100, 920, 132), 0.9f), // row 0 right
            PageLayoutAnalyzer.RawBox(PixelBox(300, 102, 420, 130), 0.9f), // row 0 mid
            PageLayoutAnalyzer.RawBox(PixelBox(140, 104, 210, 130), 0.9f), // row 0 left

            PageLayoutAnalyzer.RawBox(PixelBox(500, 150, 920, 182), 0.9f), // row 1 right
            PageLayoutAnalyzer.RawBox(PixelBox(300, 152, 420, 180), 0.9f), // row 1 mid
            PageLayoutAnalyzer.RawBox(PixelBox(140, 154, 210, 180), 0.9f), // row 1 left

            PageLayoutAnalyzer.RawBox(PixelBox(500, 200, 920, 232), 0.9f), // row 2 right
            PageLayoutAnalyzer.RawBox(PixelBox(300, 202, 420, 230), 0.9f), // row 2 mid
            PageLayoutAnalyzer.RawBox(PixelBox(140, 204, 210, 230), 0.9f)  // row 2 left
        )
        val ordered = PageLayoutAnalyzer.buildReadingOrder(boxes, 1000, 1000, OcrProcessingProfile.AUTO_ADAPTIVE)
        assertEquals(9, ordered.size)
        // First 3 boxes MUST all be row 0 (y ~ 100), RTL (x1 descending)
        assertTrue(ordered[0].pixelBox.y0 in 95..110 && ordered[0].pixelBox.x0 == 500)
        assertTrue(ordered[1].pixelBox.y0 in 95..110 && ordered[1].pixelBox.x0 == 300)
        assertTrue(ordered[2].pixelBox.y0 in 95..110 && ordered[2].pixelBox.x0 == 140)
        // Next 3 boxes MUST all be row 1 (y ~ 150)
        assertTrue(ordered[3].pixelBox.y0 in 145..160 && ordered[3].pixelBox.x0 == 500)
        assertTrue(ordered[0].regionType == OcrRegionType.TABLE_CANDIDATE)
    }

    @Test
    fun layout_flagsBottomGapLinesAsGeometricFootnoteCandidatesOnly() {
        val boxes = listOf(
            PageLayoutAnalyzer.RawBox(PixelBox(120, 100, 880, 130), 0.95f),
            PageLayoutAnalyzer.RawBox(PixelBox(120, 150, 880, 180), 0.95f),
            PageLayoutAnalyzer.RawBox(PixelBox(120, 200, 880, 230), 0.95f),
            // Large gap (> 2.2 * 30 = 66px) in bottom half (y >= 520)
            PageLayoutAnalyzer.RawBox(PixelBox(120, 740, 880, 764), 0.90f)
        )
        val ordered = PageLayoutAnalyzer.buildReadingOrder(boxes, 1000, 1000, OcrProcessingProfile.AUTO_ADAPTIVE)
        assertEquals(4, ordered.size)
        assertEquals(OcrRegionType.LINE, ordered[0].regionType)
        assertEquals(OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE, ordered[3].regionType)
        assertTrue(ordered[3].normalizedBox.y0 in 0.70f..0.78f)
    }

    @Test
    fun pixelBox_normalizationClampsToUnitRange() {
        val nb = PixelBox(-10, 50, 1100, 500).normalize(1000, 1000)
        assertEquals(0f, nb.x0, 1e-6f)
        assertEquals(0.05f, nb.y0, 1e-6f)
        assertEquals(1f, nb.x1, 1e-6f)
        assertEquals(0.50f, nb.y1, 1e-6f)
    }
}
