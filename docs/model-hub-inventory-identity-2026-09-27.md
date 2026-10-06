# Model Hub ownership and source identity follow-up

## Behavior

- Hub inventories the registered ComfyUI default/replacement folders, the installation's `extra_model_paths.yaml`, and additional YAML files from the active AWIW launch configuration or remembered Launcher preset. The UI shows that scope and preset name explicitly.
- Asset library SHA256 values recognize renamed files. A cached identity is accepted only when the current disk `dev:ino:size:mtimeNs:ctimeNs` signature matches; same name or size alone is never proof.
- Opening Hub reads directory entries, stat information and cached identities only. `Check existing files` explicitly hashes selected variants' plausible same-size candidates. Hashes are cached for unchanged files to avoid reading large files repeatedly at review/download time.
- `Browse folder` uses the existing native-first folder picker. The chosen folder is a read-only search hint; it does not silently rewrite Launcher settings, rename/copy files or register a download destination. Identical files outside the applicable Comfy model category are marked separately and linked to Launcher configuration.
- Conflicts retain the discovered local path and show exact byte counts and available SHA256 values beside the official file. Downloads never overwrite the existing file.
- A renamed match establishes Hub ownership; arbitrary renamed filenames may still require manual selection inside Model Studio. The user's `flux_dev.safetensors` and `anima_baseV10.safetensors` aliases are already supported by the existing node presets.

## Actual file evidence

| Local file | Official identity | Finding |
| --- | --- | --- |
| `D:\models\diffusion_models\F1D\flux_dev.safetensors` | `flux1-dev.safetensors`, SHA256 `4610115bb0c89560703c892c59ac2742fa821e60ef5871b33493ba544683abd7` | Exact SHA256 and size match, renamed |
| `D:\models\diffusion_models\ANI\anima_baseV10.safetensors` | `anima-base-v1.0.safetensors`, SHA256 `bd43b7cffe1ed1153d9c41e7beb2f18cb1273eafbaa3af3edd6a173dc90a006e` | Exact SHA256 and size match, renamed |
| `D:\models\vae\flux2-vae.safetensors` | Ideogram 4's published `flux2-vae.safetensors` | Local 336,213,556 bytes versus catalog 336,211,292 bytes; the path was already found, but its conflict path had not been displayed |

The VAE size mismatch establishes different bytes, not whether the local VAE is operationally compatible. No compatibility claim or replacement is made.

## Source identity

`gsENCHANTEDBRUSHSTROKES_lcm` local SHA256 `40b014c36aa0fe7197e8e5f0d170558294362a2a14f285d0eed4a7f129d0e5e9` matches CivArchive file 2886181 and the HF mirror exactly. Current Civitai file 3135403 is SHA256 `ae24b2adf2087bfc42dfb991bbe60bc568869ded483c795589f11b355c4840ea` and is a different file.

- Exact sources expose file identity evidence and retain their provider credit.
- Different-hash results appear under `Related pages · different files`, with local/remote SHA comparison. They are not eligible to be primary and cannot supply asset metadata or previews.
- Archive model/version descriptions and images are shared listing information, not an immutable snapshot at the matched file's upload time. The UI now states this and exposes listing/file record timestamps when available.
- This change does not erase the valid old-file binding or mutate the user's model files.

## Verification

Focused tests cover actual HTTP library integration, remembered/active Launcher context, renamed files in additional YAML paths, stale hash invalidation, explicit folder checks, outside-path duplicate blocking, conflict paths, UI selection/cancellation, and exact-versus-related source metadata.

- Full suite: 2,180 tests, 2,178 passed, 0 failed, 2 skipped (48.96 seconds), `.development/legacy/tmp/model-hub-inventory-full-tests-elevated.log`. The initial sandboxed run stalled in the unrelated Windows terminal test; only that test process tree was stopped and the suite reran successfully with normal process access and a bounded timeout.
- AWIW applied at PID 29764; ComfyUI remained stopped and no active tasks were interrupted.
- Live catalog request took 129 ms: Flux and Anima alias files returned `verified`; `D:\models\vae\flux2-vae.safetensors` returned its actual path and `conflict`, with exact size comparison.
- Live browser: Anima explicit file check completed, with diffusion model, text encoder and VAE all SHA256 verified across C: and D:. Source details visibly separated exact archive/HF matches from the different Civitai file. The VAE comparison was expanded and inspected. Browser mouse automation did not activate one action; keyboard activation and an added real-container DOM-click integration test both worked.
- Screenshots: `model-hub-inventory-2026-09-27.png` and `model-source-identity-2026-09-27.png` in this directory. Unlike the previous pass, actual current UI screenshot inspection succeeded.
- Overview descriptions and image captions also identify shared archive listing information; this was checked with focused UI tests after the full suite.

Image reference analysis/remix remains deferred as requested.
