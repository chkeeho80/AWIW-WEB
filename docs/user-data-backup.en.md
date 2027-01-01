# Data and backups

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](user-data-backup.md)

> [!IMPORTANT]
> AWIW has no button or command that backs up and restores everything. ComfyUI update recovery and the app updater's own backup each cover a limited part; neither is a full backup of your data.

This guide explains how to keep a manual copy and its limits.

## Know what is stored where

`APP` is the AWIW application folder. `DATA` is the data folder used by the running server: `APP/.awiw-data` by default, or the folder set with `AWIW_DATA_DIR`. Changing that variable **does not move existing data**.

| Data | Location | What to keep in mind |
| --- | --- | --- |
| Library records: registrations, categories, tags, links, generation and activity records | Several SQLite databases in DATA | Records are separate from the files themselves. Copying a live `.sqlite3` file can miss recent changes held in WAL files. |
| Saved work from Create and Edit, and characters | `works.sqlite3` in DATA, with the `composer-work-archive`, `character-studio`, `edit-video` and `image-postprocessing` folders, past variations and remixes in `image-remix.sqlite3` and `remixes`, and your model presets in `model-presets` | Close AWIW before copying, as with every `.sqlite3` file. Before December 2026 works were kept in `composer-works.json`; the old file is set aside and no longer read. |
| Canvases and character voices | `DATA/director-canvas` (voices in `director-canvas/voices`) | Cards refer to files in the output folders below; keep both. |
| SYNAVIQUE talks and Reminique memory | Server-managed data and attachments in DATA | Treat talks and attachments as private. |
| ComfyUI registrations, workflows and runs | `DATA/comfy`, `execution-environments.json` | Environment IDs, referenced media and settings are linked. Restoring a few JSON files alone can break those links. |
| Uploads, references and internal copies | Folders such as `DATA/comfy`, `image-postprocessing` and `studio-attachments` | Do not assume a folder holds only disposable thumbnails because of its name. |
| Results made by the built-in ComfyUI | `APP/output/comfy`: `Images/Generated`, `Images/Edits`, `Videos/Generated`, `Music/Generated`, `Voice`, `Characters`, `Canvas`, `Edit/Video` and others | Outside DATA, so copy it separately. Keep older output folders from earlier versions too. |
| Your own media, models, downloads and outputs | Registered folders, environment output folders and chosen download folders | Registering a folder does not copy its files into DATA. Keep these folders yourself. |
| Local AI models and choices | `DATA/local-ai/models`, installation records and preferences | Models can make a DATA copy large. Records alone do not bring back missing models. |
| Engines, custom nodes and model files | `APP/runtimes`, ComfyUI `models` and other model folders | Note versions and needed files. Downloading the app again does not recreate the same engine, nodes and models. |
| Recovery and quarantine material | `DATA/recovery`, `model-quarantine` and environment backups | These can hold real files needed for recovery. Do not throw them away as cache. |
| Civitai and other keys | Encrypted values in `DATA/civitai.sqlite3` together with `DATA/.credentials-key` | Anyone with both can recover the key. Keep the backup private. A `CIVITAI_API_KEY` set in the environment is not part of DATA. |
| Browser state | Each browser's local storage | The text size, the place last open and unsent drafts are not saved by copying server folders. Save your edits first. |

This is a map of the important parts, not a complete file list. Copying the whole DATA folder avoids depending on a list that changes as features are added.

## Make a manual copy

1. **Save your work in every browser** and check that saving finished without errors. Let downloads, uploads, generations, moves, deletions and maintenance finish.
2. **Shut AWIW down properly**, with **Stop server** in **Settings → Server**. Closing a browser tab does not stop the server. Also stop any ComfyUI or other AWIW writing to the same folders.
3. **When it has stopped, copy all of DATA to another folder.** Do not pick only databases or JSON files.
4. **Copy outputs and your own folders separately**: `APP/output/comfy` and the folders you registered. Note their original paths and the app, engine, node and model versions you rely on.
5. **Check and protect the copy.** Compare file counts and sizes and keep the copy private.

> [!WARNING]
> No running work in **Records** does not prove everything has stopped; background scans and hashing also need to finish. Do not start AWIW on these folders again until copying is done.

A copy taken while AWIW is running is not guaranteed to be consistent. A finished copy and matching file counts are also not proof that a restore will work.

## Before restoring

There is no restore feature that merges data, converts versions or reconnects paths for you. Before restoring by hand:

- Stop AWIW and anything writing to the data.
- Keep a separate copy of **both the current DATA and outputs**. Do not mix a few backup files into a live folder.
- Check the app version. An older AWIW may not read data already changed by a newer one.
- On another drive or PC, check absolute paths. A library record is not the file itself.
- Treat old locks, temporary files and running-job records as history, not as work to resume.
- Check that engines and models are ready before generating.

## Sharing files or asking for help

Never upload DATA or a full backup to a public issue or commit. It can contain keys, private talks, attachments, local paths and your work. Share only the specific information needed, after reading it.

An app folder, a data backup and your own original files each keep something different. A Git clone is not a backup of your work.

---

[User guides](README.en.md) · [Support and requirements](current-support.en.md) · [App updates](app-updates.en.md)
