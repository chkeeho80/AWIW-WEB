// Library folder progress as the Library table and folder reel read it.
const number = value => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
const stage = value => value ? { completed: number(value.completed), total: value.total == null ? null : number(value.total), failed: number(value.failed), skipped: number(value.skipped), pending: number(value.pending) } : null;

// Unknown discovery totals stay unknown: visited files are not an asset total.
export function sourceProgress(source) {
  const value = source?.progress;
  if (value) {
    const preparingRelations = number(value.relations?.pending) > 0 && !['paused', 'error'].includes(value.status);
    return { ...value, status: preparingRelations ? 'running' : value.status || (source.status === 'scanning' ? 'running' : 'complete'), phase: preparingRelations && (!value.phase || value.phase === 'complete') ? 'preparing' : value.phase || 'discovering', discovered: number(value.discovered), total: value.total == null ? null : number(value.total), indexed: number(value.indexed), unchanged: number(value.unchanged), updated: number(value.updated), added: number(value.added), missing: number(value.missing), metadata: stage(value.metadata), thumbnails: stage(value.thumbnails), search: stage(value.search), relations: stage(value.relations) };
  }
  if (source?.status !== 'scanning') return null;
  return { status: 'running', phase: 'discovering', discovered: number(source.scan?.found ?? source.scan?.count), total: null, indexed: 0, unchanged: 0, updated: 0, added: 0, missing: 0, metadata: null, thumbnails: null, current: source.scan?.current || '' };
}
