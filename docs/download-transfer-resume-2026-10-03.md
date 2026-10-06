# Download transfer, resume and Windows publication

Applied 2026-10-03 to Model Hub and Civitai downloads. Both services use the same Settings → Downloads policy and preserve their existing source review, destination guards and complete SHA-256 verification.

## Settings and behavior

- Default `auto`: below 2 GiB uses the existing Node built-in downloader; at or above 2 GiB uses aria2 when available. The editable threshold is `2048 MiB`.
- `builtin` always uses the built-in downloader. Interrupted built-in transfers restart.
- `aria2` always uses aria2. An unavailable executable is an explicit error. In `auto`, an unavailable executable falls back to built-in download with a visible job warning.
- The executable path is optional when aria2 is on PATH; an explicit path takes precedence. The default connection count is four, configurable from one to sixteen under the collapsed advanced options.
- The configured policy is persisted as `downloadTransfer = {engine, thresholdMiB, aria2Path, connections}`. HTTP settings and MCP download-settings operations use the same owner and validator. General settings summaries expose configuration presence, not the executable path.

The official Windows aria2 1.37.0 binary was installed under the ignored `.awiw-data/tools/aria2` directory and its path saved in local settings. No global PATH or Python environment was changed. The legacy product's Python transport was not imported into the Node web server.

## Interrupted downloads

aria2 downloads retain their owned `.part` file and control receipt on cancellation, failure or server shutdown. Tasks and Model Hub show the transfer engine and a **Resume download** action when the retained data is usable. The existing retry operation refreshes provider metadata and destination checks before resuming missing ranges. If the reviewed hash, size or destination differs, the old owned stage is discarded instead of being applied to a different file.

The child process receives a private localhost broker URL, not a provider URL or authentication token. The broker applies the existing provider/redirect allowlist, validates exact HTTP range responses and closes upstream requests during cancellation. aria2's sparse file length is not treated as downloaded progress.

Persisted stage and control ownership uses exact device/inode receipts, including decimal-string identities for Windows inode values beyond JavaScript's safe integer range. Unowned parts, replaced files and unrelated sidecars are not adopted or removed. On completion, the entire assembled file is read and SHA-256 verified before publication.

The Windows 1.37.0 build reproduced [upstream issue 2138](https://github.com/aria2/aria2/issues/2138): a valid progress file can remain at `.aria2__temp`. Recovery accepts only an owned receipt with a validated HTTP control-file structure, expected total size and piece layout. It promotes that control file before retry, including after a server restart. It does not broadly scan or adopt arbitrary temporary files.

## Final model filenames

Verified Windows downloads now use same-directory native `MoveFileExW` with flags zero: no overwrite, no cross-volume copy. Existing destination files win collisions. Directory and file identity checks remain around the commit; a committed verified file is recognized if a late cancellation or lost helper receipt occurs. Non-Windows publication retains its existing safe no-overwrite path.

This removes the new-final-hardlink interaction with Everything 1.4 for future downloads. It does not repair an already missing Everything index entry for YuE2. Everything settings and its index were not changed.

## Verification

- Relevant download, Model Hub, settings and Activity suites: 421 tests, 416 passed, zero failed, five optional real-aria2 tests skipped without an executable environment variable.
- With the installed real Windows aria2 executable: 36 tests passed, zero failed or skipped. Bounded local fixtures covered cancellation, restart, owned temporary-control recovery, missing-range resume, full SHA-256 verification, same-inode final publication and sidecar cleanup in both Model Hub and Civitai.
- Native publication tests covered target collisions, competing publishers, directory/stage substitution, cancellation receipts, Unicode paths and exact large inode values.
- Live settings were saved and reread through the API. The browser was checked at 1920 × 1080; the temporary viewport was restored.
- These were isolated fixtures, not a download or modification of an existing multi-gigabyte model.

![Download settings at 1080p](screenshots/download-transfer-2026-10-03/settings-1080.jpg)

## Sources

- [aria2 command-line manual](https://aria2.github.io/manual/en/html/aria2c.html)
- [Official Windows aria2 1.37.0 release](https://github.com/aria2/aria2/releases/tag/release-1.37.0)
- [Windows MoveFileExW flags](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-movefileexw)
- [Everything developer: hardlink live-indexing limitation](https://www.voidtools.com/forum/viewtopic.php?p=83115)
