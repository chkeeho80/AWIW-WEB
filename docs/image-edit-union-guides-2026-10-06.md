# Union guide extraction and generation

The current editor supports eight Union guide types as independent generation inputs and as optional inputs for masked editing. Pose extraction now uses DWPose. An installed SDPose node alone does not enable Pose extraction.

This supersedes the earlier Canny-only and import-only implementation records. Those records remain historical evidence rather than descriptions of current capabilities.

## Extraction paths

| Guide | Automatic extraction | Required extractor weights |
| --- | --- | --- |
| Canny | Native ComfyUI `Canny` | None |
| Pose | Auxiliary `DWPreprocessor` | `yolox_l.onnx`, `dw-ll_ucoco_384.onnx` |
| Depth | Native Lotus Depth D workflow | Lotus Depth D and its SD1.5 VAE |
| Grayscale | AWIW CPU luminance conversion | None |
| HED | Auxiliary `HEDPreprocessor` | `ControlNetHED.pth` |
| Lineart | Auxiliary `LineArtPreprocessor` | `sk_model.pth`, `sk_model2.pth` |
| MLSD | Auxiliary `M-LSDPreprocessor` | `mlsd_large_512_fp32.pth` |
| Scribble | Auxiliary `FakeScribblePreprocessor` | `ControlNetHED.pth` |

The auxiliary node package is upstream [comfyui_controlnet_aux](https://github.com/Fannovel16/comfyui_controlnet_aux), version 1.1.6, reviewed commit `0cd290477128d42cdc3e76a826a402d866e8c684`. It is a third-party preprocessor package; it is not a built-in ComfyUI node. The [Union model card](https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union) specifies DWPose skeleton maps as its Pose condition. Union consumes the prepared map; the extractor is a separate model and execution step.

The live environment has the auxiliary nodes and the six unique weight files cached. Existing Python dependencies were used without a package upgrade. Other installations may download missing auxiliary weights on first extraction. Catalog availability means a compatible callable node contract was found, not that weight files were inspected on disk or that inference is guaranteed to succeed.

Adapters inspect actual input/output types, supported menu values, required connected sockets and resize methods before advertising automatic extraction. DWPose uses the explicit ONNX detector/estimator pair, hand/body/face detection, and 512-pixel preprocessor resolution. Auxiliary maps are restored to the original source dimensions with crop disabled. Pose and Scribble use nearest-exact resizing; other auxiliary maps use Lanczos. Scribble currently derives a sparse sketch from a photograph; a freehand drawing editor was not added. Prepared maps can still be imported.

## Editor behavior

- Guided generation requires a prepared guide and a description, and does not require a painted mask. Mask controls remain relevant to masked editing.
- Recommendations and the guide picker distinguish automatic extraction, setup required, import-only, and unavailable states. They expose the actual extractor/model requirements and upstream setup links.
- Source changes invalidate old maps and pending responses. Stored guide ownership includes environment, immutable source ID/digest, dimensions and extraction settings.
- Native Union readiness is independent of Reference editing readiness. Missing Reference-only nodes no longer block otherwise valid native masked or guided generation.
- Guided help no longer asks the user to select an area, and non-Canny errors no longer tell the user to change Canny thresholds.
- Remove continues to disable structure guidance so the guide does not preserve the object being removed. Native removal and English prompt preparation preserve any explicitly supplied completed-scene description; they do not infer missing scene context.

## Verification and limits

The final focused backend and UI suite passed **371/371 tests**, including three final recovery regressions. Actual ComfyUI execution on the existing RTX 5090 installation extracted all eight maps and generated eight independent Union results at **40 steps** from neutral repository fixtures. Each result had the expected source dimensions and recorded source/map/workflow provenance. A ninth Pose generation used a horizontally mirrored source, with the same prompt and seed, and changed which arm was raised without a pose instruction in the text.

The output DWPose joint comparison matched 18 body joints per result. Mean coordinate distance to the corresponding guide, normalized to the actual 384-pixel output canvas, was 0.006538 and 0.007122; distance to the opposite guide was 0.058778 and 0.061382. This is supporting evidence for these two examples, not a general pose-quality benchmark or an identity-preservation claim.

A combined masked DWPose test preserved all 122,436 protected pixels exactly, including alpha, but failed the requested red-coat color change: the coat remained blue. A controlled repeat changed only the description to the exact prompt used by the successful independent Pose generation; the masked coat again remained blue. A third controlled case disabled only the additional Pose guide; the coat still remained blue. The failure is therefore also present without the Pose input on this mask/source/settings combination, and cannot be attributed solely to the initial blue-shirt/jeans wording or additional Pose guide. All actual prompts and graphs are retained in the evidence. Wiring and pixel preservation passed while the appearance request failed; these examples must not be presented as successful recoloring. No blind sampling retries were used.

Earlier real masked Canny verification and the current masked Pose example are the combined paths physically exercised. Other six masked guide combinations are covered by workflow tests, not by new visual generation evidence. Independent guide generation was physically exercised for all eight types. These examples do not establish general quality across arbitrary images or masks.

Internal Union sampling still targets roughly 1024² pixels and rescales to the original output dimensions. This is an AWIW working-resolution policy, not an official Union requirement. Large outputs may consequently lose detail; this turn does not change that policy. Short modification descriptions still benefit from a complete target-scene description, as the model does not always follow local appearance requests reliably.

The actual editor component was inspected at 1920×1080 using an isolated verification page, the current production catalog, neutral source and real prepared guide. Real Gemma 4 E4B image analysis offered a Pose recommendation for the visible person. Clicking Change appearance entered masked Modify, focused its description and showed the missing-selection instruction. Clicking Pose entered independent guided generation, retained the prepared map/description and enabled Generate with no mask. The managed-model disclosure exposed the exact DWPose pair and whitelisted installation/model links. This verification page did not write user Composer drafts or submit an additional generation through the browser.

Actual images, request receipts, ComfyUI histories, comparisons, catalog contracts and screenshots are stored in [the verification folder](verification/union-complete-2026-10-06/README.md).

![DWPose guide and enabled mask-free generation](verification/union-complete-2026-10-06/editor-pose-ko-1080.png)
