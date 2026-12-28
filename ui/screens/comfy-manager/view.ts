// What the custom nodes screen decides about an address, a Registry answer and a node's changed files, without document
// or server.
import type { RegistryNode, SourceReceipt } from '../../data/comfy-types.ts';

/** One field finds what is installed and brings in what is not: an address is Git, a path a folder, anything else a name. */
export function findKind(value: string): '' | 'git' | 'local' | 'name' {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^(https?:|ssh:|git@|github\.com\/)/i.test(text)) return 'git';
  if (/^[a-z]:[\\/]|^[\\/~]/i.test(text)) return 'local';
  return 'name';
}

/** An http(s) address without credentials, or nothing (never a link to anything else). */
export function safeLink(value: string | undefined) {
  try { const url = new URL(value ?? ''); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
/** What the typed text puts in the install draft: a github.com/… address gains https://. */
export const draftSource = (kind: 'git' | 'local', text: string) => kind === 'git' && /^github\.com\//i.test(text) ? 'https://' + text : text;

export const registryResults = (reply: RegistryNode[] | { nodes?: RegistryNode[]; items?: RegistryNode[] }) => (Array.isArray(reply) ? reply : reply.nodes || reply.items || []);
/** A receipt for exactly this node, read-only and complete in shape; anything else is refused. */
export const receiptValid = (data: SourceReceipt | null | undefined, nodeId: string): data is SourceReceipt => Boolean(data && data.nodeId === nodeId && data.readOnly === true
  && Array.isArray(data.trackedChanges) && Array.isArray(data.untrackedChanges) && typeof data.patch === 'string' && typeof data.patchComplete === 'boolean' && Array.isArray(data.blockers));
export const patchSavable = (data: SourceReceipt) => Boolean(data.patch) && !data.patchTruncated && data.patchComplete === true;
export const diffLineKind = (line: string) => /^(?:diff|index|---|\+\+\+|@@)/.test(line) ? 'header' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'context';
export const patchFileName = (name: string) => `${String(name).replace(/[^\p{L}\p{N}._-]/gu, '-').slice(0, 100) || 'node'}-local-changes.patch`;
