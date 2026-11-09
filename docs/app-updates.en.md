# AWIW updates

**Settings → Updates** shows the installed version and update status. When a newer public release is accessible, you can read its notes and choose **Update and restart**. A small badge and slowly turning Settings gear indicate an available update. This status gear rotates regardless of the app or system reduced-motion preference so that an available update stays visible. Other animations and motion settings are unchanged. Checking does not install anything.

AWIW reads public releases from `chkeeho80/AWIW-WEB`. It does not install every change on main, use your connection keys, or upload your assets. Release checks are cached and spaced out. A private repository, no published release, network failure or GitHub rate limit is reported without changing the installation. Stable installations select newer stable versions; prerelease installations can also select newer prereleases. The package version and release tag must agree.

> **Private-repository access:** view the v0.2.0 release and download its source ZIP in a browser signed in to a GitHub account with access. The app reads public releases without authentication and has no GitHub login or token-entry feature for private releases. Browser access to a download does not enable automatic discovery or application of that private release inside AWIW. Read [Data and backups](user-data-backup.en.md) before manually installing into another folder.

## Applying an update

When a public release is accessible, automatic application supports **Windows x64 source installations**, including Git clone and GitHub source ZIP installations started through `start.cmd`. v0.2.0 is distributed as a source ZIP. Bundled packages with a release manifest need a matching packaged updater and are explicitly unsupported by the source updater. Other platforms are not automatically modified.

The selected release is pinned to its exact official commit. AWIW prepares its source and fresh locked runtime dependencies in a private staging directory. Development dependencies such as TypeScript, ESLint, jsdom and build tools are not installed. Developers using the same source folder can explicitly prepare development dependencies again after updating. AWIW validates the source inventory and performs a startup/shutdown probe with isolated data. No generation model is installed or run by this probe.

After current work finishes, choose the update button. The final admission checks run again before shutdown; work that starts during preparation prevents replacement. The existing managed close path drains work and stops only AWIW-owned Comfy sessions. External Comfy services are not stopped. The old worker and launcher finish before the frozen update helper replaces files and starts the new launcher. Connections and the captured owned sessions are then restored. Browser tabs reconnect; a browser window is not opened automatically.

User assets, models, output, settings, keys, local tests/tools and `.development` are outside the source replacement inventory. Unknown local files are preserved; collisions, source edits, linked paths, dirty Git checkouts, unrelated origins or non-fast-forward Git updates are refused. The updater never runs a Git clean or pushes a branch.

## Failure and recovery

Before replacement, AWIW keeps the previous source/dependencies and a closed-application snapshot of JSON/SQLite and related metadata. The update contract requires the same data compatibility epoch. A failed replacement or startup before commit restores these backups and starts the previous version. This is not a backup of external assets or models.

The new server rejects mutations until its exact version and instance pass the updater's startup check. Once it is committed and may accept work, an uncertain acknowledgement or later connection/Comfy recovery issue must be checked; it must not trigger a rollback over live data. The update screen distinguishes these states. Keep the original operation and refresh its status rather than submitting repeated update requests.

Power loss or a crash in the middle of file replacement leaves the journal and backups intact. A later ordinary launch is blocked instead of starting a mixture of versions. Automatic recovery from an arbitrary interrupted replacement is not promised in this first updater; inspect the preserved operation before recovery. Update recovery material is in the installation's `runtimes/app-updates` directory and is not published or automatically deleted.

## Preparing a release

The publisher must use a matching package version/tag and the reviewed source index. Run `node scripts/build-update-source.mjs` after staging the intended product changes, then stage its generated `resources/app-update-source-files.json`. The inventory contains source paths, sizes and SHA-256 hashes; it excludes itself and all local development/user data. If any indexed product file changes, rebuild the inventory. Include `resources/app-update-contract.json` with protocol, data epoch and Node major compatibility. This first protocol supports Node 24; an incompatible runtime or data epoch needs an explicitly supported migration, not an unchecked overlay.

The source archive is downloaded from the official repository at the pinned commit over HTTPS. This first version does not claim independent cryptographic publisher signatures. Release checks and fixture tests do not prove that a not-yet-published release is installable; validate the actual release before publishing it.
