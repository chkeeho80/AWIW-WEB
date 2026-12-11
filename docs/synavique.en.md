# SYNAVIQUE guide

**Synavique** is the page where you keep talking with an AI and keep making pictures and videos. Say what you want; the AI uses AWIW's features to make it, and you carry on from the result.

> [!NOTE]
> Synavique runs the official CLIs installed on your PC with your own subscription accounts. No API key is used, and requests count against each account's limits.

## Before you start

1. Install the official CLI of each AI you want and sign in with your own account. Codex, Claude, Grok (`grok`) and Gemini (the Antigravity CLI, `agy`) are supported.
2. In Synavique, select the AI name at the top to open **Connected AIs**. An AI that needs a sign-in shows **Sign in**, which opens that provider's own login.
3. ComfyUI must be running to make pictures and videos.

## Talking

- Type in the box at the bottom and press Enter. Shift+Enter adds a line.
- **One AI answers each message.** Choose which one in **Connected AIs**; you can change it at any time within the same talk.
- **Stop** ends an answer that is under way.
- **Attach a file** takes pictures, videos or text files from your PC; **From assets** takes pictures and videos from the Library. Up to 6 per message.
  - Pictures: PNG/JPEG/WebP/AVIF, up to 64 MiB each. Videos: MP4/WebM/MOV, up to 256 MiB each. Text files: up to 1 MiB each.
  - Only the first frame of a video is given to the AI. It has not watched the whole clip.

## Looking at results

- What the AI makes appears large in the middle of the page. When it made several, turn through them and choose one with **This one**, or say what is wrong with **None of these**.
- Chosen results line up below, so you can step back to an earlier one.
- **See it large**, **Make it a video** (for a picture) and **Send to the Canvas** are available. Sending places a card for the result on the canvas you choose (or a new one). The file itself stays in the Library.

## Earlier talks and the trash

- **Earlier talks** at the top opens a past talk or starts a **New talk**.
- Select the talk's name to rename it in place.
- **Remove** moves a talk to the trash. There you can **Bring back** or **Delete for good**, or **Empty the trash**. Deleting for good removes the talk's messages and the files kept only for it and cannot be undone. Pictures and videos saved in the Library stay.

## Connected AIs: model, usage, approvals

**Connected AIs** shows for each AI:

- Sign-in state and, where the provider reports it, remaining usage.
- Model and effort. A change applies from the next answer.
- **What the AI may do without asking** (shared by all AIs):
  - **Ask every time** — each use shows **Allow once / Refuse**.
  - **Reading without asking** — looking things up runs at once; making or changing still asks.
  - **Ordinary work without asking** — making and changing also run at once. Deleting, installing and uploading outside are always asked separately, whatever is chosen.
- **Web search** on or off.

## What it does not do

- **The AI cannot edit files on your PC.** An AI in Synavique is always read-only for local files and makes or changes things only through AWIW's features.
- Several AIs answering one message, or AIs discussing with each other, is not available.
- An AI saying it is done is not proof; check the result on the page or in the Library.

## Managing talks by AI

An AI (inside Synavique, or an outside AI connected through MCP) can list talks, rename one, move one to the trash, bring one back, delete one for good and empty the trash. Deleting for good and emptying need your confirmation. The talk that is being answered cannot be moved to the trash until the answer ends.

## Where talks are kept

Talks are stored in the app data folder on this PC. Attached files are kept as copies owned by that talk; Library assets are linked, not copied.
