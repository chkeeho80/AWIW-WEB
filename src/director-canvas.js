// Director canvas: one endless board where a text, a picture and a video are
// cards. A card is put anywhere, moved freely and wired into another card
// ("this goes into that"). A picture or video card makes itself from its own
// words and from what is wired into it; making again never replaces what was
// made — the new one appears beside it.
import { t } from './i18n.js';
import { createDirectorRecall } from './reminique-director.js';
import './locales/director-canvas.js';
import { CANVAS_RECIPES, CANVAS_RECIPE_SETS, canvasRecipe, firstBlank } from './canvas-recipes.js';
import { getLocale } from './i18n.js';
import { newComposerEnvironment } from './composer-execution-environment.js';
import { readUiScale } from './ui-geometry.js';
import { createSoundPanel } from './director-canvas-sound.js';
import { createFilmView } from './director-canvas-film.js';
import { createTrimPanel } from './director-canvas-trim.js';
import { createComposerLoraPicker } from './composer-lora-picker.js';
import { escapeHtml as fallbackEscape } from './html-escape.js';
import { appRequest } from './app-request.js';

const tr = (key, values) => t('directorCanvas.' + key, values);
const uid = () => globalThis.crypto.randomUUID();
const opaque = value => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const RATIOS = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:3': [4, 3], '3:4': [3, 4], '2:3': [2, 3], '3:2': [3, 2] };
const WIDTH = { text: 300, image: 360, video: 360, audio: 300, character: 240 }, HEAD = 26, GAP = 28;

// The add window's two ways in: tell the canvas AI, or make a card yourself from a recipe (src/canvas-recipes.js). Each
// recipe's mark is drawn as the picture will be cut: the dashed line is the frame.
const RECIPE_GLYPH = {
  face: '<ellipse cx="22" cy="20" rx="8.5" ry="10.5"/><path d="M13.5 18c1-6 4.5-9 8.5-9s7.5 3 8.5 9"/><path d="M15 34c2-3 4.5-4 7-4s5 1 7 4"/><rect class="dc-crop" x="9" y="5" width="26" height="31" rx="3"/>',
  upper: '<circle cx="22" cy="11" r="5.5"/><path d="M11 40V27c0-6 5-9 11-9s11 3 11 9v13"/><path d="M16 26v14M28 26v14"/><rect class="dc-crop" x="7" y="3" width="30" height="38" rx="3"/>',
  outfit: '<path d="M22 7a3 3 0 1 1 3 3l-3 2"/><path d="M22 12L8 20h28z"/><path d="M13 20l-3 6 5 2v12h14V28l5-2-3-6"/><rect class="dc-crop" x="5" y="4" width="34" height="38" rx="3"/>',
  place: '<path d="M4 34h36M12 34L17 14h10l5 20"/><path d="M17 14L12 8M27 14l5-6"/><rect x="19" y="20" width="6" height="8" rx="1"/><rect class="dc-crop" x="3" y="8" width="38" height="28" rx="3"/>',
  prop: '<path d="M22 9l12 6v14l-12 6-12-6V15z"/><path d="M10 15l12 6 12-6M22 21v14"/><rect class="dc-crop" x="6" y="6" width="32" height="32" rx="3"/>',
  free: '<rect x="8" y="10" width="28" height="24" rx="4" stroke-dasharray="3 3"/><path d="M22 17v10M17 22h10"/><rect class="dc-crop" x="5" y="7" width="34" height="30" rx="3"/>',
};
const recipeGlyph = id => `<svg class="dc-qm-glyph" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">${RECIPE_GLYPH[id] || RECIPE_GLYPH.free}</svg>`;
const SET_GLYPH = '<svg class="dc-qm-setmap" viewBox="0 0 420 70" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="M70 35 C160 35 250 35 352 35"/><path d="M193 17.5 C260 17.5 290 35 348 35"/><path d="M193 52.5 C260 52.5 290 35 348 35"/><path d="M73 35 C115 35 120 17.5 159 17.5"/><path d="M73 35 C115 35 120 52.5 159 52.5"/><circle cx="56" cy="35" r="17"/><circle cx="176" cy="17.5" r="17"/><circle cx="176" cy="52.5" r="17"/><circle class="is-video" cx="368" cy="35" r="20"/>{labels}</svg>';
const ADD_MODE_KEY = 'awiw.canvas.addMode';
// What may be wired into what: a text or character takes nothing in; a sound takes words; a picture takes words, pictures and people; a video takes everything.
const TAKES = { text: [], character: ['image'], audio: ['text'], image: ['text', 'image', 'video', 'character'], video: ['text', 'image', 'video', 'audio', 'character'] };
// The picture models a new character's faces can come from (backend CANVAS_CAST_MODELS), by the names people know them by.
// The seven reference views a character card shows under its picture, in this order.
const REF_VIEWS = ['portrait', 'front', 'back', 'fullbody', 'fullbodyBack', 'smile', 'talking', 'seated', 'hands', 'profileLeft', 'profileRight'];
const CAST_MODELS = { 'z-image-turbo': 'Z-Image', 'moss-image-sft': 'MOSS', 'flux3-image-klein': 'FLUX.3 Klein' };
const ICON = {
  cut: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4.3" cy="11.7" r="1.9"/><circle cx="11.7" cy="11.7" r="1.9"/><path d="M5.6 10.3L12 2.5M10.4 10.3L4 2.5"/></svg>',
  text: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h7" /></svg>',
  image: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><circle cx="6" cy="6.3" r="1.2"/><path d="M2.5 11.5l3.2-3 2.6 2.4 2-1.8 3.2 2.9"/></svg>',
  video: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6.8 5.8v4.4L10.4 8z"/></svg>',
  audio: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6.5v3M5.2 4v8M8 2.5v11M10.8 5v6M13.5 6.8v2.4"/></svg>',
  character: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="5.4" r="2.6"/><path d="M2.8 13.5c.6-2.7 2.7-4.1 5.2-4.1s4.6 1.4 5.2 4.1"/></svg>',
  library: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="4.6" height="4.6" rx="1"/><rect x="8.9" y="2.5" width="4.6" height="4.6" rx="1"/><rect x="2.5" y="8.9" width="4.6" height="4.6" rx="1"/><rect x="8.9" y="8.9" width="4.6" height="4.6" rx="1"/></svg>',
  upload: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10.5V2.8M5 5.6l3-3 3 3M2.8 10.5v2.2h10.4v-2.2"/></svg>',
  copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M10.5 3.2H4a1.3 1.3 0 0 0-1.3 1.3V11"/></svg>',
  group: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5V3.3a.8.8 0 0 1 .8-.8H5M11 2.5h1.7a.8.8 0 0 1 .8.8V5M13.5 11v1.7a.8.8 0 0 1-.8.8H11M5 13.5H3.3a.8.8 0 0 1-.8-.8V11"/><rect x="5.5" y="5.5" width="5" height="5" rx="1"/></svg>',
  down: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.8v7.7M5 7.7l3 3 3-3M2.8 13.2h10.4"/></svg>',
  trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.2 4.5V3h3.6v1.5M4.3 4.5l.6 8.5h6.2l.6-8.5"/></svg>',
  ai: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2l1.3 3.5 3.5 1.3-3.5 1.3L8 11.8 6.7 8.3 3.2 7l3.5-1.3zM12.6 10.6l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z"/></svg>',
  run: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.2M3.8 7.2 8 3l4.2 4.2"/></svg>',
  stop: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5"/></svg>',
};
const DEPTHS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function createDirectorCanvas({ escapeHtml = fallbackEscape, toast = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 1500 } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml;
  let host = null, controller = null, events = null, timer = null, saveTimer = null, saving = null, epoch = 0;
  const s = { takeStrips: new Set(), unusedHidden: false, unusedFor: '', boards: [], board: null, environments: [], recipes: [], videoModels: [], loading: true, error: '', dirty: false, view: { x: 80, y: 80, k: 1 }, picked: new Set(), wire: '', menu: null, drag: null, editing: '', boardsOpen: false, history: [], voices: [], picker: null, ai: null, asks: { items: [], running: [] }, saveError: '' };
  const els = new Map(), geom = new Map(); let barKey = '', toolKey = '', topKey = '';
  let tidyArmed = '', tidyTimer = null; const armTidy = key => { tidyArmed = key; clearTimeout(tidyTimer); tidyTimer = setTimeout(() => { tidyArmed = ''; paint(); }, 8000); paint(); };
  let redoArmed = '', redoTimer = null;
  // AI, asked right where it is needed: a small box at the picked cards, or at an empty spot. The AI answers with what to
  // put on the canvas and the canvas does it, so what it does arrives like any change made elsewhere. The box shows what
  // was asked at these cards and what came of it; which AI, which model and how deeply it thinks are chosen in the box.
  const ai = { providers: null, defaults: {}, choice: {}, sig: '', key: '', formKey: '', laying: '', beat: 0 };
  // Which AI is offered first: Claude (Opus) wrote the best drama scripts when the four were tried on one scene, Gemini a close
  // second and fastest, then Codex; Grok took over ten minutes for a long request. What the person chose themselves wins.
  const AI_ORDER = ['claude', 'gemini', 'codex', 'grok'], AI_RECOMMENDED = { provider: 'claude', models: { claude: 'opus' } };
  try { const kept = JSON.parse(storage?.getItem('awiw.director.canvas.ai.v2') || '{}'); if (kept && typeof kept === 'object') ai.choice = kept; } catch {}
  const aiName = id => ({ claude: 'Claude', codex: 'Codex', grok: 'Grok', gemini: 'Gemini' })[id] || id;
  const aiProvider = () => ai.providers?.find(row => row.id === ai.choice.provider) || ai.providers?.find(row => row.id === AI_RECOMMENDED.provider) || ai.providers?.[0] || null;
  const aiModel = provider => { const pick = id => provider?.models.find(row => row.id === id); return pick(ai.choice.models?.[provider?.id]) || pick(AI_RECOMMENDED.models[provider?.id]) || pick(ai.defaults.models?.[provider?.id]) || provider?.models.find(row => row.isDefault) || provider?.models[0] || null; };
  const aiDepth = (provider, model) => { const list = model?.reasoningEfforts || [], pick = id => list.find(row => row.id === id); return pick(ai.choice.reasoning?.[provider?.id]) || pick(ai.defaults.reasoning?.[provider?.id]) || pick(model?.defaultReasoningEffort) || pick('medium') || list[0] || null; };
  async function loadAis() { if (ai.providers) return;
    try { const data = await request('/api/synavique/config');
      ai.providers = (data.providers || []).filter(row => row && ['claude', 'codex', 'grok', 'gemini'].includes(row.id) && row.status === 'ready' && Array.isArray(row.models)).map(row => ({ id: row.id, models: row.models.filter(model => model && typeof model.id === 'string')
        .map(model => ({ id: model.id, name: model.name || model.id, isDefault: model.isDefault === true, defaultReasoningEffort: model.defaultReasoningEffort || '', reasoningEfforts: (model.reasoningEfforts || []).filter(item => item && typeof item.id === 'string').map(item => ({ id: item.id, name: item.name || item.id })) })) })).filter(row => row.models.length).sort((one, other) => AI_ORDER.indexOf(one.id) - AI_ORDER.indexOf(other.id));
      ai.defaults = data.defaults || {}; } catch (error) { if (error?.name === 'AbortError') return; ai.providers = []; }
    ai.formKey = ''; paintAi(); placeAi(); }
  const related = (box, item) => { const mine = new Set(box.cardIds); return box.cardIds.length ? [...item.cardIds, ...(item.added || []), ...(item.made || [])].some(id => mine.has(id)) : !item.cardIds.length; };
  async function loadAsks() { const id = s.board.id, data = await request(base() + '/asks'); if (!host || s.board?.id !== id) return; s.asks = { items: data.items || [], running: data.running || [], known: true }; ai.key = ''; paintFilm(); paintAi(); paintAsking(); placeAi();
    // What a preset laid out is brought into view once it is all there.
    // What a preset laid out is brought into view as soon as it is on the canvas — the request itself may go on watching what it has made.
    if (ai.laying && !s.asks.running.some(item => item.id === ai.laying && ['thinking', 'checking'].includes(item.status))) { ai.laying = ''; if (!s.dirty && !saving) await reloadBoard().catch(() => {}); fit(); } }
  // (A preset is a way of working the AI is handed with the first request made in this box.)
  const PRESETS = { shorts: { name: 'presetShorts', menu: 'presetShortsMenu', note: 'presetShortsNote', ask: 'aiAskShorts', length: true, lengths: [[30, 'shortsLength30'], [45, 'shortsLength45'], [60, 'shortsLength60']], seconds: 45, ratio: '9:16', icon: 'video' }, drama: { name: 'presetDrama', menu: 'presetDramaMenu', note: 'presetDramaNote', ask: 'aiAskDrama', length: true, lengths: [[30, 'shortsLength30'], [60, 'shortsLength60'], [90, 'dramaLength90']], seconds: 60, ratio: '9:16', icon: 'video' } };
  const song = node => node?.kind === 'audio' && node.mode === 'music';
  function openAi(cardIds, at = null, preset = '') { s.ai = { cardIds: cardIds.filter(byId), at, text: '', preset, options: { seconds: PRESETS[preset]?.seconds || 60, ratio: PRESETS[preset]?.ratio || '16:9' } }; s.menu = null; s.boardsOpen = false; ai.key = ai.formKey = ''; topKey = ''; paint(); void loadAis(); host.querySelector('[data-dc-ai-text]')?.focus(); }
  function closeAi() { s.ai = null; topKey = ''; paintAi(); paintTop(); paintStart(); }
  function chooseAi(target) { const provider = aiProvider(), what = target.dataset.dcAiChoice; if (what === 'provider') ai.choice.provider = target.value; else if (provider) (ai.choice[what === 'model' ? 'models' : 'reasoning'] ||= {})[provider.id] = target.value;
    try { storage?.setItem('awiw.director.canvas.ai.v2', JSON.stringify(ai.choice)); } catch {} paintAi(); placeAi(); }
  function aiTurn(item) {
    // The app's own record of the request, under the AI's words: what was made and how it stands, and what was not taken.
    const record = row => { const rec = row?.record; if (!rec || (!rec.cards?.length && !rec.notDone?.length)) return '';
      // How each card stands now, not when the request ended (it ended while the card was still waiting to be made).
      rec.cards = (rec.cards || []).map(card => { const node = byId(card.id), now = node && result(node); return now ? { ...card, state: now.earlier ? 'earlier' : now.status || card.state, ...(now.check && now.check.ok === false ? { off: now.check.note || card.off } : {}) } : card; });
      const mark = card => card.state === 'done' ? (card.off ? '⚠' : '✓') : card.state === 'failed' ? '✕' : card.state === 'earlier' ? '↧' : '…';
      const lines = [...(rec.cards || []).map(card => `<li class="is-${esc(card.state)}${card.off ? ' is-off' : ''}">${mark(card)} ${esc(card.title)} · ${esc(tr('recordState_' + (['done', 'failed', 'earlier', 'queued', 'running'].includes(card.state) ? card.state : 'none')))}${card.off ? ` — ${esc(card.off)}` : ''}${card.againFor?.length ? ` — ${esc(tr('recordAgain', { from: card.againFor.join(', ') }))}` : ''}</li>`),
        ...(rec.notDone || []).map(miss => `<li class="is-notdone">⚠ ${esc(tr('recordNotDone', { title: miss.title, keys: miss.keys.join(', ') }))}</li>`)];
      return `<div class="dc-ai-record"><p>${esc(tr('recordLabel'))}</p><ul>${lines.join('')}</ul></div>`; };
    const by = [aiName(item.provider), item.model, item.took ? tr('aiTook', { seconds: item.took }) : ''].filter(Boolean).join(' · '), fresh = [...new Set([...(item.added || []), ...(item.made || [])])].filter(byId), busy = ['thinking', 'checking', 'making', 'looking'].includes(item.status), live = busy || item.status === 'waiting';
    const say = (text, cls = '') => text ? `<p class="dc-ai-say ${cls}">${esc(text)}</p>` : '';
    const kind = value => ['text', 'image', 'video', 'audio', 'character'].includes(value) ? tr(value) : value || '', want = row => tr(row.op === 'remove' ? 'aiWantRemove' : row.op === 'unwire' ? 'aiWantUnwire' : 'aiWantSet', { title: kind(row.title), from: kind(row.from), to: kind(row.to) });
    // What the AI found when it looked: the plan it corrected before laying it out, and each card it was shown.
    const found = ((item.fixed || []).length ? `<div class="dc-ai-found"><p>${esc(tr('aiFixed'))}</p><ul>${item.fixed.map(row => `<li>${esc(row)}</li>`).join('')}</ul></div>` : '')
      + ((item.checks || []).length ? `<div class="dc-ai-found"><p>${esc(tr('aiChecked', { count: item.checks.length, off: item.checks.filter(row => !row.ok).length }))}</p><ul>${item.checks.filter(row => !row.ok).map(row => `<li class="is-off">${esc((row.title || '—') + (row.note ? ' — ' + row.note : ''))}</li>`).join('')}</ul></div>` : '');
    const doing = item.status === 'checking' ? tr('aiChecking') : item.status === 'making' ? tr('aiMaking', { count: (item.watching || []).length || 1 }) : item.status === 'looking' ? tr('aiWatching') : tr('aiThinking');
    const body = busy ? say(item.say) + found + layEta(item) + `<p class="dc-ai-wait"><span class="dc-spin"></span><span>${esc(doing)} · <span data-dc-ai-clock="${esc(item.at)}">0:00</span></span>${button('ai-stop', tr('aiStop'), { value: item.id })}</p>`
      : item.status === 'waiting' ? say(item.say) + `<div class="dc-ai-ask"><p>${esc(tr('aiWants'))}</p><ul>${(item.wants || []).map(row => `<li>${esc(want(row))}</li>`).join('')}</ul><p class="dc-ai-row">${button('ai-go', tr('aiGo'), { value: item.id, cls: 'is-primary' })}${button('ai-stop', tr('aiNo'), { value: item.id })}</p></div>`
      : say(item.say) + record(item) + found + (item.status === 'failed' ? say(item.error || tr('aiFailed'), 'is-bad') : item.status === 'stopped' ? say(tr('aiStopped'), 'is-soft') : say(item.error, 'is-bad')) + (item.skipped ? say(tr('aiSkipped', { count: item.skipped }) + (Array.isArray(item.why) && item.why.length ? ' ' + item.why.slice(0, 6).map(row => tr('aiWhy_' + (row.code || 'unknown'), { op: ['add', 'group', 'set', 'remove', 'wire', 'unwire', 'take', 'aside', 'line'].includes(row.op) ? tr('aiWhyOp_' + row.op) : row.op || '', what: row.what ? `'${row.what}'` : '' }).trim()).join(' · ') : ''), 'is-soft') : '') + (item.looked ? say(tr(item.found ? 'aiLooked' : 'aiLookedNone', { count: item.found, words: (item.searched || []).map(word => `“${word}”`).join(', ') }), 'is-soft') : '')
        + ((item.offer || []).length ? `<div class="dc-ai-offer">${item.offer.map(row => `<button type="button" class="dc-ai-pick" data-dc-action="ai-use" data-value="${esc(item.id + '|' + row.assetId)}" title="${esc(row.name || '')}">${row.kind === 'audio' ? `<span class="dc-ai-sound">${ICON.audio}<span>${esc(row.name || tr('audio'))}</span></span>` : `<img src="${esc(asset(row.assetId, 'thumbnail'))}" alt="${esc(row.name || '')}" loading="lazy">`}<span class="dc-ai-use">${esc(tr('aiUse'))}</span></button>`).join('')}</div>` : '')
        + `<p class="dc-ai-row">${fresh.length ? button('ai-show', tr('aiShow', { count: fresh.length }), { value: item.id }) : ''}${(item.changed || []).some(row => byId(row.id)) ? button('ai-restore', tr('aiRestore'), { value: item.id }) : ''}${item.status !== 'done' ? button('ai-again', tr('aiAgain'), { value: item.id }) : ''}<span class="dc-ai-by">${esc(by)}</span></p>`;
    const rest = !live ? paused() : null, more = rest && rest.item.id === item.id ? continueRow(item, rest.kind) : '';
    return `<div class="dc-ai-turn${live ? ' is-live' : ''}"><p class="dc-ai-me">${esc(item.text)}</p>${body}${more}</div>`;
  }

  const request = async (path, body, headers) => {
    return appRequest(path, { body, headers: body === undefined ? undefined : headers, signal: controller?.signal, fetcher, fallback: tr('error') });
  };
  const base = () => '/api/canvas/boards/' + encodeURIComponent(s.board.id);
  // Which pictures here are a character's saved place (looked up once per board): picture → whose place, which.
  const report = error => { if (error?.name === 'AbortError') return; toast(error?.message || tr('error'), { kind: 'error' }); };
  const byId = id => s.board?.nodes.find(node => node.id === id);
  const preferences = createDirectorRecall({
    request, checkpoint, touch, paint,
    board: () => s.board,
    selected: () => host && !filmView.on() && s.picked.size === 1 && !s.drag ? byId([...s.picked][0]) : null
  });
  const result = node => s.board?.results?.[node.id] || null;
  const made = node => result(node)?.status === 'done';
  const working = node => ['queued', 'running'].includes(result(node)?.status);
  // What a card shows: what it made, a file put into it, or something from the library.
  const asset = (id, part = 'file') => `/api/gallery/images/${encodeURIComponent(id)}/${part}`;
  const media = node => { const value = result(node), file = node.fileId && s.board.files?.[node.fileId];
    if (node.kind === 'character') return node.pictures?.[0] ? { kind: 'image', url: asset(node.pictures[0].assetId), thumb: asset(node.pictures[0].assetId, 'thumbnail'), key: node.pictures[0].assetId } : null;
    if (value?.status === 'done' && opaque(value.fileId)) return { kind: value.kind, url: `${base()}/files/${encodeURIComponent(value.fileId)}`, key: value.fileId };
    if (value?.status === 'done' && opaque(value.promptId)) return { kind: value.kind, url: `/api/comfy/environments/${encodeURIComponent(s.board.environmentId)}/output?promptId=${encodeURIComponent(value.promptId)}&index=${Number(value.index) || 0}`, key: value.promptId + ':' + value.index };
    if (file) return { kind: file.mime.startsWith('video/') ? 'video' : file.mime.startsWith('audio/') ? 'audio' : 'image', url: `${base()}/files/${encodeURIComponent(node.fileId)}`, key: node.fileId, size: file.size };
    return opaque(node.assetId) ? { kind: node.kind, url: asset(node.assetId), thumb: asset(node.assetId, 'thumbnail'), key: node.assetId } : null; };
  // A card that only holds something (a file, a library item, a character) is not made and has no making box.
  // Each character's angle set (their face every 15° from one side to the other): asked once per character, like the voice.
  const angleSets = new Map();
  function angleSetOf(characterId) { if (!characterId) return null; if (!angleSets.has(characterId)) { angleSets.set(characterId, null);
    appRequest('/api/canvas/angles/' + encodeURIComponent(characterId)).then(body => { const set = body?.data || body; if (set?.pictures?.length) { angleSets.set(characterId, set); paint(true); } }).catch(() => {}); }
    return angleSets.get(characterId); }
  const angleUrl = (characterId, set, file) => `/api/canvas/angles/${encodeURIComponent(characterId)}/${encodeURIComponent(file)}?v=${encodeURIComponent(set?.madeAt || '')}`;
  const angleName = row => row.target === 0 ? tr('faceFront0') : tr('faceAngleFrom', { a: Math.abs(row.target), side: tr(row.target < 0 ? 'faceLeft' : 'faceRight') });
  // Which characters have a voice of their own: asked once per character, and the cards are painted again when it is known.
  const voices = new Map();
  function ownVoice(characterId) { if (!characterId) return false; if (!voices.has(characterId)) { voices.set(characterId, false);
    fetch('/api/canvas/voices/' + encodeURIComponent(characterId), { method: 'HEAD' }).then(response => { if (response.ok) { voices.set(characterId, true); paint(); } }).catch(() => {}); }
    return voices.get(characterId); }
  const holds = node => node.kind === 'character' && !node.casting || Boolean(node.fileId || node.assetId) && !result(node);
  const inputs = node => s.board.wires.filter(wire => wire.to === node.id).map(wire => byId(wire.from)).filter(Boolean);
  // How many people move in the video wired into a motion card: Create › Motion's own look at a reference video, asked once for each
  // video, and its warning in its words ("Several people"): one person's movement is followed, and which one is not chosen.
  // (Looked at before the card is made, where the warning can still change what is wired in: a look runs on the engine.)
  const motionLooks = new Map(), motionSeveral = look => Number(look?.people) > 1 || (look?.badges || []).includes('group');
  function motionLook(node) { if (['done', 'running', 'queued'].includes(result(node)?.status)) return null; const video = inputs(node).filter(row => row.kind === 'video'), key = video.length === 1 ? media(video[0])?.key : ''; if (!key || media(video[0]).kind !== 'video') return null;
    if (!motionLooks.has(key)) { motionLooks.set(key, { loading: true });
      void request(base() + '/source', { nodeId: video[0].id }).then(found => request(`/api/comfy/environments/${encodeURIComponent(found.environmentId)}/motion/look-reference`, { referenceSourceId: found.sourceId }))
        .then(look => { motionLooks.set(key, look); for (const card of s.board?.nodes || []) { const el = card.mode === 'motion' && els.get(card.id); if (el) el.dataset.key = ''; } barKey = ''; paint(); }, () => motionLooks.set(key, { failed: true })); }
    return motionLooks.get(key); }
  // The characters a picture card takes from the picture it is made from (the same walk back as the app's: see canvasInheritedCast).
  const inheritedCast = (node, always) => { if (node.kind !== 'image' || node.inherit === false && !always) return []; const own = inputs(node); if (own.some(row => row.kind === 'character') || own.filter(row => row.kind === 'image').length !== 1) return [];
    const seen = new Set(), cast = new Map(); let open = own.filter(row => row.kind === 'image');
    for (let depth = 0; open.length && depth < 12 && !cast.size; depth += 1) { const next = []; for (const card of open) { if (seen.has(card.id)) continue; seen.add(card.id);
      for (const row of inputs(card)) { if (row.kind === 'character' && !row.casting && row.pictures?.length) cast.set(row.id, row); else if (row.kind === 'image') next.push(row); } } open = next; }
    return [...cast.values()]; };
  const titleOf = node => node.title || tr(node.kind);
  // An earlier take is named "<card> · 이전 N": its number is shown first, apart, so a long name cut short still says which take it is.
  // Made from a picture or video that was made again after it: it still shows the one that is gone (marked ↻ on the card).
  const outdated = node => { const own = result(node); if (own?.status !== 'done' || own.earlier || !['image', 'video'].includes(node.kind) || node.mode === 'join') return [];
    if (own.check?.by === 'person' || (s.board.preset?.id !== 'shorts' && s.board.groups.some(group => group.nodeIds?.includes(node.id) && group.approved && !group.approved.changed))) return [];
    const when = row => Math.max(Date.parse(row?.at || '') || 0, Date.parse(row?.placedAt || '') || 0), mine = when(own);
    return s.board.wires.filter(wire => wire.to === node.id).map(wire => byId(wire.from)).filter(from => from && ['image', 'video'].includes(from.kind) && result(from)?.status === 'done' && !result(from).earlier && when(result(from)) > mine); };
  const takeName = node => { const found = /^(.*) · (이전|earlier) (\d+)$/.exec(node.title || ''); return found && result(node)?.earlier ? { base: found[1], no: `${found[2]} ${found[3]}` } : null; };
  // The earlier takes of a card are shown IN the card, not as cards of their own on the canvas: a row of small pictures under
  // what it shows, folded to one line until opened. (Laid out as cards, the takes of one cut ran nine cards down the canvas and
  // the places of the film stood among thirty discarded ones: nobody could tell what to look at.)
  const takeNo = node => Number(/(\d+)$/.exec(node.title || '')?.[1]) || 0;
  const takesOf = node => { if (!node || result(node)?.earlier || !['image', 'video', 'audio'].includes(node.kind)) return []; const base = titleOf(node);
    return s.board.nodes.filter(row => row.kind === node.kind && result(row)?.earlier && result(row).status === 'done' && takeName(row)?.base === base).sort((a, b) => takeNo(a) - takeNo(b)); };
  const takeOwner = node => { const base = takeName(node)?.base; return base ? s.board.nodes.find(row => row.kind === node.kind && !result(row)?.earlier && titleOf(row) === base) || null : null; };
  // What the film is made of: every card a joining card is made from, all the way back. A picture or video none of them uses
  // (a test, a take set aside, a picture the cut no longer starts on) is "not in the film": shown faint, and hidden on asking.
  const filmCards = () => { const joins = s.board.nodes.filter(node => node.kind === 'video' && node.mode === 'join' && !result(node)?.earlier); if (!joins.length) return null;
    const used = new Set(joins.map(node => node.id)); let grow = true; while (grow) { grow = false; for (const wire of s.board.wires) if (used.has(wire.to) && !used.has(wire.from)) { used.add(wire.from); grow = true; } } return used; };
  const unusedCards = () => { const used = filmCards(); if (!used) return []; return s.board.nodes.filter(node => ['image', 'video', 'audio'].includes(node.kind) && !used.has(node.id) && !result(node)?.earlier && result(node)?.status === 'done'); };
  // The list of canvases: by when each was last changed, or by when it was made (newest first), narrowed by its name; each says
  // when it was made and last changed, in the person's own time.
  try { s.boardSort = globalThis.localStorage?.getItem('awiw.canvas.boardSort') === 'made' ? 'made' : 'edited'; } catch { s.boardSort = 'edited'; }
  const boardRows = () => { const find = (s.boardFind || '').trim().toLowerCase(), key = row => String((s.boardSort === 'made' ? row.createdAt : row.updatedAt) || row.updatedAt || '');
    return s.boards.filter(row => !find || String(row.name || '').toLowerCase().includes(find)).sort((a, b) => key(b).localeCompare(key(a))); };
  const shortWhen = (iso, time) => { const at = new Date(iso); if (!iso || Number.isNaN(at.getTime())) return ''; return `${at.getMonth() + 1}/${at.getDate()}${time ? ' ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') : ''}`; };
  const boardWhen = row => tr('boardWhen', { made: shortWhen(row.createdAt) || '–', edited: shortWhen(row.updatedAt, true) || '–' });
  // The film's sound, laid out in a panel at the bottom of the screen (see director-canvas-sound.js).
  // (The joining card the closed panel's tab brings back: the one it showed last, else the film's joining card.)
  const soundJoin = () => s.board?.preset?.id === 'mv' ? null : s.board?.nodes.find(node => node.kind === 'video' && node.mode === 'join' && !Number.isFinite(node.at) && !result(node)?.earlier && !/^C\d/.test(node.title || '')) || null;
  // Something asked of the AI from the timeline (an ambience card, the music, one cut looked at again).
  async function askFromTimeline(text, cardIds = []) { await flush(); const provider = aiProvider(), model = provider && aiModel(provider), depth = provider && aiDepth(provider, model), last = [...(s.asks?.running || []), ...(s.asks?.items || [])].filter(row => row?.provider).at(-1);
    const who = provider ? { provider: provider.id, model: model?.id, reasoning: depth?.id } : { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
    const data = await request(base() + '/ask', { text, cardIds: cardIds.filter(byId), ...who }); s.asks.running.push(data.ask); paintAsking(); schedule(true); }
  const soundPanel = createSoundPanel({ board: () => s.board, byId, result, media, tr, esc, defaultJoin: () => soundJoin(), askAi: (text, ids) => askFromTimeline(text, ids), report, checkpoint: () => checkpoint(),
    setLine: (id, index, from, to) => request(base() + '/line', { nodeId: id, index, from, to }).then(data => { if (data?.song && s.board?.songs) { s.board.songs[id] = data.song; paint(true); } }).catch(error => { paint(true); report(error); }), touch: () => touch(), paint: () => paint(), make: id => run(id),
    go: id => { const box = geom.get(id); if (box) { showBox([box.x - 60, box.y - 60, box.x + box.w + 60, box.y + box.h + 60]); paint(); } } });
  // The joining card's edit panel (director-canvas-trim.js): its videos cut to the frame and put in order by hand.
  const trimPanel = createTrimPanel({ board: () => s.board, byId, result, media, tr, esc, request, base, working, report, touch: () => touch(), paint: () => paint(), checkpoint: () => checkpoint(), run: id => run(id) });
  // The film in the middle (director-canvas-film.js): the same board shown as its film; it asks for what the cards ask for.
  const filmView = createFilmView({ wanted: () => s.route, board: () => s.board, byId, result, media, tr, esc, report, working, outdated: node => outdated(node), takesOf: node => takesOf(node), paint: () => paint(),
    busy: () => ({ making: Boolean(s.board?.state?.active), asking: (s.asks?.running || []).length > 0 }), ask: (text, ids) => askFromTimeline(text, ids), again: id => run(id).catch(report),
    pass: id => flush().then(() => request(base() + '/apply', { ops: [{ op: 'pass', id }] })).then(() => reloadBoard()).catch(report), take: id => flush().then(() => request(base() + '/apply', { ops: [{ op: 'take', id, by: 'person' }] })).then(() => reloadBoard()).catch(report),
    boards: () => { paint(); void Promise.resolve(action('boards', '')).catch(report); }, active: () => s.board?.state?.active || null, boardList: () => s.boards || [], loadBoards: async () => { s.boards = (await request('/api/canvas/boards')).items || []; }, openBoard: id => openBoard(id), newBoard: () => createBoard(),
    coverOf: row => row.cover?.promptId ? `/api/comfy/environments/${encodeURIComponent(row.environmentId)}/output?promptId=${encodeURIComponent(row.cover.promptId)}&index=${Number(row.cover.index) || 0}` : '', filmOf: row => row.film?.fileId ? `/api/canvas/boards/${encodeURIComponent(row.id)}/files/${encodeURIComponent(row.film.fileId)}` : '',
    rename: name => { if (!s.board) return; s.board.name = String(name).slice(0, 120) || s.board.name; const row = s.boards.find(item => item.id === s.board.id); if (row) row.name = s.board.name; touch(); },
    trashBoard: id => action('trash-board', id), trashList: async () => (await request('/api/canvas/trash')).items || [], restoreBoard: async key => { await request('/api/canvas/trash', { restore: key }); s.boards = (await request('/api/canvas/boards')).items || []; },
    loadAis: () => loadAis(), ais: () => { if (!ai.providers) return []; const on = aiProvider(), model = on && aiModel(on); return (ai.providers || []).flatMap(row => row.models.map(item => ({ p: row.id, m: item.id, name: aiName(row.id) + ' · ' + item.name, on: row.id === on?.id && item.id === model?.id }))); },
    pickAi: (who, model) => { ai.choice.provider = who; (ai.choice.models ||= {})[who] = model; try { storage?.setItem('awiw.director.canvas.ai.v2', JSON.stringify(ai.choice)); } catch {} },
    asks: () => ({ running: s.asks?.running || [], items: s.asks?.items || [], known: s.asks?.known === true || !s.board?.nodes.length }), looks: () => looksNow(), chooseLook: id => chooseLook(byId(id)),
    approve: async () => { const group = stepGroup('direction'); if (group) await action('group-approve', group.id); },
    start: async (text, seconds) => { await flush(); const provider = aiProvider(), model = provider && aiModel(provider), depth = provider && aiDepth(provider, model);
      const data = await request(base() + '/ask', { text, cardIds: [], preset: 'shorts', options: { seconds, ratio: '9:16' }, ...(provider ? { provider: provider.id, model: model?.id, reasoning: depth?.id } : { provider: 'claude' }) }); s.asks.running.push(data.ask); paint(); paintAsking(); schedule(true); } });
  const paintFilm = () => { const el = host?.querySelector('[data-dc-film]'); if (!el) return; try { filmView.render(el); } catch (error) { el.hidden = true; console.error(error); } };
  const paintSound = () => { const el = host?.querySelector('[data-dc-sound]'), trim = host?.querySelector('[data-dc-trim]'); if (!el) return;
    try { trimPanel.refresh(); } catch (error) { if (trim) trim.hidden = true; console.error(error); }
    // (While a joining card is edited, its edit panel stands where the sound timeline stands.)
    if (trimPanel.openId) { el.hidden = true; soundPanel.stop(); } else { if (el.contains(doc().activeElement) && doc().activeElement.matches('input,select')) return; try { soundPanel.render(el); } catch (error) { el.hidden = true; console.error(error); } }
    // (What floats at the bottom of the canvas — the AI's progress — stands above the timeline.)
    host.querySelector('.dc-stage')?.style.setProperty('--dc-under', underHeight() + 'px'); };
  // How much of the canvas a panel at the bottom covers (the sound timeline, or a joining card's edit panel).
  const underHeight = () => { const panel = [...(host?.querySelectorAll('[data-dc-sound], [data-dc-trim]') || [])].find(el => !el.hidden); return panel ? Math.round(panel.getBoundingClientRect().height / ui()) : 0; };
  // A joining card opened for editing stays in sight above its edit panel.
  function trimRoom() { const panel = host?.querySelector('[data-dc-trim]'), box = trimPanel.openId && geom.get(trimPanel.openId); if (!panel || panel.hidden || !box) return;
    const rect = viewport().getBoundingClientRect(), height = rect.height / ui() - panel.offsetHeight, top = toScreen(box.x, box.y)[1], bottom = toScreen(box.x, box.y + box.h)[1];
    const short = bottom + 16 - height, spare = top - 58 - 52; if (short <= 0) return;
    s.view.y -= Math.min(short, Math.max(0, spare)); applyView(); topKey = ''; paintTop(); }   // (a fault in the panel never stops the canvas from painting)
  // A voice candidate: a video of one character alone (no picture to begin on) — made to hear their voice and choose it.
  const voiceCandidate = node => { if (node?.kind !== 'video' || node.mode === 'join') return null; const ins = inputs(node), cast = ins.filter(row => row.kind === 'character' && row.characterId);
    return cast.length === 1 && !ins.some(row => row.kind === 'image' || row.kind === 'video') ? cast[0] : null; }; // (a video that goes on from another video is a cut, not a voice to choose)

  // --- saving: the layout is the person's; results come from the server ------
  const layout = () => ({ name: s.board.name, nodes: s.board.nodes, wires: s.board.wires, groups: s.board.groups });
  const wire = () => ({ ...layout(), layoutRevision: s.board.layoutRevision });
  let copies = {};
  function absorb(data) { if (!s.board || data.id && data.id !== s.board.id) return; for (const key of ['results', 'state', 'files', 'revision']) if (data[key] !== undefined) s.board[key] = data[key]; }
  // The canvas as the server has it now — after it was changed in another window, or by something other than this screen.
  // (An AI box whose cards are all gone closes.)
  async function reloadBoard() { const id = s.board.id, data = await request('/api/canvas/boards/' + encodeURIComponent(id)); if (!host || s.board?.id !== id) return;
    preferences.reset(); s.board = data; if (s.unusedFor !== data.id) { s.unusedFor = data.id; s.takeStrips = new Set(); try { s.unusedHidden = storage?.getItem('awiw.director.canvas.unused.' + data.id) === 'hidden'; } catch { s.unusedHidden = false; } } s.asks.items = data.asks || []; if (s.ai?.cardIds.length) { s.ai.cardIds = s.ai.cardIds.filter(key => data.nodes.some(node => node.id === key)); if (!s.ai.cardIds.length) s.ai = null; } ai.key = ''; s.dirty = false; copies = {}; s.history = []; s.picked = new Set([...s.picked].filter(key => byId(key))); s.wire = ''; barKey = toolKey = topKey = ''; paint(true); if (ai.laying) fit(); }
  // Following a reference must not mark the film edited by measuring its cards.
  let viewingSource = false;
  function touch() { viewingSource = false; s.dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(() => void flush().catch(report), 700); }
  async function flush() {
    clearTimeout(saveTimer); if (saving) await saving.catch(() => {});
    if (!s.board || !s.dirty) return; s.dirty = false; const id = s.board.id;
    const sent = copies; copies = {};
    saving = request('/api/canvas/boards/' + encodeURIComponent(id), { ...wire(), copies: sent }, preferences.take()).then(data => { if (s.board?.id === id) { absorb(data); s.board.layoutRevision = data.layoutRevision; } if (s.saveError) { s.saveError = ''; topKey = ''; } },
      async error => { if (error?.code === 'canvas_changed_elsewhere') { toast(tr('changedElsewhere')); return reloadBoard(); } s.dirty = true; copies = { ...sent, ...copies };
        // A canvas that is not being saved says so for as long as it is true, not in a note that disappears.
        if (error?.name !== 'AbortError') { s.saveError = error?.message || tr('error'); topKey = ''; paintTop(); } throw error; }).finally(() => { saving = null; });
    await saving; paint();
  }
  // One step back for what was just moved, added, wired or removed.
  function checkpoint() { s.history.push(JSON.stringify(layout())); if (s.history.length > 60) s.history.shift(); }
  function undo() { const last = s.history.pop(); if (!last) return; preferences.reset(); const value = JSON.parse(last); s.board.nodes = value.nodes; s.board.wires = value.wires; s.board.groups = value.groups; s.picked = new Set([...s.picked].filter(id => byId(id))); s.wire = ''; touch(); paint(true); }

  // --- where things are -------------------------------------------------------
  const doc = () => host.ownerDocument, ui = () => readUiScale(doc().defaultView);
  const viewport = () => host?.querySelector('[data-dc-viewport]'), layer = () => host?.querySelector('[data-dc-layer]');
  const local = (clientX, clientY) => { const rect = viewport().getBoundingClientRect(), scale = ui(); return [(clientX - rect.left) / scale, (clientY - rect.top) / scale]; };
  const toCanvas = (clientX, clientY) => { const [x, y] = local(clientX, clientY); return [(x - s.view.x) / s.view.k, (y - s.view.y) / s.view.k]; };
  const toScreen = (x, y) => [x * s.view.k + s.view.x, y * s.view.k + s.view.y];
  const shape = node => { const shown = media(node), size = node.size || shown?.size; if (size) return size[1] / size[0]; const ratio = RATIOS[node.ratio] || RATIOS['16:9']; return ratio[1] / ratio[0]; };
  const outOf = id => { const box = geom.get(id); return [box.x + box.w, box.y + HEAD + (box.h - HEAD) / 2]; };
  const into = id => { const box = geom.get(id); return [box.x, box.y + HEAD + (box.h - HEAD) / 2]; };
  const curve = (a, b) => { const bend = b[0] < a[0] + 40 ? Math.max(90, Math.abs(b[0] - a[0]) / 2) : Math.max(40, (b[0] - a[0]) / 2); return `M${a[0]} ${a[1]}C${a[0] + bend} ${a[1]},${b[0] - bend} ${b[1]},${b[0]} ${b[1]}`; };
  // The nearest empty place at or below a wanted spot.
  function freeSpot(x, y, w, h, skip) { const hit = () => [...geom.entries()].find(([id, box]) => id !== skip && x < box.x + box.w + GAP && x + w + GAP > box.x && y < box.y + box.h + GAP && y + h + GAP > box.y);
    for (let tries = 0; tries < 200; tries++) { const found = hit(); if (!found) break; y = found[1].y + found[1].h + GAP; } return [Math.round(x), Math.round(y)]; }
  function applyView() { const host = layer(); if (!host) return; host.style.transform = `translate(${s.view.x}px,${s.view.y}px) scale(${s.view.k})`; host.style.setProperty('--dc-unzoom', String(Math.min(3, 1 / (s.view.k || 1)))); host.dataset.dcFar = s.view.k < 0.6 ? '1' : '0'; viewport().style.backgroundPosition = `${s.view.x}px ${s.view.y}px`; viewport().style.backgroundSize = `${24 * s.view.k}px ${24 * s.view.k}px`; place(); paintTop(); }
  // The rows of a music video's song, as a list fixed at the left of the canvas: a press shows that row whole; while the
  // song plays, its row is marked. The shared cards above the rows are the first entry.
  function songRows() { const node = s.board?.preset?.id === 'mv' ? s.board.nodes.find(row => songOf(row)?.rows?.length) : null; return node ? { node, item: songOf(node), rows: songOf(node).rows } : null; }
  function rowBox(index) { const lay = songRows(); if (!lay) return null; const boxes = [...geom.values()];
    if (index < 0) { const above = boxes.filter(box => box.y < lay.node.y); return above.length ? [Math.min(...above.map(box => box.x)), Math.min(...above.map(box => box.y)), Math.max(...above.map(box => box.x + box.w)), Math.max(...above.map(box => box.y + box.h))] : null; }
    const row = lay.rows[index], next = lay.rows[index + 1], inside = boxes.filter(box => box.y >= row.y && (!next || box.y < next.y) && box.x < row.x + row.w + 600);
    return [row.x, row.y, Math.max(row.x + row.w, ...inside.map(box => box.x + box.w)), Math.max(row.y + 200, ...inside.map(box => box.y + box.h))]; }
  function showBox([left, top, right, bottom]) { const rect = viewport().getBoundingClientRect(), width = rect.width / ui(), height = rect.height / ui(), nav = 190;
    const k = Math.min(1, Math.max(.1, Math.min((width - nav - 80) / Math.max(1, right - left), (height - 250) / Math.max(1, bottom - top))));
    s.view = { k, x: nav + 30 - left * k, y: 175 - top * k }; applyView(); }
  function paintRowNav(now = null) { const bar = host?.querySelector('[data-dc-rownav]'); if (!bar) return; const lay = songRows(); if (!lay) { bar.hidden = true; bar.dcHtml = ''; return; }
    const cutsIn = row => cutsOf(lay.node).filter(cut => cut.at >= row.from - .01 && cut.at < row.to - .01);
    const state = cut => { const picture = s.board.wires.filter(wire => wire.to === cut.id).map(wire => byId(wire.from)).find(node => node?.kind === 'image' && /^C\d/.test(node.title || '') && !result(node)?.earlier), made = node => result(node)?.status === 'done', off = node => result(node)?.status === 'failed' || result(node)?.check?.ok === false;
      return off(cut) || off(picture) ? 'is-off' : made(cut) ? 'is-video' : made(picture) ? 'is-picture' : ''; };
    const names = row => [...new Set((lay.item.parts || []).filter(part => part.from < row.to - 1 && part.to > row.from + 1).map(part => part.name.replace(/\s*\d+$/, '').replace(/PRE-CHORUS/i, 'PRE').toLowerCase()))].join(' · ');
    const html = `<button type="button" class="dc-rownav-row is-top" data-dc-action="row-go" data-value="-1"><b>≡</b><span>${esc(tr('rowNavTop'))}</span></button>`
      + lay.rows.map((row, index) => `<button type="button" class="dc-rownav-row" data-dc-action="row-go" data-value="${index}" data-dc-rownav-row="${index}"><b>${index + 1}</b><span><em>${esc(names(row))}</em><small>${clock(row.from)}–${clock(row.to)}</small><i>${cutsIn(row).map(cut => `<u class="${state(cut)}"></u>`).join('')}</i></span></button>`).join('');
    bar.hidden = false; if (html !== bar.dcHtml) { bar.innerHTML = html; bar.dcHtml = html; }
    for (const item of bar.querySelectorAll('[data-dc-rownav-row]')) item.classList.toggle('is-now', now !== null && Number(item.dataset.dcRownavRow) === now); }
  function zoomAt(factor, point) { if (s.dotOpen) closeDots(); const rect = viewport().getBoundingClientRect(), at = point || [rect.width / ui() / 2, rect.height / ui() / 2], k = Math.min(3, Math.max(.1, s.view.k * factor));
    s.view = { k, x: at[0] - (at[0] - s.view.x) * (k / s.view.k), y: at[1] - (at[1] - s.view.y) * (k / s.view.k) }; applyView(); }
  function fit(ids) { const boxes = Array.isArray(ids) ? ids.map(id => geom.get(id)).filter(Boolean) : [...geom.values()], rect = viewport().getBoundingClientRect(), width = rect.width / ui(), height = rect.height / ui();
    if (!boxes.length) { s.view = { x: 80, y: 80, k: 1 }; return applyView(); }
    const left = Math.min(...boxes.map(box => box.x)), top = Math.min(...boxes.map(box => box.y)), right = Math.max(...boxes.map(box => box.x + box.w)), bottom = Math.max(...boxes.map(box => box.y + box.h));
    // An AI box open at a spot stands left of what it laid out: the cards are fitted into the room beside it.
    const box = host.querySelector('[data-dc-ai]'), aside = s.ai && !s.ai.cardIds.length && s.ai.at && box && !box.hidden ? Math.min(width / 2, box.offsetWidth + 40) : 0;
    const k = Math.min(1, Math.max(.1, Math.min((width - aside - 120) / (right - left), (height - 220) / (bottom - top))));
    s.view = { k, x: aside + (width - aside - (right - left) * k) / 2 - left * k, y: Math.max(70, (height - (bottom - top) * k) / 2) - top * k }; applyView(); }

  // --- a song that videos are cut to, as its timeline --------------------------
  // The song is stretched out to its length (the card is as wide as the song is long): its shape, its bars, its parts,
  // the lines where they are sung, and the cuts — each a block from where its video begins to where the next one does.
  // The cards of a cut stand right under its block. The song plays from here, and a block picks its cut.
  const arranged = new Set();
  const songOf = node => song(node) && node.w > 600 && media(node) ? s.board.songs?.[node.id] || null : null;
  const cutsOf = node => s.board.wires.filter(wire => wire.from === node.id).map(wire => byId(wire.to)).filter(row => row?.kind === 'video' && Number.isFinite(row.at) && !result(row)?.earlier).sort((a, b) => a.at - b.at);
  const players = new Map();
  function playerOf(node) { const url = media(node)?.url; if (!url) return null; let row = players.get(node.id);
    if (!row || row.url !== url) { row?.audio.pause(); const audio = doc().createElement('audio'); audio.preload = 'metadata'; audio.src = url; row = { url, audio }; players.set(node.id, row); audio.addEventListener('ended', () => paintPlaying()); } return row.audio; }
  function songStrip(node, item) {
    const total = item.seconds, at = time => (Math.max(0, Math.min(total, time)) / total * 100).toFixed(3) + '%', cuts = cutsOf(node), step = total <= 45 ? 5 : total <= 150 ? 10 : 20;
    const ruler = Array.from({ length: Math.floor(total / step) + 1 }, (_, index) => `<span class="dc-song-tick" style="left:${at(index * step)}">${clock(index * step)}</span>`).join('');
    const about = (item.lines || []).filter(line => line.about).length, note = item.timing === 'partly measured' ? tr('songPartly', { count: (item.lines || []).length, about }) : item.timing === 'measured' ? (item.notSung?.length ? tr('songCutShort', { count: item.notSung.length }) : tr('songTimed', { count: (item.lines || []).length })) : item.timing === 'no lyrics' ? tr('songNoWords') : tr('songNotTimed');
    return `<div class="dc-song" data-dc-song="${esc(node.id)}"><div class="dc-song-head"><button type="button" class="dc-song-play" data-dc-action="song-play" data-value="${esc(node.id)}" aria-label="${esc(tr('songPlay'))}">▶</button><span class="dc-song-clock" data-dc-song-clock>0:00 / ${clock(total)}</span>${item.bpm ? `<span>${item.bpm} bpm</span>` : ''}<span class="dc-song-note">${esc(note)}</span><span class="dc-song-note">${esc(tr('songCuts', { count: cuts.length }))}</span><span class="dc-song-saying" data-dc-song-saying></span></div>`
      + `<div class="dc-song-lane" data-dc-song-lane><div class="dc-song-ruler">${ruler}</div>`
      + `<div class="dc-song-parts">${(item.parts || []).map(part => `<span class="dc-song-part" style="left:${at(part.from)};width:${at(part.to - part.from)}">${esc(part.name)}</span>`).join('')}</div>`
      + `<canvas class="dc-song-wave" data-dc-song-wave height="64"></canvas>`
      + `<div class="dc-song-lines">${(item.lines || []).map((line, index) => `<span class="dc-song-line${line.about ? ' is-about' : ''}" data-line="${index}" style="left:${at(line.from)};width:${at(line.to - line.from)}" title="${esc(`${clock(line.from)} ${line.text}${line.about ? ' · ' + tr('songAbout') : ''} — ${tr('songLineHint')}`)}">${esc(line.text)}</span>`).join('')}</div>`
      + `<div class="dc-song-cuts">${cuts.map((cut, index) => { const until = cuts[index + 1] ? cuts[index + 1].at : total;
        return `<button type="button" class="dc-song-cut${cut.sing ? ' is-sung' : ''}${made(cut) ? ' is-made' : ''}" data-dc-action="song-cut" data-value="${esc(cut.id)}" data-cut="${esc(cut.id)}" style="left:${at(cut.at)};width:${at(until - cut.at)}" title="${esc(`${clock(cut.at)}–${clock(until)} ${titleOf(cut)}`)}"><strong>${esc((cut.title || '').split(' ')[0] || String(index + 1))}</strong><span>${esc(clock(cut.at))}${cut.sing ? ' ♪' : ''}</span></button>`; }).join('')}</div>`
      + `<div class="dc-song-now" data-dc-song-now></div></div></div>`;
  }
  // The shape of the song and its bar lines, drawn once the card is on the page.
  function drawSong(el, node) { const canvas = el.querySelector('[data-dc-song-wave]'), item = songOf(node); if (!canvas || !item) return;
    const width = Math.max(300, Math.min(30000, node.w - 2)), height = 64; canvas.width = width; canvas.height = height; const pen = canvas.getContext?.('2d'); if (!pen) return;
    const style = doc().defaultView.getComputedStyle(el), wave = item.wave || [];
    pen.clearRect(0, 0, width, height); pen.fillStyle = style.getPropertyValue('--dc-soft') || '#888'; pen.globalAlpha = .28;
    for (const bar of item.bars || []) pen.fillRect(Math.round(bar / item.seconds * width), 0, 1, height);
    // The shape of the sound as one outline, mirrored about its middle — quiet behind the lines and the cuts.
    pen.globalAlpha = .5; pen.fillStyle = style.getPropertyValue('--dc-soft') || '#888'; if (!wave.length) return;
    const slot = width / wave.length, mid = height / 2, half = value => Math.max(.6, value * (height - 8) / 2);
    pen.beginPath(); pen.moveTo(0, mid); wave.forEach((value, index) => pen.lineTo((index + .5) * slot, mid - half(value))); pen.lineTo(width, mid);
    for (let index = wave.length - 1; index >= 0; index -= 1) pen.lineTo((index + .5) * slot, mid + half(wave[index])); pen.closePath(); pen.fill(); }
  // A music video's song laid out in rows (see arrangeSongRows): over each row of cuts, that stretch of the song — its parts,
  // its shape, the lines sung in it — with where the song is now. A press on a row plays from there.
  function paintSongRows() { const holder = host?.querySelector('[data-dc-songrows]'); if (!holder) return;
    const songs = s.board.nodes.filter(node => songOf(node)?.rows?.length);
    const html = songs.map(node => { const item = songOf(node); return item.rows.map((row, index) => { const span = Math.max(.1, row.to - row.from), at = time => ((time - row.from) / span * 100).toFixed(3) + '%', within = (a, b) => a < row.to && b > row.from;
      const step = 5, ticks = []; for (let t = Math.ceil(row.from / step) * step; t <= row.to; t += step) ticks.push(`<span class="dc-song-tick" style="left:${at(t)}">${clock(t)}</span>`);
      return `<div class="dc-songrow" data-dc-songrow="${esc(node.id)}" data-from="${row.from}" data-to="${row.to}" style="left:${row.x}px;top:${row.y}px;width:${row.w}px"><div class="dc-songrow-head"><span>${esc(titleOf(node))}</span><span>${clock(row.from)} – ${clock(row.to)}</span><span>${index + 1} / ${item.rows.length}</span></div>`
        + `<div class="dc-song-lane" data-dc-row-lane><div class="dc-song-ruler">${ticks.join('')}</div>`
        + `<div class="dc-song-parts">${(item.parts || []).filter(part => within(part.from, part.to)).map(part => { const a = Math.max(part.from, row.from), b = Math.min(part.to, row.to); return `<span class="dc-song-part" style="left:${at(a)};width:${((b - a) / span * 100).toFixed(3)}%">${esc(part.name)}</span>`; }).join('')}</div>`
        + `<canvas class="dc-song-wave" data-dc-row-wave height="64"></canvas>`
        + `<div class="dc-song-lines">${(item.lines || []).filter(line => within(line.from, line.to)).map(line => { const a = Math.max(line.from, row.from), b = Math.min(line.to, row.to); return `<span class="dc-song-line${line.about ? ' is-about' : ''}" data-row-line="${item.lines.indexOf(line)}" style="left:${at(a)};width:${((b - a) / span * 100).toFixed(3)}%" title="${esc(`${clock(line.from)} ${line.text}`)}">${esc(line.text)}</span>`; }).join('')}</div>`
        + `<div class="dc-song-cuts">${cutsOf(node).map((cut, place, all) => { const until = all[place + 1] ? all[place + 1].at : item.seconds; if (!within(cut.at, until)) return ''; const a = Math.max(cut.at, row.from), b = Math.min(until, row.to);
          return `<button type="button" class="dc-song-cut${cut.sing ? ' is-sung' : ''}${made(cut) ? ' is-made' : ''}${cut.at < row.from ? ' is-cont' : ''}" data-dc-action="song-cut" data-value="${esc(cut.id)}" data-row-cut="${esc(cut.id)}" style="left:${at(a)};width:${((b - a) / span * 100).toFixed(3)}%" title="${esc(`${clock(cut.at)}–${clock(until)} ${titleOf(cut)}`)}"><strong>${esc((cut.title || '').split(' ')[0])}</strong><span>${esc(clock(cut.at))}${cut.sing ? ' ♪' : ''}</span></button>`; }).join('')}</div>`
        + `<div class="dc-song-now" data-dc-row-now hidden></div></div></div>`; }).join(''); }).join('');
    if (html !== holder.dcHtml) { holder.innerHTML = html; holder.dcHtml = html;
      for (const el of holder.querySelectorAll('[data-dc-songrow]')) { const node = byId(el.dataset.dcSongrow), item = node && songOf(node), canvas = el.querySelector('[data-dc-row-wave]'); if (!item || !canvas) continue;
        const from = Number(el.dataset.from), to = Number(el.dataset.to), width = Math.max(200, Math.min(8000, Math.round(el.offsetWidth || 900))), height = 64; canvas.width = width; canvas.height = height; const pen = canvas.getContext?.('2d'); if (!pen) continue;
        const style = doc().defaultView.getComputedStyle(el), wave = item.wave || [], x = time => (time - from) / (to - from) * width; pen.fillStyle = style.getPropertyValue('--dc-soft') || '#888';
        pen.globalAlpha = .28; for (const bar of item.bars || []) if (bar >= from && bar <= to) pen.fillRect(Math.round(x(bar)), 0, 1, height);
        if (!wave.length) continue; const first = Math.floor(from / item.seconds * wave.length), last = Math.min(wave.length, Math.ceil(to / item.seconds * wave.length)), mid = height / 2, half = value => Math.max(.6, value * (height - 8) / 2), at = index => x((index + .5) / wave.length * item.seconds);
        pen.globalAlpha = .5; pen.beginPath(); pen.moveTo(0, mid); for (let index = first; index < last; index += 1) pen.lineTo(at(index), mid - half(wave[index])); pen.lineTo(width, mid);
        for (let index = last - 1; index >= first; index -= 1) pen.lineTo(at(index), mid + half(wave[index])); pen.closePath(); pen.fill(); } }
  }
  // The song is edited by hand on its own timeline: a line is dragged to where it is sung (its ends stretch it), and the
  // beginning of a cut is dragged along the song. An AI does the same through the same steps.
  let songDrag = null, songDragged = false, songPress = null; const within = (value, low, high) => Math.max(low, Math.min(high, value)), cents = value => Math.round(value * 100) / 100;
  function songDown(event) { const rowLane = event.target.closest?.('[data-dc-row-lane]');
    if (rowLane && event.button === 0) { const el = rowLane.closest('[data-dc-songrow]'), node = byId(el.dataset.dcSongrow), item = node && songOf(node), from = Number(el.dataset.from), to = Number(el.dataset.to), box = rowLane.getBoundingClientRect(); if (!item) return;
      // In a row, a line and the beginning of a cut are moved as on the whole song: the same steps, at the row's own scale.
      const span = to - from, per = span / box.width, pos = time => ((time - from) / span * 100).toFixed(3) + '%', len = time => (time / span * 100).toFixed(3) + '%', line = event.target.closest('[data-row-line]'), cut = event.target.closest('[data-row-cut]');
      if (line) { const index = Number(line.dataset.rowLine), row = item.lines[index], edge = line.getBoundingClientRect(), grip = Math.min(8, edge.width / 3);
        songDrag = { kind: 'line', node, item, index, edge: event.clientX - edge.left < grip ? 'from' : edge.right - event.clientX < grip ? 'to' : 'move', x: event.clientX, per, pos, len, from: row.from, to: row.to, el: line };
        songPress = { node, x: event.clientX, time: row.from }; songDragged = false; event.preventDefault(); event.stopPropagation(); return; }
      if (cut && !cut.classList.contains('is-cont') && event.clientX - cut.getBoundingClientRect().left < 8) { const cuts = cutsOf(node), index = cuts.findIndex(row => row.id === cut.dataset.rowCut); if (index >= 1) {
        songDrag = { kind: 'cut', node, item, cuts, index, x: event.clientX, per, pos, len, at: cuts[index].at, el: cut, before: el.querySelector(`[data-row-cut="${cuts[index - 1].id}"]`), rowFrom: from, rowTo: to };
        songPress = null; songDragged = false; event.preventDefault(); event.stopPropagation(); return; } }
      if (cut) return;
      songPress = { node, x: event.clientX, time: within(from + (event.clientX - box.left) / box.width * (to - from), 0, (songOf(node)?.seconds || to) - .05) }; songDragged = false; event.preventDefault(); event.stopPropagation(); return; }
    const lane = event.target.closest?.('[data-dc-song-lane]'); if (!lane || event.button !== 0) return;
    const el = lane.closest('[data-dc-song]'), node = byId(el.dataset.dcSong), item = node && songOf(node); if (!item) return;
    const line = event.target.closest('[data-line]'), cut = event.target.closest('[data-cut]'), per = item.seconds / lane.getBoundingClientRect().width, share = time => (time / item.seconds * 100).toFixed(3) + '%';
    if (line) { const index = Number(line.dataset.line), row = item.lines[index], box = line.getBoundingClientRect(), grip = Math.min(8, box.width / 3);
      songDrag = { kind: 'line', node, item, index, edge: event.clientX - box.left < grip ? 'from' : box.right - event.clientX < grip ? 'to' : 'move', x: event.clientX, per, pos: share, len: share, from: row.from, to: row.to, el: line }; }
    else if (cut && event.clientX - cut.getBoundingClientRect().left < 8) { const cuts = cutsOf(node), index = cuts.findIndex(row => row.id === cut.dataset.cut); if (index < 1) return;
      songDrag = { kind: 'cut', node, item, cuts, index, x: event.clientX, per, pos: share, len: share, at: cuts[index].at, el: cut, before: el.querySelector(`[data-cut="${cuts[index - 1].id}"]`) }; }
    // A plain press on the song goes there and plays from there (decided when the press ends: the card may be picked and drawn again in between).
    else { songDragged = false; if (!cut) event.stopPropagation(); if (!cut) songPress = { node, x: event.clientX, time: within((event.clientX - lane.getBoundingClientRect().left) * per, 0, item.seconds - .05) }; return; }
    songPress = { node, x: event.clientX, time: within((event.clientX - lane.getBoundingClientRect().left) * per, 0, item.seconds - .05) }; songDragged = false; event.preventDefault(); event.stopPropagation(); }
  function songMove(event) { const drag = songDrag; if (!drag) return; if (Math.abs(event.clientX - drag.x) > 2) songDragged = true; if (!songDragged) return; const shift = (event.clientX - drag.x) * drag.per;
    if (drag.kind === 'line') { const lines = drag.item.lines, before = lines[drag.index - 1], after = lines[drag.index + 1], low = before ? before.from + .1 : 0, high = after ? after.to - .1 : drag.item.seconds, length = drag.to - drag.from; let from = drag.from, to = drag.to;
      if (drag.edge === 'move') { from = within(drag.from + shift, low, Math.max(low, high - length)); to = Math.min(high, from + length); } else if (drag.edge === 'from') from = within(drag.from + shift, low, drag.to - .2); else to = within(drag.to + shift, drag.from + .2, high);
      drag.now = { from: cents(from), to: cents(to) }; drag.el.style.left = drag.pos(from); drag.el.style.width = drag.len(to - from); drag.el.classList.add('is-moving'); }
    else { const before = drag.cuts[drag.index - 1], after = drag.cuts[drag.index + 1], until = after ? after.at : drag.item.seconds; drag.now = cents(within(drag.at + shift, before.at + 2, until - 2));
      drag.el.style.left = drag.pos(drag.now); drag.el.style.width = drag.len(Math.min(until, drag.rowTo ?? until) - drag.now); if (drag.before) drag.before.style.width = drag.len(drag.now - Math.max(before.at, drag.rowFrom ?? 0)); } }
  function songUp(event) { const press = songPress, drag = songDrag; songPress = null; songDrag = null;
    if (press && !songDragged && event?.type === 'pointerup' && Math.abs(event.clientX - press.x) < 4) void playSong(press.node, press.time);
    if (!drag || !songDragged || drag.now == null) return;
    if (drag.kind === 'line') { const id = drag.node.id; void request(base() + '/line', { nodeId: id, index: drag.index, from: drag.now.from, to: drag.now.to }).then(data => { if (data?.song && s.board?.songs) { s.board.songs[id] = data.song; paint(true); } }).catch(error => { paint(true); report(error); }); return; }
    // A cut that begins elsewhere is as long as the stretch to the next one; so is the cut before it.
    checkpoint(); const cut = drag.cuts[drag.index], before = drag.cuts[drag.index - 1], after = drag.cuts[drag.index + 1], until = after ? after.at : drag.item.seconds, whole = value => within(Math.ceil(value - .001), 2, 15);
    cut.at = drag.now; cut.seconds = whole(until - cut.at); before.seconds = whole(cut.at - before.at); touch(); paint(true);
    // (On a song in rows a cut that begins elsewhere may belong to another row: the canvas is laid out again.)
    if (songOf(drag.node)?.rows?.length) void flush().then(() => request(base() + '/apply', { ops: [{ op: 'arrange' }] })).then(() => reloadBoard()).catch(report); }
  // Where the song is right now, on every timeline; and which cut is picked.
  let songActive = '';
  const activeSong = () => { const nodes = s.board ? s.board.nodes.filter(node => songOf(node)) : []; return nodes.find(node => node.id === songActive) || nodes.find(node => players.get(node.id) && !players.get(node.id).audio.paused) || nodes[0] || null; };
  async function playSong(node, from = null) { const audio = node && playerOf(node); if (!audio) return; songActive = node.id; for (const [id, row] of players) if (id !== node.id) row.audio.pause();
    if (from !== null) audio.currentTime = from; else if (audio.ended) audio.currentTime = 0; await audio.play().catch(() => {}); paintPlaying(); }
  // The player that stays in view however far the canvas is moved or zoomed: play and pause, back to the start, the clock, the line being sung.
  function paintTransport(playing) { const bar = host.querySelector('[data-dc-transport]'); if (!bar) return; const node = activeSong(), item = node && songOf(node); if (!item) { bar.hidden = true; bar.dataset.song = ''; return; }
    if (bar.dataset.song !== node.id) { bar.dataset.song = node.id; bar.innerHTML = `${button('song-start', '', { icon: '⏮', value: node.id, title: tr('songStart') })}<button type="button" class="dc-btn dc-transport-play" data-dc-action="song-play" data-value="${esc(node.id)}" aria-label="${esc(tr('songPlay'))}"></button><span class="dc-transport-clock" data-dc-transport-clock></span><span class="dc-transport-name">${esc(titleOf(node))}</span><span class="dc-transport-line" data-dc-transport-line></span>`; }
    const audio = players.get(node.id)?.audio, time = audio ? audio.currentTime : 0, on = Boolean(audio && !audio.paused && !audio.ended), line = (item.lines || []).find(row => time >= row.from - .05 && time < row.to);
    bar.hidden = false; bar.querySelector('.dc-transport-play').textContent = on ? '❚❚' : '▶'; bar.querySelector('[data-dc-transport-clock]').textContent = `${clock(time)} / ${clock(item.seconds)}`; bar.querySelector('[data-dc-transport-line]').textContent = line && time > 0 ? line.text : ''; }
  function paintPlaying() { if (!host) return; let playing = false;
    for (const el of host.querySelectorAll('[data-dc-song]')) { const node = byId(el.dataset.dcSong), item = node && songOf(node), audio = players.get(el.dataset.dcSong)?.audio; if (!item) continue;
      const time = audio ? audio.currentTime : 0, on = Boolean(audio && !audio.paused && !audio.ended); playing ||= on;
      el.querySelector('[data-dc-song-now]').style.left = (Math.min(item.seconds, time) / item.seconds * 100).toFixed(3) + '%'; el.querySelector('[data-dc-song-clock]').textContent = `${clock(time)} / ${clock(item.seconds)}`;
      const saying = (item.lines || []).findIndex(line => time >= line.from - .05 && time < line.to), says = el.querySelector('[data-dc-song-saying]'); if (says) says.textContent = saying >= 0 && time > 0 ? item.lines[saying].text : '';
      for (const span of el.querySelectorAll('[data-line]')) span.classList.toggle('is-now', time > 0 && Number(span.dataset.line) === saying);
      el.querySelector('[data-dc-action="song-play"]').textContent = on ? '❚❚' : '▶'; const cuts = cutsOf(node), current = cuts.filter(cut => cut.at <= time + .02).at(-1);
      for (const block of el.querySelectorAll('[data-cut]')) { block.classList.toggle('is-picked', s.picked.has(block.dataset.cut)); block.classList.toggle('is-now', on && current?.id === block.dataset.cut); } }
    let playingRow = null;
    for (const el of host.querySelectorAll('[data-dc-songrow]')) { const audio = players.get(el.dataset.dcSongrow)?.audio, time = audio ? audio.currentTime : 0, from = Number(el.dataset.from), to = Number(el.dataset.to), now = el.querySelector('[data-dc-row-now]'); if (!now) continue;
      const here = time > 0 && time >= from && time < to; now.hidden = !here; if (here && audio && !audio.paused) playingRow = [...el.parentNode.children].indexOf(el); if (here) now.style.left = ((time - from) / (to - from) * 100).toFixed(3) + '%';
      const saying = here ? (songOf(byId(el.dataset.dcSongrow))?.lines || []).findIndex(line => time >= line.from - .05 && time < line.to) : -1; for (const span of el.querySelectorAll('[data-row-line]')) span.classList.toggle('is-now', Number(span.dataset.rowLine) === saying); }
    for (const item of host.querySelectorAll('[data-dc-rownav-row]')) item.classList.toggle('is-now', playingRow !== null && Number(item.dataset.dcRownavRow) === playingRow);
    paintTransport(playing); if (playing) doc().defaultView.requestAnimationFrame(paintPlaying); }
  function seekSong(event) { const lane = event.target.closest('[data-dc-song-lane]'), el = lane?.closest('[data-dc-song]'), node = el && byId(el.dataset.dcSong), item = node && songOf(node), audio = node && playerOf(node); if (!item || !audio) return;
    const box = lane.getBoundingClientRect(); void playSong(node, Math.max(0, Math.min(item.seconds - .05, (event.clientX - box.left) / box.width * item.seconds))); }

  // --- cards ------------------------------------------------------------------
  // How alike the face in a made picture is to its character's representative face (0–1): green from .75, amber from .6.
  // The pictures the faces were taken from: the front picture, or the person turned that way (their angle set). A line in
  // the card under the picture, like what was seen in it — the head of the card keeps only the short face score.
  // The pictures the faces of a made picture were drawn from — the front picture, or the person turned that way (their angle
  // set). They were handed to the picture editor like any reference, so they are shown with the references of the card.
  function faceRefs(value) {
    if (value?.status !== 'done' || !Array.isArray(value.drawnFrom)) return [];
    // (Results made before the picture itself was noted carry only the name and the angle: found from the character card.)
    const person = row => s.board.nodes.find(node => node.kind === 'character' && node.title === row.name);
    return value.drawnFrom.map(raw => { if (raw.look) return { src: opaque(raw.lookFile) ? `${base()}/files/${encodeURIComponent(raw.lookFile)}` : '', label: `${raw.name} · ${tr('lookFrom', { t: raw.look })}`, angle: null };
      const row = raw.file || raw.assetId ? raw : Number.isFinite(raw.angle) ? { ...raw, characterId: person(raw)?.characterId, file: raw.angle === 0 ? 'front.jpg' : `${raw.angle < 0 ? 'left' : 'right'}-${Math.abs(raw.angle)}.jpg` } : { ...raw, assetId: person(raw)?.pictures?.[0]?.assetId };
      const src = row.file && row.characterId ? `/api/canvas/angles/${encodeURIComponent(row.characterId)}/${encodeURIComponent(row.file)}?v=${encodeURIComponent(row.madeAt || '')}` : row.assetId ? asset(row.assetId, 'thumbnail') : '';
      const label = `${row.name} · ${Number.isFinite(row.angle) ? tr('faceAngleFrom', { a: Math.abs(row.angle), side: tr(row.angle < 0 ? 'faceLeft' : 'faceRight') }) : tr('faceFront0')}`;
      return { src, label, angle: row.angle }; }); }
  // How alike is alike enough, by how far the face is turned (the same bars as the app's: measured on Leo and Jihu).
  const faceBar = angle => { const turned = Math.abs(Number(angle) || 0); return turned >= 40 ? { good: 0.55, fine: 0.45 } : turned >= 20 ? { good: 0.65, fine: 0.55 } : { good: 0.75, fine: 0.65 }; };
  function likenessBadge(value) { return likenessFace(value); }
  function likenessFace(value) {
    const face = value?.status === 'done' ? value.face : null; if (!face) return '';
    if (!Number.isFinite(face.score)) return `<span class="dc-face dc-face-none" title="${esc(tr('faceNoneHint'))}">${esc(tr('faceNone'))}</span>`;
    // A face far off is too small to look like anyone: it is shown, not judged (see FAR_FACE).
    const rows = Array.isArray(face.people) && face.people.length ? face.people : [face], near = rows.filter(row => !row.far && Number.isFinite(row.score));
    if (!near.length && rows.some(row => row.far)) return `<span class="dc-face dc-face-none" title="${esc(tr('faceFarHint'))}">${esc(tr('faceFar', { n: face.score.toFixed(2) }))}</span>`;
    const bar = faceBar(Array.isArray(face.people) ? Math.max(...face.people.map(row => Math.abs(Number(row.angle) || 0))) : face.angle), level = face.score >= bar.good ? 'good' : face.score >= bar.fine ? 'mid' : 'low';
    // Judged against the person turned the same way: which angle, and what the front face alone would have said.
    const turned = '';
    return `<span class="dc-face dc-face-${level}" title="${esc(tr('face', { n: face.score.toFixed(2) }))} — ${esc(tr('faceHint'))}${Number.isFinite(face.angle) ? esc(' ' + tr('faceAngle', { a: Math.abs(face.angle), side: tr(face.angle < 0 ? 'faceLeft' : 'faceRight') }) + '.') : ''}${Number.isFinite(face.front) ? esc(' ' + tr('faceFront', { n: face.front.toFixed(2) })) : ''}">${esc(tr('face', { n: face.score.toFixed(2) }))}${turned}</span>`;
  }
  // A picture or video card: the picture first, with what it is told on its corners (how long, whether it was found right, what it
  // starts on, how many takes), its name and what it is to show under it, one line for what is wrong, and the rest — what was
  // checked, heard and seen, how it was made — at the top of the box the picked card is made in (it does not
  // make the card taller: cards are laid out by their height) — the making box under the picked card, which is drawn at screen
  // size and so can be read at any zoom. The card used to stack all of it under the picture.
  const cardDetails = new Map(), cardStates = new Map();
  const heardCheck = value => typeof value?.sound?.ok === 'boolean';
  const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z"/></svg>';
  const plain = text => String(text || '').replace(/^[\s✓⚠!·]+/, '').trim();
  // A sound on a card is played with the app's own small player, not the browser's: the browser's took the press's release like a
  // video's bar did, and the card then followed the mouse. Its bar is pressed or dragged to go back and forth in it.
  const player = (url, label = '') => `<div class="dc-player" data-dc-player>${label}<button type="button" class="dc-pl-btn" data-dc-action="pl-play" aria-label="${esc(tr('play'))}" title="${esc(tr('play'))}"><span class="dc-play-on">${PLAY}</span><span class="dc-play-off">${PAUSE}</span></button><div class="dc-pl-bar" data-dc-seek><i></i></div><span class="dc-pl-time">0:00</span><audio src="${esc(url)}" preload="metadata"></audio></div>`;
  const mmss = sec => { const t = Math.max(0, Math.floor(Number(sec) || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  function showPlayer(box) { const audio = box?.querySelector('audio'); if (!audio) return; const length = Number.isFinite(audio.duration) ? audio.duration : 0;
    box.querySelector('.dc-pl-bar i').style.width = (length ? Math.min(100, audio.currentTime / length * 100) : 0) + '%';
    box.querySelector('.dc-pl-time').textContent = audio.currentTime > 0 || !audio.paused ? `${mmss(audio.currentTime)} / ${mmss(length)}` : mmss(length); box.classList.toggle('is-playing', !audio.paused); }
  function seekAt(bar, x) { const box = bar.closest('[data-dc-player]'), audio = box?.querySelector('audio'); if (!audio || !Number.isFinite(audio.duration)) return; const r = bar.getBoundingClientRect();
    audio.currentTime = Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * audio.duration; showPlayer(box); }
  let seeking = null;
  // --- seen large: a made picture or video on the whole screen, with nothing over it, and what is known of it beside it --------
  const viewButton = node => `<button type="button" class="dc-viewbtn" data-dc-action="view-open" data-value="${esc(node.id)}" title="${esc(tr('viewLarge'))}" aria-label="${esc(tr('viewLarge'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/></svg></button>`;
  // What is seen next to it: the made pictures and videos of the group it stands in (the stage being approved), in reading order.
  function viewGroup(node) { const groups = (s.board.groups || []).filter(row => row.nodeIds.includes(node.id)), cut = row => /^\s*C\d/i.test(row.name || '');
    const group = groups.find(row => !cut(row)) || groups[0] || null, ids = group ? group.nodeIds : [node.id];
    const rows = ids.map(byId).filter(row => row && ['image', 'video'].includes(row.kind) && media(row) && result(row)?.status === 'done' && !result(row)?.earlier).sort((a, b) => a.y - b.y || a.x - b.x);
    return { group, rows: rows.some(row => row.id === node.id) ? rows : [node, ...rows] }; }
  // --- taking a frame or a piece out of a video card ------------------------------------
  // Opened from the card's tools: a strip under the card turns its own video frame by frame. A frame taken becomes a picture card beside
  // it at the video's full size; a marked piece becomes a video card. (It lived in the large view, where nobody found it.)
  // A video's frame rate is read from the file (the server's clip facts); until that answer comes, a made video's frames over its
  // length, else 24. A frame is shown from its own
  // moment to the next one's, so the frame counted is the one on screen, and the one taken out.
  const grabVideo = () => s.grab ? els.get(s.grab.id)?.querySelector('video.dc-media') : null;
  const grabFps = video => { const read = Number(s.grab?.fps); if (read >= 1 && read <= 120) return read;
    const frames = result(byId(s.grab?.id))?.engine?.frames, fps = frames && video?.duration ? Math.round(frames / video.duration) : 0; return fps >= 8 && fps <= 120 ? fps : 24; };
  async function grabRate(id) { try { const fps = Number((await request(base() + '/clips', { ids: [id] }))?.items?.[id]?.fps); if (s.grab?.id === id && fps >= 1 && fps <= 120) { s.grab.fps = fps; grabShow(); } } catch { /* the guess above stays */ } }
  const grabFrame = video => { const fps = grabFps(video), total = Math.max(1, Math.round((video.duration || 0) * fps)); return { fps, total, at: Math.min(total - 1, Math.max(0, Math.floor(video.currentTime * fps + 1e-6))) }; };
  const clipReady = id => s.clipSpan?.id === id && Number.isFinite(s.clipSpan.from) && Number.isFinite(s.clipSpan.to) && s.clipSpan.to - s.clipSpan.from >= 0.2;
  const clipSpanText = id => { const span = s.clipSpan?.id === id ? s.clipSpan : null, at = value => Number.isFinite(value) ? value.toFixed(2) + tr('vwSec') : '—';
    return tr('vwSpan', { from: at(span?.from), to: at(span?.to) }); };
  function grabShow() { const video = grabVideo(), box = host?.querySelector('[data-dc-grab]'); if (!video || !box || !Number.isFinite(video.duration)) return;
    const { fps, total, at } = grabFrame(video), range = box.querySelector('[data-dc-grab-range]'), line = box.querySelector('[data-dc-grab-at]');
    if (line) line.textContent = tr('vwAt', { t: (at / fps).toFixed(2), n: at + 1, of: total });
    if (range) { range.max = String(total - 1); if (doc().activeElement !== range) range.value = String(at); range.style.setProperty('--p', (total > 1 ? at / (total - 1) * 100 : 100) + '%'); }
    const span = box.querySelector('[data-dc-grab-span]'); if (span) span.textContent = clipSpanText(s.grab.id);
    const go = box.querySelector('[data-dc-action="grab-clip"]'); if (go) go.disabled = !clipReady(s.grab.id); }
  function grabTo(frame) { const video = grabVideo(); if (!video || !Number.isFinite(video.duration)) return; video.pause(); const { fps, total } = grabFrame(video);
    video.currentTime = (Math.max(0, Math.min(total - 1, frame)) + 0.5) / fps; }
  // The card's video is held still on the frame and follows the strip; it is drawn anew when the card is, so it is found again each time.
  function grabHold(frame) { const video = grabVideo(); if (!video) return; video.pause(); video.loop = false;
    if (!video.dataset.frameHeld) { video.dataset.frameHeld = '1'; for (const type of ['seeked', 'loadedmetadata', 'timeupdate']) video.addEventListener(type, grabShow); }
    const go = () => { grabTo(frame ?? grabFrame(video).total - 1); grabShow(); }; if (Number.isFinite(video.duration) && video.readyState >= 1) go(); else video.addEventListener('loadedmetadata', go, { once: true }); }
  // Opening the strip makes room for it: the canvas moves up just enough for the card and the strip under it to be seen whole.
  function grabRoom() { const strip = host?.querySelector('[data-dc-grab]'), box = s.grab && geom.get(s.grab.id); if (!strip || strip.hidden || !box) return;
    const rect = viewport().getBoundingClientRect(), height = rect.height / ui(), top = toScreen(box.x, box.y)[1], bottom = toScreen(box.x, box.y + box.h)[1];
    const short = bottom + 12 + strip.offsetHeight + 12 - height, spare = top - 58 - 52; if (short <= 0) return;
    s.view.y -= Math.min(short, Math.max(0, spare)); applyView(); topKey = ''; paintTop(); }
  function paintGrab() { const box = host?.querySelector('[data-dc-grab]'); if (!box) return; const node = s.grab && byId(s.grab.id);
    if (!node || !s.picked.has(node.id) || s.picked.size !== 1 || media(node)?.kind !== 'video' || s.drag) { if (s.drag) { box.hidden = true; return; } for (const video of host.querySelectorAll('video[data-frame-held]')) { video.loop = true; delete video.dataset.frameHeld; } s.grab = null; s.clipSpan = null; box.hidden = true; box.innerHTML = ''; box.dataset.for = ''; return; }
    if (box.dataset.for !== node.id) { box.dataset.for = node.id;
      box.innerHTML = `<div class="dc-grab-head"><span class="dc-grab-title">${esc(tr('grabTitle'))}</span><span class="dc-grab-at" data-dc-grab-at></span><button type="button" class="dc-grab-x" data-dc-action="grab-close" aria-label="${esc(tr('grabClose'))}" title="${esc(tr('grabClose'))}">×</button></div>
        <div class="dc-grab-track"><button type="button" class="dc-grab-step" data-dc-action="grab-step" data-value="-1" aria-label="${esc(tr('vwPrevFrame'))}" title="${esc(tr('vwStepHint'))}">‹</button><input type="range" class="dc-grab-range" data-dc-grab-range min="0" max="1" step="1" value="1" aria-label="${esc(tr('grabTitle'))}"><button type="button" class="dc-grab-step" data-dc-action="grab-step" data-value="1" aria-label="${esc(tr('vwNextFrame'))}" title="${esc(tr('vwStepHint'))}">›</button></div>
        <div class="dc-grab-row">${button('grab-frame', tr('grabThis'), { cls: 'is-primary', value: node.id, title: tr('vwFrameHint') })}${button('grab-last', tr('grabLast'), { value: node.id, title: tr('vwLastHint') })}</div>
        <div class="dc-grab-piece"><span class="dc-grab-cap">${esc(tr('grabPiece'))}</span>${button('grab-in', tr('vwIn'), { value: node.id })}${button('grab-out', tr('vwOut'), { value: node.id })}<span class="dc-grab-span" data-dc-grab-span></span>${button('grab-clip', tr('grabClip'), { value: node.id, off: !clipReady(node.id), title: tr('vwClipHint') })}</div>`; }
    box.hidden = false; grabHold(s.grab.frame); }
  function paintViewer() { const box = host?.querySelector('[data-dc-viewer]'); if (!box) return; const node = s.viewing && byId(s.viewing), shown = node && media(node);
    if (!node || !shown) { s.viewing = ''; box.hidden = true; box.innerHTML = ''; return; }
    const { group, rows } = viewGroup(node), at = rows.findIndex(row => row.id === node.id), value = result(node), check = value?.check, used = cutsStarted(node);
    const now = steps().find(row => row.current)?.group, waits = group && now && now.id === group.id && paused()?.kind === 'approve';
    const sec = (label, text) => text ? `<section class="dc-vw-sec"><h4>${esc(label)}</h4><p>${esc(text)}</p></section>` : '';
    const pic = shown.kind === 'video' ? `<video class="dc-vw-media" src="${esc(shown.url)}" controls autoplay playsinline></video>` : `<img class="dc-vw-media" src="${esc(shown.url)}" alt="${esc(titleOf(node))}" draggable="false">`;
    box.hidden = false;
    box.innerHTML = `<div class="dc-vw" role="dialog" aria-modal="true" aria-label="${esc(titleOf(node))}"><div class="dc-vw-stage">${pic}
        ${rows.length > 1 ? `<button type="button" class="dc-vw-nav is-prev" data-dc-action="view-step" data-value="-1" title="${esc(tr('viewPrev'))}" aria-label="${esc(tr('viewPrev'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg></button><button type="button" class="dc-vw-nav is-next" data-dc-action="view-step" data-value="1" title="${esc(tr('viewNext'))}" aria-label="${esc(tr('viewNext'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg></button>` : ''}</div>
      <aside class="dc-vw-side"><div class="dc-vw-head"><span class="dc-vw-count">${esc(rows.length > 1 ? tr('viewCount', { n: at + 1, of: rows.length }) : '')}${group ? `${rows.length > 1 ? ' · ' : ''}${esc(group.name)}` : ''}</span><button type="button" class="dc-vw-close" data-dc-action="view-close" title="${esc(tr('viewClose'))}" aria-label="${esc(tr('viewClose'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>
        <h3>${esc(titleOf(node))}</h3>
        ${used.length ? sec(usedLabel(node), used.map(cut => 'C' + cut).join(' · ')) : ''}${sec(tr('intentLabel'), node.intent || '')}${sec(tr('seesLabel'), check?.sees ? (check.sees.length >= 690 && !/[.!?。]$/.test(check.sees.trim()) ? check.sees.trim() + '…' : check.sees) : '')}${check && check.note ? sec(tr(check.ok === false ? 'viewIssue' : 'viewChecked'), check.note) : ''}
        <div class="dc-vw-foot">${looksNow().some(row => row.id === node.id) ? `${button('look-choose', tr('lookChooseCard'), { value: node.id, cls: 'is-primary' })}<p class="dc-vw-hint">${esc(tr('lookChooseHint'))}</p>` : waits ? `${button('group-approve', tr('viewApprove', { name: group.name }), { value: group.id, cls: 'is-primary' })}<p class="dc-vw-hint">${esc(tr('viewApproveHint'))}</p>` : group?.approved && !group.approved.changed ? `<p class="dc-vw-hint is-ok">${esc(tr('viewApproved', { name: group.name }))}</p>` : ''}
          <p class="dc-vw-keys">${esc(tr('viewKeys'))}</p></div></aside></div>`;
    box.querySelector('.dc-vw-close')?.focus({ preventScroll: true }); }
  function viewStep(by) { const node = byId(s.viewing); if (!node) return; const { rows } = viewGroup(node), at = rows.findIndex(row => row.id === node.id);
    if (rows.length > 1) { s.viewing = rows[(at + by + rows.length) % rows.length].id; paintViewer(); } }
  // The cuts a shared picture starts (C2 · C5 · C7), so it can be told where it goes while it stands among what is being approved.
  // The stage group a card waits in, not approved yet (or changed since): its "checked" is the AI's look, not the person's yes.
  const pendingIn = node => s.board?.preset?.gated !== true && !(s.board?.groups || []).some(group => group.approved) ? null : (s.board?.groups || []).find(group => STAGE_GROUP.test(group.name || '') && group.nodeIds.includes(node.id) && !(group.approved && !group.approved.changed)) || null;
  // A drama's base picture made before the picture it follows (by the cuts they start) was made: it shows a moment that is no longer
  // there, so it is marked and not shown as checked. (The same rule as the app's: the shot of both stayed "AI OK" from before the
  // first cut's picture existed.)
  function behindOf(node) { if (s.board?.preset?.id !== 'drama' || node?.kind !== 'image') return null; const base = (s.board.groups || []).find(group => /^(?:기본 그림|Base pictures)$/.test(group.name || ''));
    const live = id => { const value = s.board.results?.[id]; return value?.status === 'done' && !value.earlier ? value : null; }; if (!base?.nodeIds.includes(node.id) || !live(node.id)) return null;
    const order = card => { const cuts = s.board.wires.filter(wire => wire.from === card.id).map(wire => byId(wire.to)).filter(row => row?.kind === 'video').map(row => /^\s*C(\d{1,3})([a-z]?)/i.exec(row.title || '')).filter(Boolean).map(m => Number(m[1]) + (m[2] ? (m[2].toLowerCase().charCodeAt(0) - 96) / 100 : 0)); return cuts.length ? Math.min(...cuts) : Infinity; };
    const mine = order(node), at = Date.parse(live(node.id).at || '') || 0;
    return base.nodeIds.map(byId).filter(row => row && row.id !== node.id && row.kind === 'image' && live(row.id) && order(row) < mine && (Date.parse(live(row.id).at || '') || 0) > at).sort((a, b) => order(b) - order(a))[0] || null; }
  const usedLabel = node => tr(pendingIn(node) ? 'usedInPending' : 'usedInLabel');
  function cutsStarted(node) { const cut = title => (/^\s*C(\d{1,3}[a-z]?)(?=$|[\s·:.]|-(?!\d))/i.exec(String(title || '')) || [])[1];
    return node.kind !== 'image' || cut(node.title) ? [] : [...new Set(s.board.wires.filter(wire => wire.from === node.id).map(wire => s.board.nodes.find(row => row.id === wire.to && row.kind === 'video')).map(row => row && cut(row.title)).filter(Boolean))]; }
  function mediaCard({ node, value, single, shown, size, inner, wait, marks, engineMark, from, fromShown, startLabel, baseOf, baseShown, takes, takesRow, open, madeSteps, after }) {
    const done = value?.status === 'done', failed = value?.status === 'failed', busy = Boolean(wait), checks = marks.filter(row => row !== engineMark), offs = checks.filter(([cls]) => cls === 'is-off');
    const seconds = node.kind === 'video' ? Number(value?.seconds || node.seconds) || 0 : 0;
    const kind = `<span class="dc-badge dc-tl">${ICON[node.kind]}${esc(node.kind === 'video' ? (seconds ? tr('secShort', { n: Math.round(seconds * 10) / 10 }) : tr('video')) : tr('image'))}</span>`;
    const state = busy ? null : failed ? ['is-bad', tr('stFailed')] : !done ? null : value.earlier ? ['is-soft', tr('markEarlier')] : offs.length ? ['is-warn', tr('stIssues', { n: offs.length })] : behindOf(node) ? ['is-warn', tr('stBehind')] : value.check?.ok || value.sound?.ok ? ['is-ok', tr(pendingIn(node) ? 'stCheckedPending' : 'stChecked')] : ['is-soft', tr('stDone')];
    const status = state ? `<span class="dc-badge dc-tr ${state[0]}" title="${esc(state[1])}"><i class="dc-dot"></i>${esc(state[1])}</span>` : '';
    const base = from || baseOf, baseImg = from ? fromShown : baseShown;
    const inset = !base ? '' : `<span class="dc-inset" title="${esc(from ? startLabel : tr('baseFrom', { t: titleOf(baseOf) }))}">${baseImg && baseImg.kind === 'image' ? `<img src="${esc(baseImg.url)}" alt="" loading="lazy" draggable="false">` : `<span class="dc-inset-ico">${ICON.video}</span>`}<em>${esc(tr(from ? (from.kind === 'video' ? 'insetFromEnd' : 'insetStart') : 'insetBase'))}</em></span>`;
    const takeChip = !takes.length ? '' : `<button type="button" class="dc-badge dc-br dc-badge-btn${open ? ' is-on' : ''}" data-dc-action="take-strip" data-value="${esc(node.id)}" title="${esc(tr('takesStripHint'))}">${esc(tr('takesChip', { n: takes.length + 1 }))}</button>`;
    const play = shown?.kind === 'video' && !busy ? `<button type="button" class="dc-play" data-dc-action="card-play" data-value="${esc(node.id)}" aria-label="${esc(tr('play'))}" title="${esc(tr('play'))}"><span class="dc-play-on">${PLAY}</span><span class="dc-play-off">${PAUSE}</span></button>` : '';
    // While it is being made, what it starts on is shown faintly behind the clock.
    const ghost = busy && !shown && baseImg?.kind === 'image' ? `<img class="dc-media dc-ghostpic" src="${esc(baseImg.url)}" alt="" draggable="false">` : '';
    const frame = `<div class="dc-frame${failed ? ' is-failed' : ''}${busy ? ' is-busy' : ''}" style="aspect-ratio:${(1 / shape(node)).toFixed(4)}">${ghost}${inner}${wait}${kind}${status}${busy || failed ? '' : inset}${busy ? '' : takeChip}${play}${done && shown ? viewButton(node) : ''}</div>`;
    const take = takeName(node), why = plain(node.intent || '');
    // Why the app took it again, or why this take was passed over: said on the card itself (in the making box alone nobody saw it).
    const reasons = list => [...new Set((list || []).flat())].map(reason => tr('why_' + reason)).join(', '), again = !done ? '' : Array.isArray(value.passedOver) ? tr('markPassedOver', { why: reasons(value.passedOver) || tr('why_none') }) : Array.isArray(value.retook) && value.retook.length ? tr('cardRetook', { why: reasons(value.retook) || tr('why_none') }) : '';
    const sentLine = !done || !Array.isArray(value.sent?.people) || !value.sent.people.length ? '' : tr('cardSent', { n: (value.sent.pictures || 0) + (value.sent.things || 0) + value.sent.people.reduce((sum, person) => sum + (person.views || []).length + (person.clothes ? 1 : 0), 0), list: [value.sent.pictures ? tr('sentPlace', { n: value.sent.pictures }) : '', value.sent.things ? tr('sentThing', { n: value.sent.things }) : '', ...value.sent.people.map(person => person.name + ' ' + [...(person.views || []).map(view => tr('sentView_' + view)), person.clothes ? tr('sentClothes_' + person.clothes) : ''].filter(Boolean).join('+'))].filter(Boolean).join(' · ') }) + (Array.isArray(value.sent.left) && value.sent.left.length ? ' · ' + tr('sentLeft', { list: value.sent.left.map(row => row.pictures ? tr('sentLeftPictures', { n: row.pictures }) : tr(row.what === 'clothes' ? 'sentLeftClothes' : 'sentLeftAll', { who: row.name })).join(', ') }) : '');
    const foot = `<div class="dc-foot"><div class="dc-foot-tx"><div class="dc-foot-title">${outdated(node).length ? `<span class="dc-outdated" title="${esc(tr('outdated', { from: outdated(node).map(titleOf).join(', ') }))}">↻</span>` : ''}${take ? `<span class="dc-take-no">${esc(take.no)}</span>` : ''}<span class="dc-title" data-dc-title title="${esc(titleOf(node))}">${esc(take?.base ?? titleOf(node))}</span></div>${why ? `<div class="dc-why" title="${esc(why)}">${esc(why)}</div>` : ''}${again ? `<div class="dc-why dc-again" title="${esc(again)}">${esc(again)}</div>` : ''}${done && Array.isArray(value.faceLaugh) && value.faceLaugh.length ? `<div class="dc-why dc-again" title="${esc(tr('cardFaceLaughHint'))}">${esc(tr('cardFaceLaugh', { who: value.faceLaugh.join(', ') }))}</div>` : ''}${done && Array.isArray(value.faceUnsure) && value.faceUnsure.length ? `<div class="dc-why dc-again" title="${esc(tr('cardFaceUnsureHint'))}">${esc(tr('cardFaceUnsure', { who: value.faceUnsure.join(', ') }))}</div>` : ''}${sentLine ? `<div class="dc-why dc-used" title="${esc(sentLine + ' — ' + tr('cardSentHint'))}">${esc(sentLine)}</div>` : ''}${cutsStarted(node).length ? `<div class="dc-why dc-used"><b>${esc(usedLabel(node))}</b> ${esc(cutsStarted(node).map(cut => 'C' + cut).join(' · '))}</div>` : ''}</div>${likenessBadge(value)}</div>`;
    // What is wrong, said as a person would say it (the marks keep what was heard and measured; the making box shows those).
    // (A joined video keeps its sound beds under `sound` too: only a check of what was heard is a check.)
    const sound = heardCheck(value) && !value.sound.ok ? tr(value.sound.issue === 'unexpected-speech' ? 'issueSpeech' : value.sound.issue === 'silent' ? 'issueSilent' : 'issueWords') : '', note = value?.check && !value.check.ok ? plain(value.check.note || '') : '';
    const told = [sound, note ? note[0].toUpperCase() + note.slice(1) : '', value?.startOff > 0.06 ? tr('issueStart') : '', value?.flicker > 1.3 ? tr('issueFlicker') : '',  value?.againLost ? tr('issueAgainLost') : '',
      node.sing && Number.isFinite(value?.sungAt) && Math.abs(value.sungAt - node.at) > .08 ? tr('issueMoved') : '', engineMark?.[0] === 'is-off' ? tr('issueSlow') : ''].filter(Boolean);
    const issue = done && offs.length ? `<div class="dc-issue" title="${esc((told.length ? told : offs.map(([, text]) => plain(text))).join('\n'))}"><span class="dc-issue-ico">!</span><span class="dc-issue-text">${esc(told[0] || plain(offs[0][1]))}</span>${offs.length > 1 ? `<b>+${offs.length - 1}</b>` : ''}</div>` : '';
    // What was found, for the making box: only once there is something in it.
    const sec = (label, html) => html ? `<section class="dc-sec"><h4>${esc(label)}</h4>${html}</section>` : '';
    const list = checks.length ? `<ul class="dc-checks">${checks.map(([cls, text]) => `<li class="${cls}"><i>${cls === 'is-ok' ? '✓' : cls === 'is-off' ? '!' : '·'}</i><span>${esc(plain(text))}</span></li>`).join('')}</ul>` : '';
    const meta = [engineMark ? plain(engineMark[1]) : '', size ? `${size[0]} × ${size[1]}` : ''].filter(Boolean);
    const detail = busy ? '' : [sec(tr('detChecks'), list), value?.check?.sees ? `<details class="dc-sec dc-seen"><summary>${esc(tr('seesLabel'))}</summary><p class="dc-prose">${esc(value.check.sees)}</p></details>` : '',
      sec(tr('detSteps'), madeSteps), sec(tr('detMade'), meta.length ? `<div class="dc-meta">${meta.map(text => `<span class="${engineMark && text === plain(engineMark[1]) && engineMark[0] === 'is-off' ? 'is-off' : ''}">${esc(text)}</span>`).join('')}</div>` : '')].join('');
    const gist = (offs.length ? told : [heardCheck(value) && value.sound.ok ? tr(value.sound.expected ? 'stHeard' : 'stQuiet') : '', engineMark ? plain(engineMark[1]) : '']).filter(Boolean).join(' · ');
    if (detail) cardDetails.set(node.id, `<details class="dc-result" data-dc-result><summary><span class="dc-state ${state?.[0] || ''}">${esc(state?.[1] || '')}</span><span class="dc-result-gist">${esc(gist)}</span></summary><div class="dc-result-in">${detail}</div></details>`); else cardDetails.delete(node.id);
    if (state) cardStates.set(node.id, `<span class="dc-state ${state[0]}"><i class="dc-dot"></i>${esc(state[1])}</span>`); else cardStates.delete(node.id);
    return `${frame}${foot}${issue}${takesRow ? `<div class="dc-takes is-open">${takesRow}</div>` : ''}${after}`;
  }
  function nodeInner(node, single) {
    const shown = node.kind === 'text' ? null : media(node), value = result(node), size = node.size || shown?.size;
    const fresh = node.kind === 'video' || node.kind === 'image';
    const head = fresh ? '' : `<div class="dc-head"><span class="dc-ico">${ICON[node.kind]}</span>${outdated(node).length ? `<span class="dc-outdated" title="${esc(tr('outdated', { from: outdated(node).map(titleOf).join(', ') }))}">↻</span>` : ''}${takeName(node) ? `<span class="dc-take-no">${esc(takeName(node).no)}</span>` : ''}<span class="dc-title" data-dc-title title="${esc(titleOf(node))}">${esc(takeName(node)?.base ?? titleOf(node))}</span>${likenessBadge(value)}${size ? `<span class="dc-size">${size[0]} × ${size[1]}</span>` : ''}</div>`;
    let body;
    // A character that already has its face stays in view while one more picture of them is made.
    const person = node.kind === 'character' && !node.casting, wait = working(node) && !person ? `<div class="dc-wait"><span class="dc-spin"></span><span data-dc-clock>${esc(tr(value.status))}</span></div>` : '';
    const empty = hint => `<div class="dc-empty">${ICON[node.kind]}<span>${esc(value?.status === 'failed' ? value.error || tr('failed') : hint)}</span></div>`;
    if (node.kind === 'text') body = `<textarea class="dc-words" data-dc-text spellcheck="false" placeholder="${esc(tr('textPlaceholder'))}">${esc(node.text || '')}</textarea>`;
    else if (songOf(node)) body = songStrip(node, songOf(node));
    else if (node.kind === 'audio') body = `${value?.status === 'done' && value.check && !value.check.ok ? `<p class="dc-note is-bad">${esc(tr('markOff', { note: value.check.note || '' }))}</p>` : ''}<div class="dc-snd${value?.status === 'failed' ? ' is-failed' : ''}">${shown ? player(shown.url, `<span class="dc-sound-kind">${esc(tr(node.mode === 'music' ? 'music' : node.mode === 'sound' ? 'soundFx' : 'voice'))}</span>`) : wait || empty(tr(node.mode === 'music' ? 'emptyMusic' : node.mode === 'sound' ? 'emptySoundFx' : 'emptyVoice'))}${shown ? wait : ''}</div>${node.mode === 'music' && value?.status === 'done' && s.board.preset?.id === 'mv' && !s.board.nodes.some(row => row.kind === 'video') && !s.asks.running.length ? `<div class="dc-voice-pick">${button('song-go', tr('songGo'), { cls: 'is-primary', value: node.id, title: tr('songGoHint') })}</div>` : ''}`; // (A candidate song is chosen from its own card, as a voice is.)
    // A character being cast: the faces made so far, to choose from.
    else if (node.kind === 'character' && node.casting) { const faces = value?.candidates || [], busy = working(node);
      body = `<div class="dc-cast">${faces.length || busy ? `<p class="dc-cast-hint">${esc(tr(faces.length ? 'castPick' : 'castMaking'))}</p><div class="dc-cast-faces">${faces.map(item => `<button type="button" class="dc-cast-face" data-dc-action="cast-look" data-value="${esc(node.id + '|' + item.assetId)}"><img src="${esc(asset(item.assetId))}" alt="" draggable="false">${item.model && CAST_MODELS[item.model] ? `<em class="dc-cast-model">${esc(CAST_MODELS[item.model])}</em>` : ''}<span>${esc(tr('castLookHint'))}</span></button>`).join('')}${busy ? `<span class="dc-cast-face is-wait"><span class="dc-spin"></span><span data-dc-clock>${esc(tr(value.status))}</span></span>` : ''}</div>${value?.status === 'failed' ? `<p class="dc-note is-bad">${esc(value.error || tr('failed'))}</p>` : ''}` : empty(tr('emptyCast'))}</div>`; }
    else { const inner = shown ? (shown.kind === 'video' ? `<video class="dc-media" src="${esc(shown.url)}#t=0.1" preload="metadata" playsinline loop muted></video>` : `<img class="dc-media" src="${esc(shown.url)}" alt="" draggable="false">`)
        : wait ? '' : empty(tr(node.kind === 'image' ? 'emptyImage' : node.mode === 'join' ? 'emptyJoin' : node.mode === 'motion' ? 'emptyMotion' : 'emptyVideo'));
      // One more picture of a chosen person waits for the person to say it is really them.
      const more = !person || value?.kind !== 'character' ? '' : value.view ? `<div class="dc-cast-view"><img src="${esc(asset(value.view.assetId))}" alt="" draggable="false"><p>${esc(tr('castViewAsk'))}</p><div class="dc-cast-row">${button('cast-approve', tr('castUse'), { value: value.view.assetId, cls: 'is-primary' })}${button('cast-discard', tr('castDrop'))}</div></div>`
        : working(node) ? `<div class="dc-cast-view is-wait"><span class="dc-spin"></span><span>${esc(tr('castViewMaking'))}${value?.views ? ` (${value.views.length}/4)` : ''}</span></div>` : value.status === 'failed' ? `<div class="dc-cast-view"><p class="dc-note is-bad">${esc(value.error || tr('failed'))}</p><div class="dc-cast-row">${button('cast-discard', tr('aiClose'))}</div></div>` : '';
      // The character's reference views, one small picture each: made or still being made; one left for the person to choose
      // in the Character menu is outlined. Each opens large.
      // The reference views are shown on the card only while a new character's views are being made or wait to be chosen; once
      // they are there the card shows the angle set (the canvas still takes the views it needs).
      const refs = !person || !(value?.viewing || (value?.review || []).length) ? '' : `<div class="dc-refs">${REF_VIEWS.map(role => { const picture = (node.pictures || []).find(item => item.view === role), making = working(node) && value?.viewing && !(value.views || []).includes(role), review = (value?.review || []).includes(role), score = value?.scores?.[role]?.filter(Number.isFinite).at(-1);
        // No words under them (they would not fit): the view, its score and whether it waits to be chosen show on hover and when opened.
        const named = tr('view_' + role) + (review ? ' · ' + tr('refReview') : Number.isFinite(score) && !making ? ' · ' + tr('refScore', { score: score.toFixed(2) }) : '');
        return `<figure class="dc-ref${review ? ' is-review' : ''}" title="${esc(named)}">${picture && !making ? `<button type="button" data-dc-action="ref-look" data-value="${esc(node.id + '|' + picture.assetId)}" aria-label="${esc(named)}"><img src="${esc(asset(picture.assetId, 'thumbnail'))}" alt="" loading="lazy" draggable="false"></button>` : `<span class="dc-ref-empty" aria-label="${esc(named)}">${making ? '<span class="dc-spin"></span>' : ''}</span>`}</figure>`; }).join('')}</div>`;
      // Their angle set, a second row under the reference views: the pictures a face turned toward someone is drawn from.
      const set = person ? angleSetOf(node.characterId) : null, angles = set?.pictures?.length ? `<div class="dc-refs dc-angle-refs" title="${esc(tr('angleRowHint'))}">${[...set.pictures].filter(row => row.target !== 0).sort((a, b) => a.target - b.target).map(row => `<figure class="dc-ref" title="${esc(angleName(row))}"><button type="button" data-dc-action="angle-look" data-value="${esc(node.id + '|' + row.file)}" aria-label="${esc(angleName(row))}"><img src="${esc(angleUrl(node.characterId, set, row.file))}" alt="" loading="lazy" draggable="false"></button></figure>`).join('')}</div>` : '';
      // The character's own voice (kept on the character, taken by every video they speak in): heard right on their card.
      const voice = person && ownVoice(node.characterId) ? `<div class="dc-cast-voice"><span title="${esc(tr('castVoice'))}">${ICON.audio}<b>${esc(tr('castVoice'))}</b></span>${player(`/api/canvas/voices/${encodeURIComponent(node.characterId)}`)}</div>` : '';
      const clothes = person ? `<p class="dc-cast-wear${node.wear ? '' : ' is-none'}" title="${esc(node.wear ? tr('wearCaption', { wear: node.wear }) : tr('wearNoneHint'))}">${esc(node.wear ? tr('wearCaption', { wear: node.wear }) : tr('wearNone'))}</p>` : '';
      // What whoever directed this found on looking at it and listening to it.
      const marks = value?.status !== 'done' || person ? [] : [value.earlier ? ['is-soft', tr('markEarlier')] : null,
        value.check ? [value.check.ok ? 'is-ok' : 'is-off', value.check.ok ? tr('markFine') : tr('markOff', { note: value.check.note || '' }).replace(/[:\s]+$/, '')] : null,
        heardCheck(value) ? [value.sound.ok ? 'is-ok' : 'is-off', value.sound.ok ? (value.sound.expected ? tr('markHeard', { heard: value.sound.heard }) : tr('markQuiet')) : tr(value.sound.issue === 'unexpected-speech' ? 'markSpeech' : value.sound.issue === 'silent' ? 'markSilent' : 'markWords', { heard: value.sound.heard })] : null,
        value.startOff > 0.06 ? ['is-off', tr('markStartOff')] : null, value.flicker > 1.3 ? ['is-off', tr('markFlicker')] : null, value.takes > 1 ? ['is-soft', tr('markTakes', { count: value.takes }) + (Array.isArray(value.retook) && value.retook.flat().length ? ' — ' + [...new Set(value.retook.flat())].map(reason => tr('why_' + reason)).join(', ') : '')] : null, Array.isArray(value.passedOver) ? ['is-soft', tr('markPassedOver', { why: value.passedOver.length ? value.passedOver.map(reason => tr('why_' + reason)).join(', ') : tr('why_none') })] : null, value.againLost ? ['is-off', tr('markAgainLost')] : null, value.cut && node.kind === 'audio' ? ['is-off', tr('markCut')] : null, node.sing && Number.isFinite(value.sungAt) && Math.abs(value.sungAt - node.at) > .08 ? ['is-off', tr('markMoved')] : null, value.toSong ? ['is-soft', tr('markToSong')] : null].filter(Boolean);
      // Where in its song a video sits is part of what the card is, made or not.
      let engineMark = null;
      // Which video model made it and how fast it ran: kept so that a slow run can be told from a long one.
      if (node.kind === 'video' && value?.engine?.model) { const run = value.engine, name = ({ 'fasth3-omni': 'FastH3 Omni', 'minimax-h3': 'MiniMax H3' }[run.model] || run.model) + (run.preset ? ' · ' + run.preset : ''); marks.push(engineMark = [run.slow ? 'is-off' : 'is-soft', tr(run.slow ? 'markEngineSlow' : 'markEngine', { model: name, steps: run.steps, sec: run.perStepSec }) + (run.slowRetried ? ' · ' + tr('markEngineRetried') : '') + (run.dynamicVram ? ' · ' + tr('markEngineDynamic') : '')]); }
      if (node.kind === 'video' && Number.isFinite(node.at)) marks.unshift(['is-soft', tr(node.sing ? 'markSongSing' : 'markSong', { at: clock(node.at) })]);
      { const cast = inheritedCast(node); if (cast.length === 1) marks.push(['is-soft', tr('castTaken', { name: titleOf(cast[0]) })]); else if (cast.length > 1) marks.push(['is-soft', tr('castTaken', { name: cast.map(titleOf).join(', ') })]); }
      if (node.kind === 'video' && node.mode === 'motion' && motionSeveral(motionLook(node))) marks.push(['is-off', tr('motionSeveral')]);
      const verdict = marks.length ? `<div class="dc-marks">${marks.map(([cls, text]) => `<span class="dc-mark ${cls}" title="${esc(text)}">${esc(text)}</span>`).join('')}</div>` : '';
      // What the card is to show, and what was seen in it when it was looked at: the two things it is judged by, kept on the card.
      // The cuts a shared picture starts, so it can be told where it goes while it stands among the pictures being approved.
      const usedIn = cutsStarted(node);
      const notes = (usedIn.length ? `<p class="dc-intent dc-used"><b>${esc(tr('usedInLabel'))}</b>${esc(usedIn.map(cut => 'C' + cut).join(' · '))}</p>` : '') + (node.intent && !voiceCandidate(node) ? `<p class="dc-intent" title="${esc(node.intent)}"><b>${esc(tr('intentLabel'))}</b>${esc(node.intent)}</p>` : '') + (value?.check?.sees ? `<p class="dc-sees" title="${esc(value.check.sees)}"><b>${esc(tr('seesLabel'))}</b>${esc(value.check.sees)}</p>` : '');
      // A voice candidate (a video of one character alone saying a line) shows how to choose it on the card itself.
      const speaker = voiceCandidate(node), what = speaker ? (node.intent || (String(node.prompt || '').match(/voice:\s*([^.]+)/i) || [])[1] || '') : '', chosen = speaker && s.voiceKept?.[speaker.characterId] === node.id, pick = speaker && value?.status === 'done' ? `<div class="dc-voice-pick">${what ? `<p class="dc-voice-what">${esc(what)}</p>` : ''}${chosen ? `<span class="dc-voice-chosen">${esc(tr('voiceChosen', { name: titleOf(speaker) }))}</span>` : button('voice-keep', tr(s.voicePicking === node.id ? 'voiceSaving' : 'voicePick', { name: titleOf(speaker) }), { cls: 'is-primary', value: node.id, title: tr('voiceKeepHint') })}</div>` : '';
      // An earlier take can be put back in use from the card itself: it goes up into the card it was a take of, and what that card
      // held comes down here. (The person chose it: it counts as passed, whatever was measured or judged.)
      const useIt = !speaker && value?.earlier && value.status === 'done' ? `<div class="dc-voice-pick">${button('take', tr('useTake'), { cls: 'is-primary', value: node.id, title: tr('useTakeHint') })}</div>` : '';
      // What a cut's video starts on, said on every video the same way: a picture from the made-here column, the cut's own picture
      // above it, or the last moment of the cut before. (Some columns had their picture above the video and some had none, and
      // nobody could tell what C1 or C5 started on.)
      const cutOf = row => /^\s*C(\d{1,3}[a-z]?)\b/i.exec(row?.title || '')?.[1]?.toLowerCase() || '';
      const from = node.kind === 'video' && node.mode !== 'join' ? inputs(node).find(row => !result(row)?.earlier && (row.kind === 'image' || row.kind === 'video' && row.mode !== 'join')) : null, fromShown = from && media(from);
      const startLabel = !from ? '' : tr(from.kind === 'video' ? 'startFromEnd' : cutOf(from) && cutOf(from) === cutOf(node) || s.board.groups.some(group => /^\s*C\d/i.test(group.name || '') && group.nodeIds.includes(node.id) && group.nodeIds.includes(from.id)) ? 'startFromAbove' : 'startFromCard', { t: titleOf(from) });
      const start = !from ? '' : `<div class="dc-start" title="${esc(titleOf(from))}">${from.kind === 'image' && fromShown ? `<img src="${esc(fromShown.url)}" alt="" loading="lazy" draggable="false">` : `<span class="dc-start-ico">${ICON.video}</span>`}<span>${esc(startLabel)}</span></div>`;
      // How the picture was made, step by step (the place, each person put in, a face put right, the colours matched): small, in order.
      const stepUrl = row => row.fileId ? `${base()}/files/${encodeURIComponent(row.fileId)}` : row.assetId ? asset(row.assetId) : row.promptId ? `/api/comfy/environments/${encodeURIComponent(s.board.environmentId)}/output?promptId=${encodeURIComponent(row.promptId)}&index=${Number(row.index) || 0}` : '';
      const stepName = label => { const [kind, who] = String(label || '').split(':'); return tr('made_' + kind, { who: who || '' }); };
      const madeSteps = node.kind === 'image' && value?.status === 'done' && Array.isArray(value.steps) && value.steps.length > 1 ? `<div class="dc-made" title="${esc(tr('madeHint'))}"><span class="dc-made-label">${esc(tr('madeLabel'))}</span>${value.steps.map((row, at) => `${at ? '<i class="dc-made-arrow">›</i>' : ''}<span class="dc-made-step" data-dc-take-peek="step" data-dc-peek-src="${esc(stepUrl(row))}" data-dc-peek-label="${esc(stepName(row.label))}" title="${esc(stepName(row.label))}"><img src="${esc(stepUrl(row))}" alt="" loading="lazy" draggable="false"><em>${esc(stepName(row.label))}</em></span>`).join('')}</div>` : '';
      // A picture made from another picture says so, the same way as a video says what it starts on, also when its steps were not kept.
      const baseOf = node.kind === 'image' && !madeSteps ? inputs(node).find(row => row.kind === 'image' && !result(row)?.earlier) : null, baseShown = baseOf && media(baseOf);
      const baseLine = !baseOf ? '' : `<div class="dc-start" title="${esc(titleOf(baseOf))}">${baseShown ? `<img src="${esc(baseShown.url)}" alt="" loading="lazy" draggable="false">` : ''}<span>${esc(tr('baseFrom', { t: titleOf(baseOf) }))}</span></div>`;
      const takes = takesOf(node), open = s.takeStrips.has(node.id), takesRow = !takes.length || !open ? '' : `<div class="dc-takes-row">${takes.map(row => { const m = media(row), v = result(row), off = v?.check && !v.check.ok, tip = `${tr('takesNo', { n: takeNo(row) })}${v?.check?.note ? ' · ' + v.check.note : ''}`;
        return `<button type="button" class="dc-take${off ? ' is-off' : ''}" data-dc-action="take-look" data-value="${esc(row.id)}" data-dc-take-peek="${esc(row.id)}" title="${esc(tip)}">${m ? (m.kind === 'video' ? `<video src="${esc(m.url)}#t=0.1" preload="metadata" muted playsinline></video>` : m.kind === 'image' ? `<img src="${esc(m.url)}" alt="" loading="lazy" draggable="false">` : `<span class="dc-take-sound">${ICON.audio}</span>`) : ''}<b class="dc-take-n">${takeNo(row)}</b></button>`; }).join('')}</div>`;
      const strip = !takes.length ? '' : `<div class="dc-takes${open ? ' is-open' : ''}">${button('take-strip', `${tr('takesStrip', { n: takes.length })} ${open ? '▾' : '▸'}`, { value: node.id, cls: 'dc-takes-toggle', title: tr('takesStripHint') })}${takesRow}</div>`;
      if (fresh) body = mediaCard({ node, value, single, shown, size, inner, wait, marks, engineMark, from, fromShown, startLabel, baseOf, baseShown, takes, takesRow, open, madeSteps, after: `${pick}${useIt}${angles}${refs}${voice}${clothes}${more}` });
      else body = `<div class="dc-frame${value?.status === 'failed' && !person ? ' is-failed' : ''}" style="aspect-ratio:${(1 / shape(node)).toFixed(4)}">${inner}${wait}${person ? head.replace('class="dc-head"', 'class="dc-head dc-cname"') : ''}${value?.status === 'done' && media(node) && ['image', 'video'].includes(node.kind) ? viewButton(node) : ''}</div>${start}${baseLine}${madeSteps}${strip}${pick}${useIt}${verdict}${notes}${angles}${refs}${voice}${clothes}${more}`; }
    // The name sits inside the card (on the face, for a character), as on picture and video cards.
    return `<div class="dc-body">${person ? '' : head}${body}</div>${!TAKES[node.kind].length || holds(node) ? '' : `<button type="button" class="dc-port dc-in" data-dc-port="in" aria-label="${esc(tr('addInput'))}">+</button>`}<button type="button" class="dc-port dc-out" data-dc-port="out" aria-label="${esc(tr('addNext'))}">+</button>`;
  }
  // A text card grows with its words up to a height, and scrolls inside beyond it: a script of twenty lines would otherwise
  // run a card a metre down the canvas and push everything after it out of place.
  const TEXT_TALL = 320, growText = area => { area.style.height = 'auto'; const full = area.scrollHeight; area.style.height = Math.max(120, Math.min(TEXT_TALL, full)) + 'px'; area.classList.toggle('is-long', full > TEXT_TALL); };
  // Tidying: earlier takes are folded away until asked for, and a folded group stands as one small tile. Nothing is removed by either.
  let takesFor = '', takesOpen = false;
  const takesShown = () => { if (takesFor !== s.board.id) { takesFor = s.board.id; try { takesOpen = storage?.getItem('awiw.director.canvas.takes.' + takesFor) === 'shown'; } catch { takesOpen = false; } } return takesOpen; };
  const earlierTakes = () => s.board.nodes.filter(node => result(node)?.earlier && result(node).status === 'done');
  const tucked = node => !(viewingSource && s.picked.has(node.id)) && Boolean(result(node)?.earlier && result(node).status === 'done' && !takesShown() || s.board.groups.some(group => group.folded && group.nodeIds.includes(node.id)));
  // (Worked out once per painting, not once per card.)
  let unusedMemo = null; const unusedSet = () => { if (!unusedMemo || unusedMemo.board !== s.board || unusedMemo.rev !== s.board.revision || unusedMemo.wires !== s.board.wires.length) unusedMemo = { board: s.board, rev: s.board.revision, wires: s.board.wires.length, ids: new Set(unusedCards().map(node => node.id)) }; return unusedMemo.ids; };
  function paintNodes(force = false) {
    const holder = layer(), keep = new Set(); if (!holder || !s.board) return;
    for (const id of [...s.picked]) { const node = byId(id); if (node && tucked(node)) s.picked.delete(id); }
    for (const node of s.board.nodes) { keep.add(node.id); let el = els.get(node.id);
      if (!el) { el = doc().createElement('div'); el.dataset.id = node.id; holder.append(el); els.set(node.id, el); }
      const single = s.picked.size === 1 && s.picked.has(node.id), shown = node.kind === 'text' ? null : media(node), value = result(node);
      const key = JSON.stringify([s.board.wires.filter(wire => wire.from === node.id).map(wire => wire.to + ':' + (byId(wire.to)?.title || '')).join(','), JSON.stringify(value?.steps || null), ['video', 'image'].includes(node.kind) ? inputs(node).map(row => row.id + ':' + (media(row)?.key || '')).join(',') : 0, s.takeStrips.has(node.id), takesOf(node).map(row => row.id + ':' + (media(row)?.key || '')).join(','), node.kind === 'audio' && node.mode === 'music' ? [s.asks.running.length, s.board.nodes.some(row => row.kind === 'video'), s.board.preset?.id] : 0, Boolean(value?.earlier), value?.engine?.perStepSec, s.voicePicking === node.id, s.voiceKept && Object.values(s.voiceKept).includes(node.id), node.intent, node.kind, s.editing === node.id ? 0 : node.title, node.size, shown?.key, value?.status, value?.error, value?.face?.score, value?.face?.angle, JSON.stringify(value?.drawnFrom || null), node.ratio, node.mode, value?.againLost, value?.flicker, value?.startOff, value?.sound?.issue, JSON.stringify(value?.engine || null), value?.seconds, node.seconds, node.prompt, node.casting, (value?.candidates || []).length, (value?.views || []).length, (node.pictures || []).length, value?.view?.assetId, node.kind === 'character' && node.wear, node.kind === 'character' && ownVoice(node.characterId), value?.check, value?.sound?.ok, value?.sound?.heard, value?.earlier, value?.takes, JSON.stringify(value?.retook || null), JSON.stringify(value?.passedOver || null), JSON.stringify(value?.faceUnsure || null), value?.cut, node.at, node.sing, node.intent, value?.toSong, songOf(node) ? [node.w, songOf(node).seconds, songOf(node).timing, (songOf(node).lines || []).map(line => [line.from, line.to]), cutsOf(node).map(cut => [cut.id, cut.at, cut.sing, cut.title, made(cut)])] : 0]);
      // The card takes its place and width first: a text is measured at the width it is really shown at.
      { const playing = el.querySelector('video.dc-media[controls]'); if (playing && !s.picked.has(node.id)) { playing.pause(); playing.controls = false; playing.muted = true; } }
      el.className = `dc-node dc-${node.kind}${node.kind === 'video' || node.kind === 'image' ? ' is-media' : ''}${el.querySelector('video.dc-media[controls]') ? ' has-controls' : ''}${unusedSet().has(node.id) ? ' is-unused' : ''}${s.picked.has(node.id) ? ' is-picked' : ''}${working(node) ? ' is-working' : ''}${stageTarget(node.id) ? ' is-stage-target' : ''}`; el.dataset.stageMark = tr('stageMark');
      el.style.left = node.x + 'px'; el.style.top = node.y + 'px'; el.style.width = node.w + 'px'; el.classList.toggle('is-narrow', node.w < 300); el.hidden = tucked(node);
      if (el.dataset.key !== key || force && !el.contains(doc().activeElement)) { el.dataset.key = key; el.innerHTML = nodeInner(node, single); el.classList.remove('has-controls'); const area = el.querySelector('[data-dc-text]'); if (area) growText(area); if (songOf(node)) drawSong(el, node); } }
    for (const [id, el] of els) if (!keep.has(id)) { el.remove(); els.delete(id); geom.delete(id); }
    for (const [id, row] of players) if (!keep.has(id)) { row.audio.pause(); players.delete(id); }
    measure(); paintWires(); paintPlaying();
  }
  function measure() { for (const node of s.board.nodes) { const el = els.get(node.id); if (el && !el.hidden) geom.set(node.id, { x: node.x, y: node.y, w: node.w, h: el.offsetHeight || 200 }); else geom.delete(node.id); } paintGroups(); paintSongRows(); keepHeights(); }
  // A preset lays its cards out by how tall each stands: the screen tells it (a card's notes and marks make it taller than its
  // picture), and when a card has grown or shrunk the layout is done again — so no card stands over the one under it.
  // (Laid out again once the heights have settled, and always after the last change: a card's takes opened and closed again
  // within a few seconds used to leave the layout opened — the second change was dropped, not put off.)
  let heightsAt = 0, heightsTimer = 0;
  // (Only the window being looked at keeps heights: two windows on one canvas, each drawing its cards a little differently,
  // wrote their heights over each other's and the cards went up and down by themselves.)
  // A window still running the app as it was before an update draws its cards a little differently (a line added since is
  // missing) and would keep writing its heights over the new ones: the cards under it went up and down at every click.
  // It knows itself from the build's list of files, stops keeping heights and asks to be opened again.
  let buildOld = false, buildAt = 0;
  async function checkBuild() { if (buildOld || Date.now() - buildAt < 30000) return buildOld; buildAt = Date.now();
    const mine = /\/public\/app\/chunks\/[^/?#]+\.js/.exec(String(import.meta.url || ''))?.[0]; if (!mine) return false;
    try { const list = await (await fetch('/public/app/manifest.json', { cache: 'no-store' })).text(); if (list.includes('/app/chunks/')) buildOld = !list.includes(mine); } catch { return false; }
    if (buildOld) { const bar = host?.querySelector('[data-dc-stale]'); if (bar) { bar.hidden = false; bar.innerHTML = `<span>${esc(tr('staleBuild'))}</span><button type="button" class="dc-btn is-primary" data-dc-action="stale-reload">${esc(tr('staleReload'))}</button>`; } }
    return buildOld; }
  function keepHeights() { if (viewingSource || !s.board?.preset?.id || s.drag || buildOld) return; const page = globalThis.document; if (page && (page.visibilityState !== 'visible' || (typeof page.hasFocus === 'function' && !page.hasFocus()))) return; let changed = false;
    for (const node of s.board.nodes) { const box = geom.get(node.id); if (!box || !(box.h >= 40)) continue; if (Math.abs((node.mh || 0) - box.h) > 12) changed = true; }
    if (!changed) return; clearTimeout(heightsTimer);
    // (The heights are written only once the window knows it is not an old one: written first, they went out with the next save.)
    heightsTimer = setTimeout(async () => { heightsAt = Date.now(); if (!s.board || s.drag || await checkBuild()) return; let wrote = false;
      for (const node of s.board.nodes) { const box = geom.get(node.id); if (box && box.h >= 40 && Math.abs((node.mh || 0) - box.h) > 12) { node.mh = Math.round(box.h); wrote = true; } } if (!wrote) return; touch(); void flush().then(() => request(base() + '/apply', { ops: [{ op: 'arrange' }], quiet: true })).then(() => reloadBoard()).catch(() => {}); }, Math.max(500, 1500 - (Date.now() - heightsAt))); }
  // Where a stage group stands, on a tag just above its frame (it moves with the group and keeps its size whatever the zoom):
  // waiting for approval, changed since approved, approved, or to come. The bar above the canvas says the same, but nobody
  // new to the canvas could tell from a green frame alone what was asked of them.
  // Where a stage stands, as a dot above its group, kept at screen size whatever the zoom: the stage that waits for the person
  // hops now and then; pressed, it opens into its buttons (approve, say what to change, make again), and anything else —
  // a press elsewhere, moving or zooming the canvas, Esc — closes it again. A stage that is done is a small green dot that
  // opens into "take the approval back". Only one stage waits at a time (an approved stage that changed becomes the one).
  function stageTag(group) { const rows = steps(), at = rows.findIndex(row => row.group?.id === group.id); if (at < 0) return '';
    const row = rows[at], kind = row.done ? 'done' : row.current ? (group.approved?.changed ? 'changed' : 'wait') : 'later'; if (kind === 'later') return '';
    const label = row.key === 'voices' ? tr(kind === 'done' ? 'stageTag_voicesDone' : 'stageTag_voices') : tr('stageTag_' + kind);
    const acts = kind === 'done' ? (group.approved ? button('group-unapprove', tr('groupUnapprove'), { value: group.id, cls: 'dc-gtag-go dc-gtag-undo' }) : '')
      : row.key === 'voices' ? `<span class="dc-gtag-hint">${esc(tr('stageTagVoicesHint'))}</span>`
      : `${button('group-approve', tr('groupApprove'), { value: group.id, cls: 'dc-gtag-go' })}${button('group-revise', tr('groupRevise'), { value: group.id, cls: 'dc-gtag-go' })}${['pictures', 'places', 'props'].includes(row.key) ? button('group-redo', tr('groupRedo'), { value: group.id, cls: 'dc-gtag-go' }) : ''}`;
    // (Drawn closed always; setDots opens the one that is open, so a repaint that changes nothing else leaves the pill as it is.)
    return `<div class="dc-gtag is-${kind}" data-dc-gtag="${esc(group.id)}"><div class="dc-gtag-pill"><button type="button" class="dc-gtag-dot" data-dc-action="stage-dot" data-value="${esc(group.id)}" aria-expanded="false" aria-label="${esc(label)}" title="${esc(label)}"></button><div class="dc-gtag-panel" inert><span class="dc-gtag-label">${esc(label)}</span>${acts}</div></div></div>`; }
  // The dot opens by growing into a pill as wide as its buttons (the buttons fade in once it has room), and closes the other way
  // round; the pill is measured, as a width cannot be eased to "as wide as it needs". A repaint keeps an open pill open, at once.
  function setDots(instant = false) { for (const tag of host?.querySelectorAll('[data-dc-gtag]') || []) { const open = tag.dataset.dcGtag === s.dotOpen, pill = tag.querySelector('.dc-gtag-pill'), panel = tag.querySelector('.dc-gtag-panel'), dot = tag.querySelector('.dc-gtag-dot');
      if (instant) tag.classList.add('is-still'); tag.classList.toggle('is-open', open); dot?.setAttribute('aria-expanded', String(open)); if (panel) panel.inert = !open;
      if (pill) pill.style.width = open && panel ? `${Math.ceil(panel.scrollWidth + 30)}px` : '';
      if (instant) requestAnimationFrame(() => requestAnimationFrame(() => tag.classList.remove('is-still'))); } }
  function closeDots() { s.dotOpen = ''; setDots(); }
  function paintGroups() { const holder = host?.querySelector('[data-dc-groups]'); if (!holder) return;
    // Drawn again only when something in it changed: a pill opening or closing is left to finish its movement.
    // A picture a cut starts on stands in that cut's column and stays in the group it was approved in: that group's box is drawn
    // round what is still its own (else the box of the places ran across every column).
    const cutGroup = group => /^\s*C\d{1,3}[a-z]?\b/i.test(group.name || ''), inCut = new Set(s.board.groups.filter(cutGroup).flatMap(group => group.nodeIds));
    const html = s.board.groups.map(group => { const boxes = group.nodeIds.filter(id => cutGroup(group) || !inCut.has(id)).map(id => geom.get(id)).filter(Boolean);
      if (group.folded) { const rows = group.nodeIds.map(byId).filter(Boolean); if (!rows.length) return '';
        return `<div class="dc-group is-folded" data-dc-group="${esc(group.id)}" style="left:${Math.min(...rows.map(row => row.x))}px;top:${Math.min(...rows.map(row => row.y))}px">${stageTag(group)}<span class="dc-group-name" data-dc-group-name>${esc(group.name || tr('group'))}</span><span class="dc-group-count">${esc(tr('groupCount', { count: rows.length }))}</span>${button('group-fold', tr('groupOpen'), { value: group.id, cls: 'dc-ghost' })}</div>`; }
      if (!boxes.length) return '';
      // A stage group's header holds its buttons on one row: the box is at least as wide as that row.
      const left = Math.min(...boxes.map(box => box.x)) - 22, right = Math.max(...boxes.map(box => box.x + box.w)) + 22, top = Math.min(...boxes.map(box => box.y)) - 46, bottom = Math.max(...boxes.map(box => box.y + box.h)) + 22;
      return `<div class="dc-group" data-dc-group="${esc(group.id)}" style="left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px">${stageTag(group)}<div class="dc-group-head"><span class="dc-group-name" data-dc-group-name>${esc(group.name || tr('group'))}</span>${button('group-fold', tr('groupFold'), { value: group.id, cls: 'dc-group-fold' })}</div></div>`; }).join(''); if (html === holder.dcHtml) return; holder.innerHTML = html; holder.dcHtml = html; if (s.dotOpen) setDots(true); }
  // A stage of a preset's work (its direction; the pictures made for it) is approved by the person as a whole, or changed
  // within itself: approving goes on to the next stage; a change asked for there touches that group alone.
  const STAGE_GROUP = /^(?:연출|Direction|장소|Places|소품|Props|기본 그림|Base pictures|생성된 장소|Made here)$/, BASE_GROUP = /^(?:기본 그림|Base pictures|생성된 장소|Made here)$/;
  // What the person approves in a stage group: in the direction, all of it; among the made pictures, those a cut's video
  // begins on (the others there are what they were cut or made from). Those are marked on the canvas.
  const stageTargets = group => { const ids = group.nodeIds.filter(byId); if (/^(?:소리|Sound)$/.test(group.name || '')) return ids.filter(id => voiceCandidate(byId(id))); if (!BASE_GROUP.test(group.name || '')) return ids;
    const used = ids.filter(id => s.board.wires.some(wire => wire.from === id && !ids.includes(wire.to) && ['video', 'image'].includes(byId(wire.to)?.kind) && !result(byId(wire.to))?.earlier));
    // A picture only cut out of another (a nearer view, one person out of both) follows from it: what is approved is the
    // picture it was cut from — the picture of both comes first, and the near ones come out of it.
    const cutOnly = node => node.close === true || node.carry === true || Boolean(node.cut) || result(node)?.cut === true;
    const root = id => { let at = byId(id); for (let hop = 0; at && cutOnly(at) && hop < 8; hop += 1) { const from = s.board.wires.filter(wire => wire.to === at.id).map(wire => byId(wire.from)).find(row => row?.kind === 'image' && ids.includes(row.id)); if (!from) break; at = from; } return at?.id; };
    return [...new Set(used.map(root).filter(Boolean))]; };
  // A preset's work in its stages, shown once above the canvas: the direction, the base pictures, the videos, the joining.
  // Each stage is done, current or to come; only the current one has its buttons. A stage is pointed to by its group:
  // choosing it brings that group into view, and the cards it asks to approve are marked there.
  // (A drama's places are a stage of their own, in "장소", before its base pictures; a music video's are "생성된 장소".)
  const STEP_GROUPS = { sound: /^(?:사운드|Soundtrack)$/, direction: /^(?:연출|Direction)$/, voices: /^(?:소리|Sound)$/, pictures: BASE_GROUP, places: /^(?:생성된 장소|Made here)$/, props: /^(?:소품|Props)$/ };
  // (A short laid out by the new shorts preset is made the way a scene is: its places and its clothes are stages of their own.)
  const sceneLike = () => s.board?.preset?.id === 'drama' || s.board?.preset?.id === 'shorts' && s.board.preset.options?.way === 'reference';
  const stepRe = key => key === 'places' && sceneLike() ? /^(?:장소|Places)$/ : STEP_GROUPS[key];
  // A short's cut pictures stand each in its own cut's column, in no group of their own: their stage is approved as the
  // pictures it holds now ("stage:pictures"), noted on the board.
  const stagePictures = () => { if (!['shorts', 'mv', 'film'].includes(s.board?.preset?.id)) return null;
    const ids = [...new Set(s.board.nodes.filter(node => node.kind === 'video' && node.mode !== 'join' && /^C\d/.test(node.title || '') && !result(node)?.earlier).flatMap(cut => s.board.wires.filter(wire => wire.to === cut.id).map(wire => byId(wire.from)).filter(node => node?.kind === 'image' && !result(node)?.earlier && /^C\d/.test(node.title || '')).map(node => node.id)))];
    return ids.length ? { id: 'stage:pictures', name: tr('stagePicturesName'), nodeIds: ids, approved: s.board.stages?.pictures || null, virtual: true } : null; };
  // (A music video has the places made here as a stage of their own, approved before any cut picture; its pictures stage is
  // the cuts' pictures.)
  const stepGroup = key => !STEP_GROUPS[key] ? null : key === 'pictures' && ['mv', 'film'].includes(s.board?.preset?.id) ? stagePictures() : (s.board?.groups || []).find(group => stepRe(key).test(group.name || '')) || (key === 'pictures' ? stagePictures() : null);
  const findGroup = id => (s.board?.groups || []).find(row => row.id === id) || (id === 'stage:pictures' ? stagePictures() : null);
  // Each preset's stages: the common ones (direction, voices, base pictures, videos, joining) and its own — a music video
  // begins with its song, a film with its faces. A stage with a group waits for the person's approval there; the others
  // are done when what they make is made, and choosing them brings their cards into view.
  const PRESET_STEPS = { drama: ['direction', 'voices', 'places', 'props', 'pictures', 'videos', 'join'], shorts: ['direction', 'voices', 'pictures', 'videos', 'join'], mv: ['song', 'direction', 'places', 'pictures', 'videos', 'join'], film: ['direction', 'faces', 'voices', 'places', 'pictures', 'videos', 'sound', 'join'] };
  function steps() { const keys = s.board?.preset?.id === 'shorts' && sceneLike() ? ['direction', 'voices', 'places', 'props', 'videos', 'join'] : PRESET_STEPS[s.board?.preset?.id]; if (!keys) return [];
    // (A short is approved once — its direction; what changed since needs no new approval, and its places and clothes have none: they are done when made.)
    const once = s.board?.preset?.id === 'shorts', approved = key => { const group = stepGroup(key); return Boolean(group?.approved && (once || !group.approved.changed)); }, live = node => !result(node)?.earlier, made = node => result(node)?.status === 'done';
    const madeAll = group => { const cards = group.nodeIds.map(byId).filter(node => node && ['image', 'video'].includes(node.kind) && live(node)); return { done: cards.length > 0 && cards.every(made), ids: cards.map(node => node.id), unready: true }; };
    const join = s.board.nodes.find(node => node.kind === 'video' && node.mode === 'join' && live(node) && !/^C\d/.test(node.title || ''));
    // The shots are what the joining card joins; before there is one, the videos titled as shots (C3, S1-2) or set on the song.
    const joined = join ? s.board.wires.filter(wire => wire.to === join.id).map(wire => byId(wire.from)).filter(node => node?.kind === 'video' && live(node)) : [];
    const cuts = joined.length ? joined : s.board.nodes.filter(node => node.kind === 'video' && node.mode !== 'join' && live(node) && (/^(?:C\d|S\d)/.test(node.title || '') || Number.isFinite(node.at)));
    const pictures = [...new Set(cuts.flatMap(cut => s.board.wires.filter(wire => wire.to === cut.id).map(wire => byId(wire.from)).filter(node => node?.kind === 'image' && live(node))))];
    // The voices come right after the direction: a character who speaks and has no voice of their own gets one, chosen by ear,
    // before anything is drawn. The step is there only while someone still has none (or their candidates are on the canvas).
    const cast = s.board.nodes.filter(node => node.kind === 'character' && node.characterId && !node.casting), voiceless = cast.filter(node => !ownVoice(node.characterId)), candidates = s.board.nodes.filter(voiceCandidate);
    const songs = s.board.nodes.filter(node => node.kind === 'audio' && node.mode === 'music'), casting = s.board.nodes.filter(node => node.kind === 'character' && node.casting);
    const STEP = {
      // (A board laid out before stages were approved has no direction group: its direction is done once anything is drawn.)
      direction: () => ({ done: stepGroup('direction') ? approved('direction') : pictures.some(made) || cuts.some(made) }),
      voices: () => voiceless.length || candidates.length ? { done: !voiceless.length, ids: candidates.map(node => node.id) } : null,
      // (A drama's places wait for the person only while one was made here to look at; spots brought in as they are need nothing.)
      places: () => { const group = stepGroup('places'); if (!group) return null; if (once) return group.nodeIds.some(id => made(byId(id) || {})) ? madeAll(group) : null; if (!sceneLike()) return { done: approved('places') }; return group.nodeIds.some(id => made(byId(id) || {})) ? { done: approved('places') || approved('pictures') } : null; },
      // (The things of the scene — what people wear, what they hold — wait for the person once one is made.)
      props: () => { const group = stepGroup('props'); return group && group.nodeIds.some(id => made(byId(id) || {})) ? (once ? madeAll(group) : { done: approved('props') }) : null; },
      // (Cut pictures are approved together once every one is made: while some are still to be made there is nothing to approve yet.)
      pictures: () => stepGroup('pictures')?.virtual && !(pictures.length && pictures.every(made)) ? { done: false, ids: pictures.map(node => node.id), unready: true } : stepGroup('pictures') ? { done: approved('pictures') } : { done: pictures.length > 0 && pictures.every(node => made(node) && result(node)?.check?.ok !== false), ids: pictures.map(node => node.id) },
      videos: () => ({ done: cuts.length > 0 && cuts.every(made), ids: cuts.map(node => node.id) }),
      join: () => ({ done: Boolean(join && made(join)), ids: join ? [join.id] : [] }),
      // The film's sound: its ambience cards and music flow approved like any stage (the "사운드" group), or, with no such group, laid out on the joining card.
      sound: () => stepGroup('sound') ? { done: approved('sound') } : join?.sound ? { done: true, ids: [join.id] } : null,
      song: () => ({ done: s.board.nodes.some(node => node.kind === 'video' && Number.isFinite(node.at)), ids: songs.map(node => node.id) }),
      faces: () => ({ done: !casting.length && cast.length > 0, ids: [...casting, ...cast].map(node => node.id) }) };
    const rows = keys.map(key => { const row = STEP[key](); return row ? { key, ...row } : null; }).filter(Boolean);
    const current = rows.findIndex(row => !row.done); return rows.map((row, index) => ({ ...row, current: index === current, group: row.unready ? null : stepGroup(row.key) })); }
  // The cards the last request stopped on (still not right after its remakes), while nothing is running: what the person decides
  // about next — pass it as it is, make that card again, or say what to change — rather than the whole group.
  function stuckNow() { if (!s.board || s.asks.running.length || s.board.state?.active || s.board.state?.queued?.length) return [];
    const last = [...(s.asks.items || [])].filter(row => row.status !== 'stopped').sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1); /* (a request stopped by the person settled nothing) */ if (!last?.stuck?.length) return [];
    // (Only a card of the stage now waiting: a base picture's "use it as it is" stood on the bar while the places were asked about.)
    const now = steps().find(row => row.current);
    return last.stuck.map(title => s.board.nodes.find(node => node.title === title && !result(node)?.earlier)).filter(node => node && result(node)?.status === 'done' && result(node)?.check?.ok === false && result(node)?.check?.by !== 'person' && (!now?.group || now.group.nodeIds.includes(node.id))); }
  // The other ways the AI offered for a card it could not get right (told the same moment with another staging).
  const stuckWays = card => { const last = [...(s.asks.items || [])].filter(row => row.status !== 'stopped').sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1); return (last?.another?.[card.title] || []).filter(way => way?.how); };
  const stuckButtons = (cls = '') => { const card = stuckNow()[0]; if (!card) return ''; const title = card.title || '?';
    const ways = stuckWays(card).map((way, at) => button('stuck-another', tr('stuckAnother', { n: at + 1 }), { value: `${card.id}|${at}`, title: way.how })).join('');
    return `<span class="dc-step-actions dc-stuck${cls}">${button('stuck-use', tr('stuckUse', { t: title }), { value: card.id, cls: 'is-primary' })}${ways}${button('stuck-redo', tr('stuckRedo', { t: title }), { value: card.id })}</span>`; };
  // Tidying asks for a second press too (the earlier takes, the files no card uses): what goes is gone for good.
  function paintSteps() { const bar = host?.querySelector('[data-dc-steps]'); if (!bar) return; const rows = steps(); bar.hidden = !rows.length; if (!rows.length) { bar.innerHTML = ''; bar.dataset.html = ''; return; }
    const now = rows.find(row => row.current), count = now?.group ? stageTargets(now.group).length : 0;
    // A stage after the one waiting is not shown as done: what it made came from the earlier stage as it was, and is looked at again.
    const at = rows.findIndex(row => row.current), stale = (row, index) => row.done && at >= 0 && index > at;
    const chips = rows.map((row, index) => `${index ? '<span class="dc-step-sep" aria-hidden="true">›</span>' : ''}<button type="button" class="dc-step${row.done && !stale(row, index) ? ' is-done' : ''}${stale(row, index) ? ' is-stale' : ''}${row.current ? ' is-now' : ''}" data-dc-action="step-go" data-value="${row.key}"${row.group || row.ids?.length ? '' : ' disabled'}${stale(row, index) ? ` title="${esc(tr('stepStale'))}"` : ''}>${row.done && !stale(row, index) ? '<span class="dc-step-mark">✓</span>' : stale(row, index) ? '<span class="dc-step-mark">↻</span>' : `<span class="dc-step-num">${index + 1}</span>`}${esc(tr('step_' + row.key))}</button>`).join('');
    const what = now?.key === 'voices' ? `<span class="dc-step-what">${esc(tr('stepVoices'))}</span>` : !now?.group && ['song', 'faces'].includes(now?.key) ? `<span class="dc-step-what">${esc(tr(now.key === 'song' ? 'stepSong' : 'stepFaces'))}</span>` : now?.group ? `<span class="dc-step-what">${esc(tr(['pictures', 'places'].includes(now.key) ? 'stepPictures' : 'stepCards', { n: count }))}${now.group.approved?.changed ? ' · ' + esc(tr('groupChanged')) : ''}</span>` : now ? `<span class="dc-step-what">${esc(tr(s.asks.running.length ? 'stepAuto' : 'stepIdle'))}</span>` : `<span class="dc-step-what">${esc(tr('stepDone'))}</span>`;
    // (Making the whole group again is said with how many it remakes, and asks for a second press: one press never remakes all.)
    const redoAll = group => button('group-redo', tr(redoArmed === group.id ? 'groupRedoSure' : 'groupRedoAll', { n: group.nodeIds.map(byId).filter(node => node?.kind === 'image' && !result(node)?.earlier).length || group.nodeIds.length }), { value: group.id, cls: redoArmed === group.id ? 'is-warn' : '' });
    // (What the AI could not get right, and its other ways, is said in its own box at the lower right — not here: the bar is the
    // stages and their approving only.)
    const actions = now?.group && now.key !== 'voices' ? `<span class="dc-step-actions">${button('group-approve', tr('groupApprove'), { value: now.group.id, cls: 'is-primary' })}${(now.key === 'pictures' || now.key === 'places' && !sceneLike()) ? redoAll(now.group) : ''}${button('group-revise', tr('groupRevise'), { value: now.group.id })}</span>` : '';
    // (Written only when it changes: the bar is painted often, and a button replaced between press and release loses the click.)
    const html = `<div class="dc-steps-row">${chips}</div>${what}${actions}`; if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; } }
  // The cards the current stage asks to approve are marked on the canvas.
  const stageTarget = id => { const now = steps().find(row => row.current); return Boolean(now?.group && stageTargets(now.group).includes(id)); };
  function paintWires() { const svg = host?.querySelector('[data-dc-wires]'); if (!svg) return;
    // (A song laid out in rows stands over its cuts row by row: its lines to the cuts are not drawn unless one end is picked.)
    // (On a music video the song's time is in the timeline under the canvas: its lines to the cuts are drawn only when one end is picked.)
    const inRows = wire => { const from = byId(wire.from), to = byId(wire.to); return Boolean((songOf(from)?.rows?.length || s.board.preset?.id === 'mv' && from?.kind === 'audio' && from.mode === 'music') && to?.kind === 'video' && Number.isFinite(to.at)); };
    const drop = wire => { const from = byId(wire.from), to = byId(wire.to), item = from && songOf(from); if (!item || item.rows?.length || to?.kind !== 'video' || !Number.isFinite(to.at) || result(to)?.earlier) return null;
      const cuts = cutsOf(from), index = cuts.findIndex(cut => cut.id === to.id); if (index < 0) return null; const until = cuts[index + 1] ? cuts[index + 1].at : item.seconds, box = geom.get(from.id), target = geom.get(to.id);
      // (It ends on top of whatever stands highest in the cut's column: its picture, when it has one.)
      const top = [...geom.entries()].filter(([id, row]) => id !== from.id && Math.abs(row.x - target.x) < 4 && row.y >= box.y + box.h && row.y <= target.y).reduce((best, [, row]) => row.y < best.y ? row : best, target);
      const a = [box.x + (to.at + (until - to.at) / 2) / item.seconds * box.w, box.y + box.h], b = [top.x + Math.min(top.w / 2, 60), top.y]; return `M${a[0]} ${a[1]}C${a[0]} ${a[1] + 34},${b[0]} ${b[1] - 34},${b[0]} ${b[1]}`; };
    // A card standing right under the card it is made from (a cut's video under its picture) is joined to it straight down.
    const stack = wire => { const a = geom.get(wire.from), b = geom.get(wire.to); return Math.abs(a.x - b.x) < 4 && a.y + a.h <= b.y && b.y - (a.y + a.h) < 160 ? `M${a.x + a.w / 2} ${a.y + a.h}L${b.x + b.w / 2} ${b.y}` : null; };
    // What goes into many cards (a look, a singer, a song) would cover the canvas with lines: those stay faint until one of their ends is picked.
    const fan = new Map(); for (const wire of s.board.wires) fan.set(wire.from, (fan.get(wire.from) || 0) + 1);
    // (On a song in rows, a line that runs far down the canvas — a place to a cut three rows below — stays faint until picked.)
    const far = wire => { const a = geom.get(wire.from), b = geom.get(wire.to); return s.board.preset?.id === 'mv' && Math.abs(b.y - (a.y + a.h)) > 900; };
    const lines = s.board.wires.filter(wire => geom.has(wire.from) && geom.has(wire.to)).map(wire => { const hot = wire.id === s.wire || s.picked.has(wire.from) || s.picked.has(wire.to); if (!hot && inRows(wire)) return '';
      const down = drop(wire), d = down || stack(wire) || curve(outOf(wire.from), into(wire.to));
      return `<path class="dc-wire-hit" data-dc-wire="${esc(wire.id)}" d="${d}"/><path class="dc-wire${hot ? ' is-hot' : ''}${wire.id === s.wire ? ' is-picked' : ''}${!hot && !down && far(wire) ? ' is-far' : !hot && !down && fan.get(wire.from) >= 4 ? ' is-faint' : ''}" d="${d}"/>`; });
    // A joining card that is picked shows the order it joins its videos in: 1, 2, 3 by each video, where its line leaves it.
    // (The order is the order the lines were drawn; ✂ Edit changes it.)
    const joining = [...s.picked].map(byId).filter(node => node?.kind === 'video' && node.mode === 'join' && !Number.isFinite(node.at) && s.board.preset?.id !== 'mv');
    if (joining.length === 1) { const card = joining[0], size = Math.min(3, 1 / (s.view.k || 1)), r = 11 * size;
      s.board.wires.filter(wire => wire.to === card.id && geom.has(wire.from)).map(wire => byId(wire.from)).filter(node => node?.kind === 'video' && node.ambience !== true && !result(node)?.earlier && media(node))
        .forEach((node, index) => { const [x, y] = outOf(node.id); lines.push(`<g class="dc-order" transform="translate(${x + r + 4} ${y - r - 4})"><circle r="${r}"/><text font-size="${12 * size}" dy="${4.2 * size}">${index + 1}</text></g>`); }); }
    if (s.drag?.kind === 'wire' && geom.has(s.drag.from)) lines.push(`<path class="dc-wire is-drawing" d="${s.drag.side === 'out' ? curve(outOf(s.drag.from), s.drag.at) : curve(s.drag.at, into(s.drag.from))}"/>`);
    svg.innerHTML = lines.join(''); }

  // --- what floats over the canvas: the top line, the making box, the tools, the menu ---
  const button = (action, label, { value = '', icon = '', cls = '', title = '', off = false } = {}) => `<button type="button" class="dc-btn ${cls}" data-dc-action="${action}"${value ? ` data-value="${esc(value)}"` : ''}${title ? ` title="${esc(title)}" aria-label="${esc(title)}"` : ''}${off ? ' disabled' : ''}>${icon}${label ? `<span>${esc(label)}</span>` : ''}</button>`;
  function paintTop() {
    if (host) host.dataset.reminiqueBoard=s.board?.id||'';
    const top = host?.querySelector('[data-dc-top]'); if (!top || [...top.querySelectorAll('[data-dc-rename],[data-dc-board-find]')].includes(doc().activeElement)) return;
    const state = s.board?.state, waiting = state?.queued?.length || 0, zoom = Math.round(s.view.k * 100);
    // How full the canvas is: always in its menu, and beside its name once it is getting full.
    const cards = s.board?.nodes.length || 0, limit = s.board?.limits?.cards || 0, near = limit > 0 && cards >= limit * .7;
    const key = JSON.stringify([tidyArmed, s.board?.id, s.board?.name, s.boardsOpen && s.boards.map(row => [row.id, row.name, row.createdAt, row.updatedAt]), s.boardSort, s.boardsOpen && s.boardFind, Boolean(state?.active), waiting, zoom, s.loading, s.error, Boolean(s.ai), s.saveError, near ? cards : 0, s.boardsOpen && cards, s.boardsOpen && s.trashOpen, s.boardsOpen && (s.trash || []).map(row => row.key), s.purging?.key]); if (key === topKey) return; topKey = key;
    const status = s.saveError ? tr('notSaved', { reason: s.saveError }) : s.error || (s.loading ? tr('loading') : state?.active ? tr('statusMaking', { waiting }) : '');
    const meter = limit ? tr('meter', { cards: cards.toLocaleString(), limit: limit.toLocaleString() }) : '';
    const list = s.boardsOpen ? `<div class="dc-pop dc-boards"><label class="dc-rename"><span>${esc(tr('name'))}</span><input data-dc-rename value="${esc(s.board?.name || '')}" maxlength="120"></label>${meter ? `<p class="dc-note dc-count">${esc(meter)}</p>` : ''}<div class="dc-sep"></div><div class="dc-board-tools"><input class="dc-board-find" data-dc-board-find value="${esc(s.boardFind || '')}" placeholder="${esc(tr('boardFind'))}" aria-label="${esc(tr('boardFind'))}"><span class="dc-board-sort">${button('board-sort', tr('boardSortEdited'), { value: 'edited', cls: s.boardSort !== 'made' ? 'is-on' : '' })}${button('board-sort', tr('boardSortMade'), { value: 'made', cls: s.boardSort === 'made' ? 'is-on' : '' })}</span></div><div class="dc-board-list">${boardRows().map(row => `<div class="dc-board-row">${button('open', row.name, { value: row.id, cls: 'dc-item' + (row.id === s.board?.id ? ' is-current' : '') })}<span class="dc-board-when">${esc(boardWhen(row))}</span>${button('trash-board', '', { value: row.id, icon: ICON.trash, cls: 'dc-row-x', title: tr('trashBoard') })}</div>`).join('') || `<p class="dc-note">${esc(tr('boardFindNone'))}</p>`}</div><div class="dc-sep"></div>${button('new-board', tr('newBoard'), { cls: 'dc-item' })}${button('trash-open', tr('trash', { count: s.trash?.length ?? '…' }), { icon: ICON.trash, cls: 'dc-item' + (s.trashOpen ? ' is-current' : '') })}</div>` : '';
    // The trash stands beside the list as a list of its own: every canvas put away, to bring back or to delete for good.
    const when = iso => { try { return new Date(iso).toLocaleString(); } catch { return ''; } };
    const trash = s.boardsOpen && s.trashOpen ? `<div class="dc-pop dc-trash"><p class="dc-trash-head">${esc(tr('trashTitle'))}</p><p class="dc-note">${esc(tr('trashNote'))}</p>${(s.trash || []).length ? s.trash.map(row => `<div class="dc-trash-row"><span class="dc-trash-name"><b>${esc(row.name || tr('canvas'))}</b><small>${esc(tr('trashRow', { when: when(row.removedAt), cards: row.cards }))}</small></span>${button('trash-restore', tr('trashRestore'), { value: row.key })}${button('trash-purge', tr(s.purging?.key === row.key ? 'trashPurgeSure' : 'trashPurge'), { value: row.key, cls: 'is-danger' })}${s.purging?.key === row.key ? `<small class="dc-trash-what">${esc(tr('trashPurgeWhat', s.purging.found))}</small>` : ''}</div>`).join('') : `<p class="dc-note">${esc(tr(s.trash ? 'trashEmpty' : 'loading'))}</p>`}</div>` : '';
    const html = `<div class="dc-top-side"><div class="dc-anchor">${button('boards', (s.board?.name || tr('canvas')) + ' ▾', { cls: 'dc-name' })}${list}${trash}</div>${s.board?.story ? `<a class="dc-story-link" href="#director/stories?story=${esc(encodeURIComponent(s.board.story.storyId))}" title="${esc(tr('storyLinkHint'))}">${esc(tr('storyLink'))}</a>` : ''}<span class="dc-status${s.saveError ? ' is-bad' : ''}" role="status">${esc(status)}</span>${near ? `<span class="dc-meter${cards >= limit * .9 ? ' is-near' : ''}" title="${esc(tr('meterTitle', { limit: limit.toLocaleString() }))}">${esc(meter)}</span>` : ''}</div>`
      + `<div class="dc-top-side"><span class="dc-hint">${esc(tr('hint'))}</span>${s.board && earlierTakes().length ? button('takes-fold', tr(takesShown() ? 'takesHide' : 'takesShow', { count: earlierTakes().length }), { title: tr('takesHint') }) : ''}${s.board && earlierTakes().length && takesShown() ? button('takes-clear', tr(tidyArmed === 'takes' ? 'takesClearSure' : 'takesClear', { count: earlierTakes().length }), { cls: tidyArmed === 'takes' ? 'is-warn' : '' }) : ''}${s.board ? button('files-sweep', tr(tidyArmed === 'files' ? 'sweepSure' : 'sweepFiles'), { cls: tidyArmed === 'files' ? 'is-warn' : '', title: tr('sweepHint') }) : ''}${s.board ? (s.tidy && Date.now() - s.tidy.at < 20000 ? button('tidy-go', tr('tidyGo', { files: s.tidy.files, cards: s.tidy.cards }), { cls: 'is-on' }) : button('tidy', tr('tidy'), { title: tr('tidyHint') })) : ''}${s.board ? button('film-open', tr('filmOpen'), { cls: 'is-on' }) : ''}${button('undo', '', { icon: '↶', title: tr('undo') })}${button('fit', tr('fit'))}${button('zoom-out', '', { icon: '−', title: tr('zoomOut') })}<span class="dc-zoom">${zoom}%</span>${button('zoom-in', '', { icon: '+', title: tr('zoomIn') })}${button('ai-open', tr('assistant'), { icon: ICON.ai, cls: s.ai ? 'is-on' : '' })}</div>`;
    // (Written only when it changes: painted often, a button replaced between press and release loses the click.)
    if (top.dataset.html !== html) { top.innerHTML = html; top.dataset.html = html; } }
  // A model or LoRA file's own name, without its folder and its ending.
  const fileStem = value => String(value || '').replaceAll('\\', '/').split('/').pop().replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '');
  // Which family each picture model is, so the LoRA picker first shows the LoRAs made for it (a checkpoint's family is read from its file).
  const RECIPE_BASES = { 'krea2-turbo': 'Krea 2', 'qwen-image': 'Qwen Image', 'qwen-image-2.1': 'Qwen Image', 'flux1-dev': 'FLUX.1', 'flux3-image-klein': 'FLUX.3', 'anima-base-v1': 'Anima', 'z-image-base': 'Z-Image', 'z-image-turbo': 'Z-Image Turbo' };
  const option = (value, label, current) => `<option value="${esc(value)}"${String(value) === String(current) ? ' selected' : ''}>${esc(label)}</option>`;
  const barHead = node => { const seconds = node.kind === 'video' ? Number(result(node)?.seconds || node.seconds) || 0 : 0;
    return `<div class="dc-bar-hd"><span class="dc-ico">${ICON[node.kind]}</span><b title="${esc(titleOf(node))}">${esc(titleOf(node))}</b><small>${esc([tr(node.kind), seconds ? tr('secShort', { n: Math.round(seconds * 10) / 10 }) : ''].filter(Boolean).join(' · '))}</small><span class="dc-grow"></span>${cardStates.get(node.id) || ''}</div>`; };
  function barMarkup(node) {
    const ins = inputs(node), value = result(node), busy = working(node), has = Boolean(media(node)), pictures = ins.filter(row => ['image', 'character'].includes(row.kind) && media(row)).length;
    const chips = ins.map((row, index) => { const shown = row.kind === 'text' ? null : media(row), number = ins.slice(0, index + 1).filter(item => item.kind === row.kind).length;
      return `<span class="dc-mat"><span class="dc-chip" title="${esc(titleOf(row))}">${shown?.kind === 'image' ? `<img src="${esc(shown.thumb || shown.url)}" alt="">` : ICON[row.kind]}<b>${number}</b><button type="button" class="dc-chip-x" data-dc-action="drop-input" data-value="${esc(row.id + '|' + node.id)}" title="${esc(tr('dropInput'))}" aria-label="${esc(tr('dropInput'))}">×</button></span><em>${esc(titleOf(row))}</em></span>`; }).join('')
      // A face taken from the picture it is made from shows as a chip too, and can be turned off (and on again) like any reference.
      + (() => { const cast = inheritedCast(node, true); if (cast.length !== 1) return ''; const off = node.inherit === false;
        return `<span class="dc-chip is-taken${off ? ' is-off' : ''}" title="${esc(tr(off ? 'castOff' : 'castTaken', { name: titleOf(cast[0]) }))}">${ICON.character}<button type="button" class="dc-chip-x" data-dc-action="inherit" data-value="${esc(node.id)}" title="${esc(tr(off ? 'castOn' : 'dropInput'))}" aria-label="${esc(tr(off ? 'castOn' : 'dropInput'))}">${off ? '↺' : '×'}</button></span>`; })();
    // (A look the place is offered in is chosen on its own card.)
    const lookPick = !busy && looksNow().some(row => row.id === node.id) ? button('look-choose', tr('lookChooseCard'), { cls: 'dc-run dc-look-pick', value: node.id, title: tr('lookChooseHint') }) : '';
    const run = lookPick + (busy ? button('stop', tr('stop'), { icon: ICON.stop, cls: 'dc-run is-stop', value: node.id }) : button('run', tr(has ? 'again' : 'make'), { icon: ICON.run, cls: 'dc-run', value: node.id }));
    const failed = value?.status === 'failed' ? `<p class="dc-note is-bad">${esc(value.error || tr('failed'))}</p>` : '';
    // What a card made stays with the canvas and out of the general list in Assets. From the card it opens there, and can be listed there.
    const keptKey = value?.status === 'done' ? value.fileId || (value.promptId ? value.promptId + ':' + value.index : '') : '', keptHere = Boolean(keptKey && s.board.kept?.[keptKey]);
    // A video in a song can have its mouth redrawn to the song's voice (the optional lip-sync component).
    const syncs = node.kind === 'video' && node.mode !== 'join' && value?.status === 'done' && !busy && Number.isFinite(node.at) && ins.some(row => row.kind === 'audio' && row.mode === 'music' && media(row))
      ? button('lipsync', tr(value.lipsync ? 'lipsyncAgain' : 'lipsync'), { cls: 'dc-ghost', value: node.id, title: tr('lipsyncHint') }) : '';
    // A video of one character saying a line (the model speaking in its own voice) can become that character's own voice: how a
    // voice is chosen — a few such videos, one picked by ear.
    const speaker = node.kind === 'video' && node.mode !== 'join' && value?.status === 'done' && !busy ? ins.filter(row => row.kind === 'character' && row.characterId) : [];
    const voiceKeep = speaker.length === 1 ? button('voice-keep', tr('voiceKeep', { name: titleOf(speaker[0]) }), { cls: 'dc-ghost', value: node.id, title: tr('voiceKeepHint') }) : '';
    const lib = value?.status === 'done' && value.promptId && !busy ? `${button('asset-open', tr('assetOpen'), { cls: 'dc-ghost', value: node.id, title: tr('assetOpenHint') })}${button(keptHere ? 'unkeep' : 'keep', tr(keptHere ? 'keepUndo' : 'keepList'), { cls: 'dc-ghost', value: node.id, title: tr(keptHere ? 'keepUndoHint' : 'keepListHint') })}` : '';
    // What is wrong with it, said with a press: the marked symptoms go to the AI with what is known to help, and it fixes the card.
    const marked = s.symptoms?.id === node.id ? s.symptoms.ids : new Set(), fixRow = value?.status === 'done' && !busy && !s.asks.running.length ? `<details class="dc-fixbox" data-dc-fixbox${marked.size || s.fixOpen ? ' open' : ''}><summary>${esc(tr('fixSummary'))}${marked.size ? `<b>${esc(tr('fixPicked', { n: marked.size }))}</b>` : ''}</summary><div class="dc-bar-row dc-fix">${SYMPTOMS.filter(key => node.kind === 'video' || !['lips', 'frozen', 'stutter'].includes(key)).map(key => `<button type="button" class="dc-chipbtn${marked.has(key) ? ' is-on' : ''}" data-dc-action="symptom" data-value="${key}">${esc(tr('fix_' + key))}</button>`).join('')}<span class="dc-grow"></span>${marked.size ? button('symptom-go', tr('fixGo'), { cls: 'dc-run', value: node.id }) : ''}</div></details>` : '';
    // A character being cast: who they are, in words. Once the first faces exist the person is decided; more faces are of the same person.
    // What this person usually wears goes with every picture and video made with them, unless that card says otherwise:
    // their own pictures show them in plain reference clothes, which a scene should not copy.
    if (node.kind === 'character') { const wear = `<label class="dc-wear"><span>${esc(tr('wearLabel'))}</span><input class="dc-line" data-dc-wear maxlength="300" value="${esc(node.wear || '')}" placeholder="${esc(tr('wearPlaceholder'))}"></label>`;
      // The name is its own thing: what was asked for when the person was made is kept beside it, not used as the name.
      const name = `<label class="dc-wear"><span>${esc(tr('nameLabel'))}</span><input class="dc-line" data-dc-name maxlength="120" value="${esc(node.title || '')}" placeholder="${esc(tr(node.casting ? 'namePlaceholderCast' : 'nameLabel'))}"></label>`;
      if (!node.casting) return `${name}${wear}<p class="dc-note">${esc(tr('wearNote'))}</p>${node.about ? `<p class="dc-note dc-about"><b>${esc(tr('aboutLabel'))}</b>${esc(node.about)}</p>` : ''}`;
      return `${name}<textarea class="dc-prompt" data-dc-prompt rows="3" placeholder="${esc(tr('promptCast'))}"${node.characterId ? ' readonly' : ''}>${esc(node.prompt || '')}</textarea>${wear}<div class="dc-cast-models"><span>${esc(tr('castWay'))}</span><select class="dc-select" data-dc-field="castWay" aria-label="${esc(tr('castWay'))}">${option('one', tr('castWayOne'), node.spread ? 'many' : 'one')}${option('many', tr('castWayMany'), node.spread ? 'many' : 'one')}</select>${node.spread ? Object.entries(CAST_MODELS).map(([id, label]) => { const on = !node.models?.length || node.models.includes(id); return `<button type="button" class="dc-cast-model-pick${on ? ' is-on' : ''}" data-dc-action="cast-model" data-value="${esc(node.id + '|' + id)}" aria-pressed="${on}">${esc(label)}</button>`; }).join('') : `<select class="dc-select" data-dc-field="castModel" aria-label="${esc(tr('castModels'))}">${Object.entries(CAST_MODELS).map(([id, label]) => option(id, label, node.models?.[0] || 'z-image-turbo')).join('')}</select>`}</div><p class="dc-note">${esc(tr(node.characterId ? 'castNoteMore' : 'castNote'))}</p>${failed}<div class="dc-bar-row"><span class="dc-grow"></span>${busy ? run : button('run', tr(node.characterId ? 'castMore' : 'castRun'), { icon: ICON.run, cls: 'dc-run', value: node.id })}</div>`; }
    // The faces' own pictures (front, or the angle they were drawn at), after the wired references: what each face was taken from.
    const faceChips = faceRefs(value).map(row => `<span class="dc-chip is-face" title="${esc(tr('faceChip', { what: row.label }))}">${row.src ? `<img src="${esc(row.src)}" alt="">` : ICON.character}<b>${Number.isFinite(row.angle) && row.angle !== 0 ? `${Math.abs(row.angle)}°` : esc(tr('faceFrontShort'))}</b></span>`).join('');
    const top = `<div class="dc-chips">${chips}${faceChips}${button('add-input', tr('reference'), { icon: '+', cls: 'dc-ghost', value: node.id })}</div>`;
    if (node.kind === 'audio') { const music = node.mode === 'music';
      return `${barHead(node)}${top}<textarea class="dc-prompt" data-dc-prompt rows="3" placeholder="${esc(tr(music ? 'promptMusic' : 'promptVoice'))}">${esc(node.prompt || '')}</textarea>`
        + (music ? `<textarea class="dc-prompt dc-lyrics" data-dc-lyrics rows="3" placeholder="${esc(tr('lyrics'))}">${esc(node.lyrics || '')}</textarea>` : '') + failed
        + `<div class="dc-bar-row"><select class="dc-select" data-dc-field="mode" aria-label="${esc(tr('soundKind'))}">${option('voice', tr('voice'), node.mode || 'voice')}${option('music', tr('music'), node.mode || 'voice')}</select>`
        + (music ? `<select class="dc-select" data-dc-field="seconds" aria-label="${esc(tr('length'))}">${[30, 60, 120, 180].map(n => option(n, tr('seconds', { n }), node.seconds || 60)).join('')}</select>`
          : `<select class="dc-select" data-dc-field="voiceId" aria-label="${esc(tr('voice'))}">${option('', tr('voiceDefault'), node.voiceId || '')}${s.voices.map(row => option(row.id, row.label, node.voiceId || '')).join('')}</select>`)
        + `<span class="dc-grow"></span>${lib}${music && value?.status === 'done' && s.board.preset?.id === 'mv' && !s.board.nodes.some(row => row.kind === 'video') && !s.asks.running.length ? button('songs-more', tr('songsMore'), { cls: 'dc-ghost', title: tr('songsMoreHint') }) + button('song-go', tr('songGo'), { cls: 'dc-run', value: node.id, title: tr('songGoHint') }) : ''}${run}</div>`; }
    // How a made video is made from what is wired in: left to the wiring (one picture carries on, more make it from references),
    // or chosen — a single start picture made with references, or several pictures where only the first is carried on.
    const way = node.kind === 'video' ? `<select class="dc-select" data-dc-field="mode" aria-label="${esc(tr('makeWay'))}" title="${esc(tr('makeWay'))}">${['make', 'join', 'motion'].map(mode => option(mode, tr({ make: 'modeMake', join: 'modeJoin', motion: 'modeMotion' }[mode]), ['join', 'motion'].includes(node.mode) ? node.mode : 'make')).join('')}</select>` : '';
    // A motion card: the one wired picture gives the person, the one wired video the movement (Create › Motion's own engine).
    if (node.mode === 'motion' && node.kind === 'video') { const picture = ins.filter(row => row.kind === 'image'), clip = ins.filter(row => row.kind === 'video');
      const row = (list, kind, empty) => `<li class="dc-join-row"><span class="dc-ico">${ICON[kind]}</span><span class="dc-join-name${list.length === 1 && media(list[0]) ? '' : ' is-empty'}">${esc(list.length === 1 ? titleOf(list[0]) : list.length ? tr('motionOne') : tr(empty))}</span></li>`;
      const ok = picture.length === 1 && clip.length === 1 && media(picture[0]) && media(clip[0]);
      // Swapping the person keeps the video's own frame, so it has no ratio to choose.
      const swap = node.engine === 'swap';
      const enginePick = `<select class="dc-select" data-dc-field="engine" aria-label="${esc(tr('motionEngine'))}" title="${esc(tr('motionEngine'))}">${option('scail', tr('motionMove'), swap ? 'swap' : 'scail')}${option('swap', tr('motionSwap'), swap ? 'swap' : 'scail')}</select>`;
      const lengthPick = `<select class="dc-select" data-dc-field="seconds" aria-label="${esc(tr('length'))}">${(swap ? [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60] : [4, 5, 6, 7, 8, 10, 12, 15]).map(n => option(n, tr('seconds', { n }), node.seconds || 5)).join('')}</select>`;
      const begin = `<label class="dc-check" title="${esc(tr('motionBeginHint'))}"><span>${esc(tr('motionBegin'))}</span><input type="number" class="dc-number" data-dc-field="begin" min="0" max="3600" step="0.1" value="${Number.isFinite(node.begin) ? node.begin : 0}"></label>`;
      const several = motionSeveral(motionLook(node)) ? `<p class="dc-note dc-motion-several"><b>${esc(tr('motionSeveral'))}</b> ${esc(tr('motionSeveralHint'))}</p>` : '';
      return `<ol class="dc-join">${row(picture, 'image', 'motionNoPicture')}${row(clip, 'video', 'motionNoVideo')}</ol>${several}<p class="dc-note">${esc(tr(swap ? 'motionSwapNote' : 'motionNote'))}</p>${failed}${fixRow}<div class="dc-bar-row">${way}${enginePick}${swap ? `<select class="dc-select" data-dc-field="pace" aria-label="${esc(tr('motionPace'))}" title="${esc(tr('motionPace'))}">${option('detail', tr('motionPaceDetail'), node.pace === 'fast' ? 'fast' : 'detail')}${option('fast', tr('motionPaceFast'), node.pace === 'fast' ? 'fast' : 'detail')}</select>` : `<select class="dc-select" data-dc-field="ratio" aria-label="${esc(tr('ratio'))}">${Object.keys(RATIOS).map(name => option(name, name, node.ratio || '9:16')).join('')}</select>`}${lengthPick}${begin}${button('add-input', tr('reference'), { icon: '+', cls: 'dc-ghost', value: node.id })}<span class="dc-grow"></span>${lib}${busy ? run : ok ? run : button('run', tr('make'), { icon: ICON.run, cls: 'dc-run', value: node.id, off: true })}</div>`; }
    // A joining card makes nothing new: the videos wired into it play one after another, in the order shown here.
    if (node.mode === 'join' && node.kind === 'video') { const clips = ins.filter(row => row.kind === 'video'), beds = ins.filter(row => row.kind === 'audio');
      const rows = clips.map((row, index) => `<li class="dc-join-row"><b>${index + 1}</b><span class="dc-ico">${ICON.video}</span><span class="dc-join-name${media(row) ? '' : ' is-empty'}">${esc(titleOf(row))}</span>${Number.isFinite(node.at) ? button('join-move', '', { icon: '↑', title: tr('joinUp'), value: row.id + '|-1', off: index === 0 }) + button('join-move', '', { icon: '↓', title: tr('joinDown'), value: row.id + '|1', off: index === clips.length - 1 }) : ''}</li>`).join('')  // (the order of a whole joining card is changed in its edit panel; a song's piece card keeps its arrows)
        + beds.map(row => `<li class="dc-join-row is-bed"><b>♪</b><span class="dc-ico">${ICON.audio}</span><span class="dc-join-name${media(row) ? '' : ' is-empty'}">${esc(titleOf(row))}</span></li>`).join('');
      // With the song wired in it may also take a place in the song: then it is one cut made of its pieces, not the whole.
      const lyric = beds.some(song) && !['shorts', 'drama'].includes(s.board?.preset?.id);   // on a short the music is a bed without words: what is laid over are the spoken lines
      const pieces = Number.isFinite(node.at), place = beds.some(song) && (pieces || !['shorts', 'drama'].includes(s.board?.preset?.id)) ? `<label class="dc-check" title="${esc(tr('piecesAtHint'))}"><span>${esc(tr('songAt'))}</span><input type="number" class="dc-number" data-dc-field="at" min="0" max="3600" step="0.01" value="${pieces ? node.at : ''}" placeholder="–"></label>${pieces ? `<label class="dc-check" title="${esc(tr('songSkipHint'))}"><span>${esc(tr('songSkip'))}</span><input type="number" class="dc-number" data-dc-field="skip" min="0" max="96" step="1" value="${Number.isInteger(node.skip) ? node.skip : ''}" placeholder="0"></label>` : ''}` : '';
      const soundRow = !pieces && clips.length && s.board?.preset?.id !== 'mv' ? `<div class="dc-sound-row"><span>${esc(soundPanel.summary(node) || tr('soundNone2'))}</span>${button('sound-open', tr('soundOpen'), { value: node.id })}</div>` : '';
      return `${rows ? `<ol class="dc-join">${rows}</ol>` : ''}<p class="dc-note">${esc(tr(!clips.length ? 'joinEmpty' : pieces ? 'piecesNote' : 'joinNote'))}</p>${soundRow}${failed}${fixRow}<div class="dc-bar-row">${way}${place}${beds.some(song) && !pieces ? `<label class="dc-check" title="${esc(tr('joinTitledHint'))}"><input type="checkbox" data-dc-field="titled"${node.titled ? ' checked' : ''}><span>${esc(tr('joinTitled'))}</span></label>` : ''}${!pieces && (beds.some(song) || clips.length) ? `<label class="dc-check" title="${esc(tr(lyric ? 'joinSubtitledHint' : 'joinLinesHint'))}"><input type="checkbox" data-dc-field="subtitled"${node.subtitled ? ' checked' : ''}><span>${esc(tr(lyric ? 'joinSubtitled' : 'joinLines'))}</span></label>${node.subtitled && !lyric ? `<select class="dc-select" data-dc-field="captionAt" aria-label="${esc(tr('joinLinesAt'))}" title="${esc(tr('joinLinesAt'))}">${option('', tr('joinLinesAtDefault'), node.captionAt || '')}${option('top', tr('joinLinesAtTop'), node.captionAt || '')}${option('middle', tr('joinLinesAtMiddle'), node.captionAt || '')}${option('bottom', tr('joinLinesAtBottom'), node.captionAt || '')}</select>` : ''}` : ''}${button('add-input', tr('reference'), { icon: '+', cls: 'dc-ghost', value: node.id })}<span class="dc-grow"></span>${has && !busy ? (keptHere ? button('asset-open', tr('assetOpen'), { cls: 'dc-ghost', value: node.id, title: tr('assetOpenHint') }) : button('keep', tr('keepAsset'), { cls: 'dc-ghost', value: node.id })) : ''}${busy ? run : button('run', tr(has ? 'joinAgain' : 'joinRun'), { icon: ICON.run, cls: 'dc-run', value: node.id })}</div>`; }
    // The engine that will really make it: from words alone, or carried on from one picture (two when it also ends on one), MiniMax H3; with more, FastH3 Omni.
    const stills = ins.filter(row => ['image', 'video'].includes(row.kind) && media(row)).length, spoken = ins.some(row => row.kind === 'audio' && row.mode !== 'music');
    // A video card may use one of the person's own video models (Create → Video → My models) instead of the default files.
    const engineWay = node.kind === 'video' ? (!stills && !pictures || node.start !== false && (stills === 1 || node.ends && stills === 2) && !spoken ? 'minimax-h3' : 'fasth3-omni') : '';
    const ownModel = node.kind === 'video' && node.videoModel ? s.videoModels.find(row => row.id === node.videoModel) : null;
    // One list of every video model: FastH3 Omni (made from references), MiniMax H3 (carried on from a start picture, or from
    // words), then the person's own models, each once by its name. An own model saved for both ways is made the way the card's
    // wiring calls for (as a card with no choice is); one saved for a single way is made that way.
    const chosenWay = node.via === 'reference' ? 'fasth3-omni' : node.via === 'image' ? 'minimax-h3' : engineWay;
    // What the server will really use with the way written on the card (its rule: nothing wired → words with MiniMax H3; start picture
    // → MiniMax H3 when a picture is wired and nothing is spoken; references → FastH3 Omni).
    const realWay = node.kind !== 'video' ? '' : !(stills || pictures) ? 'minimax-h3' : node.via === 'reference' ? 'fasth3-omni' : node.via === 'image' ? (stills >= 1 && !spoken ? 'minimax-h3' : 'fasth3-omni') : engineWay;
    const modelValue = node.videoModel ? 'own:' + node.videoModel : 'way:' + chosenWay;
    const modelRows = [['way:fasth3-omni', 'FastH3 Omni'], ['way:minimax-h3', 'MiniMax H3'], ...s.videoModels.map(row => ['own:' + row.id, row.name])];
    const modelPick = node.kind === 'video' && !['join', 'motion'].includes(node.mode) ? `<select class="dc-select dc-video-model" data-dc-field="videoModel" aria-label="${esc(tr('videoModelLabel'))}" title="${esc(tr('videoModelLabel'))}">${modelRows.some(([value]) => value === modelValue) ? '' : option(modelValue, '—', modelValue)}${modelRows.map(([value, label]) => option(value, label, modelValue)).join('')}</select>` : '';
    const modelNote = node.kind === 'video' ? node.videoModel && !ownModel ? `<p class="dc-note dc-warn">${esc(tr('videoModelGone'))}</p>` : node.via === 'image' && realWay === 'fasth3-omni' ? `<p class="dc-note">${esc(tr('videoModelNeedsStart'))}</p>` : '' : '';
    const model = node.kind === 'video' ? modelPick : pictures ? `<select class="dc-select" data-dc-field="editEngine" aria-label="${esc(tr('model'))}" title="${esc(tr('editEngineHint'))}">${[['auto', tr('editAuto')], ['flux3-reference-edit', tr('editFlux')], ['reference-edit', tr('editQwen')]].map(([id, name]) => option(id, name, node.editEngine || 'auto')).join('')}</select>`
      : `<select class="dc-select" data-dc-field="recipeId" aria-label="${esc(tr('model'))}">${(s.recipes.length ? s.recipes : [{ id: 'krea2-turbo', name: 'Krea2 Turbo' }]).map(row => option(row.id, row.name, node.recipeId || 'krea2-turbo')).join('')}</select>`;
    // A checkpoint family's own file (SDXL / Pony / Illustrious and SD 1.5 have no file of their own), and the LoRAs a picture made
    // from words or a video is made with on top of its model, each with its strength; "+ LoRA" opens Create's LoRA picker.
    const recipeRow = node.kind === 'image' && !pictures ? s.recipes.find(row => row.id === (node.recipeId || 'krea2-turbo')) : null;
    const ckptPick = recipeRow?.checkpoints ? `<select class="dc-select dc-ckpt" data-dc-field="modelName" aria-label="${esc(tr('checkpoint'))}">${node.modelName ? '' : `<option value="" selected disabled>${esc(tr('checkpointPick'))}</option>`}${(!node.modelName || recipeRow.checkpoints.includes(node.modelName) ? recipeRow.checkpoints : [node.modelName, ...recipeRow.checkpoints]).map(file => option(file, fileStem(file), node.modelName || '')).join('')}</select>` : '';
    const ckptNote = recipeRow?.checkpoints && !node.modelName ? `<p class="dc-note dc-warn">${esc(tr('checkpointNeeded'))}</p>` : '';
    const lorasOn = node.kind === 'image' ? !pictures : node.kind === 'video' && !['join', 'motion'].includes(node.mode), cardLoras = node.loras || [];
    const loraRow = lorasOn ? `<div class="dc-bar-row dc-loras"><small class="dc-loras-cap">LoRA</small>${cardLoras.map((row, i) => `<span class="dc-lora" title="${esc(row.name)}"><b>${esc(fileStem(row.name))}</b><input type="number" class="dc-lora-weight" data-dc-field="loraWeight" data-i="${i}" step="0.05" min="-4" max="4" value="${esc(row.strength)}" aria-label="${esc(tr('loraWeight', { name: fileStem(row.name) }))}"><button type="button" class="dc-lora-x" data-dc-action="lora-remove" data-value="${i}" aria-label="${esc(tr('loraRemove', { name: fileStem(row.name) }))}" title="${esc(tr('loraRemove', { name: fileStem(row.name) }))}">×</button></span>`).join('')}${cardLoras.length < 8 ? button('lora-add', tr('loraAdd'), { cls: 'dc-ghost dc-lora-add', value: node.id }) : ''}${!cardLoras.length ? `<span class="dc-loras-none">${esc(tr(node.kind === 'video' && node.videoModel ? 'lorasOwnModel' : 'lorasNone'))}</span>` : ''}</div>` : '';
    // A made card keeps the shape it was made in until it is made again: say so where another shape was chosen since.
    const madeSize = media(node) ? node.size || media(node).size : null, shapeLater = madeSize && node.ratio && nearestRatio(madeSize) !== node.ratio ? `<span class="dc-later" title="${esc(tr('ratioLaterHint'))}">${esc(tr('ratioLater'))}</span>` : '';
    // A close picture of one person, cut out of the wired picture of several: offered where a picture and exactly one character are wired in.
    const carryBox = node.kind === 'image' && inputs(node).some(row => row.kind === 'video') ? `<label class="dc-check" title="${esc(tr('carryHint'))}"><input type="checkbox" data-dc-field="carry"${node.carry ? ' checked' : ''}><span>${esc(tr('carryOn'))}</span></label>` : '';
    const closeBox = node.kind === 'image' && pictures && inputs(node).filter(row => row.kind === 'character').length === 1 ? `<label class="dc-check" title="${esc(tr('closeHint'))}"><input type="checkbox" data-dc-field="close"${node.close ? ' checked' : ''}><span>${esc(tr('closeOn'))}</span></label>` : '';
    const ratio = node.kind === 'image' && pictures && !node.close ? '' : `<select class="dc-select" data-dc-field="ratio" aria-label="${esc(tr('ratio'))}">${Object.keys(RATIOS).map(name => option(name, name, node.ratio || '16:9')).join('')}</select>${shapeLater}`;
    // Which reference view of the character(s) it is made with: read from the words ("auto"), or chosen here.
    const faceView = (ins.some(row => row.kind === 'character' && row.pictures?.length) || inheritedCast(node).length) ? `<select class="dc-select" data-dc-field="view" aria-label="${esc(tr('viewLabel'))}" title="${esc(tr('viewHint'))}">${option('', tr('viewAuto'), node.view || '')}${FACE_VIEWS.map(view => option(view, tr('view_' + view), node.view || '')).join('')}</select>` : '';
    const length = node.kind === 'video' ? `<select class="dc-select" data-dc-field="seconds" aria-label="${esc(tr('length'))}" title="${esc(tr('lengthHint'))}">${[...(node.seconds < 5 ? [node.seconds] : []), 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(n => option(n, tr('seconds', { n }), node.seconds || 5)).join('')}</select>` : '';
    // A video with a song wired in is cut to that song: where in the song it sits, and whether the person in it sings along.
    const cut = node.kind === 'video' && node.mode !== 'join' && ins.some(song) ? `<label class="dc-check" title="${esc(tr('songAtHint'))}"><span>${esc(tr('songAt'))}</span><input type="number" class="dc-number" data-dc-field="at" min="0" max="3600" step="0.01" value="${Number.isFinite(node.at) ? node.at : ''}" placeholder="0"></label><label class="dc-check" title="${esc(tr('songSingHint'))}"><input type="checkbox" data-dc-field="sing"${node.sing ? ' checked' : ''}><span>${esc(tr('songSing'))}</span></label><label class="dc-check" title="${esc(tr('songSkipHint'))}"><span>${esc(tr('songSkip'))}</span><input type="number" class="dc-number" data-dc-field="skip" min="0" max="96" step="1" value="${Number.isInteger(node.skip) ? node.skip : ''}" placeholder="${Number(s.board.results?.[node.id]?.lead) || 0}"></label>` : '';
    const start = node.kind === 'video' && ins.some(row => row.kind === 'image' && media(row)) ? `<label class="dc-check"><input type="checkbox" data-dc-field="start"${node.start !== false ? ' checked' : ''}><span>${esc(tr('startFrom'))}</span></label>${node.start !== false && ins.filter(row => row.kind === 'image' && media(row)).length === 1 ? `<label class="dc-check" title="${esc(tr('holdShotHint'))}"><input type="checkbox" data-dc-field="hold"${node.hold ? ' checked' : ''}><span>${esc(tr('holdShot'))}</span></label>` : ''}` : '';
    // A video wired into a joining card (not cut to a song) can say how it is laid in when the cuts are joined:
    // frames left out at its start, a camera move made in the join, and its own sound left out.
    const feedsJoin = node.kind === 'video' && node.mode !== 'join' && node.mode !== 'motion' && !ins.some(song) && (s.board.wires || []).some(wire => wire.from === node.id && s.board.nodes.find(row => row.id === wire.to)?.mode === 'join');
    const joinOpts = feedsJoin ? `<div class="dc-bar-row dc-join-opts"><span class="dc-join-label">${esc(tr('joinOpts'))}</span><select class="dc-select" data-dc-field="move" aria-label="${esc(tr('joinMove'))}" title="${esc(tr('joinMoveHint'))}">${option('', tr('joinMoveNone'), node.move || '')}${option('out', tr('joinMoveOut'), node.move || '')}${option('in', tr('joinMoveIn'), node.move || '')}${option('close', tr('joinMoveClose'), node.move || '')}</select><label class="dc-check" title="${esc(tr('joinMuteHint'))}"><input type="checkbox" data-dc-field="mute"${node.mute ? ' checked' : ''}><span>${esc(tr('joinMute'))}</span></label><label class="dc-check" title="${esc(tr('joinTightHint'))}"><input type="checkbox" data-dc-field="tight"${node.tight ? ' checked' : ''}><span>${esc(tr('joinTight'))}</span></label></div>` : '';
    const take = result(node)?.earlier && result(node).status === 'done' ? `<button type="button" class="dc-btn" data-dc-action="take" data-value="${esc(node.id)}" title="${esc(tr('useTakeHint'))}">${esc(tr('useTake'))}</button>` : '';
    const note = failed || (node.kind === 'video' && !pictures ? `<p class="dc-note">${esc(tr('videoFromWords'))}</p>` : node.kind === 'image' && pictures ? `<p class="dc-note">${esc(tr(pictures > 1 ? 'editNoteTwo' : 'editNote'))}</p>` : '');
    const picturesIn = ins.filter(row => row.kind === 'image' && media(row)).length, ends = node.kind === 'video' && node.start !== false && picturesIn >= 2 ? `<label class="dc-check" title="${esc(tr('endsShotHint'))}"><input type="checkbox" data-dc-field="ends"${node.ends ? ' checked' : ''}><span>${esc(tr('endsShot'))}</span></label>` : '';
    // (It grows with its words: a long one was cut off at the box's edge.)
    const intent = `<label class="dc-wear"><span>${esc(tr('intentLabel'))}</span><textarea class="dc-line dc-intent-field" data-dc-field="intent" rows="1" maxlength="400" placeholder="${esc(tr('intentPlaceholder'))}">${esc(node.intent || '')}</textarea></label>`;
    // Read from the top down: which card and how it stands, what it is made from, what was found, what it is to show, the words,
    // what to fix when it is made again (folded until wanted), its settings each with its name, joining settings folded away, and
    // the button that makes it — with how long it took last time.
    const opt = (label, html) => html ? `<label class="dc-opt"><small>${esc(label)}</small>${html}</label>` : '';
    const eta = !busy && value?.status === 'done' && Number(value.took) > 0 ? `<small class="dc-eta">${esc(tr('etaMin', { n: Math.max(1, Math.round(value.took / 60)) }))}</small>` : '';
    return `${barHead(node)}<div class="dc-bar-sec"><span class="dc-cap">${esc(tr('matsLabel'))}</span>${top}</div>${(cardDetails.get(node.id) || '').replace('data-dc-result>', s.resultOpen ? 'data-dc-result open>' : 'data-dc-result>')}${node.hand ? '' : intent}<div class="dc-bar-sec"><span class="dc-cap">${esc(tr('promptLabel'))}</span><textarea class="dc-prompt" data-dc-prompt rows="3" placeholder="${esc(tr(node.kind === 'image' ? (pictures ? 'promptEdit' : 'promptImage') : 'promptVideo'))}">${esc(node.prompt || '')}</textarea></div>${note}${modelNote}${ckptNote}`
      + fixRow + `<div class="dc-bar-row dc-opts">${opt(tr('makeWay'), way)}${opt(tr('model'), model)}${opt(tr('checkpoint'), ckptPick)}${opt(tr('ratio'), ratio)}${opt(tr('length'), length)}${opt(tr('viewLabel'), faceView)}${carryBox}${closeBox}${start}${cut}${ends}</div>${loraRow}`
      + (joinOpts ? `<details class="dc-more" data-dc-more${s.joinOpen ? ' open' : ''}><summary>${esc(tr('joinOpts'))}</summary>${joinOpts}</details>` : '')
      + `<div class="dc-bar-foot">${take}${syncs}${voiceKeep}${lib}<span class="dc-grow"></span>${node.kind === 'image' && !busy ? button('run-takes', tr('makeTakes'), { cls: 'dc-ghost', value: node.id, title: tr('makeTakesHint') }) : ''}${run.replace('</button>', eta + '</button>')}</div>`;
  }
  const SYMPTOMS = ['face-other', 'face-mush', 'lips', 'frozen', 'stutter', 'appears', 'drift', 'moment', 'restage', 'again'];
  const keptOf = value => { const key = value?.status === 'done' ? value.fileId || (value.promptId ? value.promptId + ':' + value.index : '') : ''; return Boolean(key && s.board?.kept?.[key]); };
  function paintBar() { const bar = host?.querySelector('[data-dc-bar]'); if (!bar) return;
    const node = s.picked.size === 1 && !s.drag ? byId([...s.picked][0]) : null, show = node && node.kind !== 'text' && (!holds(node) || node.kind === 'character') && !s.ai?.cardIds.includes(node.id) && s.grab?.id !== node.id && !trimPanel.openId;
    if (!show) { preferences.cancel(); bar.hidden = true; barKey = ''; return; }
    const value = result(node), key = JSON.stringify([node.sound || null, value?.sound || null, node.id, inputs(node).map(row => [row.id, row.kind === 'text' ? 0 : media(row)?.key]), value?.status, value?.error, value?.face?.score, JSON.stringify(value?.drawnFrom || null), node.ratio, node.recipeId, node.models, node.spread, node.seconds, node.start, node.mode, node.engine, node.pace, node.voiceId, Boolean(media(node)), s.recipes.length, s.voices.length, node.casting, node.characterId, node.hold, node.ends, node.skip, node.move, node.mute, node.tight, node.close, (s.board.wires || []).filter(wire => wire.from === node.id).map(wire => wire.to).join(), node.inherit, node.view, value?.earlier, node.titled, node.subtitled, s.symptoms?.id === node.id ? [...s.symptoms.ids].join() : '', keptOf(value), s.board.preset?.id, s.asks.running.length, s.board.nodes.some(row => row.kind === 'video'), cardDetails.get(node.id) || '']);
    if (key !== barKey) { barKey = key; bar.innerHTML = barMarkup(node); } bar.hidden = false; preferences.render(bar, node); for (const area of bar.querySelectorAll('.dc-intent-field')) fitLine(area); requestAnimationFrame(() => { for (const area of bar.querySelectorAll('.dc-intent-field')) fitLine(area); }); }
  const fitLine = area => { area.style.height = 'auto'; area.style.height = area.scrollHeight + 2 + 'px'; };
  function paintTools() { const tool = host?.querySelector('[data-dc-tool]'); if (!tool) return;
    const nodes = [...s.picked].map(byId).filter(Boolean); if (!nodes.length || s.drag) { tool.hidden = true; toolKey = ''; return; }
    const one = nodes.length === 1 ? nodes[0] : null, shown = one && one.kind !== 'text' ? media(one) : null, group = s.board.groups.find(row => row.nodeIds.length === nodes.length && row.nodeIds.every(id => s.picked.has(id)));
    const key = JSON.stringify([nodes.map(node => node.id), shown?.key, group?.id]); if (key !== toolKey) { toolKey = key;
      tool.innerHTML = (one?.kind === 'video' && one.mode === 'join' && !Number.isFinite(one.at) && s.board?.preset?.id !== 'mv' ? button('trim-open', tr('trimOpen'), { icon: ICON.cut, value: one.id, title: tr('trimOpenHint') }) : '') + (shown?.kind === 'video' && one.kind === 'video' ? button('grab-open', tr('grabOpen'), { icon: ICON.image, value: one.id, title: tr('grabOpenHint') }) + '<span class="dc-divider"></span>' : '') + (shown?.kind === 'image' ? button('next-image', tr(one.kind === 'character' ? 'personPicture' : 'changePicture'), { icon: ICON.image, value: one.id }) + button('next-video', tr('toVideo'), { icon: ICON.video, value: one.id }) + (one.kind === 'image' ? button('larger', tr('larger'), { icon: ICON.image, value: one.id, title: tr('largerHint') }) : '') + '<span class="dc-divider"></span>' : '')
        + (nodes.length > 1 && nodes.every(node => node.kind === 'video' && media(node)) ? button('join', tr('joinTool'), { icon: ICON.video }) + '<span class="dc-divider"></span>' : '') + (one?.kind === 'video' && one.mode === 'join' && !Number.isFinite(one.at) && s.board?.preset?.id !== 'mv' ? button('sound-open', tr('soundOpen'), { icon: ICON.audio, value: one.id }) + '<span class="dc-divider"></span>' : '') + button('ask', tr('askAi'), { icon: ICON.ai }) + button('duplicate', tr('duplicate'), { icon: ICON.copy }) + (group ? button('ungroup', tr('ungroup'), { icon: ICON.group, value: group.id }) : nodes.length > 1 ? button('group', tr('groupUp'), { icon: ICON.group }) : '')
        + (s.board?.preset ? (nodes.every(node => /^\s*\((?:보류|set aside)\)/i.test(node.title || '')) ? button('bring-back', tr('bringBack'), { icon: ICON.group, title: tr('bringBackHint') }) : button('set-aside', tr('setAside'), { icon: ICON.group, title: tr('setAsideHint') })) : '') + (shown ? `<a class="dc-btn" href="${esc(shown.url)}" download="${esc(titleOf(one))}">${ICON.down}<span>${esc(tr('download'))}</span></a>` : '') + button('delete', tr('remove'), { icon: ICON.trash, cls: 'is-danger' }); }
    tool.hidden = false; if (!tool.matches(':hover')) tool.dataset.folded = tool.offsetWidth; }
  function paintMenu() { const menu = host?.querySelector('[data-dc-menu]'); if (!menu) return; if (!s.menu) { menu.hidden = true; return; }
    const source = s.menu?.from && byId(s.menu.from.id), feeding = s.menu?.from?.side === 'out';
    // From a card: only what can take it. Into a card: only what it takes. On empty ground: anything.
    const kinds = !source ? ['text', 'image', 'video', 'audio'] : feeding ? ['image', 'video', 'audio'].filter(kind => TAKES[kind].includes(source.kind)) : ['text', 'image', 'video', 'audio'].filter(kind => TAKES[source.kind].includes(kind));
    // A new character is a new card, so it is offered with the other cards; an existing one is brought in.
    const newPerson = !feeding && (!source || TAKES[source.kind].includes('character'));
    const brings = feeding ? [] : [['upload', 'upload', 'upload'], ['library', 'library', 'library'], ['pick-character', 'characterPick', 'character']].filter(([name]) => !source || name.endsWith('-character') ? !source || TAKES[source.kind].includes('character') : TAKES[source.kind].some(kind => ['image', 'video', 'audio'].includes(kind)));
    // One line to find a card or tell the AI; the cards to add as tiles; what to bring in on one row. Typing narrows them.
    // (No presets here: a preset makes a whole canvas from the start, so it is offered only on the empty canvas. Pressed on a
    // canvas already holding cards, it turned the canvas into the preset's and laid its cards out again.)
    // (Every tile's name is one short line, so the icons stand in one row: "New character" on two lines lifted its icon above the
    // others. The new one is told by its icon — a person with a plus — and the one brought in is "My characters".)
    const PERSON_ADD = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.6" cy="5.4" r="2.6"/><path d="M1.6 13.5c.6-2.7 2.6-4.2 5-4.2 1.3 0 2.5.4 3.4 1.2"/><path d="M12.6 9.6v4M10.6 11.6h4"/></svg>';
    const item = (action, label, icon, value, cls, words = '', more = '') => `<button type="button" class="${cls}" data-dc-action="${action}"${value ? ` data-value="${esc(value)}"` : ''} data-dc-k="${esc((label + ' ' + words).toLowerCase())}">${icon}<span>${esc(label)}</span>${more}</button>`;
    const tiles = kinds.map(kind => item('add', tr(kind), ICON[kind], kind, 'dc-qm-tile', kind)).join('') + (newPerson ? item('new-character', tr('characterNewShort'), PERSON_ADD, '', 'dc-qm-tile', 'new character person ' + tr('characterNew')) : '');
    const bringRow = brings.map(([name, label, icon]) => item(name, tr('bring_' + name), ICON[icon], '', 'dc-qm-bring', name + ' ' + tr(label))).join('');
    const ask = source ? '' : `<label class="dc-qm-ask">${ICON.ai}<input data-dc-menu-q autocomplete="off" placeholder="${esc(tr('menuAsk'))}"><kbd>Enter</kbd></label><p class="dc-qm-none" data-dc-menu-none hidden>${esc(tr('menuNone'))}</p>`;
    menu.className = 'dc-pop dc-menu dc-qm' + (source ? '' : ' dc-qm-two');
    if (!source) { menu.innerHTML = addWindow({ item, tiles, bringRow }); menu.dataset.mode = 'ai'; bindAddWindow(menu); }
    else menu.innerHTML = ask + `<div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr(source ? (feeding ? 'menuNext' : 'menuInput') : 'menuAdd'))}</p><div class="dc-qm-tiles">${tiles}</div></div>`
      + (bringRow ? `<div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuResource'))}</p><div class="dc-qm-brings">${bringRow}</div></div>` : '');
    menu.style.left = s.menu.screen[0] + 'px'; menu.style.top = s.menu.screen[1] + 'px'; menu.hidden = false; if (!source) fitAddWindow(menu);
    // Kept inside the canvas where it was opened near an edge.
    { const port = viewport(), w = port?.clientWidth || 0, h = port?.clientHeight || 0; if (w && s.menu.screen[0] + menu.offsetWidth > w - 12) menu.style.left = Math.max(12, w - menu.offsetWidth - 12) + 'px'; if (h && s.menu.screen[1] + menu.offsetHeight > h - 12) menu.style.top = Math.max(58, h - menu.offsetHeight - 12) + 'px'; }
    (menu.querySelector(`[data-dc-pane="${menu.dataset.mode || 'ai'}"] [data-dc-menu-q]`) || menu.querySelector('[data-dc-menu-q]'))?.focus({ preventScroll: true }); }
  // How the empty canvas begins here: the way chosen last on its start (the AI first). The add window always opens on the AI.
  const addMode = () => { try { return JSON.parse(localStorage.getItem(ADD_MODE_KEY) || '{}')[s.board?.id] === 'direct' ? 'direct' : 'ai'; } catch { return 'ai'; } };
  const setAddMode = mode => { try { const all = JSON.parse(localStorage.getItem(ADD_MODE_KEY) || '{}'); delete all[s.board.id]; all[s.board.id] = mode; const keys = Object.keys(all); while (keys.length > 200) delete all[keys.shift()]; localStorage.setItem(ADD_MODE_KEY, JSON.stringify(all)); } catch { /* not kept */ } };
  const said = value => value?.[getLocale() === 'ko' ? 'ko' : 'en'] || value?.en || '';
  // What to say to the AI on this canvas: about the person already on it, or a first face when it is empty.
  function sayings() { const nodes = s.board?.nodes || [], person = nodes.find(node => node.kind === 'character' && (node.title || '').trim()), pictures = nodes.filter(node => node.kind === 'image' && made(node)).length;
    return [person ? tr('say_upper', { name: person.title.trim().slice(0, 24) }) : tr('say_face'), tr('say_outfit'), pictures ? tr('say_video') : tr('say_place')]; }
  function addWindow({ item, tiles, bringRow }) {
    const recipeModel = id => s.recipes.find(row => row.id === id)?.name || 'Krea2 Turbo';
    const recipes = CANVAS_RECIPES.map(row => item('recipe', said(row.label), recipeGlyph(row.id), row.id, 'dc-qm-rc', `${row.id} ${said(row.short)} ${said(row.label)}`,
      `<small>${esc(said(row.short))}</small><template data-dc-readout><b>${esc(said(row.label))}</b> · ${esc(said(row.tip))}<span class="dc-qm-chips"><span>${esc(row.from ? tr('recipeEditAuto') : recipeModel(row.recipeId))}</span>${row.ratio ? `<span>${esc(row.ratio)}</span>` : ''}<span>${esc(tr('makeTakes'))}</span></span></template>`)).join('');
    const sets = CANVAS_RECIPE_SETS.map(set => `<button type="button" class="dc-qm-set" data-dc-action="recipe-set" data-value="${esc(set.id)}" data-dc-k="${esc((set.id + ' ' + said(set.label) + ' ' + said(set.short)).toLowerCase())}"><span><b>${esc(said(set.label))}</b><small>${esc(said(set.short))}</small></span>${SET_GLYPH.replace('{labels}', [[56, 39, 'face'], [176, 21, 'upper'], [176, 56, 'outfit']].map(([x, y, id]) => `<text x="${x}" y="${y}">${esc(said(canvasRecipe(id).label).split(' ')[0])}</text>`).join('') + `<text x="368" y="39">${esc(tr('video'))}</text>`)}</button>`).join('');
    const mark = { ai: ICON.ai, direct: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.6l2.6 2.6-7.6 7.6-3.2.6.6-3.2z"/><path d="M9.4 4l2.6 2.6"/></svg>' };
    const find = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.4"/><path d="M10.3 10.3L14 14"/></svg>';
    return `<div class="dc-qm-mode" role="tablist" aria-label="${esc(tr('menuModes'))}"><span class="dc-qm-thumb" aria-hidden="true"></span>${['ai', 'direct'].map(mode => `<button type="button" role="tab" data-dc-action="add-mode" data-value="${mode}">${mark[mode]}<span>${esc(tr(mode === 'ai' ? 'modeAi' : 'modeDirect'))}</span></button>`).join('')}</div>
      <div class="dc-qm-body" data-dc-qm-body>
      <section class="dc-qm-pane" data-dc-pane="ai"><label class="dc-qm-ask">${ICON.ai}<input data-dc-menu-q data-dc-ask autocomplete="off" placeholder="${esc(tr('menuAskAi'))}"><kbd>Enter</kbd></label>
        <div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuSay'))}<span>${esc(tr('menuSayHint'))}</span></p><div class="dc-qm-says">${sayings().map(words => `<button type="button" class="dc-qm-say" data-dc-action="say" data-value="${esc(words)}">${esc(words)}</button>`).join('')}</div></div>
        <p class="dc-qm-drop">${ICON.upload}<span>${esc(tr('menuDrop'))}</span></p></section>
      <section class="dc-qm-pane" data-dc-pane="direct"><label class="dc-qm-ask dc-qm-find">${find}<input data-dc-menu-q autocomplete="off" placeholder="${esc(tr('menuFind'))}"></label><p class="dc-qm-none" data-dc-menu-none hidden>${esc(tr('menuNone'))}</p>
        <div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuRecipes'))}<span>${esc(tr('menuRecipesHint'))}</span></p><div class="dc-qm-recipes">${recipes}</div><div class="dc-qm-readout" data-dc-qm-readout>${esc(tr('recipeIdle'))}</div></div>
        <div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuSets'))}<span>${esc(tr('menuSetsHint'))}</span></p>${sets}</div>
        <div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuBlank'))}<span>${esc(tr('menuBlankHint'))}</span></p><div class="dc-qm-brings dc-qm-blank">${tiles}</div></div>
        ${bringRow ? `<div class="dc-qm-group"><p class="dc-qm-cap">${esc(tr('menuResource'))}</p><div class="dc-qm-brings">${bringRow}</div></div>` : ''}</section></div>`;
  }
  // The open way's height, so that changing way grows or shrinks the window instead of jumping; hovering a recipe says what it fills in.
  function fitAddWindow(menu) { const body = menu.querySelector('[data-dc-qm-body]'), pane = menu.querySelector(`[data-dc-pane="${menu.dataset.mode}"]`); if (!body || !pane) return;
    // On a low screen the open way scrolls inside the window rather than running off the canvas.
    // (A measured height is rounded down, and under the app's zoom on a 4K screen that cut the last row off: so the height is
    // only the path of the change, and once there the window takes the height its contents need, unless it has to scroll.)
    const room = (viewport()?.clientHeight || innerHeight) - 70 - (menu.offsetHeight - body.offsetHeight), need = pane.scrollHeight + 2, tall = Math.max(160, Math.min(need, room)), fits = need <= room;
    if (!body.style.height || body.style.height === 'auto') { body.style.height = body.offsetHeight + 'px'; void body.offsetHeight; }
    body.style.height = tall + 'px'; body.classList.toggle('is-scroll', !fits); clearTimeout(body.dcAuto);
    if (fits) body.dcAuto = setTimeout(() => { if (menu.dataset.mode === pane.dataset.dcPane) body.style.height = 'auto'; }, 480); }
  // How an empty canvas begins. In the middle, the one line most people start with: what to make, said to the canvas AI, which
  // puts the cards down and goes on; the presets under it. Below, the other way in: making it by hand, after which the canvas
  // stands empty and says where to double-click (the add window opens there). The way chosen is the add window's way too.
  function paintStart() { const box = host?.querySelector('[data-dc-start]'); if (!box) return;
    const way = Boolean(s.board) && !s.board.nodes.length && !s.menu && !s.ai && !s.picker ? addMode() : '';
    if (!way) { box.hidden = true; box.innerHTML = ''; delete box.dataset.way; return; }
    // (Drawn once per way, so what is being typed survives the canvas being drawn again.)
    if (box.dataset.way === way + ':' + s.board.id && !box.hidden) return; box.dataset.way = way + ':' + s.board.id; box.hidden = false; box.className = 'dc-start is-' + way;
    const arrow = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5"/></svg>', hand = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.8 2.6l2.6 2.6-7.6 7.6-3.2.6.6-3.2z"/><path d="M9.4 4l2.6 2.6"/></svg>';
    box.innerHTML = way === 'ai'
      ? `<div class="dc-start-ai"><span class="dc-start-glow" aria-hidden="true"></span><h2>${esc(tr('startTitle'))}</h2><p>${esc(tr('startText'))}</p>
        <div class="dc-start-ask">${ICON.ai}<textarea data-dc-start-q rows="2" maxlength="4000" placeholder="${esc(tr('startPlaceholder'))}"></textarea><button type="button" class="dc-start-go" data-dc-action="start-send" aria-label="${esc(tr('startSend'))}">${arrow}</button></div>
        <div class="dc-start-presets"><span>${esc(tr('startPresets'))}</span>${Object.entries(PRESETS).map(([id, row]) => `<button type="button" data-dc-action="preset" data-value="${esc(id)}" title="${esc(tr('presetShort_' + id))}">${ICON[row.icon]}<b>${esc(tr('presetTitle_' + id))}</b></button>`).join('')}</div>
        <button type="button" class="dc-start-other" data-dc-action="start-way" data-value="direct"><span>${esc(tr('startOr'))}</span>${hand}<b>${esc(tr('startDirect'))}</b></button></div>`
      : `<div class="dc-start-hand"><span class="dc-start-ring" aria-hidden="true"><i></i><i></i></span><p>${esc(tr('startHand'))}</p><small>${esc(tr('startHandMore'))}</small>
        <button type="button" class="dc-start-other" data-dc-action="start-way" data-value="ai">${ICON.ai}<b>${esc(tr('startBackAi'))}</b></button></div>`;
    const area = box.querySelector('[data-dc-start-q]'); if (!area) return;
    area.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); void action('start-send', ''); } });
    requestAnimationFrame(() => area.focus({ preventScroll: true })); }
  // Grown by a change of way near the bottom: moved up so it stays inside the canvas.
  function keepMenuIn(menu) { const port = viewport(), h = port?.clientHeight || 0, body = menu.querySelector('[data-dc-qm-body]'), pane = menu.querySelector(`[data-dc-pane="${menu.dataset.mode}"]`); if (!h || !body || !pane) return; const tall = menu.offsetHeight - body.offsetHeight + Math.min(pane.scrollHeight, parseFloat(body.style.height) || pane.scrollHeight), top = parseFloat(menu.style.top) || 0; if (top + tall > h - 12) menu.style.top = Math.max(58, h - tall - 12) + 'px'; }
  // Said in the AI way: the AI box opens where the window was and the words go at once (once the signed-in AIs are known).
  async function askNow(words) { openAi([], s.menu?.at || centre()); await loadAis(); if (s.ai) return sendAsk(words); }
  function bindAddWindow(menu) {
    for (const pane of menu.querySelectorAll('[data-dc-pane]')) pane.inert = pane.dataset.dcPane !== menu.dataset.mode;
    fitAddWindow(menu); const readout = menu.querySelector('[data-dc-qm-readout]'), idle = readout?.innerHTML || '';
    for (const tile of menu.querySelectorAll('.dc-qm-rc')) { const say = () => { if (readout) readout.innerHTML = tile.querySelector('template[data-dc-readout]')?.innerHTML || idle; };
      tile.addEventListener('pointerenter', say); tile.addEventListener('focus', say); tile.addEventListener('pointerleave', () => { if (readout) readout.innerHTML = idle; }); }
  }
  // A card from a recipe: its model, shape and words filled in, the first [blank] selected to type over.
  function pickBlank() { requestAnimationFrame(() => { const area = host?.querySelector('[data-dc-prompt]'); if (!area) return; area.focus({ preventScroll: true }); const blank = firstBlank(area.value); if (blank) area.setSelectionRange(blank[0], blank[1]); }); }
  const recipeProps = row => ({ title: said(row.label), prompt: row.prompt, ...(row.ratio ? { ratio: row.ratio } : {}), ...(row.recipeId ? { recipeId: row.recipeId } : {}) });
  function addRecipe(id) { const row = canvasRecipe(id), at = s.menu?.at || centre(); if (!row) return;
    if (!row.prompt) return addNode('image', at);
    if (addNode(row.kind, at, { props: recipeProps(row) })) pickBlank(); }
  function addRecipeSet(id) { const set = CANVAS_RECIPE_SETS.find(row => row.id === id), at = s.menu?.at || centre(); if (!set || full(set.cards.length + 1)) return;
    checkpoint(); const w = WIDTH.image, tall = Math.round(w * 4 / 3) + HEAD + 60, step = w + 120, cards = {};
    const where = { face: [at[0], at[1]], upper: [at[0] + step, at[1]], outfit: [at[0] + step, at[1] + tall + 80], video: [at[0] + step * 2, at[1] + Math.round(tall / 2)] };
    for (const rid of set.cards) { const row = canvasRecipe(rid); cards[rid] = addNode(row.kind, freeSpot(...where[rid], w, tall), { keep: true, props: recipeProps(row) }); }
    cards.video = addNode('video', freeSpot(...where.video, WIDTH.video, tall), { keep: true, props: { title: said(set.label), prompt: set.video.prompt, seconds: set.video.seconds } });
    for (const [one, two] of set.wires) { const wire = { id: uid(), from: cards[one]?.id, to: cards[two]?.id }; if (wire.from && wire.to && canWire(wire.from, wire.to)) s.board.wires.push(wire); }
    if (cards.face) s.picked = new Set([cards.face.id]); touch(); paint(); pickBlank(); }
  // Typing in the menu narrows it; a group with nothing left goes, and with nothing at all Enter asks the AI.
  function narrowMenu(input) { const menu = input.closest('[data-dc-menu]'), words = input.value.trim().toLowerCase(); let any = false;
    for (const el of menu.querySelectorAll('[data-dc-k]')) { const hit = !words || el.dataset.dcK.includes(words); el.hidden = !hit; any ||= hit; }
    for (const group of menu.querySelectorAll('.dc-qm-group')) group.hidden = Boolean(words) && !group.querySelector('[data-dc-k]:not([hidden])');
    menu.querySelector('[data-dc-menu-none]').hidden = !words || any; }
  function paintAi() { const box = host?.querySelector('[data-dc-ai]'); if (!box) return; const open = s.ai; if (!open || !s.board) { box.hidden = true; ai.key = ai.formKey = ''; return; }
    if (box.hidden || !box.firstChild) { box.innerHTML = `<div class="dc-ai-head"><span class="dc-ai-mark">${ICON.ai}</span><span class="dc-ai-whom" data-dc-ai-whom></span>${button('ai-close', '', { icon: '✕', title: tr('aiClose'), cls: 'dc-ai-x' })}</div><div class="dc-ai-thread" data-dc-ai-thread hidden></div><div class="dc-ai-form" data-dc-ai-form></div>`; ai.key = ai.formKey = ''; }
    const cards = open.cardIds.map(byId).filter(Boolean), turns = [...s.asks.items.filter(item => related(open, item)).slice(-4), ...s.asks.running.filter(item => related(open, item))];
    const key = JSON.stringify([open.preset, cards.map(node => [node.id, titleOf(node)]), turns.map(item => [item.id, item.status, item.say, item.error, (item.wants || []).length, (item.offer || []).length]), s.board.nodes.length]);
    if (key !== ai.key) { ai.key = key; box.querySelector('[data-dc-ai-whom]').textContent = open.preset ? tr(PRESETS[open.preset].name) : !cards.length ? tr('aiWhomNone') : cards.length === 1 ? titleOf(cards[0]) : tr('aiWhomMany', { name: titleOf(cards[0]), count: cards.length - 1 });
      const thread = box.querySelector('[data-dc-ai-thread]'); thread.innerHTML = turns.map(aiTurn).join(''); thread.hidden = !turns.length; thread.scrollTop = thread.scrollHeight; tick(); }
    const provider = aiProvider(), model = aiModel(provider), depth = aiDepth(provider, model), formKey = JSON.stringify([ai.providers?.map(row => row.id), provider?.id, model?.id, depth?.id, cards.length > 0, open.preset, open.options]);
    if (formKey !== ai.formKey) { ai.formKey = formKey; const form = box.querySelector('[data-dc-ai-form]'), kept = form.querySelector('[data-dc-ai-text]')?.value ?? open.text, focused = doc().activeElement?.matches?.('[data-dc-ai-text]');
      const way = PRESETS[open.preset], film = way ? `<p class="dc-note">${esc(tr(way.note))}</p><div class="dc-ai-foot">${way.length ? `<select class="dc-select" data-dc-ai-option="seconds" aria-label="${esc(tr('length'))}">${(way.lengths || [[30, 'filmLength30'], [60, 'filmLength60'], [120, 'filmLength120']]).map(([value, label]) => option(value, tr(label), open.options.seconds)).join('')}</select>` : ''}${way.noRatio ? '' : `<select class="dc-select" data-dc-ai-option="ratio" aria-label="${esc(tr('ratio'))}">${[['16:9', 'filmWide'], ['9:16', 'filmTall'], ['1:1', 'filmSquare']].map(([value, label]) => option(value, tr(label), open.options.ratio)).join('')}</select>`}${way.canMontage ? `<label class="dc-check" title="${esc(tr('shortsMontageHint'))}"><input type="checkbox" data-dc-ai-option="montage"${open.options.montage ? ' checked' : ''}><span>${esc(tr('shortsMontage'))}</span></label>` : ''}</div>` : '';
      form.innerHTML = `${film}<textarea class="dc-ai-text" data-dc-ai-text rows="${open.preset ? 4 : 2}" maxlength="4000" placeholder="${esc(open.group ? tr('reviseAsk', { name: open.groupName || '' }) : tr(way ? way.ask : cards.length ? 'aiAskCard' : 'aiAskNew'))}"></textarea>`
        + (!ai.providers ? `<p class="dc-note">${esc(tr('aiLooking'))}</p>` : !provider ? `<p class="dc-note is-bad">${esc(tr('aiNone'))}</p>`
          : `<div class="dc-ai-foot"><select class="dc-select" data-dc-ai-choice="provider" aria-label="${esc(tr('aiWhich'))}" title="${esc(tr('aiWhich'))}">${ai.providers.map(row => option(row.id, aiName(row.id) + (row.id === AI_RECOMMENDED.provider ? ' · ' + tr('aiRecommended') : ''), provider.id)).join('')}</select>`
            + `<select class="dc-select" data-dc-ai-choice="model" aria-label="${esc(tr('aiModel'))}" title="${esc(tr('aiModel'))}">${provider.models.map(row => option(row.id, row.name, model.id)).join('')}</select>`
            + (depth ? `<select class="dc-select" data-dc-ai-choice="reasoning" aria-label="${esc(tr('aiDepth'))}" title="${esc(tr('aiDepth'))}">${model.reasoningEfforts.map(row => option(row.id, tr('aiDepthOption', { depth: DEPTHS.includes(row.id) ? tr('depth_' + row.id) : row.name }), depth.id)).join('')}</select>` : '')
            + `<span class="dc-grow"></span>${button('ai-send', tr('aiSend'), { cls: 'dc-run' })}</div>`);
      const area = form.querySelector('[data-dc-ai-text]'); area.value = kept; if (focused) area.focus(); }
    box.hidden = false; }
  // The cards an AI is working at show it, wherever the box is.
  function paintAsking() { const busy = new Set(s.asks.running.flatMap(item => item.cardIds)); for (const [id, el] of els) el.classList.toggle('is-asking', busy.has(id)); }
  async function sendAsk(words, use, symptoms, extra) { const open = s.ai, area = host.querySelector('[data-dc-ai-text]'), text = (words ?? area?.value ?? '').trim(), provider = aiProvider(), model = aiModel(provider), depth = aiDepth(provider, model); if (!open || !text || !provider) return;
    await flush(); // the AI reads the canvas as it is saved
    const data = await request(base() + '/ask', { text, cardIds: open.cardIds.filter(byId), ...(open.at && !open.cardIds.length ? { at: { x: Math.round(open.at[0]), y: Math.round(open.at[1]) } } : {}), ...(use ? { use } : {}), ...(symptoms?.length ? { symptoms } : {}), ...(extra?.chosen ? { chosen: true } : {}), ...(open.preset && !words ? { preset: open.preset, options: open.options } : {}), ...(open.group ? { group: open.group, ...(open.groupIds ? { nodeIds: open.groupIds, groupName: open.groupName } : {}) } : {}), provider: provider.id, model: model?.id, reasoning: depth?.id });
    if (open.preset && !words) { open.preset = ''; ai.formKey = ''; ai.laying = data.ask.id; } // the preset goes with the first request; the box then goes on as an ordinary one
    if (!words && area?.isConnected) { area.value = ''; open.text = ''; } s.asks.running.push(data.ask); ai.key = ''; paintAi(); paintAsking(); placeAi(); schedule(true); }
  // The box stands where it does not hide what it brings: under the cards it is about (in place of the making box; new
  // cards land to their right), or left of the spot it was asked at (new cards land on the spot).
  function placeAi() { const box = host?.querySelector('[data-dc-ai]'), open = s.ai; if (!box || !open || box.hidden) return;
    const under = underHeight() * ui(), rect = viewport().getBoundingClientRect(), width = rect.width / ui(), height = (rect.height - under) / ui(), boxes = open.cardIds.map(id => geom.get(id)).filter(Boolean), hold = (value, low, high) => Math.max(low, Math.min(high, value)); let x, y;
    if (boxes.length) { const left = Math.min(...boxes.map(item => item.x)), top = Math.min(...boxes.map(item => item.y)); [x, y] = dock(box, { x: left, y: top, w: Math.max(...boxes.map(item => item.x + item.w)) - left, h: Math.max(...boxes.map(item => item.y + item.h)) - top }, width, height); }
    else if (open.at) { [x, y] = toScreen(...open.at); x -= box.offsetWidth + 24; }
    else { x = width / 2 - box.offsetWidth / 2; y = height / 3; }
    box.style.left = hold(x, 12, Math.max(12, width - box.offsetWidth - 12)) + 'px'; box.style.top = hold(y, 58, Math.max(58, height - box.offsetHeight - 12)) + 'px'; }
  // Cards that are out of sight are brought into the middle of the screen.
  function reveal(ids) { const boxes = ids.map(id => geom.get(id)).filter(Boolean); if (!boxes.length) return; const rect = viewport().getBoundingClientRect(), width = rect.width / ui(), height = rect.height / ui();
    const left = Math.min(...boxes.map(item => item.x)), top = Math.min(...boxes.map(item => item.y)), right = Math.max(...boxes.map(item => item.x + item.w)), bottom = Math.max(...boxes.map(item => item.y + item.h)), [a, b] = toScreen(left, top), [c, d] = toScreen(right, bottom);
    if (a >= 12 && b >= 58 && c <= width - 12 && d <= height - 12) return; s.view.x = width / 2 - (left + right) / 2 * s.view.k; s.view.y = height / 2 - (top + bottom) / 2 * s.view.k; applyView(); topKey = ''; paintTop(); }
  // A floating box belongs under its card. When there is no room there it stands beside the card (right, else left), so it
  // does not cover what the card shows; only when it fits nowhere does it cover part of the card.
  function dock(el, box, width, height) { const [x, y] = toScreen(box.x, box.y + box.h), [right, top] = toScreen(box.x + box.w, box.y), [left] = toScreen(box.x, box.y), w = el.offsetWidth, h = el.offsetHeight, hold = (value, low, high) => Math.max(low, Math.min(high, value));
    if (y + 14 + h <= height - 12) return [hold(x, 12, Math.max(12, width - w - 12)), Math.max(58, y + 14)];
    if (right + 14 + w <= width - 12) return [right + 14, hold(top, 58, Math.max(58, height - h - 12))];
    if (left - 14 - w >= 12) return [left - 14 - w, hold(top, 58, Math.max(58, height - h - 12))];
    return [hold(x, 12, Math.max(12, width - w - 12)), hold(y + 14, 58, Math.max(58, height - h - 12))]; }
  // The floating parts follow the cards they belong to.
  function place() { placeAi(); const tool = host?.querySelector('[data-dc-tool]'), bar = host?.querySelector('[data-dc-bar]'), boxes = [...s.picked].map(id => geom.get(id)).filter(Boolean); if (!boxes.length) return clearPulse();
    const left = Math.min(...boxes.map(box => box.x)), top = Math.min(...boxes.map(box => box.y)), right = Math.max(...boxes.map(box => box.x + box.w));
    // Kept inside the screen: a card at the edge still has its tools and its making box in reach.
    // (With the sound panel open at the bottom, the card's tools keep to the canvas above it.)
    const rect = viewport().getBoundingClientRect(), under = underHeight() * ui(), width = rect.width / ui(), height = (rect.height - under) / ui(), hold = (value, low, high) => Math.max(low, Math.min(high, value));
    // Placed by its width with every name folded, and held by its left edge: a name opening under the pointer pushes only what is
    // to its right, so the icon under the pointer stays where it is (centred on its full width, the whole row slid about).
    if (tool) { const [x, y] = toScreen((left + right) / 2, top), half = (Number(tool.dataset.folded) || tool.offsetWidth) / 2; tool.style.left = hold(x, half + 12, Math.max(half + 12, width - half - 12)) - half + 'px'; tool.style.top = Math.max(y - 10, 58 + tool.offsetHeight) + 'px'; }
    if (bar && boxes.length === 1) { const [x, y] = dock(bar, boxes[0], width, height); bar.style.left = x + 'px'; bar.style.top = y + 'px'; }
    // The frame strip hangs under its card, centred on it, kept on screen.
    { const strip = host.querySelector('[data-dc-grab]'), box = s.grab && geom.get(s.grab.id); if (strip && !strip.hidden && box) { const [x, y] = toScreen(box.x + box.w / 2, box.y + box.h), across = toScreen(box.x + box.w, 0)[0] - toScreen(box.x, 0)[0]; strip.style.width = Math.round(hold(across, 360, 520)) + 'px';
      strip.style.left = hold(x - strip.offsetWidth / 2, 12, Math.max(12, width - strip.offsetWidth - 12)) + 'px'; strip.style.top = hold(y + 12, 58, Math.max(58, height - strip.offsetHeight - 12)) + 'px'; } }
    liftPulse(); }
  function liftPulse() { clearPulse(); const bar = host?.querySelector('[data-dc-bar]'), pulse = host?.querySelector('[data-dc-pulse]'); if (!bar || bar.hidden || !pulse || pulse.hidden || s.picked.size !== 1) return;
    // The AI's box at the bottom right never lies over the picked card's box: it moves up above it, between it and the steps at
    // the top; with no room there it is tucked to its first line (opened again with its button), and moved up if that still meets.
    const over = () => { const b = bar.getBoundingClientRect(), p = pulse.getBoundingClientRect(); return p.width && b.width && p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top; };
    const fit = () => { const b = bar.getBoundingClientRect(), p = pulse.getBoundingClientRect(), stage = pulse.offsetParent?.getBoundingClientRect() || viewport().getBoundingClientRect(), steps = host.querySelector('[data-dc-steps]'), roof = steps && !steps.hidden ? steps.getBoundingClientRect().bottom + 8 : stage.top + 12;
      if (b.top - 8 - roof < p.height) return false; pulse.style.bottom = ((stage.bottom - b.top) / ui() + 8) + 'px'; return true; };
    if (!over() || fit() || pulseShownFor === [...s.picked][0]) return; pulse.classList.add('is-tucked'); const fold = pulse.querySelector('.dc-pulse-fold'); if (fold) { fold.textContent = '+'; fold.title = fold.ariaLabel = tr('pulseOpen'); } if (over()) fit(); }
  function clearPulse() { const pulse = host?.querySelector('[data-dc-pulse]'); if (pulse) { pulse.style.bottom = ''; pulse.style.right = ''; pulse.classList.remove('is-tucked'); } }
  // What is going on, in one place at the bottom right: the AI at work (which, how long, what step, what it last said) and the
  // card being made with how many wait. Work the AI does without making a card (writing, reading its plan, looking at what was
  // made) otherwise shows nowhere, and its cards only appear at the end. When it is over it says so for a moment, then goes.
  let pulseKey = '', pulseDone = null, pulseFolded = false, pulseShownFor = '';
  // Where a preset's work stands once the AI has stopped: still work left, and whether the AI asked something first.
  // ('approve' — the stage waits for the person's approval; 'ask' — the AI asked a question; 'go' — it can simply go on.)
  const ASKED = /[?？]\s*$|말씀해 주세요|골라 주세요|알려 주세요|정해 주세요|들어 보시고|확인해 주세요|tell me|let me know|choose|which one/i;
  function paused() { if (s.asks.running.length || s.board?.state?.active || s.board?.state?.queued?.length) return null;
    const rows = steps(), now = rows.find(row => row.current); if (!rows.length || !now) return null;
    const last = [...s.asks.items].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0]; if (!last || !['done', 'stopped', 'failed'].includes(last.status)) return null;
    const waits = ['direction', 'pictures'].includes(now.key) && now.group && !(now.group.approved && !now.group.approved.changed);
    return { item: last, kind: waits ? 'approve' : now.key === 'voices' ? 'voice' : ['song', 'faces'].includes(now.key) ? now.key : (last.stuck || []).length || ASKED.test(String(last.say || '').trim()) ? 'ask' : 'go' }; }
  async function continueAsk(item) { if (!item) return; await flush();
    const data = await request(base() + '/ask', { text: tr(paused()?.kind === 'ask' ? 'continueAskChoose' : 'continueAsk'), cardIds: [], provider: item.provider, model: item.model, ...(item.reasoning ? { reasoning: item.reasoning } : {}) });
    s.asks.running.push(data.ask); ai.key = ''; if (host?.querySelector('[data-dc-pulse]')) host.querySelector('[data-dc-pulse]').dataset.key = ''; paintAi(); paintAsking(); paintPulse(); schedule(true); }
  // Laying a preset out the first time takes minutes (writing, reading it once more, laying the cards): how long it usually
  // takes and which of the three it is at, so nobody takes the wait for a hang. (Measured on real boards, 2026-11.)
  const LAY_MINUTES = { film: [7, 12], mv: [8, 18], drama: [7, 12], shorts: [3, 7] };
  const layEta = item => { if (!item?.preset || !['thinking', 'checking', 'making'].includes(item.status)) return ''; const [min, max] = LAY_MINUTES[item.preset] || [4, 9], step = item.status === 'checking' ? 2 : item.status === 'making' ? 3 : 1;
    return `<p class="dc-ai-eta">${esc(tr('layEta', { min, max, step }))}</p>`; };
  // (The AI asked something: the answer is written right here, under the question — or Go on lets it choose.)
  // The looks a place is offered in ("… · 안 A / B / C"): while more than one stands on the canvas, made and not set aside, the person has
  // not chosen yet. They choose with a button — on the card or in the corner box — or say in words what to draw instead; no button
  // lets the AI choose for them.
  function looksNow() { if (!s.board || s.board.preset?.id !== 'shorts' || s.asks.running.length) return [];
    const rows = s.board.nodes.filter(node => node.kind === 'image' && /·\s*(?:안|look)\s*[A-Z]\s*$/i.test(node.title || '') && !/^\s*\((?:보류|set aside)\)/i.test(node.title || '') && result(node)?.status === 'done' && !result(node)?.earlier); return rows.length > 1 ? rows : []; }
  const lookLetter = node => (/([A-Z])\s*$/i.exec(node.title || '')?.[1] || '?').toUpperCase();
  async function chooseLook(node) { if (!node) return; if (s.viewing) { s.viewing = ''; paintViewer(); } const last = [...(s.asks?.items || [])].filter(row => row?.provider).sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1); await flush();
    const data = await request(base() + '/ask', { text: tr('lookChooseAsk', { t: node.title || '' }), cardIds: [], provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) });
    s.asks.running.push(data.ask); ai.key = ''; paint(); paintAsking(); paintPulse(); schedule(true); }
  const continueRow = (item, kind) => { const asked = kind === 'ask', go = ['ask', 'go'].includes(kind), looks = looksNow();
    if (looks.length) return `<div class="dc-go-on is-ask"><p class="dc-go-state">${esc(tr('lookChoose', { n: looks.length }))}</p><div class="dc-go-actions dc-look-row">${looks.map(node => button('look-choose', tr('lookChooseOne', { x: lookLetter(node) }), { value: node.id, cls: 'is-primary', title: node.title || '' })).join('')}</div><p class="dc-go-hint">${esc(tr('lookNoneHint'))}</p><textarea class="dc-answer-text" data-dc-answer rows="2" placeholder="${esc(tr('lookNonePlaceholder'))}"></textarea><div class="dc-go-actions">${button('ai-answer', tr('answerSend'), { value: item.id })}</div></div>`;
    return `<div class="dc-go-on${asked ? ' is-ask' : ''}"><p class="dc-go-state">${esc(tr('pause_' + kind))}</p>${asked ? `<p class="dc-go-hint">${esc(tr('continueAskedHint'))}</p><textarea class="dc-answer-text" data-dc-answer rows="2" placeholder="${esc(tr('answerPlaceholder'))}"></textarea>` : ''}`
      + (go ? `<div class="dc-go-actions">${asked ? button('ai-continue', tr('continueGo'), { value: item.id, cls: 'dc-go-ghost', title: tr('continueAskedHint') }) + button('ai-answer', tr('answerSend'), { value: item.id, cls: 'is-primary' }) : button('ai-continue', tr('continueGo'), { value: item.id, cls: 'is-primary', title: tr('continueHint') })}</div>` : '') + '</div>'; };
  async function answerAsk(item, box) { const area = box?.querySelector('[data-dc-answer]'), text = (area?.value || '').trim(); if (!item || !text) { area?.focus(); return; } await flush();
    const data = await request(base() + '/ask', { text, cardIds: [], provider: item.provider, model: item.model, ...(item.reasoning ? { reasoning: item.reasoning } : {}) });
    s.asks.running.push(data.ask); ai.key = ''; if (box) box.dataset.key = ''; paintAi(); paintAsking(); paintPulse(); schedule(true); }
  function paintPulse() { const box = host?.querySelector('[data-dc-pulse]'); if (!box || !s.board) return; queueMicrotask(liftPulse);
    const ask = [...s.asks.running].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0], full = ask && (s.asks.items.find(row => row.id === ask.id) || ask), state = s.board.state, active = state?.active, waiting = state?.queued?.length || 0;
    if (!ask && pulseKey.startsWith('ask:')) { const last = s.asks.items.find(row => row.id === pulseKey.split(':')[1]); pulseDone = { at: Date.now(), failed: last?.status === 'failed', error: last?.error || '' }; }
    const recent = pulseDone && Date.now() - pulseDone.at < (pulseDone.failed ? 30000 : 6000);
    const rest = !ask && !active ? paused() : null;
    if (rest) { const said = String(rest.item.say || '').trim(), who = [aiName(rest.item.provider), ai.providers?.find(row => row.id === rest.item.provider)?.models.find(row => row.id === rest.item.model)?.name || rest.item.model].filter(Boolean).join(' · '), key = JSON.stringify(['rest', stuckNow().map(node => node.id).join(), rest.item.id, rest.kind, said, who]);
      box.hidden = false; pulseKey = ''; pulseDone = null; if (key === box.dataset.key) return; box.dataset.key = key; box.className = 'dc-pulse is-rest' + (pulseFolded ? ' is-folded' : '');
      box.innerHTML = `<p class="dc-pulse-head"><span class="dc-pulse-dot is-still"></span><b>${esc(who)}</b><button type="button" class="dc-pulse-fold" data-dc-action="pulse-fold" title="${esc(tr(pulseFolded ? 'pulseOpen' : 'pulseFold'))}" aria-label="${esc(tr(pulseFolded ? 'pulseOpen' : 'pulseFold'))}">${pulseFolded ? '+' : '–'}</button></p>${said ? `<p class="dc-pulse-said" data-dc-pulse-said>${esc(said)}</p>` : ''}${stuckButtons(' dc-pulse-stuck')}${continueRow(rest.item, rest.kind)}`; return; }
    if (!ask && !active && !recent) { box.hidden = true; pulseKey = ''; return; }
    const step = !ask ? '' : full.status === 'checking' ? tr('aiChecking') : full.status === 'making' ? tr('aiMaking', { count: (full.watching || []).length || 1 }) : full.status === 'looking' ? tr('aiWatching') : full.status === 'waiting' ? tr('pulseWaiting') : tr('aiThinking');
    const making = active ? byId(active.nodeId) : null, card = making ? tr('pulseCard', { title: making.title || tr(making.kind), waiting }) : '';
    const said = ask ? String(full.say || '').trim() : '', who = ask ? [aiName(full.provider), ai.providers?.find(row => row.id === full.provider)?.models.find(row => row.id === full.model)?.name || full.model].filter(Boolean).join(' · ') : '';
    if (ask && !ai.providers && !ai.loadingNames) { ai.loadingNames = true; void loadAis().then(() => { box.dataset.key = ''; paintPulse(); }).catch(() => {}); }
    const key = JSON.stringify([ask?.id, full?.status, said, who, active?.nodeId, waiting, recent && pulseDone, full?.wants?.length || 0]); pulseKey = ask ? 'ask:' + ask.id : active ? 'card' : pulseKey; box.hidden = false;
    if (key === box.dataset.key) return; const was = box.querySelector('[data-dc-pulse-said]'), wasText = was?.textContent || '', wasTop = was?.scrollTop || 0; box.dataset.key = key;
    box.className = 'dc-pulse' + (ask ? ' is-ai' : '') + (ask && pulseFolded ? ' is-folded' : '') + (recent && !ask && !active ? pulseDone.failed ? ' is-bad' : ' is-done' : '');
    box.innerHTML = ask ? `<p class="dc-pulse-head"><span class="dc-pulse-dot"></span><b>${esc(who)}</b><span class="dc-pulse-clock" data-dc-ai-clock="${esc(full.at)}"></span><button type="button" class="dc-pulse-fold" data-dc-action="pulse-fold" title="${esc(tr(pulseFolded ? 'pulseOpen' : 'pulseFold'))}" aria-label="${esc(tr(pulseFolded ? 'pulseOpen' : 'pulseFold'))}">${pulseFolded ? '+' : '–'}</button></p><p class="dc-pulse-step">${esc(step)}</p>${layEta(full)}${said ? `<p class="dc-pulse-said" data-dc-pulse-said>${esc(said)}</p>` : ''}${full.status === 'waiting' && (full.wants || []).length ? `<div class="dc-ai-ask dc-pulse-ask"><p>${esc(tr('aiWants'))}</p><ul>${[...full.wants.map(row => tr(row.op === 'remove' ? 'aiWantRemove' : row.op === 'unwire' ? 'aiWantUnwire' : 'aiWantSet', { title: row.title || '', from: row.from || '', to: row.to || '' })).reduce((seen, line) => seen.set(line, (seen.get(line) || 0) + 1), new Map())].map(([line, count]) => `<li>${esc(line)}${count > 1 ? ` × ${count}` : ''}</li>`).join('')}</ul><p class="dc-ai-row">${button('ai-go', tr('aiGo'), { value: full.id, cls: 'is-primary' })}${button('ai-stop', tr('aiNo'), { value: full.id })}</p></div>` : ''}${card ? `<button type="button" class="dc-pulse-card" data-dc-action="pulse-card" data-value="${esc(active.nodeId)}"><span class="dc-pulse-bar"></span><span>${esc(card)}</span></button>` : ''}`
      : active ? `<button type="button" class="dc-pulse-card" data-dc-action="pulse-card" data-value="${esc(active.nodeId)}"><span class="dc-pulse-bar"></span><span>${esc(card)}</span><span class="dc-pulse-clock" data-dc-ai-clock="${esc(active.startedAt)}"></span></button>`
      : `<p class="dc-pulse-step">${esc(pulseDone.failed ? tr('pulseFailed', { reason: pulseDone.error || tr('error') }) : tr('pulseDone'))}</p>`;
    { const now = box.querySelector('[data-dc-pulse-said]'); if (now) now.scrollTop = now.textContent === wasText ? wasTop : 0; }
    tick(); if (recent && !ask && !active) setTimeout(paintPulse, pulseDone.failed ? 30100 : 6100); }
  function paint(force = false) { if (!host || !s.board) { paintTop(); return; } paintNodes(force); paintBar(); paintTools(); paintGrab(); paintMenu(); paintStart(); paintAi(); paintAsking(); paintPulse(); if (s.look) paintLook(); place(); paintTop(); paintSteps(); paintRowNav(); paintSound(); paintFilm(); followRoute(); }
  // Director › Film and › Canvas are this canvas's two views: the address says which is shown, and a switch made inside
  // ("Film view", the film's way back to its cards, a card opened from elsewhere) moves the address and the menu along.
  function followRoute() { const view = filmView.on() ? 'film' : 'canvas', where = doc().defaultView?.location; if (!where || s.route === view && where.hash.startsWith('#director/' + view)) return;
    s.route = view; const query = where.hash.split('?')[1]; if (/^#director\/(?:film|canvas)(?:\?|$)/.test(where.hash) || !where.hash) where.hash = '#director/' + view + (query ? '?' + query : ''); }
  function showRoute(name) { s.route = name === 'canvas' ? 'canvas' : 'film'; if (!host || !s.board) return Boolean(host);
    if (s.route === 'film' && !filmView.on()) filmView.open(); else if (s.route === 'canvas' && filmView.on()) filmView.showCards?.(); paint(); return true; }

  // --- what can be done on the canvas ------------------------------------------
  // A wire may not point back at what feeds it, and a text card takes nothing in.
  function canWire(from, to) { const a = byId(from), b = byId(to); if (!a || !b || from === to || !TAKES[b.kind].includes(a.kind) || holds(b) || s.board.wires.some(wire => wire.from === from && wire.to === to)) return false;
    const seen = new Set(), walk = id => id === from || !seen.has(id) && (seen.add(id), s.board.wires.some(wire => wire.from === id && walk(wire.to))); return !walk(to); }
  const nearestRatio = size => size ? Object.keys(RATIOS).sort((a, b) => Math.abs(RATIOS[a][0] / RATIOS[a][1] - size[0] / size[1]) - Math.abs(RATIOS[b][0] / RATIOS[b][1] - size[0] / size[1]))[0] : '16:9';
  // A canvas holds so many cards; one more than that is refused with what to do about it, not dropped quietly.
  function full(more = 1) { const limit = s.board?.limits?.cards; if (!limit || s.board.nodes.length + more <= limit) return false; toast(tr('canvasFull', { limit: limit.toLocaleString() }), { kind: 'error' }); return true; }
  function addNode(kind, at, { from = null, file = null, keep = false, props = null } = {}) {
    if (full()) return null;
    if (!keep) checkpoint(); const source = from && byId(from.id), node = { id: uid(), kind, title: '', x: Math.round(at[0]), y: Math.round(at[1]), w: WIDTH[kind] };
    if (kind === 'text') node.text = '';
    else if (kind === 'audio') { node.prompt = ''; node.lyrics = ''; node.mode = 'voice'; node.seconds = 60; if (file) { node.fileId = file.fileId; node.title = (file.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 80); } }
    else { node.prompt = ''; { const shape = source && source.kind !== 'text' ? source.size || media(source)?.size : null; node.ratio = shape ? nearestRatio(shape) : source?.ratio && source.kind !== 'text' ? source.ratio : s.board.preset?.options?.ratio || nearestRatio(null); } if (kind === 'video') { node.seconds = 5; node.start = true; }
      if (file) { node.fileId = file.fileId; node.title = (file.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 80); if (file.size) node.size = file.size; } }
    // (Put down by hand: made as it is asked, with none of the checks and retakes a preset's cards carry, and no "Must show".)
    if (kind === 'image' || kind === 'video') node.hand = true;
    if (props) Object.assign(node, props);
    s.board.nodes.push(node);
    if (!from && !file && !props && !keep) preferences.fresh(node);
    if (source) { const wire = from.side === 'out' ? { id: uid(), from: source.id, to: node.id } : { id: uid(), from: node.id, to: source.id }; if (canWire(wire.from, wire.to)) s.board.wires.push(wire); }
    s.picked = new Set([node.id]); s.wire = ''; s.menu = null; touch(); paint();
    const focus = kind === 'text' ? els.get(node.id)?.querySelector('[data-dc-text]') : host.querySelector('[data-dc-prompt]'); if (focus && !file && !props) focus.focus({ preventScroll: true });
    return node;
  }
  // Where a card made from another card lands: to its right (or its left when it feeds it), in the first empty place.
  function beside(source, side, kind) { const box = geom.get(source.id) || { x: source.x, y: source.y, w: source.w, h: 240 }, w = WIDTH[kind], h = kind === 'text' ? 160 : w * .6 + HEAD;
    return freeSpot(side === 'out' ? box.x + box.w + 120 : box.x - w - 120, box.y, w, h); }
  function openMenu(screen, at, from = null) { s.menu = { screen, at, from }; s.boardsOpen = false; paint(); }
  function removePicked() { if (s.wire) { checkpoint(); s.board.wires = s.board.wires.filter(wire => wire.id !== s.wire); s.wire = ''; touch(); return paint(); }
    if (!s.picked.size) return; checkpoint(); const gone = s.picked;
    s.board.nodes = s.board.nodes.filter(node => !gone.has(node.id)); s.board.wires = s.board.wires.filter(wire => !gone.has(wire.from) && !gone.has(wire.to));
    s.board.groups = s.board.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(id => !gone.has(id)) })).filter(group => group.nodeIds.length);
    s.picked = new Set(); touch(); paint(); }
  function duplicatePicked() { const nodes = [...s.picked].map(byId).filter(Boolean); if (!nodes.length || full(nodes.length)) return; checkpoint();
    const boxes = nodes.map(node => geom.get(node.id)), shift = Math.max(...boxes.map(box => box.y + box.h)) - Math.min(...boxes.map(box => box.y)) + 60, ids = new Map(nodes.map(node => [node.id, uid()]));
    for (const node of nodes) { const copy = { ...structuredClone(node), id: ids.get(node.id), y: node.y + shift }; s.board.nodes.push(copy);
      // The copy shows the same picture or video: what the first card made is kept as the copy's own.
      if (result(node)?.status === 'done') { s.board.results[copy.id] = structuredClone(result(node)); copies[copy.id] = node.id; } }
    for (const wire of [...s.board.wires]) if (ids.has(wire.to)) s.board.wires.push({ id: uid(), from: ids.get(wire.from) || wire.from, to: ids.get(wire.to) });
    s.picked = new Set(ids.values()); touch(); paint(); }
  function groupPicked() { const nodeIds = [...s.picked].filter(byId); if (nodeIds.length < 2) return; checkpoint();
    s.board.groups = s.board.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(id => !s.picked.has(id)) })).filter(group => group.nodeIds.length);
    s.board.groups.push({ id: uid(), name: '', nodeIds }); touch(); paint(); }
  // Making again keeps what was made: the server puts the new one down as its own card just below, fed by the same cards.
  async function run(id, extra = {}) { const node = byId(id); if (!node || node.kind === 'text' || working(node)) return;
    if (node.mode === 'join' && node.kind === 'video') { if (!inputs(node).some(row => row.kind === 'video')) { toast(tr('joinEmpty'), { kind: 'error' }); return; } }
    else if (node.mode === 'motion' && node.kind === 'video') { const wired = inputs(node); if (wired.filter(row => row.kind === 'image').length !== 1 || wired.filter(row => row.kind === 'video').length !== 1) { toast(tr('motionNeed'), { kind: 'error' }); return; } }
    else if (!(node.prompt || '').trim() && !inputs(node).some(row => row.kind === 'text' && (row.text || '').trim())) { toast(tr('needWords'), { kind: 'error' }); host.querySelector('[data-dc-prompt]')?.focus(); return; }
    let reader = null; if (node.kind === 'character') { await loadAis(); const provider = aiProvider(), model = aiModel(provider); reader = provider ? { provider: provider.id, model: model?.id || '', reasoning: 'low' } : null; }
    // Made again from the screen, a card keeps its place and takes the new one on every canvas; what it held stands under it.
    // Made by hand while an earlier stage waits for approval: the person decides, so it is made — and told which stage still waits.
    { const once = s.board.preset?.id === 'shorts', using = (s.board.groups || []).some(group => group.approved), open = group => using && group && !(group.approved && (once || !group.approved.changed)), inside = group => group?.nodeIds?.includes(node.id);
      const dir = stepGroup('direction'), base = stepGroup('pictures'), places = sceneLike() ? stepGroup('places') : null, placesWait = places && !inside(places) && open(places) && !(base?.approved && !base.approved.changed) && places.nodeIds.some(id => result(byId(id))?.status === 'done') ? places : null;
      const wait = ['shorts', 'drama', 'film'].includes(s.board.preset?.id) && ['image', 'video'].includes(node.kind) && !inside(dir) ? (open(dir) ? dir : once || (places && inside(places)) ? null : placesWait || (!inside(base) && open(base) ? base : null)) : null;
      if (wait) toast(tr('stageWaitWarn', { name: wait.name })); }
    s.dirty = true; await flush(); const data = await request(base() + '/run', { nodeId: node.id, ...(result(node)?.status === 'done' && node.kind !== 'character' ? { again: true } : {}), ...(reader ? { ai: reader } : {}), ...extra }); if (!host || s.board?.id !== data.id) return;
    for (const key of ['nodes', 'wires', 'groups', 'layoutRevision']) s.board[key] = data[key]; absorb(data); s.history = [];
    if (data.madeCardId && data.madeCardId !== id) s.picked = new Set([data.madeCardId]); paint(); schedule(); }
  // Lip sync: made at once when its component is ready; otherwise asked for once (it is a download), prepared in the
  // background, and pressed again when it is ready.
  async function lipsyncRun(id) { const node = byId(id); if (!node || working(node)) return;
    let ready = await request('/api/canvas/lipsync');
    if (!ready.ready) { if (ready.state === 'preparing') return toast(tr('lipsyncPreparing', { phase: ready.phase || '…' }));
      if (!ready.canPrepare) return toast(tr('lipsyncCannot', { reason: ready.reason || '' }), { kind: 'error' });
      if (!doc().defaultView.confirm(tr('lipsyncAsk', { gb: ready.downloadGB || 7 }))) return;
      ready = await request('/api/canvas/lipsync', { prepare: true }); if (!ready.ready) { toast(tr('lipsyncPreparing', { phase: ready.phase || '…' })); return watchLipsync(); } }
    s.dirty = true; await flush(); const data = await request(base() + '/run', { nodeId: id, lipsync: true }); if (!host || s.board?.id !== data.id) return;
    for (const key of ['nodes', 'wires', 'groups', 'layoutRevision']) s.board[key] = data[key]; absorb(data); s.history = []; paint(); schedule(); }
  // While it is being prepared, the canvas says when it is ready (or why it could not be).
  function watchLipsync() { const tick = async () => { if (!host) return; let value; try { value = await request('/api/canvas/lipsync'); } catch { return; }
      if (value.ready) return toast(tr('lipsyncReady')); if (value.state === 'failed') return toast(tr('lipsyncFailed', { reason: value.error || '' }), { kind: 'error' }); setTimeout(tick, 15000); }; setTimeout(tick, 15000); }
  async function stop(id) { absorb(await request(base() + '/stop', { nodeId: id })); paint(); }
  const readFile = file => new Promise((resolve, reject) => { const reader = new (doc().defaultView.FileReader)(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
  async function addFiles(files, at, from = null) { let [x, y] = at;
    for (const file of [...files].slice(0, 12)) { if (!/^(image\/(png|jpeg|webp)|video\/(mp4|webm)|audio\/(wav|x-wav|wave|mpeg|mp3|flac))$/.test(file.type)) { toast(tr('fileKind'), { kind: 'error' }); continue; }
      try { await flush(); const saved = await request(base() + '/files', { dataUrl: await readFile(file), name: file.name }); s.board.files[saved.fileId] = { mime: saved.mime, name: saved.name, size: saved.size };
        const node = addNode(saved.mime.startsWith('video/') ? 'video' : saved.mime.startsWith('audio/') ? 'audio' : 'image', [x, y], { from, file: saved }); if (!node) break; x += node.w + 40; }
      catch (error) { report(error); } } }
  // --- bringing in: the library and the characters ------------------------------
  const FACE_VIEWS = ['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'bodyFront', 'bodyBack'];
  const VIEWS = ['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack', 'bodyFront', 'bodyBack', 'left', 'right'];
  let searchTimer = null;
  function openPicker(kind) { const from = s.menu?.from || null; s.picker = { kind, tab: 'image', q: '', offset: 0, items: [], total: 0, loading: true, from, at: s.menu?.at || null, origin: 'library', work: '', sound: '', sections: null, canvases: null }; s.menu = null; paint(); void loadPicker(); }
  async function loadPicker() { const picker = s.picker; if (!picker) return; picker.loading = true; paintPicker();
    try { if (picker.kind === 'character') { const data = await request('/api/character-studio/collection');
        picker.items = (data.state?.items || data.collection?.state?.items || []).filter(item => item && typeof item === 'object').map(item => ({ id: item.id, name: item.name || '', ...(typeof item.wear === 'string' && item.wear ? { wear: item.wear } : {}),
          pictures: VIEWS.map(view => ({ view, ...item.references?.[view] })).filter(row => row.approved === true && opaque(row.assetId)).map(row => ({ assetId: row.assetId, view: row.view })) })).filter(item => opaque(item.id) && item.pictures.length); picker.total = picker.items.length; }
      else { // (Where things were made: the library's own sections, and the films — what each canvas uses now, not its earlier takes.)
        if (picker.tab !== 'audio' && !picker.sections) void request('/api/gallery/origins?' + new URLSearchParams({ mediaType: picker.tab })).then(found => { if (s.picker === picker) { picker.sections = found; paintPicker(); } }).catch(() => {});
        if (!picker.canvases) void request('/api/canvas/library/find?' + new URLSearchParams({ media: picker.tab, limit: '0' })).then(found => { if (s.picker === picker) { picker.canvases = found.canvases || []; paintPicker(); } }).catch(() => {});
        // (The films are asked of the canvases themselves, all of them or one: each thing comes with the name of its card, its kind — a
        // place, a prop, a cut — its film, the other films that use it too, and also a file only that film keeps, which is copied here.)
        if (picker.origin === 'canvas') { const found = await request('/api/canvas/library/find?' + new URLSearchParams({ media: picker.tab, q: picker.q, offset: String(picker.offset), limit: '24', ...(picker.work ? { canvas: picker.work } : {}) }));
          if (s.picker !== picker) return; picker.canvases = found.canvases || picker.canvases; picker.total = found.total || 0;
          picker.items = (found.items || []).map(item => ({ ...item, id: item.assetId || item.canvasId + '/' + item.fileId, name: item.title || '', duration: item.seconds || 0, ...(item.size ? { width: item.size[0], height: item.size[1] } : {}) })); }
        else { const where = picker.origin === 'library' ? {} : { origin: picker.origin }, sound = picker.tab === 'audio' && picker.sound ? { audioKind: picker.sound } : {};
          const data = await request('/api/gallery/images?' + new URLSearchParams({ mediaType: picker.tab, q: picker.q, offset: String(picker.offset), limit: '24', sort: 'recent', ...where, ...sound }));
          picker.items = (data.items || []).filter(item => opaque(item.id) && (item.mediaType || 'image') === picker.tab); picker.total = data.total || 0; } } }
    catch (error) { report(error); picker.items = []; picker.total = 0; }
    if (s.picker === picker) { picker.loading = false; paintPicker(); } }
  // A face candidate seen whole and large before it is chosen: choosing makes the character and starts its reference views,
  // so it is done here, after a proper look, never by a single click on the small picture on the card.
  const lookList = look => { const node = look && byId(look.nodeId); if (!node) return [];
    if (look.angles) { const set = angleSetOf(node.characterId); return set ? [...set.pictures].sort((a, b) => a.target - b.target).map(row => ({ assetId: row.file, url: angleUrl(node.characterId, set, row.file), name: angleName(row) })) : []; }
    return look.refs ? REF_VIEWS.map(role => node.pictures?.find(item => item.view === role)).filter(Boolean) : node.casting ? s.board?.results?.[look.nodeId]?.candidates || [] : []; };
  // A take looked at by holding the pointer over it: shown large beside it (a video plays, silent), gone when the pointer leaves.
  let peekEl = null; const peekOff = () => { peekEl?.remove(); peekEl = null; };
  function peekOn(event) { const thumb = event.target.closest?.('[data-dc-take-peek]'); if (!thumb) return; const own = thumb.dataset.dcPeekSrc || ''; if (peekEl && peekEl.dataset.id === (own || thumb.dataset.dcTakePeek)) return; peekOff();
    if (own) { const rect = thumb.getBoundingClientRect(), wide = 560, card = byId(thumb.closest('.dc-node')?.dataset.id), tall = Math.round(wide * (card ? shape(card) : 0.5625)), el = doc().createElement('div'); el.className = 'dc-take-peek'; el.dataset.id = own; el.innerHTML = `<img src="${esc(own)}" alt="" draggable="false"><span>${esc(thumb.dataset.dcPeekLabel || '')}</span>`;
      const view = doc().defaultView, z = parseFloat(view.getComputedStyle(doc().documentElement).zoom) || 1, left = Math.max(8, Math.min(view.innerWidth / z - wide - 8, rect.left / z + rect.width / z / 2 - wide / 2)), top = rect.top / z - tall - 40 > 8 ? rect.top / z - tall - 40 : rect.bottom / z + 8; el.style.cssText = `left:${left}px;top:${top}px;width:${wide}px`; doc().body.append(el); peekEl = el; return; }
    const row = byId(thumb.dataset.dcTakePeek), m = row && media(row); if (!m || m.kind === 'audio') return;
    const rect = thumb.getBoundingClientRect(), wide = 560, tall = Math.round(wide * shape(row)), el = doc().createElement('div'); el.className = 'dc-take-peek'; el.dataset.id = row.id;
    el.innerHTML = `${m.kind === 'video' ? `<video src="${esc(m.url)}" autoplay muted loop playsinline></video>` : `<img src="${esc(m.url)}" alt="" draggable="false">`}<span>${esc(tr('takesNo', { n: takeNo(row) }))}${result(row)?.check?.note ? ' · ' + esc(result(row).check.note) : ''}</span>`;
    // (The app may be zoomed as a whole — its UI scale: the box is measured zoomed, and placed in unzoomed pixels.)
    const view = doc().defaultView, z = parseFloat(view.getComputedStyle(doc().documentElement).zoom) || 1, box = { left: rect.left / z, top: rect.top / z, bottom: rect.bottom / z, width: rect.width / z }, left = Math.max(8, Math.min(view.innerWidth / z - wide - 8, box.left + box.width / 2 - wide / 2)), top = box.top - tall - 40 > 8 ? box.top - tall - 40 : box.bottom + 8; el.style.cssText = `left:${left}px;top:${top}px;width:${wide}px`; doc().body.append(el); peekEl = el; }
  // An earlier take opened large: what it is, when it was made, what was found in it, and the button to put it back in use.
  function paintTakeLook(box) { const owner = byId(s.look.nodeId), list = takesOf(owner), row = byId(s.look.id), at = list.findIndex(one => one.id === s.look.id); if (!row || at < 0) { s.look = null; box.hidden = true; box.innerHTML = ''; return; }
    const m = media(row), v = result(row), when = v?.at ? new Date(v.at).toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '', face = Number.isFinite(v?.face?.score) ? v.face.score.toFixed(2) : '';
    const lines = [when ? tr('takeMade', { t: when }) : '', v?.check ? (v.check.ok ? tr('takeCheckOk') : tr('takeCheckOff', { note: v.check.note || '' })) + (v.check.by === 'person' ? ' · ' + tr('takeByPerson') : '') : tr('takeNoCheck'), face ? tr('face', { n: face }) : ''].filter(Boolean);
    const stage = m ? (m.kind === 'video' ? `<video src="${esc(m.url)}" controls autoplay muted loop playsinline></video>` : m.kind === 'image' ? `<img src="${esc(m.url)}" alt="" draggable="false">` : `<audio src="${esc(m.url)}" controls></audio>`) : '';
    box.hidden = false; box.innerHTML = `<div class="dc-look-box dc-take-look" role="dialog" aria-modal="true" aria-label="${esc(tr('takeLookTitle'))}"><div class="dc-look-head"><span>${esc(titleOf(owner))} · <b>${esc(tr('takesNo', { n: takeNo(row) }))}</b> · ${at + 1} / ${list.length}</span>${button('cast-look-close', '×', { cls: 'dc-ghost', title: tr('aiClose') })}</div>
      <div class="dc-look-stage">${list.length > 1 ? button('take-look-move', '‹', { value: '-1', cls: 'dc-look-arrow', title: tr('castLookPrev') }) : ''}${stage}${list.length > 1 ? button('take-look-move', '›', { value: '1', cls: 'dc-look-arrow', title: tr('castLookNext') }) : ''}</div>
      <div class="dc-look-foot"><div class="dc-take-info">${lines.map(line => `<p class="dc-note">${esc(line)}</p>`).join('')}</div><button type="button" class="dc-btn dc-run" data-dc-action="take" data-value="${esc(row.id)}" title="${esc(tr('useTakeHint'))}">${esc(tr('useTake'))}</button></div></div>`; }
  function paintLook() { const box = host?.querySelector('[data-dc-look]'); if (!box) return; if (s.look?.takes) return paintTakeLook(box); const look = s.look, faces = lookList(look), at = faces.findIndex(item => item.assetId === look?.assetId);
    if (!look || at < 0) { s.look = null; box.hidden = true; box.innerHTML = ''; return; }
    const face = faces[at], model = face.model && CAST_MODELS[face.model];
    if (look.angles) { box.hidden = false; box.innerHTML = `<div class="dc-look-box" role="dialog" aria-modal="true" aria-label="${esc(tr('angleLookTitle'))}"><div class="dc-look-head"><span>${esc(titleOf(byId(look.nodeId)))} · <b>${esc(face.name)}</b> · ${at + 1} / ${faces.length}</span>${button('cast-look-close', '×', { cls: 'dc-ghost', title: tr('aiClose') })}</div>
        <div class="dc-look-stage">${faces.length > 1 ? button('cast-look-move', '‹', { value: '-1', cls: 'dc-look-arrow', title: tr('castLookPrev') }) : ''}<img src="${esc(face.url)}" alt="" draggable="false">${faces.length > 1 ? button('cast-look-move', '›', { value: '1', cls: 'dc-look-arrow', title: tr('castLookNext') }) : ''}</div></div>`; return; }
    if (look.refs) { const score = s.board.results?.[look.nodeId]?.scores?.[face.view]?.filter(Number.isFinite).at(-1);
      box.hidden = false; box.innerHTML = `<div class="dc-look-box" role="dialog" aria-modal="true" aria-label="${esc(tr('refLookTitle'))}"><div class="dc-look-head"><span>${esc(titleOf(byId(look.nodeId)))} · <b>${esc(tr('view_' + face.view))}</b>${Number.isFinite(score) ? ` · ${esc(tr('refScore', { score: score.toFixed(2) }))}` : ''} · ${at + 1} / ${faces.length}</span>${button('cast-look-close', '×', { cls: 'dc-ghost', title: tr('aiClose') })}</div>
        <div class="dc-look-stage">${faces.length > 1 ? button('cast-look-move', '‹', { value: '-1', cls: 'dc-look-arrow', title: tr('castLookPrev') }) : ''}<img src="${esc(asset(face.assetId))}" alt="" draggable="false">${faces.length > 1 ? button('cast-look-move', '›', { value: '1', cls: 'dc-look-arrow', title: tr('castLookNext') }) : ''}</div></div>`; return; }
    box.hidden = false; box.innerHTML = `<div class="dc-look-box" role="dialog" aria-modal="true" aria-label="${esc(tr('castLookTitle'))}"><div class="dc-look-head"><span>${esc(tr('castLookTitle'))}${model ? ` · <b>${esc(model)}</b>` : ''} · ${at + 1} / ${faces.length}</span>${button('cast-look-close', '×', { cls: 'dc-ghost', title: tr('aiClose') })}</div>
      <div class="dc-look-stage">${faces.length > 1 ? button('cast-look-move', '‹', { value: '-1', cls: 'dc-look-arrow', title: tr('castLookPrev') }) : ''}<img src="${esc(asset(face.assetId))}" alt="" draggable="false">${faces.length > 1 ? button('cast-look-move', '›', { value: '1', cls: 'dc-look-arrow', title: tr('castLookNext') }) : ''}</div>
      <div class="dc-look-foot"><p class="dc-note">${esc(tr('castLookNote'))}</p><button type="button" class="dc-btn dc-run" data-dc-action="cast-choose" data-node="${esc(look.nodeId)}" data-value="${esc(face.assetId)}">${esc(tr('castChoose'))}</button></div></div>`; }
  function paintPicker() { const box = host?.querySelector('[data-dc-picker]'); if (!box) return; const picker = s.picker; if (!picker) { box.hidden = true; box.innerHTML = ''; paintStart(); return; }
    const typing = doc().activeElement?.matches?.('[data-dc-search]'), people = picker.kind === 'character';
    const tabs = people ? '' : `<div class="dc-tabs">${['image', 'video', 'audio'].map(tab => button('picker-tab', tr(tab), { value: tab, cls: tab === picker.tab ? 'is-on' : '' })).join('')}<input class="dc-search" type="search" data-dc-search placeholder="${esc(tr('search'))}" value="${esc(picker.q)}"></div>`;
    const found = picker.sections, films = (picker.canvases || []).length > 0, sections = people ? [] : [['library', 'pickerLibrary'], ...(films ? [['canvas', 'pickerCanvas']] : []), ...[['set-studio', 'pickerSetStudio'], ['legacy', 'pickerLegacy']].filter(([key]) => picker.tab !== 'audio' && Number(found?.sections?.[key]) > 0)];
    const works = picker.origin === 'canvas' ? picker.canvases || [] : [];
    // (Sounds of the library are grouped by what they are, as Library › Music & voice groups them.)
    const sounds = picker.tab === 'audio' && picker.origin === 'library' ? `<div class="dc-tabs dc-picker-where">${['', 'music', 'voice', 'radio', 'other'].map(key => button('picker-sound', tr('pickerSound_' + (key || 'all')), { value: key || 'all', cls: key === picker.sound ? 'is-on' : '' })).join('')}</div>` : '';
    const where = (sections.length > 1 ? `<div class="dc-tabs dc-picker-where">${sections.map(([key, label]) => button('picker-origin', tr(label), { value: key, cls: key === picker.origin ? 'is-on' : '' })).join('')}${works.length ? `<select class="dc-search" data-dc-picker-work aria-label="${esc(tr('pickerCanvas'))}"><option value="">${esc(tr('pickerAllCanvases'))}</option>${works.map(work => `<option value="${esc(work.id)}"${work.id === picker.work ? ' selected' : ''}>${esc(work.id === s.board?.id ? tr('pickerThisCanvas') : work.name || work.id)} · ${work.used}</option>`).join('')}</select>` : ''}</div>` : '') + sounds;
    // A thing of a film says its kind and its card's name; seen across all films, which film it is from; and the other films that use it too.
    const filmName = id => id === s.board?.id ? tr('pickerThisCanvas') : (picker.canvases || []).find(work => work.id === id)?.name || '';
    const alsoLine = item => item.alsoIn?.length ? tr('pickerAlsoIn', { names: item.alsoIn.map(one => filmName(one.id) || one.name).join(', ') }) : '';
    const named = item => [item.kind ? tr('pickerKind_' + item.kind) : '', item.name || ''].filter(Boolean).join(' · '), under = item => [[!picker.work ? filmName(item.canvasId) || item.canvas : '', ''], [alsoLine(item), 'dc-also']].filter(([line]) => line);
    const thumbOf = item => item.fileId ? `/api/canvas/boards/${encodeURIComponent(item.canvasId)}/files/${encodeURIComponent(item.fileId)}/thumbnail` : asset(item.assetId || item.id, 'thumbnail');
    const tile = (id, src, label, lines = []) => `<button type="button" class="dc-pick" data-dc-action="choose" data-value="${esc(id)}"${lines.length ? ` title="${esc([label, ...lines.map(([line]) => line)].join('\n'))}"` : ''}><img src="${esc(src)}" alt="" loading="lazy" draggable="false">${label || lines.length ? `<span>${esc(label)}${lines.map(([line, cls]) => `<small${cls ? ` class="${cls}"` : ''}>${esc(line)}</small>`).join('')}</span>` : ''}</button>`;
    const list = picker.loading ? `<p class="dc-note">${esc(tr('loading'))}</p>` : !picker.items.length ? `<p class="dc-note">${esc(tr(people ? 'noCharacters' : 'noItems'))}</p>`
      : people ? `<div class="dc-grid">${picker.items.map(item => tile(item.id, asset(item.pictures[0].assetId, 'thumbnail'), item.name)).join('')}</div>`
      : picker.tab === 'audio' ? `<div class="dc-rows">${picker.items.map(item => button('choose', picker.origin === 'canvas' ? [named(item), ...under(item).map(([line]) => line)].join(' · ') : item.name || item.file || item.id, { value: item.id, icon: ICON.audio, cls: 'dc-item', title: clock(item.duration || 0) })).join('')}</div>`
      : picker.origin === 'canvas' ? `<div class="dc-grid">${picker.items.map(item => tile(item.id, thumbOf(item), named(item), under(item))).join('')}</div>`
      : `<div class="dc-grid">${picker.items.map(item => tile(item.id, asset(item.id, 'thumbnail'), picker.tab === 'video' ? clock(item.duration || 0) : '')).join('')}</div>`;
    const pages = people ? '' : `<div class="dc-bar-row"><span class="dc-note">${picker.total ? picker.offset + 1 : 0}–${Math.min(picker.total, picker.offset + picker.items.length)} / ${picker.total}</span><span class="dc-grow"></span>${button('picker-prev', tr('previous'), { off: !picker.offset })}${button('picker-next', tr('next'), { off: picker.offset + 24 >= picker.total })}</div>`;
    box.innerHTML = `<div class="dc-picker-box" role="dialog" aria-label="${esc(tr(people ? 'characterPick' : 'library'))}"><header class="dc-picker-head"><strong>${esc(tr(people ? 'characterTitle' : 'libraryTitle'))}</strong>${button('picker-close', tr('close'))}</header>${tabs}${where}<div class="dc-picker-list">${list}</div>${pages}</div>`;
    box.hidden = false; if (typing) { const input = box.querySelector('[data-dc-search]'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); } }
  // A thing of the library or of a film is put down as a card holding it; a file only another film keeps is copied onto this canvas first.
  async function choose(id) { const picker = s.picker, item = picker?.items.find(row => row.id === id); if (!item) return;
    const kind = picker.kind === 'character' ? 'character' : picker.tab, from = picker.from, source = from && byId(from.id), at = picker.at || (source ? beside(source, from.side, kind) : centre()); s.picker = null;
    const size = item.width > 0 && item.height > 0 ? [item.width, item.height] : null, mode = item.mode || (item.audioKind === 'music' ? 'music' : 'voice');
    if (item.fileId) { paintPicker(); await flush(); const saved = await request(base() + '/files', { from: { boardId: item.canvasId, fileId: item.fileId } }); s.board.files[saved.fileId] = { mime: saved.mime, name: saved.name, size: saved.size };
      addNode(kind, at, { from, file: saved, props: { title: (item.name || saved.name || '').slice(0, 80), ...(kind === 'audio' ? { mode: ['voice', 'music', 'sound'].includes(mode) ? mode : 'voice' } : {}) } }); return; }
    const props = kind === 'character' ? { characterId: item.id, pictures: item.pictures, title: (item.name || '').slice(0, 80), ...(item.wear ? { wear: item.wear.slice(0, 300) } : {}) }
      : { assetId: item.assetId || item.id, title: (item.name || item.file || '').slice(0, 80), ...(kind === 'audio' ? { mode: mode === 'music' ? 'music' : 'voice' } : size ? { size, ratio: nearestRatio(size) } : {}) };
    addNode(kind, at, { from, props }); paintPicker(); }
  let pendingUpload = null;
  function chooseFiles(at, from = null) { pendingUpload = { at, from }; s.menu = null; paint(); host.querySelector('[data-dc-file]').click(); }
  const centre = () => { const rect = viewport().getBoundingClientRect(); return toCanvas(rect.left + rect.width / 2 - 180 * ui(), rect.top + rect.height / 2 - 160 * ui()); };

  async function action(name, value, target) {
    if (name === 'stage-dot') { s.dotOpen = s.dotOpen === value ? '' : value; return setDots(); }
    if (s.dotOpen && /^group-/.test(name)) closeDots();
    // The list is read again each time it is opened: a canvas may have been made somewhere else.
    const loadTrash = () => request('/api/canvas/trash').then(data => { s.trash = data.items || []; topKey = ''; paintTop(); }, () => {});
    if (name === 'film-open') { filmView.open(); return paint(); }
    if (name === 'boards') { s.boardsOpen = !s.boardsOpen; s.trashOpen = false; s.purging = null; s.menu = null; topKey = ''; paint(); if (s.boardsOpen) { void request('/api/canvas/boards').then(data => { s.boards = data.items || []; topKey = ''; paintTop(); }, () => {}); void loadTrash(); } return; }
    if (name === 'open') { s.boardsOpen = false; return openBoard(value); }
    if (name === 'board-sort') { s.boardSort = value === 'made' ? 'made' : 'edited'; try { globalThis.localStorage?.setItem('awiw.canvas.boardSort', s.boardSort); } catch { /* for now */ } topKey = ''; return paintTop(); }
    if (name === 'new-board') { s.boardsOpen = false; return createBoard(); }
    // A canvas is put away from its row: it goes to the trash, from where it can be brought back. The open canvas gives way to another.
    if (name === 'trash-board') { try { const mine = value === s.board?.id; if (mine) await flush(); await request('/api/canvas/boards/' + encodeURIComponent(value) + '/remove', {}); s.boards = s.boards.filter(row => row.id !== value); await loadTrash();
        if (mine) { try { storage?.removeItem('awiw.director.canvas.v1'); } catch {} s.board = null; s.boardsOpen = false; await refresh(); } else { topKey = ''; paintTop(); } } catch (error) { report(error); } return; }
    if (name === 'trash-open') { s.trashOpen = !s.trashOpen; s.purging = null; topKey = ''; paintTop(); if (s.trashOpen) void loadTrash(); return; }
    if (name === 'trash-restore') { try { const data = await request('/api/canvas/trash', { restore: value }); s.trash = data.items || []; s.boards = (await request('/api/canvas/boards')).items || []; topKey = ''; paintTop(); } catch (error) { report(error); } return; }
    // Deleting for good asks once more on the same button.
    if (name === 'trash-purge') { try { if (s.purging?.key !== value) { const data = await request('/api/canvas/trash', { purge: value }); s.purging = { key: value, found: data.found || { files: 0, left: 0, own: 0 } }; topKey = ''; return paintTop(); }
        s.purging = null; const data = await request('/api/canvas/trash', { purge: value, confirm: true }); s.trash = data.items || []; topKey = ''; paintTop(); } catch (error) { s.purging = null; topKey = ''; paintTop(); report(error); } return; }
    if (name === 'fit') return fit();
    if (name === 'row-go') { const box = rowBox(Number(value)); if (box) showBox(box); return; }
    if (name === 'symptom') { const id = [...s.picked][0]; if (!id) return; if (s.symptoms?.id !== id) s.symptoms = { id, ids: new Set() }; if (s.symptoms.ids.has(value)) s.symptoms.ids.delete(value); else s.symptoms.ids.add(value); barKey = ''; return paintBar(); }
    if (name === 'symptom-go') { const node = byId(value), ids = s.symptoms?.id === value ? [...s.symptoms.ids] : []; if (!node || !ids.length) return; let target = node, where = '';
      // On a joined video the fault is where it was stopped: the cut that plays at that moment is the one to fix.
      if (node.mode === 'join' && !Number.isFinite(node.at)) { const time = els.get(node.id)?.querySelector('video')?.currentTime, songCard = inputs(node).find(row => songOf(row)), cuts = songCard ? cutsOf(songCard) : [];
        if (Number.isFinite(time) && cuts.length) { const moment = cuts[0].at + time; target = cuts.filter(cut => cut.at <= moment + .05).at(-1) || cuts[0]; where = ' ' + tr('fixWhere', { at: clock(time), cut: titleOf(target) }); } }
      s.symptoms = null; openAi([target.id], centre()); await loadAis(); return sendAsk(tr('fixAsk', { list: ids.map(key => tr('fix_' + key)).join(', ') }) + where, undefined, ids); }
    // A music video begins with the song the person chose: the chosen card goes with the request to go on; or three other songs are asked for.
    if (name === 'song-go') { openAi([value], centre()); await loadAis(); return sendAsk(tr('songGoAsk')); }
    if (name === 'songs-more') { openAi([], centre()); await loadAis(); return sendAsk(tr('songsMoreAsk')); }
    // Tidying: the first press only counts what is not used; the second, within a short while, sends it to the Recycle Bin.
    if (name === 'tidy') { void flush().then(() => request(base() + '/clear', {})).then(data => { const found = data?.found || {}; if (!found.cards && !found.files) { s.tidy = null; toast(tr('tidyNone')); } else { s.tidy = { at: Date.now(), cards: found.cards, files: found.files }; toast(tr('tidyFound', found)); setTimeout(() => paintTop(), 20500); } paintTop(); }).catch(report); return; }
    if (name === 'tidy-go') { s.tidy = null; paintTop(); void flush().then(() => request(base() + '/clear', { confirm: true })).then(data => { toast(tr('tidyDone', data?.cleared || { cards: 0, files: 0 })); return reloadBoard(); }).catch(report); return; }
    if (name === 'takes-clear' && tidyArmed !== 'takes') return armTidy('takes');
    if (name === 'takes-clear') { tidyArmed = ''; const ids = earlierTakes().map(node => node.id); if (!ids.length) return; await flush(); await request(base() + '/apply', { ops: ids.map(id => ({ op: 'remove', id })) }); await reloadBoard(); toast(tr('takesCleared', { count: ids.length })); return; }
    if (name === 'files-sweep' && tidyArmed !== 'files') return armTidy('files');
    if (name === 'files-sweep') { tidyArmed = ''; await flush(); const done = await request(base() + '/sweep', {}); await reloadBoard(); toast(tr('sweepDone', { count: done.removed || 0, mb: Math.round((done.bytes || 0) / 1e6) })); return; }
    if (name === 'takes-fold') { takesOpen = !takesShown(); try { storage?.setItem('awiw.director.canvas.takes.' + s.board.id, takesOpen ? 'shown' : 'folded'); } catch {}
      if (takesOpen && (['shorts', 'drama'].includes(s.board.preset?.id) || !s.board.preset?.id)) { void flush().then(() => request(base() + '/apply', { ops: [{ op: 'arrange' }] })).then(() => reloadBoard()).then(() => paint(true)).catch(report); return; }
      return paint(true); }
    if (name === 'step-go' && value === 'sound') { const join = s.board.nodes.find(node => node.kind === 'video' && node.mode === 'join' && !result(node)?.earlier && !/^C\d/.test(node.title || '')); if (join) soundPanel.open(); }
    if (name === 'step-go') { const group = stepGroup(value), ids = group ? group.nodeIds : steps().find(row => row.key === value)?.ids || []; const boxes = ids.map(id => geom.get(id)).filter(Boolean); if (!boxes.length) return;
      const rect = viewport().getBoundingClientRect(), width = rect.width / ui(), height = rect.height / ui(), left = Math.min(...boxes.map(box => box.x)), top = Math.min(...boxes.map(box => box.y)), right = Math.max(...boxes.map(box => box.x + box.w)), bottom = Math.max(...boxes.map(box => box.y + box.h));
      s.view.k = Math.max(0.2, Math.min(1, Math.min((width - 120) / (right - left), (height - 200) / (bottom - top)))); s.view.x = width / 2 - (left + right) / 2 * s.view.k; s.view.y = 70 + (height - 70) / 2 - (top + bottom) / 2 * s.view.k; applyView(); return paint(); }
    if (name === 'stale-reload') return void globalThis.location?.reload();
    if (name === 'view-open') { s.viewing = value; return paintViewer(); }
    if (name === 'trim-open') { if (!byId(value)) return; if (s.viewing) { s.viewing = ''; paintViewer(); } s.grab = null; trimPanel.open(value); paint(); trimRoom(); return place(); }
    if (name === 'grab-open') { if (!byId(value)) return; if (s.viewing) { s.viewing = ''; paintViewer(); } s.grab = { id: value }; s.clipSpan = null; paint(); grabRoom(); void grabRate(value); return place(); }
    if (name === 'grab-close') { s.grab = null; paint(); return place(); }
    if (name === 'grab-step') { const video = grabVideo(); if (video && Number.isFinite(video.duration)) grabTo(grabFrame(video).at + (Number(value) || 1)); return; }
    if (name === 'grab-frame' || name === 'grab-last') { const video = grabVideo(); if (!video || !Number.isFinite(video.duration)) return; video.pause(); const last = name === 'grab-last', { fps, at: frame, total } = grabFrame(video), at = frame / fps;
      try { await flush(); await request(base() + '/apply', { ops: [{ op: 'frame', id: value, at: last ? 'last' : at }] }); if (s.grab) s.grab.frame = last ? total - 1 : frame; await reloadBoard(); toast(last ? tr('vwLastDone') : tr('vwFrameDone', { at: at.toFixed(2) })); } catch (error) { report(error); } return; }
    if (name === 'grab-in' || name === 'grab-out') { const video = grabVideo(); if (!video || !Number.isFinite(video.duration)) return; video.pause(); if (s.clipSpan?.id !== value) s.clipSpan = { id: value };
      const { fps, at } = grabFrame(video); s.clipSpan[name === 'grab-in' ? 'from' : 'to'] = Math.round(at / fps * 100) / 100; return grabShow(); }
    if (name === 'grab-clip') { if (!clipReady(value)) return toast(tr('vwClipNeed'), { kind: 'error' }); const { from, to } = s.clipSpan, video = grabVideo();
      try { await flush(); await request(base() + '/apply', { ops: [{ op: 'clip', id: value, from, to }] }); s.clipSpan = null; if (s.grab && video) s.grab.frame = grabFrame(video).at; await reloadBoard(); toast(tr('vwClipDone', { from: from.toFixed(2), to: to.toFixed(2) })); } catch (error) { report(error); } return; }
    if (name === 'view-close') { s.viewing = ''; return paintViewer(); }
    if (name === 'view-step') return viewStep(Number(value) || 1);
    if (name === 'group-approve') { const group = findGroup(value); if (!group) return; if (s.viewing) { s.viewing = ''; paintViewer(); }
      // The AI that goes on is the one chosen in the AI box, or else the one that did this canvas's last request (the box
      // may never have been opened in this window, and then nothing was chosen).
      const provider = aiProvider(), model = provider && aiModel(provider), depth = provider && aiDepth(provider, model), last = [...(s.asks?.running || []), ...(s.asks?.items || [])].filter(row => row?.provider).at(-1);
      const who = provider ? { provider: provider.id, model: model?.id, reasoning: depth?.id } : { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
      await flush(); const made = await request(base() + '/approve', { groupId: group.id, ...(group.virtual ? { nodeIds: group.nodeIds } : {}) }); if (group.virtual) s.board.stages = { ...(s.board.stages || {}), pictures: made.approved }; else group.approved = made.approved; paint();
      const data = await request(base() + '/ask', { text: tr('approveAsk', { name: group.name }), cardIds: [], ...who });
      s.asks.running.push(data.ask); paintGroups(); paintAsking(); paintSteps(); schedule(true); return; }
    // An approval taken back: the stage waits again; nothing made is touched, and what the AI went on to has its own cards.
    // (No confirm: approving again puts it back, and a confirm box does not show in every window.)
    if (name === 'group-unapprove') { const group = findGroup(value); if (!group) return;
      await flush(); const made = await request(base() + '/approve', { groupId: group.id, approve: false }); if (group.virtual) { const stages = { ...(s.board.stages || {}) }; delete stages.pictures; s.board.stages = stages; } else if (made.approved) group.approved = made.approved; else delete group.approved; paint(); return; }
    if (name === 'stuck-use') { await flush(); await request(base() + '/apply', { ops: [{ op: 'pass', id: value }] }); await reloadBoard(); return; }
    if (name === 'stuck-another') { const [cardId, at] = String(value).split('|'); const card = byId(cardId); const way = card && stuckWays(card)[Number(at)]; if (!way) return; openAi([card.id], centre()); await loadAis(); return sendAsk(tr('stuckAnotherAsk', { t: card.title || '?', how: way.how }), undefined, undefined, { chosen: true }); }
    if (name === 'stuck-redo') { const card = byId(value); if (!card) return; openAi([card.id], centre()); await loadAis(); return sendAsk(tr('stuckRedoAsk', { t: card.title || '?' })); }
    if (name === 'group-redo' && redoArmed !== value) { redoArmed = value; clearTimeout(redoTimer); redoTimer = setTimeout(() => { redoArmed = ''; paintSteps(); }, 8000); return paintSteps(); }
    if (name === 'group-redo') { redoArmed = ''; clearTimeout(redoTimer); const group = findGroup(value); if (!group) return;
      const provider = aiProvider(), model = provider && aiModel(provider), depth = provider && aiDepth(provider, model), last = [...(s.asks?.running || []), ...(s.asks?.items || [])].filter(row => row?.provider).at(-1);
      const who = provider ? { provider: provider.id, model: model?.id, reasoning: depth?.id } : { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
      await flush(); const data = await request(base() + '/ask', { text: tr('redoAsk', { name: group.name }), cardIds: [], group: group.id, ...(group.virtual ? { nodeIds: group.nodeIds, groupName: group.name } : {}), ...who }); s.asks.running.push(data.ask); paintAsking(); schedule(true); return; }
    if (name === 'group-revise') { const group = findGroup(value); if (!group) return; openAi(group.nodeIds); s.ai.group = group.id; s.ai.groupName = group.name; s.ai.groupIds = group.virtual ? group.nodeIds : null; return paint(); }
    if (name === 'group-fold') { const group = s.board.groups.find(row => row.id === value); if (!group) return; checkpoint(); if (group.folded) delete group.folded; else group.folded = true; touch(); return paint(true); }
    if (name === 'zoom-in' || name === 'zoom-out') return zoomAt(name === 'zoom-in' ? 1.25 : .8);
    if (name === 'undo') return undo();
    if (!s.board) return;
    // AI, asked in place: at the picked cards, or at an empty spot.
    if (name === 'ask') { const cards = [...s.picked].filter(byId); return cards.length ? openAi(cards) : undefined; }
    if (name === 'pulse-card') { if (!byId(value)) return; s.picked = new Set([value]); paint(); return reveal([value]); }
    if (name === 'ai-open') return s.ai && !s.ai.cardIds.length ? closeAi() : openAi([], s.board.nodes.length ? centre() : [0, 0]);
    if (name === 'ask-here') { const words = host.querySelector('[data-dc-menu-q]')?.value.trim() || ''; openAi([], s.menu?.at || centre()); if (words && s.ai) { s.ai.text = words; const box = host.querySelector('[data-dc-ai-text]'); if (box) { box.value = words; box.focus(); } } return; }
    // (A music video starts from its song: a picked song card goes with the request.)
    if (name === 'preset') return openAi([], s.menu?.at || (s.board.nodes.length ? centre() : [0, 0]), value);
    if (name === 'song-play') { const node = byId(value), audio = node && playerOf(node); if (!audio) return; if (audio.paused || audio.ended) return playSong(node); songActive = value; audio.pause(); return paintPlaying(); }
    if (name === 'song-start') { const node = byId(value), audio = node && playerOf(node); if (!audio) return; const on = !audio.paused && !audio.ended; audio.currentTime = 0; songActive = value; return on ? playSong(node, 0) : paintPlaying(); }
    // A block of the timeline picks its cut, and the song goes to where that cut begins.
    if (name === 'lipsync') { void lipsyncRun(value).catch(report); return; }
    if (name === 'voice-keep') { const node = byId(value), who = node ? inputs(node).find(row => row.kind === 'character' && row.characterId) : null; if (!who) return;
      // No pop-up question: a voice chosen can be changed by choosing another (a native confirm box may not show in the app window).
      if (s.voicePicking) return; s.voicePicking = node.id; paint();
      const line = (String(node.prompt || '').match(/["“”'‘’]([^"“”'‘’]{2,200})["“”'‘’]/) || [])[1] || '';
      void request(base() + '/own', { characterId: who.characterId, voice: { nodeId: node.id, text: line } }).finally(() => { s.voicePicking = ''; }).then(async () => { voices.delete(who.characterId); s.voiceKept = { ...(s.voiceKept || {}), [who.characterId]: node.id }; paint();
        // The voice chosen, the work goes on (as when a stage is approved), with the AI that did this canvas's last request.
        const provider = aiProvider(), model = provider && aiModel(provider), depth = provider && aiDepth(provider, model), last = [...(s.asks?.running || []), ...(s.asks?.items || [])].filter(row => row?.provider).at(-1);
        const by = provider ? { provider: provider.id, model: model?.id, reasoning: depth?.id } : { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
        if (s.board?.preset && ['drama', 'shorts'].includes(s.board.preset.id)) { const data = await request(base() + '/ask', { text: tr('voiceChosenAsk', { name: titleOf(who), card: titleOf(node) }), cardIds: [], ...by }); s.asks.running.push(data.ask); paintAsking(); schedule(true); } }).catch(report); return; }
    if (name === 'keep') { void flush().then(() => request(base() + '/keep', { nodeId: value })).then(data => { toast(tr(data?.already ? 'keptAlready' : 'keptToast')); return reloadBoard(); }).catch(report); return; }
    if (name === 'unkeep') { void flush().then(() => request(base() + '/keep', { nodeId: value, keep: false })).then(() => { toast(tr('unkeptToast')); return reloadBoard(); }).catch(report); return; }
    if (name === 'asset-open') { void flush().then(() => request(base() + '/asset', { nodeId: value })).then(data => { if (!data?.assetId) return toast(tr('assetNotListed'));
      location.hash = `#assets/${data.kind === 'image' ? 'images' : data.kind === 'video' ? 'videos' : 'music'}?asset=${encodeURIComponent(data.assetId)}`; }).catch(report); return; }
    // Keeping a place: who it belongs to, its name, and whether it is a new place or replaces one they have (the one replaced
    // stays as a version to go back to). Its wide picture and upright parts are made as it is kept (a minute or two).
    // Play on a card: the video's own bar comes up (to go back and forth in it) and it plays with its sound. The bar is put on by
    // the button, never under a press that has begun to move the card: put on under such a press it took the release, and the card
    // then followed the mouse. The card is picked with it; once it is not picked (the canvas or another card pressed) the video
    // stops and the card is as it was, its takes and start picture back on its corners.
    if (name === 'pl-play') { const box = target?.closest('[data-dc-player]'), audio = box?.querySelector('audio'); if (!audio) return;
      for (const other of host.querySelectorAll('[data-dc-player] audio')) if (other !== audio && !other.paused) other.pause();
      if (audio.paused) void audio.play().catch(() => {}); else audio.pause(); return; }
    if (name === 'card-play') { if (!(s.picked.size === 1 && s.picked.has(value))) { s.picked = new Set([value]); s.wire = ''; paint(); }
      const el = els.get(value), video = el?.querySelector('video.dc-media'); if (!video) return;
      video.controls = true; el.classList.add('has-controls'); video.muted = false; void video.play().catch(() => {}); return; }
    if (name === 'take-strip') { if (s.takeStrips.has(value)) s.takeStrips.delete(value); else s.takeStrips.add(value); return paintNodes(); }
    if (name === 'take-look') { peekOff(); const owner = takeOwner(byId(value) || {}); s.look = { takes: true, nodeId: owner?.id || value, id: value }; return paintLook(); }
    if (name === 'take-look-move') { const owner = byId(s.look?.nodeId), list = takesOf(owner), at = list.findIndex(row => row.id === s.look?.id); if (at < 0) return; s.look = { ...s.look, id: list[(at + Number(value) + list.length) % list.length].id }; return paintLook(); }
    if (name === 'unused-fold') { s.unusedHidden = !s.unusedHidden; try { storage?.setItem('awiw.director.canvas.unused.' + s.board.id, s.unusedHidden ? 'hidden' : 'shown'); } catch {} topKey = ''; paintTop(); return paintNodes(true); }
    if (name === 'take') { if (s.look?.takes) { s.look = null; paintLook(); } void flush().then(() => request(base() + '/apply', { ops: [{ op: 'take', id: value, by: 'person' }] })).then(() => reloadBoard()).catch(report); return; }
    if (name === 'song-cut') { const cut = byId(value), from = target.closest('[data-dc-song]') || target.closest('[data-dc-songrow]'), node = from && byId(from.dataset.dcSong || from.dataset.dcSongrow), audio = node && playerOf(node); if (!cut) return; if (audio) audio.currentTime = Math.max(0, cut.at); s.picked = new Set([value]); s.wire = ''; paint(); return; }
    if (name === 'pulse-fold') { const box0 = host.querySelector('[data-dc-pulse]'); if (box0?.classList.contains('is-tucked')) { pulseShownFor = [...s.picked][0] || ''; pulseFolded = false; } else pulseFolded = !pulseFolded; const box = host.querySelector('[data-dc-pulse]'); if (box) box.dataset.key = ''; paintPulse(); return place(); }
    if (name === 'ai-close') return closeAi();
    if (name === 'ai-send') return sendAsk();
    if (name === 'look-choose') return chooseLook(byId(value));
    if (name === 'ai-answer') return answerAsk(s.asks.items.find(row => row.id === value), target.closest('[data-dc-pulse]'));
    if (name === 'ai-continue') return continueAsk(s.asks.items.find(row => row.id === value));
    if (name === 'ai-stop' || name === 'ai-go') { await request(base() + (name === 'ai-go' ? '/ask-go' : '/ask-stop'), { askId: value }); return schedule(true); }
    if (name === 'ai-use') { const [askId, assetId] = value.split('|'), item = s.asks.items.find(row => row.id === askId)?.offer?.find(row => row.assetId === assetId); return item ? sendAsk(tr('aiUseText'), [assetId]) : undefined; }
    if (['ai-show', 'ai-restore', 'ai-again'].includes(name)) { const item = s.asks.items.find(row => row.id === value); if (!item) return;
      if (name === 'ai-again') { const area = host.querySelector('[data-dc-ai-text]'); if (area) { area.value = item.text; if (s.ai) s.ai.text = item.text; area.focus(); } return; }
      if (name === 'ai-restore') { checkpoint(); for (const row of item.changed || []) { const node = byId(row.id); if (!node) continue; for (const [key, was] of Object.entries(row.was || {})) { if (was === null) delete node[key]; else node[key] = was; } } touch(); return paint(true); }
      const ids = [...new Set([...(item.added || []), ...(item.made || [])])].filter(byId); s.picked = new Set(ids); paint(); return reveal(ids); }
    if (name === 'add-mode') { const menu = host.querySelector('[data-dc-menu]'), mode = value === 'direct' ? 'direct' : 'ai'; if (!menu) return; menu.dataset.mode = mode; for (const pane of menu.querySelectorAll('[data-dc-pane]')) pane.inert = pane.dataset.dcPane !== mode; fitAddWindow(menu); keepMenuIn(menu); menu.querySelector(`[data-dc-pane="${mode}"] [data-dc-menu-q]`)?.focus({ preventScroll: true }); return; }
    if (name === 'start-way') { setAddMode(value === 'direct' ? 'direct' : 'ai'); return paintStart(); }
    // Said on the empty canvas: the AI box opens in the middle and the words go at once; it puts the first cards down.
    if (name === 'start-send') { const area = host.querySelector('[data-dc-start-q]'), words = area?.value.trim() || ''; if (!words) return area?.focus(); return askNow(words); }
    if (name === 'recipe') return addRecipe(value);
    if (name === 'recipe-set') return addRecipeSet(value);
    if (name === 'say') return askNow(value);
    if (name === 'add') { const from = s.menu?.from, source = from && byId(from.id), at = source && !s.menu.at ? beside(source, from.side, value) : s.menu?.at || centre(); return addNode(value, at, { from }); }
    if (name === 'upload') return chooseFiles(s.menu?.at || (s.menu?.from ? beside(byId(s.menu.from.id), s.menu.from.side, 'image') : centre()), s.menu?.from || null);
    if (name === 'library' || name === 'pick-character') return openPicker(name === 'library' ? 'library' : 'character');
    if (name === 'picker-close') { s.picker = null; return paintPicker(); }
    if (name === 'picker-tab') { Object.assign(s.picker, { tab: value, offset: 0, origin: 'library', work: '', sound: '', sections: null, canvases: null }); return loadPicker(); }
    if (name === 'picker-sound') { Object.assign(s.picker, { sound: value === 'all' ? '' : value, offset: 0 }); return loadPicker(); }
    if (name === 'picker-origin') { Object.assign(s.picker, { origin: value, work: '', offset: 0 }); return loadPicker(); }
    if (name === 'picker-prev' || name === 'picker-next') { s.picker.offset = Math.max(0, s.picker.offset + (name === 'picker-next' ? 24 : -24)); return loadPicker(); }
    if (name === 'choose') return choose(value);
    if (name === 'drop-input') { const [from, to] = value.split('|'); checkpoint(); s.board.wires = s.board.wires.filter(wire => !(wire.from === from && wire.to === to)); touch(); return paint(); }
    // Which picture models make the faces of a new character: all by default; at least one stays on.
    if (name === 'cast-model') { const [id, model] = value.split('|'), node = byId(id); if (!node) return; const all = Object.keys(CAST_MODELS), now = node.models?.length ? node.models : all;
      const next = now.includes(model) ? now.filter(item => item !== model) : [...now, model]; if (!next.length) return; checkpoint(); if (next.length === all.length) delete node.models; else node.models = all.filter(item => next.includes(item)); touch(); return paint(); }
    if (name === 'inherit') { const node = byId(value); if (!node) return; checkpoint(); if (node.inherit === false) delete node.inherit; else node.inherit = false; touch(); return paint(); }
    if (name === 'add-input') { const rect = target.getBoundingClientRect(), [x, y] = local(rect.left, rect.bottom); return openMenu([x, y + 6], null, { id: value, side: 'in' }); }
    if (name === 'next-image' || name === 'next-video') { const source = byId(value), kind = name === 'next-image' ? 'image' : 'video'; return addNode(kind, beside(source, 'out', kind), { from: { id: value, side: 'out' } }); }
    if (name === 'run') return run(value);
    if (name === 'run-takes') return run(value, { quick: true, more: 3 });
    if (name === 'sound-open') { soundPanel.open(); return paint(); }
    if (name === 'lora-remove') { const node = byId([...s.picked][0]); if (!node?.loras?.[Number(value)]) return; checkpoint(); node.loras.splice(Number(value), 1); if (!node.loras.length) delete node.loras; barKey = ''; touch(); return paint(); }
    if (name === 'lora-add') return openLoras(byId(value));
    if (name === 'stop') return stop(value);
    // Several picked videos become one: a joining card to their right, fed in reading order (rows from the top, each from the left), joined at once.
    if (name === 'join') { const clips = [...s.picked].map(byId).filter(node => node?.kind === 'video' && media(node)).sort((a, b) => a.y - b.y), lines = []; if (clips.length < 2) return;
      for (const node of clips) { const line = lines.find(row => Math.abs(row[0].y - node.y) < 120); if (line) line.push(node); else lines.push([node]); }
      const order = lines.flatMap(line => line.sort((a, b) => a.x - b.x)), last = order.reduce((far, node) => node.x + node.w > far.x + far.w ? node : far), made = addNode('video', beside(last, 'out', 'video'), { props: { mode: 'join', title: tr('joinTitle'), ratio: order[0].ratio || '16:9' } }); if (!made) return;
      for (const node of order) s.board.wires.push({ id: uid(), from: node.id, to: made.id }); touch(); paint(); return run(made.id); }
    if (name === 'join-move') { const [from, step] = value.split('|'), to = [...s.picked][0], mine = s.board.wires.filter(wire => wire.to === to && byId(wire.from)?.kind === 'video'), at = mine.findIndex(wire => wire.from === from), other = mine[at + Number(step)]; if (at < 0 || !other) return;
      checkpoint(); const i = s.board.wires.indexOf(mine[at]), j = s.board.wires.indexOf(other); [s.board.wires[i], s.board.wires[j]] = [s.board.wires[j], s.board.wires[i]]; touch(); return paint(); }
    // A new person: a character card to be cast. Its face is chosen on the card; one more picture of them is answered there too.
    if (name === 'new-character') { const from = s.menu?.from, source = from && byId(from.id), at = source && !s.menu.at ? beside(source, from.side, 'character') : s.menu?.at || centre();
      addNode('character', at, { from, props: { casting: true, prompt: '', pictures: [], w: 300 } }); return host.querySelector('[data-dc-prompt]')?.focus({ preventScroll: true }); }
    if (name === 'cast-look') { const [nodeId, assetId] = value.split('|'); s.look = { nodeId, assetId }; return paintLook(); }
    if (name === 'cast-look-close') { s.look = null; return paintLook(); }
    if (name === 'angle-look') { const [nodeId, file] = value.split('|'); s.look = { nodeId, assetId: file, angles: true }; return paintLook(); }
    if (name === 'ref-look') { const [nodeId, assetId] = value.split('|'); s.look = { nodeId, assetId, refs: true }; return paintLook(); }
    if (name === 'cast-look-move') { const faces = lookList(s.look), at = faces.findIndex(item => item.assetId === s.look?.assetId); if (at < 0) return;
      s.look.assetId = faces[(at + Number(value) + faces.length) % faces.length].assetId; return paintLook(); }
    if (name === 'cast-choose' || name === 'cast-approve' || name === 'cast-discard') { const nodeId = target.dataset.node || target.closest('.dc-node')?.dataset.id; if (!nodeId) return; if (name === 'cast-choose') { s.look = null; paintLook(); } s.dirty = true; await flush();
      const data = await request(base() + '/cast', { nodeId, ...(name === 'cast-choose' ? { assetId: value } : name === 'cast-approve' ? { approve: value } : { discard: true }) }); if (!host || s.board?.id !== data.id) return;
      for (const key of ['nodes', 'wires', 'groups', 'layoutRevision']) s.board[key] = data[key]; absorb(data); s.history = []; paint(true); return schedule(true); }
    if (name === 'duplicate') return duplicatePicked();
    if (name === 'group') return groupPicked();
    if (name === 'ungroup') { checkpoint(); s.board.groups = s.board.groups.filter(group => group.id !== value); touch(); return paint(); }
    if (name === 'delete') return removePicked();
    // (A card that only holds a picture taken out — a moment of a video, a piece cut out — takes the sharper one itself: a cut keeps
    // one card for it instead of gathering one more below the video for every step.)
    if (name === 'larger') { if (s.largering) return; s.largering = true; toast(tr('largerBusy')); const card = byId(value), inPlace = Boolean(card?.fileId && !result(card)); try { await flush(); const done = await request(base() + '/apply', { ops: [{ op: 'larger', id: value, ref: 'l', ...(inPlace ? { in: true } : {}) }] }); await reloadBoard(); if (done?.refs?.l) { s.picked = new Set([done.refs.l]); paint(); } toast(tr('largerDone')); } catch (error) { report(error); } finally { s.largering = false; } return; }
    if (name === 'set-aside' || name === 'bring-back') { const nodes = [...s.picked].map(byId).filter(Boolean); if (!nodes.length) return; checkpoint();
      // Set aside by name, as the app does it ("(보류) …"): the layout keeps a card so named in the set-aside group however often
      // it is laid out again, and taking the mark off sends it back to the cut or shared group its title puts it in.
      const mark = /[가-힣]/.test(s.board.name || '') ? '(보류) ' : '(set aside) ', marked = /^\s*\((?:보류|set aside)\)\s*/i;
      for (const node of nodes) node.title = name === 'set-aside' ? (marked.test(node.title || '') ? node.title : (mark + (node.title || '')).slice(0, 120)) : String(node.title || '').replace(marked, '');
      touch(); try { await flush(); await request(base() + '/apply', { ops: [{ op: 'arrange' }] }); await reloadBoard(); toast(tr(name === 'set-aside' ? 'setAsideDone' : 'bringBackDone', { n: nodes.length })); } catch (error) { report(error); } return; }
  }
  function field(target) { const node = byId([...s.picked][0]); if (!node) return; const name = target.dataset.dcField; barKey = '';   // what a field shows or hides beside it follows at once
    if (name === 'captionAt') { if (['top', 'middle', 'bottom'].includes(target.value)) node.captionAt = target.value; else delete node.captionAt; touch(); return paint(); }
    if (name === 'titled' || name === 'subtitled') { if (target.checked) node[name] = true; else delete node[name]; touch(); return paint(); }
    // How a new character's faces are made: three from one model (quick), or one from each of several models (takes minutes).
    if (name === 'castWay') { if (target.value === 'many') node.spread = true; else delete node.spread; delete node.models; touch(); return paint(); }
    if (name === 'castModel') { if (target.value in CAST_MODELS && target.value !== 'z-image-turbo') node.models = [target.value]; else delete node.models; touch(); return paint(); }
    if (name === 'hold') { if (target.checked) node.hold = true; else delete node.hold; touch(); return paint(); }
    // The video model goes onto every picked video card at once.
    if (name === 'videoModel') { const value = target.value, own = value.startsWith('own:') ? s.videoModels.find(row => row.id === value.slice(4)) : null, way = value.startsWith('way:') ? value.slice(4) : '';
      if (!own && !['fasth3-omni', 'minimax-h3'].includes(way)) return paint();
      for (const card of [...s.picked].map(byId).filter(row => row?.kind === 'video' && !['join', 'motion'].includes(row.mode))) {
        if (own) { card.videoModel = own.id; const ways = own.recipes.filter(id => ['fasth3-omni', 'minimax-h3'].includes(id)); if (ways.length === 1) card.via = ways[0] === 'fasth3-omni' ? 'reference' : 'image'; else delete card.via; }
        else { delete card.videoModel; card.via = way === 'fasth3-omni' ? 'reference' : 'image'; } }
      touch(); return paint(); }
    if (name === 'via') { if (target.value === 'image' || target.value === 'reference') node.via = target.value; else delete node.via; touch(); return paint(); }
    if (name === 'move') { if (target.value === 'out' || target.value === 'in' || target.value === 'close') node.move = target.value; else delete node.move; touch(); return paint(); }
    if (name === 'close') { if (target.checked) node.close = true; else delete node.close; touch(); return paint(); }
    if (name === 'carry') { if (target.checked) node.carry = true; else delete node.carry; touch(); return paint(); }
    if (name === 'tight') { if (target.checked) node.tight = true; else delete node.tight; touch(); return paint(); }
    if (name === 'mute') { if (target.checked) node.mute = true; else delete node.mute; touch(); return paint(); }
    if (name === 'ends') { if (target.checked) { node.ends = true; delete node.hold; } else delete node.ends; touch(); return paint(); }
    if (name === 'intent') { const text = target.value.replace(/\s+/g, ' ').trim().slice(0, 400); if (text) node.intent = text; else delete node.intent; touch(); return paint(); }
    if (name === 'begin') { const begin = Number(target.value); if (target.value !== '' && Number.isFinite(begin) && begin >= 0 && begin <= 3600) node.begin = Math.round(begin * 10) / 10; else delete node.begin; touch(); return paint(); }
    if (name === 'skip') { const skip = Number(target.value); if (target.value !== '' && Number.isInteger(skip) && skip >= 0 && skip <= 7200) node.skip = skip; else delete node.skip; touch(); return paint(); }
    if (name === 'at') { const at = Number(target.value); if (target.value !== '' && Number.isFinite(at) && at >= 0) node.at = Math.round(at * 100) / 100; else delete node.at; touch();
      // Its cards move under its new place in the song.
      void flush().then(() => request(base() + '/apply', { ops: [{ op: 'arrange' }] })).then(() => reloadBoard()).catch(report); return; }
    if (name === 'view') { if (FACE_VIEWS.includes(target.value)) node.view = target.value; else delete node.view; touch(); return paint(); }
    if (name === 'sing') { if (target.checked) node.sing = true; else delete node.sing; touch(); return paint(); }
    if (name === 'modelName') { if (target.value) node.modelName = target.value; else delete node.modelName; touch(); return paint(); }
    if (name === 'loraWeight') { const row = node.loras?.[Number(target.dataset.i)], value = Number(target.value); if (row && target.value !== '' && Number.isFinite(value)) row.strength = Math.round(Math.min(4, Math.max(-4, value)) * 100) / 100; touch(); return paint(); }
    if (name === 'editEngine') { if (['flux3-reference-edit', 'reference-edit'].includes(target.value)) node.editEngine = target.value; else delete node.editEngine; } else if (name === 'start') node.start = target.checked; else if (name === 'seconds') node.seconds = Number(target.value) || 5; else if (name === 'mode') { if (node.kind === 'video') { if (['join', 'motion'].includes(target.value)) node.mode = target.value; else delete node.mode; } else node.mode = target.value === 'music' ? 'music' : 'voice'; } else if (name === 'voiceId') { if (target.value) node.voiceId = target.value; else delete node.voiceId; } else if (name === 'ratio') { node.ratio = target.value; if (!media(node)) delete node.size; } else if (name === 'recipeId') { node.recipeId = target.value; if (!s.recipes.find(row => row.id === target.value)?.checkpoints) delete node.modelName; } else if (name === 'engine') { if (target.value === 'swap') node.engine = 'swap'; else delete node.engine; } else if (name === 'pace') { if (target.value === 'fast') node.pace = 'fast'; else delete node.pace; }
    touch(); paint(); }

  // --- boards -------------------------------------------------------------------
  function show(board, fromLink = false) { preferences.reset(); viewingSource = fromLink; s.board = board; s.ai = null; s.asks = { items: board.asks || [], running: [] }; void loadAsks().catch(() => {}); ai.sig = ai.key = ''; s.picked = new Set(); s.wire = ''; s.menu = null; s.history = []; s.dirty = false; copies = {}; for (const el of els.values()) el.remove(); els.clear(); geom.clear(); barKey = toolKey = topKey = '';
    try { storage?.setItem('awiw.director.canvas.v1', board.id); } catch {}
    paint(true); fit(); schedule(); void loadRecipes();
    // A song with cuts that was laid out before songs lay along the canvas is laid out now, once.
    // (Only a song never measured counts as late: a measured song's card may stand small — its time is in the timeline.)
    const late = board.nodes.some(node => song(node) && media(node) && cutsOf(node).length && !board.songs?.[node.id]?.wave);
    if (!viewingSource && late && !arranged.has(board.id)) { arranged.add(board.id); void request(base() + '/apply', { ops: [{ op: 'arrange' }], quiet: true }).then(() => reloadBoard()).then(() => fit()).catch(() => {}); } }
  async function openBoard(id, fromLink = false) { try { await flush(); show(await request('/api/canvas/boards/' + encodeURIComponent(id)), fromLink); } catch (error) { report(error); } }
  async function createBoard() { try { await flush(); if (!s.environments.length) throw new Error(tr('noEnvironment'));
      const binding = newComposerEnvironment(s.environments), board = await request('/api/canvas/boards', { name: tr('boardName', { number: s.boards.length + 1 }), environmentId: binding.environmentId, ...(binding.executionBinding ? { executionBinding: binding.executionBinding } : {}) });
      s.boards.unshift({ id: board.id, name: board.name }); show(board); } catch (error) { report(error); } }
  // Create's LoRA picker, opened for one card: the LoRAs made for its model's family come first, and each one picked goes onto the card.
  let loraPicker = null, loraFor = '';
  async function openLoras(node) { if (!node || !s.board) return; const env = s.board.environmentId;
    try { let files = s.imageLoras || [], model;
      if (node.kind === 'video') { s.videoLoras ||= (await request(`/api/comfy/environments/${encodeURIComponent(env)}/video/catalog`)).options?.loras || []; files = s.videoLoras;
        model = { label: s.videoModels.find(row => row.id === node.videoModel)?.name || 'MiniMax H3', base: 'MiniMax H3' }; }
      else { const recipe = s.recipes.find(row => row.id === (node.recipeId || 'krea2-turbo'));
        model = node.modelName ? { label: fileStem(node.modelName), files: [node.modelName] } : { label: recipe?.name || 'Krea2 Turbo', base: RECIPE_BASES[recipe?.id || 'krea2-turbo'] || '' }; }
      loraPicker ||= createComposerLoraPicker({ escapeHtml: esc, getSelectedNames: () => (byId(loraFor)?.loras || []).map(row => row.name),
        onAdd: row => { const card = byId(loraFor); if (!card) return; const key = name => String(name).replaceAll('\\', '/').toLowerCase();
          if ((card.loras || []).some(item => key(item.name) === key(row.name))) return; if ((card.loras || []).length >= 8) throw new Error(tr('loraLimit'));
          checkpoint(); card.loras = [...(card.loras || []), { name: row.name, strength: 1 }]; barKey = ''; touch(); paint(); } });
      loraFor = node.id; loraPicker.open({ host, environmentId: env, files, model, focusReturn: () => host?.querySelector('[data-dc-action="lora-add"]')?.focus() });
    } catch (error) { report(error); } }
  async function loadVideoModels() { try { s.videoModels = (await request('/api/video-model-presets')).items || []; barKey = ''; paintBar(); } catch {} }
  async function loadRecipes() { void loadVideoModels(); try { const catalog = await request(`/api/comfy/environments/${encodeURIComponent(s.board.environmentId)}/image/catalog`);
      s.recipes = (catalog.recipes || []).filter(row => row.available && row.defaultReady && !row.setupRequired).map(row => ({ id: row.id, name: row.name, ...(row.modelSelection ? { checkpoints: row.modelChoices || [] } : {}) })); s.imageLoras = catalog.options?.loras || []; barKey = ''; paintBar(); } catch {} }
  async function refresh() { const own = ++epoch; s.loading = true; s.error = ''; paintTop();
    const [boards, environments] = await Promise.allSettled([request('/api/canvas/boards'), request('/api/comfy/environments')]); if (own !== epoch || !host) return;
    s.loading = false; if (environments.status === 'fulfilled') s.environments = environments.value.items || [];
    void request('/api/voice/catalog').then(data => { s.voices = (data.voicePresets || []).filter(row => row.ready && opaque(row.id)).map(row => ({ id: row.id, label: row.label || row.name || row.title || row.id })); barKey = ''; paintBar(); }, () => {});
    if (boards.status !== 'fulfilled') { s.error = boards.reason?.message || tr('error'); return paintTop(); }
    s.boards = boards.value.items || []; let wanted = ''; try { wanted = storage?.getItem('awiw.director.canvas.v1') || ''; } catch {}
    const link = new URLSearchParams(globalThis.location?.hash.split('?')[1]);
    const linked = s.boards.find(row => row.id === link.get('board'));
    if (link.get('card') && !linked) { s.error = tr('referenceGone'); return paintTop(); }
    if (linked && link.get('card')) {
      await openBoard(linked.id, true);
      if (own !== epoch || !host || s.board?.id !== linked.id) return;
      const card = link.get('card'), to = link.get('to');
      if (byId(card)) {
        const ids = [card];
        if (to && s.board.wires.some(wire => wire.from === card && wire.to === to)) ids.push(to);
        filmView.showCards(); s.picked = new Set(ids); paint(); fit(ids);
      } else toast(tr('referenceGone'));
      return;
    }
    const first = linked || s.boards.find(row => row.id === wanted) || s.boards[0];
    if (first) await openBoard(first.id); else await createBoard(); topKey = ''; paintTop(); }
  // While something is being made the canvas asks often; otherwise rarely.
  function schedule(soon = false) { clearTimeout(timer); if (!host || !s.board) return; const busy = soon || s.board.state?.active || s.board.state?.queued?.length || s.asks.running.length;
    timer = setTimeout(async () => { try { const id = s.board.id, before = JSON.stringify([s.board.results, s.board.state]), data = await request(base() + '/state');
        if (s.board?.id === id) { absorb(data); const sig = JSON.stringify(data.asks || null); if (sig !== ai.sig || s.asks.running.length && ++ai.beat % 4 === 0) { ai.sig = sig; void loadAsks().then(() => { paintPulse(); paintSteps(); }).catch(() => {}); } paintPulse(); if (JSON.stringify([s.board.results, s.board.state]) !== before) paint(); tick();
          // Changed somewhere else while this screen had nothing unsaved: show it as it is now.
          if (Number.isInteger(data.layoutRevision) && data.layoutRevision !== s.board.layoutRevision && !s.dirty && !saving && !s.drag) await reloadBoard(); } } catch (error) { if (error?.name === 'AbortError') return; }
      schedule(); }, soon ? 400 : busy ? pollMs : pollMs * 4); }
  function tick() { if (!host) return; for (const el of host.querySelectorAll('[data-dc-ai-clock]')) el.textContent = clock(Math.max(0, (Date.now() - Date.parse(el.dataset.dcAiClock)) / 1000));
    const active = s.board?.state?.active; if (!active) return; const label = els.get(active.nodeId)?.querySelector('[data-dc-clock]');
    if (label) label.textContent = `${tr('running')} · ${clock(Math.max(0, (Date.now() - Date.parse(active.startedAt)) / 1000))}`; }

  // --- hands: mouse, keys, wheel ------------------------------------------------
  function down(event) {
    if (event.button !== 0 || !s.board || event.target.closest('[data-dc-overlay]')) return;
    { const bar = event.target.closest('[data-dc-seek]'); if (bar) { event.preventDefault(); seeking = bar; seekAt(bar, event.clientX); return; } }
    const target = event.target, port = target.closest('[data-dc-port]'), card = target.closest('.dc-node'), wire = target.closest('[data-dc-wire]'), frame = target.closest('[data-dc-group]'), start = [event.clientX, event.clientY];
    if (s.dotOpen && !target.closest('.dc-gtag')) closeDots();
    const closing = s.menu || s.boardsOpen; s.menu = null; s.boardsOpen = false; topKey = '';
    const moving = () => ({ kind: 'move', start, moved: false, origin: new Map([...s.picked].map(id => [id, [byId(id).x, byId(id).y]])) });
    if (port && card) { event.preventDefault(); s.drag = { kind: 'wire', from: card.dataset.id, side: port.dataset.dcPort, at: toCanvas(...start), start, moved: false }; }
    else if (card) { const id = card.dataset.id, busy = target.closest('textarea,input,select,[contenteditable="true"],video[controls],[data-dc-song-lane]');
      // A button on the card is pressed, not the card: picking the card on the press drew the card anew and the button the press
      // began on was gone before the click (the voice candidates' "Use this voice" did nothing).
      if (target.closest('[data-dc-action]')) return;
      if (event.shiftKey) { s.picked.has(id) ? s.picked.delete(id) : s.picked.add(id); s.wire = ''; return paint(); }
      // A card that is one of several picked: dragging moves them all, a plain press picks just that card (decided when the press ends).
      const narrow = s.picked.has(id) && s.picked.size > 1;
      if (!s.picked.has(id)) { s.picked = new Set([id]); s.wire = ''; paint(); } else if (closing) paint();
      if (busy) { if (narrow) { s.picked = new Set([id]); paint(); } return; } if (doc().activeElement?.matches?.('textarea,input,[contenteditable="true"]')) doc().activeElement.blur();
      event.preventDefault(); s.drag = { ...moving(), card: id, narrow }; }
    else if (wire) { s.wire = wire.dataset.dcWire; s.picked = new Set(); paint(); }
    else if (frame) { const group = s.board.groups.find(row => row.id === frame.dataset.dcGroup); if (!group) return; if (target.closest('[contenteditable="true"],[data-dc-action]')) return; s.picked = new Set(group.nodeIds.filter(byId)); s.wire = ''; paint(); event.preventDefault(); s.drag = moving(); }
    else { doc().activeElement?.blur?.(); s.drag = event.shiftKey ? { kind: 'marquee', start, from: local(...start), moved: false } : { kind: 'pan', start, view: { ...s.view }, moved: false }; if (closing) paint(); }
  }
  function move(event) { if (seeking) { if (event.buttons === 0) seeking = null; else seekAt(seeking, event.clientX); return; } const drag = s.drag; if (!drag) return;
    // The release was taken by something else (a video's own controls took it, and the card then followed the mouse until the next
    // click): a move with no button held ends the drag where it is.
    if (event.pointerType === 'mouse' && event.buttons === 0) return up(event);
    const dx = (event.clientX - drag.start[0]) / ui(), dy = (event.clientY - drag.start[1]) / ui();
    if (!drag.moved) { if (Math.hypot(dx, dy) < 4) return; drag.moved = true; if (drag.kind === 'move') checkpoint(); paintBar(); paintTools(); viewport().classList.toggle('is-panning', drag.kind === 'pan'); }
    if (drag.kind === 'pan') { s.view.x = drag.view.x + dx; s.view.y = drag.view.y + dy; applyView(); }
    else if (drag.kind === 'move') { for (const [id, [x, y]] of drag.origin) { const node = byId(id), el = els.get(id), box = geom.get(id); node.x = Math.round(x + dx / s.view.k); node.y = Math.round(y + dy / s.view.k); el.style.left = node.x + 'px'; el.style.top = node.y + 'px'; if (box) { box.x = node.x; box.y = node.y; } } paintGroups(); paintWires(); }
    else if (drag.kind === 'wire') { drag.at = toCanvas(event.clientX, event.clientY); paintWires(); }
    else if (drag.kind === 'marquee') { const box = host.querySelector('[data-dc-marquee]'), to = local(event.clientX, event.clientY); box.hidden = false;
      box.style.left = Math.min(drag.from[0], to[0]) + 'px'; box.style.top = Math.min(drag.from[1], to[1]) + 'px'; box.style.width = Math.abs(to[0] - drag.from[0]) + 'px'; box.style.height = Math.abs(to[1] - drag.from[1]) + 'px'; drag.to = to; } }
  function up(event) { seeking = null; const drag = s.drag; if (!drag) return; s.drag = null; viewport()?.classList.remove('is-panning');
    if (drag.kind === 'move') { if (drag.moved) touch(); else if (drag.narrow) s.picked = new Set([drag.card]); }
    else if (drag.kind === 'pan') { if (!drag.moved) { s.picked = new Set(); s.wire = ''; if (s.ai && !host.querySelector('[data-dc-ai-text]')?.value.trim()) { s.ai = null; topKey = ''; } } }
    else if (drag.kind === 'marquee') { host.querySelector('[data-dc-marquee]').hidden = true; if (drag.to) { const a = [(Math.min(drag.from[0], drag.to[0]) - s.view.x) / s.view.k, (Math.min(drag.from[1], drag.to[1]) - s.view.y) / s.view.k], b = [(Math.max(drag.from[0], drag.to[0]) - s.view.x) / s.view.k, (Math.max(drag.from[1], drag.to[1]) - s.view.y) / s.view.k];
        s.picked = new Set([...geom.entries()].filter(([, box]) => box.x < b[0] && box.x + box.w > a[0] && box.y < b[1] && box.y + box.h > a[1]).map(([id]) => id)); s.wire = ''; } }
    else if (drag.kind === 'wire') { const screen = local(event.clientX, event.clientY), other = doc().elementFromPoint(event.clientX, event.clientY)?.closest?.('.dc-node')?.dataset.id;
      // A press on the + asks what to add next to the card; a wire let go on empty ground asks what to put there.
      if (!drag.moved) return openMenu([screen[0] + (drag.side === 'out' ? 16 : -196), screen[1] - 18], null, { id: drag.from, side: drag.side });
      if (other && other !== drag.from) { const [from, to] = drag.side === 'out' ? [drag.from, other] : [other, drag.from]; if (canWire(from, to)) { checkpoint(); s.board.wires.push({ id: uid(), from, to }); touch(); } else toast(tr('cannotWire'), { kind: 'error' }); }
      else if (!other) return openMenu(screen, [drag.at[0] - (drag.side === 'out' ? 0 : WIDTH.image), drag.at[1] - 120], { id: drag.from, side: drag.side }); }
    paint(); }
  function editName(span, commit) { span.contentEditable = 'true'; span.focus(); doc().getSelection()?.selectAllChildren(span);
    const done = () => { span.removeEventListener('blur', done); span.removeEventListener('keydown', keys); span.contentEditable = 'false'; commit(span.textContent.trim().slice(0, 120)); };
    const keys = event => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); span.blur(); } event.stopPropagation(); };
    span.addEventListener('blur', done); span.addEventListener('keydown', keys); }
  function twice(event) { if (!s.board || event.target.closest('[data-dc-overlay]')) return;
    const title = event.target.closest('[data-dc-title]'), named = event.target.closest('[data-dc-group-name]');
    if (title) { const node = byId(title.closest('.dc-node').dataset.id); s.editing = node.id; const take = takeName(node); return editName(title, text => { node.title = take ? (text ? `${text} · ${take.no}` : node.title) : text === tr(node.kind) ? '' : text; s.editing = ''; touch(); paint(); }); }
    if (named) { const group = s.board.groups.find(row => row.id === named.closest('[data-dc-group]').dataset.dcGroup); return editName(named, text => { group.name = text; touch(); paint(); }); }
    { const frame = event.target.closest('.dc-frame'), node = frame && byId(frame.closest('.dc-node')?.dataset.id); if (node && ['image', 'video'].includes(node.kind) && result(node)?.status === 'done' && media(node)) { s.viewing = node.id; return paintViewer(); } }
    if (event.target.closest('.dc-node,[data-dc-wire]')) return;
    openMenu(local(event.clientX, event.clientY), toCanvas(event.clientX, event.clientY)); }
  function keys(event) { if (!host || !s.board) return; if (filmView.on()) return filmView.key(event); const typing = event.target.closest?.('textarea,input,select,[contenteditable="true"]'), mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
    // While a picture is seen large: arrows go through its group, Escape puts it away; nothing else on the canvas moves.
    if (s.viewing) { if (event.key === 'Escape') { event.preventDefault(); s.viewing = ''; return void paintViewer(); } if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); return void viewStep(event.key === 'ArrowLeft' ? -1 : 1); } if (!typing) return; }
    // While a frame strip is open: , and . move one frame, Escape closes it.
    if (s.grab && !typing) { if (event.key === 'Escape') { event.preventDefault(); s.grab = null; paint(); return void place(); }
      if (event.key === ',' || event.key === '.') { event.preventDefault(); const video = grabVideo(); if (video && Number.isFinite(video.duration)) grabTo(grabFrame(video).at + (event.key === ',' ? -1 : 1)); return; } }
    // While a face is seen large: arrows go through the faces, Escape puts it away; nothing else on the canvas moves.
    if (s.dotOpen && event.key === 'Escape') { event.preventDefault(); return void closeDots(); }
    if (s.look) { if (event.key === 'Escape') { event.preventDefault(); return void action('cast-look-close', ''); } if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); return void action('cast-look-move', event.key === 'ArrowLeft' ? '-1' : '1'); } return; }
    // The space bar plays and pauses the song, wherever the canvas is looking.
    if (key === ' ' && !typing && !mod && !event.target.closest?.('button')) { const node = activeSong(); if (node) { event.preventDefault(); return void action('song-play', node.id); } }
    if (typing?.matches('[data-dc-ai-text]')) { if (event.key === 'Escape') { event.preventDefault(); closeAi(); } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); void sendAsk().catch(report); } return; }
    if (typing?.matches('[data-dc-menu-q]')) { if (event.key === 'Escape') { event.preventDefault(); s.menu = null; return paint(); } if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); if (typing.matches('[data-dc-ask]')) { const words = typing.value.trim(); if (!words) return; return void askNow(words); } const pane = typing.closest('[data-dc-pane]'), only = [...(pane || host).querySelectorAll('[data-dc-k]:not([hidden])')]; if (typing.value.trim() && only.length === 1) return only[0].click(); if (pane) return; return void action('ask-here', ''); } return; }
    // What a card must show is one line of words: Enter keeps it, as in a one-line box.
    if (typing?.matches('.dc-intent-field') && event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); typing.blur(); return; }
    if (typing) { if (event.key === 'Escape') { typing.blur(); if (s.picker) { s.picker = null; paintPicker(); } } if (event.key === 'Enter' && mod && typing.matches('[data-dc-prompt]')) { event.preventDefault(); void run([...s.picked][0]).catch(report); } return; }
    if (!host.contains(event.target) && event.target !== doc().body) return;
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removePicked(); }
    else if (event.key === 'Escape') { s.picker = null; paintPicker(); s.menu = null; s.boardsOpen = false; s.ai = null; s.picked = new Set(); s.wire = ''; topKey = ''; paint(); }
    else if (mod && key === 'z') { event.preventDefault(); undo(); } else if (mod && key === 'd') { event.preventDefault(); duplicatePicked(); } else if (mod && key === 'g') { event.preventDefault(); groupPicked(); }
    else if (mod && key === 'a') { event.preventDefault(); s.picked = new Set(s.board.nodes.filter(node => !tucked(node)).map(node => node.id)); paint(); } }

  // A confirmed Reminique action uses the same checkpoint and save path as
  // adding a library card. Never connect, generate or replace existing cards.
  async function addDreamCard({ board, card, mode }) {
    const current = () => host && s.board?.id === board && !s.drag && !s.asks.running.length &&
      !s.board.state?.active && !s.board.state?.queued?.length && !buildOld;
    if (!current() || !card) return;
    const { kind, text, assetId, title } = card;
    let props;
    if (kind === 'text' && typeof text === 'string' && text.trim() && text.length <= 300) props = { text };
    else if (['audio', 'image', 'video'].includes(kind) && opaque(assetId) && typeof title === 'string') {
      props = { assetId, title: title.slice(0, 80) };
      if (kind === 'audio') props.mode = mode === 'voice' ? 'voice' : 'music';
    } else return;
    await flush();
    if (!current() || s.dirty || s.saveError) return;
    const existing = s.board.nodes.find(n => n.kind === kind &&
      (kind === 'text' ? n.text === text : n.assetId === assetId));
    if (existing) { filmView.showCards(); fit([existing.id]); return; }
    filmView.showCards();
    const [x, y] = centre();
    const node = addNode(kind, freeSpot(x, y, WIDTH[kind], kind === 'text' ? 240 : 380), { props });
    if (!node) return;
    await flush();
    if (!host || s.board?.id !== board || !byId(node.id)) return;
    fit([node.id]);
    return node.id;
  }
  async function mount(element) {
    s.route = element.dataset.view === 'canvas' ? 'canvas' : 'film'; host = element; controller = new AbortController(); events = new AbortController(); const options = { signal: events.signal }, view = doc().defaultView;
    host.addEventListener('awiw:reminique-card', event => {
      if (event.target === host && event.detail?.board === s.board?.id) event.detail.saved = addDreamCard(event.detail);
    }, options);
    host.addEventListener('awiw:reminique-focus', event => {
      if (event.target !== host || !s.board || s.board.id !== event.detail?.board) return;
      const { node, to } = event.detail.focus || {};
      if (!byId(node) || (to && (!byId(to) || !s.board.wires.some(w => w.from === node && w.to === to)))) return;
      const ids = to ? [node, to] : [node];
      filmView.showCards(); s.picked = new Set(ids); paint(); fit(ids); event.detail.shown = true;
    }, options);
    host.innerHTML = `<section class="dc" aria-label="${esc(tr('canvas'))}"><div class="dc-stage"><div class="dc-top" data-dc-top data-dc-overlay></div><div class="dc-steps" data-dc-steps data-dc-overlay hidden></div>`
      + `<div class="dc-viewport" data-dc-viewport tabindex="0"><div class="dc-layer" data-dc-layer><div data-dc-songrows></div><div data-dc-groups></div><svg class="dc-wires" data-dc-wires aria-hidden="true"></svg></div>`
      + `<div class="dc-start" data-dc-start hidden></div><div class="dc-marquee" data-dc-marquee hidden></div><div class="dc-transport" data-dc-transport data-dc-overlay hidden></div><div class="dc-rownav" data-dc-rownav data-dc-overlay hidden></div><div class="dc-tool" data-dc-tool data-dc-overlay hidden></div><div class="dc-grab" data-dc-grab data-dc-overlay hidden></div><div class="dc-bar" data-dc-bar data-dc-overlay hidden></div><div class="dc-pop dc-menu" data-dc-menu data-dc-overlay hidden></div><div class="dc-ai" data-dc-ai data-dc-overlay hidden></div><div class="dc-pulse" data-dc-pulse data-dc-overlay hidden></div><div class="dc-picker" data-dc-picker data-dc-overlay hidden></div><div class="dc-look" data-dc-look data-dc-overlay hidden></div><div class="dc-sound" data-dc-sound data-dc-overlay hidden></div><div class="dc-trim" data-dc-trim data-dc-overlay hidden></div><div class="dc-viewer" data-dc-viewer data-dc-overlay hidden></div><div class="dc-stale" data-dc-stale data-dc-overlay hidden></div></div><div class="dc-film" data-dc-film data-dc-overlay hidden></div></div>`
      + `<input type="file" data-dc-file hidden multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/wav,audio/mpeg,audio/flac"></section>`;
    const port = viewport(); soundPanel.bind(host.querySelector('[data-dc-sound]'), events.signal); trimPanel.bind(host.querySelector('[data-dc-trim]'), events.signal); filmView.bind(host.querySelector('[data-dc-film]'), events.signal);
    port.addEventListener('pointerdown', songDown, { ...options, capture: true }); doc().addEventListener('pointermove', songMove, options); doc().addEventListener('pointerup', songUp, options); doc().addEventListener('pointercancel', songUp, options);
    port.addEventListener('pointerdown', down, options); doc().addEventListener('pointermove', move, options); doc().addEventListener('pointerup', up, options); doc().addEventListener('pointercancel', up, options);
    host.addEventListener('toggle', event => { const box = event.target; if (box.matches?.('[data-dc-result]')) s.resultOpen = box.open; else if (box.matches?.('[data-dc-fixbox]')) s.fixOpen = box.open; else if (box.matches?.('[data-dc-more]')) s.joinOpen = box.open; }, { ...options, capture: true });
    for (const type of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ended']) host.addEventListener(type, event => { const box = event.target?.closest?.('[data-dc-player]'); if (box) showPlayer(box); }, { ...options, capture: true });
    port.addEventListener('dblclick', twice, options); doc().addEventListener('keydown', keys, options);
    port.addEventListener('wheel', event => { if (event.target.closest('[data-dc-overlay],textarea')) return; event.preventDefault(); zoomAt(Math.exp(-event.deltaY * .0015), local(event.clientX, event.clientY)); }, { ...options, passive: false });
    host.addEventListener('mouseover', peekOn); host.addEventListener('mouseout', event => { if (event.target.closest?.('[data-dc-take-peek]') && !event.relatedTarget?.closest?.('[data-dc-take-peek]')) peekOff(); });
    host.addEventListener('click', event => { if (event.target.matches('.dc-vw-stage,[data-dc-viewer]')) { s.viewing = ''; return paintViewer(); } if (event.target.matches('[data-dc-look]')) { s.look = null; return paintLook(); } if (event.target.matches('[data-dc-picker]')) { s.picker = null; return paintPicker(); } const target = event.target.closest('[data-dc-action]'); if (songDragged) { songDragged = false; return; } if (!target && event.target.closest('[data-dc-song-lane]')) return; if (!target || target.disabled) return; void Promise.resolve(action(target.dataset.dcAction, target.dataset.value || '', target)).catch(report); }, options);
    host.addEventListener('input', event => { if (event.target.matches?.('[data-dc-grab-range]')) return void grabTo(Number(event.target.value)); const target = event.target, node = target.closest('.dc-node') ? byId(target.closest('.dc-node').dataset.id) : byId([...s.picked][0]); if (target.matches('.dc-intent-field')) fitLine(target); if (target.matches('[data-dc-menu-q]')) return narrowMenu(target);
      if (target.matches('[data-dc-text]') && node) { node.text = target.value; growText(target); measure(); paintWires(); place(); touch(); }
      else if (target.matches('[data-dc-prompt]') && node) { node.prompt = target.value; touch(); preferences.input(event, node); }
      else if (target.matches('[data-dc-lyrics]') && node) { node.lyrics = target.value; touch(); }
      else if (target.matches('[data-dc-name]') && node) { node.title = target.value.slice(0, 120); touch(); paintNodes(); paintWires(); place(); }
      else if (target.matches('[data-dc-wear]') && node) { if (target.value.trim()) node.wear = target.value.slice(0, 300); else delete node.wear; touch(); paintNodes(); place(); }
      else if (target.matches('[data-dc-ai-text]') && s.ai) s.ai.text = target.value;
      else if (target.matches('[data-dc-picker-work]') && s.picker) { Object.assign(s.picker, { work: target.value, offset: 0 }); void loadPicker(); }
      else if (target.matches('[data-dc-search]') && s.picker) { s.picker.q = target.value.slice(0, 120); s.picker.offset = 0; clearTimeout(searchTimer); searchTimer = setTimeout(() => void loadPicker(), 350); }
      // (Narrowing the list by name hides rows where they stand: the box keeps its focus while typing.)
      else if (target.matches('[data-dc-board-find]')) { s.boardFind = target.value; const find = target.value.trim().toLowerCase(); for (const row of host.querySelectorAll('.dc-board-row')) row.hidden = Boolean(find) && !row.textContent.toLowerCase().includes(find); }
      else if (target.matches('[data-dc-rename]') && s.board) { s.board.name = target.value.slice(0, 120) || s.board.name; const row = s.boards.find(item => item.id === s.board.id); if (row) row.name = s.board.name; touch(); } }, options);
    host.addEventListener('compositionend', event => {
      if (event.target.matches('[data-dc-prompt]')) {
        const node = byId([...s.picked][0]);
        if (node && node.prompt === event.target.value) preferences.input(event, node);
      }
    }, options);
    host.addEventListener('change', event => { const target = event.target;
      if (target.matches('[data-dc-field]')) { preferences.change(event); field(target); } else if (target.matches('[data-dc-ai-choice]')) chooseAi(target);
      else if (target.matches('[data-dc-ai-option]') && s.ai) { s.ai.options[target.dataset.dcAiOption] = target.dataset.dcAiOption === 'seconds' ? Number(target.value) : target.type === 'checkbox' ? target.checked : target.value; }
      else if (target.matches('[data-dc-file]')) { const wanted = pendingUpload || { at: centre(), from: null }, files = [...target.files]; pendingUpload = null; target.value = ''; void addFiles(files, wanted.at, wanted.from); } }, options);
    // The real size of a picture or video is known once it has loaded; the card then takes its shape.
    // (A face or a new picture of a person that has just loaded makes its card taller: what floats beside the card moves with it.)
    const sized = event => { const target = event.target; if (target.matches?.('.dc-cast-face img, .dc-cast-view img')) { measure(); paintWires(); return place(); } if (!target.matches?.('.dc-media')) return; const node = byId(target.closest('.dc-node')?.dataset.id), size = [target.naturalWidth || target.videoWidth, target.naturalHeight || target.videoHeight];
      if (node && size[0] && size[1] && (node.size?.[0] !== size[0] || node.size?.[1] !== size[1])) { node.size = size; if (!viewingSource) touch(); paint(); } };
    host.addEventListener('load', sized, { ...options, capture: true }); host.addEventListener('loadedmetadata', sized, { ...options, capture: true });
    port.addEventListener('dragover', event => { if ([...event.dataTransfer?.types || []].includes('Files')) event.preventDefault(); }, options);
    port.addEventListener('drop', event => { const files = event.dataTransfer?.files; if (!files?.length || !s.board) return; event.preventDefault(); void addFiles(files, toCanvas(event.clientX, event.clientY)); }, options);
    view.addEventListener('resize', () => place(), options);
    const beat = view.setInterval(tick, 1000); events.signal.addEventListener('abort', () => view.clearInterval(beat));
    applyView(); void checkBuild(); await refresh(); showRoute(s.route);
  }
  function unmount() { loraPicker?.unmount(); loraPicker = null; preferences.cancel(); if (host) delete host.dataset.reminiqueBoard; ++epoch; clearTimeout(timer); const last = s.dirty && s.board ? flush().catch(() => {}) : Promise.resolve(), ending = controller; void last.finally(() => ending?.abort());
    events?.abort(); events = null; controller = null; host = null; els.clear(); geom.clear(); barKey = toolKey = topKey = ''; s.drag = null; s.menu = null; s.picker = null; s.ai = null; s.boardsOpen = false; clearTimeout(searchTimer); }
  return { mount, unmount, view: showRoute };
}
