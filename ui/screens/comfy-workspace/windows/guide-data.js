// Port names and controls are a static snapshot of the bundled native V3 schemas.
// Tests compare this inventory with the same bundle; no ComfyUI process is imported.
// The text clean-up controls several prompt nodes share.
const TEXT_CLEANUP = ["Replacement rules", "Match case", "Whole words", "Longest rule first", "Newlines", "Normalize spaces", "Clean commas", "Remove invisible characters", "Unicode normalization", "Trim edges"];
const SCHEMAS = [
  {
    "id": "GenerationArchive",
    "name": "Generation Archive",
    "nodeId": "Anythingwhatiwant_GenerationArchive",
    "source": "nodes/generation_archive.py",
    "factory": "create_generation_archive",
    "inputs": [
      "images · IMAGE",
      "positive_prompt · STRING",
      "negative_prompt · STRING"
    ],
    "outputs": [],
    "controls": [
      "filename",
      "PNG",
      "JPEG",
      "WebP",
      "save workflow",
      "save Civitai info",
      "info from",
      "png compression",
      "jpeg quality",
      "webp quality",
      "lossless",
      "keep LoRA tags",
      "list LoRA strengths"
    ]
  },
  {
    "id": "ModelStudio",
    "name": "Model Studio",
    "nodeId": "Anythingwhatiwant_ModelStudio",
    "source": "nodes/model_studio.py",
    "factory": "create_model_studio",
    "inputs": [],
    "outputs": [
      "model · MODEL",
      "clip · CLIP",
      "vae · VAE",
      "unconditional_model · MODEL"
    ],
    "controls": [
      "preset",
      "model",
      "clip",
      "clip 2",
      "vae",
      "weight_dtype",
      "clip_type",
      "clip_device",
      "channel",
      "channel name",
      "second model",
      "shift"
    ]
  },
  {
    "id": "NumberSlider",
    "name": "Number Slider",
    "nodeId": "Anythingwhatiwant_NumberSlider",
    "source": "nodes/number_slider.py",
    "factory": "create_number_slider",
    "inputs": [],
    "outputs": [
      "number · FLOAT / INT"
    ],
    "controls": [
      "Integer output",
      "Random each run",
      "Value",
      "Minimum",
      "Maximum",
      "Decimal precision",
      "UI step"
    ]
  },
  {
    "id": "PromptCardLibrary",
    "name": "Prompt Card Library",
    "nodeId": "Anythingwhatiwant_PromptCardLibrary",
    "source": "nodes/prompt_card_library.py",
    "factory": "create_prompt_card_library",
    "inputs": [],
    "outputs": [
      "text · STRING"
    ],
    "controls": [
      "Source board",
      "Prompt card",
      "Source revision"
    ]
  },
  {
    "id": "PromptCleanup",
    "name": "Prompt Cleanup",
    "nodeId": "Anythingwhatiwant_PromptCleanup",
    "source": "nodes/prompt_cleanup.py",
    "factory": "create_prompt_cleanup",
    "inputs": [
      "text · STRING"
    ],
    "outputs": [
      "cleaned_text · STRING"
    ],
    "controls": [
      ...TEXT_CLEANUP
    ]
  },
  {
    "id": "PromptGenerator",
    "name": "Prompt Generator",
    "nodeId": "Anythingwhatiwant_PromptGenerator",
    "source": "nodes/prompt_generator.py",
    "factory": "create_prompt_generator",
    "inputs": [
      "system_prompt · STRING",
      "user_prompt · STRING",
      "seed · INT"
    ],
    "outputs": [
      "prompt · STRING"
    ],
    "controls": [
      "Mode",
      "Text encoder",
      "CLIP type",
      "Device",
      "Maximum length",
      "Sampling",
      "Temperature",
      "Top K",
      "Top P",
      "Min P",
      "Repetition penalty",
      "Seed",
      "Presence penalty",
      "Thinking",
      "Use default template",
      "Remove inline reasoning",
      "Trim output",
      "Cleanup output",
      "Replacement rules",
      "Match case",
      "Whole words",
      "Prefer longest rules",
      "Newlines",
      "Normalize spaces",
      "Clean commas",
      "Remove invisible characters",
      "Unicode normalization",
      "Trim edges",
      "Provider",
      "Ollama model"
    ]
  },
  {
    "id": "PromptGeneratorFinalize",
    "name": "Prompt Generator Finalize",
    "nodeId": "Anythingwhatiwant_PromptGeneratorFinalize",
    "source": "nodes/prompt_generator.py",
    "factory": "create_prompt_generator_finalizer",
    "inputs": [
      "generated_text · STRING",
      "generated_reasoning · STRING"
    ],
    "outputs": [
      "prompt · STRING"
    ],
    "controls": [
      "User prompt",
      "Strip reasoning",
      "Trim output",
      "Cleanup output",
      "Replacement rules",
      "Match case",
      "Whole words",
      "Sort longest",
      "Newline mode",
      "Normalize spaces",
      "Clean commas",
      "Remove invisible",
      "Unicode form",
      "Trim edges",
      "Default system used",
      "Seed",
      "Seed source",
      "Parent unique id"
    ]
  },
  {
    "id": "PromptCombiner",
    "name": "Prompt Combiner",
    "nodeId": "Anythingwhatiwant_PromptCombiner",
    "source": "nodes/prompt_combiner.py",
    "factory": "create_prompt_combiner",
    "inputs": [
      "texts · STRING[]"
    ],
    "outputs": [
      "prompt · STRING"
    ],
    "controls": [
      "Separator",
      "Custom separator",
      "Skip empty inputs",
      ...TEXT_CLEANUP
    ]
  },
  {
    "id": "ImagePreview",
    "name": "Image Preview",
    "nodeId": "Anythingwhatiwant_ImagePreview",
    "source": "nodes/image_preview.py",
    "factory": "create_image_preview",
    "inputs": [
      "images · IMAGE"
    ],
    "outputs": [
      "image · IMAGE"
    ],
    "controls": [
      "All pictures",
      "Download the picture"
    ]
  },
  {
    "id": "ResolutionStudio",
    "name": "Resolution Studio",
    "nodeId": "Anythingwhatiwant_ResolutionStudio",
    "source": "nodes/resolution_studio.py",
    "factory": "create_resolution_studio",
    "inputs": [
      "image · IMAGE"
    ],
    "outputs": [
      "width · INT",
      "height · INT",
      "resized_image · IMAGE"
    ],
    "controls": [
      "Choose a preset",
      "Choose a ratio",
      "Swap width and height",
      "width",
      "height",
      "round to",
      "1×",
      "2×",
      "3×",
      "4×",
      "resize",
      "fit"
    ]
  },
  {
    "id": "SamplerStudio",
    "name": "Sampler Studio",
    "nodeId": "Anythingwhatiwant_SamplerStudio",
    "source": "nodes/sampler_studio.py",
    "factory": "create_sampler_studio",
    "inputs": [
      "model · MODEL",
      "positive · CONDITIONING",
      "negative · CONDITIONING",
      "latent_image · LATENT",
      "seed · INT",
      "unconditional_model · MODEL",
      "sigmas · SIGMAS"
    ],
    "outputs": [
      "latent · LATENT"
    ],
    "controls": [
      "preset",
      "seed",
      "steps",
      "cfg",
      "sampler_name",
      "scheduler",
      "denoise",
      "preview while sampling"
    ]
  },
  {
    "id": "ImageRefiner",
    "name": "Image Refiner",
    "nodeId": "Anythingwhatiwant_ImageRefiner",
    "source": "nodes/image_refiner.py",
    "factory": "create_image_refiner",
    "inputs": [
      "image · IMAGE",
      "model · MODEL",
      "positive · CONDITIONING",
      "negative · CONDITIONING",
      "vae · VAE",
      "seed · INT"
    ],
    "outputs": [
      "image · IMAGE",
      "mask · MASK"
    ],
    "controls": [
      "Targets",
      "Custom target",
      "Mode",
      "SAM3 checkpoint",
      "Detection threshold",
      "Mask refine iterations",
      "Maximum regions",
      "Steps",
      "CFG",
      "Sampler",
      "Scheduler",
      "Change amount",
      "Guide size",
      "Maximum size",
      "Crop padding",
      "Mask grow",
      "Feather",
      "Refinement model source",
      "Refinement checkpoint",
      "Refinement diffusion model",
      "Refinement weight dtype",
      "Sampling preview",
      "Sampling recipe",
      "Lotus-D model",
      "Lotus VAE",
      "Depth ControlNet",
      "Depth lock strength",
      "Depth lock start",
      "Depth lock end",
      "Polish strength",
      "Detail amount",
      "Structure lock"
    ]
  },
  {
    "id": "ModelBlendCells",
    "name": "Model Blend Cells",
    "nodeId": "Anythingwhatiwant_ModelBlendCells",
    "source": "nodes/model_blend_cells.py",
    "factory": "create_model_blend_cells",
    "inputs": [
      "model · MODEL",
      "model_2 · MODEL",
      "model_3 · MODEL",
      "positive · CONDITIONING",
      "negative · CONDITIONING",
      "vae · VAE",
      "latent_image · LATENT",
      "sampler_name · COMBO",
      "scheduler · COMBO"
    ],
    "outputs": [],
    "controls": [
      "Cells",
      "Run",
      "Seed",
      "Steps",
      "Cfg"
    ]
  },
  {
    "id": "ImageRefinerFinalize",
    "name": "Image Refiner Finalize",
    "nodeId": "Anythingwhatiwant_ImageRefinerFinalize",
    "source": "nodes/image_refiner.py",
    "factory": "create_image_refiner_finalizer",
    "inputs": [
      "image · IMAGE",
      "model · MODEL",
      "positive · CONDITIONING",
      "negative · CONDITIONING",
      "vae · VAE",
      "structure_guide · IMAGE",
      "control_net · CONTROL_NET",
      "detected_masks · MASK"
    ],
    "outputs": [
      "image · IMAGE",
      "mask · MASK"
    ],
    "controls": [
      "Seed",
      "Detail mode",
      "Targets json",
      "Refinement label",
      "Setup error",
      "Steps",
      "Cfg",
      "Sampler name",
      "Scheduler",
      "Denoise",
      "Enhance preview",
      "Guide size",
      "Max size",
      "Crop padding",
      "Mask grow",
      "Feather",
      "Max regions",
      "Sampling source",
      "Polish strength",
      "Control strength",
      "Control start",
      "Control end",
      "Refine strength",
      "Structure lock",
      "Depth guidance status",
      "Seed source"
    ]
  },
  {
    "id": "SeedMemory",
    "name": "Seed Memory",
    "nodeId": "Anythingwhatiwant_SeedMemory",
    "source": "nodes/seed_memory.py",
    "factory": "create_seed_memory",
    "inputs": [],
    "outputs": [
      "seed · INT"
    ],
    "controls": [
      "Fixed",
      "Random each run",
      "seed",
      "recent",
      "New seed"
    ]
  },
  {
    "id": "SystemPromptLibrary",
    "name": "System Prompt Library",
    "nodeId": "Anythingwhatiwant_SystemPromptLibrary",
    "source": "nodes/system_prompt_library.py",
    "factory": "create_system_prompt_library",
    "inputs": [],
    "outputs": [
      "system_prompt · STRING"
    ],
    "controls": [
      "System prompt",
      "Prompt snapshot",
      "Source revision"
    ]
  },
  {
    "id": "EmptyLatentStudio",
    "name": "Empty Latent Studio",
    "nodeId": "Anythingwhatiwant_EmptyLatentStudio",
    "source": "nodes/empty_latent_studio.py",
    "factory": "create_empty_latent_studio",
    "inputs": [
      "width · INT",
      "height · INT"
    ],
    "outputs": [
      "latent · LATENT"
    ],
    "controls": [
      "mode",
      "family",
      "width",
      "height",
      "batch size"
    ]
  },
  {
    "id": "LoRAStudio",
    "name": "LoRA Studio",
    "nodeId": "Anythingwhatiwant_LoRAStudio",
    "source": "nodes/lora_studio.py",
    "factory": "create_lora_studio",
    "inputs": [
      "model · MODEL",
      "clip · CLIP"
    ],
    "outputs": [
      "model · MODEL",
      "clip · CLIP",
      "lora_prompt · STRING"
    ],
    "controls": [
      "LoRA",
      "Weight",
      "clip",
      "trigger words"
    ]
  },
  {
    "id": "PromptEncoder",
    "name": "Prompt Encoder",
    "nodeId": "Anythingwhatiwant_PromptEncoder",
    "source": "nodes/prompt_encoder.py",
    "factory": "create_prompt_encoder",
    "inputs": [
      "clip · CLIP",
      "positive_in · STRING",
      "negative_in · STRING",
      "lora_prompt · STRING"
    ],
    "outputs": [
      "positive · CONDITIONING",
      "negative · CONDITIONING",
      "positive_text · STRING",
      "negative_text · STRING"
    ],
    "controls": [
      "positive",
      "negative",
      "zero out negative",
      "take a prompt from nodes",
      "add LoRA words"
    ]
  },
  {
    "id": "AnyValueToText",
    "name": "Any Value to Text",
    "nodeId": "Anythingwhatiwant_AnyValueToText",
    "source": "nodes/any_value_to_text.py",
    "factory": "create_any_value_to_text",
    "inputs": [
      "source · *"
    ],
    "outputs": [
      "text · STRING"
    ],
    "controls": [
      "Last value"
    ]
  },
  {
    "id": "MultilineText",
    "name": "Multiline Text",
    "nodeId": "Anythingwhatiwant_MultilineText",
    "source": "nodes/multiline_text.py",
    "factory": "create_multiline_text",
    "inputs": [
      "text_in · STRING"
    ],
    "outputs": [
      "text · STRING"
    ],
    "controls": [
      "Text"
    ]
  },
  {
    "id": "VAEDecodeStudio",
    "name": "VAE Decode Studio",
    "nodeId": "Anythingwhatiwant_VAEDecodeStudio",
    "source": "nodes/vae_decode_studio.py",
    "factory": "create_vae_decode_studio",
    "inputs": [
      "samples · LATENT",
      "vae · VAE"
    ],
    "outputs": [
      "image · IMAGE"
    ],
    "controls": [
      "decode",
      "tile_size",
      "overlap",
      "temporal_size",
      "temporal_overlap"
    ]
  },
  {
    "id": "UpscaleStudio",
    "name": "Upscale Studio",
    "nodeId": "Anythingwhatiwant_UpscaleStudio",
    "source": "nodes/upscale_studio.py",
    "factory": "create_upscale_studio",
    "inputs": [
      "image · IMAGE",
      "seed · INT",
      "video · VIDEO"
    ],
    "outputs": [
      "image · IMAGE",
      "video · VIDEO"
    ],
    "controls": [
      "SeedVR2",
      "RTX",
      "model",
      "vae",
      "2×",
      "4×",
      "Custom",
      "longest edge",
      "steps",
      "cfg",
      "sampler",
      "scheduler",
      "color correction",
      "vae tile size",
      "tile overlap",
      "seed",
      "frames at once",
      "quality",
      "strength"
    ]
  }
];

SCHEMAS.push({id:'RTXVideoUpscale',name:'RTX Video Upscale',nodeId:'Anythingwhatiwant_RTXVideoUpscale',
  source:'nodes/rtx_video_upscale.py',factory:'create_rtx_video_upscale',inputs:['video · VIDEO'],outputs:['video · VIDEO'],
  controls:['Width','Height','Quality','Strength']});

const bilingual = (en, ko) => ({en, ko});
const detail = (group, summary, steps, notes, related=[]) => ({group, summary, steps, notes, related});
const CONTENT = {
  RTXVideoUpscale: detail('core',
    bilingual('Upscale longer file-backed SDR videos using installed NVIDIA RTX VSR without materializing the entire clip.', '설치된 NVIDIA RTX VSR로 긴 SDR 영상을 프레임별로 처리하며 전체 영상을 메모리에 올리지 않습니다.'),
    bilingual(['Connect Load Video and set the final canvas width and height.', 'Choose ULTRA or HIGHBITRATE_ULTRA and the enhancement strength.', 'Send the VIDEO output to Save Video; AWIW attaches existing audio during final assembly.'], ['Load Video를 연결하고 최종 캔버스의 가로·세로 크기를 정합니다.', 'ULTRA 또는 HIGHBITRATE_ULTRA와 강도를 고릅니다.', 'VIDEO 출력을 Save Video로 전달합니다. AWIW에서는 최종 조립 시 기존 오디오를 다시 붙입니다.']),
    bilingual(['Fits without cropping; black padding preserves the source aspect ratio. A small resample corrects the SDK’s 8px grid.', 'Requires an installed NVIDIA VFX runtime and the selected ComfyUI CUDA device; no automatic downloads.', 'Returns a silent H.264 VIDEO. Apply and save trims, crops and rotation before this node.'], ['원본 비율을 유지하며 맞추고 남는 공간은 검은 여백으로 채웁니다. SDK의 8픽셀 격자는 작은 리샘플로 보정합니다.', '설치된 NVIDIA VFX 런타임과 선택한 ComfyUI의 CUDA 장치가 필요하며 자동 다운로드는 하지 않습니다.', '소리 없는 H.264 VIDEO를 반환합니다. 구간 자르기·크롭·회전은 먼저 적용해 저장합니다.']),
    ['UpscaleStudio','GenerationArchive']),
  ModelStudio: detail('core',
    bilingual('Load a checkpoint or a diffusion model together with the text encoders and VAE it needs.', '체크포인트 또는 디퓨전 모델과 그 모델에 맞는 텍스트 인코더·VAE를 함께 불러옵니다.'),
    bilingual(['Choose a preset. The model files, LoRAs and sampling values of the nodes after it are set together.', 'Change any value; the arrow goes back to the preset.', 'Press New, choose a model and its values, then name and save your own preset.'], ['프리셋을 고릅니다. 모델 파일과 뒤에 놓인 노드의 LoRA·샘플링 값이 함께 정해집니다.', '값을 바꿔도 됩니다. 화살표를 누르면 프리셋 값으로 돌아갑니다.', 'New를 누르고 모델과 값을 고른 뒤 이름을 지어 내 프리셋으로 저장합니다.']),
    bilingual(['Presets are shared with the AWIW app: what you save or delete here changes there too. They do not download models.', 'The fourth output is the second model, which Ideogram 4 needs. Sampler Studio takes it by itself.', 'shift is that of the model family. A preset sets it, but it is not kept with your own.'], ['프리셋은 AWIW 앱과 함께 씁니다. 여기서 저장하거나 지우면 앱에도 반영됩니다. 모델을 내려받지는 않습니다.', '네 번째 출력은 Ideogram 4에 필요한 두 번째 모델입니다. Sampler Studio가 저절로 받아 씁니다.', 'shift는 모델 계열의 값입니다. 프리셋을 고르면 정해지고, 직접 저장한 프리셋에는 담기지 않습니다.']),
    ['LoRAStudio','PromptEncoder','SamplerStudio','VAEDecodeStudio']),
  LoRAStudio: detail('core',
    bilingual('Use several LoRAs in order, each with its weight and trigger words.', '여러 LoRA를 순서대로 쓰고 강도와 트리거 단어를 정합니다.'),
    bilingual(['Press Add LoRA; the ones made for the chosen model come first. Drag the number to change its weight.', 'Press a LoRA name to choose its trigger words, set the clip weight, or change its place.', 'Use the resulting model and CLIP; send lora_prompt to Prompt Encoder when wanted.'], ['Add LoRA를 누르면 지금 모델에 맞는 LoRA가 먼저 나옵니다. 강도는 숫자를 좌우로 끌어 바꿉니다.', 'LoRA 이름을 누르면 트리거 단어·clip 강도·순서를 정할 수 있습니다.', '적용된 model·clip을 사용하고 필요하면 lora_prompt를 Prompt Encoder에 전달합니다.']),
    bilingual(['An empty stack passes the input model and CLIP through unchanged.', 'Choosing a preset on Model Studio replaces the LoRAs here.', 'A wire always comes first. With several models, right-click the node to choose one.'], ['빈 스택은 입력 model·clip을 그대로 통과시킵니다.', 'Model Studio에서 프리셋을 고르면 여기의 LoRA도 바뀝니다.', '직접 연결한 선이 언제나 우선합니다. 모델이 여럿이면 노드를 우클릭해 고릅니다.']),
    ['ModelStudio','PromptEncoder','SamplerStudio']),
  EmptyLatentStudio: detail('core',
    bilingual('Create an empty image latent with width, height and batch controls.', '가로·세로 해상도와 배치 크기를 지정해 이미지 생성용 빈 latent를 만듭니다.'),
    bilingual(['Set width, height and batch size. With Resolution Studio in the workflow the size comes from there.', 'Keep Sampler Auto for compatible core samplers.', 'Send latent to Sampler Studio.'], ['가로·세로와 배치 수를 정합니다. 워크플로에 Resolution Studio가 있으면 크기는 그쪽에서 가져옵니다.', '호환되는 코어 샘플러에서는 Sampler Auto를 사용합니다.', 'latent를 Sampler Studio로 전달합니다.']),
    bilingual(['In Auto mode the core sampler adapts the latent to the actual model; this node does not detect that model itself.', 'This node is for image latents, not video, audio, layered Qwen or multi-latent architectures.'], ['Auto에서는 코어 샘플러가 실제 모델에 맞춰 latent 형식을 조정합니다. 이 노드가 직접 모델을 감지하는 것은 아닙니다.', '이미지 latent용이며 영상·오디오·layered Qwen·다중 latent 구조용은 아닙니다.']),
    ['ResolutionStudio','SamplerStudio']),
  PromptEncoder: detail('core',
    bilingual('Encode positive and negative text into conditioning with the selected CLIP.', '선택한 CLIP으로 긍정·부정 프롬프트를 conditioning으로 인코딩합니다.'),
    bilingual(['Write text locally or select an upstream prompt source.', 'Choose the negative mode and whether LoRA prompt text is included.', 'Send positive and negative conditioning to the sampler.'], ['노드 안에서 입력하거나 상류 프롬프트 소스를 선택합니다.', '부정 프롬프트 모드와 LoRA 프롬프트 포함 여부를 정합니다.', 'positive·negative conditioning을 샘플러로 전달합니다.']),
    bilingual(['Text override connections take priority. Turn off “take a prompt from nodes” to keep the local positive text.', 'Turning off “add LoRA words” changes text only; LoRA model and CLIP weights still apply.'], ['텍스트 override 연결이 우선합니다. 노드에 적은 긍정 프롬프트를 쓰려면 take a prompt from nodes를 끕니다.', 'add LoRA words를 꺼도 LoRA의 모델·CLIP 가중치 적용은 유지됩니다.']),
    ['LoRAStudio','MultilineText','PromptGenerator','SamplerStudio']),
  SamplerStudio: detail('core',
    bilingual('Generate a latent with the values written on the node.', '노드에 적힌 값으로 샘플링해 latent를 생성합니다.'),
    bilingual(['Provide the model, conditioning and an empty latent. The input names show where each comes from.', 'Choose the preset on Model Studio, or here when another loader is used; change any value.', 'Set a seed or use Seed Memory. Press last seed to use it again.'], ['모델·conditioning·빈 latent를 준비합니다. 입력 이름 옆에 어디서 오는지 표시됩니다.', '프리셋은 Model Studio에서 고릅니다. 다른 로더를 쓰면 이 노드에서 고릅니다. 값은 바꿀 수 있습니다.', '시드를 지정하거나 Seed Memory를 사용합니다. last seed를 누르면 그 시드를 다시 씁니다.']),
    bilingual(['Latent preview is temporary sampling feedback, not a saved image.', 'The schedulers flux2 and ideogram4 follow the official workflows of FLUX.2 and Ideogram 4 and take the size from the latent. ideogram4 runs its last 30% at CFG 3 and does not use the negative text.', 'Ideogram 4 expects its prompt as JSON. A plain sentence often comes back as a grey picture saying Image blocked by safety filter. Ideogram 4.6 takes plain sentences.', 'Connect sigmas to use the steps of any other scheduler node.', 'A wire always comes first. With several models, right-click the node to choose one.'], ['latent 미리보기는 샘플링 중 임시 표시이며 저장 이미지가 아닙니다.', '스케줄러 flux2와 ideogram4는 FLUX.2와 Ideogram 4의 공식 워크플로 방식이며 크기는 latent에서 읽습니다. ideogram4는 마지막 30%를 CFG 3으로 만들고 네거티브 글을 쓰지 않습니다.', 'Ideogram 4는 JSON으로 쓴 프롬프트에 맞춰져 있습니다. 보통 문장은 Image blocked by safety filter라는 회색 그림으로 나올 때가 많습니다. Ideogram 4.6은 보통 문장도 됩니다.', '다른 스케줄러 노드의 스텝을 쓰려면 sigmas에 연결합니다.', '직접 연결한 선이 언제나 우선합니다. 모델이 여럿이면 노드를 우클릭해 고릅니다.']),
    ['EmptyLatentStudio','SeedMemory','VAEDecodeStudio']),
  VAEDecodeStudio: detail('core',
    bilingual('Decode a sampled latent into an image using a compatible VAE.', '샘플링된 latent를 호환되는 VAE로 디코딩해 이미지로 바꿉니다.'),
    bilingual(['Provide samples and the VAE for the generation model.', 'Use Auto for ComfyUI memory-managed decoding or Tiled for explicit tiled decoding.', 'Send image to preview, refinement, upscaling or saving.'], ['samples와 생성 모델에 맞는 VAE를 준비합니다.', 'ComfyUI 메모리 관리 디코딩은 Auto, 직접 타일 디코딩은 Tiled를 선택합니다.', 'image를 미리보기·보정·업스케일·저장으로 전달합니다.']),
    bilingual(['Tile size and overlap affect tiled decoding. Temporal controls apply to video VAEs only.'], ['타일 크기·겹침은 타일 디코딩에 사용하며 시간축 설정은 영상 VAE에서만 사용합니다.']),
    ['SamplerStudio','ImagePreview','ImageRefiner','GenerationArchive']),
  ImagePreview: detail('core',
    bilingual('Inspect an image in a resizable preview and pass the original image through.', '크기 조절 가능한 미리보기에서 이미지를 확인하고 원본을 그대로 전달합니다.'),
    bilingual(['Use Auto for the unambiguous VAE Decode output or choose an exact IMAGE source.', 'Run the workflow and inspect the image and available generation information.', 'Resize the node to give the preview more room.'], ['Auto로 명확한 VAE Decode 출력을 사용하거나 원하는 IMAGE 소스를 지정합니다.', '워크플로를 실행하고 이미지와 확인 가능한 생성 정보를 봅니다.', '노드 크기를 조절해 미리보기 공간을 넓힙니다.']),
    bilingual(['Preview uses ComfyUI temporary storage. Use Generation Archive to save a final file.', 'It does not pause the workflow; stop execution yourself if the first result is not suitable.'], ['미리보기는 ComfyUI 임시 저장소를 사용합니다. 최종 파일은 Generation Archive로 저장합니다.', '워크플로를 일시 정지하지 않습니다. 첫 결과가 마음에 들지 않으면 직접 실행을 중단합니다.']),
    ['VAEDecodeStudio','GenerationArchive']),
  GenerationArchive: detail('core',
    bilingual('Save images as PNG, JPEG or WebP with generation metadata and optional embedded workflow.', '이미지를 PNG·JPEG·WebP로 저장하고 생성 정보와 선택적인 워크플로를 함께 기록합니다.'),
    bilingual(['Choose the final IMAGE source and, if needed, the primary sampler.', 'Set the filename prefix, format, compression or quality and embedding options.', 'Run, then open or download the saved original from the node.'], ['최종 IMAGE 소스를 고르고 필요한 경우 대표 샘플러를 선택합니다.', '파일명 접두어·형식·압축 또는 품질·메타데이터 포함 옵션을 정합니다.', '실행 후 노드에서 저장된 원본을 열거나 다운로드합니다.']),
    bilingual(['Uses ComfyUI’s configured output directory and avoids overwriting an existing filename.', 'PNG and WebP support standard ComfyUI workflow restoration. JPEG workflow tags have compatibility and EXIF size limits.', 'Missing generation facts are reported rather than guessed.'], ['ComfyUI에 지정된 출력 폴더를 사용하고 기존 파일명을 덮어쓰지 않습니다.', 'PNG·WebP는 일반적인 ComfyUI 워크플로 복원을 지원합니다. JPEG는 호환성과 EXIF 크기 제한이 있습니다.', '확인할 수 없는 생성 정보는 추측하지 않고 미확정으로 표시합니다.']),
    ['ImagePreview','ImageRefiner','UpscaleStudio']),
  ImageRefiner: detail('core',
    bilingual('Polish image detail, refine with img2img, or repair detected objects.', '이미지 디테일을 다듬거나 img2img로 보정하고 검출한 특정 대상을 수정합니다.'),
    bilingual(['Choose Polish, Refine or Object Fix for the intended result.', 'For generative modes, provide a compatible model, conditioning and VAE.', 'Adjust strength and targets, then review the resulting image and mask.'], ['목적에 맞게 Polish·Refine·Object Fix를 고릅니다.', '생성형 모드에는 호환되는 모델·conditioning·VAE를 준비합니다.', '강도와 대상을 조절한 뒤 출력 이미지와 마스크를 확인합니다.']),
    bilingual(['Polish does not run diffusion and cannot invent semantic detail.', 'Object Fix requires the supported SAM3 checkpoint. Optional depth guidance also needs compatible assets.', 'Refine creates new detail; exact preservation of every texture is not guaranteed.'], ['Polish는 확산 생성을 하지 않으며 원본에 없는 의미적 디테일을 만들지 않습니다.', 'Object Fix에는 지원되는 SAM3 체크포인트가 필요합니다. 선택적 깊이 가이드도 호환 자산이 필요합니다.', 'Refine은 새로운 디테일을 생성하므로 모든 질감이 원본과 같음을 보장하지 않습니다.']),
    ['VAEDecodeStudio','UpscaleStudio','GenerationArchive']),
  UpscaleStudio: detail('core',
    bilingual('Enlarge images or videos with native SeedVR2 or optional official NVIDIA RTX VSR.', '내장 SeedVR2 또는 선택형 공식 NVIDIA RTX VSR로 이미지나 영상을 확대합니다.'),
    bilingual(['Connect an image or a VIDEO source and select an installed SeedVR2 model/VAE.', 'Select 2×, 4× or a custom scale and set the maximum edge.', 'Use IMAGE output for images or VIDEO output for video, then connect the matching save node.'], ['이미지 또는 VIDEO 출처 중 하나를 연결하고 설치된 SeedVR2 모델·VAE를 선택합니다.', '2배·4배·사용자 배율과 최대 긴 변 크기를 설정합니다.', '이미지는 IMAGE, 영상은 VIDEO 출력을 사용하고 각각의 저장 노드에 연결합니다.']),
    bilingual(['No model, extension or SDK is downloaded automatically. Engine defaults to SeedVR2; RTX VSR needs its separately installed official extension.', 'Image batches are processed independently. A VIDEO input processes neighboring frames together and keeps the source frame rate and audio.', 'Frames at once 0 keeps the whole clip together (default). Optional 5, 9, 13, … chunks reduce sampling memory. For the video starting recipe, select VAE tiles 512, overlap 128 and color correction none; existing image settings are kept.', 'VAE tile size 0 uses native automatic memory handling; 64 or more preserves manual tiles. Overlap applies only to manual tiles.', 'Longest edge can reduce the requested scale while preserving aspect ratio; 0 disables the cap. SeedVR2 crops the final dimensions to even pixels.', 'Resolution Studio’s ordinary resize does not perform this AI restoration.'], ['모델·확장·SDK를 자동으로 다운로드하지 않습니다. 기본 엔진은 SeedVR2이며 RTX VSR은 별도로 설치된 공식 확장이 필요합니다.', '이미지 배치는 각각 독립적으로 처리합니다. VIDEO 입력은 인접 프레임을 함께 처리하며 원본 프레임 속도와 오디오를 유지합니다.', 'frames at once 0은 전체 영상 처리 기본값입니다. 필요할 때만 5·9·13 등의 수동 구간을 선택합니다. 영상 기준 설정은 VAE 타일 512·Overlap 128·색상 보정 none이며 기존 이미지 설정은 유지합니다.', 'VAE 타일 크기 0은 내장 자동 메모리 처리를 사용합니다. 64 이상은 수동 타일이며 Overlap은 이때만 적용됩니다.', '최대 긴 변 제한을 넘으면 비율을 유지하며 실제 배율을 줄입니다. 0은 제한을 끕니다. 최종 크기는 SeedVR2가 짝수 픽셀로 자릅니다.', 'Resolution Studio의 일반 리사이즈와 달리 AI 복원을 수행합니다.']),
    ['ImageRefiner','SeedMemory','GenerationArchive']),
  SeedMemory: detail('utility',
    bilingual('Reuse a fixed seed, generate a new seed per run, and recall recent accepted seeds.', '고정 시드·실행마다 새 시드·최근 사용 시드 재사용을 한곳에서 다룹니다.'),
    bilingual(['Choose Fixed or Random each run.', 'Connect seed or let compatible AWIW nodes use the unique Seed Memory source.', 'Open the recent seeds and choose one to fix it, or press New seed for a fresh one.'], ['Fixed 또는 Random each run을 고릅니다.', 'seed를 연결하거나 호환 AWIW 노드에서 유일한 Seed Memory를 자동 사용합니다.', 'recent에서 최근 시드를 고르면 그 시드로 고정됩니다. New seed를 누르면 새 시드로 고정됩니다.']),
    bilingual(['The five most recent accepted seeds are stored with this node’s workflow state.', 'Embedded image workflows keep the actual run seed in Fixed mode while the live node can remain random.'], ['최근 접수된 시드 다섯 개가 이 노드의 워크플로 상태에 보관됩니다.', '라이브 노드가 랜덤이어도 이미지에 포함된 워크플로에는 실제 실행 시드와 Fixed 상태를 기록합니다.']),
    ['SamplerStudio','PromptGenerator','UpscaleStudio']),
  ResolutionStudio: detail('utility',
    bilingual('Choose or create resolution presets and optionally resize an input image.', '해상도 프리셋을 선택·제작하고 입력 이미지를 선택적으로 리사이즈합니다.'),
    bilingual(['Choose a kept size, type the width and height, or drag the paper into shape.', 'Press the ratio on the paper to choose another, the arrows to swap the sides, and 2×–4× for a larger output.', 'Connect width/height to a latent node; optionally connect an image to resize it.'], ['저장해 둔 크기를 고르거나, 가로·세로를 직접 적거나, 종이 그림을 끌어 모양을 잡습니다.', '종이 위의 비율을 누르면 다른 비율을 고를 수 있고, 화살표는 가로·세로를 바꾸며, 2×~4×는 출력 크기를 키웁니다.', 'width·height를 latent 노드에 연결하고 리사이즈할 이미지가 있으면 image도 연결합니다.']),
    bilingual(['Resizing uses ordinary interpolation, not AI upscaling.', 'Downscale only rejects a target that would enlarge either axis.'], ['일반 보간 리사이즈이며 AI 업스케일이 아닙니다.', 'Downscale only에서는 어느 한 축이라도 확대해야 하는 목표 크기를 거부합니다.']),
    ['EmptyLatentStudio','UpscaleStudio']),
  NumberSlider: detail('utility',
    bilingual('Supply a fixed or random FLOAT/INT value from a configurable range.', '설정한 범위에서 고정값 또는 랜덤 FLOAT·INT 값을 출력합니다.'),
    bilingual(['Choose FLOAT or INT and set the range.', 'Set a fixed value or enable Random.', 'Connect number to a compatible input.'], ['FLOAT·INT 유형과 범위를 정합니다.', '고정값을 입력하거나 Random을 켭니다.', 'number를 호환되는 입력에 연결합니다.']),
    bilingual(['Step affects manual adjustment, not random sampling spacing.', 'Random is not seed-driven; use Seed Memory when you need a reusable generation seed.'], ['Step은 수동 조절 간격이며 랜덤 표본 간격이 아닙니다.', '랜덤값은 시드 기반이 아닙니다. 재사용할 생성 시드가 필요하면 Seed Memory를 사용합니다.']),
    ['SeedMemory','AnyValueToText']),
  AnyValueToText: detail('utility',
    bilingual('Inspect a connected value as readable text and keep the last displayed result.', '연결된 값을 읽기 쉬운 텍스트로 확인하고 마지막 표시 결과를 유지합니다.'),
    bilingual(['Connect any value to source.', 'Run to inspect text, structured values or a tensor summary.', 'Use text elsewhere or copy the displayed result.'], ['source에 확인할 값을 연결합니다.', '실행해 문자열·구조화된 값·텐서 요약을 확인합니다.', 'text 출력을 사용하거나 표시된 결과를 복사합니다.']),
    bilingual(['Large tensors are summarized rather than expanded into every element.', 'With no source it keeps the last value. Serialization limits are reported when exceeded.'], ['큰 텐서는 모든 원소를 펼치지 않고 요약합니다.', '입력이 없으면 마지막 값을 유지합니다. 직렬화 한도를 넘으면 생략 사실을 표시합니다.']),
    ['NumberSlider','MultilineText']),
  MultilineText: detail('prompt',
    bilingual('Write and reuse multiline text as a prompt source.', '여러 줄 텍스트를 작성하고 프롬프트 소스로 재사용합니다.'),
    bilingual(['Write or paste text in the editor.', 'Connect text to a prompt processor or use the compatible wireless source selection.', 'Use an optional text_in connection when another node should supply the text.'], ['편집기에 텍스트를 쓰거나 붙여넣습니다.', 'text를 프롬프트 처리 노드로 연결하거나 호환되는 무선 소스로 사용합니다.', '다른 노드의 텍스트를 우선하려면 text_in을 연결합니다.']),
    bilingual(['An external text_in locks local editing but preserves the original local text for later.', 'AWIW’s Send prompt can target this node or Prompt Encoder; sending does not queue image generation.'], ['text_in 연결 중에는 편집이 잠기지만 기존 로컬 원문을 보존합니다.', 'AWIW의 프롬프트 보내기는 이 노드나 Prompt Encoder를 대상으로 하며 이미지 실행은 하지 않습니다.']),
    ['PromptGenerator','PromptEncoder','PromptCombiner']),
  PromptCleanup: detail('prompt',
    bilingual('Clean separators, spacing and Unicode, and apply explicit text replacement rules.', '구분자·공백·유니코드를 정리하고 직접 작성한 문자열 치환 규칙을 적용합니다.'),
    bilingual(['Connect the source text.', 'Choose newline handling and cleanup options.', 'Add find => replace rules when needed and use cleaned_text.'], ['원본 text를 연결합니다.', '줄바꿈 처리와 정리 옵션을 고릅니다.', '필요하면 찾을 값 => 바꿀 값 규칙을 넣고 cleaned_text를 사용합니다.']),
    bilingual(['This is deterministic text cleanup, not AI rewriting or translation.', 'Replacement rules do not repeatedly transform their own output in the same run.'], ['AI 재작성·번역이 아닌 규칙 기반 텍스트 정리입니다.', '같은 실행에서 치환 결과에 다른 규칙을 연쇄 적용하지 않습니다.']),
    ['MultilineText','PromptCombiner','PromptEncoder']),
  PromptCombiner: detail('prompt',
    bilingual('Join multiple text inputs in numbered order and optionally clean the combined prompt.', '여러 텍스트 입력을 번호순으로 합치고 완성된 프롬프트를 정리합니다.'),
    bilingual(['Connect text_1, text_2 and additional growing text sockets.', 'Choose a separator and whether empty inputs are skipped.', 'Adjust the shared cleanup rules and use prompt.'], ['text_1·text_2와 자동으로 늘어나는 텍스트 소켓에 연결합니다.', '구분자와 빈 입력 건너뛰기 여부를 고릅니다.', '공통 정리 규칙을 조절하고 prompt를 사용합니다.']),
    bilingual(['Inputs are ordered numerically: text_2 precedes text_10.', 'To keep newline separators, also set newline cleanup to keep.'], ['번호순으로 합치므로 text_2가 text_10보다 먼저입니다.', '줄바꿈 구분자를 유지하려면 정리 설정의 Newlines도 keep으로 둡니다.']),
    ['MultilineText','PromptCardLibrary','PromptCleanup','PromptEncoder']),
  PromptGenerator: detail('prompt',
    bilingual('Generate a prompt using ComfyUI text generation or local Ollama, or pass text through in Direct mode.', 'ComfyUI 텍스트 생성·로컬 Ollama로 프롬프트를 만들거나 Direct 모드로 원문을 전달합니다.'),
    bilingual(['Provide user text and optionally a system prompt.', 'Choose Generate with an installed compatible model, or Direct.', 'Set generation and optional final cleanup controls, then use prompt.'], ['사용자 텍스트와 필요한 경우 시스템 프롬프트를 준비합니다.', '설치된 호환 모델의 Generate 또는 Direct를 고릅니다.', '생성 설정과 선택적 최종 정리를 정하고 prompt를 사용합니다.']),
    bilingual(['Ollama is optional; the built-in provider uses ComfyUI’s text encoder and Generate Text support.', 'Direct skips model loading; final cleanup only applies if explicitly enabled.', 'This node is separate from AWIW Prompt’s local AI service.'], ['Ollama는 선택 사항입니다. 기본 제공자는 ComfyUI의 텍스트 인코더·Generate Text 지원을 사용합니다.', 'Direct는 모델을 불러오지 않으며 최종 정리를 켠 경우에만 원문을 정리합니다.', 'AWIW Prompt의 로컬 AI 서비스와는 별도 기능입니다.']),
    ['SystemPromptLibrary','MultilineText','PromptCleanup','PromptEncoder']),
  SystemPromptLibrary: detail('prompt',
    bilingual('Save named system prompts and output the selected saved content.', '시스템 프롬프트에 이름을 붙여 보관하고 선택한 저장 내용을 출력합니다.'),
    bilingual(['Open Configure to write and save a named prompt.', 'Select a saved item and connect system_prompt to a generator.', 'Refresh deliberately when you want to load externally changed content.'], ['Configure에서 이름과 프롬프트를 작성해 저장합니다.', '저장 항목을 선택하고 system_prompt를 생성기에 연결합니다.', '외부에서 수정한 내용을 가져올 때 Refresh를 누릅니다.']),
    bilingual(['Unsaved edits do not replace the last saved output.', 'Modern workflows store the selected content as a snapshot, so later file edits do not silently change that workflow.'], ['저장하지 않은 수정은 마지막 저장 출력에 반영되지 않습니다.', '현재 워크플로 형식은 선택 내용을 스냅샷으로 저장하므로 이후 파일 수정이 기존 워크플로를 몰래 바꾸지 않습니다.']),
    ['PromptGenerator']),
  PromptCardLibrary: detail('prompt',
    bilingual('Organize reusable text cards in local boards and output one explicitly selected card.', '재사용할 텍스트 카드를 로컬 보드에 정리하고 선택한 카드 하나를 출력합니다.'),
    bilingual(['Create or choose a board, then write and save a card.', 'Use the Use action to make a reviewed card the active output.', 'Connect text to a combiner, generator or encoder.'], ['보드를 만들거나 선택하고 카드를 작성해 저장합니다.', '내용을 확인한 카드에서 Use를 눌러 출력 대상으로 지정합니다.', 'text를 조합기·생성기·인코더에 연결합니다.']),
    bilingual(['Browsing a card is separate from choosing it for output.', 'The full private board library is not embedded in a workflow. Missing or changed references require a new reviewed selection.'], ['카드를 살펴보는 동작과 출력 선택은 별개입니다.', '워크플로에는 개인 보드 전체를 포함하지 않습니다. 참조 카드가 없어지거나 바뀌면 다시 확인해 선택해야 합니다.']),
    ['PromptCombiner','PromptGenerator','PromptEncoder']),
  PromptGeneratorFinalize: detail('internal',
    bilingual('Internal finalization stage created by Prompt Generator’s expanded execution graph.', 'Prompt Generator가 실행 그래프를 확장할 때 사용하는 내부 마무리 단계입니다.'),
    bilingual(['Use the public Prompt Generator node; it creates this stage when required.', 'Set cleanup and reasoning-removal options on the public node.'], ['공개 Prompt Generator 노드를 사용하면 필요한 경우 이 단계가 자동으로 만들어집니다.', '정리·추론 내용 제거 옵션은 공개 노드에서 설정합니다.']),
    bilingual(['This is an internal node, not an extra prompt-generation tool to add manually.'], ['직접 추가하는 별도 프롬프트 생성기가 아닌 내부 노드입니다.']),
    ['PromptGenerator']),
  ModelBlendCells: detail('internal',
    bilingual('Draws the small pictures AWIW’s Create screen shows while two or three models are being mixed.', 'AWIW 만들기 화면에서 모델 두셋을 섞을 때 비율마다 보여 주는 작은 그림을 그립니다.'),
    bilingual(['Mix models in Create › Image; the app sends this node by itself.'], ['만들기 › 이미지에서 모델을 섞으면 앱이 이 노드를 알아서 보냅니다.']),
    bilingual(['This internal node writes no model file; its small pictures go to ComfyUI’s temporary folder.'], ['모델 파일을 만들지 않는 내부 노드이며, 작은 그림은 ComfyUI의 임시 폴더에 놓입니다.']),
    ['ModelStudio']),
  ImageRefinerFinalize: detail('internal',
    bilingual('Internal stage that finishes the Image Refiner operation and returns its image and mask.', 'Image Refiner 처리를 마무리하고 이미지·마스크를 반환하는 내부 단계입니다.'),
    bilingual(['Use the public Image Refiner node to choose a mode and settings.', 'Its expanded graph supplies the inputs for this stage automatically.'], ['공개 Image Refiner에서 모드와 설정을 선택합니다.', '확장된 실행 그래프가 이 단계의 입력을 자동으로 준비합니다.']),
    bilingual(['This internal node is not a separate refiner preset or a required manual workflow step.'], ['별도 리파이너 프리셋이나 수동으로 추가해야 하는 단계가 아닌 내부 노드입니다.']),
    ['ImageRefiner']),
};

export const NODE_GUIDE = Object.freeze([
  ...SCHEMAS.map(schema => Object.freeze({...schema, ...CONTENT[schema.id]})),
  Object.freeze({
    id:'NodePocket', name:'Node Pocket', group:'utility', kind:'frontend-tool',
    source:'web/NodePocket/node_pocket.js', nodeId:null, inputs:[], outputs:[],
    controls:['Pocket selected nodes','Unfold Node Pocket','Rename Node Pocket','Copy Node Pocket','Cycle pocket accent','Unfold all pockets'],
    summary:bilingual('Fold selected nodes into a compact pocket to organize the canvas without changing their execution graph.', '선택한 노드를 작은 포켓으로 접어 실행 그래프를 바꾸지 않고 캔버스를 정리합니다.'),
    steps:bilingual(['Select two or more eligible nodes and choose Pocket selected nodes.', 'Move or rename the pocket; double-click or choose Unfold to restore the relative layout.', 'Use Unfold all pockets from the canvas menu when needed.'], ['접을 노드를 두 개 이상 선택하고 Pocket selected nodes를 누릅니다.', '포켓을 이동·이름 변경하고 더블 클릭이나 Unfold로 상대 배치를 복원합니다.', '필요하면 캔버스 메뉴의 Unfold all pockets로 모두 펼칩니다.']),
    notes:bilingual(['Node Pocket is a frontend canvas tool, not a Python computation node; it does not appear in the native node inventory.', 'The original nodes and links remain intact. Saved workflows use the unfolded layout.', 'Pinned nodes, groups and reroutes must be excluded from the selection.'], ['Node Pocket은 파이썬 계산 노드가 아닌 프런트엔드 캔버스 도구이므로 네이티브 노드 목록에 나오지 않습니다.', '원래 노드와 연결을 유지하며 워크플로에는 펼친 배치를 저장합니다.', '고정 노드·그룹·리라우트는 선택에서 제외해야 합니다.']),
    related:['ModelStudio','PromptEncoder','SamplerStudio'],
  }),
]);
