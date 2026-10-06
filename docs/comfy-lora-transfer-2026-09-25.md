# Assets → LoRA Studio (2026-09-25)

Local, available LoRA model details expose **Send to ComfyUI**. This opens the existing Workspace canvas and a compact target/weight panel. One existing LoRA Studio is selected automatically; multiple nodes require a choice. A new root-level LoRA Studio is created only through the explicit create action. Nothing queues a generation.

## File identity

`POST /api/comfy/environments/:id/lora-transfer` accepts an indexed `modelId` and optional `fileRevision`. AWIW obtains the file path from its library and checks its current stat signature before and after asking the running node pack's `POST /anythingwhatiwant/lora-assets/resolve` endpoint. That endpoint uses ComfyUI's effective LoRA path resolution. A matching filename that resolves to another file is rejected. No weights are read or copied, and no hash scan is started. The browser receives the canonical Comfy filename, not the absolute asset path.

## Canvas changes

The `awiw-comfy-lora`, version 1, postMessage bridge is bound to the actual parent origin, iframe window, request ID, frame session and workflow token. It supports only discovery and LoRA insertion. It indexes the current root graph and its subgraphs, ignoring stale panels from other workflow tabs. Workflow reconfiguration, target removal or iframe replacement invalidates an outstanding operation.

Insertion preserves existing rows, order, weights, enabled state and trigger selections. A duplicate filename is a no-op. New rows use the requested weights. The stack JSON and native widget mirror use the existing node serialization contract. Changes are wrapped in one Comfy transaction; failure restores the previous values. The parent accepts success only for the exact selected target, or an explicitly confirmed new node.

## Node source and installation

- Editable node-only source: `.development/legacy/tmp/awiw-nodes-clean`.
- Package: `.development/legacy/tmp/awiw-nodes-lora-final`, built using `tools/build-node-only-pack.py`.
- Installed: `C:\ComfyUI\custom_nodes\Anythingwhatiwant`.
- Pre-change runtime-file backup: `.development/legacy/tmp/lora-transfer-install-before`.
- Original `C:\GitHub\Anythingwhatiwant` and user backup `D:\Anythingwhatiwant` were not edited.

The runtime update replaces six changed/new files plus the manifest; all 151 manifest files were checked after copying. All 13 user prompt files remain unchanged. No test or backup folder was installed into custom_nodes.

## Automated validation

- Backend, Models detail and Workspace regression tests: 59 passed.
- Parent transfer transport and UI: 20 passed.
- Node frontend domain, bridge and existing LoRA/boundary harnesses: 5 passed.
- Native Python resolver tests: 19 passed; updated contract checks: 2 passed.
- Official installed Comfy V3 registration harness: 22 nodes, 28 routes, no model loading or CUDA initialization.

These checks establish transfer behavior and compatibility, not inference speed or broad node optimization. Existing open Comfy frames must be reloaded once after saving their workflows to load the new node JavaScript.

## Live verification

The existing MyComfyUI launch preset was preserved. The idle owned runtime and AWIW server were restarted once to load the API. Startup registered 22 AWIW V3 nodes with zero failures.

In a separate test workflow, both `C:\ComfyUI\models\loras` and additive `D:\models\loras` assets were sent successfully. Creation used model/CLIP weights 0.65/0.8; sending the same file again preserved those weights and inserted no duplicate. Sending a second file retained the first row. A single Undo/Redo removed/restored the created node with its exact weights. Saving through ComfyUI produced the expected native widgets and version-1 stack JSON. No generation was queued.

Fresh-frame verification confirmed new-node placement uses the actual canvas viewport and pan/zoom. Temporary placement diagnostics were removed after inspection. Early requests while Comfy restores another workflow are rejected as stale and can be refreshed with **Check again**; they never mutate the wrong graph.

The saved QA workflow was moved out of the user's workflow folder to `.development/legacy/tmp/lora-transfer-saved-workflow.json`. Agent-created browser tabs were closed after returning to the existing workflow. The user's existing browser canvas was not reloaded during testing.
