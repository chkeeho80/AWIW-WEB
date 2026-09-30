# Generation Archive model aliases in Gallery

## Problem and evidence

`102042_Generation.png` showed Krea2 twice: an unidentified filename stem and
an exact local-library model. Reading the original PNG without decoding pixels
confirmed that its embedded fields were identical to Gallery's cached raw fields.

Generation Archive intentionally writes complementary metadata formats:

- Compatibility `parameters`: `Model: krea2_turbo_bf16`, AutoV2 `78bbf8f416`.
- Comfy API graph: diffusion filename `KR2\krea2_turbo_bf16.safetensors`.
- Structured archive resources: that filename, `folder: diffusion_models`,
  full SHA256 and its matching AutoV2 prefix.

The compatibility parser labels `Model` as checkpoint. Strict local resource
resolution therefore cannot match that reference to a diffusion asset, while the
structured full-hash reference correctly matches the local model. Display
reconciliation previously merged name-only aliases but not abbreviated hashes.
This was a reconciliation bug, not damaged or inconsistent image metadata.

## Correction

Gallery now collapses an unconfirmed AutoV2 or SHA256_12 alias into exactly one
compatible full-SHA256 group with the same filename stem and model family.
This runs before name-only alias folding. It retains the resolver's original
strongest relation rather than manufacturing a new confirmed match.

Conflicting hashes, provider IDs, explicit folders, model families, lookup errors,
or multiple possible full-hash groups remain separate. Unknown short hashes,
AutoV1, AutoV3 and CRC32 are not interpreted as SHA256 prefixes.

The relation projection revision advances from 2 to 3, rebuilding relationships
from already cached references. Images, original metadata, thumbnails and search
documents do not need regeneration. No remote lookup is introduced.

## Validation

- The actual stored two-card result collapses to the original exact local
  diffusion relation (`basis: SHA256`), with the PNG opened read-only.
- 30 relation and persistent-index tests pass, including the exact Krea2
  regression, reference ordering, hash-prefix ambiguity, conflicting evidence,
  conflicting short-reference ordering, cache revision upgrades, reverse
  model-image links and restart persistence.
- 42 additional Gallery metadata, detail-cache, Civitai, manual-link, related-image
  and filename-lookup tests pass.

## Live application

After the user's explicit restart approval, AWIW and its owned ComfyUI runtime
were restarted with the unchanged `MyComfyUI` preset. ComfyUI reported ready,
22 AWIW native nodes and zero registration failures; its queue remained empty.

The actual image detail API returns exactly one matched diffusion relation with
SHA256 evidence. A temporary browser tab showed one thumbnail card marked
`In library`, with no unidentified duplicate; that tab was then closed.

Existing relation documents migrate in bounded background batches from cached
references. The observed migration had advanced 7,334 of 43,284 documents with
zero failures; the original metadata, thumbnails and search data were already
complete and reused. Detail views use the corrected reconciliation immediately.
