# Director: Canvas, Film and Stories

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](director.md)

The **Director** is where pictures, videos and sounds become a film. It has three tabs:

| Tab | What it is |
| --- | --- |
| **Canvas** | An endless board of cards you wire together and make one by one |
| **Film** | The same canvas shown as the film it is making, to watch and fix |
| **Stories** | Story bibles: people, places, rules, episodes and scenes |

Each canvas is one film. **New film** starts one; the list of films and the **Trash** are at the top. Making pictures and videos needs ComfyUI running ("Start ComfyUI first") and the models the cards use. Asking the canvas AI needs a signed-in AI CLI (Claude, Codex, Grok or Gemini), the same as [SYNAVIQUE](synavique.en.md).

## Canvas

### Cards

| Card | Takes in | Makes |
| --- | --- | --- |
| **Text** | nothing | words other cards can use |
| **Picture** | words, pictures, people | a picture |
| **Video** | everything | a video clip |
| **Sound** | words | a sound effect |
| **Voice** | words | speech |
| **Music** | words | a song or instrumental |
| **Character** | nothing | a person from Create → Character with their views |
| **Group** | — | a frame around cards that belong together |

Double-click empty ground to add a card. Drag the **+** of one card onto another to wire it in ("this goes into that"). Shift-drag selects several cards. **Undo**, **Fit** and zoom are at the corner.

A card makes itself from its own words and whatever is wired into it. Press **Make**. **Make again** never replaces what was made; the new result appears beside it, and earlier takes stay under the card so you can go back.

- **Picture cards** choose a model (Krea2 Turbo by default), a checkpoint where needed, up to 8 LoRAs and a shape. **Make 4** makes four takes in a row. With a picture wired in, **Change this picture** edits it with FLUX.3, Qwen 2.1, or **Auto**, which picks FLUX.3 for close front faces and Qwen 2.1 for the rest.
- **Video cards** choose a video model and a length. With a picture wired in, the video starts from it (FastH3 Omni by default). With only words, it is made from words with MiniMax H3, which is slower.
- **A joining card** takes video cards wired into it and makes one film with **Join**. Options: **Subtitles** from the lines spoken in each video, **Camera move** (zoom in or out), **Leave out its own sound**, and **Cut to its line** to remove dead air. **Join again** is marked only when the result would really differ.

### Bring things in

The add window has two ways: **Tell the AI** or **Make it yourself**.

- **Make one picture** offers recipes with model, shape and words filled in. **Ready for a video** offers card sets that worked together. **Empty card** starts blank.
- **Bring in**: **From the library**, **Bring a character**, or **Upload**. You can also drop picture, video and sound files on the canvas.

### Ask the AI on the canvas

Select cards and press **AI**, or open it at an empty spot, and say what should happen, for example "keep the framing, make it daytime" or "a rainy alley scene in three pictures". The AI answers with what to put on the canvas, and the canvas does it. Choose which AI, model and depth in the same box. On a new canvas, the start screen asks **What shall we make?**; **Send to the AI** or **Make it yourself**.

### Presets

Presets lay out a whole piece from one line:

- **Shorts** (30, 45 or 60 s): press **Shorts** on the start screen of a new canvas, write a line or two and press **Show me stories**. You get three stories, each with its ending; press one and it is split into cuts. Say what should change ("the third, but let it end with a hug") and only that story changes, or ask for **Three others**. **Other stories** takes you back from the cuts. The cuts are shown before anything is made: edit the words in place, drag the right edge of a cut for its length, drag a cut to move it, or say what to change in the line below. **Lay out as cards** turns the cuts into the same cards you make by hand. Making them all stops only for you to choose the face and the place; each place comes in three different looks, and **None of these** makes three others. With **Once more if it is off** on, a cut that differs from what was asked is made once more, with the reason under its card.
- **Make a drama** (90 s): a scene told in talk. The AI writes a script timed to the length, decides who is seen while each line is spoken, makes faces and the place first, then each cut in the speaker's own voice.
- **Make a music video**: uses a song card you picked, or writes and makes a song first. It measures the song, writes cuts on the song's clock, and the singer's mouth follows the real song.

Dramas and music videos work in stages (direction, faces, voices, places, props, pictures, videos, joined). Cards waiting for you have a green frame. Look at them and press **Approve and go on**, or **Say what to change**. Laying out a preset the first time usually takes a few minutes, and it keeps going if you close the page.

### Keep what you made

- **Use as {name}'s voice** keeps the voice heard in a video as that character's own voice.
- **Keep as a saved place** keeps a picture as a character's place (a wide picture plus upright parts).
- **Download** saves a card's file anywhere. Results are already in the Library under **Film**.

## Film

**Film** shows a canvas as the film it is making instead of as cards. The cuts play one after another on one line of time; the cut list on the left shows which are made, which is being made and which are still to come. **Cards behind the film** goes back to the canvas.

Where something looks wrong, press that spot of the picture and say what is wrong (**The face is different**, **The hand looks wrong**, **Something disappears**, **I want it done differently**, or your own words). The cut under that moment is found for you, and only that cut is made again. Then:

- **Make this part again** or **It is fine** for cuts the AI marked as off.
- **Fit the story to this** keeps a cut as it came out and updates the direction to match.
- **Made before** shows earlier takes; **use this** brings one back.

A new film can start here too: **What shall we make?** Say it in a line or two, choose a length (about 30 s, 1 min or 2 min) and a shape (Wide 16:9, Upright 9:16, Square 1:1). The AI writes the story (**This story** or **Change it**), lists what it needs — who, where, with what (**Go with this**) — and draws the place in three looks. After you **Choose this look**, the cuts are made to the end without asking again. You do not need to stay on the page.

## Stories

**Stories** keeps a story bible per story. **New story** asks for a name and, optionally, an idea the AI drafts the bible from. A bible has:

- **Overview**: title, genres, frame, minutes per episode, logline and intent.
- **Story devices**: the things the story runs on, of kinds you can add, with where each is used.
- **People**: linked to your characters, with their role, bond, wants, secrets and way of speaking.
- **Places**, **This story's rules**, **Common rules** (for every story) and **Scene tags**.
- **Episodes** and **scenes**: situation, flow, key lines, what each scene takes on and leaves for the next, and its canvas (**Open this scene's film**). **Direct with AI** turns a scene's flow into cuts without changing the story.
- **AI proposals**: when the AI wants to change the bible it says what and why; nothing changes until you **Apply**.
- **Continuity**: where everyone is, what they wear, the time, props and mood, kept as each scene ends.
- **Changes**: every edit is kept and can be **Put back**.

## Trash and storage

**Put this film in the trash** hides a film. In **Trash** you can **Bring back** a film or **Delete for good**. Deleting for good sends what that film made to the Windows Recycle Bin; files you listed in the Library, files a character or another film uses, and files from elsewhere are kept. The dialog shows the counts before you confirm.

Canvases and stories are stored in `.awiw-data/director-canvas`. What a canvas makes is saved under `output/comfy/Canvas` and shown in [Library → Film](assets.en.md#film).

## AI tools

An AI connected through MCP can do the same work with the `awiw_canvas_*` tools: list, create and read films, make cards, apply edits (take a clip out of a video, sharpen a picture, bring back a take, arrange, clear unused cards), check and make lip sync, find library items and characters, and manage the trash. Approving stages and passing a result as checked stay with you. See [AI partners and MCP](local-mcp.en.md).
