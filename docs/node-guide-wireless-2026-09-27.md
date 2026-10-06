# AWIW node guide: connection behavior

The guide now opens with connection instructions instead of immediately showing Model Studio. The three searchable topics cover wireless execution, source selection and scope, and supported external-node inputs. Individual consuming/provider nodes also show their connection rules before usage steps. English and Korean are included.

Behavior was read from the bundled runtime, not inferred from ports:

- `resources/awiw-comfy-nodes/web/WirelessAutoLink/awiw_wireless_autolink.js`: queue-time patch and conditional right-click source menus.
- `resources/awiw-comfy-nodes/web/_awiw_core/wireless_autolink.js`: explicit-wire priority, exact saved selections, scope-first resolution, external input names/types, pair rules and image-consumer exceptions.
- `resources/awiw-comfy-nodes/web/_awiw_core/wireless_selection.js`: workflow/instance persistence of source selections.
- `resources/awiw-comfy-nodes/web/LoRAStudio/lora_studio.js`: Model Studio selection pairs MODEL/CLIP; an external MODEL selection does not supply that external node's CLIP automatically.
- Node Python implementations consume supplied inputs; they are not a replacement for the browser's queue-time AutoLink step.

The guide distinguishes a typed connection from actual model compatibility; ordinary external nodes only receive matching model/MODEL, clip/CLIP, vae/VAE, positive/negative CONDITIONING, and real width/height INT sockets. Existing wires, literal values and widgets are preserved. It also explains Auto Preview versus saving, inactive/ambiguous sources, branch scope, and the single unwired Auto Archive condition. Source pickers and right-click selection menus are described separately from model file selectors.

No node runtime, installed pack, API contract, workflow or scan job changed in the initial connection-guide pass. Static guide files were served by the current AWIW server; no server or ComfyUI restart was needed for that pass. Its initial illustrations were structure diagrams; the subsequent actual captures are documented below.

Validation:

- `node --test tests/comfy-node-guide-ui.test.mjs tests/comfy-node-guide-data.test.mjs`: 16 passed. Includes real bundle schema inventory, topic navigation/search, focus and scroll preservation, bilingual rendering, and escaping.
- Live AWIW on port 4173: opened Workspace → AWIW nodes → What are AWIW nodes; verified default overview, external rules and Model Studio connection section at 1280×720. ComfyUI remained stopped.
- Browser inspection used a temporary tab; the user's Compose tab and draft were not changed.
- Screenshot: [External-node guide](node-guide-wireless-2026-09-27.png).

At the initial audit, API/MCP status was inspected read-only: deletion, move and reference-analysis operations already expose service methods independent of UI; prompt composition calculations are DOM-independent. Prompt persistence/inference still have HTTP-handler coupling, and orchestration remains in server routes. No MCP adapter or paid AI Partner exists yet. That next step is now complete: Prompt AI status, preferences, runtime preparation, and run start/list/read/cancel have transport-independent service methods shared by the HTTP adapter. Input validation and operation lifecycle remain at the service boundary. See [Prompt AI service boundary](prompt-ai-service-boundary-2026-09-27.md). Public MCP transport and external API documentation remain deferred.

## Actual node captures

The guide now includes 21 cropped WebP captures from the running ComfyUI frontend with Nodes 2.0: all 20 public AWIW nodes and Node Pocket folding two actual nodes. These show the real installed node UI before execution. Waiting or missing-input labels are expected in these individual examples; no image generation was run. Existing user workflows and saved user data were not changed.

Prompt Card Library and System Prompt Library use public example text. A temporary capture proxy served the real ComfyUI JavaScript/CSS while substituting only those libraries' response data and schema defaults. Capture-session workflow/settings writes stayed in proxy memory; no upstream writes or execution requests were forwarded. This is actual node UI with sample data, not a recreated panel. Node Pocket shows the actual folded canvas state.

Images appear first with bilingual example captions and a keyboard-accessible enlargement dialog. Closing the viewer restores focus; source-derived diagrams remain available in collapsed details and become the fallback if an image cannot load. The two internal finalizers retain diagrams and are not presented as public-node screenshots.

Capture validation:

- Every path in `src/comfy-node-guide-images.js` resolves to a nonempty file under `public/assets/node-guide/`: **21/21**, totaling **854,696 bytes**.
- The main capture session visually checked the corrected crops in `.development/legacy/tmp/node-guide-captures/contact-sheet.png`.
- `node --test tests/comfy-node-guide-ui.test.mjs tests/comfy-node-guide-data.test.mjs`: **24 passed**, covering image fallback, approved local paths, bilingual captions, enlargement/escape/focus cleanup, and the existing guide behavior.

- Deployed validation: live port 4173 showed the actual Model Studio image and connection rules; enlargement, Escape, and focus restoration passed. Proof: [Actual guide](node-guide-actual-2026-09-27.png).
- Combined related validation: 104 tests passed. The production catalogue exposes 14 choices in each of the six added material categories. The prompt-state response was unchanged across restart; the component hash job remains complete at 76/76 with no failures.
- The ComfyUI instance started for capture was stopped after confirming its run identity and empty queue. The capture proxy and temporary verification tabs were closed.

## Image clarity follow-up

The initial guide stretched 324px captures to fill a wider column, while the separate viewer used their intrinsic size. The guide now uses intrinsic dimensions (shrinking only to fit narrow columns), removes the height cap, and displays the original image directly without the redundant enlargement dialog. Live browser measurement: Model Studio is 324×316 displayed and intrinsic; Prompt Encoder remains proportional without upscaling. Related guide tests: 20 passed. [Current screen](node-guide-native-size-2026-09-27.png).
