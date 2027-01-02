# Make something in Create

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](composers.md)

**Create** has six tabs: **Image**, **Video**, **Motion**, **Music**, **Voice** and **Character**. To touch up a picture or finish a video you already have, use [Edit](editing.en.md). To make a film from many cuts, use the [Canvas](director.en.md). For something quick, one sentence on **Home** is enough: it makes a picture, video, song, sound or voice, and **Adjust draft** lets you change the draft before it is made.

## How every tab works

Each tab is a stage. What you are making fills the middle, and one box at the bottom holds what you ask for. The coloured words in the box can be turned with the wheel or pressed to open a list. The small line under it shows the model and main settings; press it for all of them.

- **Works.** What you make is kept as a *work*, by itself, as soon as there is a result. The strip on the left holds **New work**, the results of this work and your other works; **See all** opens them as a wall of pictures. Writing you left unfinished waits at the bottom of that wall.
- **Korean words.** What you write in Korean is put into English before it goes to a picture, video or music model, by an AI you are signed in to or the small AI on this PC. Text in quotation marks stays as it is, and the result's details show what was sent.
- **Engine.** Image, Video, Motion and Music use ComfyUI. If it is off or a model is missing, the tab says so and takes you to the right place. Voice has its own runtime.
- **From the Library.** Pictures, videos and sounds can be sent here from the Library; the tab opens with them already in place.

After a lost connection, check whether the job finished before you press the button again.

## Image

### Models

| Family | Good to know |
| --- | --- |
| **Krea2 Turbo** | Fast; also the default on the Canvas |
| **Ideogram 4** and **Ideogram 4.6** | Your words are turned into the form the model reads by a signed-in AI, so one is needed. 4.6 also changes pictures by words |
| **Qwen Image** and **Qwen Image 2.1** | 2.1 also changes pictures by words |
| **FLUX.1 Dev**, **FLUX.2 Klein 9B**, **FLUX.3 Image Klein** | FLUX.3 also changes pictures by words |
| **SDXL, Pony, Illustrious** and **SD 1.5** | Your own checkpoints and LoRAs |
| **Z-Image** and **Z-Image Turbo**, **Anima**, **Chroma**, **MOSS-Image** | |

Models are not included; get them from the [Model Hub](comfy.en.md#model-hub) or use files you already have. In the model window, **New preset** starts from a model file with the values its maker recommends. The same presets appear on the AWIW Model node in ComfyUI.

### Make a picture

1. Write what you want to see. **Add** brings in materials such as light, angle or mood, which read on as a sentence.
2. Choose the model, size, steps, LoRAs and seed in the line under the box.
3. Press **Generate image**. The result is saved in the Library automatically.

When you stop writing for a moment, similar pictures you made before may come up; you can reuse their settings or start from one of them. If you write in another language than those pictures were made with, the subscription AI you connected reads what you are writing and picks the words to look for.

To get a 2K or 4K result straight away, turn on **AI upscale** in the settings before you make it. On a result you can see it large, download it, use its settings again, **Touch up** (Edit → Image), send it to Video, make **Variations** of it or change it by words.

<a name="change-by-words"></a>

### Change by words

While you look at a result, just write the change in the box below it. For other pictures, press **Change by words** on a picture in the Library, on a character or in Edit → Image. **From a picture** brings in a photo of your own.

- **Point and say.** Move over the picture and the hair, eyes, expression, top, bottom, shoes, hat, glasses or background lights up. Press it and say what it should be: "platinum blond", "a black leather jacket", "a window over a city at night". You can also just write the change.
- **Keep the rest** is on: everything outside the changed place goes back to the original pixels. Turn it off to **Let all of it change**, for example the mood of the whole picture.
- **Paint the spot** when a word is not enough, and **Take from another picture** to borrow the clothes or hair from another photo.
- **Order of changes** keeps every step. Go back to any of them, or to the first picture, and carry on from there.

**Ideogram 4.6** does this by default. **Qwen Image 2.1** and **FLUX.3** can be chosen under the box. Faces or small details can still shift, so compare with the original.

### Variations

Six new pictures grow from one, each going another way: under the sea, into high summer, into a woodblock print, or down to the size of a hand. Press **Variations** on a result, or open a picture in the Library and press **Variations** there. If you started **From a picture** of your own, press **Vary**.

- Point at one of the six and the middle picture melts into it. Press it and it takes the middle, and six more grow from it.
- The pictures you came through stay small at the top. Press one to go back to it and its six.
- If you have a direction in mind, put a word in the field below: "to summer", "scary", "as a watercolour". **Vary again** makes six others.
- The middle picture can be seen large, changed by words, sent to video, made 4K or downloaded. **Fold** goes back to the plain result.

The small AI on this computer reads the picture. A connected AI (Claude, Gemini or Codex) thinks of where it could go; it is sent the description only, never the picture. Without one, AWIW picks from a list of its own. **FLUX.3** paints, or **Qwen Image 2.1** when that is missing. For a remix that takes from many pictures at once, see [Civitai → Remix](civitai.en.md#remix).

### Mix models

**Mix with other models** draws with two or three models of the same family at once, in the ratio you choose. **Show the ratios** lays out small pictures of each ratio to pick from: 11 for two models, 66 for three. No new model file is made.

## Video

1. Choose a model: Wan 2.2, LTX 2.3, MiniMax H3 or FastH3 Omni. What each accepts (start picture, end picture, references, sound) depends on the model.
2. Write what happens in one line. Put a picture in and the video starts from it; without one it starts from the words alone.
3. Out of ideas? **Ideas** suggests three. **Split by seconds** turns your line into three timed moves. Each move can be changed, and **One sentence again** goes back. The **Writing AI** in the settings does both. Even with a signed-in AI, a picture is read on this PC and only the words are sent.
4. Set length, size, sound and LoRAs, then press **Make it**. **Finish in Edit** takes the result to Edit → Video for trimming, captions, sound and 4K.

A model that accepts a long length does not promise good results at that length.

## Motion

Motion puts the person in a picture into the movement of a video. The sentence in the box says how; turn its last word to choose the way:

- **follows** keeps your person, outfit and place and copies only the movement and expression from the video. It runs on SCAIL-2, **Quickly (6 steps)** or **With care (40 steps)**.
- **steps into** keeps the video's stage and music and puts your person in. It runs on MiniMax H3 with a character swap LoRA and needs the H3 Relay custom nodes. It needs a lot of graphics memory (about 32 GB is recommended).

Bring the picture and the video from the Library or this PC, or look for a movement on free video sites (Pexels, Pixabay, Coverr, Mixkit). Some sites need a free key, which **Where to look** asks for. Imported videos keep their source, uploader and licence.

Before making, local AI does the hard parts and shows each step: cutting out the person, checking the face size, framing the reference, blurring the original face, removing people at the edge. You can turn these off. Long clips are made in pieces and joined. The result is saved in **Library → Videos**, folder `video/Motion`.

## Music

1. Choose a story beside the record, or write your own in the box. A story brings a fitting genre, voice and mood; words you chose yourself stay. **Have AI write some** gives new stories with their lyrics.
2. Press **Have them written** for lyrics by an AI, or **Write them** to open the notebook. The writing AI and the model (YuE2 or [ACE Music](https://acemusic.ai) V1 Flash) are in the settings. Empty lyrics give an instrumental; ACE Music has the fuller sound for music without a voice. Write tempo and key in the sound description (96 BPM, E minor): they are followed roughly, not exactly.
3. Press **Make it** and listen. The stage can show the lyrics while it plays.

YuE's length is a maximum; ACE Music's is a target. A full set of lyrics and a clean ending are not guaranteed, so listen before keeping a song.

**Repaint** in the settings makes a section of a finished song again or extends the ending, and saves the result as a new file without touching the original. The section to make again is 3 to 90 seconds; set its end past the song to go on from there. ACE-Step 1.5 Turbo does this, whichever model made the song. To keep the rest exactly as it was, save as FLAC, because MP3 changes the sound a little when it is saved.

## Voice

**Speak.** Type the line, set who speaks and how on the stage or write the direction yourself, and make up to four voices to choose from. Keep the one you like and it says your next lines. You can also begin from one of the 16 voices on the stage, from a recording or from one of your characters. The speech model is VoxCPM2; models of your own made from it, and LoRAs, appear in the list when they are in `models/tts`. A direction in Korean is put into English by the connected AI before it is sent.

**Transcribe.** Press **Record now** (up to 2 minutes), **Choose a file** (WAV, MP3, FLAC, M4A, OGG) or **From assets**, then take it down with Qwen3-ASR or Whisper large-v3-turbo. Edit the text and save it as a Voice work. Timing covers only the whole recording, not each word.

Voice uses its own Python environment. The first preparation borrows the built-in ComfyUI's Python; ComfyUI does not need to keep running.

## Character

A character is a person you can use again and again, in videos and on the canvas.

1. **Describe them.** One sentence says who they are; turn or press a word to change it (age, build, hair, clothes and so on). **More of the face** adds the finer features, and **Surprise me** mixes them.
2. **Choose a face.** Press **Meet the faces**, or **Start from a face you have**. The faces stand in the light; press one behind to bring them forward, meet more, then press **This face**. The chosen face is what every later picture is held to.
3. **Take the pictures.** The person now stands in a room. Walk closer with the wheel and drag sideways to turn them round: face, upper body, whole body, and an optional bare body, from the front and the back. The sentence in the box says what to do with the picture you are looking at: take the missing ones, take it again, use your own, **change it by words** or touch up its colour and size.
4. **Check the likeness.** Each picture shows how alike it is to the chosen face. The score is a hint, not proof; you decide which one to use. Earlier pictures stay.

**Voice.** Walk close to the face, write one line and hear it in three voices. Keep one, and every later video of them speaks in that voice.

The settings, or a pack with the original pictures, can be exported to a file. Walk videos and the trash are in [Library → Characters](assets.en.md#characters).

## Where results go

Results of the built-in ComfyUI are saved under `output/comfy` in the app folder: `Images/Generated`, `Videos/Generated`, `Music/Generated`, `Voice`, and `Characters/<character>` for character pictures. Every saved result also appears in the Library. See [Data and backups](user-data-backup.en.md).
