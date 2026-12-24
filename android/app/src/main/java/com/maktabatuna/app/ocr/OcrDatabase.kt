package com.maktabatuna.app.ocr

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/**
 * Independent SQLite + FTS5 persistence layer: `maktabatuna_ocr.db`.
 *
 * Strict Architecture v2.0 invariants:
 * - Zero modifications to `abl-local-library` v2 or `externalPages`.
 * - Atomic Shadow-then-Swap commits: new OCR results are inserted inactive (is_active=0),
 *   all ocr_blocks verified, then promoted in ONE transaction while preserving any
 *   existing `user_edited_text` / `is_user_edited` manual edits.
 * - Persistent `ocr_jobs` table keyed by SHA-256(bookKey, pageNo, pageHash, modelVersion, profileId).
 */
class OcrDatabase(context: Context) : SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    data class StoredSource(
        val bookKey: String,
        val uri: String,
        val sourceType: OcrSourceType,
        val sizeBytes: Long,
        val contentFingerprint: String?,
        val pageCount: Int,
        val status: String,
        val updatedAt: Long
    )

    data class StoredBlock(
        val blockOrder: Int,
        val rowIndex: Int,
        val regionId: String,
        val regionType: OcrRegionType,
        val x0: Float,
        val y0: Float,
        val x1: Float,
        val y1: Float,
        val text: String,
        val avgConfidence: Float,
        val minConfidence: Float
    )

    data class StoredPage(
        val pageId: Long,
        val bookKey: String,
        val pageNo: Int,
        val pageHash: String,
        val modelVersion: String,
        val profileId: String,
        val rawText: String,
        val normalizedText: String,
        val userEditedText: String?,
        val isUserEdited: Boolean,
        val effectiveText: String,
        val avgConfidence: Float,
        val minConfidence: Float,
        val status: OcrPageStatus,
        val errorCode: OcrErrorCode,
        val errorMessage: String?,
        val imageWidth: Int,
        val imageHeight: Int,
        val qualityJson: String?,
        val preprocessJson: String?,
        val latencyMs: Long,
        val updatedAt: Long,
        val documentJson: String? = null,
        val blocks: List<StoredBlock>
    )

    data class SearchHit(
        val pageId: Long,
        val bookKey: String,
        val pageNo: Int,
        val snippet: String,
        val matchedZone: String, // "body" | "footnote_candidate" | "table" | "caption" | "heading" | "figure" | "marginal_note"
        val avgConfidence: Float,
        val isLowConfidence: Boolean,
        val isUserEdited: Boolean,
        val status: OcrPageStatus,
        val score: Double
    )

    data class StorageStats(
        val dbBytes: Long,
        val processedPages: Int,
        val lowConfidencePages: Int,
        val userEditedPages: Int,
        val sourceCount: Int,
        val queuedJobs: Int,
        val runningJobs: Int,
        val pausedJobs: Int,
        val failedJobs: Int,
        val fts5Available: Boolean,
        val fts5Tokenizer: String
    )

    private val dbFile = context.applicationContext.getDatabasePath(DB_NAME)
    @Volatile private var fts5Available: Boolean = false
    @Volatile private var fts5Tokenizer: String = "unavailable"

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        createBaseTables(db)
        createFtsTableWithFallback(db)
    }

    override fun onOpen(db: SQLiteDatabase) {
        super.onOpen(db)
        fts5Available = checkFtsExists(db)
        if (fts5Available && fts5Tokenizer == "unavailable") {
            fts5Tokenizer = detectExistingFtsTokenizer(db)
        }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Non-destructive forward migration preserving all ocr_pages, ocr_blocks, user edits, and jobs.
        createBaseTables(db)
        if (oldVersion < 3) {
            try {
                db.execSQL("ALTER TABLE ocr_pages ADD COLUMN document_json TEXT")
            } catch (_: Throwable) {
                // Column may already exist if upgraded partially
            }
            try {
                db.execSQL("DROP TABLE IF EXISTS ocr_fts")
            } catch (_: Throwable) {
                // Ignore if unavailable
            }
            if (createFtsTableWithFallback(db)) {
                backfillFtsFromActivePages(db)
            }
        }
    }

    private fun createBaseTables(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_sources (
                book_key TEXT PRIMARY KEY,
                uri TEXT NOT NULL,
                source_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT -1,
                content_fingerprint TEXT,
                page_count INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'active',
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_pages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                book_key TEXT NOT NULL,
                page_no INTEGER NOT NULL,
                page_hash TEXT NOT NULL,
                model_version TEXT NOT NULL,
                profile_id TEXT NOT NULL,
                raw_text TEXT NOT NULL,
                normalized_text TEXT NOT NULL,
                user_edited_text TEXT,
                is_user_edited INTEGER NOT NULL DEFAULT 0,
                avg_confidence REAL NOT NULL DEFAULT 0,
                min_confidence REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                error_code TEXT NOT NULL DEFAULT 'NONE',
                error_message TEXT,
                image_width INTEGER NOT NULL DEFAULT 0,
                image_height INTEGER NOT NULL DEFAULT 0,
                quality_json TEXT,
                preprocess_json TEXT,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                document_json TEXT,
                is_active INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_pages_lookup ON ocr_pages(book_key, page_no, is_active)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_pages_hash ON ocr_pages(book_key, page_no, page_hash, model_version, profile_id)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_blocks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                page_id INTEGER NOT NULL,
                block_order INTEGER NOT NULL,
                row_index INTEGER NOT NULL,
                region_id TEXT NOT NULL,
                region_type TEXT NOT NULL,
                x0 REAL NOT NULL,
                y0 REAL NOT NULL,
                x1 REAL NOT NULL,
                y1 REAL NOT NULL,
                text TEXT NOT NULL,
                avg_confidence REAL NOT NULL,
                min_confidence REAL NOT NULL,
                FOREIGN KEY(page_id) REFERENCES ocr_pages(id) ON DELETE CASCADE
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_blocks_page ON ocr_blocks(page_id, block_order)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_elements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                page_id INTEGER NOT NULL,
                element_id TEXT NOT NULL,
                element_type TEXT NOT NULL,
                reading_order INTEGER NOT NULL,
                x0 REAL NOT NULL,
                y0 REAL NOT NULL,
                x1 REAL NOT NULL,
                y1 REAL NOT NULL,
                text TEXT NOT NULL,
                raw_text TEXT NOT NULL,
                confidence REAL NOT NULL,
                status TEXT NOT NULL DEFAULT 'ok',
                source TEXT NOT NULL DEFAULT 'ocr_waraqa_v1',
                model_version TEXT NOT NULL DEFAULT 'waraqa-v1-int8-2026',
                metadata_json TEXT,
                FOREIGN KEY(page_id) REFERENCES ocr_pages(id) ON DELETE CASCADE
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_elements_page ON ocr_elements(page_id, reading_order)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_elements_type ON ocr_elements(page_id, element_type)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_relations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                page_id INTEGER NOT NULL,
                from_id TEXT NOT NULL,
                to_id TEXT NOT NULL,
                relation_type TEXT NOT NULL,
                confidence REAL NOT NULL DEFAULT 1.0,
                FOREIGN KEY(page_id) REFERENCES ocr_pages(id) ON DELETE CASCADE
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_relations_page ON ocr_relations(page_id)")

        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS ocr_jobs (
                dedup_key TEXT PRIMARY KEY,
                book_key TEXT NOT NULL,
                page_no INTEGER NOT NULL,
                page_hash TEXT NOT NULL,
                model_version TEXT NOT NULL,
                profile_id TEXT NOT NULL,
                source_uri TEXT NOT NULL,
                source_type TEXT NOT NULL,
                priority INTEGER NOT NULL,
                status TEXT NOT NULL,
                pause_reason TEXT NOT NULL DEFAULT 'none',
                attempt_count INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 2,
                subscribers_json TEXT NOT NULL,
                error_code TEXT NOT NULL DEFAULT 'NONE',
                error_message TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_jobs_status ON ocr_jobs(status, priority, created_at)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_ocr_jobs_book ON ocr_jobs(book_key, status)")
    }

    /**
     * API 26–29 SQLite compatibility:
     * `remove_diacritics 2` requires SQLite 3.27+ (Android 11+).
     * Falls back cleanly to `remove_diacritics 1`, then plain `unicode61`, then LIKE search.
     */
    private fun createFtsTableWithFallback(db: SQLiteDatabase): Boolean {
        val candidates = listOf(
            "unicode61 remove_diacritics 2",
            "unicode61 remove_diacritics 1",
            "unicode61"
        )
        for (tok in candidates) {
            try {
                db.execSQL(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS ocr_fts USING fts5(
                        page_id UNINDEXED,
                        book_key UNINDEXED,
                        page_no UNINDEXED,
                        searchable_text,
                        footnote_text,
                        table_text,
                        caption_text,
                        heading_text,
                        figure_text,
                        tokenize='$tok'
                    )
                    """.trimIndent()
                )
                fts5Available = true
                fts5Tokenizer = tok
                return true
            } catch (_: Throwable) {
                // Try next tokenizer candidate
            }
        }
        fts5Available = false
        fts5Tokenizer = "like_fallback"
        return false
    }

    private fun checkFtsExists(db: SQLiteDatabase): Boolean {
        return try {
            db.rawQuery(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ocr_fts' LIMIT 1",
                null
            ).use { it.moveToFirst() }
        } catch (_: Throwable) {
            false
        }
    }

    private fun detectExistingFtsTokenizer(db: SQLiteDatabase): String {
        return try {
            db.rawQuery(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name='ocr_fts' LIMIT 1",
                null
            ).use { c ->
                if (c.moveToFirst()) {
                    val sql = c.getString(0) ?: return@use "unicode61"
                    val match = Regex("tokenize\\s*=\\s*'([^']+)'", RegexOption.IGNORE_CASE).find(sql)
                    match?.groupValues?.getOrNull(1) ?: "unicode61"
                } else {
                    "unavailable"
                }
            }
        } catch (_: Throwable) {
            "unicode61"
        }
    }

    private fun backfillFtsFromActivePages(db: SQLiteDatabase) {
        db.rawQuery(
            "SELECT id, book_key, page_no, normalized_text, user_edited_text, is_user_edited FROM ocr_pages WHERE is_active=1",
            null
        ).use { c ->
            while (c.moveToNext()) {
                val pageId = c.getLong(0)
                val bookKey = c.getString(1)
                val pageNo = c.getInt(2)
                val normalized = c.getString(3) ?: ""
                val edited = if (c.isNull(4)) null else c.getString(4)
                val isEdited = c.getInt(5) == 1
                val searchable = if (isEdited && !edited.isNullOrBlank()) {
                    WaraqaDecoder.normalizeArabicForSearch(edited)
                } else {
                    normalized
                }
                val fnText = loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE.dbValue, OcrRegionType.MARGINAL_NOTE_CANDIDATE.dbValue))
                val tblText = loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.TABLE_CANDIDATE.dbValue))
                val capText = loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.CAPTION_CANDIDATE.dbValue))
                val hdrText = loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.HEADING_CANDIDATE.dbValue))
                val figText = loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.FIGURE_CANDIDATE.dbValue, OcrRegionType.DIAGRAM_CANDIDATE.dbValue))
                val cv = ContentValues().apply {
                    put("page_id", pageId)
                    put("book_key", bookKey)
                    put("page_no", pageNo)
                    put("searchable_text", searchable)
                    put("footnote_text", fnText)
                    put("table_text", tblText)
                    put("caption_text", capText)
                    put("heading_text", hdrText)
                    put("figure_text", figText)
                }
                db.insert("ocr_fts", null, cv)
            }
        }
    }

    private fun loadZoneNormalizedForPage(db: SQLiteDatabase, pageId: Long, regionTypes: List<String>): String {
        if (regionTypes.isEmpty()) return ""
        val sb = StringBuilder()
        val placeholders = regionTypes.joinToString(",") { "?" }
        val args = arrayOf(pageId.toString()) + regionTypes.toTypedArray()
        db.rawQuery(
            "SELECT text FROM ocr_blocks WHERE page_id=? AND region_type IN ($placeholders) ORDER BY block_order ASC",
            args
        ).use { c ->
            while (c.moveToNext()) {
                val t = c.getString(0)
                if (!t.isNullOrBlank()) {
                    if (sb.isNotEmpty()) sb.append('\n')
                    sb.append(t)
                }
            }
        }
        return if (sb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(sb.toString())
    }

    private fun loadFootnoteNormalizedForPage(db: SQLiteDatabase, pageId: Long): String =
        loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE.dbValue, OcrRegionType.MARGINAL_NOTE_CANDIDATE.dbValue))

    fun isFts5Available(): Boolean = fts5Available

    fun getFts5Tokenizer(): String = fts5Tokenizer

    fun upsertSource(ref: PageSourceRef, sizeBytes: Long, fingerprint: String?, pageCount: Int, status: String = "active") {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("book_key", ref.bookKey)
            put("uri", ref.sourceUri.toString())
            put("source_type", ref.sourceType.dbValue)
            put("size_bytes", sizeBytes)
            put("content_fingerprint", fingerprint)
            put("page_count", pageCount)
            put("status", status)
            put("updated_at", System.currentTimeMillis())
        }
        db.insertWithOnConflict("ocr_sources", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getSource(bookKey: String): StoredSource? {
        readableDatabase.rawQuery(
            "SELECT book_key, uri, source_type, size_bytes, content_fingerprint, page_count, status, updated_at FROM ocr_sources WHERE book_key=? LIMIT 1",
            arrayOf(bookKey)
        ).use { c ->
            if (!c.moveToFirst()) return null
            return StoredSource(
                bookKey = c.getString(0),
                uri = c.getString(1),
                sourceType = OcrSourceType.fromDb(c.getString(2)),
                sizeBytes = c.getLong(3),
                contentFingerprint = if (c.isNull(4)) null else c.getString(4),
                pageCount = c.getInt(5),
                status = c.getString(6),
                updatedAt = c.getLong(7)
            )
        }
    }

    /**
     * Atomic Shadow-then-Swap page commit.
     * Preserves any prior `user_edited_text`, updates FTS5 body+footnote index atomically,
     * and prunes inactive historical rows beyond the latest 2 revisions per page.
     */
    fun commitPageAtomic(output: OcrPageOutput): Long {
        val db = writableDatabase
        val now = System.currentTimeMillis()
        val id = output.identity

        db.beginTransaction()
        try {
            var prevActiveId: Long = -1L
            var carriedUserEdit: String? = null
            var carriedEditedFlag = 0
            db.rawQuery(
                "SELECT id, user_edited_text, is_user_edited FROM ocr_pages WHERE book_key=? AND page_no=? AND is_active=1 LIMIT 1",
                arrayOf(id.bookKey, id.pageNo.toString())
            ).use { c ->
                if (c.moveToFirst()) {
                    prevActiveId = c.getLong(0)
                    if (c.getInt(2) == 1 && !c.isNull(1)) {
                        carriedUserEdit = c.getString(1)
                        carriedEditedFlag = 1
                    }
                }
            }

            val qualityJson = JSONObject().apply {
                put("medianBackground", output.quality.medianBackground)
                put("contrastStd", output.quality.contrastStd)
                put("yellownessScore", output.quality.yellownessScore)
                put("shadowGradientScore", output.quality.shadowGradientScore)
                put("noiseScore", output.quality.noiseScore)
                put("estimatedSkewDeg", output.quality.estimatedSkewDeg)
            }.toString()

            val preprocessJson = JSONObject().apply {
                put("inverted", output.preprocess.inverted)
                put("deskewDeg", output.preprocess.deskewDeg)
                put("shadowRemoved", output.preprocess.shadowRemoved)
                put("localContrastApplied", output.preprocess.localContrastApplied)
                put("denoised", output.preprocess.denoised)
                put("upscaledFactor", output.preprocess.upscaledFactor)
                put("profileId", output.preprocess.profileId)
            }.toString()

            val docJson = output.document?.let { try { OcrDocumentBuilder.toJsonString(it) } catch (_: Throwable) { null } }

            val pageValues = ContentValues().apply {
                put("book_key", id.bookKey)
                put("page_no", id.pageNo)
                put("page_hash", id.pageHash)
                put("model_version", id.modelVersion)
                put("profile_id", id.profileId)
                put("raw_text", output.rawText)
                put("normalized_text", output.normalizedText)
                if (carriedEditedFlag == 1) put("user_edited_text", carriedUserEdit) else putNull("user_edited_text")
                put("is_user_edited", carriedEditedFlag)
                put("avg_confidence", output.avgConfidence)
                put("min_confidence", output.minConfidence)
                put("status", output.status.dbValue)
                put("error_code", output.errorCode.name)
                put("error_message", output.errorMessage)
                put("image_width", output.imageWidth)
                put("image_height", output.imageHeight)
                put("quality_json", qualityJson)
                put("preprocess_json", preprocessJson)
                put("latency_ms", output.latencyMs)
                if (docJson != null) put("document_json", docJson) else putNull("document_json")
                put("is_active", 0)
                put("created_at", now)
                put("updated_at", now)
            }
            val newPageId = db.insertOrThrow("ocr_pages", null, pageValues)

            var insertedBlocks = 0
            val footnoteSb = StringBuilder()
            val tableSb = StringBuilder()
            val captionSb = StringBuilder()
            val headingSb = StringBuilder()
            val figureSb = StringBuilder()

            for ((idx, line) in output.lines.withIndex()) {
                val bcv = ContentValues().apply {
                    put("page_id", newPageId)
                    put("block_order", idx)
                    put("row_index", line.rowIndex)
                    put("region_id", line.regionId)
                    put("region_type", line.regionType.dbValue)
                    put("x0", line.normalizedBox.x0)
                    put("y0", line.normalizedBox.y0)
                    put("x1", line.normalizedBox.x1)
                    put("y1", line.normalizedBox.y1)
                    put("text", line.text)
                    put("avg_confidence", line.avgConfidence)
                    put("min_confidence", line.minConfidence)
                }
                db.insertOrThrow("ocr_blocks", null, bcv)
                if (line.text.isNotBlank()) {
                    when (line.regionType) {
                        OcrRegionType.MARGIN_OR_FOOTNOTE_CANDIDATE,
                        OcrRegionType.MARGINAL_NOTE_CANDIDATE -> {
                            if (footnoteSb.isNotEmpty()) footnoteSb.append('\n')
                            footnoteSb.append(line.text)
                        }
                        OcrRegionType.TABLE_CANDIDATE -> {
                            if (tableSb.isNotEmpty()) tableSb.append('\n')
                            tableSb.append(line.text)
                        }
                        OcrRegionType.CAPTION_CANDIDATE -> {
                            if (captionSb.isNotEmpty()) captionSb.append('\n')
                            captionSb.append(line.text)
                        }
                        OcrRegionType.HEADING_CANDIDATE -> {
                            if (headingSb.isNotEmpty()) headingSb.append('\n')
                            headingSb.append(line.text)
                        }
                        OcrRegionType.FIGURE_CANDIDATE,
                        OcrRegionType.DIAGRAM_CANDIDATE -> {
                            if (figureSb.isNotEmpty()) figureSb.append('\n')
                            figureSb.append(line.text)
                        }
                        else -> {}
                    }
                }
                insertedBlocks++
            }

            // Persist Document Intelligence v3 logical elements and relations atomically
            val doc = output.document
            if (doc != null) {
                for (el in doc.elements) {
                    val metaJson = if (el.metadata.isNotEmpty()) {
                        JSONObject().also { m -> el.metadata.forEach { (k, v) -> m.put(k, v) } }.toString()
                    } else null
                    val ecv = ContentValues().apply {
                        put("page_id", newPageId)
                        put("element_id", el.id)
                        put("element_type", el.type.dbValue)
                        put("reading_order", el.readingOrder)
                        put("x0", el.box.x0)
                        put("y0", el.box.y0)
                        put("x1", el.box.x1)
                        put("y1", el.box.y1)
                        put("text", el.text)
                        put("raw_text", el.rawText)
                        put("confidence", el.confidence)
                        put("status", el.status)
                        put("source", el.source)
                        put("model_version", el.modelVersion)
                        if (metaJson != null) put("metadata_json", metaJson) else putNull("metadata_json")
                    }
                    db.insertOrThrow("ocr_elements", null, ecv)

                    if (el.text.isNotBlank()) {
                        when (el.type) {
                            OcrElementType.FOOTNOTE, OcrElementType.MARGINAL_NOTE -> {
                                if (!footnoteSb.contains(el.text)) {
                                    if (footnoteSb.isNotEmpty()) footnoteSb.append('\n')
                                    footnoteSb.append(el.text)
                                }
                            }
                            OcrElementType.TABLE -> {
                                if (tableSb.isNotEmpty()) tableSb.append('\n')
                                tableSb.append(el.rawText.ifBlank { el.text })
                            }
                            OcrElementType.CAPTION -> {
                                if (captionSb.isNotEmpty()) captionSb.append('\n')
                                captionSb.append(el.text)
                            }
                            OcrElementType.HEADING -> {
                                if (headingSb.isNotEmpty()) headingSb.append('\n')
                                headingSb.append(el.text)
                            }
                            OcrElementType.IMAGE, OcrElementType.FIGURE, OcrElementType.DIAGRAM -> {
                                if (el.rawText.isNotBlank()) {
                                    if (figureSb.isNotEmpty()) figureSb.append('\n')
                                    figureSb.append(el.rawText)
                                }
                            }
                            else -> {}
                        }
                    }
                }
                for (rel in doc.relations) {
                    val rcv = ContentValues().apply {
                        put("page_id", newPageId)
                        put("from_id", rel.fromId)
                        put("to_id", rel.toId)
                        put("relation_type", rel.type.dbValue)
                        put("confidence", rel.confidence)
                    }
                    db.insertOrThrow("ocr_relations", null, rcv)
                }
            }

            check(newPageId > 0L && insertedBlocks == output.lines.size) {
                "Shadow verification failed: inserted $insertedBlocks != ${output.lines.size}"
            }

            if (prevActiveId > 0L) {
                val deactivate = ContentValues().apply {
                    put("is_active", 0)
                    put("updated_at", now)
                }
                db.update("ocr_pages", deactivate, "id=?", arrayOf(prevActiveId.toString()))
                if (fts5Available) {
                    db.delete("ocr_fts", "page_id=?", arrayOf(prevActiveId.toString()))
                }
            }

            val activate = ContentValues().apply {
                put("is_active", 1)
                put("updated_at", now)
            }
            db.update("ocr_pages", activate, "id=?", arrayOf(newPageId.toString()))

            if (fts5Available) {
                val searchable = if (carriedEditedFlag == 1 && !carriedUserEdit.isNullOrBlank()) {
                    WaraqaDecoder.normalizeArabicForSearch(carriedUserEdit!!)
                } else {
                    output.normalizedText
                }
                val fnNormalized = if (footnoteSb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(footnoteSb.toString())
                val tblNormalized = if (tableSb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(tableSb.toString())
                val capNormalized = if (captionSb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(captionSb.toString())
                val hdrNormalized = if (headingSb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(headingSb.toString())
                val figNormalized = if (figureSb.isEmpty()) "" else WaraqaDecoder.normalizeArabicForSearch(figureSb.toString())
                val fcv = ContentValues().apply {
                    put("page_id", newPageId)
                    put("book_key", id.bookKey)
                    put("page_no", id.pageNo)
                    put("searchable_text", searchable)
                    put("footnote_text", fnNormalized)
                    put("table_text", tblNormalized)
                    put("caption_text", capNormalized)
                    put("heading_text", hdrNormalized)
                    put("figure_text", figNormalized)
                }
                db.insertOrThrow("ocr_fts", null, fcv)
            }

            // Prune stale inactive rows beyond latest 2 per (book_key, page_no) so re-OCR doesn't bloat disk.
            db.execSQL(
                """
                DELETE FROM ocr_pages
                WHERE book_key=? AND page_no=? AND is_active=0 AND id NOT IN (
                    SELECT id FROM ocr_pages
                    WHERE book_key=? AND page_no=? AND is_active=0
                    ORDER BY created_at DESC, id DESC
                    LIMIT 2
                )
                """.trimIndent(),
                arrayOf(id.bookKey, id.pageNo.toString(), id.bookKey, id.pageNo.toString())
            )

            db.setTransactionSuccessful()
            return newPageId
        } finally {
            db.endTransaction()
        }
    }

    /**
     * Persists a manual user edit while preserving `raw_text` intact and keeping FTS5 synchronized.
     */
    fun saveUserEdit(bookKey: String, pageNo: Int, editedText: String?): Boolean {
        val db = writableDatabase
        val now = System.currentTimeMillis()
        db.beginTransaction()
        try {
            var pageId = -1L
            var normalizedRaw = ""
            db.rawQuery(
                "SELECT id, normalized_text FROM ocr_pages WHERE book_key=? AND page_no=? AND is_active=1 LIMIT 1",
                arrayOf(bookKey, pageNo.toString())
            ).use { c ->
                if (!c.moveToFirst()) return false
                pageId = c.getLong(0)
                normalizedRaw = c.getString(1) ?: ""
            }

            val clearEdit = editedText.isNullOrBlank()
            val cv = ContentValues().apply {
                if (clearEdit) {
                    putNull("user_edited_text")
                    put("is_user_edited", 0)
                } else {
                    put("user_edited_text", editedText)
                    put("is_user_edited", 1)
                }
                put("updated_at", now)
            }
            db.update("ocr_pages", cv, "id=?", arrayOf(pageId.toString()))

            if (fts5Available) {
                val searchable = if (clearEdit) normalizedRaw else WaraqaDecoder.normalizeArabicForSearch(editedText!!)
                val fcv = ContentValues().apply { put("searchable_text", searchable) }
                val updated = db.update("ocr_fts", fcv, "page_id=?", arrayOf(pageId.toString()))
                if (updated == 0) {
                    val fnText = loadFootnoteNormalizedForPage(db, pageId)
                    val ins = ContentValues().apply {
                        put("page_id", pageId)
                        put("book_key", bookKey)
                        put("page_no", pageNo)
                        put("searchable_text", searchable)
                        put("footnote_text", fnText)
                        put("table_text", loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.TABLE_CANDIDATE.dbValue)))
                        put("caption_text", loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.CAPTION_CANDIDATE.dbValue)))
                        put("heading_text", loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.HEADING_CANDIDATE.dbValue)))
                        put("figure_text", loadZoneNormalizedForPage(db, pageId, listOf(OcrRegionType.FIGURE_CANDIDATE.dbValue, OcrRegionType.DIAGRAM_CANDIDATE.dbValue)))
                    }
                    db.insert("ocr_fts", null, ins)
                }
            }

            db.setTransactionSuccessful()
            return true
        } finally {
            db.endTransaction()
        }
    }

    fun getActivePage(bookKey: String, pageNo: Int): StoredPage? {
        val db = readableDatabase
        db.rawQuery(
            "SELECT * FROM ocr_pages WHERE book_key=? AND page_no=? AND is_active=1 LIMIT 1",
            arrayOf(bookKey, pageNo.toString())
        ).use { c ->
            if (!c.moveToFirst()) return null
            val pageId = c.getLong(c.getColumnIndexOrThrow("id"))
            val rawText = c.getString(c.getColumnIndexOrThrow("raw_text")) ?: ""
            val editedIdx = c.getColumnIndexOrThrow("user_edited_text")
            val userEdited = if (c.isNull(editedIdx)) null else c.getString(editedIdx)
            val isEdited = c.getInt(c.getColumnIndexOrThrow("is_user_edited")) == 1
            val blocks = loadBlocksForPage(db, pageId)
            return StoredPage(
                pageId = pageId,
                bookKey = c.getString(c.getColumnIndexOrThrow("book_key")),
                pageNo = c.getInt(c.getColumnIndexOrThrow("page_no")),
                pageHash = c.getString(c.getColumnIndexOrThrow("page_hash")),
                modelVersion = c.getString(c.getColumnIndexOrThrow("model_version")),
                profileId = c.getString(c.getColumnIndexOrThrow("profile_id")),
                rawText = rawText,
                normalizedText = c.getString(c.getColumnIndexOrThrow("normalized_text")) ?: "",
                userEditedText = userEdited,
                isUserEdited = isEdited,
                effectiveText = if (isEdited && !userEdited.isNullOrBlank()) userEdited else rawText,
                avgConfidence = c.getFloat(c.getColumnIndexOrThrow("avg_confidence")),
                minConfidence = c.getFloat(c.getColumnIndexOrThrow("min_confidence")),
                status = OcrPageStatus.fromDb(c.getString(c.getColumnIndexOrThrow("status"))),
                errorCode = OcrErrorCode.entries.firstOrNull { it.name == c.getString(c.getColumnIndexOrThrow("error_code")) } ?: OcrErrorCode.NONE,
                errorMessage = c.getString(c.getColumnIndexOrThrow("error_message")),
                imageWidth = c.getInt(c.getColumnIndexOrThrow("image_width")),
                imageHeight = c.getInt(c.getColumnIndexOrThrow("image_height")),
                qualityJson = c.getString(c.getColumnIndexOrThrow("quality_json")),
                preprocessJson = c.getString(c.getColumnIndexOrThrow("preprocess_json")),
                latencyMs = c.getLong(c.getColumnIndexOrThrow("latency_ms")),
                updatedAt = c.getLong(c.getColumnIndexOrThrow("updated_at")),
                documentJson = c.getColumnIndex("document_json").let { idx -> if (idx >= 0 && !c.isNull(idx)) c.getString(idx) else null },
                blocks = blocks
            )
        }
    }

    private fun loadBlocksForPage(db: SQLiteDatabase, pageId: Long): List<StoredBlock> {
        val out = ArrayList<StoredBlock>()
        db.rawQuery(
            "SELECT block_order, row_index, region_id, region_type, x0, y0, x1, y1, text, avg_confidence, min_confidence FROM ocr_blocks WHERE page_id=? ORDER BY block_order ASC",
            arrayOf(pageId.toString())
        ).use { c ->
            while (c.moveToNext()) {
                val rtStr = c.getString(3)
                val rt = OcrRegionType.fromDb(rtStr)
                out.add(
                    StoredBlock(
                        blockOrder = c.getInt(0),
                        rowIndex = c.getInt(1),
                        regionId = c.getString(2),
                        regionType = rt,
                        x0 = c.getFloat(4),
                        y0 = c.getFloat(5),
                        x1 = c.getFloat(6),
                        y1 = c.getFloat(7),
                        text = c.getString(8) ?: "",
                        avgConfidence = c.getFloat(9),
                        minConfidence = c.getFloat(10)
                    )
                )
            }
        }
        return out
    }

    fun getProcessedPageNumbers(bookKey: String): List<Int> {
        val list = ArrayList<Int>()
        readableDatabase.rawQuery(
            "SELECT page_no FROM ocr_pages WHERE book_key=? AND is_active=1 ORDER BY page_no ASC",
            arrayOf(bookKey)
        ).use { c ->
            while (c.moveToNext()) list.add(c.getInt(0))
        }
        return list
    }

    fun getActivePagesForBook(bookKey: String, includeBlocks: Boolean = false): List<StoredPage> {
        val db = readableDatabase
        val out = ArrayList<StoredPage>()
        db.rawQuery(
            "SELECT * FROM ocr_pages WHERE book_key=? AND is_active=1 ORDER BY page_no ASC",
            arrayOf(bookKey)
        ).use { c ->
            while (c.moveToNext()) {
                val pageId = c.getLong(c.getColumnIndexOrThrow("id"))
                val rawText = c.getString(c.getColumnIndexOrThrow("raw_text")) ?: ""
                val editedIdx = c.getColumnIndexOrThrow("user_edited_text")
                val userEdited = if (c.isNull(editedIdx)) null else c.getString(editedIdx)
                val isEdited = c.getInt(c.getColumnIndexOrThrow("is_user_edited")) == 1
                out.add(
                    StoredPage(
                        pageId = pageId,
                        bookKey = c.getString(c.getColumnIndexOrThrow("book_key")),
                        pageNo = c.getInt(c.getColumnIndexOrThrow("page_no")),
                        pageHash = c.getString(c.getColumnIndexOrThrow("page_hash")),
                        modelVersion = c.getString(c.getColumnIndexOrThrow("model_version")),
                        profileId = c.getString(c.getColumnIndexOrThrow("profile_id")),
                        rawText = rawText,
                        normalizedText = c.getString(c.getColumnIndexOrThrow("normalized_text")) ?: "",
                        userEditedText = userEdited,
                        isUserEdited = isEdited,
                        effectiveText = if (isEdited && !userEdited.isNullOrBlank()) userEdited else rawText,
                        avgConfidence = c.getFloat(c.getColumnIndexOrThrow("avg_confidence")),
                        minConfidence = c.getFloat(c.getColumnIndexOrThrow("min_confidence")),
                        status = OcrPageStatus.fromDb(c.getString(c.getColumnIndexOrThrow("status"))),
                        errorCode = OcrErrorCode.entries.firstOrNull { it.name == c.getString(c.getColumnIndexOrThrow("error_code")) } ?: OcrErrorCode.NONE,
                        errorMessage = c.getString(c.getColumnIndexOrThrow("error_message")),
                        imageWidth = c.getInt(c.getColumnIndexOrThrow("image_width")),
                        imageHeight = c.getInt(c.getColumnIndexOrThrow("image_height")),
                        qualityJson = c.getString(c.getColumnIndexOrThrow("quality_json")),
                        preprocessJson = c.getString(c.getColumnIndexOrThrow("preprocess_json")),
                        latencyMs = c.getLong(c.getColumnIndexOrThrow("latency_ms")),
                        updatedAt = c.getLong(c.getColumnIndexOrThrow("updated_at")),
                        documentJson = c.getColumnIndex("document_json").let { idx -> if (idx >= 0 && !c.isNull(idx)) c.getString(idx) else null },
                        blocks = if (includeBlocks) loadBlocksForPage(db, pageId) else emptyList()
                    )
                )
            }
        }
        return out
    }

    /**
     * Searches active OCR pages using FTS5 (with safe query escaping) and falls back cleanly to LIKE
     * if FTS5 is unavailable on the device SQLite build.
     */
    fun searchFts(query: String, bookKey: String? = null, zone: String = "all", limit: Int = 60): List<SearchHit> {
        val normQuery = WaraqaDecoder.normalizeArabicForSearch(query).trim()
        if (normQuery.length < 2) return emptyList()
        val boundedLimit = limit.coerceIn(1, 200)
        return if (fts5Available) {
            try {
                searchWithFts5(normQuery, bookKey, zone, boundedLimit)
            } catch (_: Throwable) {
                searchWithLikeFallback(normQuery, bookKey, boundedLimit)
            }
        } else {
            searchWithLikeFallback(normQuery, bookKey, boundedLimit)
        }
    }

    private fun buildSafeFtsMatchQuery(normQuery: String, zone: String): String {
        val tokens = normQuery.split(Regex("\\s+"))
            .map { it.replace("\"", "").replace("'", "").trim() }
            .filter { it.isNotEmpty() }
            .take(8)
        if (tokens.isEmpty()) return ""
        val phrase = tokens.joinToString(" ") { "\"$it\"*" }
        return when (zone) {
            "footnote", "footnotes" -> "footnote_text : ($phrase)"
            "body" -> "searchable_text : ($phrase)"
            "table", "tables" -> "table_text : ($phrase)"
            "caption", "captions" -> "caption_text : ($phrase)"
            "heading", "headings" -> "heading_text : ($phrase)"
            "figure", "figures" -> "figure_text : ($phrase)"
            else -> phrase
        }
    }

    private fun searchWithFts5(normQuery: String, bookKey: String?, zone: String, limit: Int): List<SearchHit> {
        val matchExpr = buildSafeFtsMatchQuery(normQuery, zone)
        if (matchExpr.isEmpty()) return emptyList()

        val args = ArrayList<String>()
        val sql = StringBuilder(
            """
            SELECT p.id, p.book_key, p.page_no, p.raw_text, p.user_edited_text, p.is_user_edited,
                   p.avg_confidence, p.status, f.footnote_text, f.table_text, f.caption_text,
                   f.heading_text, f.figure_text, bm25(ocr_fts) AS rank
            FROM ocr_fts f
            JOIN ocr_pages p ON p.id = f.page_id
            WHERE ocr_fts MATCH ? AND p.is_active = 1
            """.trimIndent()
        )
        args.add(matchExpr)
        if (!bookKey.isNullOrBlank()) {
            sql.append(" AND p.book_key = ?")
            args.add(bookKey)
        }
        sql.append(" ORDER BY rank ASC LIMIT ?")
        args.add(limit.toString())

        val out = ArrayList<SearchHit>()
        val firstToken = normQuery.split(Regex("\\s+")).firstOrNull { it.isNotEmpty() } ?: normQuery
        readableDatabase.rawQuery(sql.toString(), args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                val pageId = c.getLong(0)
                val bk = c.getString(1)
                val pno = c.getInt(2)
                val raw = c.getString(3) ?: ""
                val edited = if (c.isNull(4)) null else c.getString(4)
                val isEdited = c.getInt(5) == 1
                val avgConf = c.getFloat(6)
                val status = OcrPageStatus.fromDb(c.getString(7))
                val fnNorm = c.getString(8) ?: ""
                val tblNorm = c.getString(9) ?: ""
                val capNorm = c.getString(10) ?: ""
                val hdrNorm = c.getString(11) ?: ""
                val figNorm = c.getString(12) ?: ""
                val rank = c.getDouble(13)

                val effective = if (isEdited && !edited.isNullOrBlank()) edited else raw
                val matchedZone = when {
                    zone == "footnote" || zone == "footnotes" -> "footnote_candidate"
                    zone == "table" || zone == "tables" -> "table"
                    zone == "caption" || zone == "captions" -> "caption"
                    zone == "heading" || zone == "headings" -> "heading"
                    zone == "figure" || zone == "figures" -> "figure"
                    zone == "body" -> "body"
                    tblNorm.isNotEmpty() && tblNorm.contains(firstToken) -> "table"
                    capNorm.isNotEmpty() && capNorm.contains(firstToken) -> "caption"
                    hdrNorm.isNotEmpty() && hdrNorm.contains(firstToken) -> "heading"
                    figNorm.isNotEmpty() && figNorm.contains(firstToken) -> "figure"
                    fnNorm.isNotEmpty() && fnNorm.contains(firstToken) -> "footnote_candidate"
                    else -> "body"
                }
                out.add(
                    SearchHit(
                        pageId = pageId,
                        bookKey = bk,
                        pageNo = pno,
                        snippet = buildSnippet(effective, firstToken),
                        matchedZone = matchedZone,
                        avgConfidence = avgConf,
                        isLowConfidence = status == OcrPageStatus.LOW_CONFIDENCE || avgConf < 0.55f,
                        isUserEdited = isEdited,
                        status = status,
                        score = rank
                    )
                )
            }
        }
        return out
    }

    private fun searchWithLikeFallback(normQuery: String, bookKey: String?, limit: Int): List<SearchHit> {
        val pattern = "%${normQuery.replace("%", "").replace("_", "")}%"
        val args = ArrayList<String>()
        val sql = StringBuilder(
            """
            SELECT id, book_key, page_no, raw_text, user_edited_text, is_user_edited, avg_confidence, status
            FROM ocr_pages
            WHERE is_active = 1 AND normalized_text LIKE ?
            """.trimIndent()
        )
        args.add(pattern)
        if (!bookKey.isNullOrBlank()) {
            sql.append(" AND book_key = ?")
            args.add(bookKey)
        }
        sql.append(" ORDER BY page_no ASC LIMIT ?")
        args.add(limit.toString())

        val out = ArrayList<SearchHit>()
        readableDatabase.rawQuery(sql.toString(), args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                val raw = c.getString(3) ?: ""
                val edited = if (c.isNull(4)) null else c.getString(4)
                val isEdited = c.getInt(5) == 1
                val avgConf = c.getFloat(6)
                val status = OcrPageStatus.fromDb(c.getString(7))
                val effective = if (isEdited && !edited.isNullOrBlank()) edited else raw
                out.add(
                    SearchHit(
                        pageId = c.getLong(0),
                        bookKey = c.getString(1),
                        pageNo = c.getInt(2),
                        snippet = buildSnippet(effective, normQuery),
                        matchedZone = "body",
                        avgConfidence = avgConf,
                        isLowConfidence = status == OcrPageStatus.LOW_CONFIDENCE || avgConf < 0.55f,
                        isUserEdited = isEdited,
                        status = status,
                        score = 0.0
                    )
                )
            }
        }
        return out
    }

    private fun buildSnippet(text: String, needle: String): String {
        if (text.isBlank()) return ""
        val normText = WaraqaDecoder.normalizeArabicForSearch(text)
        val idx = if (needle.isNotEmpty()) normText.indexOf(needle) else -1
        if (idx < 0 || text.length <= 180) {
            return text.replace('\n', ' ').take(180).trim()
        }
        val approxPos = ((idx.toDouble() / normText.length.coerceAtLeast(1)) * text.length).toInt()
        val start = (approxPos - 70).coerceAtLeast(0)
        val end = (approxPos + 110).coerceAtMost(text.length)
        val prefix = if (start > 0) "… " else ""
        val suffix = if (end < text.length) " …" else ""
        return prefix + text.substring(start, end).replace('\n', ' ').trim() + suffix
    }

    fun getStorageStats(): StorageStats {
        val db = readableDatabase
        fun countQuery(sql: String, args: Array<String>? = null): Int {
            db.rawQuery(sql, args).use { c ->
                return if (c.moveToFirst()) c.getInt(0) else 0
            }
        }
        val walFile = java.io.File(dbFile.path + "-wal")
        val shmFile = java.io.File(dbFile.path + "-shm")
        val totalBytes = (if (dbFile.exists()) dbFile.length() else 0L) +
            (if (walFile.exists()) walFile.length() else 0L) +
            (if (shmFile.exists()) shmFile.length() else 0L)

        return StorageStats(
            dbBytes = totalBytes,
            processedPages = countQuery("SELECT COUNT(*) FROM ocr_pages WHERE is_active=1"),
            lowConfidencePages = countQuery("SELECT COUNT(*) FROM ocr_pages WHERE is_active=1 AND status='low_confidence'"),
            userEditedPages = countQuery("SELECT COUNT(*) FROM ocr_pages WHERE is_active=1 AND is_user_edited=1"),
            sourceCount = countQuery("SELECT COUNT(*) FROM ocr_sources"),
            queuedJobs = countQuery("SELECT COUNT(*) FROM ocr_jobs WHERE status='queued'"),
            runningJobs = countQuery("SELECT COUNT(*) FROM ocr_jobs WHERE status='running'"),
            pausedJobs = countQuery("SELECT COUNT(*) FROM ocr_jobs WHERE status='paused'"),
            failedJobs = countQuery("SELECT COUNT(*) FROM ocr_jobs WHERE status='failed'"),
            fts5Available = fts5Available,
            fts5Tokenizer = fts5Tokenizer
        )
    }

    /**
     * Deletes ONLY OCR records for a single book — never touches original books or library metadata.
     */
    fun deleteBookResults(bookKey: String): Int {
        val db = writableDatabase
        db.beginTransaction()
        try {
            if (fts5Available) {
                db.delete("ocr_fts", "book_key=?", arrayOf(bookKey))
            }
            val deleted = db.delete("ocr_pages", "book_key=?", arrayOf(bookKey))
            db.delete("ocr_jobs", "book_key=?", arrayOf(bookKey))
            db.delete("ocr_sources", "book_key=?", arrayOf(bookKey))
            db.setTransactionSuccessful()
            return deleted
        } finally {
            db.endTransaction()
        }
    }

    /**
     * Clears ALL OCR extracted results and job history while leaving user library completely untouched.
     */
    fun clearAllResults(): Int {
        val db = writableDatabase
        db.beginTransaction()
        try {
            if (fts5Available) {
                db.delete("ocr_fts", null, null)
            }
            val deleted = db.delete("ocr_pages", null, null)
            db.delete("ocr_jobs", null, null)
            db.delete("ocr_sources", null, null)
            db.setTransactionSuccessful()
            return deleted
        } finally {
            db.endTransaction()
        }
    }

    fun deleteBookJobs(bookKey: String): Int {
        return writableDatabase.delete("ocr_jobs", "book_key=?", arrayOf(bookKey))
    }

    fun exportBook(bookKey: String): JSONObject {
        val source = getSource(bookKey)
        val pages = getActivePagesForBook(bookKey, includeBlocks = true)
        val pagesArr = JSONArray()
        for (p in pages) {
            val blocksArr = JSONArray()
            for (b in p.blocks) {
                blocksArr.put(JSONObject().apply {
                    put("order", b.blockOrder)
                    put("rowIndex", b.rowIndex)
                    put("regionId", b.regionId)
                    put("regionType", b.regionType.dbValue)
                    put("x0", b.x0)
                    put("y0", b.y0)
                    put("x1", b.x1)
                    put("y1", b.y1)
                    put("text", b.text)
                    put("avgConfidence", b.avgConfidence)
                })
            }
            pagesArr.put(JSONObject().apply {
                put("pageNo", p.pageNo)
                put("status", p.status.dbValue)
                put("modelVersion", p.modelVersion)
                put("profileId", p.profileId)
                put("avgConfidence", p.avgConfidence)
                put("isUserEdited", p.isUserEdited)
                put("rawText", p.rawText)
                put("userEditedText", p.userEditedText ?: JSONObject.NULL)
                put("effectiveText", p.effectiveText)
                put("document", p.documentJson?.let { try { JSONObject(it) } catch (_: Exception) { JSONObject.NULL } } ?: JSONObject.NULL)
                put("blocks", blocksArr)
            })
        }
        return JSONObject().apply {
            put("bookKey", bookKey)
            put("pageCount", source?.pageCount ?: pages.size)
            put("processedCount", pages.size)
            put("exportedAt", System.currentTimeMillis())
            put("pages", pagesArr)
        }
    }

    fun hasActiveResult(identity: PageIdentity): Boolean {
        readableDatabase.rawQuery(
            """
            SELECT 1 FROM ocr_pages
            WHERE book_key=? AND page_no=? AND page_hash=? AND model_version=? AND profile_id=?
              AND is_active=1 AND status IN ('succeeded','low_confidence','empty_page')
            LIMIT 1
            """.trimIndent(),
            arrayOf(identity.bookKey, identity.pageNo.toString(), identity.pageHash, identity.modelVersion, identity.profileId)
        ).use { return it.moveToFirst() }
    }

    fun upsertJob(record: OcrJobRecord) {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("dedup_key", record.dedupKey)
            put("book_key", record.bookKey)
            put("page_no", record.pageNo)
            put("page_hash", record.pageHash)
            put("model_version", record.modelVersion)
            put("profile_id", record.profileId)
            put("source_uri", record.sourceUri)
            put("source_type", record.sourceType.dbValue)
            put("priority", record.priority.rank)
            put("status", record.status.dbValue)
            put("pause_reason", record.pauseReason.dbValue)
            put("attempt_count", record.attemptCount)
            put("max_attempts", record.maxAttempts)
            put("subscribers_json", JSONArray(record.subscribers.toList()).toString())
            put("error_code", record.errorCode.name)
            put("error_message", record.errorMessage)
            put("created_at", record.createdAt)
            put("updated_at", record.updatedAt)
        }
        db.insertWithOnConflict("ocr_jobs", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun recoverInterruptedJobs(): List<OcrJobRecord> {
        val db = writableDatabase
        val cv = ContentValues().apply {
            put("status", OcrJobStatus.QUEUED.dbValue)
            put("pause_reason", OcrPauseReason.NONE.dbValue)
            put("updated_at", System.currentTimeMillis())
        }
        db.update("ocr_jobs", cv, "status=?", arrayOf(OcrJobStatus.RUNNING.dbValue))

        val out = ArrayList<OcrJobRecord>()
        db.rawQuery(
            "SELECT * FROM ocr_jobs WHERE status IN ('queued','paused') ORDER BY priority ASC, created_at ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                out.add(readJobRow(c))
            }
        }
        return out
    }

    fun requeueFailedJobs(): List<OcrJobRecord> {
        val db = writableDatabase
        val now = System.currentTimeMillis()
        val cv = ContentValues().apply {
            put("status", OcrJobStatus.QUEUED.dbValue)
            put("pause_reason", OcrPauseReason.NONE.dbValue)
            put("attempt_count", 0)
            put("error_code", OcrErrorCode.NONE.name)
            put("error_message", null as String?)
            put("updated_at", now)
        }
        val changed = db.update("ocr_jobs", cv, "status=?", arrayOf(OcrJobStatus.FAILED.dbValue))
        if (changed <= 0) return emptyList()
        val out = ArrayList<OcrJobRecord>()
        db.rawQuery(
            "SELECT * FROM ocr_jobs WHERE status='queued' ORDER BY priority ASC, created_at ASC",
            null
        ).use { c ->
            while (c.moveToNext()) out.add(readJobRow(c))
        }
        return out
    }

    fun getRecentJobErrors(limit: Int = 20): List<OcrJobRecord> {
        val safeLimit = limit.coerceIn(1, 50)
        val out = ArrayList<OcrJobRecord>()
        readableDatabase.rawQuery(
            "SELECT * FROM ocr_jobs WHERE status='failed' OR (error_code IS NOT NULL AND error_code != 'NONE') ORDER BY updated_at DESC LIMIT ?",
            arrayOf(safeLimit.toString())
        ).use { c ->
            while (c.moveToNext()) out.add(readJobRow(c))
        }
        return out
    }

    fun getJob(dedupKey: String): OcrJobRecord? {
        readableDatabase.rawQuery("SELECT * FROM ocr_jobs WHERE dedup_key=? LIMIT 1", arrayOf(dedupKey)).use { c ->
            if (!c.moveToFirst()) return null
            return readJobRow(c)
        }
    }

    private fun readJobRow(c: android.database.Cursor): OcrJobRecord {
        val subsArr = try { JSONArray(c.getString(c.getColumnIndexOrThrow("subscribers_json"))) } catch (_: Exception) { JSONArray() }
        val subs = mutableSetOf<String>()
        for (i in 0 until subsArr.length()) {
            val s = subsArr.optString(i)
            if (s.isNotEmpty()) subs.add(s)
        }
        val prioRank = c.getInt(c.getColumnIndexOrThrow("priority"))
        val prio = OcrPriority.entries.firstOrNull { it.rank == prioRank } ?: OcrPriority.P2_USER_BOOK
        val errStr = c.getString(c.getColumnIndexOrThrow("error_code"))
        val errCode = OcrErrorCode.entries.firstOrNull { it.name == errStr } ?: OcrErrorCode.NONE
        return OcrJobRecord(
            dedupKey = c.getString(c.getColumnIndexOrThrow("dedup_key")),
            bookKey = c.getString(c.getColumnIndexOrThrow("book_key")),
            pageNo = c.getInt(c.getColumnIndexOrThrow("page_no")),
            pageHash = c.getString(c.getColumnIndexOrThrow("page_hash")),
            modelVersion = c.getString(c.getColumnIndexOrThrow("model_version")),
            profileId = c.getString(c.getColumnIndexOrThrow("profile_id")),
            sourceUri = c.getString(c.getColumnIndexOrThrow("source_uri")),
            sourceType = OcrSourceType.fromDb(c.getString(c.getColumnIndexOrThrow("source_type"))),
            priority = prio,
            status = OcrJobStatus.fromDb(c.getString(c.getColumnIndexOrThrow("status"))),
            pauseReason = OcrPauseReason.fromDb(c.getString(c.getColumnIndexOrThrow("pause_reason"))),
            attemptCount = c.getInt(c.getColumnIndexOrThrow("attempt_count")),
            maxAttempts = c.getInt(c.getColumnIndexOrThrow("max_attempts")),
            subscribers = subs,
            errorCode = errCode,
            errorMessage = c.getString(c.getColumnIndexOrThrow("error_message")),
            createdAt = c.getLong(c.getColumnIndexOrThrow("created_at")),
            updatedAt = c.getLong(c.getColumnIndexOrThrow("updated_at"))
        )
    }

    companion object {
        const val DB_NAME = "maktabatuna_ocr.db"
        const val DB_VERSION = 3
    }
}
