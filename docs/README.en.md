# AWIW user guides

[Back to AWIW](../README.md) · **English** · [한국어](README.md)

Use these guides to prepare the app, connect AI clients, and understand what is stored on your PC. The main [README](../README.md) introduces the creative tools; follow [First-run preparation](first-run.en.md) for source installation.

| Guide | What you will find |
| --- | --- |
| [First-run preparation and recovery](first-run.en.md) | Prepared builds versus source ZIPs, bundled Node.js, automatic ComfyUI preparation, model downloads, and Voice setup |
| [Support and requirements](current-support.en.md) | Windows setup, hardware limits, engines, supported creation paths, and experimental features |
| [SYNAVIQUE](synavique.en.md) | Prepare signed-in CLIs, start a room, choose permissions, attach materials, and troubleshoot replies |
| [MCP connections](local-mcp.en.md) | Choose a local or web client, configure the connection, select permissions, and verify a first tool call |
| [Data and backups](user-data-backup.en.md) | Data locations, manual preservation after shutdown, credential protection, and restoration limits |

## Opening a workspace for the first time

The central AWIW logo appears while a workspace prepares its saved data on first use. Prepared workspaces are reused, and leaving a screen does not cancel accepted work. A first tool request from an external AI chat uses the same preparation path.

At startup, AWIW checks recovery state for unfinished work and the shared information needed for assets and execution environments. Older saved formats may need a one-time compatibility check. Preparing a workspace does not mean starting a new generation or installing a model.

## Choose your next step

- **Start on a new PC:** follow [First-run preparation and recovery](first-run.en.md).
- **Bring an existing collection:** [register model and image folders](multi-folder-registration.md) after setup. That detailed guide is in Korean. If you have no assets yet, continue to Composer preparation.
- **Create locally:** follow the engine and model preparation steps in [Support and requirements](current-support.en.md#prepare-the-engine-and-model-files).
- **Talk with Codex and Claude inside AWIW:** start with [SYNAVIQUE preparation](synavique.en.md#before-you-start).
- **Use AWIW from another AI chat:** choose a connection in [MCP connections](local-mcp.en.md#choose-a-connection).
- **Move or replace an installation:** read [Data and backups](user-data-backup.en.md) first. AWIW has no full application backup/restore button.

These are user-facing English guides. Other repository notes may describe internal development or older verification records; they are not required steps in this English guide path. Implemented behavior, a successful tool call, and validated creative output remain separate claims.

## Development, APIs and verification

Source structure, API/MCP contracts, development checks and packaging references are listed separately in [Development and API references](development.en.md). They are for working on or integrating AWIW, rather than steps required to use the app.
