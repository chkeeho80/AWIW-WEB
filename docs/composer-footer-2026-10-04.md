# Composer execution footer follow-up

The common footer groups the current execution state and its elapsed time on the left, with Save and generation actions on the right. An absent or duplicate detail is hidden. Long runtime details remain available through the status tooltip. Progress continues to use observed backend counters, with an indeterminate indicator when counters are unavailable.

Music and Radio show readiness for the current authoring draft when idle. Previous completed results and their settings remain in listening/history. Missing-field titles are keyboard-accessible shortcuts to the required input. Video setup requirements override an inactive earlier run instead of combining a completed label with incompatible-model instructions.

Positive save status is available on the Save icon tooltip. Actual save failures use a warning icon and a dialog containing the full message and the applicable recovery actions. Prompt retains its existing Retry/Merge and recovery export operations; Video retains its native project persistence.

Image, Music and Radio caches now retain the committed collection used to compare local and remote edits. Independent edits merge; divergent edits to the same work preserve the remote work and a separate local recovery copy. Compare-and-swap retries are bounded. Collections exceeding the work limit remain preserved separately rather than being truncated. Closing a work tab continues to retain the saved work and media references.

The shared storage/session checks passed 28 tests. Image/editor/Prompt interaction/icon checks passed 139 tests, Video/execution checks passed 106 tests, and the audio adapter run passed 142 tests. Five final migration/duplicate/switch checks passed after the legacy-cache option was added. An independent review reproduced and verified the interrupted-restore and legacy-migration fixes.

Actual 1920 × 1080 browser checks verified all five visible footers at 68 px high, with 32 px secondary icons and 38 px primary buttons aligned to the same center. Empty and duplicate messages are absent from the visible action rows. No browser console errors were observed. Each original Image/Music/Radio server work retained its exact ID, title and snapshot; distinct legacy singleton snapshots were also preserved. Existing media and generation histories remained visible. This verification did not run generation or download models.

Screenshots are in `docs/screenshots/composer-footer-2026-10-04/`; `footer-comparison.png` combines the captured footer regions with page labels.
