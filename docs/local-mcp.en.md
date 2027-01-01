# AI partners and MCP

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](local-mcp.md)

MCP (Model Context Protocol) lets an AI client call tools in another app. With it, an AI chat such as ChatGPT, Claude, Grok, Gemini or a desktop AI app can work with your AWIW library, Create tabs, Director canvas, ComfyUI and Civitai screens, **within the permissions you grant**.

> [!NOTE]
> This is different from [SYNAVIQUE](synavique.en.md). SYNAVIQUE brings AI conversations *into* AWIW. MCP lets an AI conversation *outside* AWIW use AWIW's tools. AWIW must be running for either one.

The tool list depends on the connection and its permission. Ask the connected AI to look up AWIW's tools (`awiw_app_discover`, `awiw_app_describe`) for the current list and input formats. A test on one client, mode or version is not a promise for another.

## Choose a connection

All connections are set up in **Settings**. Each one is a name on the **AIs from outside** or **AIs on this PC** line.

| You use | Settings item | How it connects |
| --- | --- | --- |
| Claude Desktop, Codex app or CLI, Gemini CLI, another desktop app | **Claude Desktop**, **Codex**, **Gemini CLI**, **Another app** | The app starts AWIW's MCP program on your PC (STDIO). No tunnel or online service. |
| ChatGPT on the web | **ChatGPT** | OpenAI's official Secure MCP Tunnel, managed from AWIW (Windows x64) |
| Claude on the web | **Claude** | Remote MCP with sign-in, through a temporary Cloudflare address or a Tailscale address (Windows x64) |
| Grok on the web | **Grok** | Reuses the Claude web connection; approval is separate |
| Gemini on the web | **Gemini** | Reuses the same connection; approval is separate |

AWIW's own address, `http://127.0.0.1:4173`, is the app's internal address, **not** an MCP endpoint. Remote connections open a separate, restricted listener and expose only that.

## Desktop apps

1. In **Settings**, choose your app on the **AIs on this PC** line (**Claude Desktop**, **Codex**, **Gemini CLI** or **Another app**).
2. Under **What this app may do**, choose **Look only** (seven read tools) or **All of AWIW**, then copy the configuration AWIW wrote. AWIW fills in the real program path, MCP file, working folder and port for your running copy.
3. Add it to the app's MCP settings. **Add an entry; do not overwrite the whole settings file.**

The generic shape is:

```json
{
  "command": "node",
  "args": ["<path-to-AWIW>/mcp/stdio.mjs", "--url", "http://127.0.0.1:4173"]
}
```

| App | Where to register it | Then |
| --- | --- | --- |
| Claude Desktop | **Settings → Developer → Edit Config**, under `mcpServers`, as `awiw-local` | Quit the app fully and reopen it |
| Codex | **Settings → MCP servers**, or `~/.codex/config.toml` | Restart the connection and check the tools |
| Gemini CLI | `~/.gemini/settings.json` under `mcpServers` | Restart it and run `/mcp` |
| Another app | The app's own STDIO settings | Approval rules differ by app |

If you move the AWIW folder or change its port, copy the configuration again. After an AWIW update, reconnect the app so it starts the new MCP program. Start with a read request such as *"List my AWIW environments."*

Command-line options: `--url` (AWIW's loopback address only), `--timeout-ms` (default 30,000, 1,000–300,000; the wait for one call, not a limit on generation) and the permission flags below. `node mcp/stdio.mjs --help` prints them.

## Permission levels

The connection decides **how** the AI reaches AWIW; the permission decides **what** it may do.

- **Planning, read-only (`planning-readonly`).** Reads environments and runtime state, Model Hub bundles, nodes and workflow checks. It cannot generate, save, download, install or change settings. The ChatGPT tunnel and the Claude web `/mcp` address start here.
- **One picture (`image-create`).** Not in Settings; only for a desktop app command where you write `--profile image-create` yourself. It adds tools to check the image recipe, make **one** picture, check the job, look at the result and save it to the Library. No downloads, installs, arbitrary workflows or file paths, deleting or overwriting.
- **Full app use (`app-use`).** Everything the screens can do: Create, Library, Characters, the Director canvas, Edit, ComfyUI management, Civitai, YouTube, Records and Settings. A few gateway tools find and run these operations; the small tool count is not the number of features.

A desktop connection without a profile starts with read tools, and you add write permissions as flags. Each flag is independent:

| Flag | Adds |
| --- | --- |
| `--allow-workflow-write` | Create and edit saved ComfyUI workflows |
| `--allow-execution` | Queue workflows; cancel AWIW-owned jobs |
| `--allow-task-control` | Pause, resume, cancel, retry and hide tasks |
| `--allow-runtime-control` | Start saved presets; stop or restart AWIW-owned ComfyUI |
| `--allow-settings-write` | Change shared settings; check the Civitai key |
| `--allow-model-downloads` | Review, start and cancel Model Hub downloads |
| `--allow-civitai-downloads` | Review, start and cancel Civitai downloads |
| `--allow-curate-write` | Edit feeds; register, refresh and remove collections |
| `--allow-studio-write` | Edit local Studio drafts |
| `--allow-studio-submit` | Send a reviewed draft to Civitai as an **unpublished draft** |
| `--allow-updates-refresh` | Refresh Civitai news |
| `--allow-source-sync` | Change automatic metadata sync for registered model folders |
| `--allow-comfy-update-check` | Check ComfyUI updates online |
| `--allow-comfy-maintenance` | Apply reviewed ComfyUI and node installs or updates |
| `--allow-launcher-presets` | Save, choose, set default and delete Launcher presets |
| `--allow-comfy-environments` | Check, edit, remove and register environments |
| `--allow-comfy-node-pack` | Install or update AWIW's bundled nodes |
| `--allow-console-records` | Remove and restore finished Console records |
| `--allow-comfy-diagnostics` | Run the fixed Python and package checks |
| `--allow-studio-refresh` | Refresh Studio's category list |
| `--allow-curate-queries` | Start and cancel Curate queries |

Do not add every flag by default. There is no free shell, free file path or free web proxy permission. A ready model does not prove a generation will succeed or fit your graphics memory.

## ChatGPT on the web

AWIW runs the local tunnel; you set up the OpenAI side.

1. On the OpenAI Platform **Tunnels** page, create or choose a tunnel and check the organization and ChatGPT workspace.
2. Make a **Tunnels Read + Use** key. Do not use an Admin key.
3. In **Settings → ChatGPT**, install the official client, enter the tunnel ID and key, run the check and start the tunnel. **Connection guide** at the top right walks through first setup and key replacement.
4. In **ChatGPT Plugins**, add a custom MCP, choose **Tunnel**, enter the same ID and name it **AWIW**. Then call a read tool in a chat.

The key stays in memory only until AWIW is closed, unless you turn on **Save connection key on this PC**; then it is encrypted for your Windows account. **Connect when AWIW starts** needs a saved key. **Key expiry record** is only a note of the date OpenAI showed you; AWIW cannot check it. When a key expires, stop the tunnel, enter a new key and start again; the tunnel ID and the ChatGPT registration stay.

It starts with reading only. To let it make and edit things too, stop the tunnel, choose **All of AWIW** under **What it may do**, save, start again, then **Refresh** the connection in ChatGPT and open a new chat. See the [official tunnel guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).

Three things are separate: *the app responds*, *the tunnel is ready*, and *a real tool call worked in ChatGPT*. A ready tunnel does not prove the last one.

## Claude on the web

In **Settings → Claude**, choose how to connect:

| Option | What you need | After AWIW restarts |
| --- | --- | --- |
| **Temporary** (Cloudflare Quick Tunnel) | Nothing extra | A new address; register and approve again |
| **Same address** (Tailscale Funnel) | The Tailscale app, signed in, with HTTPS/Funnel allowed for this PC | The same address; approvals return only if **Save external-service approvals on this PC** is on |

Only the MCP and sign-in listener is exposed, never AWIW's screens. **You grant access by approving the request on your local AWIW screen**; check that it is the one you just started. You never type a password into AWIW or copy a token. Saved approvals last **at most 30 days**.

1. Save the settings and start the connection. Wait for the **tunnel → DNS → HTTPS** checks (up to about seven minutes together). A failure shows the stage and stops the connection.
2. In Claude's connector settings, add the displayed **`/mcp`** address as a custom connector and choose OAuth / sign-in.
3. Keep the sign-in page open, go back to AWIW, check the request and approve it. Then finish in Claude.
4. Make a real read call, such as listing environments.
5. For more than reading, stop, choose **All of AWIW** under **What it may do**, save and start again. Register the **App features URL** (it ends in `/mcp-image`) as its own connector and approve it. Some Claude plans allow only one custom connector; you can then replace the read-only one.
6. Press **Stop** when done.

The Tailscale steps: install the Tailscale app and sign in (AWIW notices on its own), choose **Same address**, start, and if asked, allow HTTPS/Funnel on the Tailscale page that opens. AWIW never overwrites a Tailscale share you already use on port 443. With saved approval and automatic start on, a dropped connection retries a few times by itself; it never repeats a generation or upload. **Revoke all saved external-service approvals** removes the approvals for every web service at once.

Use Node.js 26 LTS for this feature.

## Grok and Gemini on the web

Both reuse the Claude web connection; a working connection does not need restarting. Each service needs its own sign-in approval.

- **Grok web:** add the displayed address under Grok **Connectors**, finish sign-in, approve the request in AWIW, then pick **AWIW** in a new chat and make a read call. Full app use goes through `/mcp-image`.
- **Gemini web:** in Gemini, open **Customise → Connectors → Custom apps**, add the address and approve the request in AWIW. Start a new **Tasks (Spark)** thread, pick **@AWIW** and make a read call first. Menus differ by account and region; see [Google's guide](https://support.google.com/gemini/answer/17209137?hl=en).

## What the screen does, the AI can do

With full app use, the AI can do what you do on the screens. Some examples:

- **Create:** pictures, changing a picture by words, videos, motion, music, sound effects, voice and characters, then save them to the Library.
- **Director canvas** (`awiw_canvas_*`): list, make and read films, make cards, apply edits (cut part of a video, sharpen a picture, go back to an earlier result, tidy, clear unused cards), lip sync, find library items and characters, and manage the trash. Deleting for good first counts what will go and needs `confirm: true`.
- **Edit:** crop, turn, straighten, colour, LUT, resize and signature; making a picture 2× or 4K; video edits (trim, frame, added sound, captions) and upscaling.
- **Characters:** reading, new versions, face candidates, reference views and likeness scores. Delete for good needs your approval.
- **ComfyUI:** start with AWIW, release model memory, read, change and search for node packs, retry failed Model Hub downloads.
- **Civitai:** browse Featured Images, your feeds and collections; reorder collections. Use `awiw_civitai_image_results_get` to look at the actual pictures. Make a Remix, follow it, stop it and read past ones.
- **SYNAVIQUE:** read conversations, change the default model, read AI usage and check AI CLI updates. Sending messages and folder or permission settings stay on the screen.
- **Settings → Version:** check for updates; installing needs your approval. Node.js is checked and changed the same way.
- **Reminique:** `awiw_reminique_context` reads what you told Remi and what you nearly always do (see [SYNAVIQUE and Reminique](synavique.en.md#reminique)).

Some things stay on the screen only: exporting and importing character packs, text signatures (they need the browser's fonts) and the ready-made filters in Edit → Image.

## YouTube

Connect your account in **Settings → YouTube** first (see [YouTube in the API reference](api.en.md#youtube-account-and-channel-management)). The `awiw_youtube_*` tools can then read your channel, uploads, Analytics, playlists and comments.

Changes are limited to uploads, video details and visibility, playlists and comment replies; deleting videos, comments or playlists is not offered. On the ChatGPT full-app connection, every change is shown as a **card**: you check the channel, target, before and after, and visibility, then approve on the card. The AI cannot approve for you. Other connections use AWIW's own approval. Keep the same request and card IDs when checking results; AWIW never starts a second upload because a reply was lost.

The AI-use declaration is the `syntheticMedia` input (yes or no; left out means not sent). A scheduled release is `publishAt`. Upload progress counts only bytes Google confirmed. After uploading, `awiw_youtube_video_processing_get` shows YouTube's processing; whether 4K playback is ready is not available through YouTube's API.

## Safety

- Deleting, downloading, installing, external uploads and console commands use the protected path. In web chat connections, the chat service's **Ask / Always allow** policy decides whether you see a prompt; AWIW records the request but cannot prove a person clicked.
- A model cannot approve itself by sending `confirm: true` where your approval is needed.
- Desktop STDIO connections keep AWIW's own approval for protected actions.
- If a reply is lost, check the original item with its original ID before starting again. Cancelling a wait does not undo work already accepted.

## Records

The top of the **Records** screen shows current work and things that need you (recovery, resumable downloads, unconfirmed results). **What an outside AI did** lists the AI's calls and **Problems** the past failures. The AI can read both (`activity_list`, `activity_get`) and control tasks with `--allow-task-control`. "Completed" there means the AI's call was answered; whether a long job such as a video has finished is shown on that job. If the connection broke before the result was confirmed, check the original job before asking again.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| The tunnel is ready but the chat sees no tools | Registration and permission in the chat. **Refresh** and open a new chat. |
| Claude, Grok or Gemini stopped after a restart | With the temporary address, register and approve again. With saved approvals, check they have not expired. |
| A tool says it needs approval | Approve it in the chat. A denial is not worked around. |
| Generation fails | The model or ComfyUI is not ready. Check **ComfyUI → Launcher** and **Model Hub**. |
| A key stopped working | Replace it with the provider. |

---

[User guides](README.en.md) · [SYNAVIQUE and Reminique](synavique.en.md) · [Support and requirements](current-support.en.md) · [Data and backups](user-data-backup.en.md)
