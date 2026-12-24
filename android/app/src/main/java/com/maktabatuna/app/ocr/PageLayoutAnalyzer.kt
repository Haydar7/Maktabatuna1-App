package com.maktabatuna.app.ocr

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/**
 * Strictly geometric layout, line-box extraction (PP-OCRv5 DBNet), and RTL reading-order analyzer.
 *
 * Architectural boundary (Architecture v2.0, Mandatory Amendment #2):
 * - Emits geometric region candidates ONLY (LINE, COLUMN_REGION, TABLE_CANDIDATE,
 *   MARGIN_OR_FOOTNOTE_CANDIDATE).
 * - Does NOT perform linguistic footnote parsing or anchor linking — that remains
 *   exclusively inside MaktabatunaFootnoteEngine during integration.
 *
 * Fixes Phase 4 defects:
 * 1. DBNet unclip uses actual connected-component mask area (s.area) with generous vertical
 *    margin (0.95x) so Arabic dots/tashkeel are not clipped and adjacent footnote lines stay split.
 * 2. Asymmetric multi-column table detection reads tables ROW-BY-ROW RTL instead of splitting
 *    them column-by-column (fixing real_05_tafsir_grammar ordering).
 */
object PageLayoutAnalyzer {

    data class RawBox(val box: PixelBox, val score: Float)

    fun extractDbNetBoxes(
        probMap: FloatArray,
        mapW: Int,
        mapH: Int,
        origW: Int,
        origH: Int,
        profile: OcrProcessingProfile
    ): List<RawBox> {
        val cc = ArabicImageOps.connectedComponents8Prob(probMap, mapW, mapH, profile.detProbThreshold)
        val sx = origW.toFloat() / mapW.coerceAtLeast(1)
        val sy = origH.toFloat() / mapH.coerceAtLeast(1)
        val out = ArrayList<RawBox>()

        for (l in 1 until cc.count) {
            val s = cc.stats[l]
            if (s.area < 12 || s.meanProb < profile.detBoxMinScore) continue
            val perim = max(1f, 2f * (s.width + s.height))
            val d = min(12f, (s.area * profile.detUnclipRatio) / perim)
            val x0 = max(0, floor((s.minX - d * 0.85f) * sx).toInt())
            val x1 = min(origW, ceil((s.minX + s.width + d * 0.85f) * sx).toInt())
            val y0 = max(0, floor((s.minY - d * 0.95f) * sy).toInt())
            val y1 = min(origH, ceil((s.minY + s.height + d * 0.95f) * sy).toInt())
            if (x1 - x0 < 6 || y1 - y0 < 6) continue
            out.add(RawBox(PixelBox(x0, y0, x1, y1), s.meanProb))
        }
        return out
    }

    fun buildReadingOrder(
        rawBoxes: List<RawBox>,
        imgW: Int,
        imgH: Int,
        profile: OcrProcessingProfile,
        rules: List<VisualRule> = emptyList(),
        visualRegions: List<VisualRegionCandidate> = emptyList()
    ): List<DetectedLine> {
        if (rawBoxes.isEmpty()) return emptyList()
        val scoreMap = HashMap<PixelBox, Float>(rawBoxes.size)
        for (rb in rawBoxes) scoreMap[rb.box] = rb.score

        val allBoxes = rawBoxes.map { it.box }
        val medH = ArabicImageOps.medianDouble(allBoxes.map { it.height.toDouble() }).coerceAtLeast(8.0)

        // Mask visual figure/diagram internal boxes BEFORE XY-Cut so they cannot disrupt reading order.
        val insideFigureBoxes = HashSet<PixelBox>()
        if (profile.isolateFigures && visualRegions.isNotEmpty()) {
            for (b in allBoxes) {
                val nb = b.normalize(imgW, imgH)
                if (visualRegions.any { containmentRatio(nb, it.normalizedBox) >= 0.65f }) {
                    insideFigureBoxes.add(b)
                }
            }
        }

        val activeBoxes = allBoxes.filter { it !in insideFigureBoxes }
        // XY-Cut++ Pre-Masking (arXiv:2504.10258): isolate cross-layout spanning elements (wide titles/figures/tables)
        // so L-shape blockers never break RTL multi-column reading order.
        val spanThreshold = imgW * 0.56f
        val spanningBoxes = activeBoxes.filter { it.width >= spanThreshold }
        val columnPool = activeBoxes.filter { it.width < spanThreshold }

        val regionTags = HashMap<PixelBox, Pair<String, OcrRegionType>>()
        var regionSeq = 0
        val minGap = profile.columnsFactor * medH
        val hasMultiCol = columnPool.size >= 2 && gutter(columnPool, minGap) != null

        val orderedRows: List<List<PixelBox>> = if (hasMultiCol && spanningBoxes.isNotEmpty()) {
            val sortedSpans = spanningBoxes.sortedBy { it.y0 }
            val bands = ArrayList<List<PixelBox>>()
            var bandTop = Int.MIN_VALUE
            for (sp in sortedSpans) {
                val above = columnPool.filter { it.centerY >= bandTop && it.centerY < sp.y0 }
                if (above.isNotEmpty()) {
                    bands.addAll(orderBlocks(
                        rows = rowsOf(above),
                        medH = medH,
                        minGap = minGap,
                        tableWFactor = profile.tableWidthFactor.toDouble(),
                        tablePair = profile.tablePairRatio.toDouble(),
                        onTagRegion = { boxes, type ->
                            val rid = "r${++regionSeq}"
                            for (b in boxes) regionTags[b] = rid to type
                        }
                    ))
                }
                bands.add(listOf(sp))
                bandTop = sp.y0
            }
            val tail = columnPool.filter { it.centerY >= bandTop }
            if (tail.isNotEmpty()) {
                bands.addAll(orderBlocks(
                    rows = rowsOf(tail),
                    medH = medH,
                    minGap = minGap,
                    tableWFactor = profile.tableWidthFactor.toDouble(),
                    tablePair = profile.tablePairRatio.toDouble(),
                    onTagRegion = { boxes, type ->
                        val rid = "r${++regionSeq}"
                        for (b in boxes) regionTags[b] = rid to type
                    }
                ))
            }
            bands
        } else {
            orderBlocks(
                rows = rowsOf(activeBoxes),
                medH = medH,
                minGap = minGap,
                tableWFactor = profile.tableWidthFactor.toDouble(),
                tablePair = profile.tablePairRatio.toDouble(),
                onTagRegion = { boxes, type ->
                    val rid = "r${++regionSeq}"
                    for (b in boxes) regionTags[b] = rid to type
                }
            )
        }

        // Rule-aware + gap + relative font-size geometric footnote separator (candidate only!).
        val footnoteCandidateY = detectFootnoteSeparatorY(orderedRows, medH, imgH, rules)
        val marginalSet = if (profile.detectMarginalia) detectMarginalBoxes(activeBoxes, medH, imgW) else emptySet()

        val result = ArrayList<DetectedLine>(rawBoxes.size)
        orderedRows.forEachIndexed { rowIdx, row ->
            for (bx in row) {
                val tag = regionTags[bx]
                val isMarginal = bx in marginalSet
                val isBottomCand = !isMarginal && footnoteCandidateY != null && bx.y0 >= footnoteCandidateY && bx.height <= medH * 1.05
                val regionType = when {
                    isMarginal -> OcrRegionType.MARGINAL_NOTE_CANDIDATE
                    isBottomCand -> OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE
                    tag != null -> tag.second
                    bx.height >= medH * 1.28 && bx.y0 < imgH * 0.85 -> OcrRegionType.HEADING_CANDIDATE
                    else -> OcrRegionType.LINE
                }
                val regionId = when {
                    isMarginal -> "margin_cand"
                    isBottomCand -> "fn_cand"
                    else -> tag?.first ?: "main"
                }
                result.add(
                    DetectedLine(
                        rowIndex = rowIdx,
                        regionId = regionId,
                        regionType = regionType,
                        pixelBox = bx,
                        normalizedBox = bx.normalize(imgW, imgH),
                        detScore = scoreMap[bx] ?: 0f
                    )
                )
            }
        }

        // Append figure-internal boxes tagged as FIGURE_CANDIDATE so OcrPipeline can optionally read
        // them as isolated metadata without mixing them into main body prose or TTS.
        var extraRow = orderedRows.size
        for (bx in insideFigureBoxes.sortedBy { it.y0 }) {
            result.add(
                DetectedLine(
                    rowIndex = extraRow++,
                    regionId = "fig_internal",
                    regionType = OcrRegionType.FIGURE_CANDIDATE,
                    pixelBox = bx,
                    normalizedBox = bx.normalize(imgW, imgH),
                    detScore = scoreMap[bx] ?: 0f
                )
            )
        }
        return result
    }

    private fun containmentRatio(inner: NormalizedBox, outer: NormalizedBox): Float {
        val area = (inner.x1 - inner.x0).coerceAtLeast(0f) * (inner.y1 - inner.y0).coerceAtLeast(0f)
        if (area <= 0f) return 0f
        val ix0 = max(inner.x0, outer.x0)
        val iy0 = max(inner.y0, outer.y0)
        val ix1 = min(inner.x1, outer.x1)
        val iy1 = min(inner.y1, outer.y1)
        if (ix1 <= ix0 || iy1 <= iy0) return 0f
        return ((ix1 - ix0) * (iy1 - iy0)) / area
    }

    /**
     * Multi-signal geometric footnote separator:
     * 1. Explicit horizontal divider rule (`footnote_divider`) even when gap < 2.2 * medH.
     * 2. Vertical gap + smaller font height ratio (<= 0.86 * medH).
     * 3. Large vertical bottom gap fallback (Phase 5 behavior preserved).
     */
    private fun detectFootnoteSeparatorY(
        rows: List<List<PixelBox>>,
        medH: Double,
        imgH: Int,
        rules: List<VisualRule>
    ): Int? {
        val divider = rules.filter { it.isHorizontal && it.role == "footnote_divider" }
            .maxByOrNull { (it.y0 + it.y1) * 0.5f }
        if (divider != null) {
            return (((divider.y0 + divider.y1) * 0.5f) * imgH).toInt()
        }
        if (rows.size < 4) return null
        val bottomThreshold = (imgH * 0.45).toInt()
        var bestGapY: Int? = null
        var bestScore = 0.0
        for (i in 1 until rows.size) {
            val prevBottom = rows[i - 1].maxOf { it.y1 }
            val curTop = rows[i].minOf { it.y0 }
            if (curTop < bottomThreshold) continue
            val gap = (curTop - prevBottom).toDouble()
            val belowH = ArabicImageOps.medianDouble(rows.subList(i, rows.size).flatten().map { it.height.toDouble() })
            val sizeRatio = belowH / medH.coerceAtLeast(1.0)
            var score = 0.0
            if (gap >= medH * 2.2) score += 2.4
            else if (gap >= medH * 1.2) score += 1.2
            if (sizeRatio <= 0.86) score += 1.8
            if (curTop >= (imgH * 0.58).toInt()) score += 0.6
            if (score >= 2.2 && score > bestScore) {
                bestScore = score
                bestGapY = curTop
            }
        }
        return bestGapY
    }

    private fun detectMarginalBoxes(boxes: List<PixelBox>, medH: Double, imgW: Int): Set<PixelBox> {
        val wideBody = boxes.filter { it.width >= imgW * 0.36 }
        if (wideBody.size < 2) return emptySet()
        val bodyX0 = wideBody.minOf { it.x0 }
        val bodyX1 = wideBody.maxOf { it.x1 }
        val bodyY0 = wideBody.minOf { it.y0 }
        val bodyY1 = wideBody.maxOf { it.y1 }
        val pad = max((medH * 0.8).toInt(), (imgW * 0.02).toInt())
        val out = HashSet<PixelBox>()
        for (b in boxes) {
            if (b.width > imgW * 0.27) continue
            val rightMargin = b.x0 >= bodyX1 + pad
            val leftMargin = b.x1 <= bodyX0 - pad
            if ((rightMargin || leftMargin) && b.y0 >= bodyY0 - medH && b.y1 <= bodyY1 + medH * 2 && b.height <= medH * 0.96) {
                out.add(b)
            }
        }
        return out
    }

    private fun rowsOf(boxes: List<PixelBox>): List<List<PixelBox>> {
        val sorted = boxes.sortedBy { it.centerY }
        val rows = ArrayList<Pair<Double, MutableList<PixelBox>>>()
        for (b in sorted) {
            val cy = b.centerY.toDouble()
            val edge = b.y1 - 0.3 * b.height
            if (rows.isNotEmpty() && cy < rows.last().first) {
                val last = rows.last()
                last.second.add(b)
                rows[rows.size - 1] = max(last.first, edge) to last.second
            } else {
                rows.add(edge to mutableListOf(b))
            }
        }
        return rows.map { r -> r.second.sortedByDescending { it.x1 } }
    }

    private fun gutter(boxes: List<PixelBox>, minGap: Double): Double? {
        if (boxes.size < 2) return null
        val iv = boxes.sortedBy { it.x0 }
        var end = iv[0].x1
        var bestLo = 0
        var bestHi = 0
        var found = false
        for (i in 1 until iv.size) {
            val l = iv[i].x0
            val r = iv[i].x1
            if (l - end >= minGap && (!found || (l - end) > (bestHi - bestLo))) {
                bestLo = end
                bestHi = l
                found = true
            }
            if (r > end) end = r
        }
        return if (found) (bestLo + bestHi) * 0.5 else null
    }

    private fun hChunks(boxes: List<PixelBox>): List<List<PixelBox>> {
        val sorted = boxes.sortedBy { it.y0 }
        val out = ArrayList<List<PixelBox>>()
        var cur = mutableListOf(sorted[0])
        var bottom = sorted[0].y1
        for (i in 1 until sorted.size) {
            val b = sorted[i]
            if (b.y0 >= bottom) {
                out.add(cur)
                cur = mutableListOf(b)
            } else {
                cur.add(b)
            }
            if (b.y1 > bottom) bottom = b.y1
        }
        out.add(cur)
        return out
    }

    private fun leafRows(boxes: List<PixelBox>): List<List<PixelBox>> {
        val rows = ArrayList<MutableList<PixelBox>>()
        for (b in boxes.sortedBy { it.centerY }) {
            if (rows.isNotEmpty()) {
                val r = rows.last()
                val t = r.minOf { it.y0 }
                val bt = r.maxOf { it.y1 }
                if (min(bt, b.y1) - max(t, b.y0) > 0.45 * min(bt - t, b.height)) {
                    r.add(b)
                    continue
                }
            }
            rows.add(mutableListOf(b))
        }
        return rows.map { r -> r.sortedByDescending { it.x0 + it.x1 } }
    }

    /**
     * Detects tabular/aligned row grids (even asymmetric ones like Quranic ayah | surah | number)
     * with NO artificial 14-row cap, so large tables stay intact row-by-row RTL.
     */
    private fun isRowAlignedTableOrVerse(
        right: List<PixelBox>,
        left: List<PixelBox>,
        medH: Double,
        maxWFactor: Double,
        minPairRatio: Double
    ): Boolean {
        if (min(right.size, left.size) < 2) return false
        val maxSideW = max(
            ArabicImageOps.medianDouble(right.map { it.width.toDouble() }),
            ArabicImageOps.medianDouble(left.map { it.width.toDouble() })
        )
        if (maxSideW > maxWFactor * medH) return false
        val (a, o) = if (right.size <= left.size) right to left else left to right
        val hits = a.count { x ->
            o.any { y ->
                val overlap = min(x.y1, y.y1) - max(x.y0, y.y0)
                overlap > 0.35 * min(x.height, y.height) || abs(x.centerY - y.centerY) < 0.45 * medH
            }
        }
        val ratio = hits.toDouble() / a.size
        return ratio >= minPairRatio
    }

    private fun orderBlocks(
        rows: List<List<PixelBox>>,
        medH: Double,
        minGap: Double,
        tableWFactor: Double,
        tablePair: Double,
        onTagRegion: (List<PixelBox>, OcrRegionType) -> Unit
    ): List<List<PixelBox>> {
        val all = rows.flatten()
        if (all.isEmpty() || minGap <= 0.0) return rows
        val rid = HashMap<PixelBox, Pair<Int, Int>>()
        rows.forEachIndexed { i, r -> r.forEachIndexed { j, b -> rid.putIfAbsent(b, i to j) } }

        fun detRows(bx: List<PixelBox>): List<List<PixelBox>> {
            val g = sortedMapOf<Int, MutableList<PixelBox>>()
            for (b in bx.sortedWith(compareBy({ rid[it]?.first ?: 0 }, { rid[it]?.second ?: 0 }))) {
                val r = rid[b]?.first ?: 0
                g.getOrPut(r) { mutableListOf() }.add(b)
            }
            return g.values.toList()
        }

        fun order(bx: List<PixelBox>, depth: Int = 0): List<List<PixelBox>> {
            if (bx.size <= 1 || depth > 40) return detRows(bx)
            val g = gutter(bx, minGap)
            if (g != null) {
                val right = bx.filter { it.centerX >= g }
                val left = bx.filter { it.centerX < g }
                if (right.isNotEmpty() && left.isNotEmpty()) {
                    if (isRowAlignedTableOrVerse(right, left, medH, tableWFactor, tablePair)) {
                        onTagRegion(bx, OcrRegionType.TABLE_CANDIDATE)
                        return leafRows(bx)
                    }
                    onTagRegion(right, OcrRegionType.COLUMN_REGION)
                    onTagRegion(left, OcrRegionType.COLUMN_REGION)
                    return order(right, depth + 1) + order(left, depth + 1)
                }
            }
            val ch = hChunks(bx)
            if (ch.size == 1) return detRows(bx)
            val out = ArrayList<List<PixelBox>>()
            var grp = mutableListOf<PixelBox>()
            for (c in ch) {
                if (grp.isNotEmpty() && gutter(grp, minGap) != null && gutter(grp + c, minGap) != null) {
                    grp.addAll(c)
                } else {
                    if (grp.isNotEmpty()) {
                        out.addAll(if (gutter(grp, minGap) != null) order(grp, depth + 1) else detRows(grp))
                    }
                    grp = c.toMutableList()
                }
            }
            out.addAll(if (gutter(grp, minGap) != null) order(grp, depth + 1) else detRows(grp))
            return out
        }

        return order(all)
    }
}
