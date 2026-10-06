import * as z from 'zod/v4';
import { posix, win32 } from 'node:path';
import { createHttpTool, identifier, selectedFields, readonlyHints } from './tool-support.mjs';
import { environmentDetail, environmentRemoval, setupInspection, setupSystem } from './environment-projections.mjs';

const controls = /[\p{Cc}\p{Cf}]/u;
const exactId = identifier.refine(value => value.isWellFormed() && !controls.test(value), 'Use an exact registered environment ID.');
const revision = z.string().length(64).regex(/^[a-f0-9]{64}$/).refine(value => !controls.test(value));
const uuid = z.string().length(36).regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/)
  .refine(value => !controls.test(value));
const name = z.string().min(1).max(120).refine(value => value.isWellFormed() && !controls.test(value) && Boolean(value.trim()),
  'Name the environment using up to 120 characters without control characters.');
const port = z.number().int().min(1).max(65535);
const localPath = z.string().min(1).max(32768).refine(value => value.isWellFormed() && !controls.test(value)
  && !/^[\\/]{2}/.test(value) && !/^\\/.test(value)
  && (process.platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(value) && win32.isAbsolute(value) : posix.isAbsolute(value)),
  'Choose an absolute local path; network and device paths are unavailable.');
const target = { environmentId: exactId, expectedRevision: revision };
const settings = z.strictObject({ name: name.optional(), port: port.optional() }).refine(value => Object.keys(value).length > 0,
  'Choose a name or local port to change.');
const review = { reviewId: uuid, reviewDigest: revision, expectedCatalogRevision: revision };
const register = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('create'), ...review, requestId: uuid, name, port }),
  z.strictObject({ mode: z.literal('update'), ...review, ...target, name, port }),
]);
const prefix = '/api/comfy/environment-management/mcp';
const route = input => `${prefix}/${encodeURIComponent(input.environmentId)}`;
const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const scope = 'Available only with the environment-management scope, independently of runtime control, console execution, installation maintenance and Launcher preset writes. ';
const recovery = 'Use the current revision from environment_get; a stale revision returns 409. An accepted operation can finish after a cancelled wait. Read the exact environment ID after an uncertain reply before issuing a fresh revision-bound change. ';
const noRuntime = 'Does not start, stop, restart or install ComfyUI, run Python, import launch scripts or delete installation/model/output files. ';

export function createEnvironmentTools(http, { allowComfyEnvironments = false } = {}) {
  const tool = (suffix, title, description, inputSchema, request, project, annotations = readonlyHints) => createHttpTool(http, {
    name: suffix, title, description, inputSchema, request, project, annotations,
  });
  const tools = [tool('environment_get', 'Read one registered Comfy environment',
    'Read the exact saved environment identity, private-configuration revision and catalog revision, endpoint protocol/port, presence of local folders/Python/credentials and last observed connection state. Does not connect, inspect files or expose addresses, private paths, scripts, credentials or raw errors. Use the original caller UUID as environmentId to recover an uncertain setup registration; a missing record alone does not prove that an earlier accepted request failed.',
    z.strictObject({ environmentId: exactId }), input => ({ path: route(input) }), environmentDetail)];
  if (allowComfyEnvironments === true) tools.push(
    tool('environment_check', 'Check one registered Comfy connection',
      'Explicitly request system_stats from the exact registered endpoint using its stored credential and update the observed connection state. A tokenless connection may attach the existing event WebSocket. A successful HTTP receipt can still report disconnected; inspect connection and hasError. No arbitrary address or token is accepted or exposed. ' + scope + recovery + noRuntime,
      z.strictObject(target), input => ({ method: 'POST', path: route(input) + '/check', body: selectedFields(input, ['expectedRevision']) }),
      (value, input) => environmentDetail(value, input, 'check'), writeHints),
    tool('environment_update', 'Update a registered Comfy name or local port',
      'Update only the supplied environment name and/or local loopback port; omitted settings and private configuration remain unchanged. Port edits require a registered local environment. Root/Python changes use a fresh setup_inspect and revision-bound setup_register update. Remote addresses and credentials remain managed by the existing app API and are outside these tools. Busy environments reject editing. ' + scope + recovery + noRuntime,
      z.strictObject({ ...target, settings }), input => ({ method: 'POST', path: route(input) + '/update', body: selectedFields(input, ['expectedRevision', 'settings']) }),
      (value, input) => environmentDetail(value, input, 'update'), writeHints),
    tool('environment_remove', 'Unregister one Comfy environment',
      'Remove only the exact saved environment registration with its current revision. Busy environments reject removal. Stored installation, Python, model, output and workflow files remain on disk. ' + scope + recovery + noRuntime,
      z.strictObject(target), input => ({ method: 'POST', path: route(input) + '/remove', body: selectedFields(input, ['expectedRevision']) }),
      environmentRemoval, { ...writeHints, destructiveHint: true }),
    tool('environment_setup_system', 'Inspect this computer for Comfy setup',
      'Read bounded CPU, RAM, GPU and disk-capacity summaries using fixed existing OS hardware probes. These probes may execute nvidia-smi or the platform hardware-inventory command; no caller command, executable or storage path is accepted. Missing GPU/VRAM data does not establish compatibility or available generation capacity. Omits private paths, raw probe errors and driver commands. ' + scope + noRuntime,
      z.strictObject({}), () => ({ method: 'POST', path: prefix + '/system', body: {} }), setupSystem),
    tool('environment_setup_inspect', 'Review an existing local Comfy installation',
      'Inspect an explicitly chosen absolute local Comfy folder and optional existing Python file with bounded filesystem reads. The Python file is never executed, so its existence does not verify its version, packages or usability. No UNC/network/device paths, arbitrary scripts or commands are accepted. Returns path-free installation counts and issue codes plus a transient reviewId/digest/catalog revision for setup_register. The receipt expires after ten minutes or app restart and only 24 recent reviews are retained; no launch-script settings are imported. Reinspect when a receipt is missing, expired or the files/catalog have changed. ' + scope + noRuntime,
      z.strictObject({ path: localPath, python: localPath.optional() }), input => ({ method: 'POST', path: prefix + '/inspect', body: selectedFields(input, ['path', 'python']) }),
      setupInspection, writeHints),
    tool('environment_setup_register', 'Register or update a reviewed local Comfy installation',
      'Apply a still-valid setup_inspect reviewId/digest and its expectedCatalogRevision through the existing environment owner. Rechecks canonical installation/Python identities and duplicate registrations before atomic saving. Only a name and local loopback port accompany the reviewed paths; no remote address, credential, script settings or raw launch configuration can be supplied. Create accepts a caller-generated lowercase UUID requestId that becomes the durable environmentId. After an uncertain create reply call environment_get with that original UUID; do not automatically repeat creation or change requestId to retry. Update keeps the existing environmentId and requires its expectedRevision; read that same ID after uncertainty. Busy environments reject editing. Review acceptance does not launch or install anything. ' + scope + recovery + noRuntime,
      register, input => ({ method: 'POST', path: prefix + '/register', body: { ...input } }),
      (value, input) => environmentDetail(value, input, 'register'), writeHints),
  );
  return tools;
}
