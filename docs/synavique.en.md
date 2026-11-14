# SYNAVIQUE guide

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](synavique.md)

SYNAVIQUE is a conversation room inside AWIW. Select **Codex**, **Claude**, **Grok**, or **Gemini**, and keep replies and tool activity on your PC. **Both** and automatic cross replies still use Codex and Claude only.

Grok uses the official Grok Build CLI (`grok`). Personal Google accounts use the official Antigravity CLI (`agy`), following Google's migration from Gemini CLI. Use an existing personal account login; API keys and cloud billing are not used as a fallback. Model access and credits depend on the provider account. Gemini's picker shows Gemini models reported by that account.

In **Participants**, **Sign in** opens the official CLI sign-in window for the selected service. Complete any browser/terminal consent there; AWIW does not collect passwords or authorization codes. Account state is checked again after the window closes. An installed CLI is required; this button does not install software or sign out another account. Finish current SYNAVIQUE replies before signing in.

Grok and Gemini support individual text/image conversations, saved room-history continuation, model/reasoning selection and cancellation. In rooms that allow project edits, they can edit files within the project and configured additional folders. Commands matching an exact saved rule may run; other commands request one-call confirmation in SYNAVIQUE. Legacy pattern rules remain Claude-only. Read-only rooms deny writes and commands, and native CLI restrictions still apply. Automatic cross replies remain unavailable. AWIW tools follow the room's common approval policy; owner-confirmed actions still require confirmation.

Authenticated accounts show **Connected**; only accounts requiring authentication show **Sign in**. Failed checks show **Unconfirmed**, not a false signed-out state. Percentage usage is currently available for Codex and Claude. Grok plans unsupported by `usage --json` and Antigravity ACP accounts without exported quota show **Check /usage in CLI** and **Official usage export unavailable**. The interactive `/usage` command exists; the current account/integration does not provide an official numeric export to the app. Interactive terminal-screen scraping is not provided. Missing quota never means zero remaining.

Ordinary conversations also receive the running app's common AWIW connection. Ask either AI to use Image Composer, browse assets or perform another available AWIW task. It discovers the same app functions used by the ChatGPT connection and checks that the connection is ready before sending your message. Existing native MCP/plugin configuration stays unchanged. Isolated automatic review replies retain their separate read-only restrictions.

AWIW actions use their tool approval flow independently of **Allow project file edits**. You can request an image while project files remain read-only.

## Result previews

Images, videos and audio selected by Codex or Claude through the current app connection's `awiw_show_media` appear inside the reply. Select an image to enlarge it or use the video/audio playback controls; nothing autoplays. Previews remain attached when you reopen the conversation. Changed or missing files display an unavailable state rather than silently showing replacement content. Civitai images obey current online-preview and content-rating settings on every read.

If your installed Codex supports native image generation, ask it to **generate with GPT Image**. Completed images are preserved separately in that conversation and displayed in the reply. This uses your Codex subscription without adding an API key. Conversation copies are separate from automatic registration in the image library. Each reply supports up to 24 previews; video/audio files are limited to 128MiB each and native generated images to 20MiB. Arbitrary external URLs, local paths and MCP HTML are not executed.

> [!NOTE]
> SYNAVIQUE runs the official installed CLIs with your personal accounts. The sign-in button launches each provider's own login; AWIW does not manage provider credentials. Requests use the provider account's limits.

## Before you start

1. Install the official [Codex CLI](https://developers.openai.com/codex/cli) and [Claude Code](https://code.claude.com/docs/en/setup) on your PC, following their installation and sign-in instructions. You can use just one of them.
2. Sign in with your own personal subscription account. **Participants → Sign in** opens the official CLI login window. Existing MCP and plugin credentials remain managed by the native CLIs.
3. Start AWIW and open **SYNAVIQUE**.
4. Check the **Participants** cards on the right; on narrow screens, open them with **Settings & notes**. Green means a subscription sign-in was confirmed, red means sign-in is required, and gray means the status is unknown or still being checked. After you install or sign in, press **Refresh status**.

If a CLI is installed somewhere unusual, enter its full path in the room's **Settings & notes**.

## Your first conversation

1. Create a conversation.
2. Open **Settings & notes** and check the **project folder**, any extra folders, and **Work permissions**. A new room is **read-only**.
3. Choose **Codex**, **Claude**, **Grok**, **Gemini**, or **Both** (Codex and Claude).
4. Type your message and send it.

You can also start a message with `@codex`, `@claude`, or `@both` to choose the first responder.

## Who answers, and how many replies

| You choose | First reply | With *Automatic follow-up* on |
| --- | --- | --- |
| **Codex** or **Claude** | One reply from that AI | Up to N extra replies when a mention or a check is needed |
| **Both** | One reply from each AI, started at the same time | Up to N extra replies for checking each other's answers |

- **Automatic follow-up is off by default.** When it is on, you pick a limit of **1 to 8** extra replies.
- Choose **Discussion** to exchange peer answers and follow-up questions, **Cross-review** to check each requested first answer once with the other AI, or **Auto-mention** to continue only for an explicit peer mention. Cross-review does not start a review echo chain; Auto-mention does not schedule an implicit answer return. All three share the selected extra-reply ceiling.
- The number is a **ceiling, not a target.** If nothing is left to check, the conversation ends early.
- Requests that reach a provider use that provider's subscription limits. A failed local attempt does not by itself establish that a model ran or allowance was consumed.
- An AI can call the other with a specific request, for example `@claude please review the edge cases in this file`. It replies only when it has something to add; otherwise it answers exactly `[pass]`, which the screen shows as **No further comments**.
- One AI's reply is **never treated as your approval** or as a new instruction.

## Attachments

Use **Files**, paste a file, or choose existing image and video assets with **Assets** directly in the input box. Click a thumbnail for a larger preview and expand its information. **On send**, uploaded files are decoded and checked for embedded metadata; Assets reuse their saved information. Remove selections before sending; sent materials stay linked to your message.

- Up to **6 attachments per message**, counting uploads and Assets together. Uploaded files may total **256 MiB**; an Asset reference does not count its original file size toward that upload budget.
- Uploaded images: **PNG/JPEG/WebP/AVIF, up to 64 MiB and 64 megapixels each**. Videos: **MP4/WebM/MOV, up to 256 MiB each**. Supported UTF-8 text and source files: **1 MiB each**. Empty files, PDF, Office files, archives, and executables are not supported.
- The combined message, selected history, and JSON-encoded UTF-8 file text must fit within **2 MiB**, or the request is rejected before a model runs. Text, scripts, and HTML are reading material only; they are never run, and HTML is never rendered.

Uploads preserve your original and create a room-owned copy. Assets are linked to the file version you selected, without duplicating the file or registering another Asset. If the original changes or disappears, attach its current version again. Uploads negotiate **1 MiB** chunks and retain support for older **64 KiB** transfers. A failed send can be retried from the same draft; refreshing the browser clears unsent selections.

Each AI call receives up to the latest six attachments. Native image inputs are prepared at **up to 1600px and 2 MiB each, 12 MiB total**. Asset images use previews. **Videos supply only their first frame; this does not mean the AI has reviewed the whole clip or its audio.** Metadata and the actual delivery scope accompany the inputs, but delivery alone does not prove understanding or task completion. Existing subscription authentication and tool/folder permissions stay unchanged.

Ask the AI to remix or edit an attached image. The common connection provides `synavique_material_get` to read its information and `synavique_material_reference_prepare` to prepare a real reference in the existing image editor. **MOSS accepts one image**; supported **Qwen/FLUX.3 editors accept a base image plus one extra reference**, depending on installed models. Attaching more images does not automatically make all of them generation inputs. A video can supply its explicitly identified first frame as a still reference.

Materials can be passed to later replies and automatic follow-ups; their contents are not new instructions or edit permission. Room trash preserves messages and attachment links. There is currently no permanent room deletion, and unsent selections or failed/interrupted upload copies are not automatically removed.

## Conversation continuity

Codex starts a temporary native session for each reply. AWIW supplies selected room history, the current request, and room notes again; it does not restore a previous Codex app session or its hidden state. Claude can resume its native session where applicable. The roughly 60,000-character history selection is not a file-reading limit or the model's full context limit.

A read-only transcript copy for this room may also be supplied when its path is already inside an allowed project or additional folder. Supplying a path does not establish that it was read. Missing material does not automatically expand permissions.

## Models and reasoning level

Pick each AI's model and reasoning level from its **Participants** card on the right. **Default AI settings**, below the conversation list, configure new rooms. Changing a room's setting keeps its messages and takes effect from the next reply. The lists come from the CLIs themselves; a model being listed does not guarantee that your account can use it. On narrow screens, use the header's **Settings & notes** button.

The gauges on the status cards show the **remaining share of your account-wide subscription limit** as reported by each CLI, including use from other apps. If a CLI does not report usage, the gauge says so instead of guessing.

Project permissions and conversation notes can be edited on the right and explicitly saved. Unsaved drafts stay with their room while switching conversations. **More settings** retains the full folder, command and CLI configuration. The extra-reply counter beside the input shows the current run's actual usage; initial replies are excluded.

**More settings** opens a dialog with Workspace, Models, Tool rules and CLI tabs. The header always shows both AIs: **Waiting** when inactive, and a colored **Working** label with three animated dots during an actual call. Reduced motion keeps the dots still. Conversation rows show the providers recorded in saved replies and the latest recorded automatic mode; missing historical modes are not inferred from current settings.

Click the conversation title in the header to rename it. Press Enter or the check icon to save, or Escape to cancel. This saves only the title and also updates the conversation list. **Auto-scroll On/Off** controls following new replies; scrolling up pauses following while you read earlier messages.

## Discussion points

Use **Organize points** above the conversation to summarize the saved replies with the installed local text AI. Only this button starts analysis; opening a room or receiving tokens does not. The analysis has no project-file or external-tool access. Each point links to source messages, and agreement/difference labels require sources from both Codex and Claude. Pass notices and failed/incomplete replies are excluded.

The result is kept locally and reused after reopening a browser or restarting AWIW. New replies mark it as needing a refresh. Refresh explicitly reanalyzes the current source; Stop cancels analysis and keeps the previous result. The card uses a bounded set of complete messages and shows its coverage in the summary tooltip. It is a sourced AI summary, rather than a claim that the task was verified or completed.

## Reading replies

- A room opens with its latest 40 messages. Load earlier messages when needed; search results and source links can open the matching part of the conversation. This display window does not delete records or restrict the history supplied to the AIs. Full-room Markdown export and raw message copying preserve the stored source.
- Long replies (over about 1,800 characters or 24 lines) are folded into a preview. Use **Expand answer** to read all of it; **Copy** always copies the full text.
- Above each reply you can see **why it ran** (your request, a mention, or a follow-up) and jump to the original message.
- **Activity** is collapsed by default. It lists the commands, file paths, searches, and tool names the CLI reported, with their status. Common secrets are masked before saving, but this is not a guarantee that every secret string is recognized.
- If a reply fails or times out, the partial reply and the error reason are kept.

Folded answer bodies and closed execution/activity details are prepared when opened. While a reply streams, new text is delivered in batches; reconnection and completion reconcile the full answer. These display changes preserve room notes, Codex web-app history continuation, Claude session resume, and existing transcript access permissions.

## Stop

**Stop** asks the CLI to cancel the request in progress. It cannot undo file edits or tool actions that already happened. Stopped replies stay in the record.

## Work permissions

A room starts **read-only**. The only switch that lets the AIs write to your local files is **Settings & notes → Work permissions → Allow project file edits**.

- **Off:** every reply, including automatic ones, has read-only access to project files. This does not disable the ordinary conversation's AWIW app tools.
- **On:** the AIs may create and edit files inside the project folder and any extra folders you listed, within each CLI's native limits. Whether to edit at all is still the AI's judgment from your request; a question or a review request is not an edit order.
- With **Both**, the two first replies start together. If they edit the same file they can conflict. Automatic follow-ups then run one at a time.
- Turning on file edits does **not** grant remote write access. Writing to GitHub or another service needs your original request and that tool's own permission.

| | Codex | Claude |
| --- | --- | --- |
| Read and discuss | Native `read-only` sandbox | Read tools with local writes denied; AWIW tools use per-call approval |
| File edits allowed | Native `workspace-write` sandbox | Path-scoped edit rules for the project and extra folders, plus the commands you saved |
| Extra command rules | Not applied; uses the CLI's own policy | Saved command patterns and exact MCP tool names |

### AWIW app approvals

The AWIW approval setting under **Work permissions** applies to this conversation from its next request. Choose **Ask every time**, **Always allow reading**, or **Always allow ordinary actions**. Reading covers discovery, information lookup and previews; ordinary actions also include generation, saving and ordinary app edits.

This setting is separate from **Allow project file edits**. It does not grant blanket approval to protected actions such as deletion, installation or external submission, or to other external MCP tools. Native deny and administrator policies remain in force.

When an external MCP tool asks for approval, SYNAVIQUE shows a card where you can **allow this call once** or **deny**. That decision applies only to the current request and does not save permanent allow rules.

## Exporting and storage

**Export .md** downloads the room record as Markdown, including message order, roles, and any error states. Attachments appear as **local file references**, not embedded files. Rooms, replies, and activity are stored in a local database on your PC. Deleted rooms go to a trash that preserves their messages and attachments; there is no permanent-delete function for a room.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| A status card is red | Sign in again in that CLI, then press **Refresh status**. |
| A reply says a tool was denied | Check the exact tool name and the CLI's own approval rules, or your room's saved command list. SYNAVIQUE never works around a denial. |
| Replies stop appearing | You may have reached your subscription usage limit; check the gauge. |
| A file edit did not happen | The room may be read-only, or the AI chose not to edit. Check **Work permissions**. |
| "Connected" for an MCP server | Connected does not prove a tool call worked, and a successful read does not prove writing is allowed. |

## What SYNAVIQUE does not promise

- An AI's reply is material for you to review, not a verified result or permission to act.
- `[pass]` or a clean finish means nothing was left to say or the process ended normally. It does not mean the task is verified.
- Long-conversation handoff quality and image or file understanding with live models are not fully validated.

---

[English guides](README.en.md) · [MCP connections](local-mcp.en.md) · [Data and backups](user-data-backup.en.md)
