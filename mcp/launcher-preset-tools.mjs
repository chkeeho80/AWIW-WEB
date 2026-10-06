import * as z from 'zod/v4';
import { createHttpTool, environmentRoute, identifier, selectedFields, readonlyHints } from './tool-support.mjs';
import { launcherPreset, launcherPresetPreview, launcherPresetDeletion } from './launcher-preset-projections.mjs';

const controls = /[\p{Cc}\p{Cf}]/u;
const exactId = identifier.refine(value => value.isWellFormed() && !controls.test(value), 'Use an exact identifier.');
const revision = z.string().length(64).regex(/^[a-f0-9]{64}$/).refine(value => !controls.test(value));
const requestId = z.string().length(36).regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/)
  .refine(value => !controls.test(value));
const name = z.string().min(1).max(100).refine(value => value.isWellFormed() && !controls.test(value) && Boolean(value.trim()),
  'Name the preset using up to 100 characters without control characters.');
const environmentFields = { environmentId: exactId };
const targetFields = { ...environmentFields, presetId: exactId, expectedRevision: revision };
const settings = z.strictObject({
  memory: z.enum(['automatic', 'normal_vram', 'high_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only']).optional(),
  manager: z.enum(['disabled', 'enabled', 'background', 'legacy']).optional(),
  attention: z.enum(['automatic', 'sage', 'flash', 'pytorch', 'split', 'quad', 'ck']).optional(),
  previewMethod: z.enum(['default', 'auto', 'taesd', 'latent2rgb', 'none']).optional(),
  disableSmartMemory: z.boolean().optional(),
});
const saveSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...environmentFields, mode: z.literal('create'), basePresetId: exactId, expectedRevision: revision, requestId, name, settings }),
  z.strictObject({ ...targetFields, mode: z.literal('update'), name, settings }),
]);
const route = input => `${environmentRoute(input)}/launch-options/mcp/presets`;
const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const preserved = 'Only memory, manager, attention, previewMethod and disableSmartMemory are editable. The default preview method retains ComfyUI and existing advanced-argument behavior; an explicit method is checked against installed options. Existing output/model folders, extra model-path YAML files and advanced arguments are preserved without exposing their values. No command, path, script, executable or Comfy process control is accepted. ';
const stale = 'Use the revision returned by runtime_preset_get; a stale revision returns 409. Accepted saves may finish after a cancelled wait. ';

export function createLauncherPresetTools(http, { allowLauncherPresets = false } = {}) {
  const tool = (suffix, title, description, inputSchema, request, project = launcherPreset, annotations = readonlyHints) => createHttpTool(http, {
    name: 'runtime_preset_' + suffix, title, description, inputSchema, request, project, annotations,
  });
  const tools = [
    tool('get', 'Read an exact Comfy launch preset',
      'Read one saved or built-in launch preset in the selected environment, including its revision, five named settings, installed option availability and presence/counts of retained private configuration. This reads the installed option catalog as text; it does not run Python, launch ComfyUI, select a preset or expose private paths/arguments. Optional Python dependency availability remains unchecked. Use this exact preset ID to recover an uncertain save; missing does not by itself establish that an earlier request failed.',
      z.strictObject({ ...environmentFields, presetId: exactId }),
      input => ({ path: `${route(input)}/${encodeURIComponent(input.presetId)}` })),
    tool('preview', 'Validate named Comfy launch settings',
      'Validate a patch against one exact saved preset and its revision through the existing Launcher owner. Returns the proposed five settings, retained-configuration indicators and fixed validation warnings; does not save, select, start ComfyUI or execute package code. ' + preserved + stale,
      z.strictObject({ ...targetFields, settings }),
      input => ({ method: 'POST', path: route(input) + '/preview', body: selectedFields(input, ['presetId', 'expectedRevision', 'settings']) }), launcherPresetPreview),
  ];
  if (allowLauncherPresets === true) tools.push(
    tool('save', 'Create or update a Comfy launch preset',
      'Create from an exact base preset or update an exact existing user preset. The built-in defaults can be used as a base but cannot be overwritten. A successful save also selects the saved preset, matching Launcher. Create accepts a caller-generated lowercase UUID requestId that becomes the new durable presetId; after an uncertain reply call runtime_preset_get with that requestId. Do not automatically repeat creation or change requestId to retry an uncertain request. Update recovery reads its exact presetId before deciding whether to issue a fresh revision-bound change. Up to 40 user presets per environment; names are unique ignoring case. ' + preserved + stale,
      saveSchema,
      input => ({ method: 'POST', path: route(input) + '/save', body: selectedFields(input,
        ['mode', 'basePresetId', 'presetId', 'expectedRevision', 'requestId', 'name', 'settings']) }),
      (value, input) => launcherPreset(value, input, 'save'), writeHints),
    tool('select', 'Select a saved Comfy launch preset',
      'Select exactly one saved or built-in preset as the current Launcher choice without changing its settings, default choice or running Comfy process. Read its current state after an uncertain reply before making another revision-bound change. ' + stale,
      z.strictObject(targetFields),
      input => ({ method: 'POST', path: route(input) + '/select', body: selectedFields(input, ['presetId', 'expectedRevision']) }),
      (value, input) => launcherPreset(value, input, 'select'), writeHints),
    tool('default', 'Set the default Comfy launch preset',
      'Set exactly one saved or built-in preset as the environment default and current selected choice, matching Launcher. Does not start, stop or restart ComfyUI. Read its current state after an uncertain reply before making another revision-bound change. ' + stale,
      z.strictObject(targetFields),
      input => ({ method: 'POST', path: route(input) + '/default', body: selectedFields(input, ['presetId', 'expectedRevision']) }),
      (value, input) => launcherPreset(value, input, 'default'), writeHints),
    tool('delete', 'Delete one saved Comfy launch preset',
      'Delete exactly one user preset with its current revision. Built-in defaults cannot be deleted. Launcher chooses the remaining default or built-in defaults if the deleted preset was selected/default; the receipt returns those choices. Does not delete installation/model/output files or stop a running session. After an uncertain reply read runtime_presets_list and the exact preset before deciding what happened. ' + stale,
      z.strictObject(targetFields),
      input => ({ method: 'POST', path: route(input) + '/delete', body: selectedFields(input, ['presetId', 'expectedRevision']) }), launcherPresetDeletion,
      { ...writeHints, destructiveHint: true }),
  );
  return tools;
}
