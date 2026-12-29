# AWIW interface asset credits

Where the pictures, icons and sounds of the interface come from.

## Prompt style catalog and previews

The 286 WebP previews in `prompts/previews/` are product assets paired with the
286 entries in `prompts/styles.json`. The project owner confirmed on 2026-10-26
that the previews were created with AI assistance at their request for the
earlier ComfyUI-dependent AWIW web interface, before AWIW Desktop. They were
later reused in Desktop and carried forward into this web application.

This creation history is based on the owner's confirmation. The previews are
maintained as part of the prompt style catalog.

## Icons

Unless named below, the SVGs are unmodified assets from the official
[Lucide repository](https://github.com/lucide-icons/lucide/tree/main/icons).

Source URL pattern:
`https://raw.githubusercontent.com/lucide-icons/lucide/main/icons/{name}.svg`.

Lucide is distributed under the ISC License, with MIT notices for icons derived
from Feather. The complete upstream license, including those notices, is
preserved in [`icons/LICENSE`](icons/LICENSE).
The matching older release notice for release-pinned icons is also preserved in
[`icons/LICENSE-0.468.0`](icons/LICENSE-0.468.0).

Included icons: `grid-2x2`, `folder`, `feather`, `workflow`, `search`, `chevron-down`, `x`, `menu`, `image`, `box`, `list`, `star`, `copy`, `check`, `play`, `square`, `rotate-ccw`, `sliders-horizontal`, `command`, `plus`.

Sidebar identity, connection status and action icons added on 2026-10-04 are
unmodified assets pinned to the official
[0.468.0 release](https://github.com/lucide-icons/lucide/tree/0.468.0/icons):
`activity`, `brush`, `compass`, `copy-check`, `file`, `folder-open`, `library-big`, `network`, `pencil`, `plug-zap`, `radio`, `remove-formatting`, `settings`, `wand-sparkles`.
Their source URL pattern is
`https://raw.githubusercontent.com/lucide-icons/lucide/0.468.0/icons/{name}.svg`.

The same 0.468.0 release is also the source of `chevron-up`, `download`, `link`, `music`,
`save`, `scan`, `shuffle`, `unlink`, `upload` and `video`.

`reminique` was drawn for AWIW. `circle-alert`, `circle-info`, `columns-2`, `director-board`,
`history`, `pause`, `volume-2` and `volume-x` are in the Lucide style, but their lines differ
from the published files; the Lucide license notices above are kept for them as well.

## Voice start samples

`public/media/voice-starts/*.wav` are the lines of the sixteen starts of
Create › Voice, spoken by voices made in AWIW with VoxCPM2 (Apache-2.0) on
2026-12-24. They are nobody's recorded voice.
