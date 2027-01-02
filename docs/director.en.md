# Director: Canvas

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](director.md)

The **Canvas** is where pictures, videos and sounds become a film: a wide board of cards that you wire together and make one by one, by hand or by asking an AI.

One canvas holds one piece of work. Press its name at the top, or zoom far out, to see every canvas side by side, start a **New canvas** or open the **Trash**. Making things needs ComfyUI running and the models the cards use. Asking the AI needs a signed-in AI CLI (Claude, Codex, Grok or Gemini), the same as [SYNAVIQUE](synavique.en.md).

## Put cards down

Double-click empty ground and the cards you can place fan out around that spot. You can also write one line there and press Enter: it goes to the AI. On an empty canvas, write one line and send it to the AI, or press **Make it yourself**.

| Card | What it makes |
| --- | --- |
| **Text** | Words to hand to other cards |
| **Picture** | A picture, including clothes alone, a place or a prop |
| **Video** | A video clip |
| **Person** | Someone new from four faces, or one of your characters |
| **Song, Voice, Sound** | A song, spoken words, or a sound such as rain or footsteps |
| **Join** | One film out of several videos |

**Library** and **My files** bring in what you already have; dropping files on the canvas works too. Drag the **+** of a card onto another to wire it in. Shift + drag picks several cards, Ctrl+D duplicates, Ctrl+G groups, Ctrl+Z undoes.

## Open a card

Press a card and it fills the screen. Its words, materials, model, values and results are all there, and what you see is what is sent.

- **Materials** show what each one is for: the picture to change, something to take from, a person, the first picture, a song. Press one to change its purpose.
- **To mind when making** holds small requests such as "Clean skin" or "No music". Turn them on or off, or add your own.
- Words written in Korean are put into English before they are sent. Lines and letters in quotation marks stay as they are.
- **Make again** never replaces a result. Every result stays with the values and seed it was made with.

### Picture

A new picture uses Krea2 Turbo unless you choose another model; up to 8 LoRAs can be added. With a picture put in to change, **Ideogram 4.6** does the work, because it leaves alone what you did not mention. You can choose FLUX.3 or Qwen 2.1 instead, and cards with a LoRA use FLUX.3.

On a result: **Change a little**, **Enlarge**, **Change a part** (paint the place and say what it should be) and **Four at once**.

### Video

What you put in decides how it is made. With a first picture, a person or references, FastH3 Omni makes it. With words only, or with a picture to end on, MiniMax H3 does, and takes longer. A song, a voice, a movement to follow (SCAIL-2) or a video whose person should be changed can go in as well.

- **Go on filming** begins the next video on a moment of this one. Draw a frame to come closer.
- **Take this picture out** turns the moment on screen, or part of it, into a picture card.

### Person

Describe someone and choose one of four faces, or bring in one of your characters. Choosing a build adds a picture of the upper body. The person belongs to this canvas until you press **Grow into a character**.

### Song, voice and sound

Songs use YuE2 or [ACE Music](https://acemusic.ai) V1 Flash, voices VoxCPM2, and sounds Stable Audio 3. One part of a song can be sung again, or the song can go on from its end; ACE-Step 1.5 Turbo does that.

### Join

Drag the videos to change their order and pull their ends to shorten them. Between two cuts, the sound can go over early or stay a little longer. Songs and sounds lie underneath and can be moved and cut.

- **Captions** take the lines spoken in each video or the lyrics of the song, in four letterings: Plain, Film, Handwriting and Lamplight. A **Song title** can stand at the start.
- **Show a part** fills the screen with part of a cut. **Start and end** can fade out of and into black.
- **Done when joining** evens out loudness and colours, lowers the song under speech and trims silence.

Press **Make one film**. Press play on the finished film and it plays across the canvas, from cut to cut.

## Ask the AI

Double-click an empty spot and write, or pick cards and press **AI**. For example: "keep the framing, make it daytime", or "a rainy alley in three pictures". A hand with the AI's name moves over the canvas, puts the cards down, makes them, looks at the results and leaves its answer there. Choose the AI, its model and how deeply it thinks in the same box.

- Ask for a whole film, a short or a music video, and it first tells you the idea and the order of the cuts. It starts after you agree, or at once if you say "make it right away".
- It asks before it removes or changes a card you made.
- **Put back as it was** undoes what it did to the canvas.
- If it goes quiet, reaches its limit or is signed out, you can hand the work to another AI. The cards stay.

## Keep what you made

Results belong to their canvas and appear in [Library → Film](assets.en.md#film). Press **To Assets** on a result to list it with your other pictures and videos too. **Download** saves a file anywhere.

Canvases are stored in `.awiw-data/director-canvas`, and what they make in `output/comfy/Canvas`.

**Move to trash** hides a canvas. In the **Trash** you can **Bring back** or **Delete for good**. Deleting for good sends the files that canvas made to the Windows Recycle Bin, after showing how many; files kept in Assets, used by a character or another canvas, or brought in from elsewhere stay.

## AI tools

An AI connected through MCP can do the same work with the `awiw_canvas_*` tools: list, create and read canvases, make cards, apply edits (take a clip out of a video, sharpen a picture, bring back a take, arrange, clear unused cards), check and make lip sync, find library items and characters, and manage the trash. See [AI partners and MCP](local-mcp.en.md).
