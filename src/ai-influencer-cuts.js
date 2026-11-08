import { normalizeInfluencerDraft } from './ai-influencer-settings.js';

const clone = value => JSON.parse(JSON.stringify(value));
const flat = value => { const { cutPlan: _plan, ...draft } = value; return normalizeInfluencerDraft(draft); };
const missing = () => Object.assign(new Error('This cut is no longer available.'), { code: 'INFLUENCER_CUT_NOT_FOUND', status: 404 });

/** Legacy works are viewed as one cut without rewriting their saved snapshot. */
export function getInfluencerCutPlan(value) {
  const draft = normalizeInfluencerDraft(value);
  return draft.cutPlan ? clone(draft.cutPlan) : { version: 1, activeCutId: 'legacy', items: [
    { id: 'legacy', title: draft.name || '', draft: flat(draft), trim: { start: 0, end: null } },
  ] };
}

export function activeInfluencerCut(value, cutId) {
  const plan = getInfluencerCutPlan(value), row = plan.items.find(item => item.id === (cutId || plan.activeCutId) && !item.retiredAt);
  if (!row) throw missing();
  return row;
}

export function cutDraft(value, cutId) { return flat(activeInfluencerCut(value, cutId).draft); }

/** View-only framing overlays and labels do not make a generated take stale. */
export function influencerGenerationDraft(value) {
  const { name: _name, referenceRole: _role, showSafeArea: _safe, ...draft } = flat(value);
  return draft;
}

/** Top-level fields remain an alias for the active cut for existing consumers. */
export function setActiveInfluencerCut(value, id) {
  const plan = getInfluencerCutPlan(value), cut = plan.items.find(row => row.id === id && !row.retiredAt);
  if (!cut) throw missing();
  return normalizeInfluencerDraft({ ...cut.draft, cutPlan: { ...plan, activeCutId: id } });
}

export function updateInfluencerCut(value, id, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || patch.cutPlan !== undefined) throw Object.assign(new Error('Use scene fields to update this cut.'), { code: 'INFLUENCER_INPUT_INVALID' });
  const plan = getInfluencerCutPlan(value), cut = plan.items.find(row => row.id === id && !row.retiredAt);
  if (!cut) throw missing();
  cut.draft = normalizeInfluencerDraft({ ...cut.draft, ...patch, output: { ...cut.draft.output, ...patch.output } });
  return normalizeInfluencerDraft({ ...cutDraft(value), ...(id === plan.activeCutId ? cut.draft : {}), cutPlan: plan });
}

export function influencerTotalDuration(value) {
  return getInfluencerCutPlan(value).items.filter(row => !row.retiredAt).reduce((sum, row) => sum + Math.max(0, (row.trim.end ?? Number(row.draft.duration)) - row.trim.start), 0);
}
