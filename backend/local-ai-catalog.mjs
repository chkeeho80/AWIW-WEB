// Only verified, pinned distributions belong here. Clients select IDs, never URLs.
// Model weights have their own license independently of llama.cpp's MIT license.
export const LOCAL_AI_CATALOG = {
  version: 3,
  defaultModelIds: ['qwen3-8b', 'gemma4-e4b'],
  runtimes: {
    'win32-x64': {
      id: 'llama-b11135-vulkan', version: 'b11135', acceleration: 'vulkan',
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11135/llama-b11135-bin-win-vulkan-x64.zip',
      sha256: '2ee2c0e0bc835ffe8559809d4d665988d008e07a72de5b58ec0b6be171b68b39', bytes: 32127055,
      executable: 'llama-server.exe', licenseUrl: 'https://github.com/ggml-org/llama.cpp/blob/b11135/LICENSE',
      fallback: {
        id: 'llama-b11135-cpu', version: 'b11135', acceleration: 'cpu',
        url: 'https://github.com/ggml-org/llama.cpp/releases/download/b11135/llama-b11135-bin-win-cpu-x64.zip',
        sha256: 'a7f99cc644d51b6c8e1da2bb7436f41e29076afce301f6db6cc44c838814821c', bytes: 18559540,
        executable: 'llama-server.exe', licenseUrl: 'https://github.com/ggml-org/llama.cpp/blob/b11135/LICENSE',
      },
    },
  },
  models: [
    {
      id: 'qwen3-4b', family: 'Qwen3', name: 'Qwen3 4B · Q4_K_M', filename: 'Qwen3-4B-Q4_K_M.gguf', context: 8192,
      url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf',
      sha256: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5', bytes: 2497280256,
      license: 'Apache-2.0', licenseUrl: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/blob/bc640142c66e1fdd12af0bd68f40445458f3869b/LICENSE',
      sourceUrl: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF',
      generation: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.0, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false } },
    },
    {
      // The pinned GGUF declares 40960 context tokens. Use the shared runtime's
      // bounded 16K window so a complete minute-long storyboard fits intact.
      id: 'qwen3-8b', family: 'Qwen3', name: 'Qwen3 8B · Q4_K_M', filename: 'Qwen3-8B-Q4_K_M.gguf', context: 16384,
      url: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/7c41481f57cb95916b40956ab2f0b139b296d974/Qwen3-8B-Q4_K_M.gguf',
      sha256: 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785', bytes: 5027783488,
      license: 'Apache-2.0', licenseUrl: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF/blob/7c41481f57cb95916b40956ab2f0b139b296d974/LICENSE',
      sourceUrl: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF',
      generation: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.0, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false } },
    },
    {
      // The pinned GGUF declares 131072 context tokens. Keep the analyst in
      // the shared 16K window so multi-character film checks retain all facts.
      id: 'gemma4-e4b', family: 'Gemma4', name: 'Gemma 4 E4B · Q4_0', filename: 'gemma-4-E4B-it-Q4_0.gguf', context: 16384,
      url: 'https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF/resolve/b8093469224f83f5c38f691eb906c380e9e63114/gemma-4-E4B-it-Q4_0.gguf',
      sha256: 'a555b900214b477d8880e7832e0b8925e139b0159640036b09fe472b6f2097f2', bytes: 4590807392,
      license: 'Apache-2.0', licenseUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
      sourceUrl: 'https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF',
      projector: {
        id: 'gemma4-e4b-vision-q8', bytes: 559874816,
        url: 'https://huggingface.co/ggml-org/gemma-4-E4B-it-GGUF/resolve/b8093469224f83f5c38f691eb906c380e9e63114/mmproj-gemma-4-E4B-it-Q8_0.gguf',
        sha256: '197f49a93027f9843772bd24a6a9e0be2a32a788de5a3def330e9c585d86edd1',
      },
      generation: { temperature: 0.7, top_p: 0.95, top_k: 64, min_p: 0, reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false } },
    },
  ],
};
