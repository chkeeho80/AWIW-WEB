import {MATERIAL_CATALOG,MATERIAL_CATEGORIES} from './prompts-materials.js';
const TEXT_LIMIT = 6000;
const str = (value, limit) => typeof value === 'string' && !value.includes('\0') ? value.slice(0, limit) : '';
const builtIn = (category, id) => (MATERIAL_CATALOG[category] || []).find(item => item.id === id);
export const itemText = (category, item) => (category === 'colors' ? item.strengths?.blend?.natural : item.natural || [item.text])?.filter(Boolean).join('\n') || '';

// One material per category, kept in the category order. An entry may arrive
// with only {sourceType, sourceId} (an AI wrote the work); its text is filled
// from the catalogue before anything is generated.
export function restoreImageMaterials(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set(), rows = [];
  for (const row of value.slice(0, 64)) {
    if (!row || typeof row !== 'object' || !MATERIAL_CATEGORIES.includes(row.sourceType) || seen.has(row.sourceType)) continue;
    const sourceId = str(row.sourceId, 160); if (!sourceId) continue;
    const known = builtIn(row.sourceType, sourceId);
    const item = { sourceType: row.sourceType, sourceId, name: str(row.name, 160) || known?.name || '', text: str(row.text, TEXT_LIMIT) || (known ? itemText(row.sourceType, known) : '') };
    if (typeof row.preview === 'string' && /^\/public\/prompts\/previews\/[\w.-]+$/.test(row.preview)) item.preview = row.preview;
    if (Array.isArray(row.colors)) { const colors = row.colors.filter(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)).slice(0, 6); if (colors.length) item.colors = colors; }
    seen.add(row.sourceType); rows.push(item);
  }
  return rows.sort((a, b) => MATERIAL_CATEGORIES.indexOf(a.sourceType) - MATERIAL_CATEGORIES.indexOf(b.sourceType));
}
// What each chosen material takes over from a style: the style's own phrases about it give way.
const ATTRIBUTE_WORDS = {
  colors: /\b(palette|color(?:s|ed|ful)?|colour|monochrom|saturat|pastel|hue|chromatic)\w*/i,
  composition: /\b(composition|framing|close[- ]?up|full[- ]body|waist|centered|centred|symmetr|negative space)\w*/i,
  lighting: /\b(light(?:ing|s)?|backlit|rim[- ]?lit|illuminat|sunlit|shadow|glow)\w*/i,
  mood: /\b(mood|atmospher|melanchol|joyful|serene|peaceful|tension|suspense|emotional|nostalgi|quiet|playful|hush|wondrous)\w*/i,
  action: /\b(pose|sitting|seated|standing|walking|running|reaching|mid[- ]stride)\w*/i,
  camera: /\b(camera|viewpoint|perspective|lens|telephoto|wide[- ]angle|low[- ]angle|high[- ]angle|overhead|depth of field|bokeh)\w*/i,
  environment: /\b(background|setting|forest|woodland|beach|city|urban|room|interior|indoors|outdoors|landscape|mountain)\w*/i,
};
const words = part => part.trim().split(/\s+/).length;
// A style is one or two sentences: "A … style built on X, Y, and Z." and often "Influenced by: …". Each sentence is
// read as its opening (always kept, so the sentence still starts) and the listed phrases after it. Short pieces such as
// "clean, expressive" or "stylized, appealing proportions" are coordinate adjectives, not phrases of their own, and stay
// joined. A phrase that names what a chosen material decides is left out, and the list is closed again with "and".
export function refineStyleText(text, categories = []) {
  const tests = categories.map(key => ATTRIBUTE_WORDS[key]).filter(Boolean);
  if (!tests.length) return text;
  const sentences = String(text || '').trim().split(/(?<=[.!?])\s+/).map(sentence => {
    const end = /[.!?]$/.test(sentence) ? sentence.slice(-1) : '', body = end ? sentence.slice(0, -1) : sentence;
    const head = body.match(/^[^:]*:\s*/)?.[0] || '', groups = [];
    let carry = '', andAt = -1;
    for (const [index, raw] of body.slice(head.length).split(/,\s+/).entries()) {
      const part = carry ? carry + ', ' + raw : raw; carry = '';
      // The list's last phrase ("and a charming craft that feels playful, dimensional, and paper-built") runs to the end,
      // except for a closing reference ("reminiscent of …", "inspired by …").
      if (andAt >= 0 && !/^(?:reminiscent of|inspired by|influenced by)\s/i.test(raw)) { groups[andAt] += ', ' + part; continue; }
      // "a bright, approachable simplicity", "rounded, endearing proportions": the short piece belongs to what follows.
      if (!index && words(part) <= 2 || words(raw) === 1 || /^(?:and\s+)?(?:a|an|the)\s+\S+$/i.test(raw)) { carry = part; continue; }
      // "stylized, appealing proportions": a short ending belongs to what came before.
      if (groups.length && words(raw) <= 2 && !/^and\s/i.test(raw)) { groups[groups.length - 1] += ', ' + part; continue; }
      if (groups.length && /^and\s/i.test(part)) andAt = groups.length;
      groups.push(part);
    }
    if (carry) { if (groups.length) groups[groups.length - 1] += ', ' + carry; else groups.push(carry); }
    const kept = groups.map((text, index) => ({ text, index })).filter(({ text, index }) => !index && !head || !tests.some(test => test.test(text)));
    if (!kept.length) return '';
    // The phrase that carried the list's "and" went: the last phrase still listed before it takes the "and".
    if (andAt > 0 && !kept.some(row => row.index === andAt)) {
      const before = kept.filter(row => row.index > 0 && row.index < andAt), last = before.at(-1);
      if (last && kept[0] !== last) { last.text = 'and ' + last.text; last.alone = before.length === 1 && kept[0].index === 0 && !head; }
    }
    return head + kept.map((row, at) => (at ? row.alone ? ' ' : ', ' : '') + row.text).join('') + end;
  }).filter(Boolean);
  // A repeated word left next to itself by a removed phrase ("soft, soft light") reads once.
  return sentences.join(' ').replace(/\b(\w+)(?:,?\s+\1\b)+/gi, '$1').replace(/\s+([,.;:])/g, '$1').replace(/[,;]\s*$/, '').trim();
}
// The sentence that is sent: what was written, then the style (without the
// clauses a chosen material replaces), then the other materials, one per line.
// Same rule as the Prompt page's immediate composition.
export function composeImagePrompt(prompt, materials) {
  const active = restoreImageMaterials(materials).filter(item => item.text.trim());
  if (!active.length) return prompt;
  const style = active.find(item => item.sourceType === 'styles'), rest = active.filter(item => item.sourceType !== 'styles');
  return [String(prompt || '').trim(), style ? refineStyleText(style.text, rest.map(item => item.sourceType)) : '', ...rest.map(item => item.text)].filter(Boolean).join('\n');
}
export function restoreImageMaterialRuns(value, ids) {
  const result = {};
  if (!value || typeof value !== 'object' || !Array.isArray(ids)) return result;
  for (const id of ids.slice(-256)) { const row = value[id]; if (row && typeof row === 'object' && typeof row.prompt === 'string') result[id] = { prompt: row.prompt.slice(0, 262144), materials: restoreImageMaterials(row.materials) }; }
  return result;
}

let catalogRequest = null;
export const loadMaterialCatalog = fetcher => loadCatalog(fetcher);
function loadCatalog(fetcher) {
  catalogRequest ||= (async () => {
    const response = await fetcher('/api/prompts/catalog'); if (!response.ok) throw new Error('catalog');
    const data = await response.json();
    return { ...MATERIAL_CATALOG, styles: Array.isArray(data.styles) ? data.styles : [], colors: Array.isArray(data.colors) ? data.colors : [] };
  })().catch(error => { catalogRequest = null; throw error; });
  return catalogRequest;
}
