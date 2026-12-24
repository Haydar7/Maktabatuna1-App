package com.maktabatuna.app.ocr

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Memory-safe, Arabic-aware image preprocessing & analysis ops.
 * Reuses proven core routines from ocr-android-lab/ArabicImageOps.kt and adds
 * Phase 5 adaptive quality-gated enhancements (deskew, shadow flattening,
 * yellow-paper compensation, gentle local contrast, dot-preserving denoise).
 *
 * No preprocessing filter is applied blindly to clean scans.
 */
object ArabicImageOps {

    class GrayImage(val width: Int, val height: Int, val data: ByteArray) {
        fun get(x: Int, y: Int): Int = data[y * width + x].toInt() and 0xFF
    }

    class RgbImage(val width: Int, val height: Int, val data: ByteArray)

    data class PreprocessedPair(
        val rgb: RgbImage,
        val gray: GrayImage,
        val report: AppliedPreprocessReport
    )

    fun decodeSafBitmap(resolver: ContentResolver, uri: Uri, maxSide: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sample = 1
        val largest = max(bounds.outWidth, bounds.outHeight)
        while (largest / sample > maxSide) sample *= 2

        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null
        val orientation = readExifOrientation(resolver, uri)
        return applyExifOrientation(decoded, orientation)
    }

    private fun readExifOrientation(resolver: ContentResolver, uri: Uri): Int {
        return try {
            resolver.openInputStream(uri)?.use { stream ->
                ExifInterface(stream).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
                )
            } ?: ExifInterface.ORIENTATION_NORMAL
        } catch (_: Throwable) {
            ExifInterface.ORIENTATION_NORMAL
        }
    }

    private fun applyExifOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> {
                matrix.setRotate(180f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.setRotate(90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.setRotate(-90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
            else -> return bitmap
        }
        return try {
            val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
            if (rotated != bitmap) bitmap.recycle()
            rotated
        } catch (_: Throwable) {
            bitmap
        }
    }

    fun bitmapToGrayAndRgb(bitmap: Bitmap): Pair<GrayImage, RgbImage> {
        val w = bitmap.width
        val h = bitmap.height
        val count = w * h
        val argb = IntArray(count)
        bitmap.getPixels(argb, 0, w, 0, 0, w, h)
        val gray = ByteArray(count)
        val rgb = ByteArray(count * 3)
        for (i in 0 until count) {
            val p = argb[i]
            val r = (p shr 16) and 0xFF
            val g = (p shr 8) and 0xFF
            val b = p and 0xFF
            gray[i] = ((77 * r + 150 * g + 29 * b + 128) shr 8).coerceIn(0, 255).toByte()
            val o = i * 3
            rgb[o] = r.toByte()
            rgb[o + 1] = g.toByte()
            rgb[o + 2] = b.toByte()
        }
        return GrayImage(w, h, gray) to RgbImage(w, h, rgb)
    }

    fun grayToRgb(gray: GrayImage): RgbImage {
        val rgb = ByteArray(gray.data.size * 3)
        for (i in gray.data.indices) {
            val v = gray.data[i]
            val o = i * 3
            rgb[o] = v
            rgb[o + 1] = v
            rgb[o + 2] = v
        }
        return RgbImage(gray.width, gray.height, rgb)
    }

    fun medianGray(gray: GrayImage): Int {
        val hist = IntArray(256)
        for (b in gray.data) hist[b.toInt() and 0xFF]++
        val target = gray.data.size / 2
        var acc = 0
        for (v in 0..255) {
            acc += hist[v]
            if (acc > target) return v
        }
        return 128
    }

    fun autoInvertIfDark(gray: GrayImage): GrayImage {
        if (medianGray(gray) >= 120) return gray
        val inv = ByteArray(gray.data.size) { idx -> (255 - (gray.data[idx].toInt() and 0xFF)).toByte() }
        return GrayImage(gray.width, gray.height, inv)
    }

    fun otsuThreshold(src: GrayImage): Int {
        val hist = IntArray(256)
        for (b in src.data) hist[b.toInt() and 0xFF]++
        val total = src.data.size
        var sum = 0.0
        for (t in 0..255) sum += t * hist[t]
        var sumB = 0.0
        var wB = 0
        var maxVar = -1.0
        var threshold = 128
        for (t in 0..255) {
            wB += hist[t]
            if (wB == 0) continue
            val wF = total - wB
            if (wF == 0) break
            sumB += t * hist[t]
            val mB = sumB / wB
            val mF = (sum - sumB) / wF
            val diff = mB - mF
            val between = wB.toDouble() * wF.toDouble() * diff * diff
            if (between > maxVar) {
                maxVar = between
                threshold = t
            }
        }
        return threshold
    }

    fun resizeArea(src: GrayImage, dstW: Int, dstH: Int): GrayImage {
        val out = ByteArray(dstW * dstH)
        if (src.width == dstW && src.height == dstH) {
            System.arraycopy(src.data, 0, out, 0, out.size)
            return GrayImage(dstW, dstH, out)
        }
        val scaleX = src.width.toDouble() / dstW
        val scaleY = src.height.toDouble() / dstH
        if (scaleX >= 1.0 && scaleY >= 1.0) {
            for (y in 0 until dstH) {
                val y0 = y * scaleY
                val y1 = (y + 1) * scaleY
                val iy0 = floor(y0).toInt().coerceIn(0, src.height - 1)
                val iy1 = ceil(y1).toInt().coerceIn(iy0 + 1, src.height)
                for (x in 0 until dstW) {
                    val x0 = x * scaleX
                    val x1 = (x + 1) * scaleX
                    val ix0 = floor(x0).toInt().coerceIn(0, src.width - 1)
                    val ix1 = ceil(x1).toInt().coerceIn(ix0 + 1, src.width)
                    var sum = 0.0
                    var weight = 0.0
                    for (sy in iy0 until iy1) {
                        val wy = min(y1, (sy + 1).toDouble()) - max(y0, sy.toDouble())
                        val row = sy * src.width
                        for (sx in ix0 until ix1) {
                            val wx = min(x1, (sx + 1).toDouble()) - max(x0, sx.toDouble())
                            val w = wx * wy
                            sum += (src.data[row + sx].toInt() and 0xFF) * w
                            weight += w
                        }
                    }
                    out[y * dstW + x] = if (weight > 0) (sum / weight).roundToInt().coerceIn(0, 255).toByte() else 255.toByte()
                }
            }
        } else {
            for (y in 0 until dstH) {
                val fy = ((y + 0.5) * scaleY - 0.5).coerceIn(0.0, (src.height - 1).toDouble())
                val y0 = floor(fy).toInt()
                val y1 = min(src.height - 1, y0 + 1)
                val dy = fy - y0
                for (x in 0 until dstW) {
                    val fx = ((x + 0.5) * scaleX - 0.5).coerceIn(0.0, (src.width - 1).toDouble())
                    val x0 = floor(fx).toInt()
                    val x1 = min(src.width - 1, x0 + 1)
                    val dx = fx - x0
                    val v00 = src.data[y0 * src.width + x0].toInt() and 0xFF
                    val v01 = src.data[y0 * src.width + x1].toInt() and 0xFF
                    val v10 = src.data[y1 * src.width + x0].toInt() and 0xFF
                    val v11 = src.data[y1 * src.width + x1].toInt() and 0xFF
                    val top = v00 * (1 - dx) + v01 * dx
                    val bot = v10 * (1 - dx) + v11 * dx
                    out[y * dstW + x] = (top * (1 - dy) + bot * dy).roundToInt().coerceIn(0, 255).toByte()
                }
            }
        }
        return GrayImage(dstW, dstH, out)
    }

    fun resizeBilinearRgb(src: RgbImage, dstW: Int, dstH: Int): RgbImage {
        val out = ByteArray(dstW * dstH * 3)
        val sx = src.width.toDouble() / dstW
        val sy = src.height.toDouble() / dstH
        for (y in 0 until dstH) {
            val fy = ((y + 0.5) * sy - 0.5).coerceIn(0.0, (src.height - 1).toDouble())
            val y0 = floor(fy).toInt()
            val y1 = min(src.height - 1, y0 + 1)
            val dy = fy - y0
            for (x in 0 until dstW) {
                val fx = ((x + 0.5) * sx - 0.5).coerceIn(0.0, (src.width - 1).toDouble())
                val x0 = floor(fx).toInt()
                val x1 = min(src.width - 1, x0 + 1)
                val dx = fx - x0
                val oIdx = (y * dstW + x) * 3
                val i00 = (y0 * src.width + x0) * 3
                val i01 = (y0 * src.width + x1) * 3
                val i10 = (y1 * src.width + x0) * 3
                val i11 = (y1 * src.width + x1) * 3
                for (c in 0..2) {
                    val top = (src.data[i00 + c].toInt() and 0xFF) * (1 - dx) + (src.data[i01 + c].toInt() and 0xFF) * dx
                    val bot = (src.data[i10 + c].toInt() and 0xFF) * (1 - dx) + (src.data[i11 + c].toInt() and 0xFF) * dx
                    out[oIdx + c] = (top * (1 - dy) + bot * dy).roundToInt().coerceIn(0, 255).toByte()
                }
            }
        }
        return RgbImage(dstW, dstH, out)
    }

    fun cropGray(src: GrayImage, x0: Int, y0: Int, x1: Int, y1: Int): GrayImage {
        val cx0 = x0.coerceIn(0, src.width)
        val cy0 = y0.coerceIn(0, src.height)
        val cx1 = x1.coerceIn(cx0, src.width)
        val cy1 = y1.coerceIn(cy0, src.height)
        val cw = cx1 - cx0
        val ch = cy1 - cy0
        val out = ByteArray(cw * ch)
        for (y in 0 until ch) {
            System.arraycopy(src.data, (cy0 + y) * src.width + cx0, out, y * cw, cw)
        }
        return GrayImage(cw, ch, out)
    }

    fun medianDouble(values: List<Double>): Double {
        if (values.isEmpty()) return 0.0
        val sorted = values.sorted()
        val m = sorted.size / 2
        return if (sorted.size % 2 == 1) sorted[m] else (sorted[m - 1] + sorted[m]) * 0.5
    }

    data class CompStats(val minX: Int, val minY: Int, val width: Int, val height: Int, val area: Int, val meanProb: Float)
    data class ComponentsResult(val count: Int, val labels: IntArray, val stats: Array<CompStats>)

    fun connectedComponents8Prob(prob: FloatArray, w: Int, h: Int, threshold: Float): ComponentsResult {
        val size = w * h
        val labels = IntArray(size)
        val statsList = ArrayList<CompStats>()
        statsList.add(CompStats(0, 0, 0, 0, 0, 0f))
        val queue = IntArray(size)

        var label = 0
        for (y in 0 until h) {
            for (x in 0 until w) {
                val idx = y * w + x
                if (prob[idx] <= threshold || labels[idx] != 0) continue
                label++
                var head = 0
                var tail = 0
                queue[tail++] = idx
                labels[idx] = label
                var minX = x; var maxX = x; var minY = y; var maxY = y
                var area = 0
                var probSum = 0.0
                while (head < tail) {
                    val cur = queue[head++]
                    val cy = cur / w
                    val cx = cur % w
                    area++
                    probSum += prob[cur].toDouble()
                    if (cx < minX) minX = cx
                    if (cx > maxX) maxX = cx
                    if (cy < minY) minY = cy
                    if (cy > maxY) maxY = cy
                    val yLo = max(0, cy - 1); val yHi = min(h - 1, cy + 1)
                    val xLo = max(0, cx - 1); val xHi = min(w - 1, cx + 1)
                    for (ny in yLo..yHi) {
                        val row = ny * w
                        for (nx in xLo..xHi) {
                            val nIdx = row + nx
                            if (prob[nIdx] > threshold && labels[nIdx] == 0) {
                                labels[nIdx] = label
                                queue[tail++] = nIdx
                            }
                        }
                    }
                }
                statsList.add(CompStats(minX, minY, maxX - minX + 1, maxY - minY + 1, area, (probSum / area).toFloat()))
            }
        }
        return ComponentsResult(label + 1, labels, statsList.toTypedArray())
    }

    /**
     * Fast image quality analysis driving conditional Arabic preprocessing.
     */
    fun analyzeQuality(gray: GrayImage, rgb: RgbImage? = null): ImageQualityReport {
        val medBg = medianGray(gray)
        val stride = max(1, (gray.width * gray.height) / 40_000)
        var sum = 0.0
        var sumSq = 0.0
        var count = 0
        var i = 0
        while (i < gray.data.size) {
            val v = (gray.data[i].toInt() and 0xFF).toDouble()
            sum += v
            sumSq += v * v
            count++
            i += stride
        }
        val mean = if (count > 0) sum / count else 255.0
        val variance = if (count > 0) max(0.0, sumSq / count - mean * mean) else 0.0
        val contrastStd = sqrt(variance).toFloat()

        // Quadrant background median difference measures uneven shadow / illumination gradients.
        val hw = gray.width / 2
        val hh = gray.height / 2
        val qMeds = listOf(
            sampleBoxMedian(gray, 0, 0, hw, hh),
            sampleBoxMedian(gray, hw, 0, gray.width, hh),
            sampleBoxMedian(gray, 0, hh, hw, gray.height),
            sampleBoxMedian(gray, hw, hh, gray.width, gray.height)
        )
        val shadowGrad = ((qMeds.maxOrNull() ?: medBg) - (qMeds.minOrNull() ?: medBg)) / 255f

        // Yellowness cast: (R + G)/2 - B over bright background pixels
        var yellowness = 0f
        if (rgb != null && rgb.width == gray.width && rgb.height == gray.height) {
            var ySum = 0.0
            var yCnt = 0
            var p = 0
            while (p < gray.data.size) {
                val gLum = gray.data[p].toInt() and 0xFF
                if (gLum >= medBg - 25) {
                    val o = p * 3
                    val r = rgb.data[o].toInt() and 0xFF
                    val g = rgb.data[o + 1].toInt() and 0xFF
                    val b = rgb.data[o + 2].toInt() and 0xFF
                    ySum += ((r + g) * 0.5 - b) / 255.0
                    yCnt++
                }
                p += stride
            }
            if (yCnt > 0) yellowness = (ySum / yCnt).toFloat().coerceAtLeast(0f)
        }

        // Laplacian noise proxy on sampled flat background pixels (avoids penalizing sharp text strokes).
        var lapSum = 0.0
        var lapCnt = 0
        val step = max(2, gray.width / 120)
        var y = step
        while (y < gray.height - step) {
            var x = step
            while (x < gray.width - step) {
                val c = gray.get(x, y)
                if (c >= medBg - 20) {
                    val lap = abs(4 * c - gray.get(x - 1, y) - gray.get(x + 1, y) - gray.get(x, y - 1) - gray.get(x, y + 1))
                    lapSum += lap
                    lapCnt++
                }
                x += step
            }
            y += step
        }
        val noiseScore = if (lapCnt > 0) (lapSum / lapCnt).toFloat() / 255f else 0f

        val skew = estimateSkewAngleDeg(gray)
        val isDark = medBg < 120
        val isLowRes = max(gray.width, gray.height) < 1000
        val isYellow = yellowness > 0.075f
        val hasShadow = shadowGrad > 0.11f || (medBg < 210 && !isDark)
        val isNoisy = noiseScore > 0.085f
        val needsDeskew = abs(skew) >= 1.25f

        return ImageQualityReport(
            width = gray.width,
            height = gray.height,
            medianBackground = medBg,
            contrastStd = contrastStd,
            yellownessScore = yellowness,
            shadowGradientScore = shadowGrad,
            noiseScore = noiseScore,
            estimatedSkewDeg = skew,
            isDarkBackground = isDark,
            isLowResolution = isLowRes,
            isYellowOrAged = isYellow,
            hasUnevenShadow = hasShadow,
            isNoisy = isNoisy,
            needsDeskew = needsDeskew
        )
    }

    private fun sampleBoxMedian(gray: GrayImage, x0: Int, y0: Int, x1: Int, y1: Int): Int {
        val hist = IntArray(256)
        val step = 4
        var total = 0
        var y = y0
        while (y < y1) {
            val row = y * gray.width
            var x = x0
            while (x < x1) {
                hist[gray.data[row + x].toInt() and 0xFF]++
                total++
                x += step
            }
            y += step
        }
        if (total == 0) return 255
        val target = (total * 0.70).toInt() // 70th percentile approximates local paper background
        var acc = 0
        for (v in 0..255) {
            acc += hist[v]
            if (acc >= target) return v
        }
        return 255
    }

    /**
     * Projection-profile variance sweep (-10..+10 deg) on a compact downscaled binary proxy.
     * Targets real camera-tilt cases such as Phase 4's stress_02_skew_6deg.
     */
    fun estimateSkewAngleDeg(gray: GrayImage, maxAngleDeg: Float = 10f): Float {
        val targetW = min(320, gray.width)
        val scale = targetW.toFloat() / gray.width.coerceAtLeast(1)
        val targetH = max(32, (gray.height * scale).roundToInt())
        val small = resizeArea(gray, targetW, targetH)
        val thr = otsuThreshold(small)
        val ink = BooleanArray(small.data.size) { (small.data[it].toInt() and 0xFF) < thr }

        // Skip uniform / blank pages
        val inkCount = ink.count { it }
        if (inkCount < (ink.size * 0.005).toInt() || inkCount > (ink.size * 0.85).toInt()) return 0f

        val cx = targetW * 0.5
        val cy = targetH * 0.5

        fun scoreAngle(deg: Float): Double {
            val rad = deg * PI / 180.0
            val c = cos(rad)
            val s = sin(rad)
            val hist = IntArray(targetH)
            for (y in 0 until targetH) {
                val dy = y - cy
                val row = y * targetW
                for (x in 0 until targetW) {
                    if (!ink[row + x]) continue
                    val ry = ((x - cx) * s + dy * c + cy).toInt()
                    if (ry in 0 until targetH) hist[ry]++
                }
            }
            var varSum = 0.0
            for (h in 1 until targetH) {
                val d = (hist[h] - hist[h - 1]).toDouble()
                varSum += d * d
            }
            return varSum
        }

        // Coarse sweep (1.0 deg step), then fine sweep (+/-1.0 deg at 0.25 deg step)
        var bestAngle = 0f
        var bestScore = scoreAngle(0f)
        var a = -maxAngleDeg
        while (a <= maxAngleDeg) {
            val sc = scoreAngle(a)
            if (sc > bestScore) {
                bestScore = sc
                bestAngle = a
            }
            a += 1.0f
        }
        val fineStart = max(-maxAngleDeg, bestAngle - 1.0f)
        val fineEnd = min(maxAngleDeg, bestAngle + 1.0f)
        a = fineStart
        while (a <= fineEnd) {
            val sc = scoreAngle(a)
            if (sc > bestScore) {
                bestScore = sc
                bestAngle = a
            }
            a += 0.25f
        }
        // Only report correction if gain over 0 deg is meaningful (> 8% stronger horizontal energy)
        val zeroScore = scoreAngle(0f)
        return if (bestScore > zeroScore * 1.08) bestAngle else 0f
    }

    fun rotateGray(src: GrayImage, angleDeg: Float, fillValue: Int): GrayImage {
        if (abs(angleDeg) < 0.25f) return src
        val rad = angleDeg * PI / 180.0
        val c = cos(rad)
        val s = sin(rad)
        val w = src.width
        val h = src.height
        val cx = w * 0.5
        val cy = h * 0.5
        val out = ByteArray(w * h)
        for (y in 0 until h) {
            val dy = y - cy
            val row = y * w
            for (x in 0 until w) {
                val dx = x - cx
                val sx = (dx * c + dy * s + cx).toFloat()
                val sy = (-dx * s + dy * c + cy).toFloat()
                val ix = floor(sx).toInt()
                val iy = floor(sy).toInt()
                if (ix < 0 || ix >= w - 1 || iy < 0 || iy >= h - 1) {
                    out[row + x] = fillValue.coerceIn(0, 255).toByte()
                } else {
                    val fx = sx - ix
                    val fy = sy - iy
                    val v00 = src.get(ix, iy)
                    val v01 = src.get(ix + 1, iy)
                    val v10 = src.get(ix, iy + 1)
                    val v11 = src.get(ix + 1, iy + 1)
                    val top = v00 * (1f - fx) + v01 * fx
                    val bot = v10 * (1f - fx) + v11 * fx
                    out[row + x] = (top * (1f - fy) + bot * fy).roundToInt().coerceIn(0, 255).toByte()
                }
            }
        }
        return GrayImage(w, h, out)
    }

    /**
     * Separable coarse-grid illumination estimation & soft division flattening.
     * Flattens diagonal shadows and yellowed paper while keeping Arabic dots/tashkeel intact.
     */
    fun removeShadowsAndYellowCast(gray: GrayImage): GrayImage {
        val gridCols = 8
        val gridRows = 12
        val bgGrid = Array(gridRows) { FloatArray(gridCols) }
        for (gr in 0 until gridRows) {
            val y0 = gr * gray.height / gridRows
            val y1 = (gr + 1) * gray.height / gridRows
            for (gc in 0 until gridCols) {
                val x0 = gc * gray.width / gridCols
                val x1 = (gc + 1) * gray.width / gridCols
                bgGrid[gr][gc] = sampleBoxMedian(gray, x0, y0, x1, y1).coerceAtLeast(80).toFloat()
            }
        }
        val out = ByteArray(gray.data.size)
        for (y in 0 until gray.height) {
            val fy = ((y + 0.5f) / gray.height * gridRows - 0.5f).coerceIn(0f, (gridRows - 1).toFloat())
            val r0 = floor(fy).toInt()
            val r1 = min(gridRows - 1, r0 + 1)
            val dr = fy - r0
            val row = y * gray.width
            for (x in 0 until gray.width) {
                val fx = ((x + 0.5f) / gray.width * gridCols - 0.5f).coerceIn(0f, (gridCols - 1).toFloat())
                val c0 = floor(fx).toInt()
                val c1 = min(gridCols - 1, c0 + 1)
                val dc = fx - c0
                val top = bgGrid[r0][c0] * (1f - dc) + bgGrid[r0][c1] * dc
                val bot = bgGrid[r1][c0] * (1f - dc) + bgGrid[r1][c1] * dc
                val bg = max(80f, top * (1f - dr) + bot * dr)
                val v = (gray.data[row + x].toInt() and 0xFF).toFloat()
                // Soft gain toward 242 paper white without crushing anti-aliased dots
                val norm = (v * 242f / bg).coerceIn(0f, 255f)
                out[row + x] = norm.roundToInt().toByte()
            }
        }
        return GrayImage(gray.width, gray.height, out)
    }

    /** Gentle percentile contrast stretch — avoids harsh binarization that breaks Arabic ligatures. */
    fun enhanceLocalContrast(gray: GrayImage): GrayImage {
        val hist = IntArray(256)
        for (b in gray.data) hist[b.toInt() and 0xFF]++
        val total = gray.data.size
        fun percentile(p: Double): Int {
            val target = (total * p).toInt()
            var acc = 0
            for (v in 0..255) {
                acc += hist[v]
                if (acc >= target) return v
            }
            return 255
        }
        val lo = percentile(0.015)
        val hi = percentile(0.985)
        if (hi - lo < 20) return gray
        val span = (hi - lo).toFloat()
        val out = ByteArray(gray.data.size) { idx ->
            val v = (gray.data[idx].toInt() and 0xFF)
            (((v - lo) * 255f) / span).roundToInt().coerceIn(0, 255).toByte()
        }
        return GrayImage(gray.width, gray.height, out)
    }

    /**
     * Selective outlier-only denoising: replaces isolated single-pixel noise spikes
     * while leaving genuine Arabic diacritics and dots untouched.
     */
    fun denoisePreservingDots(gray: GrayImage): GrayImage {
        val w = gray.width
        val h = gray.height
        val out = gray.data.copyOf()
        val n = IntArray(8)
        for (y in 1 until h - 1) {
            val row = y * w
            for (x in 1 until w - 1) {
                val c = gray.get(x, y)
                n[0] = gray.get(x - 1, y - 1); n[1] = gray.get(x, y - 1); n[2] = gray.get(x + 1, y - 1)
                n[3] = gray.get(x - 1, y);                                 n[4] = gray.get(x + 1, y)
                n[5] = gray.get(x - 1, y + 1); n[6] = gray.get(x, y + 1); n[7] = gray.get(x + 1, y + 1)
                n.sort()
                val med = (n[3] + n[4]) / 2
                // Replace ONLY extreme isolated impulse noise (diff > 65 from ALL neighbors median)
                if (abs(c - med) > 65 && abs(c - n[0]) > 45 && abs(c - n[7]) > 45) {
                    out[row + x] = med.toByte()
                }
            }
        }
        return GrayImage(w, h, out)
    }

    /**
     * Applies only the preprocessing steps permitted by [profile] AND justified by [quality].
     */
    fun applyProfile(
        origRgb: RgbImage,
        origGray: GrayImage,
        quality: ImageQualityReport,
        profile: OcrProcessingProfile
    ): PreprocessedPair {
        var gray = origGray
        var inverted = false
        var deskewDeg = 0f
        var shadowRemoved = false
        var contrastApplied = false
        var denoised = false
        var upscaleFactor = 1f

        val adaptive = profile.adaptiveMode

        if (profile.enableAutoInvert && (!adaptive || quality.isDarkBackground)) {
            val next = autoInvertIfDark(gray)
            inverted = next !== gray
            gray = next
        }

        if (profile.enableDeskew && (!adaptive || quality.needsDeskew) && abs(quality.estimatedSkewDeg) >= 1.25f) {
            deskewDeg = quality.estimatedSkewDeg
            // Inverse mapping in rotateGray(dx,dy -> sx,sy) straightens the detected tilt using +deskewDeg
            // (empirically verified on stress_02_skew_6deg: 159,426 vs 10,826 horizontal energy).
            gray = rotateGray(gray, deskewDeg, medianGray(gray))
        }

        // Denoise BEFORE shadow flattening so gain scaling (242/bg) cannot amplify impulse speckles
        // (empirically verified on stress_01_yellow_shadow: CER 7.40% / WER 22.22% vs 9.18% / 27.16%).
        if (profile.enableDenoise && (!adaptive || quality.isNoisy)) {
            gray = denoisePreservingDots(gray)
            denoised = true
        }

        if (profile.enableShadowRemoval && (!adaptive || quality.hasUnevenShadow || quality.isYellowOrAged)) {
            gray = removeShadowsAndYellowCast(gray)
            shadowRemoved = true
        }

        if (profile.enableLocalContrast && (!adaptive || (quality.contrastStd < 38f && (quality.hasUnevenShadow || quality.isYellowOrAged)))) {
            gray = enhanceLocalContrast(gray)
            contrastApplied = true
        }

        if (profile.enableSmallTextUpscale && quality.isLowResolution && max(gray.width, gray.height) < 1200) {
            upscaleFactor = 1.5f
            val nw = (gray.width * upscaleFactor).roundToInt()
            val nh = (gray.height * upscaleFactor).roundToInt()
            gray = resizeArea(gray, nw, nh)
        }

        val modified = inverted || deskewDeg != 0f || shadowRemoved || contrastApplied || denoised || upscaleFactor != 1f
        val rgb = if (modified) grayToRgb(gray) else origRgb
        return PreprocessedPair(
            rgb = rgb,
            gray = gray,
            report = AppliedPreprocessReport(
                inverted = inverted,
                deskewDeg = deskewDeg,
                shadowRemoved = shadowRemoved,
                localContrastApplied = contrastApplied,
                denoised = denoised,
                upscaledFactor = upscaleFactor,
                profileId = profile.profileId
            )
        )
    }

    data class RulesAndBordersResult(
        val rules: List<VisualRule>,
        val hasFrameBorder: Boolean
    )

    /**
     * Fast offline run-length detector for horizontal and vertical straight rules:
     * - footnote separator lines (even when vertical gap is narrow!)
     * - wired table grid lines
     * - decorative heritage page frames
     */
    fun detectRulesAndBorders(gray: GrayImage): RulesAndBordersResult {
        val w = gray.width
        val h = gray.height
        val thr = min(195, max(85, otsuThreshold(gray) - 8))
        val minHLen = max(48, (w * 0.14).roundToInt())
        val minVLen = max(48, (h * 0.08).roundToInt())
        val rules = ArrayList<VisualRule>()

        // Horizontal rules (sampled every 2 rows for speed on low-end ARM64)
        var y = 0
        while (y < h) {
            val row = y * w
            var runStart = -1
            var x = 0
            while (x <= w) {
                val isInk = x < w && (gray.data[row + x].toInt() and 0xFF) < thr
                if (isInk && runStart < 0) runStart = x
                else if (!isInk && runStart >= 0) {
                    val runLen = x - runStart
                    if (runLen >= minHLen) {
                        val ny = y.toFloat() / h.coerceAtLeast(1)
                        val nx0 = runStart.toFloat() / w.coerceAtLeast(1)
                        val nx1 = x.toFloat() / w.coerceAtLeast(1)
                        // Merge adjacent thickness rows into one rule
                        val prev = rules.lastOrNull {
                            it.isHorizontal && abs(it.y0 - ny) < 0.008f &&
                                min(it.x1, nx1) - max(it.x0, nx0) > 0.06f
                        }
                        if (prev != null) {
                            rules[rules.indexOf(prev)] = prev.copy(
                                x0 = min(prev.x0, nx0),
                                x1 = max(prev.x1, nx1),
                                y1 = max(prev.y1, ny)
                            )
                        } else {
                            val role = when {
                                ny < 0.06f || ny > 0.94f -> "frame_border"
                                ny in 0.35f..0.90f && (nx1 - nx0) in 0.14f..0.88f -> "footnote_divider"
                                else -> "rule"
                            }
                            rules.add(VisualRule(nx0, ny, nx1, ny, true, role))
                        }
                    }
                    runStart = -1
                }
                x++
            }
            y += 2
        }

        // Vertical rules (sampled every 2 cols)
        var cx = 0
        while (cx < w) {
            var runStart = -1
            var cy = 0
            while (cy <= h) {
                val isInk = cy < h && (gray.data[cy * w + cx].toInt() and 0xFF) < thr
                if (isInk && runStart < 0) runStart = cy
                else if (!isInk && runStart >= 0) {
                    val runLen = cy - runStart
                    if (runLen >= minVLen) {
                        val nx = cx.toFloat() / w.coerceAtLeast(1)
                        val ny0 = runStart.toFloat() / h.coerceAtLeast(1)
                        val ny1 = cy.toFloat() / h.coerceAtLeast(1)
                        val prev = rules.lastOrNull {
                            !it.isHorizontal && abs(it.x0 - nx) < 0.008f &&
                                min(it.y1, ny1) - max(it.y0, ny0) > 0.06f
                        }
                        if (prev != null) {
                            rules[rules.indexOf(prev)] = prev.copy(
                                x1 = max(prev.x1, nx),
                                y0 = min(prev.y0, ny0),
                                y1 = max(prev.y1, ny1)
                            )
                        } else {
                            val role = if (nx < 0.06f || nx > 0.94f) "frame_border" else "table_grid"
                            rules.add(VisualRule(nx, ny0, nx, ny1, false, role))
                        }
                    }
                    runStart = -1
                }
                cy++
            }
            cx += 2
        }

        // Refine footnote_divider vs table_grid when vertical grid rules intersect horizontal rules
        val vGrids = rules.filter { !it.isHorizontal && it.role == "table_grid" }
        val refined = rules.map { r ->
            if (r.isHorizontal && r.role == "footnote_divider") {
                val intersectsGrid = vGrids.count { v ->
                    v.x0 in (r.x0 - 0.01f)..(r.x1 + 0.01f) && r.y0 in (v.y0 - 0.01f)..(v.y1 + 0.01f)
                } >= 2
                if (intersectsGrid) r.copy(role = "table_grid") else r
            } else r
        }

        val frameCount = refined.count { it.role == "frame_border" }
        return RulesAndBordersResult(refined, frameCount >= 3)
    }

    /**
     * Lightweight offline visual region detector for photos, illustrations, charts, and diagrams.
     * Downscales to a compact coarse grid, masks out known text-line boxes, then groups connected
     * dense non-text regions (high ink coverage, color variance, or edge density).
     */
    fun detectVisualRegions(
        rgb: RgbImage,
        gray: GrayImage,
        textBoxes: List<PixelBox>
    ): List<VisualRegionCandidate> {
        val gridCols = 48
        val gridRows = 64
        val cellW = max(1, gray.width / gridCols)
        val cellH = max(1, gray.height / gridRows)
        val bgMed = medianGray(gray)
        val inkThr = max(40, bgMed - 32)

        // Mark grid cells occupied primarily by detected prose lines
        val textMask = BooleanArray(gridCols * gridRows)
        for (tb in textBoxes) {
            val c0 = (tb.x0 / cellW).coerceIn(0, gridCols - 1)
            val c1 = (tb.x1 / cellW).coerceIn(0, gridCols - 1)
            val r0 = (tb.y0 / cellH).coerceIn(0, gridRows - 1)
            val r1 = (tb.y1 / cellH).coerceIn(0, gridRows - 1)
            // Keep tall/square boxes unmasked — those may be text inside diagrams/photos!
            val aspect = tb.width.toFloat() / max(1, tb.height)
            if (aspect < 1.8f && tb.height > gray.height * 0.06f) continue
            for (r in r0..r1) for (c in c0..c1) textMask[r * gridCols + c] = true
        }

        val cellScore = FloatArray(gridCols * gridRows)
        val cellColorVar = FloatArray(gridCols * gridRows)
        val cellInkCov = FloatArray(gridCols * gridRows)
        val cellEdge = FloatArray(gridCols * gridRows)

        for (gr in 0 until gridRows) {
            val y0 = gr * cellH
            val y1 = min(gray.height - 1, y0 + cellH)
            for (gc in 0 until gridCols) {
                val idx = gr * gridCols + gc
                val x0 = gc * cellW
                val x1 = min(gray.width - 1, x0 + cellW)
                var inkCnt = 0
                var edgeCnt = 0
                var satSum = 0.0
                var total = 0
                var y = y0
                while (y < y1) {
                    var x = x0
                    while (x < x1) {
                        val p = y * gray.width + x
                        val g = gray.data[p].toInt() and 0xFF
                        if (g < inkThr) inkCnt++
                        if (x + 1 < gray.width && y + 1 < gray.height) {
                            val gx = abs(g - (gray.data[p + 1].toInt() and 0xFF))
                            val gy = abs(g - (gray.data[p + gray.width].toInt() and 0xFF))
                            if (gx + gy > 36) edgeCnt++
                        }
                        val o = p * 3
                        val r = rgb.data[o].toInt() and 0xFF
                        val grn = rgb.data[o + 1].toInt() and 0xFF
                        val b = rgb.data[o + 2].toInt() and 0xFF
                        satSum += (max(r, max(grn, b)) - min(r, min(grn, b))).toDouble() / 255.0
                        total++
                        x += 2
                    }
                    y += 2
                }
                if (total == 0) continue
                val inkCov = inkCnt.toFloat() / total
                val edgeD = edgeCnt.toFloat() / total
                val colorV = (satSum / total).toFloat()
                cellInkCov[idx] = inkCov
                cellEdge[idx] = edgeD
                cellColorVar[idx] = colorV
                // Visual non-text signal: saturated photo/chart OR high continuous ink area outside text lines
                val active = !textMask[idx] && (
                    colorV >= 0.14f ||
                        inkCov >= 0.36f ||
                        (inkCov >= 0.16f && edgeD >= 0.18f)
                    )
                cellScore[idx] = if (active) 1f else 0f
            }
        }

        val cc = connectedComponents8Prob(cellScore, gridCols, gridRows, 0.5f)
        val out = ArrayList<VisualRegionCandidate>()
        for (l in 1 until cc.count) {
            val s = cc.stats[l]
            // Require meaningful visual area (>= 14 coarse cells and non-tiny dimensions)
            if (s.area < 14 || s.width < 4 || s.height < 4) continue
            // Skip full-page decorative borders / whole-page dark scans
            if (s.width >= gridCols - 2 && s.height >= gridRows - 2) continue

            var covSum = 0f; var colSum = 0f; var edgSum = 0f; var cnt = 0
            for (r in s.minY until (s.minY + s.height)) {
                for (c in s.minX until (s.minX + s.width)) {
                    val idx = r * gridCols + c
                    if (cc.labels[idx] == l) {
                        covSum += cellInkCov[idx]; colSum += cellColorVar[idx]; edgSum += cellEdge[idx]; cnt++
                    }
                }
            }
            val meanCov = if (cnt > 0) covSum / cnt else 0f
            val meanCol = if (cnt > 0) colSum / cnt else 0f
            val meanEdge = if (cnt > 0) edgSum / cnt else 0f

            val px0 = (s.minX * cellW).coerceIn(0, gray.width - 1)
            val py0 = (s.minY * cellH).coerceIn(0, gray.height - 1)
            val px1 = ((s.minX + s.width) * cellW).coerceIn(px0 + 1, gray.width)
            val py1 = ((s.minY + s.height) * cellH).coerceIn(py0 + 1, gray.height)
            val pb = PixelBox(px0, py0, px1, py1)

            val isDiagram = meanCol < 0.14f && meanEdge >= 0.14f && meanCov < 0.45f
            val subtype = when {
                meanCol >= 0.22f && meanCov >= 0.42f -> OcrFigureSubtype.PHOTO
                meanCol >= 0.16f && meanEdge >= 0.14f -> OcrFigureSubtype.CHART
                isDiagram -> OcrFigureSubtype.SCIENTIFIC_DIAGRAM
                else -> OcrFigureSubtype.ILLUSTRATION
            }
            val elType = if (isDiagram || subtype == OcrFigureSubtype.CHART) OcrElementType.DIAGRAM else OcrElementType.FIGURE
            val conf = (0.48f + min(0.45f, meanCol * 1.1f + meanEdge * 0.7f + meanCov * 0.35f)).coerceIn(0.45f, 0.94f)
            out.add(
                VisualRegionCandidate(
                    regionId = "fig_${out.size + 1}",
                    elementType = elType,
                    subtype = subtype,
                    pixelBox = pb,
                    normalizedBox = pb.normalize(gray.width, gray.height),
                    edgeDensity = meanEdge,
                    colorVariance = meanCol,
                    inkCoverage = meanCov,
                    confidence = conf
                )
            )
        }
        return out
    }
}
