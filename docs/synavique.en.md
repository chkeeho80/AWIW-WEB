# SYNAVIQUE guide

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](synavique.md)

SYNAVIQUE is a shared conversation room inside AWIW. You bring **Codex** and **Claude** into one chat, ask either one or both, and keep the replies, sources, and tool activity together on your PC.

Ordinary conversations also receive the running app's common AWIW connection. Ask either AI to use Image Composer, browse assets or perform another available AWIW task. It discovers the same app functions used by the ChatGPT connection and checks that the connection is ready before sending your message. Existing native MCP/plugin configuration stays unchanged. Isolated automatic review replies retain their separate read-only restrictions.

AWIW actions use their tool approval flow independently of **Allow project file edits**. You can request an image while project files remain read-only. Image results can appear directly in the reply using the actual local output; external images and arbitrary file paths are not loaded as previews.

> [!NOTE]
> SYNAVIQUE does not provide its own AI or its own sign-in. It runs the official **Codex CLI** and **Claude Code** that are already installed and signed in on your computer, using your own subscriptions. Requests go to those providers and use their usage limits.

## Before you start

1. Install the official [Codex CLI](https://developers.openai.com/codex/cli) and [Claude Code](https://code.claude.com/docs/en/setup) on your PC, following their installation and sign-in instructions. You can use just one of them.
2. Sign in to each CLI with your own subscription account. Do this outside AWIW; SYNAVIQUE has no provider sign-in window or provider-token management screen. Existing MCP and plugin connections stay managed by the native CLIs.
3. Start AWIW and open **SYNAVIQUE → Chat**.
4. Check the status cards at the top. Green means a subscription sign-in was confirmed, red means sign-in is required, and gray means the status is unknown or still being checked. After you install or sign in, press **Refresh status**.

If a CLI is installed somewhere unusual, enter its full path in the room's **Settings & notes**.

## Your first conversation

1. Create a conversation.
2. Open **Settings & notes** and check the **project folder**, any extra folders, and **Work permissions**. A new room is **read-only**.
3. Choose who should answer: **Codex**, **Claude**, or **Both**.
4. Type your message and send it.

You can also start a message with `@codex`, `@claude`, or `@both` to choose the first responder.

## Who answers, and how many replies

| You choose | First reply | With *Automatic follow-up* on |
| --- | --- | --- |
| **Codex** or **Claude** | One reply from that AI | Up to N extra replies when a mention or a check is needed |
| **Both** | One reply from each AI, started at the same time | Up to N extra replies for checking each other's answers |

- **Automatic follow-up is off by default.** When it is on, you pick a limit of **1 to 8** extra replies.
- The number is a **ceiling, not a target.** If nothing is left to check, the conversation ends early.
- Requests that reach a provider use that provider's subscription limits. A failed local attempt does not by itself establish that a model ran or allowance was consumed.
- An AI can call the other with a specific request, for example `@claude please review the edge cases in this file`. It replies only when it has something to add; otherwise it answers exactly `[pass]`, which the screen shows as **No further comments**.
- One AI's reply is **never treated as your approval** or as a new instruction.

## Attachments

Use **+** under the input box, or paste an image or file.

- Up to **6 files per message, 12 MiB in total**.
- PNG and JPEG images: up to **4 MiB and 16 megapixels** each.
- UTF-8 text and source files: up to **1 MiB** each. The combined message, selected history, and JSON-encoded UTF-8 file text must fit within **2 MiB**, or the request is rejected before a model runs.
- PDF, Office files, archives, and executables are **not supported**.
- Text, scripts, and HTML are passed as reading material only. They are never run, and HTML is never rendered.

Attachments belong to the room and can be passed to later replies and follow-ups within the per-call limits. Delivery does not prove that a model read or understood them. How well a live model understands an image or file has **not been comprehensively validated**.

## Conversation continuity

Codex starts a temporary native session for each reply. AWIW supplies selected room history, the current request, and room notes again; it does not restore a previous Codex app session or its hidden state. Claude can resume its native session where applicable. The roughly 60,000-character history selection is not a file-reading limit or the model's full context limit.

A read-only transcript copy for this room may also be supplied when its path is already inside an allowed project or additional folder. Supplying a path does not establish that it was read. Missing material does not automatically expand permissions.

## Models and reasoning level

Pick each AI's model and reasoning level from the quick selector above the input box, or from **default AI settings** before you create a room. Changing a room's setting keeps its messages and takes effect from the next reply. The lists come from the CLIs themselves; a model being listed does not guarantee that your account can use it.

The gauges on the status cards show the **remaining share of your account-wide subscription limit** as reported by each CLI, including use from other apps. If a CLI does not report usage, the gauge says so instead of guessing.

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

When an external MCP tool asks for approval, SYNAVIQUE shows a card where you can **allow this call once** or **deny**. It does not save permanent allow rules.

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
