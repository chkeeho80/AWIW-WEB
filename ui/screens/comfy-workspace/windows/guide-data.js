// Port names and controls are a static snapshot of the bundled native V3 schemas.
// Tests compare this inventory with the same bundle; no ComfyUI process is imported.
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
      "add LoRA words"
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
    "name": "Upscale Image",
    "nodeId": "Anythingwhatiwant_UpscaleStudio",
    "source": "nodes/upscale_studio.py",
    "factory": "create_upscale_studio",
    "inputs": [
      "image · IMAGE",
      "seed · INT"
    ],
    "outputs": [
      "image · IMAGE"
    ],
    "controls": [
      "SeedVR2",
      "Model",
      "RTX",
      "2×",
      "4×",
      "Custom",
      "model",
      "vae",
      "longest edge",
      "steps",
      "cfg",
      "sampler",
      "scheduler",
      "color correction",
      "vae tile size",
      "tile overlap",
      "seed",
      "quality",
      "strength"
    ]
  },
  {
    "id": "VideoUpscale",
    "name": "Upscale Video",
    "nodeId": "Anythingwhatiwant_RTXVideoUpscale",
    "source": "nodes/video_upscale.py",
    "factory": "create_video_upscale",
    "inputs": [
      "video · VIDEO"
    ],
    "outputs": [
      "video · VIDEO"
    ],
    "controls": [
      "RelayVSR",
      "RTX",
      "SeedVR2",
      "2×",
      "4K",
      "4×",
      "Custom",
      "detail",
      "quality",
      "strength",
      "width",
      "height",
      "model",
      "vae",
      "color correction",
      "vae tile size",
      "frames at once",
      "seed"
    ]
  }
];

const bilingual = (en, ko) => ({en, ko});
const detail = (group, summary, steps, notes, related=[]) => ({group, summary, steps, notes, related});
const CONTENT = {
  VideoUpscale: detail('core',
    bilingual('Enlarge a video to 2×, 4K or 4× with its sound and frame rate as they are.', '영상을 2배·4K·4배로 키웁니다. 소리와 프레임 속도는 그대로입니다.'),
    bilingual(['Connect Load Video, or the video of another node.', 'Choose how to enlarge: RelayVSR draws the sharpest detail, RTX is the fastest, SeedVR2 doubles the size only.', 'Choose 2×, 4K or 4× and connect the video output to Save Video.'], ['Load Video나 다른 노드의 영상을 연결합니다.', '방식을 고릅니다. RelayVSR은 세부가 가장 선명하고, RTX는 가장 빠르며, SeedVR2는 두 배까지만 키웁니다.', '2×·4K·4× 중 하나를 고르고 video 출력을 Save Video에 연결합니다.']),
    bilingual(['4K is 3840 × 2160, or 2160 × 3840 for a portrait video. Nothing is cropped; a different ratio gets black bars.', 'RelayVSR comes in two parts, 2× and 4×, from AWIW’s Model Hub. The 4× one is needed for 4K from a small video and for 4×.', 'detail decides how much of what RelayVSR draws is kept. High values can make skin bumpy.', 'RelayVSR and RTX work through a long video in pieces, so its length does not fill the memory. SeedVR2 holds the whole clip unless “frames at once” is set.', 'RTX needs the official Nvidia VFX nodes for ComfyUI. Nothing is downloaded automatically.'], ['4K는 3840 × 2160이고 세로 영상은 2160 × 3840입니다. 잘라내지 않으며, 비율이 다르면 검은 여백이 생깁니다.', 'RelayVSR은 2×와 4× 두 가지이며 AWIW의 모델 허브에서 받습니다. 작은 영상을 4K로 키우거나 4×를 고르려면 4×가 필요합니다.', 'detail은 RelayVSR이 그린 세부를 얼마나 남길지 정합니다. 값이 높으면 피부가 울퉁불퉁해질 수 있습니다.', 'RelayVSR과 RTX는 긴 영상을 나누어 처리하므로 길이 때문에 메모리가 차지 않습니다. SeedVR2는 frames at once를 정하지 않으면 영상 전체를 한꺼번에 다룹니다.', 'RTX에는 ComfyUI용 공식 Nvidia VFX 노드가 필요합니다. 자동으로 내려받는 것은 없습니다.']),
    ['UpscaleStudio']),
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
    bilingual(['Write the prompt here, or connect text from another node.', 'Choose the negative mode and whether LoRA prompt text is included.', 'Send positive and negative conditioning to the sampler.'], ['노드에 프롬프트를 적거나 다른 노드의 글을 연결합니다.', '부정 프롬프트 모드와 LoRA 프롬프트 포함 여부를 정합니다.', 'positive·negative conditioning을 샘플러로 전달합니다.']),
    bilingual(['Connected text is used instead of the text written here.', 'Turning off “add LoRA words” changes text only; LoRA model and CLIP weights still apply.'], ['글을 연결하면 노드에 적은 글 대신 연결한 글을 씁니다.', 'add LoRA words를 꺼도 LoRA의 모델·CLIP 가중치 적용은 유지됩니다.']),
    ['LoRAStudio','SamplerStudio']),
  SamplerStudio: detail('core',
    bilingual('Generate a latent with the values written on the node.', '노드에 적힌 값으로 샘플링해 latent를 생성합니다.'),
    bilingual(['Provide the model, conditioning and an empty latent. The input names show where each comes from.', 'Choose the preset on Model Studio, or here when another loader is used; change any value.', 'Set a seed or use Seed Memory. Press last seed to use it again.'], ['모델·conditioning·빈 latent를 준비합니다. 입력 이름 옆에 어디서 오는지 표시됩니다.', '프리셋은 Model Studio에서 고릅니다. 다른 로더를 쓰면 이 노드에서 고릅니다. 값은 바꿀 수 있습니다.', '시드를 지정하거나 Seed Memory를 사용합니다. last seed를 누르면 그 시드를 다시 씁니다.']),
    bilingual(['Latent preview is temporary sampling feedback, not a saved image.', 'The schedulers flux2 and ideogram4 follow the official workflows of FLUX.2 and Ideogram 4 and take the size from the latent. ideogram4 runs its last 30% at CFG 3 and does not use the negative text.', 'Ideogram 4 expects its prompt as JSON. A plain sentence often comes back as a grey picture saying Image blocked by safety filter. Ideogram 4.6 takes plain sentences.', 'Connect sigmas to use the steps of any other scheduler node.', 'A wire always comes first. With several models, right-click the node to choose one.'], ['latent 미리보기는 샘플링 중 임시 표시이며 저장 이미지가 아닙니다.', '스케줄러 flux2와 ideogram4는 FLUX.2와 Ideogram 4의 공식 워크플로 방식이며 크기는 latent에서 읽습니다. ideogram4는 마지막 30%를 CFG 3으로 만들고 네거티브 글을 쓰지 않습니다.', 'Ideogram 4는 JSON으로 쓴 프롬프트에 맞춰져 있습니다. 보통 문장은 Image blocked by safety filter라는 회색 그림으로 나올 때가 많습니다. Ideogram 4.6은 보통 문장도 됩니다.', '다른 스케줄러 노드의 스텝을 쓰려면 sigmas에 연결합니다.', '직접 연결한 선이 언제나 우선합니다. 모델이 여럿이면 노드를 우클릭해 고릅니다.']),
    ['EmptyLatentStudio','SeedMemory','VAEDecodeStudio']),
  VAEDecodeStudio: detail('core',
    bilingual('Decode a sampled latent into an image using a compatible VAE.', '샘플링된 latent를 호환되는 VAE로 디코딩해 이미지로 바꿉니다.'),
    bilingual(['Provide samples and the VAE for the generation model.', 'Use Auto for ComfyUI memory-managed decoding or Tiled for explicit tiled decoding.', 'Send image to preview, upscaling or saving.'], ['samples와 생성 모델에 맞는 VAE를 준비합니다.', 'ComfyUI 메모리 관리 디코딩은 Auto, 직접 타일 디코딩은 Tiled를 선택합니다.', 'image를 미리보기·업스케일·저장으로 전달합니다.']),
    bilingual(['Tile size and overlap affect tiled decoding. Temporal controls apply to video VAEs only.'], ['타일 크기·겹침은 타일 디코딩에 사용하며 시간축 설정은 영상 VAE에서만 사용합니다.']),
    ['SamplerStudio','ImagePreview','GenerationArchive']),
  ImagePreview: detail('core',
    bilingual('Inspect an image in a resizable preview and pass the original image through.', '크기 조절 가능한 미리보기에서 이미지를 확인하고 원본을 그대로 전달합니다.'),
    bilingual(['Use Auto for the unambiguous VAE Decode output or choose an exact IMAGE source.', 'Run the workflow and inspect the image and available generation information.', 'Resize the node to give the preview more room.'], ['Auto로 명확한 VAE Decode 출력을 사용하거나 원하는 IMAGE 소스를 지정합니다.', '워크플로를 실행하고 이미지와 확인 가능한 생성 정보를 봅니다.', '노드 크기를 조절해 미리보기 공간을 넓힙니다.']),
    bilingual(['Preview uses ComfyUI temporary storage. Use Generation Archive to save a final file.', 'It does not pause the workflow; stop execution yourself if the first result is not suitable.'], ['미리보기는 ComfyUI 임시 저장소를 사용합니다. 최종 파일은 Generation Archive로 저장합니다.', '워크플로를 일시 정지하지 않습니다. 첫 결과가 마음에 들지 않으면 직접 실행을 중단합니다.']),
    ['VAEDecodeStudio','GenerationArchive']),
  GenerationArchive: detail('core',
    bilingual('Save images as PNG, JPEG or WebP with generation metadata and optional embedded workflow.', '이미지를 PNG·JPEG·WebP로 저장하고 생성 정보와 선택적인 워크플로를 함께 기록합니다.'),
    bilingual(['Choose the final IMAGE source and, if needed, the primary sampler.', 'Set the filename prefix, format, compression or quality and embedding options.', 'Run, then open or download the saved original from the node.'], ['최종 IMAGE 소스를 고르고 필요한 경우 대표 샘플러를 선택합니다.', '파일명 접두어·형식·압축 또는 품질·메타데이터 포함 옵션을 정합니다.', '실행 후 노드에서 저장된 원본을 열거나 다운로드합니다.']),
    bilingual(['Uses ComfyUI’s configured output directory and avoids overwriting an existing filename.', 'PNG and WebP support standard ComfyUI workflow restoration. JPEG workflow tags have compatibility and EXIF size limits.', 'Missing generation facts are reported rather than guessed.'], ['ComfyUI에 지정된 출력 폴더를 사용하고 기존 파일명을 덮어쓰지 않습니다.', 'PNG·WebP는 일반적인 ComfyUI 워크플로 복원을 지원합니다. JPEG는 호환성과 EXIF 크기 제한이 있습니다.', '확인할 수 없는 생성 정보는 추측하지 않고 미확정으로 표시합니다.']),
    ['ImagePreview','UpscaleStudio']),
  UpscaleStudio: detail('core',
    bilingual('Enlarge a picture with SeedVR2, an upscale model or NVIDIA RTX.', 'SeedVR2·업스케일 모델·NVIDIA RTX 중 하나로 그림을 키웁니다.'),
    bilingual(['The picture comes from VAE Decode Studio by itself, or connect another one.', 'Choose how to enlarge: SeedVR2 restores detail, Model uses an upscale model such as UltraSharp, RTX is the fastest.', 'Choose 2×, 4× or Custom, and the longest edge if the result must not grow past a size.'], ['그림은 VAE Decode Studio에서 저절로 받습니다. 다른 그림을 연결해도 됩니다.', '방식을 고릅니다. SeedVR2는 세부를 되살리고, Model은 UltraSharp 같은 업스케일 모델을 쓰며, RTX는 가장 빠릅니다.', '2×·4×·Custom 중 하나를 고르고, 결과가 넘지 말아야 할 크기가 있으면 longest edge에 적습니다.']),
    bilingual(['Several pictures are enlarged one by one and keep their order. For a video use Upscale Video.', 'An upscale model always enlarges by its own factor; the node then brings the picture to the size you chose.', 'vae tile size 0 lets ComfyUI manage the memory. Longest edge 0 means no limit.', 'RTX needs the official Nvidia VFX nodes for ComfyUI. Nothing is downloaded automatically.', 'Resolution Studio’s ordinary resize does not restore detail.'], ['여러 장은 한 장씩 키우며 순서를 지킵니다. 영상은 Upscale Video를 사용합니다.', '업스케일 모델은 언제나 정해진 배율로 키우므로, 그 뒤에 고른 크기로 맞춥니다.', 'vae tile size 0은 ComfyUI가 메모리를 알아서 관리합니다. longest edge 0은 제한이 없다는 뜻입니다.', 'RTX에는 ComfyUI용 공식 Nvidia VFX 노드가 필요합니다. 자동으로 내려받는 것은 없습니다.', 'Resolution Studio의 일반 리사이즈는 세부를 되살리지 않습니다.']),
    ['VideoUpscale','SeedMemory','GenerationArchive']),
  SeedMemory: detail('utility',
    bilingual('Reuse a fixed seed, generate a new seed per run, and recall recent accepted seeds.', '고정 시드·실행마다 새 시드·최근 사용 시드 재사용을 한곳에서 다룹니다.'),
    bilingual(['Choose Fixed or Random each run.', 'Connect seed or let compatible AWIW nodes use the unique Seed Memory source.', 'Open the recent seeds and choose one to fix it, or press New seed for a fresh one.'], ['Fixed 또는 Random each run을 고릅니다.', 'seed를 연결하거나 호환 AWIW 노드에서 유일한 Seed Memory를 자동 사용합니다.', 'recent에서 최근 시드를 고르면 그 시드로 고정됩니다. New seed를 누르면 새 시드로 고정됩니다.']),
    bilingual(['The five most recent accepted seeds are stored with this node’s workflow state.', 'Embedded image workflows keep the actual run seed in Fixed mode while the live node can remain random.'], ['최근 접수된 시드 다섯 개가 이 노드의 워크플로 상태에 보관됩니다.', '라이브 노드가 랜덤이어도 이미지에 포함된 워크플로에는 실제 실행 시드와 Fixed 상태를 기록합니다.']),
    ['SamplerStudio','UpscaleStudio']),
  ResolutionStudio: detail('utility',
    bilingual('Choose or create resolution presets and optionally resize an input image.', '해상도 프리셋을 선택·제작하고 입력 이미지를 선택적으로 리사이즈합니다.'),
    bilingual(['Choose a kept size, type the width and height, or drag the paper into shape.', 'Press the ratio on the paper to choose another, the arrows to swap the sides, and 2×–4× for a larger output.', 'Connect width/height to a latent node; optionally connect an image to resize it.'], ['저장해 둔 크기를 고르거나, 가로·세로를 직접 적거나, 종이 그림을 끌어 모양을 잡습니다.', '종이 위의 비율을 누르면 다른 비율을 고를 수 있고, 화살표는 가로·세로를 바꾸며, 2×~4×는 출력 크기를 키웁니다.', 'width·height를 latent 노드에 연결하고 리사이즈할 이미지가 있으면 image도 연결합니다.']),
    bilingual(['Resizing uses ordinary interpolation, not AI upscaling.', 'Downscale only rejects a target that would enlarge either axis.'], ['일반 보간 리사이즈이며 AI 업스케일이 아닙니다.', 'Downscale only에서는 어느 한 축이라도 확대해야 하는 목표 크기를 거부합니다.']),
    ['EmptyLatentStudio','UpscaleStudio']),
};

export const NODE_GUIDE = Object.freeze([
  ...SCHEMAS.map(schema => Object.freeze({...schema, ...CONTENT[schema.id]})),
]);
