import { fail as appFail } from './app-error.mjs';
// Native implementation and its AV-aligned 17*n+5 frame contract:
// https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_context_windows.py
// This is intra-sampling windowing, not a previous-shot memory/continuation owner.
export const H3_CONTEXT_WINDOWS_DEFAULTS = Object.freeze({ contextLength: 124, overlap: 39,
  fuseMethod: 'pyramid', freeNoise: true, splitConditionsToWindows: false });
const keys = Object.keys(H3_CONTEXT_WINDOWS_DEFAULTS);
const fuseMethods = ['pyramid', 'relative', 'flat', 'overlap-linear'];
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code, message) => appFail(400, message, code);
const inputsOf = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;

export function normalizeH3ContextWindowsShape(value) {
  if (value === undefined) return undefined;
  if (!plain(value) || keys.some(key => !Object.hasOwn(value, key)) || Object.keys(value).some(key => !keys.includes(key))
    || !Number.isSafeInteger(value.contextLength) || value.contextLength < 22 || value.contextLength > 16384 || (value.contextLength - 5) % 17 !== 0
    || !Number.isSafeInteger(value.overlap) || value.overlap < 5 || value.overlap >= value.contextLength || (value.overlap - 5) % 17 !== 0
    || !fuseMethods.includes(value.fuseMethod) || typeof value.freeNoise !== 'boolean' || typeof value.splitConditionsToWindows !== 'boolean') {
    throw fail('invalid_video_context_windows', 'Use all five Context Windows settings: 17*n+5 frame lengths, overlap shorter than the window, a supported fuse method and boolean options. Omit the setting to keep it off.');
  }
  return Object.fromEntries(keys.map(key => [key, value[key]]));
}

export function inspectH3ContextWindows(schemas = {}, family = 'h3') {
  const node = schemas.MiniMaxH3ContextWindows, inputs = inputsOf(node);
  const expected = { model: 'MODEL', context_length: 'INT', context_overlap: 'INT', fuse_method: 'COMBO',
    freenoise: 'BOOLEAN', split_conds_to_windows: 'BOOLEAN' };
  const missing = [];
  if (!node?.input || node.output?.[0] !== 'MODEL') missing.push('MiniMaxH3ContextWindows');
  for (const [key, type] of Object.entries(expected)) {
    if (type === 'COMBO' ? !Array.isArray(choices(inputs[key])) : inputs[key]?.[0] !== type) missing.push(`MiniMaxH3ContextWindows.${key}`);
  }
  for (const key of Object.keys(node?.input?.required ?? {})) if (!Object.hasOwn(expected, key)) missing.push(`MiniMaxH3ContextWindows.${key}`);
  const length = inputs.context_length?.[1], overlap = inputs.context_overlap?.[1];
  if (!plain(length) || !Number.isSafeInteger(length.min) || !Number.isSafeInteger(length.max)
    || length.min > length.max || length.step !== 17) missing.push('MiniMaxH3ContextWindows.context_length.bounds');
  if (!plain(overlap) || !Number.isSafeInteger(overlap.min) || overlap.step !== 17
    || overlap.max !== undefined && !Number.isSafeInteger(overlap.max)) missing.push('MiniMaxH3ContextWindows.context_overlap.bounds');
  if (!fuseMethods.some(value => choices(inputs.fuse_method)?.includes(value))) missing.push('MiniMaxH3ContextWindows.fuse_method.choices');
  const supported = family === 'h3', available = supported && !missing.length;
  return { available, experimental: true, node: 'MiniMaxH3ContextWindows',
    scope: 'overlapping-windows-within-one-native-sampling-not-cross-shot-memory',
    ...(supported ? { missingNodes: [...new Set(missing)] } : { missingNodes: [] }),
    reason: !supported ? 'MiniMax H3 Context Windows is available only for H3 video recipes.'
      : missing.length ? `The connected ComfyUI does not expose a compatible MiniMax H3 Context Windows node: ${[...new Set(missing)].join(', ')}.` : '',
    limits: available ? { contextLength: { min: Math.max(22, length.min), max: length.max, step: 17, offset: 5 },
      overlap: { min: Math.max(5, overlap.min), ...(overlap.max !== undefined ? { max: overlap.max } : {}), step: 17, offset: 5 },
      fuseMethods: fuseMethods.filter(value => choices(inputs.fuse_method).includes(value)) } : null,
    defaults: { ...H3_CONTEXT_WINDOWS_DEFAULTS },
    documentation: 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_context_windows.py',
    runtimeCompatibilityVerified: false };
}

export function normalizeH3ContextWindows(value, schemas, family = 'h3') {
  if (value === undefined) return undefined; // Absence stays off, including saved older work.
  const normalized = normalizeH3ContextWindowsShape(value);
  const capability = inspectH3ContextWindows(schemas, family);
  if (!capability.available) throw fail('video_context_windows_unavailable', capability.reason);
  const onGrid = (number, bounds) => Number.isSafeInteger(number) && number >= bounds.min
    && (bounds.max === undefined || number <= bounds.max) && (number - bounds.offset) % bounds.step === 0;
  if (!onGrid(value.contextLength, capability.limits.contextLength) || !onGrid(value.overlap, capability.limits.overlap)
    || value.overlap >= value.contextLength || !capability.limits.fuseMethods.includes(value.fuseMethod)
    || typeof value.freeNoise !== 'boolean' || typeof value.splitConditionsToWindows !== 'boolean') {
    throw fail('invalid_video_context_windows', 'Use supported native Context Windows values: 17*n+5 frame lengths, overlap shorter than the window, a supported fuse method and boolean options.');
  }
  return normalized;
}
