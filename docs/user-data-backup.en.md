# Data and backups

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](user-data-backup.md)

> [!IMPORTANT]
> AWIW currently has no user-facing full backup/restore button or dedicated
> backup CLI. Prompt export, Comfy update recovery, and development-artifact
> tools each cover a limited scope; none is a full application-data backup.

This guide describes manual preservation and its limits. It follows the existing
data guide (October 18, 2026), with current source checks for data-root selection,
SQLite WAL use, managed output paths, and credential storage. No user data was
copied, deleted, or restored to write this guide.

## Know what is stored where

`APP` means the AWIW application folder. `DATA` means the data folder used by
the running server: normally `APP/.awiw-data`, or the folder selected through
`AWIW_DATA_DIR`. Changing that environment variable **does not move existing data**.

| Data | Location and scope | What to preserve |
| --- | --- | --- |
| Asset registrations, categories, tags, relationships, generation and activity records | Several SQLite databases in DATA | Catalog records are separate from source files. Copying only a live `.sqlite3` file can miss recent changes held in WAL files. |
| Drafts and saved work from Create, Edit, and Director | Files such as `prompts.sqlite3`, `composer-works.json`, and the `composer-work-archive` directory | Preserve the whole data folder, including archived work even when no deleted-work UI is displayed. |
| SYNAVIQUE conversations and materials | Server-managed SYNAVIQUE data and materials under DATA | A conversation Markdown export is useful to read, but is not a complete room-data backup. Treat conversations and attachments as private. |
| Comfy registrations, workflows, executions, and video projects | `DATA/comfy`, `execution-environments.json` | Environment IDs, referenced media, and generation settings are connected. Restoring a few JSON files alone can break those relationships. |
| Editing sources, references, uploads, and internally retained outputs | Directories such as `DATA/comfy`, `image-postprocessing`, `prompt-references`, and `studio-attachments` | Do not assume a folder contains only disposable thumbnails based on its name. |
| Default built-in Comfy outputs | `APP/output/comfy`, including `Images/Generated` and `Images/Edits` | This is outside DATA and needs a separate copy. Preserve existing output folders from earlier versions, such as `Image edits`, too. |
| External media, models, downloads, and outputs | Registered folders, environment output folders, and user-selected download locations | Registering an asset does not automatically copy its original into DATA. Preserve these folders separately. |
| Local AI models and preferences | `DATA/local-ai/models`, installation records, and preferences | Models can make a full DATA copy large. Installation records alone do not restore missing weights or executables. |
| Runtimes, custom nodes, and model files | `APP/runtimes`, Comfy `models`, and external model folders | Record versions and required files. Re-downloading app source does not reproduce the same engine, node, and model installation. |
| Recovery and quarantine material | `DATA/recovery`, `model-quarantine`, and environment-specific backups | These may contain real files needed for recovery. Do not discard them as caches. |
| Civitai credentials | Encrypted values in `DATA/civitai.sqlite3` together with `DATA/.credentials-key` | Someone holding both can recover the key. Keep the backup private. A `CIVITAI_API_KEY` supplied through the environment is not included in a DATA copy. |
| Browser-specific state | Each browser's local storage and related storage | Theme, language, view preferences, and unsent recovery drafts are not backed up by copying server folders. Save edits to the server first. |

This is a map of important data categories, not an exhaustive filename inventory.
Preserving the whole DATA folder avoids relying on a list that can change as
features are added. External files and browser-only state still need separate care.

## Make a manual copy

1. **Save work in every browser.** Confirm that saves completed without errors.
   Finish downloads, uploads, generations, moves, deletions, and maintenance.
2. **Shut down AWIW normally**, for example with the server shutdown control in
   Settings. Closing a browser tab does not stop the server. Separately stop
   external ComfyUI instances or other AWIW processes writing to the same files.
3. **Wait until shutdown completes, then copy all of DATA to a separate folder.**
   Do not choose only databases or JSON files. Omitting internal references,
   sources, or recovery files means those items are not covered by the backup.
4. **Copy outputs and external originals separately.** Include `APP/output/comfy`
   and the registered source/output folders you use. Record their original paths
   and the app, runtime, custom-node, and model versions needed for your work.
5. **Check and protect the copy.** Compare file counts and sizes and check that
   necessary files are present. Keep the copy private, with access restricted
   appropriately for conversations, media, and stored credentials.

> [!WARNING]
> An empty **Records → Tasks** view is not proof that all writers have stopped. Background
> scanning and hashing also need to shut down. Do not restart an app using these
> folders until copying has finished.

AWIW data spans multiple databases, JSON files, and referenced media. Copying
folders while writers are active is not guaranteed to capture one consistent
point in time. Successful copying and file-count checks are also not proof of
a tested restore.

## Before restoring

There is no full restore feature that automatically merges data, converts
versions, and reconnects external paths. Before attempting a manual restore:

- Stop AWIW and every process writing to the data being restored.
- Make a separate preservation copy of **both the current DATA and outputs**.
  Avoid mixing selected backup files into a live or partly replaced data folder.
- Check the app version and storage/migration compatibility. An older app is
  not guaranteed to read data already changed by a newer version.
- Check absolute paths when moving to another drive or PC. A catalog entry is
  not a restored original file, and installation records do not establish that
  engines and models are present or usable.
- Treat old PIDs, locks, temporary state, and running-job records as historical
  state, not instructions to resume or control another machine's processes.
- Check engine and model readiness again before generating.

A complete product restore procedure, including the current version's automatic
handling of old state, has not been validated. This guide does not claim that
manual restoration is automated or universally compatible.

## Sharing files or asking for help

Do not upload the DATA folder or a complete backup to a public issue or commit.
It can contain API credentials, private conversations, attachments, local paths,
and creative work. Removing `.credentials-key` alone is not a complete method
for safely separating private data from application settings. Share only the
specific diagnostic information needed, after reviewing it.

Keep an app-source checkout, a data backup, and your external originals distinct:
each preserves something different. A Git clone is not a backup of your work.

---

[English guides](README.en.md) · [Support and requirements](current-support.en.md) · [Back to AWIW](../README.md)
