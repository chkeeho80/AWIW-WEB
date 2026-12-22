const STORAGE = 'awiw.composer.video.prompt-assist.v1';
const CACHE_LIMIT = 50;
const bounded = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
const active = value => ['queued', 'running', 'finishing'].includes(value?.status);
const contextKey = value => value?.environmentId && value?.projectId && value?.sceneId ? JSON.stringify([value.environmentId, value.projectId, value.sceneId, value.mode, value.sourceId || '', value.continuation || false]) : '';
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const duration = value => Number.isFinite(value) && value > 0 && value <= 120 ? value : null;
const promptSnapshot = value => ({ prompt: bounded(value?.prompt, 16000), intent: bounded(value?.intent, 2000), model: bounded(value?.model, 1400), sourceName: bounded(value?.sourceName, 1024), usePrompt: value?.usePrompt !== false, durationSeconds: duration(value?.durationSeconds), includeAudio: value?.includeAudio === true });

// These records contain text and opaque image IDs only, separate from video settings.
export function restoreVideoPromptAssistance(value) {
  const records = {};
  if (value?.records && typeof value.records === 'object' && !Array.isArray(value.records)) {
    for (const [key, row] of Object.entries(value.records).slice(-CACHE_LIMIT)) {
      let identity;
      try { identity = JSON.parse(key); } catch { continue; }
      if (!Array.isArray(identity) || identity.length !== 6 || identity.slice(0, 3).some(item => typeof item !== 'string' || !item || item.length > 1024) || !['text', 'image'].includes(identity[3]) || typeof identity[4] !== 'string' || identity[4].length > 1024 || typeof identity[5] !== 'boolean' || !row || typeof row !== 'object') continue;
      const snapshot = row.snapshot && typeof row.snapshot === 'object' ? promptSnapshot(row.snapshot) : null;
      records[key] = { intent: bounded(row.intent, 2000), model: bounded(row.model, 1400), seed: number(row.seed), maxLength: number(row.maxLength) >= 64 && number(row.maxLength) <= 2048 ? number(row.maxLength) : null, suggestion: typeof row.suggestion === 'string' && row.suggestion.length <= 16000 ? row.suggestion : '', snapshot, usePrompt: typeof row.usePrompt === 'boolean' ? row.usePrompt : null, retainedPrompt: bounded(row.retainedPrompt, 16000), touchedAt: Number.isFinite(row.touchedAt) ? row.touchedAt : 0, undo: typeof row.undo?.before === 'string' && typeof row.undo?.after === 'string' ? { before: bounded(row.undo.before, 16000), after: bounded(row.undo.after, 16000) } : null };
    }
  }
  const run = value?.run;
  const restoredRun = run && typeof run.environmentId === 'string' && run.environmentId.length <= 1024 && typeof run.promptId === 'string' && run.promptId && run.promptId.length <= 1024 && active(run) && Object.hasOwn(records, run.contextKey) && run.snapshot && typeof run.snapshot === 'object' ? { environmentId: run.environmentId, promptId: run.promptId, status: run.status, contextKey: run.contextKey, snapshot: promptSnapshot(run.snapshot) } : null;
  return { records, run: restoredRun };
}
export {STORAGE, CACHE_LIMIT, bounded, active, contextKey, number, duration};
