# Prompts to ComfyUI text transfer

Completed prompts can now be sent from Compose's Final tab and saved Final
records into the embedded ComfyUI workflow. Prompts remain independently usable.
The exact final text is sent after local saving; draft text is not substituted.

## Interaction

- No Multiline Text nodes: create one and insert the prompt.
- One editable empty node: insert directly.
- Existing text: ask whether to replace it or append below it.
- Several nodes: choose the target, or create a new node.
- Nodes with a connected text input cannot be overwritten by this action.
- Success closes the handoff and shows a toast. No persistent extra card or
  second Add step is needed for an unambiguous empty target.
- Sending changes the workflow; it does not queue image generation.

The native receiver uses ComfyUI graph change events for one Undo transaction,
preserves the canonical serialized `text` widget, and rolls back failed writes.
Workflow, frame session, node instance and text revision must still match when
the user applies a choice. Source/origin checks and bounded request receipts
prevent cross-frame responses and duplicate applications. Transient startup
discovery can retry; uncertain writes never retry automatically.

## Verification

- 72 focused web tests: prompt entry points, shared iframe transport, prompt
  selection and transfer, workspace lifecycle, existing LoRA transfer.
- 15 native receiver tests: trusted parent, session/replay, exact Unicode and
  newlines, append, creation, Undo boundary, rollback, nested graphs, linked
  input, stale targets and length limits. Existing text-node V3 panel suite
  also passed.
- All 22 canonical nodes passed registration against the installed Comfy V3
  schema; 28 routes unchanged. Packaging verified 153 runtime files plus the
  manifest and preserved 13 user prompt files.
- Browser verification in a temporary AWIW tab: saved Final → Workspace,
  existing-text choice, new native node, multiple-node selection, append and
  replace. The test prompt retained its Korean text, emoji and two lines.
- The browser tool could inspect the embedded canvas but could not dispatch
  keyboard actions into it (`Keyboard focus root is no longer available`).
  Native Undo is covered by the automated graph tests; live keyboard Undo and
  an image generation run were not claimed as tested.

## Applied installation

The installed node pack received only MultilineText's three frontend files,
its documentation and the updated manifest. Previous files are backed up in
`.development/legacy/tmp/prompt-send-install-before`. The verified distribution is
`.development/legacy/tmp/awiw-nodes-prompt-send-final`; editable source stays in
`.development/legacy/tmp/awiw-nodes-clean`. No server or ComfyUI restart was needed.

The original user browser tab was left open. Save its workflow, then reload
AWIW once to load the new frontend and node extension. Test-only saved prompt
was removed, and the complete Prompts state was compared with its pre-test
snapshot (identical apart from the storage revision). The empty QA workflow
was moved out of ComfyUI into `.development/legacy/tmp/prompt-send-qa-empty-workflow.json`. Both
temporary browser tabs were closed and the generation queue remained empty.
