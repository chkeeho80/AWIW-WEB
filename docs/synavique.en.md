# SYNAVIQUE and Reminique

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](synavique.md)

**SYNAVIQUE** is the page where you keep talking with an AI and keep making pictures and videos. Say what you want; the AI uses AWIW's features to make it, and you carry on from the result. **Reminique** is a companion across the whole app: a small star that remembers what you made, has its own taste and speaks up while you work.

> [!NOTE]
> SYNAVIQUE runs the official CLIs installed on your PC with your own subscription accounts. No API key is used, and requests count against each account's limits.

## Before you start

1. Install the official CLI of each AI you want and sign in with your own account. Codex, Claude, Grok (`grok`) and Gemini (the Antigravity CLI, `agy`) are supported.
2. In SYNAVIQUE, select the AI name at the top to open **Connected AIs**. An AI that needs a sign-in shows **Sign in**, which opens that provider's own login.
3. ComfyUI must be running to make pictures and videos.

## Talking

- Type in the box at the bottom and press Enter. Shift+Enter adds a line.
- **One AI answers each message.** Choose which one in **Connected AIs**; you can change it at any time within the same talk.
- **Stop** ends an answer that is under way. If an AI goes quiet, reaches its limit or is signed out, you can hand the question to another one or keep waiting; it is never switched without asking.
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

**Reminique** is the small star at the edge of the screen. Remi, for short.

### The star's home

**Reminique** in the menu is where that star lives. When you come in, it flies over from its corner and greets you, large; when you leave, it comes along again. Write in the field below it to talk.

- **Today:** one thing it has to tell: last night's dream, a work it saw while you were away, or something you said you would do together. **Let us make that** writes the scene of a dream down in Create.
- **Me lately:** what Remi likes, dreamt and saw.
- **My looks:** the looks it has had, and those it thought up but never wore. Press one and the large star turns into it. Only **It suits you** or **Go back to this one** really changes it.
- **You, as I know you:** what it noticed in your works, and what you told it. Press a line to say **That is not so**, **Not any more** or **Forget it**.
- **The two of us:** a light for every day since you met. Point at one to hear about that day.

### When the star speaks first

- **You come back** after two days or more: it remembers what you were making.
- **You pause while writing** in Create → Image or on an open canvas card: it recalls a similar picture you made and may suggest something.
- **A second picture comes from the same words:** it says which one it likes. You can agree, disagree and say why.
- **You make the same words a third time:** it asks once what is not right.
- **Nothing is going on:** when you have not touched anything for a minute and nothing is being made, it may bring up a work it looked at or a dream it had while you were away. Twice a day at most.
- Now and then it offers to make one picture to its own taste. It makes it only when you press **Go on**.

Type or press anything and it steps back. **Stay quiet for now** stops it from speaking first until you press **You can speak up again**. Drag the star to move it.

### Ask the star

Press the star, or **Alt+Shift+R**. It talks right there, on any screen. Where you make things and on an open canvas card it sees the words, picture and values you are working on, finds earlier pictures, and can change your words, with **Undo**. It also sees the picture or video you have open in the library. You see what is shown to the AI and can turn each part off.

- **What do you know about me?** tells what it noticed, season by season, with the pictures it saw that in. Say **That is right** or **That is not so**.
- **What do you like?** shows its own taste. Drag a picture to it to hear what it thinks.
- From time to time it makes a new look for itself and asks what you think. Nothing changes until you agree.

**What is sent.** Reminique speaks through an AI you are signed in to, or the small AI on this PC if there is none. The signed-in AI gets words only: what you wrote and the prompts of earlier pictures. Pictures are looked at by the AI on this PC, and only its description is passed on.

### Settings › Reminique

Choose here whether the star is shown, speaks first, writes down what you make, and remembers. **Who writes drafts** chooses the AI that writes the draft on Home. With **Looks and dreams while you are away** on, the AI on this PC looks at a new work or dreams when nothing has been touched for three minutes. It stops as soon as you are back, and sends nothing out. **Forget everything** clears only what Reminique remembers; your works stay.

### AIs in the app

With **Settings › Reminique → AIs in the app may use my patterns** on (the default), AI features in SYNAVIQUE, Home, the Director and Create can take a short summary of your patterns into account. For example, when you did not choose a video shape on Home, recent videos can guide it. It never changes settings or works by itself, and it is not used for reading pictures, translating or checking. To skip it once, add "don't use Reminique this time" to your request.

### Reasons

Tell SYNAVIQUE why you made a choice, for example "the upright videos were for Shorts". Then that shape is only suggested when you ask for Shorts or Reels. Choices made for a client or an experiment are not treated as your taste. **Settings › Reminique → Reasons it keeps** shows what was noted and lets you forget it. A noted reason is used for 30 days.

### Occasional questions

When a pattern clearly changes, Reminique may now and then ask why, below an answer. Answers are optional and are not sent to the AI. **Skip** pauses questions for at least 14 days. Turn **Settings › Reminique → Ask why now and then** off to stop them, or tell SYNAVIQUE "no questions today" for one day. If you often skip, it waits longer.

### Share with an outside AI

**Settings › Reminique → AIs from outside may ask for them** (on by default) lets an AI connected through [MCP](local-mcp.en.md) read the same summary with `awiw_reminique_context`, one area at a time (video, image, music, character or medium). It never includes conversation text, work titles, files or paths, and hidden or excluded items are left out. Turn this switch off to keep the summary inside AWIW only. Search **Records** for `Reminique` to see whether an outside AI actually read it.
