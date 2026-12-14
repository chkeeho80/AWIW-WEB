# API and MCP contracts

[User guides](README.en.md) · **English** · [한국어](api.md)

Start with [MCP connections](local-mcp.en.md) to use AWIW from an external AI client. Use the connected app's current discovery and describe responses for available tools and input schemas. Before reusing an example or an old call, check its version, ownership and source references.

## YouTube account and channel management

Open **Settings → YouTube**, import a Google OAuth **Web application** client JSON, then choose **Connect Google account**. The selected JSON is transferred once; client credentials and account tokens use Windows current-user DPAPI protection. Keep the original outside source control. Alternatively set both `AWIW_GOOGLE_CLIENT_ID` and `AWIW_GOOGLE_CLIENT_SECRET` in the server environment; these take precedence over JSON import. `start.cmd` does not automatically load `.env` files.

Register exactly `http://127.0.0.1:4173/api/auth/google/callback`. Begin at `http://127.0.0.1:4173/#settings/youtube` and finish in the same browser. `localhost`, another port or another PC address is not this callback. Code exchange is server-side; no Google browser SDK or authorized JavaScript origin is needed.

The base permission is `youtube.readonly`. Optional features add `yt-analytics.readonly` for Analytics, `youtube.upload` for upload-only use, or `youtube.force-ssl` for video metadata, playlists and comments. Management already permits uploading, so the upload scope is not requested again. Select features and reconnect to approve them at Google. Existing read access remains usable before expansion. Google's management permission can describe broader capabilities even though AWIW does not expose video deletion.

Authorization verifies a ten-minute single-use state, browser-bound HttpOnly SameSite=Lax cookie and S256 PKCE. Only top-level GET navigation to the exact callback receives a cross-site exception. Other Host, Origin and request-header policies remain unchanged. Access tokens refresh server-side; revoked or expired authorization requires reconnecting.

| Local route | Purpose |
| --- | --- |
| `GET /api/youtube/status` | Safe configuration/connection status |
| `POST /api/youtube/client/import` | Register `{clientJson: string}` securely |
| `POST /api/youtube/connect` | Begin authorization; optional `{features:["analytics","upload","manage"]}` |
| `GET /api/auth/google/callback` | Validate and exchange the code |
| `GET /api/youtube/channels` | Read own channels using `mine=true` |
| `GET /api/youtube/uploads` | Page through an owned channel's uploads |
| `GET /api/youtube/analytics` | Named report, dates, optional owned `channelId` and `videoIds` |
| `GET /api/youtube/videos/:videoId` | Editable metadata of an owned video |
| `GET /api/youtube/videos/:videoId/processing` | Owned-video YouTube processing state, estimated progress and input dimensions in `data.processing` |
| `GET /api/youtube/playlists`, `/playlist-items` | Owned playlists and their entries |
| `GET /api/youtube/comments`, `/comment-replies` | Comments/replies on owned videos |
| `GET /api/youtube/jobs`, `/jobs/:jobId`, `/links` | Retained outcomes and AWIW/YouTube asset links |
| `POST /api/youtube/mutations/review` | Read and pin the actual `{action,input}` target without changing it |
| `POST /api/youtube/action-card/prepare` | Prepare a managed ChatGPT `{requestId,action,input}` review for a registered-video upload, video metadata/visibility, playlist action or reply |
| `POST /api/youtube/action-card/status` | Read the same `{cardId}` decision, progress and result without repeating its change |
| `POST /api/youtube/action-card/decide` | App-UI-only approval/denial from the person's card button |
| `POST /api/youtube/disconnect` | Clear local tokens and attempt revocation |
| `POST /api/youtube/client/remove` | Remove imported client and disconnect |

Analytics supports summary, daily, video comparison, audience retention and traffic-source reports. Dates are inclusive, up to 3660 days; `videoIds` contains at most 20 comma-separated owned IDs, exactly one for retention. Video rankings are bounded to 200 rows. Watch time is in minutes and average view duration in seconds. `no_data`, missing values and delayed/privacy-limited data do not establish a measured zero. No monetary scope is requested.

External changes are limited to video upload, selected metadata/visibility updates, playlist creation, entry addition/removal and comment replies. Local UI and ordinary MCP hosts retain `/api/mcp/operations/request` and local user approval. The managed ChatGPT full-App connection replaces those six local-approval tool entries with direct `awiw_youtube_action_prepare/get` cards. The person approves the exact action inside ChatGPT without opening local AWIW. Supported actions are `upload`, `video_update`, `playlist_create`, `playlist_add`, `playlist_remove` and `comment_reply`. Public uploads, public visibility changes and public replies require their own explicit card approval. The private-upload card also accepts `publishAt` to upload privately and go public at the reviewed time. For an existing never-published private video, send only `videoId` and `publishAt` to `video_update` to set or replace its schedule. Explicit `null` cancels and keeps it private. Read `item.schedule` via `GET /api/youtube/videos/{videoId}`. Video/comment deletion and deleting whole playlists are not exposed.

`/api/youtube/action-card/*` requires the internal approval bridge of the currently authenticated managed connection. `decide` is app-UI-only; its one-use capability is excluded from model-visible output and the ordinary gateway. These are protected endpoints, not an alternative way to authenticate ordinary API calls. Existing Host, Origin and request-header checks remain. An `approved:true` argument or serialized approval object is not execution proof. Changed remote metadata, Google account, conversation run, connection or upload asset invalidates approval. Pending cards expire after at most ten minutes or a server/connection restart. A chat's Always allow setting does not replace the person's card approval. OAuth registration, login and added consent remain unchanged.

Uploads accept only registered AWIW video assets and default to **private**. The general card requires explicit `privacyStatus`; the private shortcut fixes it to `private`. Successful uploads retain the AWIW asset ID and YouTube video ID link. Keep the original `requestId`, `cardId`/`operationId` and `jobId` after approval, timeout or restart. Unknown external outcomes are never automatically resubmitted with a new ID. Non-upload changes also require confirmation of the target ID and requested content; an unverified success response is followed by a read of that same target or retained as uncertain. Verification does not repeat the write. Reads retry only bounded transient failures; quota and permission errors are reported separately. Google quotas and project-specific upload restrictions still apply.

Disconnect clears local tokens before attempting Google grant revocation. Revocation can also affect other clients sharing this project's authorization; an unconfirmed revocation is reported. For external consent screens in **Testing**, Google can [expire refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration). Live authorization, reads and individually approved writes must be verified separately from isolated tests.

Uploads are limited to 32 GiB and sent in 8 MiB chunks. `308 Resume Incomplete` is handled without automatic redirect following. A validated `Range` determines the acknowledged byte position and `bytesSent`; invalid or non-advancing ranges are not success. A lost final response or uncertain outcome can trigger an empty `PUT` status query to the original encrypted session. This is neither file retransmission nor a new upload. Receiving 100% of the bytes, an entry/video ID appearing in YouTube's uploads list, and confirmed completion are distinct. Success requires a completion result matching the requested channel and visibility. Google's processing/playability can finish separately.

Processing queries are read-only and restricted to an owned video under the current account. They return Google's `uploadStatus`, `processingStatus`, `processingComplete`, estimated `processingProgress` and uploaded-file `sourceResolution`. Requests share a cache of at most 20 seconds per account/video. A card's top-level `processing` is optional, attached only to confirmed uploads and never stored in its journal. Query failure or a mismatched result becomes `status:unavailable`; it neither reverses transfer/approval nor starts another upload. A 4K source or general HD flag does not establish a playable 4K rendition. The API does not expose per-resolution readiness, so `ultraHdReady:null` and `ultraHdReadiness:"not_exposed_by_youtube_data_api"` remain explicit. Missing estimates or conflicting states are not guessed into completed processing.

The job journal retains up to 10,000 operations and 32 MiB, then refuses new changes rather than discarding old request IDs. Each approval-card journal is bounded to 1,000 cards and 16 MiB. Account replacement and disconnect are blocked during active changes. Playlist entry insertion and replies recheck the parent immediately before dispatch, but cannot eliminate remote races where Google provides no atomic parent condition.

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

For my signature, read saved signatures and their light/dark colours with `awiw_app_signature_list`, draw candidates with `awiw_app_signature_draw` (pen, penBold, script, callig, brush, logo) and keep one with `awiw_app_signature_save`; change colours with `awiw_app_signature_update`. `awiw_app_signature_stamp_image` stamps one registered image and saves a NEW PNG copy, keeping the original and its generation metadata (call once per picture for a batch); the copy records the placement and the colour used (`toneUsed`, `brightness`). For a video, put the same placement in `settings.watermark` `{enabled:true,type:"signature",signature}` with `awiw_app_video_edit_work_update`; the export draws it once for the whole video and `tone:"auto"` uses the average brightness of five scenes.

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
