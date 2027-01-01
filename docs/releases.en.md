# AWIW release notes

[한국어](releases.md) · [All GitHub releases](https://github.com/chkeeho80/AWIW-WEB/releases)

Reviewed changes are grouped into versioned releases. Each GitHub release fixes its source and downloads to a specific version; later fixes receive a new version.

## 0.3.1 · 2027-01-01

This version repairs the faults found by really using 0.3.0, and rebuilds Reminique as a single star.

**The in-app update of 0.3.0 is faulty and cannot bring you to this version.** See "Install and update" below.

### New

**Reminique**

- Press the star on any screen and talk. It remembers what you ask it to, says a word when you choose something that goes against it, and can forget again.
- The Reminique menu is now the star's home: its dreams and the works it saw, the looks it had, what it knows of you, and your days together.
- The former talk windows and record screens are gathered into this one star.

**Pictures**

- **Variations**: six different pictures grow out of one. Press the one you like and it goes on from there.
- **Make it 4K**: enlarge a picture to 4K from the library and from Edit, with a model of your choice if you like.
- Press a picture opened in the library to see it over the whole window.
- Prompts inside pictures are read from many more kinds of ComfyUI workflows.
- When you delete a file that a canvas, draft or character uses, the window says where.

**Civitai Studio**

- Pictures go up as JPG and without their workflow by default. Each post can choose otherwise.
- New pictures join the recent row by themselves, and 4K ones are marked.

**Songs and Canvas**

- The words of a song you bring in can be written down by listening. Put lines right or paste the real lyrics, and they are matched to the song.
- Lyrics are matched to songs longer than three minutes too. A long song takes a little over a minute instead of about four.

**First installation**

- The start window and the first welcome on Home are new. On a Korean Windows, a start that stops says why in Korean.
- A model brought in by the welcome can make your first picture right away.

### Improved

- The app was run and really used part by part, and about 180 faults were repaired.
- Work goes on after the app closes, a connection drops, a file is damaged or the folder is moved.
- Square and upright pictures are no longer cropped when sent to video, and replacing a person in a short video no longer ends on a frozen picture.
- Long captions and titles of films joined on the canvas are no longer cut off at the sides.
- Edit › Video shows the button that ends a recording.
- Progress of video upscaling and on Home follows the real work.
- Settings such as motion, sorting and the chosen AIs are kept in the app folder and are the same in every browser.
- The in-app update, which could not finish, is repaired.
- The packages the app uses are up to date. The AWIW node pack is 0.1.22.

### Install and update

- **New installation:** download **Source code (zip)** under Assets, extract it to a new folder and run `start.cmd`.
- **From 0.3.0:** the update in Settings cannot bring you here. Install it anew; to take your work along, read [Data and backup](user-data-backup.en.md) first. If you used Git, close the app, run `git pull` and start it again.
- Voice and lip sync you already prepared need **Prepare** once more, because their packages changed.

### Known limits

- AWIW is in development. Results of each model and every hardware combination are not guaranteed.
- A first installation on a new PC with nothing installed has not been checked with this version.
- The in-app update was carried through only in a test copy.
- Transcription and lyric timing (Qwen ASR) use `transformers` 4.57.6 and `accelerate` 1.12.0, which have known weaknesses, because the maker's program supports only these. AWIW opens only the fixed official models with them.

## 0.3.0 · 2026-12-30

Seven weeks of changes since 0.2.0 (2026-11-09). Almost every screen was rebuilt, Director became a single Canvas, and Reminique arrived: a companion that speaks up while you work.

### New

**Canvas**

- Lay out text, pictures, video, sound and people as cards, join them with wires and carry one piece through to the end. Work by hand or ask an AI in words.
- When you ask an AI, its hand moves over the board, placing and joining cards. Ask for a whole film and it first tells you the concept and the order of cuts. It looks at what it made and corrects it.
- Continue filming from any moment of a video, join clips (order, trim, part of the frame, fades), lay a chosen part of a song underneath, and place lyrics at the time they are sung.
- What a canvas makes stays with that canvas. It goes to Assets only when you send it.

**Reminique**

- Remembers, on this PC, what you made and what you chose. It brings up similar earlier pictures and speaks first when you pause. "Stay quiet" lets it rest.
- Press the star to ask about the work in front of you. Reminique also has its own taste and its own look.
- A connected AI writes its words. When it speaks first, only text is sent; the AI on this PC looks at pictures and passes on a description. When you ask the star yourself, the picture on screen can also go to the connected AI. What is sent is listed under the question box and can be switched off item by item.

**Civitai**

- **Remix**: one press, and an AI takes one thing each (subject, composition, light and so on) from featured pictures and your collections to make one new picture. Past remixes can be seen again.
- **Studio**: choose pictures and videos and upload them as a private draft. Everything that will leave this PC is shown first, and you can see whether a post has been published. Publishing is done on Civitai.

**Create and Edit**

- **Motion**: give a person in a picture the movement of a video, or replace the person in a video.
- **Edit by words**: point at the part to change and say it in one sentence. The rest of the picture is kept.
- **Model mixing**: mix two or three models of the same family by ratio and draw at once. No new model file is made.
- **Voice**: describe who is speaking and how they feel to make a new voice. Name the ones you like and keep them.
- **Sound effects**: made from one sentence in Home and Canvas.
- **Video editing**: subtitle lettering, subtitles from song lyrics, and RelayVSR upscaling (2× and 4K).
- **Signature**: make one from text, a logo or AI handwriting and stamp it on pictures and videos.

**AI and connections**

- SYNAVIQUE talks with Gemini and Grok as well as Codex and Claude.
- You are told when an AI stops or reaches its limit. If the app picked the AI, the next one takes over; if you picked it, you are asked first.
- Text written in Korean is translated to English before it goes to a model. Dialogue in quotation marks is kept.
- Private YouTube uploads, scheduled publishing and channel analytics.
- AIs connected through MCP can do much more, and external connections survive an app restart.

**ComfyUI and updates**

- Update ComfyUI from the launcher and go straight back to the previous version if something breaks. A dot marks a new version.
- The custom nodes screen says in one line what each pack does, finds and installs packs, and tracks down the one causing trouble. Packs with a newer version are shown on its first screen, and AWIW's own nodes (0.1.20) are updated there too.
- AWIW nodes now look like ComfyUI's own, and the sampler supports Chroma, FLUX.2 Klein, Ideogram 4 and 4.6.
- The Node.js used by the app can be updated by itself.

### Rebuilt screens

- **Home**: a night sky of everything you have made. One sentence makes a picture, video, music, sound effect or voice.
- **Library**: pictures spread on one table, videos on a film reel, models as a dial with LoRAs around the base, characters on a stage, music and voices as waves.
- **Create and Edit**: the result stands large in the middle and everything you do is in one box below. Saved work is chosen by picture.
- **SYNAVIQUE, Records, Settings, ComfyUI, Civitai**, the side menu and search were rebuilt too.
- Model Hub adds Ideogram 4.6, RelayVSR, SCAIL-2, H3 Character Swap, VoxCPM2 and Stable Audio 3 sound effects.

### Improved

- Library pictures, videos and models, Canvas and SYNAVIQUE open faster and move more smoothly.
- Saved work moved to a database, which reduces the pause when saving. A fault that could remove saved work after a failed read was fixed.
- The same file is no longer stored several times, so less disk space is used.
- App updates no longer stop at databases over 2 GB, and the previous app starts again after an early failure.
- Motion follows only the app's "Reduce motion" setting. Server errors are shown in Korean on a Korean screen.
- The README and guides were rewritten to match the current screens, and code and files no longer used were removed.

### Removed

- AI Influencer, Music Video, Radio Drama and the former Film in Director. Canvas replaces them. Work saved in those screens cannot be opened in this version.
- Create › Prompt and Library › Prompts.
- The Qwen3-TTS and CosyVoice3 voice models, replaced by VoxCPM2.
- The Kromoss entries in Model Hub. Only the makers' own models are offered by default.
- The light theme. There is one dark theme.

### Install and update

- This release has no installation ZIP attached. It records the source and the changes.
- The app's Node.js moved from 24 to 26, so **Settings → Updates in 0.2.0 cannot install this version.** It needs a fresh install in a new folder.

### Known limits

- AWIW is in development. Results of each model and every hardware combination are not guaranteed.
- The full app update and ComfyUI version changes were checked only in test environments.
- A first installation on a new PC with nothing installed has not been checked with this version.
- Handing over when an AI truly stops was checked only with simulated stops.

## 0.2.0 · 2026-11-09

### Included

- Refined Home, Library, Create, Edit, Director, Civitai, ComfyUI, SYNAVIQUE, Records and Settings layouts, with a 1920×1080 baseline and automatic 150% scaling on 4K displays.
- Home links recent results, characters, saved work and readiness information to their respective workspaces.
- Consistent model readiness, settings and save controls for image, video, music and voice creation. Character creation includes candidates, a representative image, reference approvals and generation history.
- AI Influencer supports manual editing and AI Create, with per-cut generation, take selection, a timeline and saving an assembled short video.
- Edit includes basic and AI image editing, plus video trim, framing, crop, subtitles, watermarks, audio and upscaling. Available engines and required models depend on the operation.
- Refined Codex/Claude conversations, work status and approval settings in SYNAVIQUE, plus MCP connections for creation and asset access. Operation permissions and external-service authentication still apply.

### Improvements and fixes

- Improved activity and asset queries that could delay server responses with large libraries and long histories.
- Bundled browser JS/CSS and deferred workspace loading to reduce startup and navigation overhead.
- Improved Civitai Curate queries, cancellation, metadata reuse and thumbnail display.
- Refined empty-draft autosaving, creation/editing work restoration and shared character state across browsers.

### Install or update

- Download `AWIW-0.2.0-windows-x64-source.zip`, **extract it completely into a new folder**, then run `start.cmd`. `SHA256SUMS.txt` contains the attached ZIP's SHA-256.
- This source ZIP does not bundle Node.js, installed dependencies, ComfyUI, generation models or personal data. First-run setup prepares app-owned Node.js and production dependencies, followed by built-in ComfyUI preparation. Generation models are downloaded separately.
- Existing users can review and apply the release in **Settings → Updates**. Automatic application supports Windows x64 Git-clone/source-ZIP installations launched with `start.cmd`. Follow the displayed guidance for local code changes, missing update file catalogs or incompatible update contracts.
- In-app updates exclude existing conversations, settings, assets, models and outputs from source replacement. For a manual installation in another folder, first review [User data and backup](user-data-backup.en.md).
- If the repository is private, sign in to GitHub with an account that has access to view the release and download its files. The app currently checks official public releases only; it does not offer login or token entry for private releases.

### Known limitations

- This project is in active development. Output quality, long generations and every hardware combination are not guaranteed.
- New generation through H3 Ref2VA and external H3 Relay has been retired. Existing results and saved settings are preserved; explicitly select FastH3 Omni or another supported model before generating again.
- New Music Video and Radio Drama production flows remain on hold; saved work and media remain accessible. Film is an experimental production workflow under continued development.
- Voice consistency using AI Influencer audio references needs further validation. Native video-model audio does not guarantee a separately selected speech model's voice.
- Optional AI/MCP features require their respective models, runtimes, accounts and permissions. Generation models and the optional NVIDIA RTX VSR runtime are not bundled.

[First-run preparation](first-run.en.md) · [Current support](current-support.en.md) · [In-app updates](app-updates.en.md)
