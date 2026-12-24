package com.maktabatuna.app.ocr

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Pure Kotlin Document Intelligence v3 builder (mirrors `23-ocr-document-model.js`).
 *
 * Responsibilities:
 * 1. Keeps the 6 non-destructive layers strictly separated (image ref, geometric regions,
 *    immutable rawText, logical elements+relations DOM, formatted outputs, user edits).
 * 2. Prevents text inside detected visual figures/diagrams from leaking into MAIN_TEXT or TTS.
 * 3. Structures wired and wireless RTL tables (2..N cols, NO 14-row cap) with Markdown/HTML/JSON.
 * 4. Separates running headers, footers, page numbers, poetry couplets, marginalia, and
 *    footnote candidates (linguistic anchor linking stays EXCLUSIVELY in MaktabatunaFootnoteEngine).
 */
object OcrDocumentBuilder {

    private val PAGE_NUM_RE = Regex("^[\\s\\-–—()\\[\\]﴿﴾•·]*([0-9٠-٩۰-۹]{1,4})[\\s\\-–—()\\[\\]﴿﴾•·]*$")
    private val CAPTION_RE = Regex("^\\s*(?:شكل|صورة|رسم|مخطط|خريطة|لوحة|جدول|نموذج|Figure|Fig\\.?|Table|Chart|Diagram)\\s*[:：\\-–—(]?", RegexOption.IGNORE_CASE)
    private val QURAN_HADITH_RE = Regex("﴿[^﴾]{2,}﴾|قال\\s+تعالى|قوله\\s+تعالى|قال\\s+النبي|قال\\s+رسول\\s+الله|ﷺ")
    private val HEADING_RE = Regex("^\\s*(?:الباب|الفصل|المبحث|المطلب|المسألة|التمهيد|المقدمة|الخاتمة|تقديم|فهرس|ملحق|تتمة|أولاً|ثانياً|ثالثاً)\\b")
    private val ARABIC_RE = Regex("[\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF]")
    private val EQUATION_RE = Regex("[=≠≤≥±∑∏∫√∞×÷]|\\\\[a-zA-Z]+")

    fun build(
        bookKey: String,
        pageNo: Int,
        imageWidth: Int,
        imageHeight: Int,
        lines: List<RecognizedLine>,
        visualRegions: List<VisualRegionCandidate>,
        rules: List<VisualRule>,
        hasFrameBorder: Boolean,
        profile: OcrProcessingProfile,
        modelVersion: String
    ): OcrPageDocument {
        val rawPageText = lines.map { it.text }.filter { it.isNotBlank() }.joinToString("\n")
        val medH = ArabicImageOps.medianDouble(lines.map { (it.normalizedBox.y1 - it.normalizedBox.y0).toDouble() })
            .coerceAtLeast(0.012)

        val elements = ArrayList<OcrElement>()
        val relations = ArrayList<OcrRelation>()
        val tables = ArrayList<OcrTableModel>()
        val figures = ArrayList<OcrFigureModel>()
        val warnings = ArrayList<String>()
        val consumed = HashSet<Int>()

        // 1. Isolate visual figures/diagrams and link adjacent captions
        data class FigWork(
            val cand: VisualRegionCandidate,
            val internal: MutableList<RecognizedLine> = mutableListOf(),
            var captionIdx: Int? = null
        )
        val figWorks = if (profile.isolateFigures) {
            visualRegions.mapIndexed { idx, vr ->
                FigWork(vr.copy(regionId = vr.regionId.ifBlank { "fig_${idx + 1}" }))
            }
        } else emptyList()

        if (figWorks.isNotEmpty()) {
            lines.forEachIndexed { idx, ln ->
                for (fw in figWorks) {
                    if (containmentRatio(ln.normalizedBox, fw.cand.normalizedBox) >= 0.65f) {
                        fw.internal.add(ln)
                        consumed.add(idx)
                        relations.add(OcrRelation("ln_${idx + 1}", fw.cand.regionId, OcrRelationType.INSIDE_FIGURE, 0.95f))
                        break
                    }
                }
            }
            for (fw in figWorks) {
                var bestIdx: Int? = null
                var bestDist = Float.MAX_VALUE
                lines.forEachIndexed { idx, ln ->
                    if (idx in consumed) return@forEachIndexed
                    val lb = ln.normalizedBox
                    val fb = fw.cand.normalizedBox
                    val horizOv = min(lb.x1, fb.x1) - max(lb.x0, fb.x0)
                    if (horizOv < min(lb.x1 - lb.x0, fb.x1 - fb.x0) * 0.25f) return@forEachIndexed
                    val belowDist = lb.y0 - fb.y1
                    val looksCap = CAPTION_RE.containsMatchIn(ln.text) || (lb.y1 - lb.y0) <= medH * 0.94
                    if (belowDist in -0.005f..(medH.toFloat() * 2.6f) && looksCap && belowDist < bestDist) {
                        bestDist = belowDist
                        bestIdx = idx
                    }
                }
                if (bestIdx != null) {
                    fw.captionIdx = bestIdx
                    consumed.add(bestIdx!!)
                    val capId = "ln_${bestIdx!! + 1}"
                    relations.add(
                        OcrRelation(
                            fromId = capId,
                            toId = fw.cand.regionId,
                            type = OcrRelationType.CAPTION_OF,
                            confidence = if (CAPTION_RE.containsMatchIn(lines[bestIdx!!].text)) 0.95f else 0.78f
                        )
                    )
                }
            }
        }

        // 2. Isolate running headers / footers / page numbers
        val chromeTop = ArrayList<Pair<Int, OcrElementType>>()
        val chromeBot = ArrayList<Pair<Int, OcrElementType>>()
        if (profile.excludeChrome) {
            lines.forEachIndexed { idx, ln ->
                if (idx in consumed) return@forEachIndexed
                val ct = classifyChrome(ln, medH)
                if (ct != null) {
                    consumed.add(idx)
                    if (ln.normalizedBox.y0 < 0.5f) chromeTop.add(idx to ct) else chromeBot.add(idx to ct)
                }
            }
        }

        // 3. Separate geometric marginal notes & footnote candidates
        val marginalIdx = ArrayList<Int>()
        val footnoteIdx = ArrayList<Int>()
        lines.forEachIndexed { idx, ln ->
            if (idx in consumed) return@forEachIndexed
            when (ln.regionType) {
                OcrRegionType.MARGINAL_NOTE_CANDIDATE -> if (profile.detectMarginalia) {
                    marginalIdx.add(idx); consumed.add(idx)
                }
                OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE -> {
                    footnoteIdx.add(idx); consumed.add(idx)
                }
                else -> {}
            }
        }

        // 4. Separate tables and poetry couplets
        val tableGroups = LinkedHashMap<String, MutableList<Pair<Int, RecognizedLine>>>()
        val poetryGroups = LinkedHashMap<String, MutableList<Pair<Int, RecognizedLine>>>()
        lines.forEachIndexed { idx, ln ->
            if (idx in consumed) return@forEachIndexed
            when (ln.regionType) {
                OcrRegionType.TABLE_CANDIDATE -> if (profile.isolateTables) {
                    tableGroups.getOrPut(ln.regionId.ifBlank { "tbl_1" }) { mutableListOf() }.add(idx to ln)
                    consumed.add(idx)
                }
                OcrRegionType.POETRY_CANDIDATE -> if (profile.detectPoetry) {
                    poetryGroups.getOrPut(ln.regionId.ifBlank { "poetry_1" }) { mutableListOf() }.add(idx to ln)
                    consumed.add(idx)
                }
                else -> {}
            }
        }

        val hasFootnoteDivider = rules.any { it.isHorizontal && it.role == "footnote_divider" }
        var orderSeq = 0

        // Top chrome elements
        for ((idx, ct) in chromeTop) {
            val ln = lines[idx]
            elements.add(
                OcrElement(
                    id = "ln_${idx + 1}",
                    type = ct,
                    pageNo = pageNo,
                    box = ln.normalizedBox,
                    text = ln.text,
                    readingOrder = orderSeq++,
                    confidence = ln.avgConfidence,
                    modelVersion = modelVersion
                )
            )
        }

        // Build structured tables
        val tableFlowItems = ArrayList<Pair<Int, OcrElement>>()
        for ((_, entries) in tableGroups) {
            val tId = "tbl_${tables.size + 1}"
            val tbl = buildTableModel(tId, entries.map { it.second }, rules)
            if (tbl.needsReview) warnings.add("الجدول $tId يحتاج مراجعة: ${tbl.issues.joinToString("، ")}")
            tables.add(tbl)
            entries.forEach { (idx, _) ->
                relations.add(OcrRelation("ln_${idx + 1}", tId, OcrRelationType.IN_TABLE, tbl.confidence))
            }
            val tblOrderKey = entries.minOfOrNull { it.second.rowIndex * 1000 + it.first } ?: 0
            tableFlowItems.add(
                tblOrderKey to OcrElement(
                    id = tId,
                    type = OcrElementType.TABLE,
                    pageNo = pageNo,
                    box = tbl.box,
                    text = tbl.markdown,
                    rawText = tbl.rows.joinToString("\n") { it.joinToString(" | ") },
                    readingOrder = 0,
                    confidence = tbl.confidence,
                    status = if (tbl.needsReview) "needs_review" else "ok",
                    source = "table_struct_v3",
                    modelVersion = modelVersion,
                    metadata = mapOf(
                        "rowCount" to tbl.rowCount.toString(),
                        "colCount" to tbl.colCount.toString(),
                        "hasExplicitGrid" to tbl.hasExplicitGrid.toString()
                    )
                )
            )
        }

        // Build poetry blocks
        val poetryFlowItems = ArrayList<Pair<Int, OcrElement>>()
        for ((_, entries) in poetryGroups) {
            val pId = "poetry_${poetryFlowItems.size + 1}"
            val byRow = entries.map { it.second }.groupBy { it.rowIndex }.toSortedMap()
            val pText = byRow.values.joinToString("\n") { r -> r.joinToString("   ***   ") { it.text.trim() } }
            val pBox = unionNormBox(entries.map { it.second.normalizedBox })
            val pConf = entries.map { it.second.avgConfidence }.average().toFloat()
            val pOrderKey = entries.minOfOrNull { it.second.rowIndex * 1000 + it.first } ?: 0
            poetryFlowItems.add(
                pOrderKey to OcrElement(
                    id = pId,
                    type = OcrElementType.POETRY,
                    pageNo = pageNo,
                    box = pBox,
                    text = pText,
                    rawText = entries.joinToString("\n") { it.second.text },
                    readingOrder = 0,
                    confidence = pConf,
                    modelVersion = modelVersion
                )
            )
        }

        // Build figure elements (internalText preserved separately, NEVER leaked to text/TTS)
        val figFlowItems = ArrayList<Pair<Int, OcrElement>>()
        for (fw in figWorks) {
            val capLn = fw.captionIdx?.let { lines[it] }
            val internalTxt = fw.internal.map { it.text }.filter { it.isNotBlank() }.joinToString("\n").ifBlank { null }
            val fm = OcrFigureModel(
                figureId = fw.cand.regionId,
                elementType = fw.cand.elementType,
                subtype = fw.cand.subtype,
                box = fw.cand.normalizedBox,
                readingOrder = 0,
                captionId = fw.captionIdx?.let { "ln_${it + 1}" },
                captionText = capLn?.text,
                internalText = internalTxt,
                description = null,
                confidence = fw.cand.confidence
            )
            figures.add(fm)
            // Anchor figure near its closest unconsumed prose/table line in reading order (fallback to y0 scaling).
            val nearestIdx = lines.indices
                .filter { it !in consumed }
                .minByOrNull { abs(((lines[it].normalizedBox.y0 + lines[it].normalizedBox.y1) * 0.5f) - fw.cand.normalizedBox.y0) }
            val figOrderKey = when {
                capLn != null -> (capLn.rowIndex * 1000) - 1
                nearestIdx != null -> {
                    val nl = lines[nearestIdx]
                    val before = fw.cand.normalizedBox.y0 <= nl.normalizedBox.y0
                    nl.rowIndex * 1000 + nearestIdx + (if (before) -1 else 1)
                }
                else -> (fw.cand.normalizedBox.y0 * 100_000f).toInt()
            }
            figFlowItems.add(
                figOrderKey to OcrElement(
                    id = fw.cand.regionId,
                    type = fw.cand.elementType,
                    pageNo = pageNo,
                    box = fw.cand.normalizedBox,
                    text = capLn?.text ?: "",
                    rawText = internalTxt ?: "",
                    readingOrder = 0,
                    confidence = fw.cand.confidence,
                    source = "visual_layout_v3",
                    modelVersion = modelVersion,
                    metadata = mapOf(
                        "subtype" to fw.cand.subtype.dbValue,
                        "hasInternalText" to (internalTxt != null).toString()
                    )
                )
            )
        }

        // Remaining prose lines keep their PageLayoutAnalyzer XY-Cut++ RTL order (never re-sort by y0!).
        val proseHeights = lines.indices
            .filter { it !in consumed }
            .map { (lines[it].normalizedBox.y1 - lines[it].normalizedBox.y0).toDouble() }
            .filter { it > 0.0 }
        var bodyMedH = if (proseHeights.isNotEmpty()) ArabicImageOps.medianDouble(proseHeights).coerceAtLeast(0.012) else medH
        if (proseHeights.size == 2) {
            val lo = min(proseHeights[0], proseHeights[1])
            val hi = max(proseHeights[0], proseHeights[1])
            if (lo > 0.0 && hi / lo >= 1.28) bodyMedH = lo
        }
        val proseFlowItems = ArrayList<Pair<Int, OcrElement>>()
        lines.forEachIndexed { idx, ln ->
            if (idx in consumed) return@forEachIndexed
            val lh = (ln.normalizedBox.y1 - ln.normalizedBox.y0).toDouble()
            val elType = when {
                ln.regionType == OcrRegionType.HEADING_CANDIDATE || lh >= bodyMedH * 1.24 ||
                    (HEADING_RE.containsMatchIn(ln.text) && ln.text.length <= 70 && lh >= bodyMedH * 1.05) -> OcrElementType.HEADING
                ln.regionType == OcrRegionType.EQUATION_CANDIDATE ||
                    (EQUATION_RE.containsMatchIn(ln.text) && !ARABIC_RE.containsMatchIn(ln.text)) -> OcrElementType.EQUATION
                ln.regionType == OcrRegionType.QUOTE_CANDIDATE || QURAN_HADITH_RE.containsMatchIn(ln.text) -> OcrElementType.QUOTE
                else -> OcrElementType.PARAGRAPH
            }
            proseFlowItems.add(
                (ln.rowIndex * 1000 + idx) to OcrElement(
                    id = "ln_${idx + 1}",
                    type = elType,
                    pageNo = pageNo,
                    box = ln.normalizedBox,
                    text = ln.text,
                    readingOrder = 0,
                    confidence = ln.avgConfidence,
                    modelVersion = modelVersion
                )
            )
        }

        val combinedMain = (proseFlowItems + tableFlowItems + poetryFlowItems + figFlowItems)
            .sortedBy { it.first }
        var prevMainId: String? = null
        for ((_, el) in combinedMain) {
            val assigned = el.copy(readingOrder = orderSeq++)
            elements.add(assigned)
            if (prevMainId != null) {
                relations.add(OcrRelation(prevMainId, assigned.id, OcrRelationType.FOLLOWS, 0.9f))
            }
            prevMainId = assigned.id
            // Attach caption right after its figure
            val matchingFig = figWorks.firstOrNull { it.cand.regionId == el.id && it.captionIdx != null }
            if (matchingFig != null) {
                val ci = matchingFig.captionIdx!!
                elements.add(
                    OcrElement(
                        id = "ln_${ci + 1}",
                        type = OcrElementType.CAPTION,
                        pageNo = pageNo,
                        box = lines[ci].normalizedBox,
                        text = lines[ci].text,
                        readingOrder = orderSeq++,
                        confidence = lines[ci].avgConfidence,
                        modelVersion = modelVersion,
                        metadata = mapOf("targetId" to el.id)
                    )
                )
            }
        }

        // Geometric footnote candidates (confirmed anchor linking is delegated to MaktabatunaFootnoteEngine on JS side)
        for (idx in footnoteIdx) {
            val ln = lines[idx]
            elements.add(
                OcrElement(
                    id = "ln_${idx + 1}",
                    type = OcrElementType.FOOTNOTE,
                    pageNo = pageNo,
                    box = ln.normalizedBox,
                    text = ln.text,
                    readingOrder = orderSeq++,
                    confidence = ln.avgConfidence,
                    source = "geometric_candidate",
                    modelVersion = modelVersion
                )
            )
        }

        // Geometric marginal notes
        for (idx in marginalIdx) {
            val ln = lines[idx]
            val side = if ((ln.normalizedBox.x0 + ln.normalizedBox.x1) * 0.5f > 0.5f) "right" else "left"
            elements.add(
                OcrElement(
                    id = "ln_${idx + 1}",
                    type = OcrElementType.MARGINAL_NOTE,
                    pageNo = pageNo,
                    box = ln.normalizedBox,
                    text = ln.text,
                    readingOrder = orderSeq++,
                    confidence = ln.avgConfidence,
                    source = "geometric_margin_v3",
                    modelVersion = modelVersion,
                    metadata = mapOf("side" to side)
                )
            )
        }

        // Bottom chrome elements
        for ((idx, ct) in chromeBot) {
            val ln = lines[idx]
            elements.add(
                OcrElement(
                    id = "ln_${idx + 1}",
                    type = ct,
                    pageNo = pageNo,
                    box = ln.normalizedBox,
                    text = ln.text,
                    readingOrder = orderSeq++,
                    confidence = ln.avgConfidence,
                    modelVersion = modelVersion
                )
            )
        }

        val ordered = elements.sortedBy { it.readingOrder }
        val formattedText = renderText(ordered)
        val markdown = renderMarkdown(ordered, tables, figures)
        val html = renderHtml(pageNo, ordered, tables, figures)
        val ttsBodyText = buildTtsSafeText(ordered)

        // Update readingOrder stored on figure models
        val figOrderMap = ordered.associate { it.id to it.readingOrder }
        val finalFigures = figures.map { it.copy(readingOrder = figOrderMap[it.figureId] ?: it.readingOrder) }

        return OcrPageDocument(
            schemaVersion = 3,
            bookKey = bookKey,
            pageNo = pageNo,
            imageWidth = imageWidth,
            imageHeight = imageHeight,
            readingDirection = "rtl",
            hasFrameBorder = hasFrameBorder,
            hasFootnoteDivider = hasFootnoteDivider,
            elements = ordered,
            relations = relations,
            tables = tables,
            figures = finalFigures,
            rules = rules,
            formattedText = formattedText,
            markdown = markdown,
            html = html,
            rawText = rawPageText,
            ttsBodyText = ttsBodyText,
            warnings = warnings
        )
    }

    private fun classifyChrome(ln: RecognizedLine, medH: Double): OcrElementType? {
        return when (ln.regionType) {
            OcrRegionType.HEADER_CANDIDATE -> OcrElementType.HEADER
            OcrRegionType.FOOTER_CANDIDATE -> OcrElementType.FOOTER
            OcrRegionType.PAGE_NUMBER_CANDIDATE -> OcrElementType.PAGE_NUMBER
            else -> {
                val b = ln.normalizedBox
                val t = ln.text.trim()
                if (t.isEmpty()) return null
                if ((b.y1 <= 0.095f || b.y0 >= 0.905f) && PAGE_NUM_RE.matches(t) && (b.x1 - b.x0) <= 0.25f) {
                    return OcrElementType.PAGE_NUMBER
                }
                if (b.y1 <= 0.08f && (b.y1 - b.y0) <= medH * 1.15 && t.length <= 90 && !CAPTION_RE.containsMatchIn(t)) {
                    return OcrElementType.HEADER
                }
                if (b.y0 >= 0.935f && (b.y1 - b.y0) <= medH * 1.05 && t.length <= 90) {
                    return OcrElementType.FOOTER
                }
                null
            }
        }
    }

    private fun buildTableModel(
        tableId: String,
        tableLines: List<RecognizedLine>,
        rules: List<VisualRule>
    ): OcrTableModel {
        val byRow = tableLines.groupBy { it.rowIndex }.toSortedMap().values.map { r ->
            r.sortedByDescending { it.normalizedBox.x1 }
        }
        val tblBox = unionNormBox(tableLines.map { it.normalizedBox })
        val localV = rules.filter {
            !it.isHorizontal && ((it.x0 + it.x1) * 0.5f) in (tblBox.x0 - 0.01f)..(tblBox.x1 + 0.01f)
        }.map { (it.x0 + it.x1) * 0.5f }.sortedDescending()
        val localH = rules.filter {
            it.isHorizontal && ((it.y0 + it.y1) * 0.5f) in (tblBox.y0 - 0.01f)..(tblBox.y1 + 0.01f)
        }
        val hasGrid = localV.size >= 2 && localH.size >= 2

        val colIntervals = if (localV.size >= 3) {
            (0 until localV.size - 1).map { i -> localV[i + 1] to localV[i] }
        } else {
            val iv = tableLines.map { it.normalizedBox.x0 to it.normalizedBox.x1 }.sortedBy { it.first }
            val merged = mutableListOf<Pair<Float, Float>>()
            for ((a, b) in iv) {
                if (merged.isNotEmpty() && a <= merged.last().second + 0.005f) {
                    merged[merged.lastIndex] = merged.last().first to max(merged.last().second, b)
                } else {
                    merged.add(a to b)
                }
            }
            merged.sortedByDescending { (it.first + it.second) * 0.5f }
        }

        val colCount = max(colIntervals.size, 1)
        val gridRows = ArrayList<List<String>>()
        val cells = ArrayList<OcrTableCell>()
        var emptyCells = 0

        byRow.forEachIndexed { rIdx, rLines ->
            val rowArr = Array(colCount) { "" }
            for (ln in rLines) {
                val cx = (ln.normalizedBox.x0 + ln.normalizedBox.x1) * 0.5f
                var bestCol = 0
                var bestDist = Float.MAX_VALUE
                colIntervals.forEachIndexed { ci, (x0, x1) ->
                    val d = abs(cx - (x0 + x1) * 0.5f)
                    if (d < bestDist) { bestDist = d; bestCol = ci }
                }
                rowArr[bestCol] = if (rowArr[bestCol].isEmpty()) ln.text.trim() else "${rowArr[bestCol]} ${ln.text.trim()}"
                cells.add(OcrTableCell(rIdx, bestCol, 1, 1, rIdx == 0, ln.text.trim(), ln.normalizedBox, ln.avgConfidence))
            }
            emptyCells += rowArr.count { it.isEmpty() }
            gridRows.add(rowArr.toList())
        }

        val issues = mutableListOf<String>()
        val fillRatio = 1f - (emptyCells.toFloat() / max(1, gridRows.size * colCount))
        if (colCount < 2) issues.add("تعذر فصل الأعمدة بدقة")
        if (fillRatio < 0.55f) issues.add("نسبة خلايا فارغة مرتفعة")

        val headers = if (gridRows.size >= 2) gridRows[0] else emptyList()
        val dataRows = if (gridRows.size >= 2) gridRows.drop(1) else gridRows
        val avgConf = tableLines.map { it.avgConfidence }.average().toFloat()
        val conf = (avgConf * (0.45f + 0.55f * fillRatio) * if (hasGrid) 1.05f else 0.95f).coerceIn(0.1f, 1f)
        val md = buildMarkdownTable(headers, dataRows, colCount)
        val html = buildHtmlTable(tableId, headers, dataRows)
        return OcrTableModel(
            tableId = tableId,
            box = tblBox,
            rowCount = gridRows.size,
            colCount = colCount,
            isRtl = true,
            hasExplicitGrid = hasGrid,
            headers = headers,
            rows = dataRows,
            cells = cells,
            markdown = md,
            html = html,
            confidence = conf,
            needsReview = issues.isNotEmpty() || conf < 0.65f,
            issues = issues
        )
    }

    private fun buildMarkdownTable(headers: List<String>, rows: List<List<String>>, cols: Int): String {
        fun esc(s: String) = s.replace("|", "\\|").replace("\n", " ").trim()
        val hdr = if (headers.isNotEmpty()) headers else rows.firstOrNull().orEmpty()
        val body = if (headers.isNotEmpty()) rows else rows.drop(1)
        val paddedHdr = (0 until cols).map { i -> esc(hdr.getOrElse(i) { "" }) }
        val sb = StringBuilder()
        sb.append("| ").append(paddedHdr.joinToString(" | ")).append(" |\n")
        sb.append("| ").append(paddedHdr.joinToString(" | ") { "---" }).append(" |")
        for (r in body) {
            val pr = (0 until cols).map { i -> esc(r.getOrElse(i) { "" }) }
            sb.append("\n| ").append(pr.joinToString(" | ")).append(" |")
        }
        return sb.toString()
    }

    private fun buildHtmlTable(id: String, headers: List<String>, rows: List<List<String>>): String {
        fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        val sb = StringBuilder("<table dir=\"rtl\" class=\"ocr-table\" data-table-id=\"").append(esc(id)).append("\">")
        if (headers.isNotEmpty()) {
            sb.append("<thead><tr>")
            for (h in headers) sb.append("<th>").append(esc(h)).append("</th>")
            sb.append("</tr></thead>")
        }
        sb.append("<tbody>")
        for (r in rows) {
            sb.append("<tr>")
            for (c in r) sb.append("<td>").append(esc(c)).append("</td>")
            sb.append("</tr>")
        }
        sb.append("</tbody></table>")
        return sb.toString()
    }

    private fun buildTtsSafeText(ordered: List<OcrElement>): String {
        val allowed = setOf(
            OcrElementType.HEADING,
            OcrElementType.PARAGRAPH,
            OcrElementType.MAIN_TEXT,
            OcrElementType.QUOTE,
            OcrElementType.POETRY
        )
        return ordered
            .filter { it.type in allowed && it.text.isNotBlank() }
            .joinToString("\n") { it.text.replace("***", "—").trim() }
    }

    private fun renderText(ordered: List<OcrElement>): String {
        val out = ArrayList<String>()
        val hdrs = ordered.filter { it.type == OcrElementType.HEADER }
        if (hdrs.isNotEmpty()) out.add("[عنوان الصفحة] ${hdrs.joinToString(" · ") { it.text }}")
        out.add("[المتن]")
        for (el in ordered) {
            when (el.type) {
                OcrElementType.HEADING, OcrElementType.PARAGRAPH, OcrElementType.MAIN_TEXT,
                OcrElementType.QUOTE, OcrElementType.POETRY, OcrElementType.EQUATION -> out.add(el.text)
                OcrElementType.TABLE -> out.add("[جدول: ${el.id}]")
                OcrElementType.DIAGRAM -> out.add("[مخطط: ${el.id}]${if (el.text.isNotBlank()) " (${el.text})" else ""}")
                OcrElementType.IMAGE, OcrElementType.FIGURE -> out.add("[صورة: ${el.id}]${if (el.text.isNotBlank()) " (${el.text})" else ""}")
                else -> {}
            }
        }
        val mns = ordered.filter { it.type == OcrElementType.MARGINAL_NOTE }
        if (mns.isNotEmpty()) {
            out.add("")
            out.add("[الهوامش الجانبية]")
            mns.forEach { out.add(it.text) }
        }
        val fns = ordered.filter { it.type == OcrElementType.FOOTNOTE }
        if (fns.isNotEmpty()) {
            out.add("")
            out.add("[الحواشي]")
            fns.forEach { out.add(it.text) }
        }
        return out.joinToString("\n").trim()
    }

    private fun renderMarkdown(
        ordered: List<OcrElement>,
        tables: List<OcrTableModel>,
        figures: List<OcrFigureModel>
    ): String {
        val tblMap = tables.associateBy { it.tableId }
        val figMap = figures.associateBy { it.figureId }
        val out = ArrayList<String>()
        for (el in ordered) {
            when (el.type) {
                OcrElementType.HEADER -> out.add("> [عنوان الصفحة] ${el.text}\n")
                OcrElementType.HEADING -> out.add("### ${el.text}\n")
                OcrElementType.QUOTE -> out.add("> ${el.text}\n")
                OcrElementType.POETRY -> out.add("> ${el.text.replace("\n", "\n> ")}\n")
                OcrElementType.EQUATION -> out.add("`${el.text}`\n")
                OcrElementType.PARAGRAPH, OcrElementType.MAIN_TEXT -> out.add("${el.text}\n")
                OcrElementType.TABLE -> tblMap[el.id]?.let { out.add("[جدول: ${it.tableId}]\n${it.markdown}\n") }
                OcrElementType.IMAGE, OcrElementType.FIGURE, OcrElementType.DIAGRAM -> {
                    val lbl = if (el.type == OcrElementType.DIAGRAM) "مخطط" else "صورة"
                    val cap = figMap[el.id]?.captionText
                    out.add("[$lbl: ${el.id}]${if (!cap.isNullOrBlank()) " — $cap" else ""}\n")
                }
                else -> {}
            }
        }
        val mns = ordered.filter { it.type == OcrElementType.MARGINAL_NOTE }
        if (mns.isNotEmpty()) {
            out.add("#### الهوامش الجانبية")
            mns.forEach { out.add("- ${it.text}") }
            out.add("")
        }
        val fns = ordered.filter { it.type == OcrElementType.FOOTNOTE }
        if (fns.isNotEmpty()) {
            out.add("#### الحواشي")
            fns.forEach { out.add(it.text) }
        }
        return out.joinToString("\n").trim() + "\n"
    }

    private fun renderHtml(
        pageNo: Int,
        ordered: List<OcrElement>,
        tables: List<OcrTableModel>,
        figures: List<OcrFigureModel>
    ): String {
        fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        val tblMap = tables.associateBy { it.tableId }
        val figMap = figures.associateBy { it.figureId }
        val sb = StringBuilder("<article class=\"ocr-doc\" dir=\"rtl\" data-page=\"$pageNo\">")
        for (el in ordered) {
            when (el.type) {
                OcrElementType.HEADER -> sb.append("<header class=\"ocr-doc-hdr\">").append(esc(el.text)).append("</header>")
                OcrElementType.HEADING -> sb.append("<h2>").append(esc(el.text)).append("</h2>")
                OcrElementType.QUOTE -> sb.append("<blockquote>").append(esc(el.text)).append("</blockquote>")
                OcrElementType.POETRY -> sb.append("<div class=\"ocr-poetry\">").append(esc(el.text).replace("\n", "<br>")).append("</div>")
                OcrElementType.EQUATION -> sb.append("<div class=\"ocr-eq\" dir=\"ltr\">").append(esc(el.text)).append("</div>")
                OcrElementType.PARAGRAPH, OcrElementType.MAIN_TEXT -> sb.append("<p>").append(esc(el.text)).append("</p>")
                OcrElementType.TABLE -> tblMap[el.id]?.let { sb.append(it.html) }
                OcrElementType.IMAGE, OcrElementType.FIGURE, OcrElementType.DIAGRAM -> {
                    val lbl = if (el.type == OcrElementType.DIAGRAM) "مخطط" else "صورة"
                    val cap = figMap[el.id]?.captionText
                    sb.append("<figure class=\"ocr-fig\"><div class=\"ocr-fig-mark\">[$lbl: ").append(esc(el.id)).append("]</div>")
                    if (!cap.isNullOrBlank()) sb.append("<figcaption>").append(esc(cap)).append("</figcaption>")
                    sb.append("</figure>")
                }
                else -> {}
            }
        }
        val mns = ordered.filter { it.type == OcrElementType.MARGINAL_NOTE }
        if (mns.isNotEmpty()) {
            sb.append("<aside class=\"ocr-doc-marginalia\"><h4>الهوامش الجانبية</h4><ul>")
            mns.forEach { sb.append("<li>").append(esc(it.text)).append("</li>") }
            sb.append("</ul></aside>")
        }
        val fns = ordered.filter { it.type == OcrElementType.FOOTNOTE }
        if (fns.isNotEmpty()) {
            sb.append("<footer class=\"ocr-doc-footnotes\"><h4>الحواشي</h4><ol>")
            fns.forEach { sb.append("<li>").append(esc(it.text)).append("</li>") }
            sb.append("</ol></footer>")
        }
        sb.append("</article>")
        return sb.toString()
    }

    fun toJsonString(doc: OcrPageDocument): String {
        val elsArr = JSONArray()
        for (e in doc.elements) {
            val meta = JSONObject()
            e.metadata.forEach { (k, v) -> meta.put(k, v) }
            elsArr.put(JSONObject().apply {
                put("id", e.id)
                put("type", e.type.dbValue)
                put("pageNo", e.pageNo)
                put("box", JSONObject().put("x0", e.box.x0).put("y0", e.box.y0).put("x1", e.box.x1).put("y1", e.box.y1))
                put("text", e.text)
                put("rawText", e.rawText)
                put("readingOrder", e.readingOrder)
                put("confidence", e.confidence)
                put("status", e.status)
                put("source", e.source)
                put("modelVersion", e.modelVersion)
                put("metadata", meta)
            })
        }
        val relArr = JSONArray()
        for (r in doc.relations) {
            relArr.put(JSONObject().apply {
                put("fromId", r.fromId)
                put("toId", r.toId)
                put("type", r.type.dbValue)
                put("confidence", r.confidence)
            })
        }
        val tblArr = JSONArray()
        for (t in doc.tables) {
            tblArr.put(JSONObject().apply {
                put("tableId", t.tableId)
                put("box", JSONObject().put("x0", t.box.x0).put("y0", t.box.y0).put("x1", t.box.x1).put("y1", t.box.y1))
                put("rowCount", t.rowCount)
                put("colCount", t.colCount)
                put("isRtl", t.isRtl)
                put("hasExplicitGrid", t.hasExplicitGrid)
                val hdrArr = JSONArray()
                t.headers.forEach { hdrArr.put(it) }
                val rowsArr = JSONArray()
                for (row in t.rows) {
                    val rArr = JSONArray()
                    row.forEach { rArr.put(it) }
                    rowsArr.put(rArr)
                }
                val issuesArr = JSONArray()
                t.issues.forEach { issuesArr.put(it) }
                put("headers", hdrArr)
                put("rows", rowsArr)
                put("markdown", t.markdown)
                put("html", t.html)
                put("confidence", t.confidence)
                put("needsReview", t.needsReview)
                put("issues", issuesArr)
            })
        }
        val figArr = JSONArray()
        for (f in doc.figures) {
            figArr.put(JSONObject().apply {
                put("figureId", f.figureId)
                put("elementType", f.elementType.dbValue)
                put("subtype", f.subtype.dbValue)
                put("box", JSONObject().put("x0", f.box.x0).put("y0", f.box.y0).put("x1", f.box.x1).put("y1", f.box.y1))
                put("readingOrder", f.readingOrder)
                put("captionId", f.captionId ?: JSONObject.NULL)
                put("captionText", f.captionText ?: JSONObject.NULL)
                put("internalText", f.internalText ?: JSONObject.NULL)
                put("description", f.description ?: JSONObject.NULL)
                put("confidence", f.confidence)
            })
        }
        val ruleArr = JSONArray()
        for (r in doc.rules) {
            ruleArr.put(JSONObject().apply {
                put("x0", r.x0); put("y0", r.y0); put("x1", r.x1); put("y1", r.y1)
                put("isHorizontal", r.isHorizontal); put("role", r.role)
            })
        }
        return JSONObject().apply {
            put("schemaVersion", doc.schemaVersion)
            put("bookKey", doc.bookKey)
            put("pageNo", doc.pageNo)
            put("imageWidth", doc.imageWidth)
            put("imageHeight", doc.imageHeight)
            put("readingDirection", doc.readingDirection)
            put("hasFrameBorder", doc.hasFrameBorder)
            put("hasFootnoteDivider", doc.hasFootnoteDivider)
            put("elements", elsArr)
            put("relations", relArr)
            put("tables", tblArr)
            put("figures", figArr)
            put("rules", ruleArr)
            put("formattedText", doc.formattedText)
            put("markdown", doc.markdown)
            put("html", doc.html)
            put("rawText", doc.rawText)
            put("ttsBodyText", doc.ttsBodyText)
            put("warnings", JSONArray(doc.warnings))
        }.toString()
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

    private fun unionNormBox(boxes: List<NormalizedBox>): NormalizedBox {
        if (boxes.isEmpty()) return NormalizedBox(0f, 0f, 0f, 0f)
        return NormalizedBox(
            x0 = boxes.minOf { it.x0 },
            y0 = boxes.minOf { it.y0 },
            x1 = boxes.maxOf { it.x1 },
            y1 = boxes.maxOf { it.y1 }
        )
    }
}
