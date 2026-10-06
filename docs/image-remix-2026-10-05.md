# Image Composer AI Remix

Image → Create → **AI Remix** turns an image into a source analysis and three complete text-to-image prompts. The selected prompt goes through the existing Image Create generator. It does not send the source pixels into an image-edit or image-to-image workflow.

## User flow

1. Select an image from Assets or a local file.
2. Choose the image-analysis AI and analyze the source.
3. Mark subject, composition, background, lighting, color, style and mood as **Keep** or **Change**, with at least one change. An optional direction can guide the alternatives.
4. Generate three alternatives, inspect their complete English prompts, and explicitly apply one.
5. Review or edit the applied prompt and explicitly generate the image using the current diffusion model and settings.

The original analysis remains separate from the alternatives. Applying a prompt preserves model files, LoRAs, resolution, sampling and output settings. Undo restores the preceding prompt and provenance. Each Composer work saves its source, analysis, conditions, candidates and applied selection. Changing works or sources cannot attach an older response to the new context. Unrelated imported prompts clear remix provenance.

The selectors distinguish installed AWIW AI models from the complete native ComfyUI text-encoder catalog. Native choices are explicit compatibility trials, never an automatic fallback. A text encoder appearing in this catalog does not guarantee that it can analyze images or produce text.

The app requests titles and summaries in the UI language, while generation prose remains English. A model missing the card-localization preference does not discard an otherwise valid set of prompts or trigger a repair merely for its labels.

## Source and generation records

- The backend reads registered source bytes and records their SHA-256, dimensions and environment. It rejects an analysis belonging to another source, another environment or changed bytes.
- Completed source analysis is immutable. Each remix run retains that analysis, its actual AI models, Keep/Change selections, direction and candidate prompts.
- Image generation submits only the selected run/candidate identifiers as client proof. The server resolves the completed record and attaches its verified provenance to the image job and archived workflow. A manually edited positive prompt is recorded separately from the candidate's original prompt.
- Invalid AI output receives one automatic repair using the same selected provider and model. Cancellation, shutdown and shared Tasks/Activity controls retain the correct service owner.
- Source traits must occur exactly at Unicode word boundaries, so `red` cannot match the end of `centered`. The server derives retention fragments for each request: when a changed color occurs inside a kept subject description, it excludes that color while protecting the remaining exact observed fragments. The original analysis and traits remain unchanged. If this would erase an entire known kept observation, the ambiguous conditions are reported explicitly. Original observed lettering in balanced quotes can retain its script within English descriptive prose. Mood-only variation does not fail simply because the protected scene is long.
- Image Remix AI activity opens Image Composer, including native Comfy execution records.

## Verification

- Full frontend regression: 140 tests passed across Image Create/Edit, Remix, responsive layout, source pickers and work save/recovery/race handling. The final grid-specific CSS correction passed 23 targeted UI/responsive tests.
- HTTP, Activity and Activity UI regression: 64 tests passed, including server-owned analysis, marked request admission, source mismatch rejection, central task cancellation and native activity routing.
- Image generation integration: verified provenance in job settings and archived workflow; invalid client metadata rejected before submission; ordinary generation without Remix remains supported.
- Native runtime regression: 45 tests passed across native Remix, existing Video AI, Comfy integration and service lifecycle.
- Final backend retention/wording regression: 35 backend + 4 HTTP + 3 generation tests passed. The broader related service/UI/Activity run passed 191 tests before the final retention-fragment revision. Final pending-request admission tests passed 19 component + 4 Composer integration tests: a failed status read cannot reuse a preceding successful check to release an unresolved request.
- Separate browser proof at 1920 × 1080 exercised local-file selection → analysis → three candidates → Apply → Undo → Apply → explicit Generate. No image generation occurred before the explicit Generate action. The submitted workflow retained verified Remix provenance. Dark/light layouts were checked without horizontal overflow; the final Keep/Change grid has 5px row and 14px column gaps.
- Actual installed local AI verification used Gemma 4 E4B Q4_0 for analysis and Qwen3 8B Q4_K_M for writing on an owned neutral robot image. Analysis completed with one automatic repair. Both subject-preserving surroundings and surroundings-preserving subject swaps returned three complete prompts without writing repairs; the original analysis remained unchanged across both runs. [Recorded prompts and limits](verification/image-remix-local-ai-2026-10-05.json) distinguish this real AI check from the mock image submission. No real diffusion rendering was submitted.
- The screenshot below comes from that isolated test server. Its robot result is a transport fixture, **not** a real diffusion output or a visual-quality comparison.

![Isolated 1080 UI proof](screenshots/image-remix-1080-2026-10-05.png)

Semantic fidelity still depends on the chosen vision/writing models and the diffusion model. Phrase validation protects source anchors and checks structure; it cannot prove every semantic condition or preserve pixel identity. Real diffusion quality is a separate check from AI prompt generation and transport verification.

In the actual Qwen check, the surroundings changed but the robot stayed red despite Color being selected for Change. One subject-swap card also reused a spoon title while its generation prompt correctly described a pen. These outputs are retained in the verification record rather than edited to appear more accurate. The complete prompt remains visible for review and editing before generation.
