// AWIW's optional Windows CPU worker. Build in place of the CLI translation
// unit in Tencent/WeMM-Embedding 000e56b4 runtime/gguf, llama.cpp 88aaf325,
// with the native media headers and WEMM_NATIVE_AUDIO. Reuse its protected
// token table, projection, resize and pooling implementation verbatim.
#define main wemm_single_request_main
#include "native_worker.cpp"
#undef main
#include <fcntl.h>
#include <io.h>

// One JSON line followed by the exact JPEG byte counts, one result line.
// There is no listener, file input supplied by a request, or query cache.
namespace {
constexpr int batch = 512, dim = 512, image_id = 248056, embed_id = 248077;

std::vector<float> encode(const json & item, mtmd_context * vision, llama_context * ctx,
                          token_table & table, int width, const std::string & pooling) {
    const auto size = item.at("bytes").get<size_t>();
    require(size <= 2 * 1024 * 1024, "oversize picture");
    mtmd::bitmaps images;
    if (size) {
        std::vector<unsigned char> bytes(size);
        require(bool(std::cin.read(reinterpret_cast<char *>(bytes.data()), size)), "short picture");
        auto b = mtmd_helper_bitmap_init_from_buf(vision, bytes.data(), bytes.size(), false,
                                                  mtmd_helper_init_opt_default());
        require(b.bitmap && !b.video_ctx, "expected a still");
        images.entries.emplace_back(resize_image(mtmd::bitmap(b.bitmap), 64 * 1024, 256 * 1024));
    }
    const auto prompt = item.at("prompt").get<std::string>();
    mtmd_input_text input{prompt.data(), prompt.size(), false, true};
    mtmd::input_chunks chunks(mtmd_input_chunks_init());
    auto refs = images.c_ptr();
    require(mtmd_tokenize(vision, chunks.ptr.get(), &input, refs.data(), refs.size()) == 0, "tokenization");

    // Same 3-axis positions as the pinned single-request worker, for its
    // text-only and still-image paths. No audio/video or path arguments.
    std::vector<llama_token> ids;
    std::vector<llama_pos> t, h, w;
    llama_pos base = 0;
    for (size_t i = 0; i < mtmd_input_chunks_size(chunks.ptr.get()); ++i) {
        auto * part = mtmd_input_chunks_get(chunks.ptr.get(), i);
        if (mtmd_input_chunk_get_type(part) == MTMD_INPUT_CHUNK_TYPE_TEXT) {
            const auto words = text_tokens(part, false, 248054, 248076);
            for (size_t j = 0; j < words.size(); ++j) {
                ids.push_back(words[j]);
                t.push_back(base + j); h.push_back(base + j); w.push_back(base + j);
            }
        } else {
            auto * image = mtmd_input_chunk_get_tokens_image(part);
            require(image != nullptr, "bad picture");
            for (size_t j = 0; j < mtmd_input_chunk_get_n_tokens(part); ++j) {
                const auto p = mtmd_image_tokens_get_decoder_pos(image, base, j);
                ids.push_back(image_id);
                t.push_back(p.t); h.push_back(p.y); w.push_back(p.x);
            }
        }
        base += mtmd_input_chunk_get_n_pos(part);
    }
    require(!ids.empty() && ids.back() == embed_id && ids.size() <= llama_n_ctx(ctx), "bad context");
    eval_contiguous(vision, ctx, chunks.ptr.get(), table, {}, 248076, width, batch, ids, t, h, w);
    const auto * last = llama_get_embeddings_ith(ctx, -1);
    require(last != nullptr, "no embedding");
    const bool full = pooling == "bf16_full_then_fp32_mrl";
    auto v = full ? pool(pool(last, width, true).data(), dim, false)
                  : pool(last, dim, pooling == "bf16_prefix");
    llama_memory_clear(llama_get_memory(ctx), true);
    return v;
}

void serve() {
    auto mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    const char * file = "language-Q4_K_M.gguf";
    std::unique_ptr<llama_model, decltype(&llama_model_free)> model(
        llama_model_load_from_file(file, mp), llama_model_free);
    require(bool(model) && llama_model_rope_type(model.get()) == LLAMA_ROPE_TYPE_IMROPE, "bad model");
    char mode[48] = {};
    const int len = llama_model_meta_val_str(model.get(), "wemm.embedding.pooling_normalization", mode, sizeof(mode));
    require(len < int(sizeof(mode)), "bad pooling");
    const std::string pooling = len < 0 ? "bf16_prefix" : mode;
    require(pooling == "bf16_prefix" || pooling == "fp32_prefix" ||
            pooling == "bf16_full_then_fp32_mrl", "unknown pooling");

    auto cp = llama_context_default_params();
    cp.n_ctx = 2048;
    cp.n_batch = cp.n_ubatch = batch;
    cp.n_threads = cp.n_threads_batch = 8;
    cp.embeddings = true;
    cp.attention_type = LLAMA_ATTENTION_TYPE_CAUSAL;
    cp.pooling_type = LLAMA_POOLING_TYPE_NONE;
    cp.type_k = cp.type_v = GGML_TYPE_F16;
    std::unique_ptr<llama_context, decltype(&llama_free)> ctx(llama_init_from_model(model.get(), cp), llama_free);
    require(bool(ctx), "context allocation");
    auto vp = mtmd_context_params_default();
    vp.use_gpu = vp.warmup = false;
    vp.n_threads = 8;
    vp.image_min_tokens = 4;
    vp.image_max_tokens = 256;
    std::unique_ptr<mtmd_context, decltype(&mtmd_free)> vision(
        mtmd_init_from_file("mmproj.gguf", model.get(), vp), mtmd_free);
    require(bool(vision) && mtmd_support_vision(vision.get()), "projector");
    const int width = llama_model_n_embd_out(model.get());
    token_table table(file, width);
    llama_memory_clear(llama_get_memory(ctx.get()), true);
    for (;;) {
        std::string line;
        if (!std::getline(std::cin, line)) break;
        require(line.size() <= 32768, "oversize request");
        const auto request = json::parse(line);
        const auto & items = request.at("items");
        require(items.is_array() && !items.empty() && items.size() <= 6, "bad batch");
        json vectors = json::array();
        for (const auto & item : items)
            vectors.push_back(encode(item, vision.get(), ctx.get(), table, width, pooling));
        std::cout << json{{"id", request.at("id").get<uint64_t>()}, {"vectors", vectors}}.dump()
                  << '\n' << std::flush;
        if (!std::cout) break;
    }
}
}

int main() {
    if (_setmode(_fileno(stdin), _O_BINARY) == -1 || _setmode(_fileno(stdout), _O_BINARY) == -1) return 2;
    try {
        ggml_backend_load_all();
        llama_backend_init();
        serve();
        llama_backend_free();
    } catch (...) {
        return 1;
    }
}
