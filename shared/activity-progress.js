/** @param {{status: string, progress?: {completed?: number, total?: number} | null}} item */
export function activityProgressPercent({ status, progress }) {
  if (status === 'queued' || progress?.completed == null || progress.total == null) return null;
  const done = Number(progress.completed), total = Number(progress.total);
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, done / total * 100));
}
