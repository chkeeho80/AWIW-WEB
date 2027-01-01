# Library

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](assets.md)

The **Library** keeps the models, pictures, videos, sounds and characters on your PC in one place. It has six screens: **Images**, **Videos**, **Music & voice**, **Models**, **Characters** and **Film**. Each shows its files in its own way, but folders, choosing, favourites and details work the same everywhere.

## Folders

Registering a folder builds a catalogue; it does not copy or move your files.

1. Open **Folders** on Images, Videos, Music & voice or Models.
2. Press **Add a folder** and choose it. Subfolders are included, so do not register a folder and one of its subfolders separately.
3. Files appear as they are read. Previews, generation details and Civitai matches are filled in in the background. Follow progress in **Records**.

Images, videos and sounds share the same media folders: one folder shows its pictures on Images, its videos on Videos and its sounds on Music & voice. Model folders are registered on Models. **Unregister** removes a folder from the catalogue without touching the folder.

Large folders take time. Work keeps going while AWIW runs, even if you change screens. A drive that is not connected is not the same as a deleted file; check the drive before you remove anything.

## Images

Images is one large table of pictures. The first view shows recent pictures large; **See them all on the table** steps back to the whole collection. Use the wheel to walk closer or step back and drag to move. Sort the table by **Time**, **Model**, **Folder** or **Shape**, and type a name, model or folder to find a picture. Pictures close in meaning light up after those that have the letters.

Walk up to a picture to open it where it lies. Press the opened picture to see it fill the window: the wheel brings it nearer, dragging moves it, and another press puts it back. Its details show the prompt, model, LoRAs and settings it was made with, when the file holds them. From there you can make **Variations** of it, **Change by words** (Create → Image), **Touch up** (Edit → Image) turn it **To video** or **Make it 4K**. The 4K picture is saved as a new one with its prompt and model information, and the original stays. SeedVR2 does it by default; the arrow beside it lists the other upscale models you have installed. **More** has the rest: make with the same settings, follow a movement, open it as a ComfyUI workflow, send it to Civitai Studio, download, export its information or save a clean copy without it. Notes, tags, collections and favourites are kept here too. A picture made with mixed models shows each model and its share. **The way of this picture** shows what it came from, how it was changed and which works use it; press one to go there. **Copy** beside the settings takes them all at once.

**Model links.** A picture's model is linked only when the file's identity confirms it. When only the file name matches a model in your library or on Civitai, the picture shows the candidate and asks; it is linked after you press **Yes, it is**. **No** keeps it unlinked, and **Take back** undoes your answer.

## Videos

Videos is one film that bends away to both sides. The frame in the middle faces you and plays; the line below is the whole library, newest on the left. Each day starts with a blank frame carrying the date. Open a video to see it large with what you can do: **Edit** (Edit → Video), **Use as motion** (Create → Motion), send it to Create → Video, reuse its settings, or open its workflow.

## Music & voice

Music & voice is one wave; every sound is a bar passing through it. Press a bar to open it where it stands: a record for music or a ring for speech grows out of the bar and the sound plays. **Find by name, mood or lyrics** searches. Open a song in Create → Music or speech in Create → Voice to work on it again.

## Models

Models is a dial. One base model stands in the middle; the LoRAs of its family turn on an arc above it. Turn the arc with the wheel, by dragging or with the arrow keys. Open a LoRA at the front to put it in the middle with the pictures made with it.

- Write a memo and your preferred strength for each model; the strength Civitai's own examples used is shown beside it.
- **Find a model** searches by name. **Folders** manages model folders.
- **Auxiliary models** (text encoders, VAEs, upscalers and similar files) are kept off the dial. Press **Auxiliary models** on the screen to open their list.
- A model's details show its type, family and where it came from. You can change its classification or return it to automatic.

Model files used by ComfyUI and model folders registered here are separate things: registering a folder here does not make ComfyUI see it. Only the model folders you bring in during the first-run welcome are linked to the built-in ComfyUI for you. See [ComfyUI](comfy.en.md).

<a name="characters"></a>

## Characters

Characters is a stage. One person stands in a dark room at their real height. A strip of faces picks who; when it rests, that person walks out of the dark, or rises out of it as a still picture. Click to bring them near; step back to see the whole cast standing in rows. These are the same people you make in [Create → Character](composers.en.md#character).

- **Make a walk** creates a short walking video, cut out from its background. The first walk installs the BEN3 cut-out model into ComfyUI (about 465 MB, then ComfyUI restarts). For someone who already has a walk, **Make the walk again** also offers **Remove the walk**, which returns the character to a still; the video stays in the Library.
- Only people whose face you have chosen stand here. **Move to trash** hides a character. In the trash you can bring it back or **Delete for good**. Before deleting for good you see which files go and which stay. **Also delete images generated exclusively for this character** is ticked from the start; untick it to keep the pictures. Pictures another work still uses, your own originals and shared files are kept.

Pictures made only for a character (candidates, views) are kept out of the ordinary Images list.

## Film

Film shows what each canvas of the [Director](director.en.md) made, as the film it made. The film plays in the middle; the cut that is playing is named beside it, with its place, people and props wired in. Under it the film lies as its cuts. Turn the wheel to go to the next canvas. Step back to see all canvases as posters; step in to see everything one canvas made, by kind, including earlier takes.

What a canvas makes is saved under `output/comfy/Canvas`. It is not mixed into the general Images and Videos lists unless you press **To Assets** on the canvas.

## Removing things

Removing a catalogue record, moving a file and deleting a file are different actions, and the dialog says which one you are doing. A video or picture whose file is already gone keeps only its record, which you can remove. Before moving the app or your folders, read [Data and backups](user-data-backup.en.md).

## Where generated files go

Inside the built-in ComfyUI's `output/comfy`: `Images/Generated`, `Images/Edits`, `Videos/Generated`, `Music/Generated`, `Voice`, `Characters/<character>` and `Canvas`. Older works keep the folders they already used; renaming a work or updating AWIW does not move files. A file's details show where it really is.
