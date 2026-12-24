/**
 * Maktabatuna Local AI — Native JNI Bridge for llama.cpp v1.2.0 (Local-Only / Offline-First)
 *
 * Targets the exact public C API in `include/llama.h` at commit
 * `7b923e60af99239b876f33c192b736623ab573cf` (ggml-org/llama.cpp v1.2.0, MIT):
 *   - Deadlock-free cached model info (`info_mu` separated from `g_state.mu`)
 *   - Multi-turn chat message array (`messagesJson`) via `llama_chat_apply_template`
 *   - Real sampling chain: top_k, top_p, min_p, repeat penalties (`llama_sampler_init_penalties`), temp/greedy
 *   - UTF-8 safe streaming with Arabic multi-byte & stop-sequence holdback buffer
 *   - `llama_memory_clear` / `llama_memory_seq_rm` / `llama_batch_ext_init` / `llama_process`
 *   - `llama_set_abort_callback` for responsive mid-prefill & mid-decode cancellation
 *
 * Return codes for nativeGenerate:
 *   0 = stop / end-of-generation
 *   1 = cancelled
 *   2 = max_tokens limit reached
 *   3 = stop sequence matched
 *  <0 = error
 */

#include <android/log.h>
#include <jni.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#include <random>
#include <string>
#include <vector>

#include "ggml.h"
#include "llama.h"
#ifdef MAKTABATUNA_GGML_BACKEND_DL
#include "ggml-backend.h"
#endif

#define TAG "MaktabatunaLlama"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO,  TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN,  TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, TAG, __VA_ARGS__)

namespace {

constexpr size_t MAX_JSON_INPUT_BYTES = 256 * 1024;
constexpr size_t MAX_CHAT_MESSAGES = 64;
constexpr size_t MAX_STOP_SEQUENCES = 12;
constexpr size_t MAX_STOP_SEQ_LEN = 64;

struct ChatMsg {
    std::string role;
    std::string content;
};

struct EngineState {
    std::mutex mu;
    std::mutex info_mu;
    std::string cached_model_info_json = "{\"loaded\":false}";
    bool backend_initialized = false;
    llama_model * model = nullptr;
    llama_context * ctx = nullptr;
    llama_batch_ext * batch = nullptr;
    uint32_t n_ctx = 0;
    uint32_t n_batch = 0;
    int32_t n_threads = 2;
    int32_t n_threads_batch = 2;
    std::string kv_type_name = "q8_0";
    std::atomic<bool> cancel_requested{false};
    std::string loaded_path;
    std::vector<llama_token> last_tokens;
};

EngineState g_state;

void set_cached_info(const std::string & json) {
    std::lock_guard<std::mutex> lk(g_state.info_mu);
    g_state.cached_model_info_json = json;
}

std::string get_cached_info() {
    std::lock_guard<std::mutex> lk(g_state.info_mu);
    return g_state.cached_model_info_json;
}

void android_llama_log_cb(enum ggml_log_level level, const char * text, void * /*user_data*/) {
    if (!text || text[0] == '\0') return;
    switch (level) {
        case GGML_LOG_LEVEL_ERROR: LOGE("%s", text); break;
        case GGML_LOG_LEVEL_WARN:  LOGW("%s", text); break;
        default: break;
    }
}

bool abort_cb(void * data) {
    auto * flag = static_cast<std::atomic<bool> *>(data);
    return flag && flag->load(std::memory_order_relaxed);
}

enum ggml_type parse_kv_type(const char * name, std::string & out_label) {
    if (!name || name[0] == '\0') {
        out_label = "q8_0";
        return GGML_TYPE_Q8_0;
    }
    if (std::strcmp(name, "q4_0") == 0) {
        out_label = "q4_0";
        return GGML_TYPE_Q4_0;
    }
    if (std::strcmp(name, "f16") == 0) {
        out_label = "f16";
        return GGML_TYPE_F16;
    }
    out_label = "q8_0";
    return GGML_TYPE_Q8_0;
}

enum llama_load_mode parse_load_mode(const char * name) {
    if (!name || name[0] == '\0') return LLAMA_LOAD_MODE_MMAP;
    if (std::strcmp(name, "none") == 0) return LLAMA_LOAD_MODE_NONE;
    if (std::strcmp(name, "auto") == 0) return LLAMA_LOAD_MODE_AUTO;
    return LLAMA_LOAD_MODE_MMAP;
}

std::string get_meta_str(const llama_model * model, const char * key) {
    if (!model || !key) return {};
    char buf[1024];
    int32_t n = llama_model_meta_val_str(model, key, buf, sizeof(buf));
    if (n < 0) return {};
    if (static_cast<size_t>(n) >= sizeof(buf)) {
        std::string big(static_cast<size_t>(n) + 1, '\0');
        int32_t n2 = llama_model_meta_val_str(model, key, big.data(), big.size());
        if (n2 < 0) return {};
        big.resize(static_cast<size_t>(std::min(n2, n)));
        return big;
    }
    return std::string(buf, static_cast<size_t>(n));
}

void release_locked() {
    if (g_state.batch) {
        llama_batch_ext_free(g_state.batch);
        g_state.batch = nullptr;
    }
    if (g_state.ctx) {
        llama_free(g_state.ctx);
        g_state.ctx = nullptr;
    }
    if (g_state.model) {
        llama_model_free(g_state.model);
        g_state.model = nullptr;
    }
    g_state.n_ctx = 0;
    g_state.n_batch = 0;
    g_state.loaded_path.clear();
    g_state.last_tokens.clear();
    set_cached_info("{\"loaded\":false}");
}

void init_backend_locked(const std::string & lib_dir) {
    if (g_state.backend_initialized) return;
    llama_log_set(android_llama_log_cb, nullptr);
#ifdef MAKTABATUNA_GGML_BACKEND_DL
    if (!lib_dir.empty()) {
        ggml_backend_load_all_from_path(lib_dir.c_str());
        LOGI("Loaded dynamic GGML backends from %s", lib_dir.c_str());
    } else {
        ggml_backend_load_all();
    }
#else
    (void)lib_dir;
#endif
    llama_backend_init();
    g_state.backend_initialized = true;
    LOGI("llama.cpp backend initialized (v1.2.0 API, local-only)");
}

bool prompt_starts_with_bos(const llama_vocab * vocab, const std::string & prompt) {
    if (!vocab || prompt.empty()) return false;
    const llama_token bos = llama_vocab_bos(vocab);
    if (bos != LLAMA_TOKEN_NULL) {
        char buf[64];
        const int32_t n = llama_token_to_piece(vocab, bos, buf, sizeof(buf), 0, true);
        if (n > 0 && static_cast<size_t>(n) <= prompt.size()) {
            if (prompt.compare(0, static_cast<size_t>(n), buf, static_cast<size_t>(n)) == 0) {
                return true;
            }
        }
    }
    return prompt.rfind("<s>", 0) == 0
        || prompt.rfind("<|begin_of_text|>", 0) == 0
        || prompt.rfind("<bos>", 0) == 0;
}

// Compute length of the longest valid UTF-8 prefix so multi-byte Arabic characters
// split across token pieces are buffered instead of emitted as broken U+FFFD bytes.
size_t valid_utf8_prefix_len(const std::string & s) {
    const size_t n = s.size();
    if (n == 0) return 0;
    size_t i = 0;
    while (i < n) {
        const unsigned char c = static_cast<unsigned char>(s[i]);
        size_t need = 0;
        if ((c & 0x80) == 0x00)      need = 1;
        else if ((c & 0xE0) == 0xC0) need = 2;
        else if ((c & 0xF0) == 0xE0) need = 3;
        else if ((c & 0xF8) == 0xF0) need = 4;
        else {
            i += 1;
            continue;
        }
        if (i + need > n) return i;
        bool ok = true;
        for (size_t k = 1; k < need; ++k) {
            if ((static_cast<unsigned char>(s[i + k]) & 0xC0) != 0x80) {
                ok = false;
                break;
            }
        }
        i += ok ? need : 1;
    }
    return n;
}

std::string json_escape(const std::string & in) {
    std::string out;
    out.reserve(in.size() + 16);
    for (unsigned char c : in) {
        switch (c) {
            case '"':  out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b";  break;
            case '\f': out += "\\f";  break;
            case '\n': out += "\\n";  break;
            case '\r': out += "\\r";  break;
            case '\t': out += "\\t";  break;
            default:
                if (c < 0x20) {
                    char tmp[8];
                    std::snprintf(tmp, sizeof(tmp), "\\u%04x", c);
                    out += tmp;
                } else {
                    out.push_back(static_cast<char>(c));
                }
        }
    }
    return out;
}

// ---- Bounded minimal JSON parser (no heavy third-party dependency) ----

void skip_ws(const std::string & s, size_t & i) {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) ++i;
}

bool parse_hex4(const std::string & s, size_t & i, uint32_t & out) {
    if (i + 4 > s.size()) return false;
    uint32_t val = 0;
    for (int k = 0; k < 4; ++k) {
        char c = s[i++];
        val <<= 4;
        if (c >= '0' && c <= '9') val |= static_cast<uint32_t>(c - '0');
        else if (c >= 'a' && c <= 'f') val |= static_cast<uint32_t>(10 + c - 'a');
        else if (c >= 'A' && c <= 'F') val |= static_cast<uint32_t>(10 + c - 'A');
        else return false;
    }
    out = val;
    return true;
}

void append_utf8(std::string & out, uint32_t cp) {
    if (cp <= 0x7F) {
        out.push_back(static_cast<char>(cp));
    } else if (cp <= 0x7FF) {
        out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0xFFFF) {
        out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    } else if (cp <= 0x10FFFF) {
        out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
    }
}

bool parse_json_string(const std::string & s, size_t & i, std::string & out) {
    skip_ws(s, i);
    if (i >= s.size() || s[i] != '"') return false;
    ++i;
    out.clear();
    while (i < s.size()) {
        char c = s[i++];
        if (c == '"') return true;
        if (c == '\\') {
            if (i >= s.size()) return false;
            char esc = s[i++];
            switch (esc) {
                case '"':  out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/':  out.push_back('/'); break;
                case 'b':  out.push_back('\b'); break;
                case 'f':  out.push_back('\f'); break;
                case 'n':  out.push_back('\n'); break;
                case 'r':  out.push_back('\r'); break;
                case 't':  out.push_back('\t'); break;
                case 'u': {
                    uint32_t cp = 0;
                    if (!parse_hex4(s, i, cp)) return false;
                    if (cp >= 0xD800 && cp <= 0xDBFF && i + 2 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
                        size_t saved = i;
                        i += 2;
                        uint32_t low = 0;
                        if (parse_hex4(s, i, low) && low >= 0xDC00 && low <= 0xDFFF) {
                            cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                        } else {
                            i = saved;
                        }
                    }
                    append_utf8(out, cp);
                    break;
                }
                default: return false;
            }
        } else {
            out.push_back(c);
        }
        if (out.size() > MAX_JSON_INPUT_BYTES) return false;
    }
    return false;
}

std::vector<std::string> parse_stop_sequences_json(const std::string & json) {
    std::vector<std::string> result;
    if (json.empty() || json.size() > 8192) return result;
    size_t i = 0;
    skip_ws(json, i);
    if (i >= json.size() || json[i] != '[') return result;
    ++i;
    while (i < json.size() && result.size() < MAX_STOP_SEQUENCES) {
        skip_ws(json, i);
        if (i >= json.size()) break;
        if (json[i] == ']') break;
        std::string item;
        if (!parse_json_string(json, i, item)) break;
        if (!item.empty() && item.size() <= MAX_STOP_SEQ_LEN) {
            result.push_back(std::move(item));
        }
        skip_ws(json, i);
        if (i < json.size() && json[i] == ',') { ++i; continue; }
        if (i < json.size() && json[i] == ']') break;
        break;
    }
    return result;
}

bool parse_messages_json(const std::string & json, std::vector<ChatMsg> & out) {
    out.clear();
    if (json.empty() || json.size() > MAX_JSON_INPUT_BYTES) return false;
    size_t i = 0;
    skip_ws(json, i);
    if (i >= json.size() || json[i] != '[') return false;
    ++i;
    while (i < json.size() && out.size() < MAX_CHAT_MESSAGES) {
        skip_ws(json, i);
        if (i >= json.size()) return false;
        if (json[i] == ']') return !out.empty();
        if (json[i] != '{') return false;
        ++i;
        ChatMsg msg;
        while (i < json.size()) {
            skip_ws(json, i);
            if (i < json.size() && json[i] == '}') { ++i; break; }
            std::string key;
            if (!parse_json_string(json, i, key)) return false;
            skip_ws(json, i);
            if (i >= json.size() || json[i] != ':') return false;
            ++i;
            std::string val;
            if (!parse_json_string(json, i, val)) return false;
            if (key == "role") msg.role = std::move(val);
            else if (key == "content") msg.content = std::move(val);
            skip_ws(json, i);
            if (i < json.size() && json[i] == ',') { ++i; continue; }
            if (i < json.size() && json[i] == '}') { ++i; break; }
            return false;
        }
        if ((msg.role == "system" || msg.role == "user" || msg.role == "assistant") && !msg.content.empty()) {
            out.push_back(std::move(msg));
        }
        skip_ws(json, i);
        if (i < json.size() && json[i] == ',') { ++i; continue; }
        if (i < json.size() && json[i] == ']') return !out.empty();
        return false;
    }
    return !out.empty();
}

int32_t process_tokens_chunked(
    llama_context * ctx,
    llama_batch_ext * batch,
    const std::vector<llama_token> & tokens,
    int32_t n_batch,
    llama_pos start_pos,
    bool output_last_logits,
    std::atomic<bool> & cancel_flag
) {
    const int32_t total = static_cast<int32_t>(tokens.size());
    int32_t offset = 0;
    while (offset < total) {
        if (cancel_flag.load(std::memory_order_relaxed)) {
            return -99; // Cancelled
        }
        const int32_t chunk = std::min(n_batch, total - offset);
        llama_batch_ext_clear(batch);
        for (int32_t i = 0; i < chunk; ++i) {
            const int32_t idx = llama_batch_ext_add_token(batch, 0, tokens[offset + i]);
            if (idx < 0) return -1;
            const llama_pos pos = start_pos + offset + i;
            if (!llama_batch_ext_set_pos(batch, idx, &pos)) return -2;
            const bool want_logits = output_last_logits && (offset + i == total - 1);
            if (want_logits && !llama_batch_ext_set_output_logits(batch, idx, true)) return -3;
        }
        const int32_t rc = llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, batch);
        if (rc != 0) return rc;
        offset += chunk;
    }
    return 0;
}

std::string fallback_format_messages(const std::vector<ChatMsg> & msgs) {
    std::string out;
    for (const auto & m : msgs) {
        if (m.role == "system") {
            out += m.content + "\n\n";
        } else if (m.role == "user") {
            out += "### المستخدم:\n" + m.content + "\n\n";
        } else if (m.role == "assistant") {
            out += "### المساعد:\n" + m.content + "\n\n";
        }
    }
    out += "### المساعد:\n";
    return out;
}

std::string format_chat_messages(const llama_model * model, const std::vector<ChatMsg> & msgs) {
    if (msgs.empty()) return {};
    const char * tmpl = llama_model_chat_template(model, nullptr);
    if (!tmpl || tmpl[0] == '\0') {
        return fallback_format_messages(msgs);
    }
    std::vector<llama_chat_message> cmsgs;
    cmsgs.reserve(msgs.size());
    for (const auto & m : msgs) {
        cmsgs.push_back({ m.role.c_str(), m.content.c_str() });
    }
    int32_t needed = llama_chat_apply_template(tmpl, cmsgs.data(), cmsgs.size(), true, nullptr, 0);
    if (needed <= 0) {
        return fallback_format_messages(msgs);
    }
    std::string out(static_cast<size_t>(needed) + 1, '\0');
    int32_t written = llama_chat_apply_template(
        tmpl, cmsgs.data(), cmsgs.size(), true, out.data(), static_cast<int32_t>(out.size())
    );
    if (written < 0) {
        return fallback_format_messages(msgs);
    }
    out.resize(static_cast<size_t>(written));
    return out;
}

bool has_tool_template_markers(const std::string & tmpl) {
    if (tmpl.empty()) return false;
    std::string lower;
    lower.reserve(tmpl.size());
    for (unsigned char c : tmpl) lower.push_back(static_cast<char>(c >= 'A' && c <= 'Z' ? (c + 32) : c));
    return lower.find("<tool_call>") != std::string::npos
        || lower.find("tool_calls") != std::string::npos
        || lower.find("tool_call") != std::string::npos
        || lower.find("function_call") != std::string::npos
        || lower.find("for tool in tools") != std::string::npos;
}

std::string build_model_info_json_locked() {
    if (!g_state.model || !g_state.ctx) {
        return "{\"loaded\":false}";
    }
    const std::string arch = get_meta_str(g_state.model, "general.architecture");
    const std::string name = get_meta_str(g_state.model, "general.name");
    const char * tmpl = llama_model_chat_template(g_state.model, nullptr);
    const std::string tmpl_str = tmpl ? tmpl : "";
    const bool has_tools = has_tool_template_markers(tmpl_str);

    char num_buf[384];
    std::snprintf(
        num_buf,
        sizeof(num_buf),
        "\"sizeBytes\":%llu,\"nParams\":%llu,\"nCtxTrain\":%d,\"nCtx\":%u,\"nBatch\":%u,\"nThreads\":%d,\"kvType\":\"%s\",\"hasChatTemplate\":%s,\"supportsToolTemplate\":%s,\"supportsMultiTurn\":true,\"supportsPenalties\":true,\"supportsMinP\":true,\"supportsStopSequences\":true,\"supportsEmbeddings\":false,\"supportsVision\":false",
        static_cast<unsigned long long>(llama_model_size(g_state.model)),
        static_cast<unsigned long long>(llama_model_n_params(g_state.model)),
        llama_model_n_ctx_train(g_state.model),
        llama_n_ctx(g_state.ctx),
        g_state.n_batch,
        g_state.n_threads,
        g_state.kv_type_name.c_str(),
        tmpl_str.empty() ? "false" : "true",
        has_tools ? "true" : "false"
    );

    std::string json = "{\"loaded\":true,\"architecture\":\"";
    json += json_escape(arch);
    json += "\",\"name\":\"";
    json += json_escape(name);
    json += "\",";
    json += num_buf;
    json += "}";
    return json;
}

uint32_t next_sampling_seed() {
    std::random_device rd;
    const uint64_t now = static_cast<uint64_t>(
        std::chrono::steady_clock::now().time_since_epoch().count()
    );
    return static_cast<uint32_t>(rd() ^ (now & 0xFFFFFFFFULL) ^ (now >> 32));
}

// Convert standard UTF-8 (including 4-byte supplementary Unicode) safely to a Java String.
// Avoids ART CheckJNI SIGABRT from NewStringUTF expecting Modified UTF-8.
jstring make_java_utf8_string(JNIEnv * env, const std::string & utf8) {
    jclass str_cls = env->FindClass("java/lang/String");
    if (!str_cls) return nullptr;
    jmethodID ctor = env->GetMethodID(str_cls, "<init>", "([BLjava/lang/String;)V");
    jstring charset = env->NewStringUTF("UTF-8");
    if (!ctor || !charset) {
        if (charset) env->DeleteLocalRef(charset);
        env->DeleteLocalRef(str_cls);
        return nullptr;
    }
    const jsize len = static_cast<jsize>(utf8.size());
    jbyteArray bytes = env->NewByteArray(len);
    if (!bytes) {
        env->DeleteLocalRef(charset);
        env->DeleteLocalRef(str_cls);
        return nullptr;
    }
    if (len > 0) {
        env->SetByteArrayRegion(bytes, 0, len, reinterpret_cast<const jbyte *>(utf8.data()));
    }
    jstring result = static_cast<jstring>(env->NewObject(str_cls, ctor, bytes, charset));
    env->DeleteLocalRef(bytes);
    env->DeleteLocalRef(charset);
    env->DeleteLocalRef(str_cls);
    return result;
}

bool emit_token(JNIEnv * env, jobject callback, jmethodID on_token_id, const std::string & utf8) {
    if (utf8.empty()) return true;
    jstring js = make_java_utf8_string(env, utf8);
    if (!js) {
        if (env->ExceptionCheck()) env->ExceptionClear();
        return false;
    }
    jboolean cont = env->CallBooleanMethod(callback, on_token_id, js);
    env->DeleteLocalRef(js);
    if (env->ExceptionCheck()) {
        env->ExceptionClear();
        return false;
    }
    return cont == JNI_TRUE;
}

std::string jstring_to_std(JNIEnv * env, jstring js) {
    if (!js) return {};
    const char * cs = env->GetStringUTFChars(js, nullptr);
    std::string out(cs ? cs : "");
    if (cs) env->ReleaseStringUTFChars(js, cs);
    return out;
}

} // namespace

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeInit(JNIEnv * env, jobject /*thiz*/, jstring jnative_lib_dir) {
    const std::string lib_dir = jstring_to_std(env, jnative_lib_dir);
    std::lock_guard<std::mutex> lk(g_state.mu);
    init_backend_locked(lib_dir);
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeSystemInfo(JNIEnv * env, jobject /*thiz*/) {
    const char * info = llama_print_system_info();
    return make_java_utf8_string(env, info ? std::string(info) : std::string());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeLoadModel(
    JNIEnv * env,
    jobject /*thiz*/,
    jstring jpath,
    jint n_ctx_req,
    jint n_batch_req,
    jint n_threads_req,
    jint n_threads_batch_req,
    jstring jkv_type,
    jstring jload_mode
) {
    const std::string path = jstring_to_std(env, jpath);
    const std::string kv_raw = jstring_to_std(env, jkv_type);
    const std::string load_raw = jstring_to_std(env, jload_mode);
    if (path.empty()) return -1;

    std::string kv_label;
    enum ggml_type kv_type = parse_kv_type(kv_raw.c_str(), kv_label);
    enum llama_load_mode load_mode = parse_load_mode(load_raw.c_str());

    std::lock_guard<std::mutex> lk(g_state.mu);
    init_backend_locked(std::string());

    release_locked();
    g_state.cancel_requested.store(false, std::memory_order_relaxed);

    llama_model_params mparams = llama_model_default_params();
    mparams.n_gpu_layers = 0; // CPU ARM64 baseline
    mparams.load_mode = load_mode;

    llama_model * model = llama_model_load_from_file(path.c_str(), mparams);
    if (!model) {
        LOGE("Failed to load GGUF model: %s", path.c_str());
        return -2;
    }

    const int32_t trained_ctx = std::max(512, llama_model_n_ctx_train(model));
    const uint32_t safe_ctx = static_cast<uint32_t>(std::clamp<int32_t>(n_ctx_req, 512, std::min(trained_ctx, 8192)));
    const uint32_t safe_batch = static_cast<uint32_t>(std::clamp<int32_t>(n_batch_req, 64, std::min<int32_t>(safe_ctx, 1024)));
    const int32_t safe_threads = std::clamp<int32_t>(n_threads_req, 1, 8);
    const int32_t safe_threads_batch = std::clamp<int32_t>(n_threads_batch_req, safe_threads, 8);

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx = safe_ctx;
    cparams.n_batch = safe_batch;
    cparams.n_ubatch = safe_batch;
    cparams.n_threads = safe_threads;
    cparams.n_threads_batch = safe_threads_batch;
    cparams.type_k = kv_type;
    cparams.type_v = kv_type;
    cparams.flash_attn_type = kv_type == GGML_TYPE_F16
        ? LLAMA_FLASH_ATTN_TYPE_AUTO
        : LLAMA_FLASH_ATTN_TYPE_ENABLED;
    cparams.abort_callback = abort_cb;
    cparams.abort_callback_data = &g_state.cancel_requested;

    llama_context * ctx = llama_init_from_model(model, cparams);
    if (!ctx && kv_type != GGML_TYPE_F16) {
        LOGW("Retrying llama_init_from_model with F16 V-cache fallback (kv_type=%d)", static_cast<int>(kv_type));
        cparams.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_AUTO;
        cparams.type_v = GGML_TYPE_F16;
        kv_label = "q8_k_f16_v";
        ctx = llama_init_from_model(model, cparams);
        if (!ctx) {
            cparams.type_k = GGML_TYPE_F16;
            kv_label = "f16";
            ctx = llama_init_from_model(model, cparams);
        }
    }
    if (!ctx) {
        LOGE("Failed to init llama_context (n_ctx=%u, n_batch=%u)", safe_ctx, safe_batch);
        llama_model_free(model);
        return -3;
    }

    llama_batch_ext * batch = llama_batch_ext_init(ctx);
    if (!batch) {
        LOGE("Failed to allocate llama_batch_ext");
        llama_free(ctx);
        llama_model_free(model);
        return -4;
    }

    g_state.model = model;
    g_state.ctx = ctx;
    g_state.batch = batch;
    g_state.n_ctx = safe_ctx;
    g_state.n_batch = safe_batch;
    g_state.n_threads = safe_threads;
    g_state.n_threads_batch = safe_threads_batch;
    g_state.kv_type_name = kv_label;
    g_state.loaded_path = path;
    set_cached_info(build_model_info_json_locked());
    LOGI("Loaded model ok (n_ctx=%u, n_batch=%u, threads=%d/%d, kv=%s)", safe_ctx, safe_batch, safe_threads, safe_threads_batch, kv_label.c_str());
    return 0;
}

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeUnloadModel(JNIEnv * /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lk(g_state.mu);
    g_state.cancel_requested.store(true, std::memory_order_relaxed);
    release_locked();
    LOGI("Model unloaded and native buffers released");
}

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeClearMemory(JNIEnv * /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lk(g_state.mu);
    g_state.last_tokens.clear();
    if (g_state.ctx) {
        llama_memory_t mem = llama_get_memory(g_state.ctx);
        if (!llama_memory_seq_rm(mem, 0, 0, -1)) {
            llama_memory_clear(mem, true);
        }
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeCancel(JNIEnv * /*env*/, jobject /*thiz*/) {
    g_state.cancel_requested.store(true, std::memory_order_relaxed);
}

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeSetThreads(
    JNIEnv * /*env*/,
    jobject /*thiz*/,
    jint n_threads,
    jint n_threads_batch
) {
    std::lock_guard<std::mutex> lk(g_state.mu);
    if (!g_state.ctx) return;
    int32_t t = std::clamp<int32_t>(n_threads, 1, 8);
    int32_t tb = std::clamp<int32_t>(n_threads_batch, t, 8);
    llama_set_n_threads(g_state.ctx, t, tb);
    g_state.n_threads = t;
    g_state.n_threads_batch = tb;
    set_cached_info(build_model_info_json_locked());
}

// Deadlock-free: reads cached snapshot protected by `info_mu`, never waits on `g_state.mu`.
extern "C" JNIEXPORT jstring JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeGetModelInfo(JNIEnv * env, jobject /*thiz*/) {
    return make_java_utf8_string(env, get_cached_info());
}

extern "C" JNIEXPORT jint JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeGenerate(
    JNIEnv * env,
    jobject /*thiz*/,
    jstring jmessages_json,
    jint max_tokens,
    jfloat temp,
    jfloat top_p,
    jint top_k,
    jfloat min_p,
    jfloat repeat_penalty,
    jint repeat_last_n,
    jstring jstop_sequences_json,
    jobject callback
) {
    if (!jmessages_json || !callback) return -1;

    jclass cb_cls = env->GetObjectClass(callback);
    jmethodID on_token_id = env->GetMethodID(cb_cls, "onToken", "(Ljava/lang/String;)Z");
    env->DeleteLocalRef(cb_cls);
    if (!on_token_id) return -2;

    const std::string messages_json = jstring_to_std(env, jmessages_json);
    const std::string stops_json = jstring_to_std(env, jstop_sequences_json);

    std::vector<ChatMsg> msgs;
    if (!parse_messages_json(messages_json, msgs)) {
        return -11; // Invalid messages JSON
    }
    const std::vector<std::string> stop_seqs = parse_stop_sequences_json(stops_json);
    size_t max_stop_len = 0;
    for (const auto & sq : stop_seqs) {
        if (sq.size() > max_stop_len) max_stop_len = sq.size();
    }

    std::lock_guard<std::mutex> lk(g_state.mu);
    if (!g_state.model || !g_state.ctx || !g_state.batch) {
        return -3; // Not loaded
    }

    g_state.cancel_requested.store(false, std::memory_order_relaxed);
    llama_set_abort_callback(g_state.ctx, abort_cb, &g_state.cancel_requested);

    const std::string prompt = format_chat_messages(g_state.model, msgs);
    const llama_vocab * vocab = llama_model_get_vocab(g_state.model);
    if (!vocab) return -4;

    // Prevent double-BOS when chat template already emits a BOS token.
    const bool add_special = llama_vocab_get_add_bos(vocab) && !prompt_starts_with_bos(vocab, prompt);

    int32_t est = llama_tokenize(vocab, prompt.c_str(), static_cast<int32_t>(prompt.size()), nullptr, 0, add_special, true);
    int32_t n_needed = est < 0 ? -est : est;
    if (n_needed <= 0) return -5;

    std::vector<llama_token> prompt_tokens(static_cast<size_t>(n_needed));
    int32_t n_tok = llama_tokenize(
        vocab, prompt.c_str(), static_cast<int32_t>(prompt.size()),
        prompt_tokens.data(), n_needed, add_special, true
    );
    if (n_tok <= 0) return -5;
    prompt_tokens.resize(static_cast<size_t>(n_tok));

    const int32_t max_prompt = static_cast<int32_t>(g_state.n_ctx) - 32;
    if (max_prompt <= 16 || static_cast<int32_t>(prompt_tokens.size()) > max_prompt) {
        return -6; // Context overflow
    }

    // KV cache Longest Common Prefix (LCP) reuse to skip re-prefilling unchanged conversation turns.
    size_t lcp = 0;
    const size_t min_len = std::min(g_state.last_tokens.size(), prompt_tokens.size());
    while (lcp < min_len && g_state.last_tokens[lcp] == prompt_tokens[lcp]) {
        ++lcp;
    }
    // Always evaluate at least the last prompt token so logits are freshly computed.
    if (lcp >= prompt_tokens.size()) {
        lcp = prompt_tokens.size() - 1;
    }

    llama_memory_t mem = llama_get_memory(g_state.ctx);
    if (lcp == 0) {
        llama_memory_clear(mem, true);
    } else if (!llama_memory_seq_rm(mem, 0, static_cast<llama_pos>(lcp), -1)) {
        // Hybrid/recurrent caches may reject partial removal; fall back to full clear safely.
        llama_memory_clear(mem, true);
        lcp = 0;
    }

    std::vector<llama_token> prefill_tokens(
        prompt_tokens.begin() + static_cast<std::ptrdiff_t>(lcp),
        prompt_tokens.end()
    );
    int32_t rc = process_tokens_chunked(
        g_state.ctx, g_state.batch, prefill_tokens,
        static_cast<int32_t>(g_state.n_batch), static_cast<llama_pos>(lcp), true, g_state.cancel_requested
    );
    if (rc != 0) {
        g_state.last_tokens.clear();
        return rc == -99 ? 1 : -7;
    }
    g_state.last_tokens = prompt_tokens;

    llama_sampler_chain_params sparams = llama_sampler_chain_default_params();
    llama_sampler * smpl = llama_sampler_chain_init(sparams);
    if (!smpl) return -8;

    const float clamped_temp = std::clamp<float>(temp, 0.0f, 2.0f);
    const float clamped_repeat = std::clamp<float>(repeat_penalty, 0.9f, 2.0f);
    const int32_t clamped_last_n = std::clamp<int32_t>(repeat_last_n, 0, 512);
    const float clamped_min_p = std::clamp<float>(min_p, 0.0f, 1.0f);

    if (clamped_temp <= 0.01f) {
        if (clamped_last_n > 0 && clamped_repeat > 1.001f) {
            llama_sampler_chain_add(
                smpl,
                llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), clamped_last_n, clamped_repeat, 0.0f, 0.0f)
            );
        }
        llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
    } else {
        // Apply top_k / top_p / min_p BEFORE penalties as recommended by llama.h for mobile speed
        if (top_k > 0) llama_sampler_chain_add(smpl, llama_sampler_init_top_k(top_k));
        llama_sampler_chain_add(smpl, llama_sampler_init_top_p(std::clamp<float>(top_p, 0.05f, 1.0f), 1));
        if (clamped_min_p > 0.001f) {
            llama_sampler_chain_add(smpl, llama_sampler_init_min_p(clamped_min_p, 1));
        }
        if (clamped_last_n > 0 && clamped_repeat > 1.001f) {
            llama_sampler_chain_add(
                smpl,
                llama_sampler_init_penalties(llama_vocab_n_tokens(vocab), clamped_last_n, clamped_repeat, 0.0f, 0.0f)
            );
        }
        llama_sampler_chain_add(smpl, llama_sampler_init_temp(clamped_temp));
        llama_sampler_chain_add(smpl, llama_sampler_init_dist(next_sampling_seed()));
    }

    // Seed penalty sampler with recent prompt tail so model doesn't echo prompt verbatim
    if (clamped_last_n > 0 && clamped_repeat > 1.001f) {
        const size_t tail = std::min<size_t>(prompt_tokens.size(), static_cast<size_t>(clamped_last_n));
        for (size_t idx = prompt_tokens.size() - tail; idx < prompt_tokens.size(); ++idx) {
            llama_sampler_accept(smpl, prompt_tokens[idx]);
        }
    }

    const int32_t limit = std::clamp<int32_t>(
        max_tokens, 1, std::max<int32_t>(1, static_cast<int32_t>(g_state.n_ctx) - n_tok - 4)
    );
    llama_pos cur_pos = n_tok;
    std::string utf8_buf;
    char piece_buf[256];
    int32_t status = 2; // length limit if loop exits naturally

    for (int32_t step = 0; step < limit; ++step) {
        if (g_state.cancel_requested.load(std::memory_order_relaxed)) {
            status = 1; // Cancelled
            break;
        }
        const llama_token tok = llama_sampler_sample(smpl, g_state.ctx, -1);
        llama_sampler_accept(smpl, tok);
        if (llama_vocab_is_eog(vocab, tok)) {
            status = 0; // Normal stop / EOG
            break;
        }

        int32_t plen = llama_token_to_piece(vocab, tok, piece_buf, sizeof(piece_buf), 0, false);
        if (plen > 0) {
            if (static_cast<size_t>(plen) > sizeof(piece_buf)) {
                std::string big(static_cast<size_t>(plen), '\0');
                int32_t p2 = llama_token_to_piece(vocab, tok, big.data(), plen, 0, false);
                if (p2 > 0) utf8_buf.append(big.data(), static_cast<size_t>(p2));
            } else {
                utf8_buf.append(piece_buf, static_cast<size_t>(plen));
            }

            // Check stop sequences against buffered tail before emitting to JS
            if (!stop_seqs.empty()) {
                size_t best_pos = std::string::npos;
                for (const auto & sq : stop_seqs) {
                    const size_t pos = utf8_buf.find(sq);
                    if (pos != std::string::npos && (best_pos == std::string::npos || pos < best_pos)) {
                        best_pos = pos;
                    }
                }
                if (best_pos != std::string::npos) {
                    const std::string before = utf8_buf.substr(0, best_pos);
                    const size_t safe_len = valid_utf8_prefix_len(before);
                    if (safe_len > 0) {
                        emit_token(env, callback, on_token_id, before.substr(0, safe_len));
                    }
                    utf8_buf.clear();
                    status = 3; // Stop sequence matched
                    break;
                }
            }

            const size_t holdback = max_stop_len > 1 ? (max_stop_len - 1) : 0;
            if (utf8_buf.size() > holdback) {
                const size_t emit_cap = utf8_buf.size() - holdback;
                const size_t safe_len = valid_utf8_prefix_len(utf8_buf.substr(0, emit_cap));
                if (safe_len > 0) {
                    std::string chunk = utf8_buf.substr(0, safe_len);
                    utf8_buf.erase(0, safe_len);
                    if (!emit_token(env, callback, on_token_id, chunk)) {
                        status = 1;
                        break;
                    }
                }
            }
        }

        // Advance KV position with single generated token
        llama_batch_ext_clear(g_state.batch);
        const int32_t idx = llama_batch_ext_add_token(g_state.batch, 0, tok);
        if (idx < 0 || !llama_batch_ext_set_pos(g_state.batch, idx, &cur_pos) ||
            !llama_batch_ext_set_output_logits(g_state.batch, idx, true)) {
            status = -9;
            break;
        }
        const int32_t drc = llama_process(g_state.ctx, LLAMA_PROCESS_TYPE_DECODE, g_state.batch);
        if (drc != 0) {
            g_state.last_tokens.clear();
            status = g_state.cancel_requested.load(std::memory_order_relaxed) ? 1 : -10;
            break;
        }
        g_state.last_tokens.push_back(tok);
        cur_pos += 1;
    }

    if (status == 1 || status < 0) {
        g_state.last_tokens.clear();
    }

    if (!utf8_buf.empty() && (status == 0 || status == 2)) {
        const size_t safe_len = valid_utf8_prefix_len(utf8_buf);
        if (safe_len > 0) {
            emit_token(env, callback, on_token_id, utf8_buf.substr(0, safe_len));
        }
    }
    llama_sampler_free(smpl);
    return status;
}

extern "C" JNIEXPORT void JNICALL
Java_com_maktabatuna_app_ai_LlamaNativeBridge_nativeShutdown(JNIEnv * /*env*/, jobject /*thiz*/) {
    std::lock_guard<std::mutex> lk(g_state.mu);
    g_state.cancel_requested.store(true, std::memory_order_relaxed);
    release_locked();
    if (g_state.backend_initialized) {
        llama_backend_free();
        g_state.backend_initialized = false;
    }
}
