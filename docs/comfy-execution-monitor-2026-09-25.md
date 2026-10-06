# Workspace execution monitor

The Comfy Workspace resource toolbar is followed by a text-free progress seam
across the full canvas width. Two 2px rails separated by 1px occupy 5px total:

- Workflow: completed reachable execution nodes plus the active node's reported fraction.
- Current node: native value/max when reported, otherwise indeterminate.
- Elapsed time: a compact clock beside the resource chips, from actual execution
  start to success, error, or interruption. The last duration remains visible
  after the progress rails disappear; before the first run it displays `--:--`.

Only a running snapshot shows the rails. Waiting, idle, completion, failure,
interruption and disconnect hide them immediately. The slot retains its five
pixels so that the canvas does not jump when execution starts or stops. It is
the final slot after any handoff controls, directly before the native canvas.
Progressbar accessible names and values remain available without visible text.

This percentage measures graph work, not an estimate of remaining time. Nodes
take different amounts of time. Lazy branches may never execute; final success
settles the graph. Only `execution_success` sets the overall bar to 100%.

## Data flow

`web/ExecutionProgress/execution_monitor.js` listens to the native canvas API
event bus, which receives its own client-targeted Comfy websocket events. It
relays sanitized snapshots to the exact loopback parent with an expiring
subscription. The parent verifies the iframe source, origin and subscription
ID; reloads rotate that ID. Prompt text, paths and graph inputs are not sent.

One queue read at execution start finds the server-validated output nodes and
their dependencies, including wireless links. Recovery reads use the existing
client ID; untargeted broadcasts cannot adopt unrelated API jobs. Unrecognized
events cannot trigger a queue request more than once every two seconds. A
specific history read can recover a missed completion/start timestamp. Unknown
durations/progress remain unknown. Idle heartbeat is five seconds; the elapsed
clock and hover text refresh once per second only during execution.

`execution_state.js` handles cached nodes, dynamic children, delayed graph data,
stale prompt IDs, terminal states and reconnects. Comfy's default registry
`0/1` for a running loader is indeterminate until measured progress appears.
`executing(null)` and sampler 100% do not imply the workflow has completed.

## Display and compatibility

The bars use 420ms eased fill transitions and a single broad same-hue sheen
with a 3.8s cycle. Light mode uses deeper teal/blue fills; dark mode uses brighter
mint/blue fills against a dark track. The sheen is clipped within the measured
fill and never changes its progress boundary. Unknown work uses one softened
left-to-right sweep (2.8s), without a second highlight or a reversing bounce.
AWIW's Reduce motion checkbox is authoritative:
unchecked enables motion even when the OS requests reduced motion, and checked
disables motion immediately. The OS preference is only a fallback before app
initialization. The same explicit preference governs asset transitions and
scrolling, rather than separate OS checks silently overriding the checkbox.

The embedded legacy progress overlay and timer HUD hide only after the parent
subscribes and restore on unsubscribe/lease expiry. Standalone Comfy remains
unchanged. Workflow Timer remains registered for old workflows but is hidden
from normal Add Node lists using native `skip_list`/`deprecated` flags. Node
Pocket was not changed.

## Distribution and verification

The authoritative shipping source is `resources/awiw-comfy-nodes`. Old dated
notes referencing `.development/legacy/tmp/awiw-nodes-clean` describe an earlier staging source;
that staging directory is no longer current. The rebuilt bundle has 149 runtime
files / 2,866,308 bytes / 22 canonical Python nodes, version 0.1.0, and no private
prompts. The builder's explicit allowlist includes the two new helpers.

Only four JS files and the installed manifest were updated in the current
ComfyUI installation. The old installed files are backed up under
`.development/legacy/tmp/execution-monitor-backup-*`; its 13 user-prompt manifest entries were
preserved. No server restart is needed for these static extension files.

Verification: 148 focused tests passed (state, relay, UI, workspace, legacy timer,
node installer/service/UI), followed by the 9 relay tests after the final read
throttle change. Bundle verification passed. Production installer inspection
confirmed the installed runtime matches the bundle. The strict distribution
verifier rejects the running installation's generated `__pycache__` files by
design; those caches were retained.

Browser checks used an isolated event fixture, with no GPU generation, covering
sampling, indeterminate decode, completion and interruption, light/dark themes
and a 640px viewport. The actual workspace connected to the live Comfy bridge,
hid the duplicate HUD and fit the 1280x800 viewport without page overflow.
Full image-generation end-to-end verification remains for normal user usage.

## Motion preference regression verification

106 focused tests passed for motion persistence, asset transitions/video,
model detail navigation, execution UI and workspace integration. Under the
in-app browser's actual `prefers-reduced-motion: reduce` state, the isolated
production-component fixture showed changing stripe background positions and
the indeterminate sweep with the checkbox off; checking it removed animations
and transitions immediately. Unchecking restored them. The real Settings page
also toggled the root preference correctly and retained unchecked/full motion
after reload. No GPU generation was needed for these checks. The existing
workspace was kept open with its unsaved workflow; it needs a normal page
refresh to load the updated frontend modules.

## Slim progress seam verification

After simplifying the display, 59 focused tests passed (execution UI, workspace
integration and motion settings). The isolated fixture mounts the production
workspace with a fake Comfy event source. Browser checks confirmed two 2px
tracks, a 5px total height, no visible text, and an exact width match with the
canvas (2345px at the tested viewport). The canvas remained at the same vertical
position before, during and after execution. Completion and interruption hid
the rails; indeterminate decoding and reduced-motion toggles remained correct.
No live workflow was modified or executed by this verification.

The follow-up visual polish removes repeating white stripes entirely. Light
fill/track contrast is 5.16:1 (workflow) and 5.03:1 (node), remaining at least
3.74:1 at the sheen's brightest point; dark mode is at least 6.02:1. Browser
checks of both themes confirmed the single-gradient animation, unchanged 5px
height, single indeterminate sweep, and immediate animation/transition removal
when Reduce motion is checked. This revision changes presentation only.

## Compact timer restoration

The clock is now beside the resource values, with fixed-width digits and a
small clock icon. It shows `MM:SS`, or `HH:MM:SS` after one hour; it does not add
a panel or any text to the five-pixel progress seam. Completed, interrupted and
failed durations remain until the next execution. Disconnect freezes the last
known duration instead of continuing to count.

36 execution UI tests cover the separate timer host and cleanup alongside the
existing progress behavior. The production-workspace event fixture was checked
in-browser in light/dark themes: a running clock advanced, completion retained
`00:13`, and interruption retained `00:28` after the rails disappeared. The live
workspace also showed the clock next to resource chips. No GPU job was queued
for this check.
