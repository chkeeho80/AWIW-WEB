# AWIW release notes

[한국어](releases.md) · [All GitHub releases](https://github.com/chkeeho80/AWIW-WEB/releases)

Reviewed changes are grouped into versioned releases. Each GitHub release fixes its source and downloads to a specific version; later fixes receive a new version.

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
