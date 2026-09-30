# AWIW node guide UI

The node-pack dialog opens the guide through **What are AWIW nodes? / AWIW 노드 알아보기**. The guide stylesheet is included in `index.html`.

The guide provides:

- All 23 bundled guide entries, grouped into image workflow, text/prompt, workflow tools, and internal helpers.
- A flow-ordered image-node list and a direct basic-flow navigation strip.
- Search across node names, descriptions, usage steps, and control names.
- A node structure card beside usage instructions, caveats, and related-node links. This is explicitly labeled as a structure diagram rather than a captured node screenshot.
- Six settings initially visible on long cards, with the remaining settings in an expandable section.
- Node Pocket presented as a canvas extension without invented input/output ports.
- Keyboard focus retained after node selection and restored to the opener when closing. Related and flow navigation clears search filters that would hide the target.

Validation:

```powershell
node --test tests/comfy-node-guide-ui.test.mjs tests/comfy-node-guide-data.test.mjs
```

Result: **13 passed, 0 failed**: 10 UI behavior tests and 3 schema/inventory tests. They cover selection, search, related links, flow links, disclosure, close/Escape, focus restoration, repeated open, Korean labels, escaped content, and the complete bundled schema inventory.

Live screenshot verification was attempted but could not be completed in this subagent: the previously connected in-app browser became unavailable; the remaining Chrome connection blocked the local application URL with `ERR_BLOCKED_BY_CLIENT`. The blocked temporary tab was closed. No security settings, browser viewport, workflow, or draft state was changed. Browser visual verification remains separate from the passing fixture tests; no screenshot evidence is claimed here.


Root follow-up: the IAB was available in the main session. The guide was opened from the real node-management dialog and visually inspected at 1280×720. The diagram, source-derived settings, use steps and navigation rendered correctly. Evidence: [node guide](verification/2026-09-27/node-guide.png). Its node-update dialog was also exercised through review and successful installation, with a saved backup.
