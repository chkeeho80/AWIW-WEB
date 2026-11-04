# Asset library

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](assets.md)

Start by registering the model and media folders already on your PC. Registration builds a catalog; it does not copy every original into the application folder. If you do not have assets yet, continue to [Composer](composers.en.md) and prepare the models you want to use.

## Register folders

1. Open **Assets**, choose the relevant category, and open **Manage folders**.
2. Use **Browse** to select your folders. Review the selection before registering and scanning. Subfolders are included, so avoid registering a root and its descendants separately.
3. Follow scanning, metadata, thumbnail, and sync progress in the folder controls and **Tasks**.

Large libraries can take time to prepare. Ready items remain usable while background work continues; search results and relationships may be incomplete until their metadata has been processed. A changed or temporarily unavailable drive is not proof that its files were deleted. Check connectivity and scan status before removing records.

Removing a folder registration removes its catalog scope; it does not delete that folder's originals. If you move originals outside AWIW, update the registration and scan state rather than assuming catalog entries are restored files.

## Model roles and auxiliary models

Under model types, **Auxiliary models** contains files with a confirmed acceleration, editing, processing or upscaling role. **Other** contains files with an unidentified original model type, files explicitly marked Unclassified by the user, and managed model packages. The default **All models** list omits Auxiliary and Other while keeping the full library count. Select the corresponding type or use folder browsing to inspect these files.

Automatic placement in Auxiliary requires explicit Model Hub functional declarations with verified file hashes, retained download evidence, or inspected processing structures. Lightning/Turbo in a name or acceleration-related tags alone never move a file to Auxiliary. Style and character tags linked to an exact file/version are identified as publisher declarations. Missing functional-role evidence preserves an already identified LoRA, Checkpoint or Diffusion type and its visibility in ordinary lists. Role classification reuses stored evidence and does not itself initiate provider lookups or file hashing.

Open an individual file's **Details → Overview → Model identity** to see its role and evidence. For Auxiliary or Other files, select **Use as a generation model**, choose one or more purposes (Image, Video, Music, Voice or Local AI), and save to show the file in the default and selected-purpose lists. This is also available when the original file type is unconfirmed. **Change classification** can select Auxiliary or Unclassified, or restore **Auto**, which clears both manual role and purpose choices. Original file types and locations remain intact; choices are stored in a separate local preference inside the data folder. A replacement file does not automatically inherit the old file's choice.

## Civitai information

To use authenticated Civitai synchronization, save your API key in **Settings → Civitai**. The settings page links to key creation. After saving, return to the folder and retry synchronization. You can register local assets without a key.

Models can show matched model/version details, examples, trigger words, and related local images. Image details can show the original generation information and the models used. Matching depends on the available metadata and file identity: a name or short hash candidate is different from a confirmed file match.

Sync failures remain available in the folder's failure list and **Activity** even after an active banner is dismissed. Review the reported cause before retrying; a failed refresh does not automatically invalidate previously verified information for unchanged files.

## Find and inspect assets

- Choose Models, Components, Images, Videos, Music, or Prompts, then use the available search, folder, type, and status filters.
- Select an item to inspect its metadata, source information, and related assets. Related local items can open their own details and return to the source.
- Model video covers can play on hover when **Reduce motion** is off. Detail playback is explicit. Network and codec availability affect playback.
- Use the item's actions to send a prompt or image to a composer, reuse recorded generation settings, or open a supported workflow in ComfyUI. Review the destination settings before running anything.

Opening details or sending an item to a composer is separate from generating. Saved work contains drafts/settings; the generated output is a separate file and asset.

## Character materials

**Assets → Characters** lists characters with a selected main image. Open a character to see its currently approved references pinned above earlier generated results and unapproved images. This uses the same approval records as the Character composer, so replacing an approved reference is reflected here. Images brought in from existing assets are distinguished from new generated outputs.

Only images with exact evidence of generation for a Character work are omitted from the ordinary **Images** list. Linking a user original to a character does not hide it, and older files without sufficient evidence are not guessed into this category. Confirmed intermediate outputs remain out of ordinary lists after the Character is trashed or its record is purged. This classification neither moves nor deletes files; existing asset IDs and direct media access remain available.

Select an image or **Details** to open the standard asset view with its filename, full saved path, generation information and metadata. **View larger** opens an enlarged image. Closing details returns to the same Character and Trash view.

Use **Trash** at the bottom of the sidebar to inspect images linked to deleted Characters. Restoration requires confirmation and keeps the original file locations. After a Character record is purged, only files with retained generation evidence appear in a read-only archive; this does not restore the Character.

In Trash, **Permanently delete** lets you remove the Character record alone or also remove its exclusive generated candidates and references. Review the exact files and preservation reasons before confirming. User originals, inherited source images and files shared with other work are kept. A file-processing failure leaves the Character intact and reports the result. Remaining exclusive files can be reviewed separately afterward.

**New version** uses the previous representative only as a source image. It does not copy the previous reference pack, approvals or generation history as new results. Edit or select the new representative before generating that version's references. The active generation, approval and video-reference set consists of seven standard views plus two optional body views. Retired left/right three-quarter files and historical records are preserved but are no longer active references or new generation targets.

## Where new outputs are saved

Inside the managed output folder, ordinary images use `Images/Generated`, image edits use `Images/Edits`, videos use `Videos/Generated`, and music uses `Music/Generated`. Character work is grouped under `Characters/<character ID>/Candidates`, `Portrait`, and `References/<view name>`. AI Influencer uses `AI Influencer/<work ID>`. Manual generation and AI requests use the same output categories.

Explicit user destinations and existing Director work paths remain authoritative. Renaming a Character or updating AWIW does not move earlier files. Open the asset's **Details** to find the actual location of an older output.

## Production materials

**Assets → Production materials** groups a Director work's story, references, scene takes, reviews, and results on a connected map. Select a work, pan or zoom the map, then select a material to inspect it. **View larger** opens supported images and videos in a centered viewer.

Materials with a confirmed work link are kept out of ordinary media lists; final results remain available there. Existing items without a reliable work link are not guessed into a work.

Director and Production materials share the same work and Trash state. **Move to Trash** hides the work while preserving its files and allowing restoration. Its intermediate materials do not reappear in the ordinary lists. Permanent deletion shows the exact supported scope before confirmation. Final outputs, user originals, and shared files are preserved; delete a final output separately from its asset actions if that is what you intend.

## Files and recovery

File actions explain whether they change a catalog record, move a file to recoverable storage, or permanently delete it. Review the displayed scope rather than assuming every category uses the same file operation. Asset registration and a Git clone are not backups of your originals or creative work.

See [Data and backups](user-data-backup.en.md) before moving an installation or reorganizing source folders.
