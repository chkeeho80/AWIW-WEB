# Anythingwhatiwant development contract

Anythingwhatiwant is one ComfyUI custom-node pack made from small, focused
features. The pack is installed as a whole, but each feature should remain
independently understandable and independently testable.

## Feature boundary

A complete graph-node feature normally consists of five parts:

1. a thin canonical V3 factory such as `nodes/prompt_cleanup.py`;
2. its runtime implementation under `features/PromptCleanup/`;
3. a matching frontend directory under `web/` when a UI extension is needed;
4. backend and/or frontend tests under `tests/`;
5. a current feature document under `docs/nodes/`.

This distribution contains graph nodes, their node-owned HTTP APIs, and
ComfyUI canvas extensions. Standalone applications and the former management
services are outside this distribution. A node's preset, library, or catalog
routes remain with its implementation under `features/`; they must not depend
on a separately running AWIW application. Frontend-only features have no
placeholder backend package and are documented under `docs/extensions/`.
A feature must not be removed by deleting only one of its parts. The contract
snapshot under `contracts/` records these relationships and compatibility
dependencies. Development tests belong to the source checkout; they are not
required in the installed runtime distribution.

Component-local V1 mappings are not runtime registries. The root asynchronous
`comfy_entrypoint()` is the sole public node-registration surface and returns
one cached ComfyUI V3 extension. Every backend product node enters it through
the explicit canonical inventory in `_awiw_core/node_migrations.py` and is
implemented by a direct native V3 factory. New nodes follow the same path from
their first commit. The release and compatibility gates are defined in
[`NATIVE_V3_MIGRATION.md`](NATIVE_V3_MIGRATION.md).

A native preset or profile selector is provenance and authoring UI, not an
implicit runtime dependency on a mutable library. Applying a selection must
copy every executable value into declared, serialized inputs. Queue-time
validation and execution use that concrete snapshot. Stable preset IDs and
names may be stored alongside it, but editing or deleting the library record
must not silently change the model stack of an older workflow.

## Compatibility surface

The product runtime exposes only the canonical node contract. Historical
serialized workflows and API prompts are upgraded by the dedicated Python and
frontend workflow-migration modules before validation or graph configuration.
Compatibility aliases, shape transforms, replacement hints, and migration
fixtures belong only to that boundary; they must not register duplicate
product nodes, leak obsolete choices into widgets, or become feature-local
restore code. Persisted asset/data migrations remain feature-owned when they
are necessary to avoid data loss.

Treat the following names and shapes as saved-workflow or persisted-data APIs:

- public and internal node IDs;
- input and output names, types, order, and `socketless` flags;
- dynamic-input naming rules;
- frontend copy-state keys;
- HTTP route paths and methods;
- persisted document and metadata schema versions.

Keep the current supported workflow contract explicit. When it changes,
update the canonical fixture and the dedicated migration contract together.
Migration must be transactional: an ambiguous or incomplete transform leaves
the source graph unchanged and reports an actionable failure.

## User-facing naming

Every user-visible feature has one official name recorded as `official_name`
in `contracts/awiw_contracts.json`. A graph node must use that exact name in
its backend display mapping, Add Node metadata, default canvas title, and DOM
panel header. Current README headings and settings labels use the same name.
Put descriptive or branded language in subtitles instead of inventing a
second title for the same feature.

Runtime feature packages under `features/`, matching `web/` folders, module
and factory names, public node types, extension IDs and current documentation
use the official canonical code name. Factory filenames under `nodes/` use the
canonical snake-case module name. Historical serialized identities are
restricted to the dedicated migration boundary and must never be used to derive
a display title, module path, setting label, or new persisted key.

Changing a canonical protocol identifier requires an explicit contract update,
canonical fixture, migration rule and rollback test. Renaming a feature or
frontend directory must update the root inventory, imports, tests, contracts,
live documentation and any necessary persisted-data migration together.

`frontend_nodes` records browser-only graph nodes whose serialized types are
not present in Python `NODE_CLASS_MAPPINGS`. Their IDs remain compatibility
surfaces and their display names follow the same official-name rule.

## DOM node lifecycle

DOM-backed nodes must behave the same after fresh creation, workflow load,
copy/paste, repeated lifecycle callbacks, and a tab round trip. Reconciliation
should follow this order when the steps apply:

1. prune stale serialized sockets;
2. create or reuse one controller and one DOM widget;
3. restore the correct native-widget visibility mode;
4. normalize restored values without replacing valid user state;
5. collapse transient editing UI when required;
6. render once from the normalized state;
7. schedule measured resize work without overwriting deliberate manual size.

Backend controls replaced entirely by a DOM panel must use `socketless: True`.
A hidden control that can be promoted through a subgraph is a different mode:
preserve its original widget contract and expose it through the promotion
adapter instead of treating it as permanently socketless.

Hiding a native widget means suppressing its draw and layout contribution; it
does not mean changing `widget.type` to a synthetic `"hidden"` type. Preserve
the native type and its complete `options` object (`min`, `max`, `step`,
`step2`, precision, and other type-specific fields), including across a widget
remount. Invoke a native widget callback with the widget itself as `this`, not
the host node, because ComfyUI callbacks may read `this.options`.

All DOM panels use the shared V3 outer-gutter token. Feature-owned inner
padding may remain denser or roomier by design, but the panel's left, right,
and bottom clearance must stay equal after fresh creation, reload, tab
switching, fold/unfold, and subgraph promotion. Do not duplicate the current
token value as a feature-local pixel constant.

V3 DOM panels also share one visual and interaction grammar:

- choose typography from the shared title, body/control, label/action,
  subtitle, and hint/metadata tiers instead of introducing one-off font sizes;
- use the shared normal or compact control-height token. A denser layout must
  opt in explicitly and use the compact typography, control, gap, and padding
  tokens as a set rather than overriding unrelated controls ad hoc;
- allow ellipsis only for variable identifiers such as filenames, node
  references, and row titles whose complete value remains available in the
  DOM or a tooltip. Action, segment, mode, and status labels must remain fully
  readable; change the wording or layout instead of clipping them;
- count the shared Configure bottom-space token exactly once, whether the
  panel is collapsed or expanded, so opening Configure extends outward and
  closing it restores the deliberate manual size without overlap or a flush
  bottom edge; and
- preserve native wheel scrolling inside text areas and scrollable lists. A
  scroll region may call `stopPropagation()` to keep ComfyUI's canvas from
  zooming, but must not call `preventDefault()`; only a deliberate wheel-edited
  value control may consume the default wheel action.

A feature-specific dense or compact exception must be declared by an explicit
modifier or data attribute, remain within the shared token system, and have a
minimum-width or overflow regression test. Density is not permission to
shrink labels, hide actions, or reintroduce per-node fixed geometry.

Never let routine tab/reload reconciliation call an auto-size path on a host
subgraph. Dynamic trailing inputs must be restored before the frontend takes a
snapshot of their names and links.

## Subgraph control contract

DOM panels are never promoted as a whole. A node may expose only a small,
feature-owned whitelist of its existing native widgets through ComfyUI's
`Show Input` action. Real sockets continue to use ComfyUI's native subgraph
promotion and do not need an AWIW adapter.

Every promotable hidden widget must be registered with
`web/_awiw_core/subgraph_controls.js` instead of being passed to
`hideNativeWidget`. Registration preserves the canonical widget's native
`type`, `draw`, sizing functions, `options`, and `step2` contract while keeping
that widget hidden on the source DOM node. `AWIWSubgraphBridge` makes only the
promoted host view visible and forwards edits to the current controller.

The following rules are mandatory:

- reuse the canonical backend widget; never create a second stateful copy;
- keep the marker non-enumerable so workflow serialization stays unchanged;
- re-register after controller/widget rebinding so callbacks never retain a
  disposed controller;
- keep derived values, raw JSON, DOM panels, image canvases, and card grids
  private to their feature;
- do not resize or reposition a host subgraph during promotion, demotion,
  reload, or tab switching;
- a promoted edit must update the source widget immediately and request only a
  source-panel render/dirty pass;
- support nested subgraphs and multiple hosts without duplicate callbacks.

Text-area nodes expose their native multiline widget. The subgraph therefore
gets a normal editable multiline control, while the original node retains the
styled DOM editor. Hiding that promoted input must remove the host control
without leaving a detached DOM panel or changing the host's manual size.

## Wireless provider-output contract

`prompt.output` is the canonical queue-time graph. Subgraph nodes appear there
under flattened full locators such as `10:3` or `10:20:3`; wireless links must
target those locators directly. Never synthesize a subgraph-host output or use
the local definition-node ID as a queue link source.

Every wireless source output must be registered in
`web/_awiw_core/wireless_autolink.js` under `WIRELESS_PROVIDER_OUTPUTS`, with
its real output index and per-output cross-subgraph policy. A source allowed to
broadcast to third-party nodes also declares the exact external input name/type
and priority in that descriptor. AWIW `TARGET_RULES` and external broadcast
rules inherit the same registered policy. Future nodes must extend this
declaration instead of adding a feature-local output map or subgraph traversal.

Resolution preserves these rules:

- explicit wires and concrete values always win;
- a persisted full-locator selection wins when its provider remains eligible;
- every allowed source type exhausts same-scope and then nearest-ancestor
  providers before any remote provider is considered;
- only after those local tiers are empty may a provider output registered as
  `GLOBAL_UNIQUE` use the child, sibling, or other remote-scope fallback, for
  both AWIW targets and exact-name/type external broadcast;
- exactly one eligible global provider resolves, while multiple providers
  remain ambiguous and require a persisted full-locator selection; and
- a provider whose node or ancestor host is `BYPASS` or `NEVER`, or whose link
  would introduce a dependency cycle, is excluded.

Model Studio `model`/`clip`/`vae` and Prompt Encoder
`positive`/`negative` are the reference implementations. See
[`wireless_subgraph_broadcast_v3_2026-07-22.md`](wireless_subgraph_broadcast_v3_2026-07-22.md)
for the complete resolution and verification contract.

Image Preview's AUTO route is role-specific: one nearest-scope VAE Decode
supplies the normal generated-image preview even when Refiner, Upscale,
Resolution, or third-party IMAGE outputs also exist. Its manual chooser still
enumerates the exact output index and name of every eligible IMAGE socket,
persists the full source locator plus socket identity, and lets an explicit
input wire win unconditionally. Multiple VAE Decode providers remain a visible
user choice. Generation Archive has an independent final-image routing policy:
user-drawn VAE/WebP and upscaler/JPEG branches must remain untouched, and any
wireless fallback is allowed only for a unique unlinked archive target.

## Shared-code rule

Prefer composition and small primitives over a pack-wide base controller.
Production code is eligible for extraction only when all of these are true:

- the behavior has at least two proven consumers and a likely third, or it is
  a pure domain engine intentionally shared by two nodes;
- the extracted unit has one narrow responsibility and direct unit tests;
- it does not move feature-specific locks, caches, schemas, or error policy;
- optional ComfyUI dependencies remain lazy or guarded;
- a failure cannot silently corrupt another feature's stored data;
- the migration preserves all existing feature tests and contract snapshots.

## Current shared core

`_awiw_core/` is deliberately excluded from root feature discovery. It contains
only narrow, feature-neutral primitives whose policies remain at the call site:

- `atomic_io.atomic_replace` owns same-directory temporary-file creation,
  flush, `fsync`, atomic replacement, and best-effort cleanup;
- `http.request_json_object` owns the common requirement that route bodies
  decode to a JSON object;
- `v3` and `v3_registry` own the versioned ComfyUI API boundary, canonical
  native inventory validation and assembly of the pack's single V3 extension;
- `node_migrations` owns pure workflow/API-prompt upgrades and guarded
  replacement registration. It never supplies a product node implementation.

`web/_awiw_core/` follows the same rule for frontend code. `dom.js` contains
only stateless element creation, low-churn text updates, boolean coercion,
one-time stylesheet installation, and the renderer-neutral DOM panel/native
widget primitives required to enforce the lifecycle contract above.
`subgraph_controls.js` preserves and registers only the curated native widgets
that a feature explicitly allows ComfyUI to promote; feature-owned whitelists,
labels, and update callbacks remain at each consumer.
`workflow_timer.js` is the narrow exception for one domain state
that must be identical in two independent views: it owns one clock, one recent
session history, and idempotent event installation through an injected ComfyUI
API object. It does not import ComfyUI runtime modules itself. CSS text, node
controllers, menu mounting, socket migration, persistence, and feature-specific
copy-state payloads remain feature-local. Proven, feature-neutral lifecycle
mechanisms such as safe hook composition, widget rebinding, serialization
guards, resize feedback, and mount/disposal bookkeeping may move into the
shared core when the shared-code rule and native migration integration gates
are satisfied.

Serialization, UTF-8 and newline choices, size limits, locks, persisted schema,
HTTP status codes, and feature-specific error payloads stay in each feature.
Do not turn `_awiw_core` into a monolithic base-node framework or move feature
state and policy into it merely because controllers look similar. Conversely,
do not keep duplicating an identical lifecycle mechanism after multiple
verified consumers and integration coverage make a narrow extraction safe.

Safe early candidates include atomic byte replacement, JSON-object request
parsing, canonical encoding primitives, and the pure Prompt Cleanup engine.
Keep graph editing, image archive lineage, Prompt Combiner dynamic
inputs, and execution state with only one consumer local to their features.
Promote runtime state only when multiple views must agree on one authoritative
value and integration coverage proves that event hooks and animation loops are
not duplicated.

Shared Python support packages must begin with `_` so the pack's component
loader does not discover them as nodes. Shared frontend runtime modules require
extra care: a failed static import can prevent every consumer extension from
loading, so extract frontend lifecycle behavior only after integration coverage
exists and keep workflow migration imports isolated and guarded.

## Verification gate

Before considering a change complete:

1. run the node-pack registration, contract, migration, and feature test suites
   from the development checkout, and validate the built distribution's file
   and import boundaries;
2. keep the contract snapshot in sync with intentional API changes;
3. run targeted tests for every changed feature;
4. for ComfyUI lifecycle changes, smoke-test fresh creation, copy/paste,
   workflow reload, tab switching, folded/expanded panels, subgraph promotion,
   and feature removal as applicable.

The contract snapshot is a validation artifact, not a runtime registry. The
root `comfy_entrypoint()` is the sole public runtime registration surface and
must report the complete canonical native inventory with empty adapted and
failed inventories. A skipped canonical node fails the release gate and cannot
be counted as a successful partial conversion.
