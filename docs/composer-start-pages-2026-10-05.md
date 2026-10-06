# Composer start pages — 2026-10-05

All five Composer categories now use the shared start-page renderer in `src/composer-start.js` when no work tab is open. Closing the last tab does not create an Untitled replacement. New work begins through an explicit start action; saved work remains available through **Open saved work**.

| Category | Start actions |
| --- | --- |
| Prompt | Write a prompt; start with an image reference |
| Image | Create an image; edit an image |
| Video | Choose an installed video model |
| Music | Create a song |
| Radio Drama | Create a radio drama |

The shared page uses existing theme tokens, a compact centered action group, and the same saved-work button placement. Empty workbars keep New/Open but hide rename, duplicate, mode switches and normal Save controls. Save errors and recovered-work details remain accessible when relevant. Single-action pages use a narrower centered group; multiple actions share equal-width columns.

## Work lifecycle

- Shared Image/Music/Radio sessions accept `openIds: []` and `activeId: ''` without inventing an active work. They persist this state through refresh, remount and save conflict recovery.
- Prompt preserves its complete active draft, Final, source and materials while separately recording that its tab is closed. A closed draft can be reopened without rebuilding its contents.
- Closing a tab does not delete a saved work, asset, output or generation history.
- New/Open explicitly creates or restores one authoring session. Direct asset handoffs can start one work from an empty page; payloads arriving during save recovery wait until the session is ready.
- Empty Image/Music/Radio pages do not start authoring AI/job polling or write empty singleton authoring data. Late AI responses cannot apply content to a closed work.
- Existing singleton authoring is preserved during migration. If its exact snapshot already exists in the named-work store, that work is reused and the remote all-closed state is respected. Unique legacy content remains recoverable.

## Validation

The suites were run against isolated fixtures; no test invoked real GPU generation or downloaded models.

| Check | Result |
| --- | --- |
| Prompt/core and Video regression group | 263 passed |
| Shared work session/store and Image UI/responsive group | 113 passed |
| Music and Radio UI regression group | 127 passed |
| New Prompt empty-state integration | 5 passed |
| Independent shared-session/domain QA | 14 passed |
| Video UI/layout after empty-toolbar changes | 155 passed |
| Final Video empty/reopen scenarios after mode visibility changes | 10 passed |

These groups overlap; the counts are not a unique combined total. JavaScript syntax checks and scoped `git diff --check` also passed.

Live browser checks at **1920 × 1080** exercised last-close, refresh, saved-work picker and reopen for Prompt/Image/Music/Radio. Video already had no open tabs and retained its model chooser after refresh. No authoring textarea or generation bar was visible on the empty pages.

The Prompt start page was also checked at **3840 × 2160** (680 px action group) and **390 × 844** (one-column actions). Neither viewport had horizontal overflow. Temporary browser viewport overrides were reset after verification.

The read-only before/after verification retained all original saved content:

- Prompt: 4 complete draft snapshots plus unchanged prompt assets.
- Image: all original 9 work IDs, titles and authoring snapshots unchanged.
- Music: all 3 saved works unchanged.
- Radio: both saved works unchanged.
- Video: all 20 projects remained byte-identical, including their results; the existing H3 acknowledgement receipt was unchanged.

During the early live check, an existing browser cache held a two-LoRA version while the server held a one-LoRA version. Normal conflict recovery retained both versions as a recovered image work. A second, unchanged legacy singleton copy also surfaced before the migration deduplication fix; it was left intact rather than deleting user data. Final re-entry checks produced no further items. The local verification report records these two additions separately and verifies every original snapshot against the initial baseline.

## Screenshots

![Prompt start page](screenshots/composer-start-prompt-2026-10-05.jpg)

![Image start page](screenshots/composer-start-image-2026-10-05.jpg)

![Video start page](screenshots/composer-start-video-2026-10-05.jpg)

![Music start page](screenshots/composer-start-music-2026-10-05.jpg)

![Radio start page](screenshots/composer-start-radio-2026-10-05.jpg)
