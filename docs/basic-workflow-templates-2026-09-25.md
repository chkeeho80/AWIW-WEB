# AWIW basic workflow creation — 2026-09-25

## Delivered

Comfy → Workspace now has a **Basic workflow** toolbar button. Its dialog checks
the connected ComfyUI model catalog, shows the selected model / encoder / VAE,
and allows square, portrait or landscape dimensions plus an optional prompt.
Creation opens a separate unsaved ComfyUI tab. It does not queue a generation.

The first verified recipe is **Krea2 Turbo**, using eight native AWIW nodes:
Model Studio, Multiline Text, Prompt Encoder, Empty Latent Studio, Sampler Studio,
VAE Decode Studio, Image Preview, and Generation Archive. Running it saves PNG
output with workflow and generation metadata under the configured Comfy output
directory's `AWIW/Krea2` subfolder.

The recipe follows the official ComfyUI graph:
https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_krea2_turbo_t2i.json

Default: 1024 × 1024, batch 1, 8 steps, CFG 1, Euler / Simple, denoise 1,
zeroed negative conditioning. Concrete filenames and settings are serialized,
not resolved later from a mutable preset. Wireless sources remain automatic so
a subsequently added LoRA Studio can take model and CLIP priority.

## Boundaries

- Only Krea2 Turbo is exposed. Model Studio's other loader profiles are not
  proof of complete generation recipes: some require extra sampling patches,
  guidance or dual-model sampling.
- Missing or ambiguous files disable creation and explain what needs attention.
- Creation checks a fresh catalog and iframe session before changing the canvas.
- Existing unsaved tabs are preserved by native temporary-workflow/load APIs.
  Success checks the loaded graph, tab, UUID, widgets and links; it does not rely
  only on a resolved load promise. Failure recovery avoids overwriting another
  tab that the user selected meanwhile.
- This adds browser code only. ComfyUI and AWIW server restart is unnecessary.
  An already open AWIW page needs refreshing to load the new toolbar and native
  helper; save current workflows before refreshing it.

## Verification

- 39 new parent UI tests: explicit creation, Unicode prompt, payload integrity,
  stale catalogs/sessions, malformed responses, repeated clicks, timeouts,
  reload/navigation races and text escaping.
- 21 native recipe/transport/open tests: full 12-link queue compilation using the
  actual wireless compiler, later LoRA priority, concrete settings, missing nodes,
  nonoverlap, old-tab/Undo preservation and load failure recovery.
- 64 existing workspace, prompt, LoRA and shared bridge UI tests passed.
- All 22 official V3 schemas and existing workflow contracts verified, with the
  same 28 routes and no new backend service.
- Live ComfyUI 0.37.0 / frontend 1.52.7: real model filenames were discovered;
  creation opened `AWIW · Krea2 Turbo` beside the prior unsaved tab. All eight
  panels appeared with expected settings, wireless sources, archive metadata,
  and exact two-line Korean/English/emoji prompt. The native receipt passed its
  strict widget serialization comparison. Dialog and resulting layout inspected.
- No GPU generation was run. The direct ComfyUI page also restored the generated
  draft, switched back to the prior blank test canvas at its original zoom, and
  closed the test template without saving it. Undo history preservation is covered
  by fault-injection tests. Temporary browser tabs were closed afterward.

## Distribution

Editable node-only source: `.development/legacy/tmp/awiw-nodes-clean`.
Package: `.development/legacy/tmp/awiw-nodes-workflow-templates-final`.
Installed in `C:\ComfyUI\custom_nodes\Anythingwhatiwant`:
four new `web/WorkflowTemplates` modules plus `docs/WORKFLOW_TEMPLATES.md`.
158 runtime/document/data files verified, with all 13 user system-prompt files
preserved. Previous manifest backed up in `.development/legacy/tmp/workflow-templates-install-before`.
Original development tree and `D:\Anythingwhatiwant` backup remain untouched.

Focused commands:

```powershell
node --test tests/comfy-workflow-templates-ui.test.mjs tests/comfy-workspace-ui.test.mjs tests/comfy-node-bridge.test.mjs tests/comfy-prompt-send-ui.test.mjs tests/comfy-lora-send-ui.test.mjs
node --test .development/legacy/tmp/workflow-recipes.test.mjs .development/legacy/tmp/workflow-open.test.mjs
& C:/ComfyUI/venv/Scripts/python.exe -B tools/verify-node-only-pack.py .development/legacy/tmp/awiw-nodes-workflow-templates-final --user-prompts C:/ComfyUI/custom_nodes/Anythingwhatiwant/features/SystemPromptLibrary/prompts
& C:/ComfyUI/venv/Scripts/python.exe -B .development/legacy/tmp/node-only-native-registration.py .development/legacy/tmp/awiw-nodes-workflow-templates-final
```
