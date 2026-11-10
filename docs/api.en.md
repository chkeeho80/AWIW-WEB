# API and MCP contracts

[User guides](README.en.md) · **English** · [한국어](api.md)

Start with [MCP connections](local-mcp.en.md) to use AWIW from an external AI client. Use the connected app's current discovery and describe responses for available tools and input schemas. Before reusing an example or an old call, check its version, ownership and source references.

## Read-only YouTube account connection

Open **Settings → YouTube**, import a Google OAuth **Web application** client JSON, then choose **Connect Google account**. The selected JSON is transferred once; client credentials and account tokens use Windows current-user DPAPI protection. Keep the original outside source control. Alternatively set both `AWIW_GOOGLE_CLIENT_ID` and `AWIW_GOOGLE_CLIENT_SECRET` in the server environment; these take precedence over JSON import. `start.cmd` does not automatically load `.env` files.

Register exactly `http://127.0.0.1:4173/api/auth/google/callback`. Begin at `http://127.0.0.1:4173/#settings/youtube` and finish in the same browser. `localhost`, another port or another PC address is not this callback. Code exchange is server-side; no Google browser SDK or authorized JavaScript origin is needed.

Only `https://www.googleapis.com/auth/youtube.readonly` is requested. Authorization verifies a ten-minute single-use state, browser-bound HttpOnly SameSite=Lax cookie and S256 PKCE. Only top-level GET navigation to the exact callback receives a cross-site exception. Other Host, Origin and request-header policies remain unchanged. Access tokens refresh server-side; revoked or expired authorization requires reconnecting.

| Local route | Purpose |
| --- | --- |
| `GET /api/youtube/status` | Safe configuration/connection status |
| `POST /api/youtube/client/import` | Register `{clientJson: string}` securely |
| `POST /api/youtube/connect` | Begin authorization with a browser cookie |
| `GET /api/auth/google/callback` | Validate and exchange the code |
| `GET /api/youtube/channels` | Read own channels using `mine=true` |
| `GET /api/youtube/uploads` | Page through an owned channel's uploads |
| `POST /api/youtube/disconnect` | Clear local tokens and attempt revocation |
| `POST /api/youtube/client/remove` | Remove imported client and disconnect |

Disconnect clears local tokens before attempting Google grant revocation. Revocation can also affect other clients sharing this project's authorization; an unconfirmed revocation is reported. Reads consume API quota. There are no upload, deletion or comment operations. For external consent screens in **Testing**, Google can [expire refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Live account consent and successful Google reads must be verified separately from isolated tests.

## App integration and records

The detailed contracts below are in Korean.

- [Full-app MCP contract](local-mcp-partner-2026-10-19.md): tool groups, permissions and execution conditions.
- [MCP execution records](mcp-execution-history.md): callers, retained outcomes and recovery.
- [Event delivery](mcp-events.md): subscriptions, disconnects and duplicate delivery.
- [Speech transcription timing](voice-transcription-timing.md): supported observations and timing limits.

- [Media results and presentation](mcp-media-results.md): reading material, displaying results and client limits.

## Shared Edit contracts

**Create → Image** creates new images; **Edit → Image** edits existing images; **Edit → Video** finishes existing videos. Separating the screens does not duplicate existing image assets, saved work, presets, or editing ownership. Existing `/api/image-postprocessing/*` and native image-edit MCP routes remain available. Opening an editor does not start generation or rendering.

For basic image transforms, prepare a registered asset with `awiw_app_postprocess_source_create`, then use `awiw_app_postprocess_transform_preview` or `awiw_app_postprocess_transform_save`. Ordered operations support cropping, resizing, 90-degree rotations, flipping, and basic color adjustment. Crop coordinates refer to pixels in the current intermediate image. Reuse the same `requestId` to recover an uncertain save; originals are not overwritten. Arbitrary browser editor state and FFmpeg expressions are not accepted through MCP.

### Video editing API

The manual editor, SYNAVIQUE, and external MCP clients use the same `/api/edit-video` owner. Basic editing and output do not require a running ComfyUI or generation model.

| Request | Purpose |
| --- | --- |
| `GET /capabilities` | Available fonts, defaults, media bounds, and implemented capabilities |
| `POST /sources` | Prepare an unchanged registered video using `{assetId}` |
| `POST /images` | Prepare a registered or explicitly supplied watermark image |
| `POST /uploads`, `POST /uploads/:id/chunks`, `POST /uploads/:id/complete` | Declare the file size, transfer ordered local chunks, and validate the media |
| `POST /uploads/:id/cancel` | Cancel only the unfinished private upload copy |
| `GET /works`, `POST /works`, `GET /works/:id`, `PUT /works/:id` | List, create, read, and revise saved editing work |
| `POST /works/:id/render`, `GET /jobs/:id`, `POST /jobs/:id/cancel` | Render a pinned revision, observe progress, or stop its preview/full export |
| `POST /jobs/:id/save` | Register a successful full export as a separate derivative video asset |
| `POST /works/:id/trash`, `/restore`, `/purge` | Trash, restore, or permanently remove only a trashed edit project record |
| `POST /color-match` | Propose a fixed RGB match between two SDR sources with the same scene and composition |

Paths in the table follow `/api/edit-video`. Use the exact source/result `/file` and `/poster` URLs returned by the owner. Arbitrary input paths and remote URLs are not accepted. File ingestion transfers media to the local AWIW server, not to an external service.

Updates require `expectedRevision` to detect changes saved by another window. A supplied `settings` object replaces the full settings object; read the saved work and retain unrelated options. Creating a project and rendering it are separate requests. SRT timestamps use the **original source timeline**, while preview `start` is relative to the **trimmed edit**. Rendering accounts for both offsets. This release supports manual captions/SRT, not automatic transcription or word alignment.

`settings.subtitles.position` accepts omission, `null`, or `{x, y}`. Each coordinate is 0–1 and identifies the subtitle block's **bottom-center anchor on the output canvas**. For example, `{x: 0.5, y: 0.9}` centers it horizontally at 90% of the canvas height. Omission or `null` preserves legacy bottom-center alignment and `subtitles.margin`. SRT content is plain text; embedded ASS position/style commands are not executed. The interactive browser preview is a placement aid, separate from the encoded `/render` result.

Rendering pins a `requestId` and exact work revision. Recover the same retained request/job after an uncertain reply instead of submitting another render. A preview is a bounded result of up to 30 seconds; only a successful full `export` can be saved to Assets. The default destination is the application's `Edit/Video` output folder; an explicit alternative applies only to that save. Registered results retain source revision, work revision, and exact effect settings.

Trash and permanent removal affect the **edit project record**. They preserve imported source copies, original assets, and previously saved result files/assets. Manage result assets separately in Assets. Finish or cancel an active render before moving its project to Trash.

### Video editing MCP

Discover the currently connected `awiw_app_video_edit_*` tools and inspect their exact schemas. The usual flow is `capabilities` → `sources_put` → `work_create` / `work_get` / `work_update` → `render` → `job_get` → `job_save`. Cancellation, chunked file ingestion, watermark `image_put`, and project trash/restore/purge use the same owner. Retain actual returned source IDs, work IDs, revisions, and request IDs. Inspect saved assets with the existing media-result reading and presentation tools.

`color_match` compares decoded source RGB samples and returns an **advisory proposal**. It does not change the work or record quality acceptance. Apply the proposal explicitly, render, and inspect actual encoded skin, sky, clothing, the boundary, and the complete shot over time. Moving subjects and intentional lighting differences can make pixel measurements misleading. Processing success, an audio stream, or improved numbers do not establish visual or listening quality.

## Director Film

New Director works are produced through a connected director AI. The app's dedicated chat uses the same production contract, while the workspace shows progress, a production map, results and feedback. Check [Current support](current-support.en.md) for scope and limitations.

- [Draft authoring](director-mcp-authoring.md): retain the request, story, shots and material plan.
- [Shot execution and recovery](director-mcp-shot-execution.md): submit generation, inspect status and recover completed work.
- [Editing, review and delivery](director-mcp-film.md): used ranges, connection judgments, repair and result versions.
- [Film audio](director-film-audio.md): sound plans, references, edits, measurements and observation limits.

A successful call or a linked reference does not establish visual or audio quality. Keep the inspected material, revised version and unverified observations distinct.
