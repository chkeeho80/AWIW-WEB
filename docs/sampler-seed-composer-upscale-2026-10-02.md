# Sampler seed precision and Image Composer upscale controls

Completed against the installed ComfyUI 0.38.0 and frontend 1.53.6 on 2026-10-02. AWIW node pack 0.1.5, contract version 13 is installed and loaded.

## Changes

Image Composer still uses the shared `Anythingwhatiwant_UpscaleStudio` recipe and native SeedVR2 engine. Its finishing section now offers Auto or Manual tiles for VAE processing. Auto submits `tileSize: 0`; Manual exposes tile size and overlap. The last manual tile size survives switching to Auto, reopening the draft, and reusing an output. Execution settings are retained in the prepared prompt, editable workflow, and generation-time metadata. The remembered manual preference is not an execution parameter.

Tile size accepts 0 or multiples of 64 from 64 through 4096. Overlap accepts multiples of 8 from 0 through 1024 and must be smaller than a manual tile. Readiness checks follow the chosen VAE mode. Direct API callers that omit tile settings retain the connected node schema's defaults.

Sampler Studio now validates Python integer inputs without converting them through a floating-point number. This preserves native integer seeds, including values above JavaScript's exact integer range. Shared frontend seed handling no longer clamps safe seeds to the former shared 2^50 ceiling or converts absent execution metadata to seed 0. An unsafe latest execution seed clears a previous seed snapshot and disables copying rather than showing an inaccurate value.

The browser's numeric input supports exact integers from 0 to `Number.MAX_SAFE_INTEGER` (9007199254740991). Full uint64 browser editing is not implemented. Seed Memory's existing 2^50 range and behavior are unchanged. The Python sampler path retains its uint64 range.

The native sampler, general VAE, and Prompt Encoder paths were inspected against the installed ComfyUI implementation. No further algorithm or loader changes were needed in this pass.

## Verification

- 282 related tests passed, with no failures or skips. This includes 13 Python sampler precision cases and the Composer, shared recipe, node pack, guide, and native UI suites.
- Actual installed `comfy/sample.py` noise functions were exercised on CPU with seeds 1125899906842641, 9007199254740993, and 18446744073709551615. Validated seeds produced the same noise as direct native integer inputs. This is a precision check, not a GPU generation or performance benchmark.
- Actual Composer and Sampler UI modules were exercised in isolated browser fixtures. Manual values 2048/256 survived Auto and draft reload; a safe seed survived workflow JSON reload; unsafe execution metadata cleared the displayed value and disabled Copy. Original browser canvas and drafts were not changed by the fixtures.
- The restarted live server prepared Qwen Image 2.1 workflows with Auto 0/128 and Manual 512/64. Native node inputs and workflow metadata matched the requested values; no generation was submitted.
- All 152 installed pack files match the source manifest and source hashes. All 13 private System Prompt Library files, Model Studio preset records, and preset revision remain unchanged.

Evidence: [related test log](../.development/legacy/tmp/seed-composer-related-tests.log), [native CPU proof](../.development/legacy/tmp/seed-native-cpu-proof.json), [live integration proof](../.development/legacy/tmp/seed-composer-038-live-proof.json).

Isolated actual Composer component, with manual settings visible:

![Composer controls](../.development/legacy/tmp/seed-composer-proof/composer-upscale.png)

Isolated actual Sampler component, with an exact last execution seed:

![Sampler seed](../.development/legacy/tmp/seed-composer-proof/sampler-seed.png)

## Applied runtime

The previous pack was backed up to `C:\ComfyUI\.awiw-node-backups\2026-10-02T10-14-57-814Z-512b28e4-dbc0-4cc8-bcca-85feccc4e746\Anythingwhatiwant` before the ten-file update. No runtime files were added or removed.

AWIW and ComfyUI were restarted using the unchanged MyComfyUI launch preset after confirming an empty generation queue. An initial restricted launch produced database-lock and Numba-cache access errors; restarting the existing server in a normal user execution context resolved both. Final ComfyUI startup loaded 22 AWIW nodes with zero failures. The generation queue remains empty.

Existing browser pages were not reloaded. Reload AWIW to load the updated Composer module; use Reload canvas to load the updated native extension UI when ready.
