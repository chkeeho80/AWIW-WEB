# Use AWIW from your AI chat (MCP)

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](local-mcp.md)

MCP (Model Context Protocol) lets an AI client call tools in another app. With it, an AI chat such as ChatGPT, Claude, or a local desktop AI app can work with your AWIW assets, composers, saved work, and management screens, **inside the permissions you grant**.

YouTube's full-app `awiw_youtube_*` tools share **Settings → YouTube**. Read tools provide status, owned channels/uploads, Analytics, video details, playlists/entries, comments/replies, retained jobs and asset links. OAuth login/client registration remains local and never exposes credentials. This Google connection is separate from clients' MCP OAuth access to AWIW. See [YouTube setup and permissions](api.en.md#youtube-account-and-channel-management).

YouTube changes are limited to uploads, video metadata/visibility updates, playlist creation, entry addition/removal and comment replies. **The managed ChatGPT full-App connection uses the approval cards below**, replacing the six local-approval mutation entries on that connection. Other hosts and local stdio retain `awiw_youtube_video_upload`, `awiw_youtube_video_update`, `awiw_youtube_playlist_create`, `awiw_youtube_playlist_video_add`, `awiw_youtube_playlist_video_remove`, `awiw_youtube_comment_reply` and their existing local AWIW approval policy. That route uses the same `approvalRequestId`, `awiw_operation_get`, then `awiw_youtube_job_get` with the returned `jobId`. Removing a playlist entry preserves the video. Deleting videos, comments or whole playlists is not provided.

> [!NOTE]
> This is different from **SYNAVIQUE**. SYNAVIQUE brings AI conversations *into* AWIW. MCP lets an AI conversation *outside* AWIW use AWIW's tools. AWIW must be running for either one.

Use the current in-app connection state and the connected server's discovery and describe responses for available tools and input formats. A historical test is not a guarantee for another client, mode or version.

## Call Reminique while you work

Select the small star on the right or press **Alt+Shift+R**. Drag it to either edge or hide it in Chat options. To bring it back, use the shortcut or **Memory map → Creative patterns → Call Reminique**.

Press **Enter** to send or **Shift+Enter** for a new line. Use **Esc** or Minimize to return to your work. Drafts and replies stay in the tab as you change workspaces. A dot marks a reply that arrived while the chat was minimized. Stopping a reply restores your draft. Reloading or closing the tab clears this chat. You can also clear it in Chat options.

The AI shown in the window receives your message, up to four recent exchanges with that AI, the workspace category and the interface language. Automatic references may add relevant patterns to creative requests. If the AI changes before sending, check the new connection first. Content already sent may remain with your subscription provider.

Use this conversation to discuss ideas. It creates no Synavique room and takes no actions on your work. It does not read the screen, files or drafts in other windows. **See my creative patterns** shows locally available automatic references even without a connected AI. This view stays out of the chat history sent to the AI.

## Reference creative patterns in the app

**Reminique → Memory map → Creative patterns → Automatic AI references** lets Synavique, Home, Director Film and Stories, and image, video and music writers use relevant summaries. For example, if you leave framing open, Home can consider the orientations you generated and those you explicitly picked. This feature never changes saved work or settings directly. Image analysis, translation and review stay independent of preferences.

Automatic references start on. Synavique shares the switch and topic exclusions. To skip a request, add “Ignore Reminique for this request.” Work continues without summaries when evidence is missing or unavailable. Subscription AI used in the app can receive summaries. Turning off **Share with external AI via MCP** alone keeps automatic references available in the app.

### Choices made for a specific project

Tell Synavique “I made vertical videos for Shorts.” Even if most recent videos were vertical, the app will only use that orientation automatically for Shorts or Reels requests. Choices made for a client or an experiment also stop being automatic defaults. The counts stay intact. “I deleted it to save space” is recorded as cleanup. Deleting or retrying something on its own never implies a dislike.

Open **Memory map → Creative patterns → Reasons** to review or disable this feature. It starts on. When recording and automatic references are both on, Reminique recognizes some short, direct explanations in Korean and English in new general Synavique messages. It skips messages with attachments and never scans old chats. It applies the latest explanation for each choice for 30 days. “I like vertical videos” lets regular trends apply again. In Synavique you can select a topic manually with **Once**.

When a reason appears under the composer, use **Forget reason** to remove it. You can also forget individual entries on the map. Your selected AI receives your original chat as usual. Forgetting a reason leaves that chat intact. Moving the conversation to Trash suspends the reason and permanently deleting it removes the reason. Reminique links a category to the source message. External MCP summaries omit reasons and the values they limit.

### Occasional questions from Reminique

Choose **Reminique → Auto across app → Suggest one idea** in Synavique to allow an occasional question after a reply. Reminique stays quiet with **Quiet reference** (the default) or **Once**. To keep suggestions without questions, turn off **Memory map → Creative patterns → Reasons → Occasional questions**. Turning off recording, automatic references or reasons also stops questions.

For example, Reminique may ask about a change from landscape to portrait when that pattern was used in a creative request. Both periods must have a majority on at least three active days. It can also ask when you say “I deleted that video” or “I remade that picture” without giving a reason. Deleting a file alone never triggers a question. Reminique holds off when you are typing, indicate urgency, already gave a reason or received a question from the AI.

Answering is optional. Selecting a reason links it to this chat for 30 days. Neither the question nor the button selection is sent as a new AI message. Across all rooms, Reminique waits one day after an answer, seven days after an unanswered question and at least 14 days after **Skip**. **Stop asking** turns questions off until you enable them again. Skipping a question never changes your preferences.

### Our conversations

Choose **Memory map → Creative patterns → Our conversations** and select a light to see how you responded that day. **Adapt to my responses** starts on. Reminique considers the last five days with a response within 90 days. A pattern needs three days with the same response. Repeating it in a day counts once. Days with mixed responses count toward neither pattern. Reminique does not infer mood or count silence as a response.

- If you often give reasons first, Reminique waits two days after the last explanation. If you often skip, it waits 28 days after the last skip. While either pattern holds, it only asks about changes in your creative work.
- If you often answer, questions sound warmer and Reminique explains how it will use your answer. Your question settings and minimum waiting times always apply.

**No questions today** pauses questions in every room until midnight on the computer running the app. With recording, automatic references and reasons enabled, you can also send “No questions today” or “You can ask again now” as a standalone message in a general Synavique chat. The selected AI receives that message as usual.

Each reaction stores only a link to the message, the response type and the time. This history stays out of AI requests and external MCP results. Turn adaptation off to stop recording new reactions and use the standard intervals. **Reset reaction history** clears reactions even in Trash. Chats, reasons, today’s pause and the standard waiting times stay intact.

## Use Reminique from an external AI

With **Full app use** you can ask an AI to plan a film in your usual style. When the AI calls `awiw_reminique_context`, it receives recent patterns across active days and any supported changes from the previous period. The host decides whether to call the tool. You can ask it to check your AWIW Reminique video patterns first.

Short discovery queries such as `my usual video style`, `creative preferences` and `Reminique` can find the tool. If you ask for a landscape video in your usual style, the AI can exclude framing and check only duration and sound. Search AWIW activity for `Reminique` to check whether the AI called the tool. A completed call can return no patterns if there is nothing to share.

**Reminique → Memory map → Creative patterns → Share with external AI via MCP** starts on. Turn it off to keep automatic references within Synavique. Pausing recording or turning off automatic references in Synavique also stops external reads. Hidden and excluded topics are omitted. Earlier summaries may remain in the external chat.

This tool reads one domain at a time. It exchanges no chat text, project titles, files or paths. Other tools retain their existing asset permissions. On gateway connections, discover the tool with `awiw_app_discover` and call it via `awiw_app_read`. Choose one `domain` from `video`, `image`, `music`, `character` or `medium` (types of work).

## Approve YouTube changes through a ChatGPT card

The **AI use / altered or synthetic content** argument is named **`syntheticMedia`**: a top-level argument for `awiw_youtube_private_upload_prepare`, or `input.syntheticMedia` for `upload` and `video_update` in `awiw_youtube_action_prepare`. `true` means Yes and `false` means No, mapping to YouTube's `status.containsSyntheticMedia`. It is separate from the `madeForKids` audience declaration. Omission sends no declaration on upload and preserves the current value on edits. Review the choice and the before/after values in the approval card. Read an existing declaration through `awiw_youtube_video_get` at `item.status.containsSyntheticMedia`; an absent property means not reported, not No.

If ChatGPT's tool arguments lack `syntheticMedia`, its tool definition may be stale. **Restart the MCP connection with the current code, Refresh that connection in ChatGPT, then inspect the arguments in a new conversation.** Mentioning AI use in a title, description or tag does not send this declaration. Refreshing metadata or preparing a card does not execute an upload or update.

Card errors report `operation` and `stage` to distinguish input validation, the server request, and response validation. Known account, permission, asset and quota failures retain safe cause codes without exposing provider prose, private paths or credentials. A preparation `requestId` is not its `cardId`. If preparation returned no card ID, do not pass the request ID to `get`: correct the cause, then inspect preparation with the same request ID and identical arguments. After an unconfirmed decision, read the same card/job; never repeat approval or automatically create a new upload.

On the managed ChatGPT full-App connection, call `awiw_youtube_action_prepare` with `{requestId,action,input}`. Supported actions are `upload`, `video_update`, `playlist_create`, `playlist_add`, `playlist_remove` and `comment_reply`. Preparation does not execute a change. The person reviews the exact channel, target, before/after content and visibility, then approves that action in the card, including from a phone without opening local AWIW. Public uploads and public visibility changes require their own explicit card approval. Uploads accept only existing registered AWIW video assets; the general card requires an explicit `privacyStatus` of `private`, `unlisted` or `public`.

Use `awiw_youtube_action_get` to read the same `cardId` decision and `jobId`. The decision tool, `awiw_youtube_action_decide`, is app-UI-only and is not available to the model or the ordinary tool gateway. A hidden one-use capability binds the current authenticated managed connection, conversation run, Google account and full review. An `approved:true` argument, serialized approval object or ordinary HTTP request is not approval. A changed target, review, account or upload file invalidates it. Pending cards expire after ten minutes or a server/connection restart. `Always allow` does not replace the person's card approval.

Keep the original `requestId`, `cardId`/`operationId` and `jobId`. Repeated approval does not create another job, and interrupted, restarted or timed-out changes are not automatically re-executed. Only `complete` with `changeExecuted:true` confirms success; mismatched or unverified target/results remain failed or uncertain. AWIW and its managed connection must remain running on the PC. Initial Google connection and added OAuth consent retain the existing **Settings → YouTube** flow. Hosts without card/app-only-call support receive no authentication bypass.

## Real private uploads through a ChatGPT card

On the managed ChatGPT full-App connection, call `awiw_youtube_private_upload_prepare` to show a review of an existing registered video, owned channel, title, description, tags and audience. Optional `madeForKids` is `true` for made for kids or `false` for not made for kids. When omitted, the card shows not specified and the upload sends no audience declaration. Do not infer a choice for the person; an explicit value is part of the immutable approval. The person presses **Approve private upload** in the card to enqueue that exact upload without opening local AWIW. Omitting `publishAt` keeps the upload private. For scheduled public release, supply a future date and time such as `2030-02-01T09:00` (an omitted offset means KST), or use an RFC 3339 timestamp with an offset. The approval card displays the KST release time. For an existing never-published private video, call `awiw_youtube_action_prepare` with `video_update` and only `input.videoId` and `input.publishAt`. A new time replaces the schedule. Explicit `null` cancels it and keeps the video private. Read the current `item.schedule` through `awiw_youtube_video_get`. The separate `approval_probe` tools below never authorize a real upload.

Only hidden component metadata carries the one-use capability. The server binds it to the current authenticated managed run, full review, file fingerprint and Google connection, then revalidates at approval and native admission. Preparation never starts an upload. Pending reviews expire after ten minutes or a connection restart.

Track the same `cardId`/`operationId` and returned `jobId` with `awiw_youtube_private_upload_get`. Uncertain outcomes and restarts never automatically create another upload; inspect the original card/job before any new request. Success requires a confirmed private result. This upload shortcut and the general action card are separate requests; do not prepare the same upload through both.

Progress `bytesSent` measures bytes acknowledged by Google, not merely read from disk or scheduled to send. `308 Resume Incomplete` is handled manually, with a validated `Range`, to continue the same session. A lost response can trigger an empty `PUT` status query to the original session; it does not resend file bytes or start another session. Receiving 100% of the bytes is distinct from confirmed completion. An entry, title or video ID appearing in YouTube's uploads list does not prove the file finished transferring. The card completes only after a verified Google completion result.

After transfer, use `awiw_youtube_video_processing_get` with an owned `videoId` to read **YouTube processing / processed / processing failed**. Both general and private upload cards can attach the same optional `processing` state. A failed processing query does not undo confirmed transfer; `processing.status:unavailable` means only that processing status could not be checked. Processing progress/time-left are Google's estimates, and absent or conflicting data do not establish completion. A 4K `sourceResolution` or `definition:hd` does not prove a playable 2160p rendition is ready. YouTube Data API does not expose per-resolution readiness, so `ultraHdReady` is always `null` and `ultraHdReadiness` is `not_exposed_by_youtube_data_api`. Check actual 4K playback availability in YouTube's player/Studio.

## ChatGPT approval card test

The managed ChatGPT full-App connection additionally exposes `awiw_youtube_approval_probe_prepare` and `awiw_youtube_approval_probe_get`. They show a private-upload review for an existing registered video and owned channel. **Test approve / Deny records a test decision only. No video is uploaded.** This test is neither approval for a real change card nor proof of a completed remote upload.

The app-only decision tool consumes a hidden one-use capability excluded from model-visible output. An `approved:true` argument cannot approve a request. Reviews bind the current managed connection run, channel, asset fingerprint, title, description and tags. They expire after ten minutes or a server/connection restart. Repeating the same decision creates no new operation. Read the original `probeId` after an uncertain response; prepare a new test card after reconnecting.

Refresh the app's cached tool list if needed. Rendering and app-only calls depend on host support; a missing card or disabled button never bypasses local approval. This test requires the existing Google upload preflight permission and never returns credentials. It tests AWIW card consent, not a signed native ChatGPT human-approval assertion.

## Choose a connection

The full app connection includes Character reads, variants, candidate generation, reference preparation and saved correction attachment. Read the Character catalog for the chosen environment before generating. UI and MCP share generation settings and save services. Keep the original request ID when checking a job: reconciliation saves and attaches its completed result without starting another generation. Inspect the actual image before approving a reference.

AI Influencer creation is also available through the full app connection. For example, ask for a portrait video of a saved character waving and saying “Good morning.” Use `influencer_catalog` to inspect the current environment and options, then `influencer_work_create/get/update` to author the saved character, scene, dialogue or lyrics, sound and output settings. `influencer_preflight` previews the actual prompt, approved references in Picture order and readiness without generating. The existing `influencer_production_generate/get/stop/select` tools execute, recover, stop and select results; common media tools show the completed video. The in-app chat and external MCP clients share the same production service and retain their existing permission checks.

SYNAVIQUE and the dedicated AI Influencer chat use the current app's attached local `awiw_synavique_app` connection. Other globally configured AWIW connections can point to different installations and data and should not replace it. Tool availability does not replace the client's existing per-call permission checks.

| You use | How it connects | Notes |
| --- | --- | --- |
| A **local desktop AI app** (Claude Desktop, Codex, Gemini CLI, other STDIO apps) | The app starts AWIW's MCP program on your PC | No tunnel or online service needed |
| **ChatGPT** on the web | OpenAI's official Secure MCP Tunnel, managed from AWIW | Windows x64 for the managed tunnel |
| **Claude** on the web | Remote MCP with OAuth through a temporary Cloudflare address or a Tailscale address | Windows x64 for the managed connection |
| **Grok** on the web | Reuses the same remote connection as Claude | Approval is separate for each service |

AWIW's normal address, `http://127.0.0.1:4173`, is the app's internal address. It is **not** an MCP endpoint. Remote connections open a separate, restricted listener and expose only that.

## Local desktop apps

1. In AWIW, open **Settings → AI connections → Desktop MCP apps** and pick your app.
2. Copy the generated configuration. AWIW fills in the real program path, MCP file, working folder, and port for your running copy, so do not use the placeholder below as-is.
3. Add it to the app's MCP settings. **Add an entry; do not overwrite the whole settings file.**

The following is a generic STDIO shape, not a read-only permission preset. Use the configuration generated by AWIW for your client and chosen permissions:

```json
{
  "command": "node",
  "args": ["<path-to-AWIW>/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173"]
}
```

| App | Where to register it | Then |
| --- | --- | --- |
| Claude Desktop | **Settings → Developer → Edit Config**, under `mcpServers`, name it `awiw-local` | Fully quit and reopen the app, then check the connected tools |
| Codex | **Settings → MCP servers**, or a `[mcp_servers.awiw-local]` entry in `~/.codex/config.toml`; see [official MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) | Restart the connection and check the tool list |
| Gemini CLI | `~/.gemini/settings.json` under `mcpServers` | Restart it and run `/mcp` to see the status |
| Other STDIO apps | The app's own STDIO server settings | Approval rules differ by app |

If you move the AWIW folder or change its port, copy the configuration again and update the app's entry. After updating AWIW's MCP code, disconnect and reconnect the app so it starts the new process.

Before anything else, try a read-only request such as *"List my AWIW environments."*

## Permission levels

Connection and permission are separate. The connection decides **how** the AI reaches AWIW; the permission decides **what** it may do.

- **Planning, read-only (`planning-readonly`).** The server itself restricts registration to tools for reading environments and runtime state, browsing Model Hub bundles, and searching and validating nodes and workflows. Inspect the current connected tool list. It cannot generate, save, download, install, or change settings. The managed ChatGPT tunnel and the Claude `/mcp` address start here.
- **Image create.** An optional switch (off by default) adds tools to check the image recipe, generate **one** image, check the job, and save that result as an image asset. It does not include downloads, installs, arbitrary workflows or file paths, deleting or overwriting assets, or the Director.
- **Full app use (`app-use`).** Enables the implemented full-app operations, including management and local console commands. The registered gateway tools discover operations and their input formats; the small gateway tool count is not the number of available features. Hosted-chat confirmations follow that client's permission policy; direct local STDIO keeps AWIW's existing approval path (see *Safety*).

A model being ready does not prove that generation will succeed or fit your GPU's memory.

## ChatGPT on the web

AWIW manages the local tunnel; the OpenAI side is set up by you.

1. In the OpenAI Platform's **Tunnels** page, create or choose a tunnel and confirm the organization and ChatGPT workspace. Creating or editing a tunnel requires **Tunnels Read + Manage**; selecting and running it requires **Tunnels Read + Use**. Custom MCP access also depends on your ChatGPT workspace policy.
2. Prepare a **Tunnels Read + Use** key. Do not use an Admin key for long-running connections.
3. In AWIW, install the official client, enter the tunnel ID and key, run the check, and start it.
4. In **ChatGPT Plugins**, add a custom MCP, choose the **Tunnel** connection, enter the same ID, and name it **AWIW**. Then call a read tool in a chat.

In Settings, **OpenAI tunnel** is the remote ChatGPT / Codex tunnel path; **Codex local connection** configures this PC's app or CLI through stdio. The top-right **Connection guide** covers first setup and key replacement. Paste the secret key value created in [Runtime API keys](https://platform.openai.com/settings/organization/api-keys) into **Tunnel secret key (API key)**. Select the existing tunnel's organization and use Restricted, Tunnels Read + Use.

No official expiry lookup with only the runtime key's minimum permissions has been verified. **Key expiry record** lets you record the date or no-expiry setting shown by OpenAI. The inspector counts local calendar days; an unknown date is not no expiry. This is a user record, not provider-verified validity or authorization, and it never disconnects or extends a key. Update it while connected without entering the key again. A replacement key starts with an unknown expiry unless a new record is supplied. Session-key records disappear with the session; saved-key records stay alongside the corresponding encrypted credential.

Keep these distinct: *the app responds*, *the tunnel is running and ready*, and *a real tool call worked in ChatGPT*. A ready tunnel does not prove the last one.

By default the key stays **in memory for the current session only**. If you choose to remember it, AWIW stores it encrypted for your Windows account only. **Auto-connect when AWIW starts** needs that saved key and never stores the session key on its own. After changing the tool set, **Refresh** the connection in ChatGPT and open a new chat.

Follow the [official Secure MCP Tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) for current Platform and ChatGPT setup. AWIW manages its own local client; do not start a second client just to follow an example command.

## Claude on the web

Open **Settings → AI connections → Web service → Claude web** and choose how to connect:

| Option | Address | After restarting AWIW |
| --- | --- | --- |
| **Temporary address** (Cloudflare Quick Tunnel) | No account or domain needed | A new address is issued and earlier approvals are discarded; register and approve again |
| **Same address** (Tailscale Funnel) | Needs the Tailscale app, a sign-in, and HTTPS/Funnel allowed for this PC | The same address returns; approvals come back only if you turned on **save external-service approval on this PC** |

Only the MCP and sign-in listener is exposed, never AWIW's screens or its main port. Authorization uses the standard authorization-code flow with PKCE. **You grant access by approving the request on your local AWIW screen**; check that you just started it. You never type a password into AWIW, and you never copy a token. Stopping the connection closes the listener immediately. Saved approvals last **at most 30 days**.

With both saved approval and automatic start enabled for Tailscale, an unexpected exit of a previously healthy sharing process retries the same address and saved grants after 5, 15, 30, 60 and 120 seconds, up to five attempts. A connection healthy for at least 60 seconds receives a fresh retry budget. Manual Stop, settings or address changes, and permission, authorization or protocol faults halt recovery. Quick Tunnel is excluded. Recovery never replays generation, uploads or other tool actions.

Connection details show **Auto reconnect** and **Last interruption**. The local data directory's `ai-connections/remote/connection-events.jsonl` retains exit times, codes, signals, recognized cause categories and retry outcomes, capped at 128KiB and 1,000 records. Tokens, addresses, tool arguments and raw process output are excluded. A direct cause remains unknown when the available exit information does not establish it.

**Approval** reflects a valid grant for the selected service, address and current permissions. **Call** reflects a successful actual tool reply on that connection; another service's grants and readiness probes do not count. ChatGPT's **In ChatGPT** and **Actual call** use real catalog/call replies from the currently owned tunnel, rather than checking installation in ChatGPT's plugin administration. A new tunnel needs fresh call evidence. These checks do not certify completion of an entire generation or upload job; query that job separately.

### Register and test the connection

1. Save your selected connection settings in AWIW and start the connection. Wait for **tunnel → DNS → HTTPS** checks to finish. The three checks have a combined waiting limit of up to seven minutes; other preparation can add time. A failure shows the stage and stops the connection.
2. In Claude's custom connector settings, add the displayed HTTPS **`/mcp`** address for planning reads and choose OAuth/sign-in when offered. Do not paste the main AWIW address or manually copy a bearer token.
3. Keep the OAuth page open and return to AWIW. Check that the pending request matches the service and permissions you just selected, then approve or deny it locally. Return to Claude to finish connecting.
4. Check the discovered tools, then make a real read call such as `awiw_environments_list`. HTTPS readiness, OAuth approval, and a successful client call are separate checkpoints.
5. To enable image creation or full app use, stop the connection, choose the permission, save, and restart it. Register the displayed **`/mcp-image`** address as the separate image/full-app connector and approve its requested scope. The original `/mcp` address remains planning-only.
6. Stop the connection when finished. Temporary addresses require registration again next time. Tailscale can reuse an unexpired saved approval if you explicitly enabled saving it.

Use **Node.js 24 LTS** for this feature. Some Claude plans allow only **one custom connector**, which can prevent registering a read-only address and an image address at the same time.

## Grok on the web

Grok uses the same remote connection as Claude and needs its own approval. Select **Grok web** in AWIW without restarting a working shared connection. Add the displayed URL under Grok Connectors, complete OAuth, approve the matching request in AWIW, then select AWIW in a new chat and make a read call. The recorded full-app test used `/mcp-image` with app-use permission; it does not establish that every Grok mode or the planning-only connector was tested. The 2026-10-20 record covered registration and a Comfy-status read in that particular test. Check reading, generation, media presentation and restart recovery separately on the current connection; one successful request does not validate every Grok mode or operation.

## Safety

- Delete, download or install, external upload, and shell-type actions use the protected execution path. In hosted chat connections, the client submits the exact registered operation and its arguments; no second approval click inside AWIW is needed.
- Whether a tool-permission prompt appears follows the chat service's **Ask / Always allow** policy. Always allow can skip a prompt. AWIW records the client-submitted request; it cannot prove a particular human click or chat message.
- A model cannot approve itself by sending `confirm: true`; the input is ignored.
- Results of protected actions are kept as receipts you can look up. If a reply gets lost and the result is uncertain, check the original item instead of starting the same action again.
- Direct local STDIO connections keep the existing default: protected actions wait for your approval inside AWIW.

### If a generation or save reply is lost

After a single image finishes, `awiw_image_output_preview` (or `awiw_image_advanced_output_preview` for advanced requests) shows the AI the exact output before saving, as a preview of at most 768 pixels per edge; it registers nothing. Keep the original lowercase UUID `requestId`. For single-image creation, read `awiw_image_job_get` with the original environment and request ID before retrying the same request. Do not issue a new ID while the result is uncertain: generation or saving may already have happened. Deduplication only covers retained job records; an old missing record does not prove that nothing ran. Cancelling an MCP wait does not undo accepted generation.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| The app shows a tunnel as ready, but the chat sees no tools | Registration, permissions, or the chat's tool list. Use **Refresh** and open a new chat. |
| The Claude or Grok connection stopped after a restart | With the temporary address, register and approve again. With saved approvals, check that they have not expired. |
| A tool says it needs approval | Confirm it in the chat. A denial is not worked around. |
| Generation fails | The model, runtime, or Comfy environment is not ready. Check **Comfy → Launcher** and **Model Hub**. |
| A key stopped working | Keys and their expiry are managed by the provider. Replace it there. |

## Civitai image browsing

The full app connection can browse homepage Featured Images, your saved Curate feeds and registered collections. Discover `awiw_civitai_curate_featured_query`, `awiw_civitai_curate_feeds_list` or `awiw_civitai_curate_collections_list`, then query a bounded image page. Use `awiw_civitai_image_results_get` with selected image IDs to inspect actual pixels, and `awiw_show_media` to present them. Listing metadata alone is not visual inspection. Current content ratings and online-preview settings still apply; browsing does not edit feeds, register assets or download models.

## Music Video production

Use Music Video production through the existing full-app `app-use` permission. No separate Creative permission or new authentication is added. If the tool list is stale, refresh it, discover `awiw_music_video_` operations with `awiw_app_discover`, and follow their current input schemas from `awiw_app_describe`. Ordinary Video tools do not handle Music Video work.

1. Check available functions and their sequence with `awiw_music_video_capabilities`, then choose a prepared model and environment from the existing Video catalog. `awiw_music_video_status` reports the optional local writer and an independent `lyrics` alignment profile. Find saved work with `awiw_music_video_works_list`, or inspect a saved song with `awiw_music_video_source_get` and create work with `awiw_music_video_work_create`.
2. Read the current revision and operation state with `awiw_music_video_work_get`, and the needed scene ranges with `awiw_music_video_scene_get`. Set generation options, approved character references and the timeline with `awiw_music_video_settings_update`, `awiw_music_video_cast_set` and `awiw_music_video_layout`.
3. Apply scene prompts and direction authored by the external AI with `awiw_music_video_work_update`. If choosing the existing local writer in a prepared environment, preview a plan with `awiw_music_video_plan` and apply only that issued plan with `awiw_music_video_plan_apply`, or write scene prompts with `awiw_music_video_scenes_write`.
4. Generate the needed cuts with `awiw_music_video_generate`, choose takes with `awiw_music_video_take_select`, then use `awiw_music_video_save` to save the selected cuts with the original soundtrack in the app-managed output folder. The optional `awiw_music_video_produce` pipeline retains the current plan or uses the local writer if planning is needed, then generates and saves. Successful generation, assembly or saving does not automatically approve identity, acting, lip-sync or sound quality.

Read lists and long fields in bounded pages or ranges. If a creation reply is lost, keep the original UUID `requestId` and look up its `creationRequestId` and work state first. Repeating work creation with the same ID and arguments recovers the existing work even after a restart; do not issue a new ID while the outcome is uncertain. For other changes, read the latest work revision and operation state to establish what completed before proceeding. `awiw_music_video_stop` requires the exact current `operationId` and revision. Cancelling an MCP wait does not cancel accepted generation.

This connects external AI calls to existing production functions. It does not add a Music Video chat UI or the deferred AI editing feature, or change the scope of new Radio Drama production.

### MV lyric subtitles

The Finished tab has a compact subtitle inspector: no subtitles or burn into MP4, bundled Pretendard/MaruBuri/SUITE/Kim Jung Chul Handwriting fonts, style, material, size and position. Preview, SRT/WebVTT and MP4 use the same current song-bound lyric cues. Captioned exports are separate MP4 files; existing films remain available. Font, material and motion changes do not regenerate scene clips.

- `awiw_music_video_subtitle_fonts`: read bundled font IDs and preview URLs.
- `awiw_music_video_lyrics_find`: automatically align the original recording and captured lyric text with `qwen3-forced-aligner-0.6b`. Check `status.lyrics.ready` and prepare the same-ID bundle separately in Model Hub if needed. Distinguish `modelReady`, `runtimeReady` and `maxDurationSeconds`; the current alignment limit is 180 seconds. This call neither installs/downloads the model nor generates scenes. Poll the original operation with `work_get`, then inspect line/section timing and `timingBasis`, `alignmentVersion`, `wordCount` and `quality` with `lyrics_get`.
- `awiw_music_video_subtitles_get`: return UTF-8 content and filename for `workId` and `format:'srt'|'vtt'`, without rendering or changing settings.
- `awiw_music_video_lyrics_timing`: correct existing line times using current `workId,revision,sourceRevision` and `lines:[{index,start,end}]`. Indices are zero-based in the complete `lyrics_get` line list; times are seconds on the original recording. Invalid line order, out-of-range times, duplicate indices, a changed recording or active production are rejected. Text, scene plans, takes and existing finished files are preserved.
- `awiw_music_video_subtitles_update`: save the current revision and common `subtitles:{mode,fontId,preset,material?,fontSize,position,placement,fadeIn,fadeOut}`. Mode is `off`/`burn`, preset is `clean`/`cinema`/`stage`, size is24–80 at1080p. Font IDs are `pretendard`/`maruburi`/`suite`/`kimjungchul`. Position is `bottom`/`center`/`top`/`custom`; custom `placement:{x,y}` uses normalized video coordinates within0.05–0.95. Fades are0–2 seconds. Then use the existing `awiw_music_video_save` operation to export.
- `awiw_music_video_scene_subtitles_set`: replace one scene’s partial override using `workId,revision,sceneId,subtitles`. Only supplied fields override common defaults. Null or an empty object restores inheritance. Mode off hides that scene; burn enables it even when common mode is off. `scene_get` returns `subtitleOverride` and resolved `subtitles`.

The scene inspector supports individual visibility, font, placement and fades, with dragging on the actual video. A lyric continuing across a cut does not restart its fade. Splitting inherits settings on both sides; merging keeps the earlier scene’s settings. A new layout does not reuse old scene overrides. Sidecars respect explicitly hidden scenes; fonts, placement and fades apply to MP4 only.

Text **material** and **motion** are independent. Optional `material:'plain'|'gold'|'ink-paper'` defaults to the existing plain caption. Gold retains its metallic gradient and texture throughout the readable hold. Ink-paper places a soft warm paper wash only behind the ink text. Choosing a material alone does not add particle motion. A scene can override material or inherit it from the common settings.

Experimental motion effects use optional `effects:{enter,exit,intensity,color?}` in common or scene settings. Entrance/exit IDs are `none`, `light-trails` (curved light trails converge into letters), `light` (the original light particles), `sand`, `embers` and `ink`; intensity is0–1 and color is optional `#RRGGBB`. Omitted color uses each effect’s default. `fadeIn`/`fadeOut` also set transition durations; zero is instantaneous. Selecting a new effect in the editor sets its duration to0.6 seconds only when it was zero. MCP callers should specify their intended durations. Individual nested scene fields inherit common values; explicit none disables an inherited transition.

`awiw_music_video_subtitle_effects` reads registered materials, effects, defaults and experimental limits. The renderer shapes the selected Korean font once and uses the same deterministic RGBA calculation for preview and MP4 without regenerating scene takes. These are stylized2D effects; SRT/WebVTT and YouTube soft captions do not carry them. Large text is bounded by a2,097,152-pixel mask and4096-pixel side limit; exceeding a limit fails with size guidance. The registry and frame renderer can be extended with additional effects.

Automatic alignment sends the original recording and captured lyrics to the model, excluding section tags such as `[verse]`. Returned word timestamps map back to the original lyric lines and sections. It does not divide ASR text across ten-second windows or interpolate missing line times. Missing text, collapsed timestamps or other invalid output fails while preserving earlier timing. An unavailable model or unsupported duration is rejected before admission; cancellation, recording changes and failures also preserve existing analysis. Recovery/word counts in `quality` describe processing, not singing-alignment accuracy.

Lines still problematic after automatic realignment are repaired only when actual word timestamps from a prepared `whisper-large-v3-turbo` strictly match the original text. A missing model or insufficient match fails while preserving earlier timing; ASR text does not replace lyrics or become proportionally divided timestamps. When used, `quality.asrRepairCount` (0–8), `repairModelId:'whisper-large-v3-turbo'` and `repairMethod:'asr-word-timestamps'` identify this evidence. These records do not guarantee accuracy against the singing.

Click a lyric's time range in the scene inspector to correct its start/end or use the current playhead. Only corrected lines receive a manual-correction record. Successful automatic reanalysis replaces earlier timing, including manual corrections; opening a work does not recompute old analyses. Corrections update preview, SRT/WebVTT and the next MP4 export without modifying an existing completed MP4.

Missing or stale lyric timing blocks sidecar downloads and subtitle rendering while existing films remain playable. Forced alignment is still a model estimate: sustained notes, accompaniment, pronunciation and overlapping vocals can cause errors. Compare against the actual song; word-by-word karaoke is not provided. SRT/WebVTT carry text and timing, not MP4 fonts, materials or motion. They can be separately supplied to YouTube; automatic caption uploading is not added. Original fonts, sources and their individual licenses ship in `resources/fonts/mv-subtitles/`. Kim Jung Chul Handwriting retains Junglim Architecture’s own license and its unchanged official PDF.

Video `upscale_catalog` exposes per-engine output modes, readiness and limits. Video `project_export` and Edit `settings.upscale` accept `target`, defaulting to `2x`; only RTX VSR supports `4k`. 4K preserves the original aspect ratio inside a 3840×2160 canvas with centered black padding. Enlargement is bounded to 1–4×, input to 4 megapixels, duration to one hour and FPS to 60. RTX uses frame-bounded memory; SeedVR2 keeps its whole-clip limits. There is no automatic engine fallback, silent downscale, HDR or frame generation.

## What the screen does, the AI can do (2026-12-15)

- Director canvas: `awiw_canvas_apply` takes a piece out of a video (`clip`), makes a picture sharper (`larger`) and puts an earlier take back (`take`); canvases can be renamed, moved to the trash, restored and deleted for good; a card can be kept in the library, a voice kept as a character's own, and lip sync checked, prepared and made (`lipsync` on `awiw_canvas_make`). Passing a result as checked and approving stages stay with the person. Deleting for good counts first and deletes with `confirm: true`.
- Edit › Image colour: the `photo` step of `awiw_app_postprocess_transform_preview`/`save` applies the Color panel with the screen's own math (exposure, brightness, contrast, highlights, shadows, temperature, tint, saturation, vibrance, sharpness, vignette, -100 to 100). The screen's filter presets run in the browser only; looks come from LUTs.
- `awiw_comfy_memory_release` unloads the models ComfyUI keeps while it is idle (the Release models buttons of Image edit, Music and Video).
- Settings › New version: `awiw_app_update_read` and `awiw_app_update_check`; `awiw_app_update_apply` installs only after the person approves.
- Synavique management: read a talk (`awiw_synavique_talk_read`) and choose the AI models and reasoning levels of a talk or of new talks. read how much of each AI subscription is left (`awiw_synavique_usage`; Grok shows it only in its own /usage panel, so it stays empty), check the AI CLIs for new versions (`awiw_synavique_cli_updates`) and update one (`awiw_synavique_cli_update`, the way it was installed: npm, winget or its own updater; the owner confirms). Sending messages and project folder, CLI path and permission settings stay on the screen.
- Library › Model classification: `awiw_app_model_classification_get`/`set` (auto, creative with purposes, auxiliary, unknown; saved against the revision read).
- My signatures: make one from a library picture (`awiw_app_signature_from_picture`, logo or shape) and delete one (`awiw_app_signature_delete`, owner approval). Typed-text signatures need the browser's fonts and stay on the screen.
- ComfyUI: Start with AWIW on/off, a custom node's changes, RTX upscale readiness and Prepare, retry a failed Model Hub download. Updating one node is `comfy_management_review` nodes-update with that node.
- Civitai › Curate: reorder the registered collections (`awiw_civitai_collections_reorder`).
- Character: face similarity read, prepare and score, body outline compare, back view check (Synavique AI), and permanent delete review and confirm (trash first; confirming needs owner approval). Automatic reference picking is the scoring tools plus `character_reference_approve`. Character packs move files and stay on the screen.
- Director canvas: arrange in `apply`, clear unused cards and files (`clear`, counts first), sweep leftover files (`sweep`), place a lyric line (`line`), choose and answer faces on a cast card (`cast`). Asking another AI inside the canvas (/ask) is left out: the calling AI plans itself.

## Client capability limits

### Action required and failure history

Tasks opens **Action required** for file/environment/folder recovery, resumable downloads and unconfirmed results. Running, queued and recently completed work is shown separately and is not added to the action-required badge. The Tasks screen contains only current work and actionable checks, without action/recent/earlier history tabs. Read past failures in **Activity**, using its status, date and category filters. Closing a reviewed task retains its original Activity outcome, errors and output files; neither classification nor dismissal infers success.

A server-control call can interrupt its own MCP response. When a later local app owner has started, prior interrupted calls with the exact `awiw_app_runtime_restart`/`stop` identity and matching `app · restart`/`stop` effect are failure history, not pending requests. `taskFollowUp:'later-start-observed'` and `taskFollowUpAt` describe that later observation; they do not assert this particular call succeeded. Details explain there is nothing to execute or cancel. Original status/errors/dismissal stay unchanged. This exception does not apply to new uncertain calls in the same owner or other writes such as upload/generation. Known ordinary generation/edit/export failures and untyped legacy failures are not environment-repair tasks.

`activity_query` and `activity_list` accept `taskPeriod: "current" | "recent" | "earlier" | "all"` with `view: "tasks"`. Default `current` is recovery/result checks plus ongoing work; `recent` and `earlier` are ordinary failure history. `counts.actionRequired` (also `attention`) excludes both running work and failure history; `counts.recentFailures` and `counts.earlier` count those history sections separately. `taskAttentionReason` explains the recovery/check classification. `taskPolicy.attentionMeaning:'action-required'` and `failureHistorySeparated:true` identify the new policy. Use `view: "history"` for every retained outcome, including resolved and dismissed records. Verified, complete preparation of the exact same source can retire its older warnings from Tasks without rewriting the recorded failures. Another source's success or an incomplete scan is not recovery evidence. Similar failed MCP calls are grouped by function, authenticated connection and response code only for display; they are not merged operations or verified retries. Interrupted MCP responses are unconfirmed results, so check the original work before submitting again.

Available tools and media presentation depend on the selected client, permissions and prepared runtime. Confirm the current connection with a small call before a longer task. Successful discovery, accepted execution and creative result quality are separate observations.

---

[English guides](README.en.md) · [SYNAVIQUE](synavique.en.md) · [Support and requirements](current-support.en.md) · [Data and backups](user-data-backup.en.md)


### Gemini web

Choose **Settings → AI connections → Gemini web**. This reuses the existing HTTPS owner and address; each service needs its own OAuth approval. The approval and successful-call checks use current, resource-scoped Gemini evidence, not shared approval totals or Claude/Grok calls. Gemini CLI remains a separate local STDIO option.

Open Gemini's **Customise → Connectors → Custom apps**. Keep an existing AWIW connector at the same URL, or register the App features URL for a new connection and review any matching OAuth request in AWIW. Start a new **Tasks (Spark)** thread, select **@AWIW**, and ask for a read-only status query first. Ordinary Chat mode may expose different tools for the selected account or model. Successful reads do not establish that generation, previews or protected writes work. Availability varies by account and region; consult [Google's setup guide](https://support.google.com/gemini/answer/17209137?hl=en).
