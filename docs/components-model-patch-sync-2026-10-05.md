# Component folders and native Model Patch support

The Assets library now recognizes ComfyUI `model_patches` as the dedicated
`model-patch` component kind. Qwen Union remains in its existing folder; the
cached migration changes only `component_kind`, preserving source/model IDs,
file revisions, hashes, previews, metadata and provenance. `vae_approx` uses the
existing VAE category.

## Launcher folder synchronization

- Startup and a 15-second background check read the registered local ComfyUI
  installations' declared folder roles and selected/running Launcher path
  settings, including extra model path YAML. Newly created directories are
  discovered even when the configuration fingerprint has not changed.
- Environment registration requests an immediate check. Model Hub publication
  indexes the published files, preserves their shared sources and verified
  hashes, then requests folder reconciliation before returning.
- Existing sources are reused; a newly discovered parent cannot absorb an
  independently registered child. Supported auxiliary roots register with
  Civitai automatic sync disabled. The existing file watchers and hash owner
  continue to handle new/changed indexed files.
- Reconciliation scans new roots once and retains pending roots when source
  work is busy. It skips user-paused sources and paused component preparation.
  Unchanged roots are not scanned repeatedly.
- Generation paths from every inspected environment are checked before
  classification. Auxiliary paths overlapping checkpoints/diffusion/LoRA paths,
  conflicting role assignments and linked paths are not auto-registered.
- Manual component classifications retain precedence. Removing a source records
  an exclusion that survives restart; only a successful explicit registration
  clears the exclusion. Empty auxiliary sources do not clutter Models folders.

This discovers supported declared roles; arbitrary/unknown directories are not
treated as component models solely because they are outside generation folders.

## Validation

Focused suites cover cached migration and rollback, EN/KO navigation and details,
startup registration, periodic discovery of new directories and extra paths,
shared identity/hash preservation, paused sources, removal across restart,
cross-environment path conflicts, publication, and service shutdown.

Live validation after the managed server restart:

- `Qwen-Image-2.1-Fun-Controlnet-Union.safetensors` appears under Components →
  Model Patch and is absent from the generation-model scope.
- Model ID `model_caba2734-551e-465d-b56a-f1d14043a048`, source ID
  `source_295ff4f6-94fa-4f96-95d1-53875b49f38a`, file revision and SHA256 match
  the snapshot from before the update.
- Folder reconciliation reported no warnings, and the restored ComfyUI runtime
  returned online.

![Model Patch in Components](screenshots/components-model-patch-2026-10-05.png)
