// The workspace's decisions, without document, clock or server: the canvas address, the bar's words, the off scene's
// words while ComfyUI is off, starting or failed, and the run clock. Moved from src/comfy-workspace.js and
// src/comfy-execution.js (2026-12-20, round 5).
import type { NodePackState } from '../../data/comfy-types.ts';

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'];
/** The ComfyUI address the canvas may open: local, plain http, the root, never AWIW's own origin. The same loopback name
 *  as AWIW is used so ComfyUI's same-site check still applies. Throws when it may not (old localCanvasUrl). */
export function canvasUrl(value: string, parentAddress: string) {
  const url = new URL(value), parent = new URL(parentAddress);
  if (url.protocol !== 'http:' || !LOOPBACK.includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== '/' || url.origin === parent.origin) throw new Error('unsupported');
  if (['127.0.0.1', 'localhost'].includes(parent.hostname) && ['127.0.0.1', 'localhost'].includes(url.hostname)) url.hostname = parent.hostname;
  if (url.origin === parent.origin) throw new Error('unsupported');
  return url.href;
}

/** The AWIW node button: its words and the state its colour follows (old paintNodePack). */
export function nodeButton(pack: NodePackState | null) {
  if (!pack) return { label: 'nodes', state: 'unknown' };
  const installed = ['installed', 'existing'].includes(String(pack.state));
  const ready = pack.runtime === 'running' && pack.loaded === true && (installed || pack.state === 'update-available');
  const label = pack.state === 'update-available' ? 'nodesUpdate' : ready ? 'nodesReady' : pack.state === 'missing' ? 'nodesInstall' : pack.loaded === false && installed ? 'nodesStart' : 'nodes';
  const state = pack.state === 'update-available' ? 'update-available' : ready ? 'ready' : pack.state === 'missing' ? 'missing' : pack.loaded === false ? 'unloaded' : 'unknown';
  return { label, state };
}

export type Connection = 'checking' | 'ready' | 'offline' | 'stale' | 'unsupported';
export type Reloading = 'loading' | 'unconfirmed' | 'failed' | null;
/** The bar's status line: shown only when it is not plainly connected (old paintConnection). */
export function statusOf(connection: Connection, reloading: Reloading) {
  if (reloading) return { state: reloading === 'loading' ? 'reloading' : reloading === 'unconfirmed' ? 'reloadUnconfirmed' : 'reloadFailed', key: reloading === 'loading' ? 'reloading' : reloading === 'unconfirmed' ? 'reloadUnconfirmed' : 'reloadFailed' };
  return { state: connection, key: connection === 'ready' ? 'connectedShort' : connection };
}

export type Start = { starting: boolean; note: string; error: string; usual: number };
/** The off scene while there is no canvas: its state (for the light), title, line under it and the line under the buttons. */
export function offlineView(connection: Connection, start: Start) {
  const state = start.starting ? 'starting' : connection === 'checking' ? 'checking' : connection;
  return {
    state,
    title: start.starting ? 'offStarting' : 'offTitle',
    body: start.starting ? (start.usual ? 'offStartingUsual' : 'offStartingBody') : 'offBody',
    note: start.starting ? 'start-note' : connection === 'checking' ? 'checking' : start.error ? 'start-error' : connection === 'unsupported' ? 'unsupported' : '',
  };
}
/** "It starts with …": which line, for the preset chosen in Launcher. */
export const startWithKey = (name: string, starting: boolean) => name ? (starting ? 'offWithNow' : 'offWith') : (starting ? 'offWithPlainNow' : 'offWithPlain');

type LogEntry = { stream?: string; text?: string };
/** What ComfyUI just said, in one short line (old watchStart). */
export function lastWords(entries: readonly LogEntry[]) {
  const text = String(entries.filter(entry => entry.stream !== 'system').at(-1)?.text ?? '');
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).map(part => part.replace(/^\s*\[(INFO|WARNING|PRE|START)\]\s*/i, '').trim()).filter(Boolean).at(-1)?.slice(0, 90) ?? '';
}
type Run = { startedAt?: string; readyAt?: string };
/** "It usually takes about N seconds": the middle of the last nine starts, or 0. */
export function usualStart(history: readonly Run[]) {
  const times = history.filter(run => run.readyAt && run.startedAt).slice(0, 9)
    .map(run => (Date.parse(run.readyAt!) - Date.parse(run.startedAt!)) / 1000).filter(value => value > 0).sort((a, b) => a - b);
  return times.length ? Math.round(times[Math.floor(times.length / 2)]) : 0;
}
/** After starting: keep waiting, open the canvas, or say it failed / is slow (old watchStart). */
export function startOutcome(state: string, seconds: number) {
  if (state === 'running') return 'check';
  if (state === 'failed' || (state === 'stopped' && seconds > 4)) return 'failed';
  return seconds > 300 ? 'slow' : 'wait';
}

export type Snapshot = { status: string; promptId: string | null; startedAt: number | null; endedAt: number | null; completed: number; total: number | null;
  percent: number | null; node: { id: string; label: string; value: number | null; max: number | null; percent: number | null } | null; queueRemaining: number | null };
const numberOrNull = (value: unknown, minimum = 0) => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= minimum);
const percentage = (value: unknown) => numberOrNull(value) && (value === null || (value as number) <= 100);
const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const timeValue = (value: unknown) => value === null || (Number.isSafeInteger(value) && (value as number) >= 0);
/** A run report from ComfyUI's AWIW extension is used only when every field is what the contract says (old validSnapshot). */
export function validSnapshot(value: unknown): value is Snapshot {
  const v = value as Record<string, unknown> | null;
  if (!v || !['idle', 'running', 'success', 'error', 'interrupted', 'disconnected'].includes(String(v.status))) return false;
  if (v.promptId !== null && (typeof v.promptId !== 'string' || v.promptId.length > 256)) return false;
  if (!timeValue(v.startedAt) || !timeValue(v.endedAt) || !count(v.completed) || (v.total !== null && !count(v.total)) || !percentage(v.percent)) return false;
  if (v.queueRemaining !== null && !count(v.queueRemaining)) return false;
  const node = v.node as Record<string, unknown> | null;
  return node === null || (!!node && typeof node.id === 'string' && node.id.length <= 256 && typeof node.label === 'string' && node.label.length <= 512
    && numberOrNull(node.value) && numberOrNull(node.max) && percentage(node.percent));
}
/** The run clock: mm:ss, or hh:mm:ss past an hour; '' when nothing has run. A run that is not going stops at its end. */
export function runTime(snapshot: Snapshot | null, now: number, frozenAt: number | null) {
  if (!snapshot || snapshot.startedAt === null) return '';
  const end = snapshot.endedAt ?? (snapshot.status === 'running' ? now : frozenAt ?? now);
  const seconds = Math.max(0, Math.floor((end - snapshot.startedAt) / 1000));
  const hours = Math.floor(seconds / 3600), pad = (value: number) => String(value).padStart(2, '0');
  return hours ? `${pad(hours)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
/** The shown percent: whole numbers, 99 until it is really done. */
export const shownPercent = (value: number) => value === 100 ? 100 : Math.min(99, Math.round(value));

/** A workflow check answer (POST …/validate-workflow). */
export type Diagnostic = { nodeId?: string | number; input?: string; message: string; code: string };
export type CheckReport = { valid: boolean; nodeCount?: number; errors?: Diagnostic[]; warnings?: Diagnostic[]; truncated?: boolean };
/** The check window's row of node marks: up to 48 shown, up to 12 failing ones named, the rest counted (old renderResult). */
export function checkMarks(report: CheckReport) {
  const bad = [...new Set((report.errors ?? []).map(item => item.nodeId).filter(id => id !== undefined))].map(String);
  const total = Math.max(Number(report.nodeCount) || 0, bad.length), shown = Math.min(total, 48);
  return { total, good: Math.max(0, shown - bad.length), bad: bad.slice(0, 12), more: total > shown ? total - shown : 0 };
}
/** "Last check" under ⋯: valid or not, the counts and the first three messages (old paintInspector). */
export function lastCheckView(report: CheckReport | null) {
  if (!report) return null;
  return { valid: report.valid, nodes: Number(report.nodeCount) || 0, errors: report.errors?.length ?? 0, warnings: report.warnings?.length ?? 0,
    lines: [...(report.errors ?? []), ...(report.warnings ?? [])].slice(0, 3).map(row => row.message) };
}

const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export type WorkflowPayload = { workflow: Record<string, unknown>; format: 'comfy-ui' | 'comfy-api'; nodeCount: number; name: string };
/** A workflow another screen sends to open (old createComfyWorkflowImport open()): a ComfyUI graph or API prompt of
 *  1–2,000 nodes (subgraphs counted) and at most 3.5 MB, copied; null when it is not one. `untitled` names one without a name. */
export function workflowPayload(value: unknown, untitled: string): WorkflowPayload | null {
  try {
    const given = value as { workflow?: unknown; prompt?: unknown; format?: unknown; name?: unknown } | null;
    let workflow = (given?.workflow ?? given?.prompt ?? value) as Record<string, unknown>;
    const format = given?.format || (Array.isArray((workflow as { nodes?: unknown })?.nodes) ? 'comfy-ui' : 'comfy-api');
    if (!plain(workflow) || (format !== 'comfy-ui' && format !== 'comfy-api')) return null;
    const serialized = JSON.stringify(workflow);
    if (new TextEncoder().encode(serialized).length > 3_500_000) return null;
    workflow = JSON.parse(serialized);
    const nodes = format === 'comfy-ui' ? workflow.nodes : Object.values(workflow);
    if (!Array.isArray(nodes) || !nodes.length || nodes.length > 2000) return null;
    const type = (node: Record<string, unknown>) => format === 'comfy-ui' ? node.type : node.class_type;
    if (nodes.some(node => !plain(node) || typeof type(node) !== 'string' || !type(node) || (format === 'comfy-api' && !plain(node.inputs)))) return null;
    type Graph = { nodes: unknown[]; definitions?: { subgraphs?: Graph[] } };
    const countGraph = (graph: Graph): number => graph.nodes.length + (graph.definitions?.subgraphs ?? []).reduce((sum, subgraph) => sum + countGraph(subgraph), 0);
    const nodeCount = format === 'comfy-ui' ? countGraph(workflow as unknown as Graph) : nodes.length;
    if (nodeCount > 2000) return null;
    return { workflow, format, nodeCount, name: String(given?.name || untitled).slice(0, 160) };
  } catch { return null; }
}
/** The import strip's line (old render()): what it says while it waits, prepares, opens, or cannot reach a canvas. */
export function importLine(stage: string, hasFrame: boolean, connection: string) {
  return stage === 'opening' ? 'opening' : stage === 'checking' ? 'checking' : !hasFrame && connection === 'noEnvironment' ? 'noEnvironment' : !hasFrame && connection === 'offline' ? 'offline' : 'waiting';
}
/** A failed import as its line says it (old report()). */
export function importFailureKey(code: string | undefined, attempted: boolean) {
  return code === 'bridge-unavailable' ? (attempted ? 'unconfirmed' : 'unavailable') : code === 'unconfirmed' ? 'unconfirmed' : code === 'unsupported-format' ? 'unsupported' : '';
}

/** A picture's record (GET /api/gallery/images/:id) as "From a picture" uses it (old picturePicker onChoose): its stored
 *  workflow or run graph to open; else whether a draft can be made from its prompt, settings or references; else nothing. */
export function pictureUse(record: Record<string, unknown>): { workflow: { name: unknown; workflow: unknown; format: 'comfy-ui' | 'comfy-api'; source: { type: 'gallery'; id: unknown } } } | { draft: true } | null {
  const metadata = (plain(record.metadata) ? record.metadata : {}) as Record<string, unknown>;
  const original = (plain(record.originalMetadata) ? record.originalMetadata : metadata) as Record<string, unknown>;
  if (metadata.workflow || metadata.promptGraph) return { workflow: { name: record.name, workflow: metadata.workflow || metadata.promptGraph, format: metadata.workflow ? 'comfy-ui' : 'comfy-api', source: { type: 'gallery', id: record.id } } };
  const references = (record.generationReferences ?? original.references) as unknown[] | undefined;
  if (metadata.positive || metadata.negative || (original.parameters as unknown[] | undefined)?.length || references?.length) return { draft: true };
  return null;
}

