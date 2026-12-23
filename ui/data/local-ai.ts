// The writing AI that runs on this PC: whether it is ready, what is being prepared, and the two models it writes and reviews with.
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';

export type LocalModel = { id: string; name?: string; label?: string; family?: string; installed?: boolean; bytes?: number; sizeBytes?: number; license?: string; licenseUrl?: string };
type Progress = { label?: string; current?: string; file?: string; downloadedBytes?: number; completedBytes?: number; totalBytes?: number };
type Runtime = {
  ready?: boolean; status?: string; supported?: boolean; unsupportedReason?: string; error?: string | { message?: string };
  models?: LocalModel[]; selectedModelIds?: string[]; defaultModelIds?: string[]; downloadBytes?: number;
  /** Reading pictures needs a download of its own. */
  vision?: { ready?: boolean; bytes?: number } | null;
  runtime?: { platform?: string; backend?: string; installed?: boolean; bytes?: number };
  preparation?: Progress; progress?: Progress;
};
type LocalAi = { runtime?: Runtime; preferences?: { modelIds?: string[] }; activeRun?: { status?: string } | null };

export const preparing = (ai: LocalAi | null) => ['preparing', 'downloading', 'verifying', 'extracting', 'installing'].includes(ai?.runtime?.status ?? '');
/** A request written with it (a screen's, or a connected AI's) still runs. */
export const writing = (ai: LocalAi | null) => ['queued', 'running'].includes(ai?.activeRun?.status ?? '');
export const modelPair = (ai: LocalAi | null): string[] => ai?.preferences?.modelIds ?? ai?.runtime?.selectedModelIds ?? ai?.runtime?.defaultModelIds ?? [];

const family = (model?: LocalModel) => (model?.family || model?.id || '').trim().toLowerCase();
/** Two models that can review each other: both known, and of different families. */
export const goodPair = (pair: string[], models: LocalModel[]) => {
  const [first, second] = pair.map(id => models.find(model => model.id === id));
  return Boolean(pair.length === 2 && first && second && family(first) !== family(second));
};

export const localAi = createLive<Reading<LocalAi>>({ initial: unread(), read: readFrom('/api/prompts/ai/status'), delay: ({ data }) => preparing(data) || writing(data) ? 1800 : 7000, pauseWhenHidden: true });
async function change(route: string, body = {}) {
  const answer = await appRequest('/api/prompts/ai/' + route, { body }), { data } = localAi.get();
  localAi.set({ data: { ...data, runtime: answer.runtime, preferences: answer.preferences ?? data?.preferences }, error: null });
}
export const saveModelPair = (modelIds: string[]) => change('preferences', { modelIds });
export const prepareLocalAi = () => change('runtime/prepare');
export const cancelLocalAi = () => change('runtime/cancel');
