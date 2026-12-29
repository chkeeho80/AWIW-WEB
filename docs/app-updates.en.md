# App updates

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](app-updates.md)

Open **Settings → New version** to see the installed version and whether a newer one is out. **Look for a new version** checks now. When a newer public release is available, read its notes and choose **Update and restart**. Checking never installs anything. While an update is waiting, the Settings gear in the side menu carries a small badge and turns slowly; it keeps turning even with reduced motion, so the update is not missed.

AWIW reads public releases from the official `chkeeho80/AWIW-WEB` repository. It does not install every change on main, use your connection keys or upload anything. Checks are cached and spaced out. A private repository, no published release, a network failure or a GitHub rate limit is reported without changing your installation. Stable installations move to newer stable versions; preview installations can also move to newer previews.

> **Private repository:** while the repository is private, view the release and download its source ZIP in a browser signed in to a GitHub account with access. The app only reads public releases and has no GitHub sign-in. Read [Data and backups](user-data-backup.en.md) before installing by hand into another folder.

This is separate from updating ComfyUI and its nodes, which is in **ComfyUI → Launcher** and **Custom Nodes** (see [ComfyUI](comfy.en.md#updates)).

## How an update is applied

Automatic updates support **Windows x64 source installations** started with `start.cmd`, from a Git clone or a GitHub source ZIP. Packaged builds with their own release manifest and other operating systems are not changed automatically.

1. The chosen release is pinned to its exact commit in the official repository.
2. AWIW prepares the new source and its runtime packages in a separate folder (no developer tools), checks the file list, hashes and compatibility, and test-starts it with separate data. No models are installed or run in this check.
3. Finish your current work, then press **Update and restart**. If new work started meanwhile, the update stops before replacing anything.
4. AWIW closes cleanly and stops only the ComfyUI it started; a ComfyUI you started yourself keeps running. A small helper replaces the files and starts the new version. Your connections and AWIW's ComfyUI come back, and open browser tabs reconnect.

Your library, models, outputs, settings, keys, local tests and tools and `.development` are not part of the replacement. Unknown local files are kept. File clashes, edited source files, linked paths, a modified Git folder, another repository or a non-fast-forward change stop the update. AWIW never runs `git clean` or pushes.

## If something goes wrong

Before replacing anything, AWIW keeps the previous source and packages, and a copy of its JSON and SQLite data taken while the app is closed. If replacing or starting fails before the switch is confirmed, these are restored and the previous version starts. This is not a backup of your pictures, videos or models.

After the new version has started and accepted work, a lost reply or a later connection problem does not roll back your live data. Check the status in **Settings → New version** instead of pressing the button again.

If the power fails in the middle of replacing files, the records and backups stay, and the next start is blocked so that two versions are never mixed. Automatic recovery from any point is not promised. The material is kept in the installation's `runtimes/app-updates` folder.

## For publishers

Match the package version to the release tag. Stage the reviewed product changes, run `node scripts/build-update-source.mjs`, and stage the generated `resources/app-update-source-files.json` (paths, sizes and SHA-256 of the source files). Do this last: any later change to a product file makes the catalog wrong, and installations of that release could then not update inside the app. `node scripts/build-update-source.mjs --check` tells whether it still matches. Check `resources/app-update-contract.json` for the protocol, data epoch and Node major version (Node 26). Updates download the source ZIP of the pinned commit over HTTPS; there is no separate publisher signature. Test the actual release before publishing it. See [Release notes](releases.en.md) for what changed in each version.

## Updating Node.js by itself

Node.js is the program AWIW runs on. So that a security fix does not wait for a new AWIW, the **Node.js** line under **Settings › New version** updates it on its own. This works in installations that use the Node.js prepared by `start.cmd`.

- Only newer versions of the same major (26 now) are offered. A new major comes with an AWIW made for it.
- With **When AWIW starts: Look for a new version** on, opening Settings reads the version list of nodejs.org at most once a day. Nothing about this computer is sent.
- **Get it and restart** downloads from nodejs.org, compares the official SHA-256, starts AWIW once on empty data as a trial, then closes AWIW and starts it again. ComfyUI started by AWIW restarts too.
- If AWIW does not start with the new version, the one before is put back and Settings says so.
