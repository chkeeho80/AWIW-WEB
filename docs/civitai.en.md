# Civitai

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](civitai.md)

The **Civitai** menu brings Civitai's pictures, models and news into AWIW. It has four tabs: **Curate**, **Search**, **Studio** and **Updates**. Registering your own folders works without Civitai. For account features, save your API key in **Settings → Civitai** (the welcome conversation on Home can also save it). Keep the key private.

**Content ratings** decide which remote pictures are shown. The choice applies to Curate, Search and previews; it does not filter your own files or Studio drafts.

## Curate

Curate is a gallery seen from three distances: in front of one picture, the whole wall of one place, and the places side by side (**Step back · see all**, **Step back · other places**).

- **Featured Images** is the selection on Civitai's home page.
- **New feed** builds your own feed from creators, models, base models and prompt rules; **Save feed** keeps it. **Add this creator to a feed** works from a picture's details. These feeds belong to AWIW and do not change who you follow on Civitai.
- **Add a collection** registers a public image collection by URL or ID. **Reorder collections**, then **Save order**. **Remove registration** removes it from AWIW only.

Open **About this picture** to see its prompt and the models it used, when Civitai provides them. **Copy the words** copies the prompt and **Make a picture with these words** opens it in Create → Image. Linked models are filled in from Civitai's resource records; if a version cannot be found through the API, AWIW reads that exact model page instead and does not substitute pictures from another version.

Saved pages can show before a refresh finishes; the refresh state tells you whether you are looking at saved or fresh results.

## Search and downloads

Search finds models and opens their versions, files and example pictures. Check the exact version and file before downloading; a similar name is not the same file. Download lists separate the model from its extra parts and show purpose, precision, format and size.

Downloads have their own review and destination. Opening a model does not download it. Files that need approval on Civitai link to their page. Downloads go into the built-in ComfyUI's model folders unless **Settings → Downloads** says otherwise; see [ComfyUI](comfy.en.md#download-folders).

## Studio

Studio is a desk for your own posts. A post is a bundle of pictures with their prompts and models on the back; an article is a letter with a cover, body pictures, categories and templates. Add pictures from the Library, check the prompts and settings, and choose which models to credit.

Edits are saved locally as you go. Opening, editing, previewing or exporting a draft does not upload anything. Sending is a separate, reviewed step and creates an **unpublished draft** on Civitai, not a public post. Check the pictures, details and destination before you send.

## Updates

Updates is a front page of Civitai news: what is new since your last visit on one sheet, older items as lists by month. An article opens as a reading column; **Read the latest text** refreshes it. The text is Civitai's original, not a translation.

In **Settings → Civitai**, the visit-domain choice sets which Civitai address links open. It does not change downloads or image addresses.
