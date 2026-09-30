# Comfy canvas reload

Reload canvas previously used browser `confirm()` then reassigned the original
iframe root URL. Comfy's active workflow URL includes a fragment; assigning the
root can clear that fragment without loading a fresh document. The operation
also had no loading, completion or failure feedback. During live diagnosis the
native confirmation interrupted browser interaction until the user dismissed it.
Comfy served both its HTML and the rolled-back Archive extension with no-store
headers, so stale HTTP script caching was not supported by the observed evidence.

The action now uses an AWIW dialog and navigates the existing iframe to a unique
`awiw_reload` query URL. Its canonical source stays unchanged for origin checks
and connection polling. The frame stays mounted; Comfy retains ownership of
workflow persistence. No workflow content is rewritten by AWIW.

Reload cancels the prior document's node requests, disables duplicate reloads,
and shows its loading state. A load event reattaches the node bridges and shows
completion. An error or 30-second timeout provides a retry message. Frame reload
state survives AWIW route changes and is scoped to its environment. This is a
document-load signal, not a guarantee that every third-party extension booted
successfully; connection checks and individual node requests remain independent.

## Verification

- 129 workspace, node bridge, workflow template, prompt-send and LoRA-send tests
  passed, including eight new workspace reload regression tests.
- Actual UI: custom dialog renders correctly; confirmed reload completed twice
  with distinct query values and the same active workflow restored.
- Rolled-back Archive output-folder panel was absent after reload.
- Basic workflow model discovery succeeded after reload, confirming the new
  canvas document's bridge was usable. No workflow or generation was created.
- Temporary QA browser tab closed. No Comfy/server restart required.

The already open AWIW page must itself be refreshed once to load the updated
parent button handler; subsequent Reload canvas actions use the new flow.
