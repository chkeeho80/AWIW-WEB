# Building from source

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](building.md)

You do not need this page to use AWIW; follow [Install and first run](first-run.en.md). It is for people who change the code or give out a changed app.

## Where the code is

| Folder | What is in it |
| --- | --- |
| `server.mjs`, `backend` | The server that runs on this PC |
| `ui`, `shared`, `src`, `index.html` | The screens |
| `public/app` | The bundled screens. This is what the browser reads |
| `mcp` | The tools for outside AIs |
| `resources` | ComfyUI nodes, fonts and workflows |
| `scripts` | Setup, starting and building |

## Bundling the screens again

`start.cmd` installs only the packages needed to run. To change the screens, close AWIW and install the developer packages too. This replaces the `node_modules` folder.

```powershell
npm ci --include=prod --include=optional --include=dev --no-audit --no-fund
npm run build:app
npm run check:app
```

Run `npm run build:app` after each change to `ui`, `shared`, `src` or `index.html`, then reload the browser. `npm run check:app` only checks that the bundle matches the code. Commit the changed code and the new `public/app` together. After a change to the server code, restart AWIW.

Every file in `resources/awiw-comfy-nodes` and `resources/awiw-ace-edit-nodes` has its size and SHA-256 written in a list. Even a different line ending counts as a change, so leave `.gitattributes` as it is.

## Publishing

A release carries one thing: GitHub's **Source code (zip)**. The update inside the app downloads that file.

1. Match the version in `package.json` to the release tag.
2. Check the protocol, data epoch and Node major version (26) in `resources/app-update-contract.json`.
3. Stage every change, run `node scripts/build-update-source.mjs`, and stage the generated `resources/app-update-source-files.json`. **Do this last.** If any file changes afterwards the list is wrong, and people who installed that release cannot update inside the app.
4. `node scripts/build-update-source.mjs --check` tells whether the list matches.

Updates download the source ZIP of a pinned commit over HTTPS; there is no separate publisher signature. [App updates](app-updates.en.md) describes how an update is applied.

## Licence

AWIW's own code and documentation are `GPL-3.0-only` ([LICENSE](../LICENSE)). If you give out a changed app, provide the source of that version too, and keep the licence and credit files of outside code, fonts and media. Notices for the open source inside the bundled screens are gathered into `public/app/NOTICE` when you build. Models and the NVIDIA RTX VSR runtime have their own terms and are not shipped with AWIW.
