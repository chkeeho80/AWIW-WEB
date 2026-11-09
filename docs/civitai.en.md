# Civitai in AWIW

[User guides](README.en.md) · **English** · [한국어](civitai.md)

Civitai provides model information, example images, public collections and news. Local asset registration works without a Civitai key. To use authenticated synchronization or account actions, save your key in **Settings → Civitai**, then return to the original action and retry. Keep the key private.

Choose **Content ratings** before browsing remote images. The same selection applies to Search, Curate and remote previews; it does not filter your local assets or Studio drafts. Provider availability and account restrictions may still limit returned content.

## Search and model information

**Search** finds models and opens their versions, files and examples. Inspect the exact version and file rather than relying on a similar display name. When a local asset is identified, its details can show the saved Civitai metadata and related images. Generation metadata may be incomplete; AWIW does not invent settings that the provider has not supplied.

Downloads use their own review and destination selection. Merely opening model details does not download weights or start generation. If a file needs provider access approval, follow the displayed source link and requirements.

Download lists separate model files from components and show purpose, precision, format and size before the filename. Required/optional groups follow identity-matched Civitai information and the provider's component default. Components with unconfirmed requirements and other files remain available; check the model's setup instructions. These groups describe Civitai's published files, separately from Model Hub's readiness for your current ComfyUI setup.

## Curate feeds and collections

Start with **Featured Images** at the top of Curate to browse the actual Civitai homepage selection. This is separate from a general popularity feed; homepage account preferences and display order may differ. Source failures show an error and a retry action. Choose **New feed** to build and save custom filters. Choose **Reorder** beside image collections, adjust their order, then **Save order**. Cancel keeps the original order; movement controls stay hidden while browsing.

In **Curate**, combine creators, models, base models and prompt rules to browse an image feed. Apply edited filters to inspect results and save the feed when you want to return to it. Creator actions in image details can add the identified creator to a saved local feed. These feeds belong to AWIW; they do not change who you follow on Civitai.

Curate's left-hand list also accepts public **image collections** by URL or ID, or through collection search. Opening a registered collection shows its images, available prompts and related model information. Removing a registration removes it from AWIW's list, not from Civitai. Unsupported collection types and access failures are reported rather than replaced with unrelated images.

Saved first-page results can appear before a refresh completes. Use the shown refresh/error state to distinguish cached content from current results. Popularity results from multiple sources are not a single complete global ranking, and missing public metadata is different from missing local file metadata.

Linked models are supplemented from Civitai image resource records. If the public API cannot find a version, AWIW can read the website details and examples for that exact model/version. Existing content ratings apply to examples; images from another version are not substituted. Website metadata alone does not verify download files. Confirmed model and version names and their Civitai links remain available even when additional model-page details or downloadable files cannot be read. Attribution alone does not establish download or local execution availability.

## Prepare Images and Article drafts

**Studio** keeps local image-post and article drafts. Add registered images, review prompts and generation settings, and choose which identified model resources to include. Articles use a formatted editor with article tools, cover/body images, categories and templates. Open the relevant tools when preparing those parts.

Edits are autosaved locally. Check the saved/error state before closing the app. A save conflict preserves your pending content and provides recovery choices; avoid replacing a newer saved draft without reviewing it.

Opening, editing, previewing, saving or exporting a local draft does not upload it. Remote submission is a separate reviewed action and prepares an unpublished Civitai draft, not public publication. Inspect the exact selected files, metadata and destination before submitting. If the result is uncertain, check the original operation or recovery action before creating another remote draft.

## Read announcements and change logs

**Updates** groups announcements, change logs and tracked articles. Select an item to read it inside AWIW, or use **Focus reading** to give the body more room. Search works on retained content. Refresh/retry controls show feed errors while preserving already saved articles when possible. The reader displays Civitai's original text; it is not an automatic translation service.

In **Settings → Civitai**, the visit-domain choice controls newly returned Civitai page links. It does not change API, image CDN or download destinations, and cannot rewrite links already posted in a chat.
