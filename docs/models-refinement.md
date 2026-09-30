# Models: Desktop reference and WEB decisions

This pass follows the WEB product requirements. Desktop code is read-only reference material; its priorities, restrictions, and native layout are not WEB requirements.

## Reference findings

| Requested behavior | Desktop evidence | WEB approach |
| --- | --- | --- |
| Small / Large / List | `AssetsModelsPage.qml:1365`, `ModelCard.qml:61` and `:88` | Three selectable views; Large uses a portrait preview. |
| Useful information on previews | `ModelCard.qml:263–285`, `:306–355`, `:358–386` | Uppercase model type and short family code; exceptional file states only. No `~`, Local preview badge, or normal Available label. Desktop shows CIVITAI only for an actual Civitai preview, so WEB does not show that badge yet. |
| Card title and subtitle | `ModelCard.qml:83–85`, `:397–425`; `core/model_library.py:11496` | Two lines: local filename stem, then recorded version or base model. Training output names remain in Metadata. Desktop can replace the local title with a matched Civitai catalog title; WEB does not claim that match. |
| List information | `ModelListRow.qml:272–338` | Identity text plus separate folder, size, and modified-date information, rather than adding these fields beneath every image card. |
| Type → family classification | `ModelScopeRail.qml:50–54`, `:481–527`; `core/model_library.py:53–122`, `:1082–1122` | The actual uppercase short codes and ordering, indexed counts, disabled zero-count entries, and independent family filters. Preserve specific FLUX variants. |
| Readable details | `ModelSummary.qml:197`, `:1391`; `ModelsWorkbench.qml:280` | Compact identity preview with an action to enlarge it; Overview, Metadata, and File tabs. A 480px inline panel on wide windows and a dialog up to 760px wide. |
| Multiple file identifiers | `core/model_hashing.py:69` | On-demand streaming calculation of SHA-256, AutoV1, AutoV2, SHA256_12, AutoV3, AutoV3Full, BLAKE3, and CRC32. |
| Structured model information | `core/model_library.py:521`; `core/civitai_metadata.py:711` | Separate normalized model/version/file facts from raw fields and clearly label each source. |

All Desktop paths above are relative to `C:/GitHub/AWIW-Desktop/src/awiw_desktop/`.

## Family vocabulary and evidence

| Type | Display order |
| --- | --- |
| Checkpoints | `IL PONY NAI XL OTHER` |
| Diffusion | `ANI CHR ERN F1D F2K ID4 KR2 LTX QWEN WAN ZIB ZIT OTHER` |
| LoRAs | `IL PONY NAI XL ANI CHR ERN F1D F1K F1S F2D F2K ID4 KR2 LTX QWEN WAN ZIB ZIT OTHER` |

`ANI` means Anima. `F1D`, `F1K`, and `F1S` are FLUX.1 Dev, Krea, and Schnell; `F2D` and `F2K` are FLUX.2 Dev and Klein. Other model types have no family subtree. Full descriptions remain available without replacing the short navigation labels.

`src/model-families.js` is shared by the backend and browser. The navigation field `family` is independent of the existing full `base` information. Classification first uses the nearest recognized family directory, including the registered root itself but excluding its ancestors. Recognized specific metadata can then fill missing classification. Filenames never determine a family, and generic FLUX.1 or FLUX.2 metadata does not imply a subtype. Unclassified items aggregate under OTHER; original metadata is retained.

The API adds a `family` filter and `facets.familyGroups` without removing the existing `base` filter or base facets. DTOs expose `family`, `familySource`, and `familyEvidence`. SQLite version 3 adds and backfills the family column from existing indexed paths and cached metadata, without reopening model files. IDs, original metadata, hashes, and scan times are preserved.

## Metadata boundaries

Hashes identify file contents; they do not by themselves supply a model title, author, base model, description, or trigger words. The WEB detail screen keeps calculated identifiers separate from descriptive metadata.

The current WEB sources are embedded safetensors metadata and recognized adjacent JSON information files. Adjacent sidecars are a WEB addition: Desktop references those filenames for companion file handling, while its verified Civitai records come from online matching. A local sidecar's declared information and hashes are not an online verified match. Existing full-base inference and original architecture remain available in the collapsed metadata-source section; inference markers do not decorate every card.

Desktop's model detail presentation primarily consumes normalized Civitai model, version, and file records. The WEB local training-metadata formatter is a new adaptation of that readable grouping, not a copied Desktop data source or a simulated online connection. Overview emphasizes available identity, description, trigger words, and local-file facts. Metadata groups model information, training, network settings, and datasets. Recorded epochs, planned epochs, and trainer-reported values stay distinct; dataset image counts and repeats occupy separate columns. Training-tag frequencies are not trigger words.

Optimization settings, resolution buckets, training tags, metadata sources, and raw embedded fields start collapsed. Missing or malformed JSON does not appear as an unformatted summary value. Unknown raw fields remain inspectable when expanded.

This pass does not import Desktop databases, fetch external preview URLs, or automatically send model identifiers to Civitai. The card's Civitai-preview badge from Desktop is therefore not shown for a local image or sidecar.

## Language

English is the default interface language regardless of the browser language. Korean is the first additional language, selected in Settings → General. The preference is saved separately from prompt drafts. Interface translations do not rewrite user prompts, model filenames, metadata, or other authored content.

Messages use small `en` / `ko` dictionaries, with English fallback. Date and number formatting follow the selected interface locale.

## Dependency

The local backend uses [`@noble/hashes`](https://github.com/paulmillr/noble-hashes) for BLAKE3. Its version is pinned in `package.json` and `package-lock.json`; it is not delivered to the browser. Run `npm ci --ignore-scripts` before the first `npm start`, or use `start.cmd` on Windows.

## Earlier validation on 2026-09-22

- 36 automated tests passed, including migration preservation, metadata provenance, multiple hashes, and language persistence.
- Rescanning the six registered model folders preserved all 582 models and the existing model IDs and SHA-256 cache.
- A separate fixture library verified an actual local preview, portrait cards, sidecar summaries, all eight computed hashes, and separation from sidecar hash claims in the browser.
- The real library verified type/base filters, all three views, the wide inline detail panel, the 1040px detail dialog, and the 390px layout without horizontal overflow.
- English default, saved Korean, switching back to English, and the Prompt, Comfy, and Civitai prototype screens were checked in the browser. Browser error/warning logs were empty.

These browser observations belong to the previous layout and do not establish acceptance of the revised detail sizes or preview interaction.

## Family and metadata refinement validation

- 47 automated tests passed, covering existing functionality plus family vocabulary, source-root boundaries, specific FLUX variants, OTHER aggregation, compatible API filters, no-rescan migration, and readable local training metadata.
- The live migration preserved six registered roots, all 582 models, existing model IDs, and the cached SHA-256.
- LoRA family totals were verified as F1D/F1K/F1S = 64/1/1 and F2D/F2K = 1/30; these variants previously shared broad full-base labels.
- Browser verification of the revised layout covered the wide inline panel, a 1040px detail dialog, and a 390px window without horizontal overflow. Large portrait cards, compact List rows, exact family filters, and keyboard navigation between detail tabs were checked against the live library.
- The real Abstract Painting model displayed readable training/network fields, distinct dataset image and repeat counts, and all 77 raw embedded fields behind a disclosure. Optimization, training tags, provenance, and raw data remained collapsed initially.
- An isolated fixture library verified local image rendering, enlarged preview, Escape returning to the still-open detail dialog, and Korean metadata labels without changing model content or family codes. Browser error/warning logs were empty. Temporary viewport overrides were reset afterward.
