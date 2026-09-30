# Assets UI: file operations and model sources

## File operations

Models and Gallery now use a single red **Delete…** entry in both the detail header and selection toolbar. Models has its own selection mode; Gallery keeps its comparison selection and adds file operations to that same selection.

1. The first confirmation lists the selected targets and lets the user opt into removing local metadata records. Nothing changes here.
2. Continuing requests a read-only deletion review. The final confirmation lists the files involved and offers **Move to Recycle Bin**, **Delete permanently**, **Back**, and **Cancel**.
3. Only choosing a final deletion method applies that reviewed plan. Metadata removal happens with that operation. Cancel, Escape, and Back never apply it.

Move uses the same shared operation UI for detail and batch actions. The destination picker shows registered roots with their full paths, browses existing child folders, and shows source/destination filenames before applying the move. Dropping an asset or selection onto a registered folder opens the review; it does not move immediately. An external drag cannot submit file operations. Collisions block review rather than silently overwriting a destination.

Partial operation results remove only successfully committed assets from the selection. Remaining failures are shown and stay selected. Unavailable or unloaded items disable whole-selection actions rather than silently omitting them.

Shared modules: `src/asset-delete.js`, `src/asset-move.js`, `src/asset-operations.js`. Styling stays in the existing `src/asset-delete.css`; no additional stylesheet import is required.

## Model sources

Local model details have a **Sources** tab and an Overview shortcut. Opening the tab reads cached source state only. External checks are explicit through **Refresh sources**, **Check again**, or **Check and add source**.

- Cards distinguish a verified complete SHA-256 match from an unverified reference link.
- A designated author distribution page is explicitly labeled as user supplied; a matching file does not establish publisher identity.
- Primary source selection immediately refreshes the model detail and library summary without leaving the Sources tab. Automatic primary selection is labeled and has no redundant reset button.
- Source status, check date, retained metadata, and failed checks remain visible. Missing or unsafe URLs never produce external links.
- CivArchive is a saved reference and external hash lookup. It is not presented as a functioning automatic metadata importer.
- Identical local files share identity evidence but show each path separately. Opening another copy does not merge, move, or delete files.

The UI lives in `src/model-provenance.js`, integrated by `src/models.js` and styled in `src/models.css`.

## Verification

Command:

```powershell
node --test tests/asset-delete-ui.test.mjs tests/asset-move-ui.test.mjs tests/models-browse-ui.test.mjs tests/models-detail-ui.test.mjs tests/gallery-ui.test.mjs tests/model-provenance-ui.test.mjs
```

Result: **145 passed, 0 failed**. This covers review/cancel/apply boundaries, metadata opt-in cancellation, partial receipts, move collisions and drag restrictions, selection and filter behavior, cached source reads, explicit linking and removal, primary-source refresh, stale-response isolation, and automatic-primary labeling.

Actual in-app browser checks on the live local server used temporary tabs and did not apply a deletion, move, source link, or primary selection:

- Selected the two SeedVR2 file records, continued through deletion review with metadata selected, and canceled at the final confirmation. Both records remained present.
- Opened the registered-folder picker and verified roots with identical names were distinguishable by full path. Browsed a real subfolder; conflicting destination filenames correctly blocked the move review.
- Opened Sources for SeedVR2, verifying the two identical SHA-256 files were listed separately at their C: and D: locations.
- Opened and canceled the Add source dialog, then checked the existing Qwen cached Civitai card with its SHA-256 match, automatic primary label, and saved check date.
- Inspected rendered dark-theme screenshots for the operation dialogs, Sources tab, and source-link form. No viewport override or persistent theme change was made during these checks. Temporary tabs were closed afterward.

Live destructive operations and real source-link mutations were intentionally not performed; those paths were exercised with fixture-backed tests.
