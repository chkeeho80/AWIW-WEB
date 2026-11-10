# Manage assets in Library

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](assets.md)

**Library** brings together models, images, videos, music, voice, prompts and character materials on your PC. Registering a folder builds a catalog; it does not copy every original into the app folder. If you have no files yet, you can start in [Create](composers.en.md).

## Register folders and follow preparation

1. Choose an asset category in Library and open **Manage folders**.
2. Browse for folders, then register and scan them. Subfolders are included, so avoid registering both a root and its descendants.
3. Follow scanning, metadata, thumbnail and synchronization status in folder management and the task view in **Records**.

Large collections take time to prepare. Ready items remain usable during background work, but unfinished items may have incomplete search and related information. An inaccessible drive is different from a deleted file; check its connection first.

Unregistering a folder removes that scope from the catalog without deleting the original folder. If files move outside AWIW, check the registered folders and scan status again.

## Find and reuse an asset

Narrow the list using the left classification or folder tree, search and filters. Select an item for the right-hand quick preview. **Open details** shows file information, generation settings, provenance and linked assets. Available information depends on retained metadata and verified relationships.

- **Images and videos:** inspect generation information and used models, then send supported items to Create or Edit.
- **Music & voice:** play audio and choose supported actions such as reusing generation settings or transcription.
- **Prompts:** search saved text and reuse it in supported creation workspaces. Inputs from supported generations, including prompts, lyrics and speech text, are archived automatically. Transcription results are saved as Voice work, not Prompt assets.
- **Models:** inspect file type, family and provenance before using the file in a compatible generation setup.

Opening an item or sending it elsewhere does not generate anything. **Saved work** contains drafts and settings; a **result asset** is an actual file.

## Models and Components

Use **All types** in the Models tree to browse model types and families. The default list excludes **Auxiliary** and **Other**, while retaining the total collection count. Select those types or a folder to inspect their files. When supporting components are enabled, open **Components** from the tab inside Models.

Auxiliary classification needs evidence such as verified file identity, declared purpose or an inspected processing structure. Lightning or Turbo in a filename alone does not move a file. Missing role evidence preserves an already identified LoRA, Checkpoint or Diffusion type.

Inspect an individual model's role and evidence in its details. Correct an Auxiliary or Other classification through **Use as a generation model** or **Change classification**, or return to automatic classification. This local preference does not change the original file type or location.

## Connect Civitai information

Prepare an API key in **Settings → Civitai** for authenticated synchronization. Local registration does not require a key. Model details may show a matched version, examples, triggers and related images.

A name or short-hash candidate is different from a confirmed file match. Review folder failures and activity before retrying. A failed refresh does not itself erase retained information for an unchanged file.

## Characters

Open a character with a selected representative image in **Library → Characters**. Current approved references are distinguished from earlier candidates and reference history, using the same approval records as Create's Character workspace.

Reference face similarity uses the same local comparison results as Create. Profile and back views are distinguished from frontal comparisons. Review the score alongside the image and make approval decisions yourself.

Only intermediate images with exact evidence of generation for a Character work are separated from ordinary Images. Linking a user original does not hide it. Classification itself neither moves nor deletes files.

Select a reference to inspect its details, saved location and generation information, or view it larger. **New version** uses the earlier representative only as a source; it does not copy the old reference pack, approvals or history as new results. The current set has seven standard and two optional body views.

Trash offers restoration and a reviewed permanent-deletion scope. Choose between deleting the record alone and also deleting exclusive generated files. User originals, inherited sources and shared files are preserved. Check the exact targets and preservation reasons before confirming.

## Production flow

**Library → Production flow** maps a Director work's story, references, scenes, reviews and results. Select a work and material to inspect details, then play or enlarge supported media.

Verified intermediate materials are separated from ordinary media lists; final results remain visible there. Files without reliable ownership evidence are not guessed into a work.

Director and Production flow share work and Trash state. Moving a work to Trash preserves files. Review permanent-deletion targets and the treatment of shared files and final results before confirming. See the [Director guide](director.en.md).

## Saved locations and file management

Within managed output, ordinary images use `Images/Generated`, image edits `Images/Edits`, videos `Videos/Generated`, and music `Music/Generated`. Characters are grouped under `Characters/<character ID>`; AI Influencer uses `AI Influencer/<work ID>`.

Explicit destinations and older work paths remain authoritative. Renaming work or updating AWIW does not move earlier files automatically. Find their actual location in asset details.

File actions distinguish removing a catalog record, moving a file and permanent deletion. Do not treat an inaccessible folder as evidence of deletion. Before moving the installation or originals, review [User data and backup](user-data-backup.en.md).
