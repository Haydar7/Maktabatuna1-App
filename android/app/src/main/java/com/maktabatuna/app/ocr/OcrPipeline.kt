package com.maktabatuna.app.ocr

import ai.onnxruntime.OnnxTensor
import android.os.Looper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import java.nio.FloatBuffer
import java.nio.LongBuffer
import kotlin.coroutines.coroutineContext
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Explicit 12-stage native Page Processing Pipeline (Architecture v2.0).
 *
 * Stages:
 * 1. Request page from PageSource
 * 2. Validate source permission & fingerprint
 * 3. Render PDF page / decode image (memory-safe)
 * 4. Extract dimensions & color characteristics
 * 5. Analyze image quality (ImageQualityReport)
 * 6. Apply conditional Arabic preprocessing (profile-gated)
 * 7. Detect text lines (PP-OCRv5 DBNet lines.onnx)
 * 8. Recognize lines in bounded batches (Waraqa v1-int8.onnx)
 * 9. Decode visual-LTR -> logical-RTL text & reading order
 * 10. Build normalized [0..1] regions, boxes, confidences
 * 11. Classify result status & atomically persist (Shadow-then-Swap)
 * 12. Release temporary buffers and native tensors
 */
class OcrPipeline(
    private val modelManager: OcrModelManager,
    private val database: OcrDatabase,
    private val resourceCoordinator: OcrResourceCoordinator
) {
    /**
     * Runs the complete 12-stage pipeline for ONE page off the main thread.
     * Failures are isolated to this page and never crash the caller queue.
     */
    suspend fun processPage(
        source: PageSource,
        pageNo: Int,
        profile: OcrProcessingProfile,
        config: OcrEngineConfig,
        onStage: ((stage: Int, label: String) -> Unit)? = null
    ): StageResult<OcrPageOutput> {
        check(Looper.myLooper() != Looper.getMainLooper()) {
            "OCR pipeline MUST NOT execute on the Android Main Thread"
        }

        val tStartMs = System.currentTimeMillis()
        var rendered: RenderedPage? = null
        var preprocessed: ArabicImageOps.PreprocessedPair? = null

        return try {
            // Stage 1: Request & open validation
            onStage?.invoke(1, "طلب الصفحة")
            coroutineContext.ensureActive()

            // Stage 2: Validate SAF permission and multi-layer source fingerprint
            onStage?.invoke(2, "التحقق من صلاحية المصدر")
            val validRes = source.validate()
            if (validRes is StageResult.Err) return validRes
            val (srcSize, srcFp) = (validRes as StageResult.Ok).value
            val countRes = source.pageCount()
            if (countRes is StageResult.Err) return countRes
            val pageCount = (countRes as StageResult.Ok).value
            database.upsertSource(source.ref, srcSize, srcFp, pageCount)

            // Ensure model bundle loaded & SHA-256 verified before heavy decoding
            val bundleRes = modelManager.getOrLoad(config)
            if (bundleRes is StageResult.Err) return bundleRes
            val bundle = (bundleRes as StageResult.Ok).value

            // Stage 3: Render page / decode image
            onStage?.invoke(3, "تصيير الصفحة")
            coroutineContext.ensureActive()
            val renderRes = source.renderPage(pageNo, profile.maxImageSide)
            if (renderRes is StageResult.Err) return renderRes
            rendered = (renderRes as StageResult.Ok).value

            val identity = PageIdentity(
                bookKey = source.ref.bookKey,
                pageNo = pageNo,
                pageHash = rendered.pageHash,
                modelVersion = bundle.spec.modelVersion,
                profileId = profile.profileId
            )

            // Stage 4: Dimensions & metadata captured
            onStage?.invoke(4, "فحص الأبعاد")
            val origW = rendered.width
            val origH = rendered.height

            // Stage 5: Analyze image quality
            onStage?.invoke(5, "تحليل جودة الصورة")
            coroutineContext.ensureActive()
            val quality = ArabicImageOps.analyzeQuality(rendered.gray, rendered.rgb)

            // Stage 6: Conditional profile-gated Arabic preprocessing
            onStage?.invoke(6, "المعالجة المسبقة الانتقائية")
            coroutineContext.ensureActive()
            preprocessed = ArabicImageOps.applyProfile(rendered.rgb, rendered.gray, quality, profile)
            val workGray = preprocessed.gray
            val workRgb = preprocessed.rgb
            val workW = workGray.width
            val workH = workGray.height

            // Stage 7: Line detection (PP-OCRv5 DBNet) + offline rules/borders + visual region detection
            onStage?.invoke(7, "كشف الأسطر والصور والجداول")
            coroutineContext.ensureActive()
            val tDet0 = System.nanoTime()
            val rawBoxes = runDbNetDetector(bundle, workRgb, workW, workH, profile)
            val rulesResult = ArabicImageOps.detectRulesAndBorders(workGray)
            val visualRegions = if (profile.isolateFigures) {
                ArabicImageOps.detectVisualRegions(workRgb, workGray, rawBoxes.map { it.box })
            } else emptyList()
            val detMs = (System.nanoTime() - tDet0) / 1_000_000L

            // Strictly geometric XY-Cut++ RTL reading order + region candidates (NO linguistic footnote engine!)
            val detectedLines = PageLayoutAnalyzer.buildReadingOrder(
                rawBoxes = rawBoxes,
                imgW = workW,
                imgH = workH,
                profile = profile,
                rules = rulesResult.rules,
                visualRegions = visualRegions
            )

            if (detectedLines.isEmpty() && visualRegions.isEmpty()) {
                val emptyDoc = OcrDocumentBuilder.build(
                    bookKey = identity.bookKey,
                    pageNo = pageNo,
                    imageWidth = origW,
                    imageHeight = origH,
                    lines = emptyList(),
                    visualRegions = emptyList(),
                    rules = rulesResult.rules,
                    hasFrameBorder = rulesResult.hasFrameBorder,
                    profile = profile,
                    modelVersion = bundle.spec.modelVersion
                )
                val emptyOutput = OcrPageOutput(
                    identity = identity,
                    status = OcrPageStatus.EMPTY_PAGE,
                    rawText = "",
                    normalizedText = "",
                    avgConfidence = 0f,
                    minConfidence = 0f,
                    imageWidth = origW,
                    imageHeight = origH,
                    quality = quality,
                    preprocess = preprocessed.report,
                    lines = emptyList(),
                    latencyMs = System.currentTimeMillis() - tStartMs,
                    detMs = detMs,
                    recMs = 0L,
                    document = emptyDoc
                )
                onStage?.invoke(11, "حفظ النتيجة")
                database.commitPageAtomic(emptyOutput)
                modelManager.markUsedNow()
                return StageResult.Ok(emptyOutput)
            }

            // Stage 8 & 9: Line recognition in bounded batches + visual-to-logical RTL decoding
            onStage?.invoke(8, "التعرف على الأسطر")
            val crops = detectedLines.map { dl ->
                ArabicImageOps.cropGray(
                    workGray,
                    dl.pixelBox.x0,
                    dl.pixelBox.y0,
                    dl.pixelBox.x1,
                    dl.pixelBox.y1
                )
            }

            val tRec0 = System.nanoTime()
            val decodedLines = recognizeBatched(bundle, crops, profile)
            val recMs = (System.nanoTime() - tRec0) / 1_000_000L

            // Stage 10: Build unified Document Intelligence v3 structure (non-destructive 6 layers)
            onStage?.invoke(10, "بناء البنية المنطقية للصفحة")
            val recognized = ArrayList<RecognizedLine>(detectedLines.size)
            val rowBuffers = sortedMapOf<Int, StringBuilder>()
            for (i in detectedLines.indices) {
                val dl = detectedLines[i]
                val dec = decodedLines[i]
                recognized.add(
                    RecognizedLine(
                        rowIndex = dl.rowIndex,
                        regionId = dl.regionId,
                        regionType = dl.regionType,
                        pixelBox = dl.pixelBox,
                        normalizedBox = dl.normalizedBox,
                        text = dec.text,
                        avgConfidence = dec.avgConfidence,
                        minConfidence = dec.minConfidence
                    )
                )
                // Keep rawText complete while excluding figure/diagram-internal boxes from flat prose fallback
                if (dec.text.isNotBlank() &&
                    dl.regionType != OcrRegionType.FIGURE_CANDIDATE &&
                    dl.regionType != OcrRegionType.DIAGRAM_CANDIDATE
                ) {
                    val sb = rowBuffers.getOrPut(dl.rowIndex) { StringBuilder() }
                    if (sb.isNotEmpty()) sb.append(' ')
                    sb.append(dec.text)
                }
            }

            val pageDoc = OcrDocumentBuilder.build(
                bookKey = identity.bookKey,
                pageNo = pageNo,
                imageWidth = origW,
                imageHeight = origH,
                lines = recognized,
                visualRegions = visualRegions,
                rules = rulesResult.rules,
                hasFrameBorder = rulesResult.hasFrameBorder,
                profile = profile,
                modelVersion = bundle.spec.modelVersion
            )

            val rawText = rowBuffers.values.joinToString("\n") { it.toString().trim() }
            val normalizedText = WaraqaDecoder.normalizeArabicForSearch(rawText)
            val avgConf = if (recognized.isNotEmpty()) recognized.map { it.avgConfidence }.average().toFloat() else 0f
            val minConf = if (recognized.isNotEmpty()) recognized.minOf { it.minConfidence } else 0f

            // Stage 11: Classify & atomically commit (Shadow-then-Swap)
            onStage?.invoke(11, "حفظ النتيجة والبنية بأمان")
            val status = when {
                rawText.isBlank() && visualRegions.isEmpty() -> OcrPageStatus.EMPTY_PAGE
                avgConf < profile.lowConfidenceThreshold && visualRegions.isEmpty() -> OcrPageStatus.LOW_CONFIDENCE
                else -> OcrPageStatus.SUCCEEDED
            }
            val output = OcrPageOutput(
                identity = identity,
                status = status,
                rawText = rawText,
                normalizedText = normalizedText,
                avgConfidence = avgConf,
                minConfidence = minConf,
                imageWidth = origW,
                imageHeight = origH,
                quality = quality,
                preprocess = preprocessed.report,
                lines = recognized,
                latencyMs = System.currentTimeMillis() - tStartMs,
                detMs = detMs,
                recMs = recMs,
                document = pageDoc
            )
            database.commitPageAtomic(output)
            modelManager.markUsedNow()
            StageResult.Ok(output)
        } catch (ce: CancellationException) {
            throw ce
        } catch (oom: OutOfMemoryError) {
            modelManager.releaseAll()
            StageResult.Err(OcrErrorCode.OUT_OF_MEMORY, "نفدت الذاكرة أثناء معالجة الصفحة $pageNo", oom)
        } catch (t: Throwable) {
            StageResult.Err(
                OcrErrorCode.INFERENCE_FAILED,
                "فشلت معالجة الصفحة $pageNo: ${t.javaClass.simpleName}: ${t.message}",
                t
            )
        } finally {
            // Stage 12: Deterministic reference release
            onStage?.invoke(12, "تحرير الموارد المؤقتة")
            @Suppress("UNUSED_VALUE")
            rendered = null
            @Suppress("UNUSED_VALUE")
            preprocessed = null
        }
    }

    private fun runDbNetDetector(
        bundle: OcrModelManager.LoadedBundle,
        rgb: ArabicImageOps.RgbImage,
        w: Int,
        h: Int,
        profile: OcrProcessingProfile
    ): List<PageLayoutAnalyzer.RawBox> {
        val scale = profile.detLongSide.toFloat() / max(w, h).coerceAtLeast(1)
        val rw = max(32, ((w * scale) / 32f).roundToInt() * 32)
        val rh = max(32, ((h * scale) / 32f).roundToInt() * 32)
        val resized = ArabicImageOps.resizeBilinearRgb(rgb, rw, rh)
        val plane = rw * rh
        val mean = floatArrayOf(0.485f, 0.456f, 0.406f)
        val std = floatArrayOf(0.229f, 0.224f, 0.225f)

        val buf = FloatBuffer.allocate(3 * plane)
        for (c in 0..2) {
            val m = mean[c]
            val s = std[c]
            for (i in 0 until plane) {
                val v = (resized.data[i * 3 + c].toInt() and 0xFF) / 255f
                buf.put((v - m) / s)
            }
        }
        buf.rewind()

        val env = modelManager.getEnvironment()
        val inputName = bundle.detSession.inputNames.firstOrNull() ?: "x"
        OnnxTensor.createTensor(env, buf, longArrayOf(1L, 3L, rh.toLong(), rw.toLong())).use { tensor ->
            bundle.detSession.run(mapOf(inputName to tensor)).use { result ->
                val out = result[0] as OnnxTensor
                val map = FloatArray(plane)
                out.floatBuffer.get(map)
                return PageLayoutAnalyzer.extractDbNetBoxes(map, rw, rh, w, h, profile)
            }
        }
    }

    private suspend fun recognizeBatched(
        bundle: OcrModelManager.LoadedBundle,
        crops: List<ArabicImageOps.GrayImage>,
        profile: OcrProcessingProfile
    ): List<WaraqaDecoder.DecodedLine> {
        if (crops.isEmpty()) return emptyList()
        val spec = bundle.spec
        val hTarget = spec.lineHeight
        val maxW = spec.maxWidth
        val padRight = spec.padRight
        val batchSize = profile.recBatchSize.coerceIn(1, 16)
        val env = modelManager.getEnvironment()

        val results = ArrayList<WaraqaDecoder.DecodedLine>(crops.size)
        var start = 0
        while (start < crops.size) {
            coroutineContext.ensureActive()
            val decision = resourceCoordinator.evaluate()
            if (!decision.canRun) {
                modelManager.markPaused()
                throw CancellationException("Paused due to ${decision.pauseReason.dbValue}")
            }
            if (decision.interBatchDelayMs > 0L) {
                delay(decision.interBatchDelayMs)
            }

            val end = min(crops.size, start + batchSize)
            val chunk = crops.subList(start, end)
            val scaled = chunk.map { c ->
                val rawW = (c.width.toFloat() * hTarget / max(1, c.height)).roundToInt()
                val rw = rawW.coerceIn(8, maxW - padRight)
                ArabicImageOps.resizeArea(c, rw, hTarget)
            }
            val rawMaxW = scaled.maxOf { it.width } + padRight
            val paddedW = min(maxW, ((rawMaxW + 3) / 4) * 4)
            val b = scaled.size
            val plane = hTarget * paddedW

            val imgBuf = FloatBuffer.allocate(b * plane)
            val widthBuf = LongBuffer.allocate(b)
            for (item in scaled) {
                widthBuf.put(item.width.toLong())
                for (y in 0 until hTarget) {
                    val srcRow = y * item.width
                    for (x in 0 until paddedW) {
                        val ink = if (x < item.width) {
                            1.0f - (item.data[srcRow + x].toInt() and 0xFF) / 255.0f
                        } else {
                            0.0f
                        }
                        imgBuf.put(ink)
                    }
                }
            }
            imgBuf.rewind()
            widthBuf.rewind()

            OnnxTensor.createTensor(env, imgBuf, longArrayOf(b.toLong(), 1L, hTarget.toLong(), paddedW.toLong())).use { imgTensor ->
                OnnxTensor.createTensor(env, widthBuf, longArrayOf(b.toLong())).use { widthTensor ->
                    val inputs = mapOf("image" to imgTensor, "widths" to widthTensor)
                    bundle.recSession.run(inputs).use { out ->
                        val logprobOpt = out.get("logprobs")
                        val lenOpt = out.get("lengths")
                        val logprobTensor = (if (logprobOpt.isPresent) logprobOpt.get() else out[0]) as OnnxTensor
                        val lenTensor = (if (lenOpt.isPresent) lenOpt.get() else out[1]) as OnnxTensor
                        val shape = logprobTensor.info.shape // [B, T, V]
                        val timeSteps = shape[1].toInt()
                        val vocabSize = shape[2].toInt()
                        val logitsArr = FloatArray(b * timeSteps * vocabSize)
                        logprobTensor.floatBuffer.get(logitsArr)
                        val lensArr = LongArray(b)
                        lenTensor.longBuffer.get(lensArr)

                        val stride = timeSteps * vocabSize
                        for (i in 0 until b) {
                            val validSteps = lensArr[i].toInt().coerceIn(0, timeSteps)
                            results.add(
                                bundle.decoder.decodeGreedyLogprobs(
                                    logprobs = logitsArr,
                                    offset = i * stride,
                                    timeSteps = timeSteps,
                                    vocabSize = vocabSize,
                                    validTimeSteps = validSteps,
                                    isVisualLtrOrder = spec.isVisualLtrOrder
                                )
                            )
                        }
                    }
                }
            }
            start = end
        }
        return results
    }
}
