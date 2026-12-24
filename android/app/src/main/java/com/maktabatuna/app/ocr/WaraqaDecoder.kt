package com.maktabatuna.app.ocr

import org.json.JSONObject
import java.text.Bidi
import java.text.Normalizer
import kotlin.math.exp
import kotlin.math.min

/**
 * Exact Kotlin decoder for Waraqa v1 (CTC visual-LTR -> logical-RTL, 223 symbols + blank=0).
 *
 * Fixes discovered during Phase 4 practical evaluation:
 * 1. Waraqa emits Arabic combining marks BEFORE their base letter in visual LTR scan order;
 *    codepoint reversal places each base letter directly before its diacritic mark.
 * 2. Unicode Bidi bracket mirroring ONLY for Bidi_Mirrored pairs. Ornate Quranic parentheses
 *    (U+FD3F ﴿ and U+FD3E ﴾) are NOT Bidi_Mirrored in UAX #9; reversing visual-LTR without swapping
 *    them restores exact logical order (verified on real_05_tafsir_grammar: ﴿كِتَاب...ْبَابِ﴾).
 * 3. Restores contiguous LTR runs (multi-word Latin phrases + digit runs with / . , : - %).
 * 4. Cross-checks directionality using JDK java.text.Bidi (UAX #9).
 */
class WaraqaDecoder(val alphabet: List<String>) {

    data class DecodedLine(
        val text: String,
        val avgConfidence: Float,
        val minConfidence: Float
    )

    init {
        require(alphabet.isNotEmpty()) { "Waraqa alphabet must not be empty" }
    }

    /**
     * Greedy CTC collapse over [B, T, V] logprobs slice starting at [offset].
     */
    fun decodeGreedyLogprobs(
        logprobs: FloatArray,
        offset: Int,
        timeSteps: Int,
        vocabSize: Int,
        validTimeSteps: Int,
        isVisualLtrOrder: Boolean = true
    ): DecodedLine {
        val steps = min(timeSteps, validTimeSteps).coerceAtLeast(0)
        val raw = StringBuilder(steps)
        val probs = ArrayList<Float>(steps)
        var lastId = 0

        for (t in 0 until steps) {
            val row = offset + t * vocabSize
            var bestId = 0
            var bestVal = logprobs[row]
            for (v in 1 until vocabSize) {
                val valV = logprobs[row + v]
                if (valV > bestVal) {
                    bestVal = valV
                    bestId = v
                }
            }
            val prob = if (bestId != 0) exp(min(0f, bestVal).toDouble()).toFloat().coerceIn(0f, 1f) else 0f
            if (bestId != 0 && bestId != lastId) {
                val idx = bestId - 1
                if (idx in alphabet.indices) {
                    raw.append(alphabet[idx])
                    probs.add(prob)
                }
            } else if (bestId != 0 && probs.isNotEmpty()) {
                val lastIdx = probs.size - 1
                if (prob > probs[lastIdx]) probs[lastIdx] = prob
            }
            lastId = bestId
        }

        val logical = if (isVisualLtrOrder) {
            visualLtrToLogicalRtl(raw.toString())
        } else {
            Normalizer.normalize(raw.toString(), Normalizer.Form.NFC)
        }
        val avg = if (probs.isNotEmpty()) probs.average().toFloat() else 0f
        val minP = if (probs.isNotEmpty()) probs.minOrNull() ?: 0f else 0f
        return DecodedLine(logical, avg, minP)
    }

    companion object {
        private val MIRROR_MAP = mapOf(
            '(' to ')', ')' to '(',
            '[' to ']', ']' to '[',
            '{' to '}', '}' to '{',
            '«' to '»', '»' to '«',
            '‹' to '›', '›' to '‹',
            '<' to '>', '>' to '<'
        )

        fun fromAlphabetJson(jsonText: String): WaraqaDecoder {
            val root = JSONObject(jsonText)
            val arr = root.getJSONArray("tokens")
            val tokens = ArrayList<String>(arr.length())
            for (i in 0 until arr.length()) {
                tokens.add(arr.getString(i))
            }
            return WaraqaDecoder(tokens)
        }

        /**
         * Converts Waraqa's strict visual-LTR output into logical Unicode RTL order.
         */
        fun visualLtrToLogicalRtl(visual: String): String {
            if (visual.isEmpty()) return ""
            val codePoints = visual.codePoints().toArray()
            val rev = ArrayList<String>(codePoints.size)
            for (i in codePoints.size - 1 downTo 0) {
                val ch = String(Character.toChars(codePoints[i]))
                val mapped = if (ch.length == 1) MIRROR_MAP[ch[0]]?.toString() ?: ch else ch
                rev.add(mapped)
            }

            // Restore embedded LTR runs (Latin phrases + digit tokens with internal separators).
            val out = StringBuilder(visual.length + 4)
            var i = 0
            while (i < rev.size) {
                if (isLtrStrong(rev[i])) {
                    var j = i
                    while (j < rev.size) {
                        when {
                            isLtrStrong(rev[j]) -> j++
                            isNumericSep(rev[j]) && j + 1 < rev.size && isLtrStrong(rev[j + 1]) -> j++
                            rev[j] == " " && j > i && j + 1 < rev.size &&
                                isLatin(rev[j - 1]) && isLatin(rev[j + 1]) -> j++
                            else -> break
                        }
                    }
                    // Preserve visual left-to-right ordering within the LTR run
                    for (k in j - 1 downTo i) out.append(rev[k])
                    i = j
                } else {
                    out.append(rev[i])
                    i++
                }
            }

            val normalized = Normalizer.normalize(out.toString(), Normalizer.Form.NFC)
            // Sanity-check mixed directional text with JDK UAX #9 Bidi instance (does not alter logical text).
            if (Bidi.requiresBidi(normalized.toCharArray(), 0, normalized.length)) {
                Bidi(normalized, Bidi.DIRECTION_RIGHT_TO_LEFT)
            }
            return normalized
        }

        private fun isLatin(s: String): Boolean =
            s.length == 1 && (s[0] in 'A'..'Z' || s[0] in 'a'..'z')

        private fun isDigit(s: String): Boolean {
            if (s.length != 1) return false
            val c = s[0]
            return c in '0'..'9' || c in '\u0660'..'\u0669' || c in '\u06F0'..'\u06F9'
        }

        private fun isLtrStrong(s: String): Boolean = isLatin(s) || isDigit(s)

        private fun isNumericSep(s: String): Boolean =
            s.length == 1 && s[0] in charArrayOf('/', '.', ',', ':', '-', '%')

        fun stripDiacritics(text: String): String {
            val nfc = Normalizer.normalize(text, Normalizer.Form.NFC)
            val sb = StringBuilder(nfc.length)
            for (ch in nfc) {
                if (ch !in '\u064B'..'\u065F' && ch != '\u0670' && ch != '\u0640' && ch !in '\u06D6'..'\u06ED') {
                    sb.append(ch)
                }
            }
            return sb.toString()
        }

        /** Search-safe Arabic normalization (consistent with Maktabatuna search behavior). */
        fun normalizeArabicForSearch(raw: String): String {
            val bare = stripDiacritics(raw)
            val sb = StringBuilder(bare.length)
            for (ch in bare) {
                when (ch) {
                    'أ', 'إ', 'آ', 'ٱ' -> sb.append('ا')
                    'ى', 'ی' -> sb.append('ي')
                    'ک' -> sb.append('ك')
                    'ة' -> sb.append('ه')
                    '٠', '۰' -> sb.append('0')
                    '١', '۱' -> sb.append('1')
                    '٢', '۲' -> sb.append('2')
                    '٣', '۳' -> sb.append('3')
                    '٤', '۴' -> sb.append('4')
                    '٥', '۵' -> sb.append('5')
                    '٦', '۶' -> sb.append('6')
                    '٧', '۷' -> sb.append('7')
                    '٨', '۸' -> sb.append('8')
                    '٩', '۹' -> sb.append('9')
                    else -> sb.append(ch)
                }
            }
            return sb.toString().trim().replace(Regex("\\s+"), " ")
        }

        fun normalizeForEval(text: String, mode: String): String = when (mode) {
            "diac" -> Normalizer.normalize(text, Normalizer.Form.NFC).replace("\u0640", "").trim().replace(Regex("\\s+"), " ")
            "bare" -> stripDiacritics(text).trim().replace(Regex("\\s+"), " ")
            else -> normalizeArabicForSearch(text)
                .replace(Regex("[«»“”\"„‟()\\[\\]{}﴿﴾،؛:.!؟?,;'\\-–—*/\\\\|•]"), " ")
                .trim().replace(Regex("\\s+"), " ")
        }

        fun computeCer(reference: String, hypothesis: String, mode: String = "norm"): Double {
            val r = normalizeForEval(reference, mode)
            val h = normalizeForEval(hypothesis, mode)
            if (r.isEmpty()) return if (h.isEmpty()) 0.0 else 1.0
            return levenshtein(r.toList(), h.toList()).toDouble() / r.length.toDouble()
        }

        fun computeWer(reference: String, hypothesis: String, mode: String = "norm"): Double {
            val rs = normalizeForEval(reference, mode)
            val hs = normalizeForEval(hypothesis, mode)
            val r = if (rs.isEmpty()) emptyList() else rs.split(" ")
            val h = if (hs.isEmpty()) emptyList() else hs.split(" ")
            if (r.isEmpty()) return if (h.isEmpty()) 0.0 else 1.0
            return levenshtein(r, h).toDouble() / r.size.toDouble()
        }

        fun computeWordRecall(reference: String, hypothesis: String): Double {
            val rWords = normalizeForEval(reference, "norm").split(" ").filter { it.isNotEmpty() }
            val hWords = normalizeForEval(hypothesis, "norm").split(" ").filter { it.isNotEmpty() }
            if (rWords.isEmpty()) return 1.0
            val bag = HashMap<String, Int>(hWords.size)
            for (w in hWords) bag[w] = (bag[w] ?: 0) + 1
            var hit = 0
            for (w in rWords) {
                val c = bag[w] ?: 0
                if (c > 0) {
                    hit++
                    bag[w] = c - 1
                }
            }
            return hit.toDouble() / rWords.size.toDouble()
        }

        private fun <T> levenshtein(a: List<T>, b: List<T>): Int {
            var prev = IntArray(b.size + 1) { it }
            var cur = IntArray(b.size + 1)
            for (i in 1..a.size) {
                cur[0] = i
                for (j in 1..b.size) {
                    val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                    cur[j] = min(min(prev[j] + 1, cur[j - 1] + 1), prev[j - 1] + cost)
                }
                val tmp = prev
                prev = cur
                cur = tmp
            }
            return prev[b.size]
        }
    }
}
