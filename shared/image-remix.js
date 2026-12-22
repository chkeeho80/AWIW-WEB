const proofId=value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\\/\u0000-\u001f]/.test(value);
export const restoreProof=value=>proofId(value?.runId)&&proofId(value?.candidateId)?{runId:value.runId,candidateId:value.candidateId}:null;
export const CATEGORIES = ['subject', 'composition', 'style', 'background', 'lighting', 'color', 'mood'];
export const DEFAULTS = { subject: 'keep', composition: 'keep', style: 'keep', background: 'change', lighting: 'change', color: 'change', mood: 'keep' };
export function remixModel(status, kind, tr) {
  const rows = status.models || status.groups?.flatMap(group => group.models || []) || [], row = rows.find(item => item.id === status[kind + 'ModelId']);
  if (!row || row.available === false || row[kind === 'analysis' ? 'canAnalyze' : 'canRemix'] === false || status[kind + 'Ready'] === false) throw Object.assign(new Error(tr(kind === 'analysis' ? 'needReader' : 'needWriter')), { needsAi: true });
  return row.id;
}

const MATERIAL_OF = { composition: 'composition', style: 'styles', background: 'environment', lighting: 'lighting', color: 'colors', mood: 'mood' };
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/.test(value);
const short = (value, limit) => { const text = String(value || '').trim(); if (text.length <= limit) return text; const cut = text.slice(0, limit), stop = cut.lastIndexOf('. '); return (stop > limit / 2 ? cut.slice(0, stop + 1) : cut).trim(); };
// When the subject or the framing stays, the picture itself is given to a reference-edit engine, so the same person
// and place carry over; otherwise the new picture is drawn from words alone.
export const ENGINES = [['flux3-reference-edit', 'flux3ReferenceEdit', 'FLUX.3'], ['reference-edit', 'referenceEdit', 'Qwen']];
const WHOLE = { subject: 'the subject (the same person or thing: face, body, hair and clothing)', composition: 'the framing, pose and camera angle', style: 'the visual style', background: 'the place and background', lighting: 'the lighting', color: 'the colors', mood: 'the mood' };
const PART = { subject: 'the subject', composition: 'the framing', style: 'the visual style', background: 'the place and background', lighting: 'the lighting', color: 'the colors', mood: 'the mood' };
export function imageRemixInstruction({ keep, change, direction, idea, prompt }) {
  const parts = [], given = change.filter(category => direction?.[category]);
  if (keep.length) parts.push(`Keep ${keep.map(category => WHOLE[category]).join('; ')} of this picture exactly as they are.`);
  for (const category of given) parts.push(`Change ${PART[category]} to: ${String(direction[category]).replace(/[.\s]+$/, '')}.`);
  if (given.length < change.length || idea) parts.push(`Change only ${change.map(category => PART[category]).join(', ')}. The new picture: ${short(prompt, 5200)}`);
  return parts.join(' ').slice(0, 7900);
}
const materialText = item => short(item?.text || item?.strengths?.blend?.natural?.[0] || item?.natural?.[0] || item?.name, 880);

/** @param {object | null | undefined} value @param {string[] | null} [jobIds] */
export function restoreImageRemixStage(value, jobIds = null) {
  const seen = {};
  for (const category of CATEGORIES) seen[category] = Array.isArray(value?.seen?.[category]) ? value.seen[category].filter(id).slice(-400) : [];
  const titles = Array.isArray(value?.titles) ? value.titles.filter(item => typeof item === 'string' && item.trim()).map(item => item.slice(0, 200)).slice(-60) : [];
  /** @type {Record<string,string>} */
  const parents = {};
  for (const [child, parent] of Object.entries(value?.parents || {}).slice(-256)) if (id(child) && id(parent) && (!jobIds || jobIds.includes(child))) parents[child] = parent;
  const refs = Array.isArray(value?.refs) ? value.refs.filter(item => id(item) && (!jobIds || jobIds.includes(item))).slice(-256) : [];
  return { seen, titles, parents, refs };
}
export const useReference = (engine, keep) => Boolean(engine) && (keep.includes('subject') || keep.includes('composition'));

export function remixDirections(catalog, change, kept) {
  const picks = [{}, {}, {}];
  let directions;
  if (catalog) {
    for (const category of change) {
      const rows = (catalog[MATERIAL_OF[category]] || []).filter(item => item?.id && materialText(item)); if (!rows.length) continue;
      const used = new Set(kept.seen[category]);
      for (const pick of picks) {
        let pool = rows.filter(item => !used.has(item.id)); if (!pool.length) { used.clear(); kept.seen[category] = []; pool = rows; }
        const item = pool[Math.floor(Math.random() * pool.length)]; used.add(item.id); pick[category] = item;
      }
    }
    if (picks.some(pick => Object.keys(pick).length)) directions = picks.map(pick => Object.fromEntries(Object.entries(pick).map(([category, item]) => [category, materialText(item)])));
  }
  return { picks, directions };
}

export function rememberRemix(kept, child, parent, reference, pick, title) {
  if (reference) kept.refs = [...kept.refs, child].slice(-256);
  for (const [category, item] of Object.entries(pick)) if (!kept.seen[category].includes(item.id)) kept.seen[category].push(item.id);
  if (title) kept.titles = [...kept.titles, String(title).slice(0, 200)].slice(-60);
  if (parent) kept.parents[child] = parent;
}

export function wholeFrameMask(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  pen.fillStyle = 'white';
  pen.fillRect(0, 0, width, height);
  return canvas.toDataURL('image/png');
}
