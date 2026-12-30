# Civitai

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](civitai.md)

The **Civitai** menu brings Civitai's pictures, models and news into AWIW. It has five tabs: **Curate**, **Remix**, **Search**, **Studio** and **Updates**. Registering your own folders works without Civitai. For account features, save your API key in **Settings → Civitai** (the welcome conversation on Home can also save it). Keep the key private.

**Showing**, at the top right, sets the content ratings and with them which remote pictures are shown. The choice applies to Curate, Search and previews; it does not filter your own files or Studio drafts.

## Curate

Curate is a gallery seen from three distances: in front of one picture, the whole wall of one place, and the places side by side (**Step back · see all**, **Step back · other places**).

- **Featured Images** is the selection on Civitai's home page.
- **New feed** builds your own feed from creators, models, base models and prompt rules; **Save feed** keeps it. **Add this creator to a feed** works from a picture's details. These feeds belong to AWIW and do not change who you follow on Civitai.
- **Add a collection** registers a public image collection by URL or ID. **Reorder collections**, then **Save order**. **Remove registration** removes it from AWIW only.

Open **About this picture** to see its prompt and the models it used, when Civitai provides them. **Copy the words** copies the prompt and **Make a picture with these words** opens it in Create → Image. Linked models are filled in from Civitai's resource records; if a version cannot be found through the API, AWIW reads that exact model page instead and does not substitute pictures from another version.

Saved pages can show before a refresh finishes; the refresh state tells you whether you are looking at saved or fresh results.

## Remix

Remix makes one new picture out of several that inspire. Press **Remix** and watch:

1. Forty pictures are drawn from Featured Images and the collections you registered, and laid out on a table.
2. An AI you are signed in to looks them over and takes one thing from each of a few: the subject of one, the composition, light, colour, mood or treatment of others.
3. It joins them into one idea and an image model draws it.
4. The AI looks at the result. If part of the idea is missing, it is drawn once more.

The finished picture stands among its materials, each with what was taken from it; press one for **See it on Civitai**. It is saved in the Library by itself. **Remix again** draws another, and **Past remixes** turns through everything made so far.

Remix needs a signed-in AI (Claude, Codex, Gemini or Grok), ComfyUI running, and one of these image models: Krea 2, Z-Image Turbo or MOSS-Image. If too few pictures are found, add a collection in Curate. To remix one particular picture instead, use **Remix** on that picture in the Library.

## Search and downloads

Search finds models and opens their versions, files and example pictures. Check the exact version and file before downloading; a similar name is not the same file. Download lists separate the model from its extra parts and show purpose, precision, format and size.

Downloads have their own review and destination. Opening a model does not download it. Files that need approval on Civitai link to their page. Downloads go into the built-in ComfyUI's model folders unless **Settings → Model downloads** says otherwise; see [ComfyUI](comfy.en.md#download-folders).

## Studio

Studio prepares what you post on Civitai. It has two sides.

**Image posts.** Press recent pictures or videos, up to 20, and they gather into a post. Drag to change the order; the first is the cover. Press one to see it large with the models, strengths and prompt that go with it. A model that was not recorded can be looked up on Civitai, and the prompt and settings can be hidden. A title, words and up to 5 tags are optional.

**Articles.** Your titles stand in a list beside the page you are writing. Start on an empty sheet or from a template. The editor has headings, quotes, lists, links, pictures and attached files, and **/** opens the list of blocks.

Pictures go up **as JPG and without their workflow**. A 4K picture becomes much smaller, and the original in your library stays as it is. Turn **Send as JPG** off to send the original format, and turn **Include the workflow** on to show the ComfyUI workflow on Civitai. The last choice carries over to the next post. A picture whose prompt is hidden never sends its workflow.

Everything is saved on this PC as you go, and nothing is uploaded while you edit. Before sending, one page shows what stays here and what goes to Civitai. Sending creates an **unpublished draft**; making it public is done on Civitai. If the connection breaks, only the pictures that did not arrive are sent again. Afterwards the post shows whether it is still a draft or published, with its reactions and comments.

## Updates

Updates is a front page of Civitai news: what is new since your last visit on one sheet, older items as lists by month. An article opens as a reading column; **Fetch new posts** brings the news in, and **Fetch this post again** renews one article. When a saved article changes on Civitai, AWIW says so and **Read the latest text** shows the new one. The text is Civitai's original, not a translation.

In **Settings → Civitai**, the visit-domain choice sets which Civitai address links open. It does not change downloads or image addresses.
