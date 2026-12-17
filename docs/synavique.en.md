# SYNAVIQUE and Reminique

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](synavique.md)

**SYNAVIQUE** is the page where you keep talking with an AI and keep making pictures and videos. Say what you want; the AI uses AWIW's features to make it, and you carry on from the result. **Reminique** is the memory beside it: it notices your creative patterns and lets the AI take them into account.

> [!NOTE]
> SYNAVIQUE runs the official CLIs installed on your PC with your own subscription accounts. No API key is used, and requests count against each account's limits.

## Before you start

1. Install the official CLI of each AI you want and sign in with your own account. Codex, Claude, Grok (`grok`) and Gemini (the Antigravity CLI, `agy`) are supported.
2. In SYNAVIQUE, select the AI name at the top to open **Connected AIs**. An AI that needs a sign-in shows **Sign in**, which opens that provider's own login.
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
  - **Ask every time**: each use shows **Allow once / Refuse**.
  - **Reading without asking**: looking things up runs at once; making or changing still asks.
  - **Ordinary work without asking**: making and changing also run at once. Deleting, installing and uploading outside are always asked separately, whatever is chosen.
- **Web search** on or off.

The same AI connections (sign-in, usage, CLI updates) are also shown in **Settings**.

## What it does not do

- **The AI cannot edit files on your PC.** An AI in SYNAVIQUE is always read-only for local files and makes or changes things only through AWIW's features.
- Several AIs answering one message, or AIs discussing with each other, is not available.
- An AI saying it is done is not proof; check the result on the page or in the Library.

## Managing talks by AI

An AI (inside SYNAVIQUE, or an outside AI connected through [MCP](local-mcp.en.md)) can list talks, rename one, move one to the trash, bring one back, delete one for good and empty the trash. Deleting for good and emptying need your confirmation. The talk that is being answered cannot be moved to the trash until the answer ends.

## Where talks are kept

Talks are stored in the app data folder on this PC. Attached files are kept as copies owned by that talk; Library assets are linked, not copied.

<a name="reminique"></a>
## Reminique

**Reminique** has its own menu with one tab, **Memory map**. It shows what you tend to make (picture and video shapes, lengths, sounds and so on) as a map of light, and lets you decide what the AI may use.

### Call Reminique while you work

Press the small star at the right edge of the screen, or **Alt+Shift+R**, to open Reminique over what you are doing. Drag the star to either edge, or hide it in the chat settings; bring it back with the same shortcut or **Memory map → Creative patterns → Call Reminique**.

Enter sends and Shift+Enter adds a line. Esc or the fold button folds the chat; the draft and the talk stay while you move between screens in the same tab. A small dot on the star means an answer came in while folded. Reloading or closing the tab ends this talk.

The companion sends your message, up to the last four exchanges with the same AI, the kind of screen you are on and the language. It talks and suggests ideas; it does not read your screen or files, or run anything. **See my creative patterns** shows the summary on this PC without any AI.

### Automatic AI references

With **Memory map → Creative patterns → Automatic AI references** on (the default), AI features in SYNAVIQUE, Home, the Director and Create can take a short summary of your patterns into account. For example, when you did not choose a video shape on Home, recent videos can guide it. It never changes settings or works by itself, and it is not used for reading pictures, translating or checking. To skip it once, add "don't use Reminique this time" to your request.

### Reasons

Tell SYNAVIQUE why you made a choice, for example "the upright videos were for Shorts". Then that shape is only suggested when you ask for Shorts or Reels. Choices made for a client or an experiment are not treated as your taste. **Memory map → Creative patterns → Reasons** shows what was noted and lets you forget it. A noted reason is used for 30 days.

### Occasional questions

When a pattern clearly changes, Reminique may now and then ask why, below an answer. Answers are optional and are not sent to the AI. **Skip** pauses questions for at least 14 days. Turn **Occasional questions** off to stop them, or use **No questions today**.

### Our conversations

**Our conversations** shows, by day, how you responded to questions. With **Adapt to my responses** on, Reminique waits longer if you often skip, and asks more gently if you often answer. Only the kind of response is kept, not what you wrote.

### Share with an outside AI

**Share with external AI via MCP** (on by default) lets an AI connected through [MCP](local-mcp.en.md) read the same summary with `awiw_reminique_context`, one area at a time (video, image, music, character or medium). It never includes conversation text, work titles, files or paths, and hidden or excluded items are left out. Turn this switch off to keep the summary inside AWIW only. Search **Activity** for `Reminique` to see whether an outside AI actually read it.
