# Make something in Create

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](composers.md)

**Create** has six tabs: **Image**, **Video**, **Motion**, **Music**, **Voice** and **Character**. To change a file you already have, use [Edit](editing.en.md). To make a film from many cuts, use the [Director](director.en.md) canvas.

## How every tab works

Each tab is a stage. The result you are making fills the middle. A floating box at the bottom holds what you ask for, with small chips that show the model and main settings. **All settings** opens one drawer with everything else. Results you made appear under **Takes**, so you can step back to an earlier one.

- **Works.** Your inputs and settings are a *work*. Use **New work**, **Open saved work** and **Save work** in the work bar. A work is not a file; a result is a file in the Library.
- **Engine.** Image, Video, Motion and Music use ComfyUI. If the engine is off or a model is missing, the tab says so and points to **ComfyUI → Launcher** or **Model Hub**. Voice has its own runtime.
- **From the Library.** Pictures, videos and sounds can be sent here from the Library; the tab opens with them already in place.

A blank work you never touched is not saved. After a lost connection, check whether the job finished before you press the button again.

## Image

1. Choose a model. Supported families are Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image and MOSS-Image.
2. Write the prompt in the floating box. Add LoRAs and set their strength, choose the shape and size, and change sampling in **All settings**.
3. Press **Generate image**. The result is saved in the Library automatically.
4. Use **Upscale** or **Polish** on a result when their models are prepared.

**AI Remix** starts from a reference picture: an AI reads its subject, framing, light or style, proposes prompts, and you generate a new picture from the one you pick. It writes a new prompt; it does not change the reference itself. To change a picture's pixels, open it in **Edit → Image**.

## Video

1. Choose a model: Wan 2.2, LTX 2.3, MiniMax H3 or FastH3 Omni. What each accepts (start picture, end picture, references, sound) depends on the model.
2. Write what happens in one line. Put a picture in and the video starts from it; without one it starts from the words alone.
3. Out of ideas? **Ideas** suggests three. **Split by seconds** turns your line into three timed moves. Each move can be changed, and **One sentence again** goes back. The **Writing AI** in the settings does both. Even with a signed-in AI, a picture is read on this PC and only the words are sent.
4. Set length, size, sound and LoRAs, then press **Generate video**.

A model that accepts a long length does not promise good results at that length. Upscaling a finished video is offered after generation; it can also be done later in **Edit → Video**.

## Motion

Motion makes the person in a picture move like the person in a reference video. Choose a **Way**:

- **Move my picture** keeps your person, outfit and place and copies only the movement and expression from the video. It runs on SCAIL-2 in **Speed (6 steps)** or **Quality (40 steps)**.
- **Swap the person** keeps the video's stage and music and puts your person in. It runs on MiniMax H3 with a character swap LoRA and needs the H3 Relay custom nodes. It needs a lot of graphics memory (about 32 GB is recommended).

Choose the **Base picture** and the **Reference video** from **Assets**, **This computer** or **Stock search**. Stock search looks on free stock sites (Pexels, Pixabay, Coverr, Mixkit); save their keys in **Key settings**. Imported videos keep their source, uploader and licence.

Before making, local AI does the hard parts and shows each step: cutting out the person, checking the face size, framing the reference, blurring the original face, removing people at the edge. You can turn these off. Long clips are made in pieces and joined. Press **Make**. The result is saved in **Library → Videos**, folder `video/Motion`.

## Music

1. Choose a story beside the record, or write your own in the box. A story brings a fitting genre, voice and mood; words you chose yourself stay. **Have AI write some** gives new stories with their lyrics.
2. Press **Have them written** for lyrics by an AI, or **Write them** to open the notebook. The writing AI and the model (YuE2 or ACE-Step 1.5 Turbo) are in **All settings**. Empty lyrics give an instrumental.
3. Press **Make it** and listen. The stage can show the lyrics while it plays.

YuE's length is a maximum; ACE-Step's is a target. A full set of lyrics and a clean ending are not guaranteed, so listen before keeping a song.

With a compatible ACE-Step setup, **Repaint** in the settings makes a section again or extends the ending, and saves the result as a new file without touching the original. Details (Korean): [Music Repaint](music-repaint.md).

## Voice

**Speak.** Type the line, set who speaks and how on the stage or write the direction yourself, and make up to four voices to choose from. Keep the one you like and it says your next lines. You can also begin from a recording or from one of your characters. The speech model is VoxCPM2; models of your own made from it, and LoRAs, appear in the list when they are in `models/tts`. A direction in Korean is put into English by the connected AI before it is sent.

**Transcribe.** Press **Record now** (up to 2 minutes), **Choose a file** (WAV, MP3, FLAC, M4A, OGG) or **From assets**, then take it down with Qwen3-ASR or Whisper large-v3-turbo. Edit the text and save it as a Voice work. Timing covers only the whole recording, not each word; see [Voice transcription timing](voice-transcription-timing.md) (Korean).

Voice uses its own Python environment. The first preparation borrows the built-in ComfyUI's Python; ComfyUI does not need to keep running.

## Character

A character is a person you can use again and again, in videos, on the canvas and in stories.

1. **Describe them.** One sentence says who they are; press an underlined word to change it (age, build, hair and so on). **More details** opens the finer features.
2. **Choose a face.** Press **Make face candidates**, or bring a picture in with **From Assets**. The candidates stand in the light; tap one behind to bring them forward, then press **This face**. The chosen face is what every later picture is held to.
3. **Make the views.** The person now stands in a room. The reference views are how near you stand (face, upper body, whole body, and an optional bare body) and which side you see (front, back). Use the wheel to walk closer and drag sideways to turn them round. Press **Make the pictures still missing**, or **Make only this one** for a single view.
4. **Check the likeness.** Each view gets up to three tries; the one most like the chosen face is put in use. A view that is not alike enough waits for you to confirm it. The similarity score is a hint, not proof; you decide.

More you can do:

- **Voice.** Walk close to the face to hear the person say one line in three voices, and keep one. Every later video of them speaks in that voice.
- **Places.** A place made on the canvas can be kept as the character's own place.
- **New version.** **Edit as a new version** starts from the chosen face only; old views and approvals are not copied.
- **Export character** saves the settings or a pack with the original pictures.

Walk videos and the trash are in [Library → Characters](assets.en.md#characters).

## Where results go

Results of the built-in ComfyUI are saved under `output/comfy` in the app folder: `Images/Generated`, `Videos/Generated`, `Music/Generated`, `Voice`, and `Characters/<character>` for character pictures. Every saved result also appears in the Library. See [Data and backups](user-data-backup.en.md).
