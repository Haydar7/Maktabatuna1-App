package com.maktabatuna.app.ai

import java.io.BufferedInputStream
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Pure Kotlin streaming GGUF v2/v3 header & metadata reader.
 * Extracts architecture, quantization, chat/tool templates, and real GQA/MHA dimensions
 * (`block_count`, `head_count`, `head_count_kv`, `embedding_length`, `key_length`, `value_length`)
 * for accurate KV cache RAM estimation without loading weights into memory.
 */
object GgufMetadataReader {

    const val GGUF_MAGIC_LE: Int = 0x46554747 // "GGUF"
    private const val MAX_KV_PAIRS = 4096L
    private const val MAX_KEY_BYTES = 512
    private const val MAX_STRING_BYTES = 128 * 1024
    private const val MAX_CAPTURED_TEMPLATE_BYTES = 64 * 1024
    private const val MAX_ARRAY_SKIP = 2_000_000L
    private const val MAX_VARIABLE_ARRAY_SKIP = 300_000L
    private const val MAX_INT_ARRAY_CAPTURE = 512L

    private const val T_UINT8 = 0
    private const val T_INT8 = 1
    private const val T_UINT16 = 2
    private const val T_INT16 = 3
    private const val T_UINT32 = 4
    private const val T_INT32 = 5
    private const val T_FLOAT32 = 6
    private const val T_BOOL = 7
    private const val T_STRING = 8
    private const val T_ARRAY = 9
    private const val T_UINT64 = 10
    private const val T_INT64 = 11
    private const val T_FLOAT64 = 12

    fun readFromFile(file: File): GgufMetadata {
        BufferedInputStream(FileInputStream(file), 64 * 1024).use { bis ->
            return readFromStream(bis, file.length())
        }
    }

    fun readFromStream(input: InputStream, fileSizeBytes: Long): GgufMetadata {
        val reader = LeReader(input)
        val magic = reader.readInt32()
        if (magic != GGUF_MAGIC_LE) {
            throw IllegalArgumentException("NOT_GGUF_MAGIC: الملف لا يبدأ بترويسة GGUF صالحة (0x${magic.toUInt().toString(16)})")
        }
        val version = reader.readInt32()
        if (version != 2 && version != 3) {
            throw IllegalArgumentException("UNSUPPORTED_GGUF_VERSION: إصدار GGUF غير مدعوم ($version)")
        }
        val tensorCount = reader.readInt64()
        val kvCount = reader.readInt64()
        if (tensorCount < 0 || kvCount < 0 || kvCount > MAX_KV_PAIRS) {
            throw IllegalArgumentException("INVALID_GGUF_COUNTS: عدد المؤشرات أو المفاتيح غير صالح (tensors=$tensorCount, kv=$kvCount)")
        }

        var architecture = ""
        var name = ""
        var sizeLabel = ""
        var fileTypeCode = -1
        var tokenizerModel = ""
        var chatTemplate = ""
        val ctxByArch = mutableMapOf<String, Int>()
        val blockByArch = mutableMapOf<String, Int>()
        val headByArch = mutableMapOf<String, Int>()
        val headKvByArch = mutableMapOf<String, Int>()
        val embByArch = mutableMapOf<String, Int>()
        val keyLenByArch = mutableMapOf<String, Int>()
        val valLenByArch = mutableMapOf<String, Int>()

        for (i in 0 until kvCount) {
            val key = reader.readString(MAX_KEY_BYTES, capture = true)
            val type = reader.readInt32()
            when (key) {
                "general.architecture" -> if (type == T_STRING) architecture = reader.readString(256, true) else skipValue(reader, type)
                "general.name" -> if (type == T_STRING) name = reader.readString(512, true) else skipValue(reader, type)
                "general.size_label" -> if (type == T_STRING) sizeLabel = reader.readString(128, true) else skipValue(reader, type)
                "general.file_type" -> if (type == T_UINT32 || type == T_INT32) fileTypeCode = reader.readInt32() else skipValue(reader, type)
                "tokenizer.ggml.model" -> if (type == T_STRING) tokenizerModel = reader.readString(128, true) else skipValue(reader, type)
                "tokenizer.chat_template" -> {
                    if (type == T_STRING) {
                        chatTemplate = reader.readString(MAX_CAPTURED_TEMPLATE_BYTES, true)
                    } else {
                        skipValue(reader, type)
                    }
                }
                else -> {
                    when {
                        key.endsWith(".context_length") -> readArchInt(reader, type, key.removeSuffix(".context_length"), ctxByArch)
                        key.endsWith(".block_count") -> readArchInt(reader, type, key.removeSuffix(".block_count"), blockByArch)
                        key.endsWith(".embedding_length") -> readArchInt(reader, type, key.removeSuffix(".embedding_length"), embByArch)
                        key.endsWith(".attention.head_count") -> readArchInt(reader, type, key.removeSuffix(".attention.head_count"), headByArch)
                        key.endsWith(".attention.head_count_kv") -> readArchIntOrAvg(reader, type, key.removeSuffix(".attention.head_count_kv"), headKvByArch)
                        key.endsWith(".attention.key_length") -> readArchInt(reader, type, key.removeSuffix(".attention.key_length"), keyLenByArch)
                        key.endsWith(".attention.value_length") -> readArchInt(reader, type, key.removeSuffix(".attention.value_length"), valLenByArch)
                        else -> skipValue(reader, type)
                    }
                }
            }
        }

        val resolvedArch = architecture.ifBlank { "unknown" }
        val resolvedCtx = ctxByArch[resolvedArch] ?: ctxByArch.values.firstOrNull() ?: 0
        val resolvedBlocks = blockByArch[resolvedArch] ?: blockByArch.values.firstOrNull() ?: 0
        val resolvedHeads = headByArch[resolvedArch] ?: headByArch.values.firstOrNull() ?: 0
        val resolvedHeadsKv = headKvByArch[resolvedArch] ?: headKvByArch.values.firstOrNull() ?: 0
        val resolvedEmb = embByArch[resolvedArch] ?: embByArch.values.firstOrNull() ?: 0
        val resolvedKeyLen = keyLenByArch[resolvedArch] ?: keyLenByArch.values.firstOrNull() ?: 0
        val resolvedValLen = valLenByArch[resolvedArch] ?: valLenByArch.values.firstOrNull() ?: 0

        val lowerTmpl = chatTemplate.lowercase()
        val supportsTools = lowerTmpl.contains("<tool_call>") ||
            lowerTmpl.contains("tool_calls") ||
            lowerTmpl.contains("tool_call") ||
            lowerTmpl.contains("function_call") ||
            lowerTmpl.contains("for tool in tools")

        val baseMeta = GgufMetadata(
            magicValid = true,
            ggufVersion = version,
            tensorCount = tensorCount,
            kvCount = kvCount,
            fileSizeBytes = fileSizeBytes,
            architecture = resolvedArch,
            name = name,
            sizeLabel = sizeLabel,
            fileTypeCode = fileTypeCode,
            quantizationLabel = LlamaPolicy.fileTypeToLabel(fileTypeCode),
            contextLength = resolvedCtx,
            tokenizerModel = tokenizerModel,
            hasChatTemplate = chatTemplate.isNotBlank(),
            supportsToolTemplate = supportsTools,
            estimatedRamMbAt2k = 0L,
            blockCount = resolvedBlocks,
            headCount = resolvedHeads,
            headCountKv = resolvedHeadsKv,
            embeddingLength = resolvedEmb,
            keyLength = resolvedKeyLen,
            valueLength = resolvedValLen,
            estimatedRamMbAt4k = 0L
        )
        return baseMeta.copy(
            estimatedRamMbAt2k = LlamaPolicy.estimateRuntimeRamMb(fileSizeBytes, 2048, LlamaKvCacheType.Q8_0, baseMeta),
            estimatedRamMbAt4k = LlamaPolicy.estimateRuntimeRamMb(fileSizeBytes, 4096, LlamaKvCacheType.Q8_0, baseMeta)
        )
    }

    private fun readArchInt(reader: LeReader, type: Int, arch: String, target: MutableMap<String, Int>) {
        when (type) {
            T_UINT32, T_INT32 -> {
                val v = reader.readInt32()
                if (v > 0) target[arch] = v
            }
            T_UINT64, T_INT64 -> {
                val v = reader.readInt64().coerceIn(0L, 1_000_000L).toInt()
                if (v > 0) target[arch] = v
            }
            else -> skipValue(reader, type)
        }
    }

    private fun readArchIntOrAvg(reader: LeReader, type: Int, arch: String, target: MutableMap<String, Int>) {
        if (type != T_ARRAY) {
            readArchInt(reader, type, arch, target)
            return
        }
        val elemType = reader.readInt32()
        val count = reader.readInt64()
        if (count < 0 || count > MAX_ARRAY_SKIP) {
            throw IllegalArgumentException("INVALID_GGUF_ARRAY: حجم المصفوفة غير صالح ($count)")
        }
        if ((elemType == T_UINT32 || elemType == T_INT32) && count in 1..MAX_INT_ARRAY_CAPTURE) {
            var sum = 0L
            for (j in 0 until count) {
                sum += reader.readInt32().toLong().coerceAtLeast(0L)
            }
            val avg = ((sum + count - 1) / count).coerceIn(0L, 1024L).toInt()
            if (avg > 0) target[arch] = avg
        } else {
            skipArrayBody(reader, elemType, count)
        }
    }

    private fun skipValue(reader: LeReader, type: Int) {
        when (type) {
            T_UINT8, T_INT8, T_BOOL -> reader.skipExact(1)
            T_UINT16, T_INT16 -> reader.skipExact(2)
            T_UINT32, T_INT32, T_FLOAT32 -> reader.skipExact(4)
            T_UINT64, T_INT64, T_FLOAT64 -> reader.skipExact(8)
            T_STRING -> reader.readString(MAX_STRING_BYTES, capture = false)
            T_ARRAY -> {
                val elemType = reader.readInt32()
                val count = reader.readInt64()
                skipArrayBody(reader, elemType, count)
            }
            else -> throw IllegalArgumentException("INVALID_GGUF_VALUE_TYPE: نوع قيمة غير معروف ($type)")
        }
    }

    private fun skipArrayBody(reader: LeReader, elemType: Int, count: Long) {
        if (count < 0 || count > MAX_ARRAY_SKIP) {
            throw IllegalArgumentException("INVALID_GGUF_ARRAY: حجم المصفوفة غير صالح ($count)")
        }
        val fixedSize = when (elemType) {
            T_UINT8, T_INT8, T_BOOL -> 1L
            T_UINT16, T_INT16 -> 2L
            T_UINT32, T_INT32, T_FLOAT32 -> 4L
            T_UINT64, T_INT64, T_FLOAT64 -> 8L
            else -> -1L
        }
        if (fixedSize > 0) {
            reader.skipExact(count * fixedSize)
        } else {
            if (count > MAX_VARIABLE_ARRAY_SKIP) {
                throw IllegalArgumentException("INVALID_GGUF_ARRAY: مصفوفة متغيرة ضخمة غير مسموحة ($count)")
            }
            for (j in 0 until count) skipValue(reader, elemType)
        }
    }

    private class LeReader(private val input: InputStream) {
        private val scratch = ByteArray(8)
        private val discard = ByteArray(8192)

        private fun readFully(buf: ByteArray, off: Int, len: Int) {
            var readTotal = 0
            while (readTotal < len) {
                val r = input.read(buf, off + readTotal, len - readTotal)
                if (r < 0) throw EOFException("نهاية غير متوقعة أثناء قراءة ترويسة GGUF")
                readTotal += r
            }
        }

        fun readInt32(): Int {
            readFully(scratch, 0, 4)
            return ByteBuffer.wrap(scratch, 0, 4).order(ByteOrder.LITTLE_ENDIAN).int
        }

        fun readInt64(): Long {
            readFully(scratch, 0, 8)
            return ByteBuffer.wrap(scratch, 0, 8).order(ByteOrder.LITTLE_ENDIAN).long
        }

        fun skipExact(n: Long) {
            var remaining = n
            while (remaining > 0) {
                val toRead = minOf(remaining, discard.size.toLong()).toInt()
                val r = input.read(discard, 0, toRead)
                if (r < 0) throw EOFException("نهاية غير متوقعة أثناء تخطي بيانات GGUF")
                remaining -= r
            }
        }

        fun readString(maxLen: Int, capture: Boolean): String {
            val lenLong = readInt64()
            if (lenLong < 0) throw IllegalArgumentException("INVALID_GGUF_STRING_LEN: $lenLong")
            if (lenLong > maxLen.toLong()) {
                if (!capture && lenLong <= 4L * 1024L * 1024L) {
                    skipExact(lenLong)
                    return ""
                }
                if (capture && lenLong <= 2L * 1024L * 1024L) {
                    val buf = ByteArray(maxLen)
                    readFully(buf, 0, maxLen)
                    skipExact(lenLong - maxLen)
                    return String(buf, Charsets.UTF_8)
                }
                throw IllegalArgumentException("GGUF_STRING_TOO_LARGE: $lenLong")
            }
            val len = lenLong.toInt()
            if (!capture) {
                skipExact(lenLong)
                return ""
            }
            val buf = ByteArray(len)
            if (len > 0) readFully(buf, 0, len)
            return String(buf, Charsets.UTF_8)
        }
    }
}
