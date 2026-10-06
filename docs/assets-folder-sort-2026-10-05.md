# Asset folder sorting — 2026-10-05

The left folder navigator now has one shared compact sorting control in Models → Folders, Images, Videos and Music.

- Name A–Z, Name Z–A, Most items and Fewest items.
- Natural name comparison and deterministic path ties.
- Sort only sibling folders; keep hierarchy, folder identity, selection, expansion and focus.
- Store preferences separately under `awiw.asset-folder-sort.{models,images,videos,music}`. Folder sorting does not change asset records or the right-side result sort.
- Components' fixed type navigator and Prompts' All/Favorites navigator do not expose folder sorting.

Verification: 24 focused sorting/navigation tests and 144 affected existing browsing tests passed. Live UI confirmed model counts ordered 463, 74, 29, 11, 9, 2, 1, and the selected Union folder stayed selected. Reload retained the model sort preference. Image child sorting kept the Output_Backup root expanded and the AWIW child selected. Videos and Music expose the same four choices. Test preferences were returned to Name A–Z.

Screenshot: `docs/screenshots/assets-folder-sort-models-2026-10-05.jpg`. This is a frontend-only change; no runtime restart, scan, file move, download or asset deletion was performed.

## Qwen Union classification discussion

The installed `Qwen-Image-2.1-Fun-Controlnet-Union.safetensors` is already indexed in `C:\ComfyUI\models\model_patches`, but its component kind is empty and it appears in Models → Other. Components' directory-role list lacks `model_patches`, including in folder discovery.

The [Comfy-Org model card](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) places Union weights in `model_patches`. The [publisher's model card](https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union) describes a control/inpainting branch attached to the Qwen base model. AWIW's editing workflow already loads it through ModelPatchLoader.

Proposed next change, not implemented here: add Components → Model Patch (`model-patch`), map the `model_patches` directory role, and reclassify previously indexed matching records while preserving their IDs, paths, hashes and source registrations. A targeted existing-record migration is needed; adding a new role alone does not update previously indexed records. This does not require moving or downloading the file again.
