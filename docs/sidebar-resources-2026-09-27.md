# Shared sidebar resource monitor

The PC monitor now lives immediately above Tasks in the main sidebar. Assets,
Composer and Comfy all share this shell instance. The Comfy Workspace toolbar
retains its connection state, execution timer and progress rails, without a
second monitor or resource polling loop.

- Expanded: VRAM/RAM used and total capacity with small gauges, CPU/GPU load,
  GPU temperature and adapter name. Multiple adapters expose a selector.
- Compact: icon and one line of VRAM/RAM percentages. The choice and selected
  adapter are stored locally. Collapsing the entire sidebar leaves a status
  icon with hover, keyboard-focus and tap details.
- Memory usage at 85% and 95% receives elevated/high emphasis. CPU/GPU load
  alone never triggers a memory warning. This is usage visibility, not an OOM
  prediction or automatic unloading mechanism.
- Unknown sensors stay unknown. Failed requests mark retained values as the
  last reading; they do not substitute zero or claim those values are live.

The title is green with a slow, subtle glow while readings are live, and red
when readings are stale or unavailable. Initial sampling remains neutral.
Normal Live text is retained for screen readers without a visible footer line;
memory warnings and unavailable/stale messages remain visible. Compact memory
percentages also retain elevated/high colors. The title animation respects both
the app's reduced-motion setting and the operating system's motion preference.

## Runtime ownership

`src/resource-monitor.js` mounts once from `src/app.js`, outside route hosts.
It reuses the existing environment-independent
`GET /api/comfy/system/resources` endpoint and its shared two-second backend
cache/in-flight coalescing. No Comfy connection or selected environment is
required. GPU reporting currently comes from the existing NVIDIA sampler;
unsupported sensors display as unavailable.

The frontend makes at most one request at a time, schedules the next sample
after completion, pauses polling while the document is hidden and resumes on
return. Requests have a bounded timeout. Disposal aborts work and removes
listeners and tooltips. Measurements are not persisted. No backend restart,
Comfy restart, node changes, generated jobs or canvas reload are required.

## Validation

- Resource UI: polling lifecycle, timeout/recovery, unknown values, memory
  emphasis, persistence, safe multi-GPU labels, keyboard/touch tooltips,
  locale changes and quiet live regions for unchanged readings.
- Workspace: no duplicate sampler or sensor requests; timer/progress and
  persistent canvas behavior remain covered.
- Live browser: Video, Workspace and Settings navigation; light/dark and
  Korean/English; independent panel collapse, full sidebar collapse and
  tooltip; desktop at 1280×800 and 1024×600, mobile drawer at 390×844.
- Related backend, shell, workspace, execution and gallery integration suite:
  127 tests passed.

![Shared monitor above Tasks, with the Workspace timer retained](screenshots/sidebar-resources-2026-09-27.png)
