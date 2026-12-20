// User-facing connection rules, checked against the bundled WirelessAutoLink,
// source pickers and node implementations. These describe existing behavior;
// opening the guide never edits or queues a workflow.
const bi = (en, ko) => ({en, ko});
const section = (en, ko, enItems, koItems) => ({title:bi(en,ko),items:bi(enItems,koItems)});

export const CONNECTION_GUIDE = Object.freeze([
  {
    id:'connections',
    title:bi('How wireless connections work','선 없이 연결되는 방식'),
    summary:bi('AWIW can supply supported inputs without drawing cables. You can start with Auto, choose an exact source, or connect a cable yourself.', 'AWIW는 지원하는 입력을 선 없이 전달합니다. Auto로 시작하거나, 사용할 출처 노드를 직접 고르거나, 선을 연결할 수 있어요.'),
    sections:[
      section('Three ways to connect','연결하는 세 가지 방법',[
        'Wired: a cable you connected takes priority. Auto does not replace it.',
        'Selected: where a source picker is available, choose the node and output you want. The selection is saved in the workflow even though no cable appears.',
        'Auto: an unconnected supported input looks for an eligible source. If equally preferred candidates remain, choose one or draw a cable; Auto does not choose at random.',
      ],[
        '직접 연결: 사용자가 연결한 선이 우선합니다. Auto가 그 선을 다른 출처로 바꾸지 않아요.',
        '직접 선택: 출처 선택란이 있는 노드에서는 원하는 노드·출력을 고릅니다. 선은 생기지 않아도 선택 내용은 워크플로에 저장돼요.',
        '자동 탐색: 연결되지 않은 지원 입력에 맞는 출처를 찾습니다. 같은 우선순위의 후보가 여러 개면 직접 선택하거나 선을 연결해야 해요. 임의로 고르지 않습니다.',
      ]),
      section('A basic workflow without cables','기본 워크플로에서의 예',[
        'Model Studio supplies the model, CLIP and VAE. LoRA Studio receives its model and CLIP, then supplies the LoRA-applied outputs to the encoder and sampler.',
        'Prompt Encoder supplies conditioning, Empty Latent Studio supplies the starting latent, and Seed Memory can supply the seed. Sampler Studio runs with those inputs; VAE Decode Studio turns its result into an image.',
        'Image Preview normally shows the first decoded image. Generation Archive can save the eligible final output from decoding, refinement or upscaling. With several branches, select the intended image explicitly.',
      ],[
        'Model Studio가 모델·CLIP·VAE를 공급합니다. LoRA Studio는 모델과 CLIP을 받아 LoRA를 적용한 뒤 인코더와 샘플러에 전달합니다.',
        'Prompt Encoder는 conditioning, Empty Latent Studio는 시작 latent, Seed Memory는 시드를 공급할 수 있어요. Sampler Studio가 생성하고 VAE Decode Studio가 이미지로 바꿉니다.',
        'Image Preview는 기본적으로 첫 디코드 결과를 보여줍니다. Generation Archive는 조건에 맞는 디코드·리파인·업스케일 최종 출력을 저장해요. 갈래가 여러 개면 저장할 이미지를 직접 지정하세요.',
      ]),
      section('Why the canvas still looks disconnected','선이 안 보이는데 실행되는 이유',[
        'When you queue a workflow through ComfyUI with the AWIW frontend extension loaded, AutoLink adds actual dependencies to the execution request. It does not draw cables or rearrange the saved canvas.',
        'This does not wire every input or every node. Ordinary external nodes support only the specific input names and types listed under External nodes.',
        'A separate API client must send a graph with its required links. Posting an unwired graph directly to ComfyUI does not run the browser AutoLink step.',
      ],[
        'AWIW 프런트엔드 확장이 로드된 ComfyUI에서 실행하면, 실행 요청을 만드는 순간 AutoLink가 실제 데이터 연결을 넣습니다. 캔버스에 선을 그리거나 저장된 배치를 바꾸지는 않아요.',
        '모든 노드의 모든 입력을 연결하는 기능은 아닙니다. 일반 외부 노드는 「외부 노드와 함께 쓰기」에 적힌 입력 이름·타입만 지원해요.',
        '별도 API 클라이언트는 필요한 연결이 들어 있는 그래프를 보내야 합니다. 선이 없는 그래프를 ComfyUI API에 바로 보내면 브라우저의 AutoLink 과정은 실행되지 않아요.',
      ]),
    ],
  },
  {
    id:'source-selection',
    title:bi('Choose a source & resolve conflicts','출처 선택과 여러 갈래 다루기'),
    summary:bi('Source pickers choose a node already in your workflow. They are different from model-file or preset selectors.', '출처 선택란은 워크플로 안에 있는 노드를 고르는 곳입니다. 모델 파일이나 프리셋을 고르는 설정과는 달라요.'),
    sections:[
      section('Choose a node without drawing a wire','선 대신 노드를 직접 고르기',[
        'In a supported node, open its source controls: for example Sampler Studio’s model source, Prompt Encoder’s CLIP source, or Image Preview’s Image source. Some controls are inside Configure.',
        'Choose the entry with the intended node title and #ID; image pickers also identify the output. This selects that existing node, not a new model file. Return to Auto to remove the explicit preference.',
        'The node’s right-click menu can also show AWIW input ← source #ID and AWIW input ← AUTO. For ordinary source menus, these appear when several candidates exist or a source was already selected; supported external nodes can use this menu too.',
        'A connected cable still wins. To use the selected wireless source instead, disconnect that input cable. If a saved source was removed, reselect it or return to Auto.',
      ],[
        '해당 노드의 출처 설정을 여세요. 예를 들면 Sampler Studio의 모델 출처, Prompt Encoder의 CLIP source, Image Preview의 Image source가 있습니다. 일부 설정은 Configure 안에 있어요.',
        '원하는 노드 제목과 #ID를 확인해 고릅니다. 이미지 선택란은 출력도 구분해요. 새 모델 파일을 고르는 것이 아니라 이미 놓인 노드를 지정하는 동작입니다. Auto를 고르면 직접 지정이 해제돼요.',
        '노드 우클릭 메뉴에서도 AWIW 입력 ← 출처 #ID 또는 AWIW 입력 ← AUTO를 고를 수 있어요. 일반 출처 메뉴는 후보가 여러 개이거나 이미 저장된 선택이 있을 때 나타나며, 지원하는 외부 노드에서도 사용할 수 있습니다.',
        '선이 연결돼 있으면 선이 우선합니다. 선택한 무선 출처를 쓰려면 해당 입력의 선을 끊으세요. 저장된 출처가 삭제됐다면 다른 출처를 고르거나 Auto로 돌리세요.',
      ]),
      section('How Auto narrows down the candidates','Auto가 후보를 좁히는 순서',[
        'Auto searches the current graph first, then enclosing graph scopes. Within each scope, a node’s own source priorities apply; model and CLIP consumers prefer LoRA Studio over Model Studio.',
        'A source elsewhere in the workflow is used only when the eligible cross-subgraph fallback is unique. Two copies of a subgraph are separate instances; a visual group box or left-to-right placement alone does not assign a source.',
        'When several candidates at the same priority remain, Auto does not select the closest node. Use a source picker where available, or connect the desired output directly. Disabled/bypassed nodes are not ordinary active candidates.',
      ],[
        '현재 그래프를 먼저 보고 그다음 바깥 그래프 범위를 확인합니다. 각 범위 안에서는 노드별 출처 우선순위를 적용해요. 모델·CLIP 소비 노드는 Model Studio보다 LoRA Studio 출력을 우선합니다.',
        '다른 서브그래프의 출처는 허용된 후보가 하나로 확정될 때만 자동 사용합니다. 같은 서브그래프를 두 번 놓으면 서로 다른 인스턴스예요. 일반 그룹 박스나 화면상 좌우 배치만으로 출처가 정해지지는 않습니다.',
        '같은 우선순위 후보가 여러 개면 가까운 노드를 고르는 식으로 처리하지 않아요. 선택란이 있으면 출처를 지정하고, 없으면 원하는 출력을 선으로 연결하세요. 비활성·우회 노드는 일반적인 활성 후보에서 제외됩니다.',
      ]),
      section('If a source does not resolve','출처를 찾지 못할 때',[
        'Check the selected #ID, input type, enabled nodes and any existing cables first. A missing or ambiguous source is not silently replaced with an unrelated source.',
        'Ambiguous required routes can stop queueing. Auto Image Preview and Generation Archive can instead stay idle with no selected image; an empty preview is not proof that an image was saved.',
        'Image inputs can explicitly select compatible external IMAGE outputs. That is separate from Auto’s stage-specific choices; for example Image Preview normally selects VAE Decode Studio rather than the upscale result.',
        'Keep LOCAL ONLY in Prompt Encoder when its own positive text should be used. LoRA trigger inclusion changes prompt text, not whether the LoRA model weights are applied.',
      ],[
        '선택한 #ID, 입력 타입, 노드의 활성 상태, 이미 연결된 선부터 확인하세요. 없거나 모호한 출처를 무관한 다른 노드로 몰래 대체하지 않습니다.',
        '필수 경로가 모호하면 실행 요청이 중단될 수 있어요. Auto 상태인 Image Preview·Generation Archive는 이미지 출처가 정해지지 않아 대기 상태로 남기도 합니다. 프리뷰가 비었다고 이미지가 저장됐다는 뜻은 아니에요.',
        '이미지 입력에서는 호환되는 외부 IMAGE 출력도 직접 고를 수 있어요. Auto의 단계별 기본값과는 별개입니다. 예를 들어 Image Preview는 기본적으로 업스케일 결과가 아닌 VAE Decode Studio를 고릅니다.',
        'Prompt Encoder에 직접 쓴 긍정 프롬프트를 쓰려면 LOCAL ONLY를 유지하세요. LoRA 트리거 포함 여부는 텍스트에만 영향을 주며 LoRA 가중치 적용을 끄는 설정은 아닙니다.',
      ]),
    ],
  },
  {
    id:'external-nodes',
    title:bi('Use with external nodes','외부 노드와 함께 쓰기'),
    summary:bi('Some empty inputs on standard ComfyUI or other custom nodes can receive AWIW outputs automatically. Both the input name and its declared type must match.', 'ComfyUI 기본 노드나 다른 커스텀 노드의 일부 빈 입력에도 AWIW 출력을 자동으로 공급할 수 있어요. 입력 이름과 선언된 타입이 모두 맞아야 합니다.'),
    sections:[
      section('Supported automatic inputs','자동으로 채울 수 있는 입력',[
        'model · MODEL and clip · CLIP: eligible LoRA Studio output first, then Model Studio. vae · VAE: Model Studio.',
        'positive · CONDITIONING and negative · CONDITIONING: Prompt Encoder. For example an external sampler can receive those inputs while you connect its latent input yourself.',
        'width · INT and height · INT: Resolution Studio, only as real unconnected input sockets. A node can expose just one dimension. When Auto supplies both, it uses the same source; existing widgets, values and wires are preserved.',
      ],[
        'model · MODEL과 clip · CLIP: 조건에 맞는 LoRA Studio 출력을 먼저, 그다음 Model Studio를 사용합니다. vae · VAE는 Model Studio가 공급해요.',
        'positive · CONDITIONING과 negative · CONDITIONING: Prompt Encoder가 공급합니다. 예를 들어 외부 샘플러의 이 입력들은 자동으로 받고 latent 입력은 직접 연결할 수 있어요.',
        'width · INT와 height · INT: 실제로 노출된 빈 입력 소켓에 한해 Resolution Studio가 공급합니다. 한쪽 크기만 있는 노드도 지원해요. 두 값을 자동으로 채울 때는 같은 출처를 사용하고 기존 위젯·입력값·선은 유지합니다.',
      ]),
      section('What stays under your control','자동으로 바꾸지 않는 것',[
        'Existing cables, literal input values and ordinary widgets stay as you set them. An input with a different name or type is not assumed to mean the same thing.',
        'There is no generic automatic IMAGE, LATENT, STRING or seed broadcast to arbitrary external nodes. Connect these manually unless a specific supported picker provides that connection.',
        'With several candidates, use the node’s AWIW right-click source menu when available, or connect the intended model directly. The automatic link only establishes a typed connection; it cannot make incompatible models and nodes compatible.',
      ],[
        '기존 선, 직접 지정한 입력값, 일반 위젯은 그대로 유지합니다. 이름이나 타입이 다른 입력을 같은 의미라고 추측하지 않아요.',
        '임의의 외부 노드에 IMAGE·LATENT·STRING·seed를 모두 자동 전파하지는 않습니다. 해당 연결을 지원하는 선택란이 없는 경우 직접 연결하세요.',
        '후보가 여러 개면 노드 우클릭의 AWIW 출처 메뉴가 있는지 확인하거나 원하는 모델을 직접 연결하세요. 타입이 맞는 연결을 제공하는 기능이며 모델과 노드의 실제 호환성을 보장하지는 않습니다.',
      ]),
    ],
  },
]);

export const NODE_CONNECTIONS = Object.freeze({
  ModelStudio:bi([
    'Supplies model, CLIP and VAE to supported AWIW consumers without cables. Within the same scope, downstream model/CLIP consumers prefer LoRA Studio’s output when available.',
    'Can also fill matching empty model, clip and vae inputs on external nodes. Its optional secondary model is not an automatic external broadcast; select that output explicitly where supported or connect it.',
  ],[
    '지원하는 AWIW 노드에 model·clip·vae를 선 없이 공급합니다. 같은 범위에서 LoRA Studio가 있으면 뒤쪽 모델·CLIP 소비 노드는 LoRA 적용 출력을 우선해요.',
    '외부 노드의 이름·타입이 맞는 빈 model·clip·vae 입력에도 자동 공급합니다. 보조 모델 출력은 외부에 자동 전파하지 않으므로 지원하는 선택란에서 지정하거나 직접 연결하세요.',
  ]),
  LoRAStudio:bi([
    'Receives model and CLIP from Model Studio in Auto. Use its model source picker to choose a specific eligible node, or connect the inputs yourself.',
    'Choosing a Model Studio source pairs its model and CLIP. Choosing an external MODEL output does not also select an external CLIP: connect the intended CLIP yourself if Model Studio Auto is not appropriate.',
    'Its resulting model and CLIP become preferred sources for downstream consumers in the same scope. An empty LoRA stack still passes them through.',
  ],[
    'Auto에서는 Model Studio의 model·clip을 받습니다. 모델 출처 선택란에서 사용할 노드를 고르거나 입력에 직접 선을 연결할 수 있어요.',
    'Model Studio를 고르면 해당 노드의 model·clip을 함께 지정합니다. 외부 MODEL 출력을 고를 때는 외부 CLIP까지 함께 선택되는 것이 아니므로, Model Studio의 Auto CLIP이 맞지 않으면 원하는 CLIP을 직접 연결하세요.',
    '출력 model·clip은 같은 범위의 뒤쪽 소비 노드에서 우선 사용합니다. LoRA 목록이 비어 있어도 입력을 그대로 통과시켜요.',
  ]),
  PromptEncoder:bi([
    'CLIP source and LoRA trigger source can be chosen without cables. A connected input takes priority. Auto prefers LoRA Studio’s CLIP over Model Studio in the same scope.',
    'With prompt sources enabled, Auto looks for Prompt Generator before Multiline Text. Select the intended source if needed, or keep LOCAL ONLY to write in this node.',
    'Supplies positive and negative conditioning to AWIW consumers and matching empty inputs on external samplers.',
  ],[
    'CLIP source와 LoRA trigger source에서 선 없이 출처를 고를 수 있습니다. 연결한 선이 우선하며 Auto는 같은 범위의 Model Studio보다 LoRA Studio CLIP을 우선해요.',
    '프롬프트 출처 사용을 켜면 Auto는 Prompt Generator를 먼저, 그다음 Multiline Text를 찾습니다. 원하는 출처를 지정하거나 이 노드에 직접 쓰려면 LOCAL ONLY를 유지하세요.',
    'AWIW 소비 노드와 외부 샘플러의 이름·타입이 맞는 빈 입력에 positive·negative conditioning을 공급합니다.',
  ]),
  SamplerStudio:bi([
    'Auto can receive the effective model, Prompt Encoder conditioning, Empty Latent Studio latent and Seed Memory seed without cables.',
    'Use the model and seed source controls when you have several branches. For other ambiguous inputs, connect the intended output directly. Sampling Auto/Preset/Custom is separate from source selection.',
  ],[
    'Auto로 모델, Prompt Encoder의 conditioning, Empty Latent Studio의 latent, Seed Memory의 시드를 선 없이 받을 수 있어요.',
    '갈래가 여러 개면 모델·시드 출처 설정으로 대상을 정하세요. 다른 입력이 모호하면 원하는 출력을 직접 연결합니다. 샘플링 설정의 Auto·Preset·Custom과 출처 선택은 별개예요.',
  ]),
  EmptyLatentStudio:bi([
    'Can receive a unique Resolution Studio width/height pair wirelessly. Direct width/height connections take priority; without that source, use this node’s own dimensions.',
    'Supplies the starting latent automatically to Sampler Studio. An arbitrary external sampler still needs its latent input connected.',
  ],[
    '유일한 Resolution Studio의 width·height를 무선으로 받을 수 있어요. 직접 연결이 우선하며 출처가 없으면 이 노드의 해상도 설정을 사용합니다.',
    'Sampler Studio에 시작 latent를 자동 공급합니다. 일반 외부 샘플러의 latent 입력은 따로 연결해야 해요.',
  ]),
  VAEDecodeStudio:bi([
    'Auto receives samples from Sampler Studio and VAE from Model Studio. If several eligible sources remain, connect the intended samples/VAE explicitly.',
    'Its decoded image is the default Auto image for Image Preview and Image Refiner.',
  ],[
    'Auto로 Sampler Studio의 samples와 Model Studio의 VAE를 받습니다. 후보가 여러 개면 원하는 samples·vae를 직접 연결하세요.',
    '디코드된 이미지는 Image Preview와 Image Refiner의 기본 Auto 이미지 출처가 됩니다.',
  ]),
  ImagePreview:bi([
    'Auto selects an unambiguous VAE Decode Studio image. Image source lets you choose a specific compatible IMAGE output, including external nodes; a cable wins over the picker.',
    'Preview shows the first decoded result by default, not an automatic final-upscale preview. It neither saves a permanent image nor pauses execution.',
  ],[
    'Auto는 명확한 VAE Decode Studio 이미지를 사용합니다. Image source에서 외부 노드를 포함한 호환 IMAGE 출력을 직접 고를 수 있으며 선이 연결돼 있으면 선이 우선해요.',
    '기본값은 첫 디코드 결과이며 업스케일 최종 결과를 자동으로 고르는 용도가 아닙니다. 영구 저장하거나 실행을 일시 정지하지 않아요.',
  ]),
  ImageRefiner:bi([
    'Image source can select a compatible IMAGE output; Auto starts with VAE Decode Studio. Generative refinement can also receive model, conditioning, VAE and seed through the supported wireless paths.',
    'Use explicit sources or cables for a multi-branch recipe. Polish needs no diffusion inputs; generative modes need their compatible models and conditioning.',
  ],[
    'Image source에서 호환 IMAGE 출력을 고를 수 있으며 Auto는 VAE Decode Studio에서 시작합니다. 생성형 보정에는 지원되는 무선 경로로 모델·conditioning·VAE·시드도 받을 수 있어요.',
    '갈래가 여러 개면 출처를 지정하거나 직접 연결하세요. Polish에는 확산 생성 입력이 필요 없지만 생성형 모드에는 호환 모델과 conditioning이 필요합니다.',
  ]),
  UpscaleStudio:bi([
    'For images, Auto prefers Image Refiner over VAE Decode Studio within the same scope. Choose an exact IMAGE source to upscale a different branch or an external node’s result.',
    'For video, connect a VIDEO source and use the VIDEO output. It keeps the source frame rate and audio while processing neighboring frames together. Connect either image or video, not both.',
    'Seed Memory can supply the seed. The SeedVR2 model and VAE files are selected in this node; they are not taken from Model Studio’s generation model.',
  ],[
    '이미지의 Auto는 같은 범위의 VAE Decode Studio보다 Image Refiner를 우선합니다. 다른 갈래나 외부 노드 결과를 확대하려면 IMAGE 출처를 직접 고르세요.',
    '영상은 VIDEO 출처를 연결하고 VIDEO 출력을 사용하세요. 인접 프레임을 함께 처리하며 원본 프레임 속도와 오디오를 유지해요. image와 video 중 하나만 연결하세요.',
    'Seed Memory에서 시드를 받을 수 있어요. SeedVR2 모델과 VAE 파일은 이 노드에서 선택하며 Model Studio의 생성용 모델을 그대로 쓰는 것이 아닙니다.',
  ]),
  GenerationArchive:bi([
    'When only one unconnected Archive is in Auto, it considers an unused Upscale Studio result, then unused Image Refiner, then VAE Decode Studio. Archives with an image cable or explicit image selection do not count against that limit. If several Auto archives or used refinement/upscale outputs prevent a clear choice, set Image source explicitly.',
    'Primary sampler selects the source of generation information, not the image to save. Review both Image source and Primary sampler when your workflow has multiple branches.',
  ],[
    '이미지 입력이 비어 있는 Auto Archive가 하나이면, 아직 소비되지 않은 Upscale Studio 결과 → 아직 소비되지 않은 Image Refiner → VAE Decode Studio 순으로 후보를 봅니다. 선이나 이미지 출처를 직접 지정한 Archive는 이 개수에 포함하지 않아요. Auto 저장 노드가 여러 개거나 리파인·업스케일 출력을 이미 사용 중이라 모호하면 Image source를 직접 고르세요.',
    'Primary sampler는 생성 정보의 기준 샘플러이며 저장 이미지 선택과 다릅니다. 갈래가 여러 개면 Image source와 Primary sampler를 각각 확인하세요.',
  ]),
  SeedMemory:bi([
    'Can supply seeds to compatible AWIW nodes such as Sampler Studio, Prompt Generator, Image Refiner and Upscale Studio. Explicit input cables take priority.',
    'It does not automatically overwrite arbitrary external nodes’ seed widgets. Connect the seed output explicitly for those nodes.',
  ],[
    'Sampler Studio·Prompt Generator·Image Refiner·Upscale Studio 같은 호환 AWIW 노드에 시드를 공급합니다. 입력에 직접 연결한 선이 우선해요.',
    '일반 외부 노드의 seed 위젯을 자동으로 덮어쓰지는 않습니다. 외부 노드에는 seed 출력을 직접 연결하세요.',
  ]),
  ResolutionStudio:bi([
    'Can supply width and height to Empty Latent Studio. External nodes need matching real width/height INT sockets; when both are filled automatically, they use the same Resolution source.',
    'Its resized image is not a generic wireless broadcast. Connect that IMAGE output or choose it in a compatible image-source picker.',
  ],[
    'Empty Latent Studio에 가로·세로 크기를 공급합니다. 외부 노드는 width·height 이름과 INT 타입이 맞는 실제 입력 소켓이 필요해요. 두 크기를 자동으로 채울 때는 같은 Resolution 출처를 사용합니다.',
    '리사이즈한 이미지를 모든 노드에 자동 전파하지는 않습니다. IMAGE 출력을 직접 연결하거나 호환 이미지 출처 선택란에서 고르세요.',
  ]),
  PromptGenerator:bi([
    'Can receive a system prompt from System Prompt Library, user text from supported AWIW text nodes and a seed from Seed Memory. Source controls let you choose instead of drawing cables.',
    'When connected text-processing nodes form one chain, Auto prefers its eligible end result. Separate competing chains require an explicit selection. The generated prompt can feed Prompt Encoder.',
  ],[
    'System Prompt Library의 시스템 프롬프트, 지원하는 AWIW 텍스트 노드의 사용자 텍스트, Seed Memory의 시드를 받을 수 있어요. 출처 설정에서 선 대신 노드를 고를 수 있습니다.',
    '연결된 텍스트 처리 노드가 한 흐름을 이루면 Auto는 조건에 맞는 마지막 결과를 우선합니다. 별도 흐름이 경합하면 직접 선택해야 해요. 생성된 프롬프트는 Prompt Encoder로 전달할 수 있습니다.',
  ]),
  MultilineText:bi([
    'A wireless text source for compatible Prompt Generator and Prompt Encoder inputs. A text_in cable still takes priority over this node’s local text.',
    'It does not broadcast text to arbitrary external STRING inputs. Use a cable for those inputs.',
  ],[
    '호환되는 Prompt Generator와 Prompt Encoder 입력의 무선 텍스트 출처가 됩니다. 이 노드의 text_in에 선을 연결하면 로컬 텍스트보다 우선해요.',
    '일반 외부 노드의 STRING 입력 전체에 텍스트를 전파하지는 않습니다. 그런 입력에는 선을 연결하세요.',
  ]),
});
