# H3 profiles and single-video reference workflow — 2026-10-17

## Result

Video Composer now offers one H3 model entry with three input modes: Text, Starting image, and Reference images. Reference images select the native Ref2VA checkpoint and conditioning route. Multiple references describe the ingredients of **one output video**; they are not clips, shots, or a Director sequence. Director remains on hold.

The active FL sampling choices are Base and LightX2V FL2VA **v1.2 / 4 steps**. The retired v1.0 / 4- and 8-step choices are removed. Editable retired drafts and new execution requests upgrade the dedicated accelerator to v1.2 while retaining ordinary style LoRAs. Missing v1.2 dependencies remain visible and cannot silently fall back to Base. Historical job/output settings remain historical settings.

Reference input has its own Base and LightX2V Ref2VA / 4-step choices. Its current dedicated adapter is `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors`, not the FL v1.2 adapter. Ref Turbo uses Euler/simple, video shift 12, audio shift 3, model weight 1 and text weight 0. FL v1.2 uses shifts 6/3. These tasks are not interchangeable.

## Composer, Model Hub, and reuse

- References can be chosen from Assets or uploaded, removed, and reordered. The UI assigns `<Picture 1>` through `<Picture 9>` in that order. `match` reduces reference pixel area to the output size; `max` preserves more reference detail and can be slower. These are input controls, not quality guarantees.
- The Video AI assistant receives the actual owned reference bytes in the same order. Native Comfy image batching supports up to 9; the app's existing local AI budget remains 6. Larger local-AI requests show the existing native-batch alternative instead of silently dropping images. No extra review or retry stage was added.
- Model Hub's stable FL Turbo bundle now provides the v1.2 file only; the Ref bundle describes a single Video Composer output rather than Director-only use. Existing local model and media files were not deleted. Only the two H3 bundles changed.
- Ordinary Ref2VA video outputs can be registered in Video Assets and reopened with their exact generation settings, including reference IDs/order, sizing, model, dedicated adapter and seed. Explicit Director/Relay verification jobs remain excluded from ordinary completion evidence.

## Actual integration run

The in-app browser was used for the complete path: new work → reference input → two image assets → Ref 4-step profile → Generate video → Show in Assets → Create with these settings. No timeline assembly, export, continuation, or extra generation was used.

| Item | Observed result |
| --- | --- |
| Project | `8445c462-e71f-43f6-a0a8-c7e933ce780b` |
| Native prompt | `52f1ab90-2562-435a-a394-4406257fa14f` |
| Asset | `image_9c185e3d-7523-4fef-bb88-eeac40931b09` |
| Reused work | `9d5107a0-503e-4d5b-a769-5973eb34f84a` |
| Actual output | H.264 MP4, 640 × 384, 124 frames, 24 FPS, 5.166667 seconds, 1,584,470 bytes |
| Audio | Explicitly disabled for this reference workflow check |
| Sampling | Ref2VA INT8 / dedicated Ref Turbo / 4 Euler steps / simple / shifts 12 and 3 |
| Seed | `3326544387`; reused work preserves it and turns random seed off |
| Generation time shown in UI | 1m 6s, queue time excluded |
| Output path | `output/comfy/AWIW/Video/H3-Ref2VA-Composer-2026-10-17/AWIW_Video_00001_.mp4` |

The harbor reference and the black cat/green parrot reference are visibly incorporated into the same continuous boat shot. The camera approaches the animals. This validates the wiring and one concrete reference result, not arbitrary action fidelity or all reference combinations.

FFmpeg decoded all frames without errors. Native history contains one `MiniMaxH3ReferenceToVideo` node with two ordered image inputs and one saved video. Both the generated and reused projects have no timeline placements or exports. Asset settings exactly match the immutable job settings. Reused form settings also match after omitting the form's unused empty `sourceId` / `lastSourceId` controls.

Before/after hashes cover 76 pre-existing video projects: 75 unchanged, none deleted. The previously selected `H3 controlled comparison · fl4-15` authoring draft was upgraded to v1.2 on opening, as requested. Its prior candidate still records `lightx2v-fl2va-v1-4step`; no historical candidate was relabeled as v1.2. Two independent test works were added.

## Verification

Counts below are separate runs and overlap; they must not be added into a synthetic total.

- Composer UI, reference UI, and layout: **216/216** after correcting immediate mode repaint behavior. Existing starting/ending image interactions and license gates are covered.
- H3 workflow, model/mode mapping, migration, sampling and reference tests: **88/88**; subsequent reference helper/UI run **11/11** after restricting thumbnail assertions to thumbnail images rather than button icons.
- Video AI and related HTTP/native/binding checks: **187/187**.
- Model Hub H3/catalog/inventory checks: **30/30**.
- Asset HTTP integration: **7/7**. The sandbox's temporary file rename restriction required a normal-permission rerun; the rerun passed without product changes.

Evidence is under `.development/h3-composer-reference-2026-10-17/`, including actual job, native history, project, asset, reuse settings, MP4 probe, screenshot, contact sheet, test logs and `verification.json`. `verify-integration.mjs` performs the settings and graph comparisons.

The app was restarted through its official managed restart route after both queues were idle. The test ran on the installed RTX 5090; it does not establish a minimum GPU requirement or a recommendation for other hardware. Ref2VA audio quality was not assessed here. The previously approved FL v1.2 audio checks remain separate evidence.
