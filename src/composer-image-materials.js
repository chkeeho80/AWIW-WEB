// Create › Image: prompt materials live in the composer itself. Eight quiet words
// under the sentence; a word opens its materials as prints on the stage, and a
// chosen print becomes a coloured word that is added to the sentence when the
// picture is made. The Prompt page keeps its own, fuller authoring.
import { t, getLocale } from '../shared/i18n.js';
import { MATERIAL_CATEGORIES, MATERIAL_CATALOG, materialIllustration } from './prompts-materials.js';
import './locales/composer-image-materials.js';
import { pageZoom } from './ui-geometry.js';

const tr = (key, values) => t('imageMaterials.' + key, values);
const TEXT_LIMIT = 6000;
const str = (value, limit) => typeof value === 'string' && !value.includes('\0') ? value.slice(0, limit) : '';
const builtIn = (category, id) => (MATERIAL_CATALOG[category] || []).find(item => item.id === id);
const itemText = (category, item) => (category === 'colors' ? item.strengths?.blend?.natural : item.natural || [item.text])?.filter(Boolean).join('\n') || '';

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

export function createImageMaterials({ fetcher, esc, getHost, getMaterials, setMaterials, isLocked = () => false, onOpen = () => {} }) {
  let catalog = null, open = '', group = '', query = '', failed = false, bound = new WeakSet(), hover = null, preview = null, fitTimer = 0;
  const ko = () => getLocale() === 'ko';
  const root = () => getHost()?.querySelector('[data-ci-materials]');
  const workspace = () => getHost()?.querySelector('.ci-workspace');
  const wide = () => document.documentElement.dataset.uiViewport === 'wide';
  const chosen = category => getMaterials().find(item => item.sourceType === category);
  const find = (category, id) => (catalog?.[category] || MATERIAL_CATALOG[category] || []).find(item => item.id === id);
  const displayName = (category, id, fallback = '') => { const item = find(category, id); return (ko() && item?.nameKo) || item?.name || fallback || id; };
  const material = (category, item) => ({ sourceType: category, sourceId: item.id, name: item.name, text: itemText(category, item), ...(item.preview ? { preview: item.preview } : {}), ...(Array.isArray(item.colors) ? { colors: item.colors } : {}) });
  const commit = next => { setMaterials(restoreImageMaterials(next)); paintLine(); paintStage(); };
  const set = (category, item) => commit([...getMaterials().filter(row => row.sourceType !== category), ...(item ? [material(category, item)] : [])]);

  function view() {
    return `<div class="cim" data-cim><div class="cim-shelf" data-cim-shelf hidden><div class="cim-head"><h2 data-cim-title></h2><div class="cim-groups" data-cim-groups role="group"></div><input class="cim-find" data-cim-find type="search" autocomplete="off" spellcheck="false" placeholder="${esc(tr('find'))}" aria-label="${esc(tr('find'))}"></div><div class="cim-row" data-cim-row></div></div><p class="cim-voice" data-cim-voice aria-live="polite"></p><div class="cim-line" data-cim-line role="group" aria-label="${esc(tr('label'))}"></div></div>`;
  }
  function paintLine() {
    const line = root()?.querySelector('[data-cim-line]'); if (!line) return;
    const locked = isLocked(), count = getMaterials().length;
    line.innerHTML = MATERIAL_CATEGORIES.map(category => {
      const value = chosen(category), name = value ? displayName(category, value.sourceId, value.name) : '';
      return `<span class="cim-slot" data-cim-category="${category}"${value ? ' data-cim-chosen' : ''}><button type="button" data-cim-open="${category}" aria-expanded="${open === category}" ${locked ? 'disabled' : ''}><span>${esc(tr(category))}</span>${value ? `<b>${esc(name)}</b>` : ''}</button>${value ? `<button type="button" class="cim-x" data-cim-remove="${category}" aria-label="${esc(tr('remove', { name }))}" title="${esc(tr('remove', { name }))}" ${locked ? 'disabled' : ''}>×</button>` : ''}</span>`;
    }).join('') + `<span class="cim-tail">${count ? `<button type="button" class="cim-quiet" data-cim-clear ${locked ? 'disabled' : ''}>${esc(tr('clear'))}</button>` : ''}<button type="button" class="cim-quiet cim-mix" data-cim-mix title="${esc(tr('mixHelp'))}" ${locked ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.5c2.5 0 4 1.4 5.5 5s3 5 5.5 5H21M3 17h3.5c1.3 0 2.3-.4 3.2-1.2M21 7h-3.5c-1.3 0-2.3.4-3.2 1.2M18 4l3 3-3 3M18 14l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(tr('mix'))}</button></span>`;
    root().dataset.cimCount = String(count);
  }
  // What is in hand tints the empty sheet: the style's picture and the colour's light.
  function paintStage() {
    const node = workspace(); if (!node) return;
    const style = chosen('styles'), colors = chosen('colors')?.colors || find('colors', chosen('colors')?.sourceId)?.colors, picture = style?.preview || find('styles', style?.sourceId)?.preview;
    if (picture) { node.dataset.cimStyle = 'true'; node.style.setProperty('--cim-style', `url("${picture}")`); } else { delete node.dataset.cimStyle; node.style.removeProperty('--cim-style'); }
    if (colors?.length) { node.dataset.cimColor = 'true'; [0, 1, 2].forEach(index => node.style.setProperty('--cim-c' + (index + 1), colors[index % colors.length])); } else delete node.dataset.cimColor;
  }
  const picture = (category, item) => item.preview ? `<img loading="lazy" decoding="async" src="${esc(item.preview)}" alt="">` : Array.isArray(item.colors) ? `<span class="cim-bands">${item.colors.map(color => `<i style="background:${esc(color)}"></i>`).join('')}</span>` : (MATERIAL_CATALOG[category] && materialIllustration(item)) || `<span class="cim-word"><b>${esc(displayName(category, item.id, item.name))}</b><i>${esc(itemText(category, item))}</i></span>`;
  function say(category, item, prefix = '＋') {
    const voice = root()?.querySelector('[data-cim-voice]'); if (!voice) return;
    if (!item) { voice.classList.remove('is-on'); return; }
    voice.dataset.cimCategory = category;
    voice.innerHTML = `<b>${prefix} ${esc(item.label)}</b>${esc(item.text.replace(/\s*\n\s*/g, ' '))}`;
    voice.classList.add('is-on');
  }
  function showPreview(category, item) {
    if (!wide()) return; const main = getHost()?.querySelector('.ci-v2-main'); if (!main) return;
    if (!preview?.isConnected) { preview = document.createElement('div'); preview.className = 'cim-preview'; preview.setAttribute('aria-hidden', 'true'); main.append(preview); }
    if (!item) { preview.classList.remove('is-on'); delete workspace().dataset.cimPreview; return; }
    preview.dataset.cimCategory = category; preview.innerHTML = picture(category, item); preview.classList.add('is-on'); workspace().dataset.cimPreview = 'true';
  }
  function list() {
    const items = catalog?.[open] || [], needle = query.trim().toLowerCase();
    return items.filter(item => (!group || item.group === group) && (!needle || `${item.name} ${item.nameKo || ''} ${item.group || ''}`.toLowerCase().includes(needle)));
  }
  function paintShelf() {
    const node = root(), shelf = node?.querySelector('[data-cim-shelf]'); if (!shelf) return;
    shelf.hidden = !open; node.dataset.cimOpen = open; const space = workspace();
    if (space) { if (open) space.dataset.cimOpen = open; else { delete space.dataset.cimOpen; showPreview('', null); } }
    for (const button of node.querySelectorAll('[data-cim-open]')) button.setAttribute('aria-expanded', String(button.dataset.cimOpen === open));
    if (!open) { say('', null); fit(); return; }
    shelf.dataset.cimCategory = open; shelf.querySelector('[data-cim-title]').textContent = tr(open);
    const groups = open === 'styles' && catalog ? [...new Set(catalog.styles.map(item => item.group).filter(Boolean))] : [];
    shelf.querySelector('[data-cim-groups]').innerHTML = groups.length ? [['', tr('all')], ...groups.map(name => [name, name.replace(/ Style$/, '')])].map(([value, label]) => `<button type="button" data-cim-group="${esc(value)}" aria-pressed="${group === value}">${esc(label)}</button>`).join('') : `<span>${esc(tr('one'))}</span>`;
    const row = shelf.querySelector('[data-cim-row]');
    if (!catalog) { row.innerHTML = `<p class="cim-note">${esc(tr(failed ? 'failed' : 'loading'))}${failed ? ` <button type="button" class="cim-quiet" data-cim-retry>${esc(tr('retry'))}</button>` : ''}</p>`; fit(); return; }
    paintRows(row);
    const active = row.querySelector('[aria-pressed=true]'); if (active) row.scrollLeft = Math.max(0, active.offsetLeft - row.clientWidth / 2 + active.offsetWidth / 2);
    fit();
  }
  // The stage steps back while the shelf is open, so nothing lies under the prints.
  function fit() {
    const space = workspace(); if (!space) return; clearTimeout(fitTimer);
    const apply = () => {
      const width = space.querySelector('.ci-v2-main')?.clientWidth; if (width) space.style.setProperty('--cim-span', width + 'px');
      const column = space.querySelector('[data-ci-column=result]'), stage = space.querySelector('.ci-stage'), shelf = root()?.querySelector('[data-cim-shelf]'), main = space.querySelector('.ci-v2-main');
      if (!open || !wide() || !column || !stage || !shelf || !main) { space.style.removeProperty('--cim-fit'); space.style.removeProperty('--cim-room'); return; }
      const box = column.getBoundingClientRect(), top = box.top, rect = stage.getBoundingClientRect(), current = stage.offsetHeight ? rect.height / stage.offsetHeight || 1 : 1, bottom = top + (rect.bottom - top) / current, limit = shelf.getBoundingClientRect().top - 22, zoom = pageZoom();
      // Only the stage steps back; it shrinks toward the top of its column so the list of other works beside it stays put.
      space.style.setProperty('--cim-top', Math.round((rect.top - top) / current) + 'px');
      space.style.setProperty('--cim-fit', Math.max(.28, Math.min(1, (limit - top) / zoom / Math.max(1, bottom - top))).toFixed(3));
      space.style.setProperty('--cim-room', Math.max(120, Math.round((limit - main.getBoundingClientRect().top) / zoom - 24)) + 'px');
    };
    apply(); fitTimer = setTimeout(apply, 60);
  }
  async function ensureCatalog() {
    if (catalog) return catalog; failed = false;
    try { catalog = await loadCatalog(fetcher); } catch { failed = true; }
    return catalog;
  }
  async function openShelf(category) {
    if (isLocked()) return;
    if (open === category) return close();
    onOpen();
    open = category; group = ''; query = ''; hover = null; say('', null); showPreview('', null); const input = root()?.querySelector('[data-cim-find]'); if (input) input.value = '';
    paintShelf();
    if (!catalog) { await ensureCatalog(); if (open === category) { paintShelf(); paintLine(); paintStage(); } }
  }
  function close({ focus = false } = {}) {
    if (!open) return; const category = open; open = ''; hover = null; paintShelf();
    if (focus) root()?.querySelector(`[data-cim-open="${category}"]`)?.focus();
  }
  function fly(from, category) {
    const target = root()?.querySelector(`[data-cim-category="${category}"] b`), source = from?.querySelector('.cim-pic');
    if (!target || !source || typeof source.animate !== 'function' || matchMedia('(prefers-reduced-motion:reduce)').matches && document.documentElement.dataset.motion !== 'full') return;
    const z = pageZoom(), a0 = source.getBoundingClientRect(), b0 = target.getBoundingClientRect(), ghost = source.cloneNode(true);
    // The ghost is placed in the page's own pixels; boxes come back multiplied by the page zoom on large screens.
    const a = { left: a0.left / z, top: a0.top / z, width: a0.width / z, height: a0.height / z }, b = { left: b0.left / z, top: b0.top / z, width: b0.width / z, height: b0.height / z };
    ghost.classList.add('cim-fly'); Object.assign(ghost.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' }); document.body.append(ghost);
    ghost.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + b.height / 2 - a.top - a.height / 2}px) scale(.12)`, opacity: .2 }], { duration: 460, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished.finally(() => ghost.remove());
  }
  function pick(button) {
    const category = open, item = find(category, button.dataset.cimPick); if (!item) return;
    if (chosen(category)?.sourceId === item.id) { set(category, null); close({ focus: true }); return; }
    set(category, item); fly(button, category); close({ focus: true });
  }
  async function mix() {
    if (isLocked() || !(await ensureCatalog())) { if (failed) { open = open || 'styles'; paintShelf(); } return; }
    commit(MATERIAL_CATEGORIES.map(category => { const items = catalog[category] || []; return items.length ? material(category, items[Math.floor(Math.random() * items.length)]) : null; }).filter(Boolean));
    if (open) paintShelf();
  }
  function point(target) {
    const print = target.closest?.('[data-cim-pick]'), slot = target.closest?.('[data-cim-chosen]');
    const key = print ? 'p:' + print.dataset.cimPick : slot ? 's:' + slot.dataset.cimCategory : ''; if (key === hover) return; hover = key;
    if (print && open) { const item = find(open, print.dataset.cimPick); if (item) { say(open, { label: displayName(open, item.id, item.name), text: itemText(open, item) }); showPreview(open, item); } return; }
    showPreview('', null);
    if (slot && !open) { const value = chosen(slot.dataset.cimCategory); if (value) say(value.sourceType, { label: displayName(value.sourceType, value.sourceId, value.name), text: value.text }); return; }
    say('', null);
  }
  function bind(node) {
    if (bound.has(node)) return; bound.add(node);
    node.addEventListener('click', event => {
      const target = event.target.closest('button'); if (!target || !node.contains(target)) return;
      if (target.dataset.cimOpen) return void openShelf(target.dataset.cimOpen);
      if (target.dataset.cimRemove) { set(target.dataset.cimRemove, null); hover = null; say('', null); if (open) paintShelf(); return; }
      if (target.dataset.cimPick) return pick(target);
      if (target.hasAttribute('data-cim-group')) { group = target.dataset.cimGroup; paintShelf(); return; }
      if (target.hasAttribute('data-cim-clear')) { commit([]); if (open) paintShelf(); return; }
      if (target.hasAttribute('data-cim-mix')) return void mix();
      if (target.hasAttribute('data-cim-retry')) { const category = open; open = ''; return void openShelf(category); }
    });
    node.addEventListener('input', event => { if (event.target.matches('[data-cim-find]')) { query = event.target.value; paintRows(node.querySelector('[data-cim-row]')); } });
    node.addEventListener('pointerover', event => point(event.target));
    node.addEventListener('pointerleave', () => { hover = null; say('', null); showPreview('', null); });
    node.addEventListener('focusin', event => point(event.target));
    node.addEventListener('keydown', event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close({ focus: true }); } });
    node.querySelector('[data-cim-row]').addEventListener('wheel', event => { const row = event.currentTarget; if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && row.scrollWidth > row.clientWidth) { row.scrollLeft += event.deltaY; event.preventDefault(); } }, { passive: false });
    const resized = () => { if (open) fit(); };
    const outside = event => { if (!node.isConnected) { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', resized); return; } if (open && !node.contains(event.target)) close(); };
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', resized);
  }
  function paintRows(row) {
    // Typing keeps the field; only the prints change.
    const rows = list(), current = chosen(open)?.sourceId;
    row.innerHTML = rows.length ? rows.map((item, index) => { const name = displayName(open, item.id, item.name); return `<button type="button" class="cim-print" data-cim-pick="${esc(item.id)}" aria-pressed="${item.id === current}" style="--i:${Math.min(index, 16)};--r:${(((index * 37) % 5) - 2) * .7}deg"><span class="cim-pic">${picture(open, item)}</span><em>${esc(name)}</em></button>`; }).join('') : `<p class="cim-note">${esc(tr('none'))}</p>`;
    row.scrollLeft = 0;
  }
  function paint() {
    const node = root(); if (!node) return;
    if (!node.querySelector('[data-cim]')) { node.innerHTML = view(); open = ''; }
    bind(node); if (isLocked() && open) open = '';
    paintLine(); paintShelf(); paintStage();
    // Entries written without their text (by an AI) are completed from the catalogue.
    if (getMaterials().some(item => !item.text) && !failed) void resolve().then(changed => { if (changed) { paintLine(); paintStage(); } });
  }
  async function resolve() {
    const current = getMaterials(); if (!current.some(item => !item.text || !item.name)) return false;
    if (!(await ensureCatalog())) return false;
    const next = current.map(row => { if (row.text && row.name) return row; const item = find(row.sourceType, row.sourceId); return item ? { ...material(row.sourceType, item), ...(row.text ? { text: row.text } : {}) } : null; }).filter(Boolean);
    setMaterials(restoreImageMaterials(next)); return true;
  }
  return { view, paint, close, resolve, isOpen: () => Boolean(open) };
}
