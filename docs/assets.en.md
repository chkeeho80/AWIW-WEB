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

Under model types, **Auxiliary models** contains files with a confirmed acceleration, editing, processing or upscaling role. **Other** contains files without a confirmed creative type or role, plus managed model packages. The default **All models** list omits Auxiliary and Other while keeping the full library count. Select the corresponding type or use folder browsing to inspect these files.

Automatic classification uses verified Model Hub file hashes, inspected structures and established model information. A filename or the presence of Civitai metadata alone does not establish a support role. Ordinary style and character LoRAs and confirmed generation backbones remain creative models.

Open an individual file's **Details → Overview → Model identity** to see its role and evidence. Expand **Change classification**, choose Auto, Creative model, Auxiliary model or Unclassified, and save. **Auto** restores the available evidence. The original file type and location remain intact; choices are stored in a separate local preference inside the data folder. A replacement file does not automatically inherit the old file's choice.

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

## Production materials

**Assets → Production materials** groups a Director work's story, references, scene takes, reviews, and results on a connected map. Select a work, pan or zoom the map, then select a material to inspect it. **View larger** opens supported images and videos in a centered viewer.

Materials with a confirmed work link are kept out of ordinary media lists; final results remain available there. Existing items without a reliable work link are not guessed into a work.

Director and Production materials share the same work and Trash state. **Move to Trash** hides the work while preserving its files and allowing restoration. Its intermediate materials do not reappear in the ordinary lists. Permanent deletion shows the exact supported scope before confirmation. Final outputs, user originals, and shared files are preserved; delete a final output separately from its asset actions if that is what you intend.

## Files and recovery

File actions explain whether they change a catalog record, move a file to recoverable storage, or permanently delete it. Review the displayed scope rather than assuming every category uses the same file operation. Asset registration and a Git clone are not backups of your originals or creative work.

See [Data and backups](user-data-backup.en.md) before moving an installation or reorganizing source folders.
