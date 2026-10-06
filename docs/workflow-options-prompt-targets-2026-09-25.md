# Workflow options and prompt destinations

The Krea2 basic workflow now defaults to seven AWIW nodes. Prompt Encoder holds
the initial prompt directly in its local positive field. A checkbox adds a
separate Multiline Text node and enables that encoder's wireless text source.

The options dialog is wider. Image size includes six presets plus direct width
and height entry (512–2048 px, multiples of 64). Invalid dimensions disable
creation. Header and action buttons stay visible while the form scrolls on a
short screen.

Generated nodes keep 180-unit gaps between their complete bounds, including
native headers. Placement is measured again after the native Vue panels mount
and resize. This bounded initial adjustment stops on node movement, removal or
a workflow switch; it is not an ongoing auto-layout feature.

Prompts → Send to ComfyUI now discovers both Multiline Text and Prompt Encoder.
When both exist, the user chooses a destination. Encoder delivery writes only
the local positive prompt and disables automatic positive-text input so the sent
text actually affects generation. The chooser explains this change. Both changes
share a single Undo transaction. Negative text, CLIP, LoRA and saved wireless
source selections remain unchanged; physically connected text inputs are blocked.

## Verification

- 101 parent UI/bridge/workspace tests passed.
- 26 recipe, native load/transport and delayed-layout tests passed.
- 19 native prompt transfer, encoder panel and wireless pipeline test entries passed.
- Actual ComfyUI: default seven-node workflow accepted 1152 × 896 custom size.
  Sending a saved Unicode prompt filled the sole empty encoder directly.
- Actual optional eight-node workflow presented both destinations. Sending to
  Prompt Encoder switched its visible positive source to Local and left the
  Multiline Text content unchanged. A subsequent append to Multiline Text left
  the encoder's local text unchanged. Both layouts inspected visually.
- No image generation was queued. Test Saved prompt removed and the complete
  prior Prompts state compared afterward. Only test-created workflow tabs were
  closed; existing user workflows retained.

Installed browser-only update: `.development/legacy/tmp/awiw-nodes-prompt-targets-layout`.
Seven changed runtime/document files backed up in `.development/legacy/tmp/prompt-targets-layout-before`.
All 158 installed files verified; all 13 user system prompts preserved.
No ComfyUI restart required. Save current workflows before refreshing the AWIW
page so its browser scripts and embedded canvas load the new version.
