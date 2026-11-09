<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

[![Version 0.2.0](https://img.shields.io/badge/version-0.2.0-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0)
![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

**English** · [한국어](README.ko.md)

</div>

**Start with what you have.** AWIW is a local creative workspace you run on your PC and use in your browser. Organize models and media, create images, videos, music and speech, then edit and reuse the results. Work manually, with optional AI assistance, or through MCP from a compatible AI client.

[Get started](#get-started) · [Workspaces](#workspaces) · [AI connections](#ai-connections) · [Guides](docs/README.en.md) · [Releases](https://github.com/chkeeho80/AWIW-WEB/releases)

<!-- Add a current-build walkthrough and screenshots after the corresponding workflows are validated. -->

## Get started

1. Download the source ZIP from the [latest release](https://github.com/chkeeho80/AWIW-WEB/releases/latest).
2. Extract the ZIP completely into a writable folder on **Windows x64** and run **`start.cmd`**.
3. Wait for preparation, then choose **Open AWIW**. The default address is [http://127.0.0.1:4173](http://127.0.0.1:4173).

System Node.js and npm are not required for this path. First-run setup downloads and verifies AWIW's own Node.js and installs production dependencies. Built-in ComfyUI preparation follows server startup. Initial setup needs internet access, disk space and time; **generation models are downloaded separately**.

You can browse registered assets and write prompts before preparing generation models. Prepare the model and runtime for the feature you want to use; ComfyUI, Voice, local AI assistance and subscription-based AI chat have different requirements.

For the full setup and recovery flow, see [First-run preparation](docs/first-run.en.md) and [Current support](docs/current-support.en.md).

If the repository is private, download with a GitHub account that has access. The in-app updater currently reads public official releases only; signing into GitHub in a browser does not enable private-release updates inside AWIW.

## Workspaces

| Workspace | What you can do |
| --- | --- |
| **Home** | Return to recent work, inspect recent results and check preparation status. |
| **[Library](docs/assets.en.md)** | Register existing folders; browse models, supporting components, images, videos, music and voice, prompts, characters and production flows. Inspect metadata and reuse supported assets. |
| **[Create](docs/composers.en.md)** | Work with Prompt, Image, Video, Music, Voice and Character. Write manually, choose supported inputs and settings, generate, and reopen saved work. |
| **[Edit](docs/editing.en.md)** | Edit an existing image or video. Use basic image adjustments or supported AI editing; finish video with trim, framing, captions, audio and upscaling. |
| **[Director](docs/director.en.md)** | Make character-based shorts in AI Influencer, including per-cut generation, take selection and assembly. Film is experimental; Music Video and Radio Drama retain saved-work viewing. |
| **[Civitai](docs/civitai.en.md)** | Browse curated image feeds and collections, search models and downloads, and prepare image-post or article drafts. |
| **[ComfyUI](docs/comfy.en.md)** | Prepare and manage environments, open the embedded canvas, find model components, review updates, manage custom nodes and use the console. |
| **[SYNAVIQUE](docs/synavique.en.md)** | Discuss and work with Codex and Claude in a shared conversation using supported, locally authenticated CLIs. |
| **Records** | Follow tasks and inspect activity, execution history and saved work. |
| **Settings** | Manage appearance, language, AI connections, Civitai, download destinations and app updates. |

**Saved work and results are different.** Saved work contains drafts and settings you can reopen; generated results are files registered as assets. Registering a folder indexes existing files rather than moving the whole collection into AWIW.

## A few ways to begin

- **Use an existing collection:** register a folder in Library, inspect an asset, then send supported inputs or settings to a creation or editing workspace.
- **Create a new result:** choose a prepared model, write your prompt, generate, and keep the result in your library for the next task.
- **Make a character short:** establish a representative character image, approve reference views, then configure cuts in AI Influencer, choose takes and assemble the short.

The [user guides](docs/README.en.md) describe preparation, saving and reuse for each workflow. Model availability and result quality depend on the selected engine, input and hardware.

## AI connections

AI assistance is optional; manual authoring and supported manual creation do not require a chat subscription.

- **Local AI assistance** uses separately prepared models for tasks such as writing and image analysis. These models are separate from the image/video generation model.
- **SYNAVIQUE and production chats** use supported Codex and Claude CLIs installed and signed in with your own accounts. Provider subscriptions, limits and permissions apply.
- **External MCP clients** can discover and use the AWIW tools enabled for their connection. AWIW must remain running; generation also needs the relevant runtime and models.

Local storage does not make external AI or Civitai requests offline. See [AI and MCP connections](docs/local-mcp.en.md) for connection choices and permissions.

## Project status

AWIW is in active development. Versioned releases record tested milestones while development continues.

- Core asset, creation and editing workflows are available, with model-specific preparation and limitations.
- AI Influencer supports manual and AI-assisted production; facial identity, voice consistency and longer sequences still need further testing and refinement.
- Film is experimental. New Music Video and Radio Drama production is on hold; existing saved work and media remain accessible.
- Managed setup targets Windows x64. Hardware requirements vary by model; support for a configuration is not a guarantee for every generation workflow.

Read [Current support](docs/current-support.en.md) before choosing models or planning a production, and [Release notes](docs/releases.en.md) for version changes.

## Documentation and data

- [User guides](docs/README.en.md): start here for the current workspaces.
- [Data and backups](docs/user-data-backup.en.md): preserve conversations, drafts, models and media when moving or updating an installation.
- [App updates](docs/app-updates.en.md): update requirements, verification and recovery limits.
- [API and MCP reference](docs/api.en.md): technical contracts for integrations.
- [Source and distribution layout](docs/release-packaging.md): startup, rebuilding and distribution; detailed guide in Korean.

Git clone and asset registration are not backups of your creative work. Keep copies of your original files and application data before moving an installation.

## Feedback and support

AWIW is a personal project shared while it grows. [Report a problem or suggest an improvement](https://github.com/chkeeho80/AWIW-WEB/issues). If you would like to support its development, you can [buy me a coffee on Ko-fi](https://ko-fi.com/Z8Z41U9HEB).

## License

Copyright (C) 2026 chkeeho80 and AWIW contributors. AWIW's original application code and documentation are licensed under **GPL-3.0-only**; see [LICENSE](LICENSE).

Third-party code, models, runtimes and media retain their own terms. See [Interface asset credits](public/ASSET-CREDITS.md) and [Default Voice recording credits](resources/voice-presets/README.md). Using AWIW does not by itself apply the app's GPL license to your input files or generated media.
