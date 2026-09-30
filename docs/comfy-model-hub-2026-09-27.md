# Comfy Model Hub

Model Hub supplies reviewed model files to the selected, registered local ComfyUI installation. It works while ComfyUI is stopped. Browsing the catalog does not contact model providers or start downloads.

## Catalog and compatibility

The curated catalog contains 12 bundles and 49 component variants: Krea 2, Qwen Image 2.1, FLUX.1 Dev split weights, FLUX.1 Dev all-in-one checkpoints, Anima Base, Z-Image Base, Z-Image Turbo, original Qwen Image, Ideogram 4, SeedVR2 Core, SD 1.5 and SDXL. Each downloadable entry specifies an official repository, exact file path, immutable commit, full SHA256 and byte size. A runtime review rechecks the remote evidence before any transfer.

Qwen Image 2.1 remains separate from original Qwen Image, including its encoder and VAE. Variants unsupported by an existing automatic AWIW preset are labeled for manual model selection. File availability alone is not a promise that an older ComfyUI runtime supports the model family.

The public Comfy-Org FLUX.1 files are complete checkpoints, not standalone diffusion weights. They go to `checkpoints`; the split FLUX bundle instead identifies the gated Black Forest Labs model and VAE plus their separate encoders. The stale legacy SeedVR2 external Q8_0 entry is omitted because its referenced file could not be verified. SeedVR2 Core is available and lists its node dependency.

Primary evidence includes the [Comfy-Org FLUX.1 model card](https://huggingface.co/Comfy-Org/flux1-dev), [Comfy-Org Qwen Image 2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1), [Comfy's Qwen Image 2.1 announcement](https://blog.comfy.org/p/qwen-image-21-in-comfyui-open-weight), [Comfy-Org SeedVR2](https://huggingface.co/Comfy-Org/SeedVR2), [Comfy-Org SD 1.5 archive](https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive), and [Stability AI SDXL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0). Exact source links and pinned revisions are stored on every entry in `resources/model-hub/catalog.json`.

## Destination and status rules

- Resolve the selected environment's active launch configuration, or its selected saved preset when stopped.
- Read declared model roles from that installation's `folder_paths.py` without executing Python. Honor the replacement models directory, `--base-directory`, automatic `extra_model_paths.yaml`, and selected additional YAML configurations. Legacy `unet` and `clip` folders remain searchable when declared by ComfyUI.
- Present only configured model destinations. Unknown Python path expressions, unsupported YAML, unresolved variables and linked write destinations produce a clear blocker instead of a guessed path.
- Scan each model role once per catalog request. Scans recurse with entry/depth bounds and report incomplete inspection. Catalog browsing does not hash multi-gigabyte files.
- `unknown` means the remote availability or local inventory is not established. `present` means a filename was found, not that the file is verified. Known size mismatches report `conflict`. Review hashes existing candidates before treating them as already installed.

## Review, download and recovery

Review resolves official HF metadata, confirms its repository and pinned commit, requires a full LFS SHA256 and size, hashes existing matching filenames, and captures the current environment and destination identities. Review creates no model directories. Reviews expire after ten minutes; at most 32 are retained, and each can start only one job. Concurrent jobs cannot reserve the same target.

Files stream sequentially into exclusive staging files in their configured destination. The service counts bytes and hashes the stream, checks inactivity, syncs the verified stage, revalidates the environment and path identities, then publishes with a no-overwrite atomic hard link. A changed file, changed configuration, or newly occupied destination stops the job. Completed earlier components remain available if a later component fails.

Cancel aborts the response and removes only the recorded staging inode. A restart marks unfinished jobs as interrupted; no network download resumes automatically. Retry rechecks the official metadata and configured paths, skips fully verified completed files, and starts incomplete files from zero. Byte-range resume is not implemented. Recovery never enumerates and deletes arbitrary `.part` files.

After publication, the root service registers or scans the corresponding local asset source and records activity. A library indexing failure becomes a warning while preserving the verified file. Model Hub's persistent jobs feed Tasks and Activity; current downloads can be canceled or retried there or in the hub.

Gated or unavailable files offer their official page. The hub does not store HF credentials or bypass access/license restrictions. Already-owned gated files may still be hash-verified and skipped. Only approved HTTPS Hugging Face download/redirect hosts are accepted, with no forwarded credentials.

## Backend contract

`createComfyModelHub` receives `getEnvironment`, `onActivity`, and `onFilesPublished`, with optional catalog/network/path injections for fixture testing. It exposes `handle`, `activityJobs`, `busy` and `close`.

- `GET /api/comfy/model-hub?environmentId=…` returns the catalog, local presence, configured destinations and environment jobs.
- `GET /api/comfy/model-hub/bundles/:id?environmentId=…` returns one bundle.
- `POST /api/comfy/model-hub/review` accepts `{environmentId,bundleId,files:[{componentId,variantId,destinationId?}]}` and returns a review, per-file decisions, bytes to download and warnings.
- `POST /api/comfy/model-hub/downloads` consumes `{reviewId}` and returns a queued job.
- `GET /api/comfy/model-hub/jobs?environmentId=…` returns persistent jobs.
- `POST /api/comfy/model-hub/jobs/:id/cancel` and `/retry` accept empty objects.

`onFilesPublished` receives `{environmentId,files:[{path,root,role,sha256}]}`. Its `path` is the verified local file. The public job keeps both the official relative source `path` and the local `destination` on each component.

## Verification

`node --test tests/comfy-model-hub*.test.mjs` passed **44 tests** on 2026-09-27, covering the backend, HF validation, path resolution, catalog, real HTTP integration and UI fixtures. Download tests use tiny synthetic payloads with full hashes, not real model weights.

The suite exercises integrity failure, same-size conflicting files, nested existing files, gated existing and missing files, cancellation, retry, shutdown, destination replacement/junction rejection, concurrent review submission, host redirects, immutable source changes, publication, asset indexing and activity. The root additionally confirmed a real Qwen Image 2.1 metadata-only review with three files and the configured local destinations; it did not apply that review or download the model weights.

Actual gigabyte transfers, HF authentication, unusual user-authored Python path expressions, and byte-range resumption are not claimed as tested capabilities.
