# Comfy launcher model folders

The old **Models folder** field mapped to `--models-directory`, which replaces
ComfyUI's installation model directory. The old **Existing models root folder /
Create path configuration** controls already generated an additive YAML file,
but the distinction was unclear.

## Launcher behavior

- Show the installation's default `models` directory explicitly.
- Keep the replacement option under a clearly labeled advanced disclosure.
- Show additional folders as a list, including connections already loaded by
  ComfyUI from its installation's `extra_model_paths.yaml`.
- **Add folder** uses the existing native-first folder picker and creates the
  required path configuration. Manual YAML paths remain in advanced settings.
- **Use as an additional folder** connects the replacement folder before
  clearing the replacement. Failure leaves the replacement intact.
- Only a verified complete mapping can bypass generation during deduplication.
  A YAML file that references just one category is not proof that the whole
  model root is connected.
- Changes remain launch-option drafts until the user saves or starts with them.
  Unlinking removes a launch reference, not model files or the configuration file.

## Mapping implementation

`backend/comfy-model-paths.mjs` combines installed model directories, the
`comfyui` section of `extra_model_paths.yaml.example`, and fallback categories.
It includes existing category directories only, supports a selected installation
root, and merges `clip`/`unet`/`t2i_adapter` aliases into their canonical categories.
Multiple paths use Comfy-compatible YAML block scalars. Model contents are not
read or copied; `custom_nodes` and unrelated control directories are excluded.

Generated files live in AWIW's launch-config directory, use content-derived names,
and are created exclusively. Repeated identical requests reuse the same file;
externally changed files are preserved. Existing Comfy YAML is inspected using a
bounded literal parser, never rewritten. Unsupported YAML remains available as
an external configuration without guessed folder mappings.

## Live verification

With permission to restart AWIW and ComfyUI, `MyComfyUI` was changed from
`--models-directory D:\models` to the installation default. Its other launch
options were preserved. The existing Comfy YAML already adds `D:\models` with
41 categories; no new YAML or model-file changes were needed.

After restart, both the official `UNETLoader` and AWIW Model Studio schemas
included `KR2\krea2_turbo_bf16.safetensors` and
`KR2\krea2_turbo_int8_convrot.safetensors` from `C:\ComfyUI\models` again.
The launcher displayed `C:\ComfyUI\models` as the default and `D:\models` as a
connection loaded by ComfyUI. This verifies path discovery, not image generation.

Run relevant regression checks with:

```powershell
node --test tests/comfy-model-paths.test.mjs tests/comfy-runtime.test.mjs tests/comfy-launcher-ui.test.mjs
```

Final result: **46 tests passed**, including incomplete external mappings,
changed managed files, newly added category folders, failed conversion,
picker cancellation, and preset preservation.
