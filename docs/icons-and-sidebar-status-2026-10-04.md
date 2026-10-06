# Icons and sidebar status

The shell and compact Composer controls now resolve icons through `src/icons.js`.
Music, video and other existing SVGs are included in the same registry; file and
radio glyphs were added. An unknown name produces an explicit question-mark
glyph instead of silently borrowing Civitai's old layer icon. Registry checks
cover local SVGs and literal workspace requests.

## Meanings

Navigation identity is managed separately by `navigationIcons`:

| Category | Glyph |
| --- | --- |
| Assets | library-big |
| Composer | wand-sparkles |
| Comfy | network |
| Civitai | compass |
| Tasks | list-todo |
| Activity | activity |
| Settings | settings |

Use the `action-` aliases for the shared actions below. Both `renderIcon` and
Composer icon buttons resolve them to the same local assets.

| Alias | Meaning | Glyph |
| --- | --- | --- |
| action-refresh | Fetch current information | refresh-cw |
| action-reuse-settings | Use a previous generation's settings | copy-check |
| action-undo | Undo the last edit | undo-2 |
| action-clean-prompt | Normalize prompt formatting | remove-formatting |
| action-edit-image | Open image editing | brush |
| action-rename | Change a name | pencil |
| action-open-library | Open an asset library or file selection | folder-open |

Keep standard save, download, copy, add, close and directional controls consistent.
Icons remain decorative; controls retain their translated accessible labels and
tooltips. New assets must be registered rather than relying on a fallback.

## Comfy connection card

The expanded sidebar uses the same border, surface and corner radius as the PC
resource monitor. Name and connection state share a single row, with the name
on the left and state aligned to the right. Long transient state descriptions
can truncate visually while their full text remains in the accessible description
and tooltip. Its connection glyph is separate from the Comfy category glyph.
Online is green, offline red, and unknown neutral, with visible state text and an
accessible description. Clicking the card opens Launcher. The collapsed sidebar
keeps its icon centered on the PC monitor's icon axis and exposes its description
on hover and keyboard focus.
The custom tooltip follows live status label changes and suppresses the native
title while visible, so two tooltips do not appear together.

Polling, environment selection and request cancellation remain unchanged. No
Comfy process is started or stopped by opening the card.

## Verification

- Related shell, control, Comfy health and four Composer suites: 312 passed.
- Shared semantic aliases additionally checked for identical emitted asset paths
  and control markup.
- Final shared icons, tooltips and connection-state suites: 28 passed, including
  live tooltip updates and restoration of the native title after dismissal.
- Actual 1920 x 1080 expanded/collapsed sidebar, keyboard tooltip and Launcher
  navigation checked. Live online state inspected; offline and unknown transitions
  exercised in the existing status UI tests.
- Screenshots: `screenshots/sidebar-icons-2026-10-04/expanded.jpg` and
  `screenshots/sidebar-icons-2026-10-04/collapsed.jpg`.
- SVG provenance and release licenses are recorded in `public/ASSET-CREDITS.md`.
