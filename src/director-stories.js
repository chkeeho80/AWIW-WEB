// Stories: the list of stories and, opened, a story's bible — what the piece is, the devices it is built on, its people
// and stages (Set studio places it keeps coming back to), the rules its scenes follow, its episodes and scenes (each
// with the canvas it is made on), and, beside them, what the AI proposes to change and what each scene left for the next one.
// Every part is changed by hand in place; every change is kept and can be put back.
import { t } from './i18n.js';
import './locales/director-stories.js';

const tr = (key, values) => t('directorStories.' + key, values);
const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const DEVICE_STATES = ['ready', 'live', 'used'], TAG_COLOURS = ['yellow', 'pink', 'red', 'blue', 'green', 'purple', 'gray'], STATES = ['plan', 'making', 'done'], RATIOS = ['16:9', '9:16', '1:1', '2.39:1'];
const asset = (id, part = 'file') => `/api/gallery/images/${encodeURIComponent(id)}/${part}`;
const I = {
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
  edit: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z"/></svg>',
  clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/></svg>',
  ai: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.3 3.4 3.4 1.3-3.4 1.3L8 11.2 6.7 7.8 3.3 6.5l3.4-1.3z"/><path d="M12.6 10.6l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z"/></svg>',
  board: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6h6M5 9h4"/></svg>',
  trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>',
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
  next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg>',
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z"/></svg>',
  x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
};

export function createDirectorStories({ escapeHtml = fallbackEscape, toast = () => {}, fetcher = (...args) => fetch(...args), navigate = null } = {}) {
  const esc = escapeHtml;
  let host = null, controller = null, epoch = 0;
  const s = { sets: new Map(), items: [], trash: [], story: null, common: [], ai: { providers: null, defaults: {} }, override: null, scene: '', kindFilter: '', draft: null, keepPop: '', people: new Map(), angles: new Map(), boards: [], editing: '', history: false, trashOpen: false, creating: false, loading: true, error: '', busy: false, confirmPurge: '', prods: new Map() };
  const request = async (path, body, method) => {
    const response = await fetcher(path, { signal: controller?.signal, method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'x-awiw-request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || (typeof data.error === 'string' ? data.error : '') || tr('error'));
    return data.data ?? data;
  };
  const report = error => { if (error?.name !== 'AbortError') toast(error?.message || tr('error'), { kind: 'error' }); };
  const storyId = () => new URLSearchParams(String(globalThis.location?.hash || '').split('?')[1] || '').get('story') || '';
  const go = id => { const hash = '#director/stories' + (id ? '?story=' + encodeURIComponent(id) : ''); if (globalThis.location.hash !== hash) globalThis.location.hash = hash; else void load(); };

  // The app's people: their faces, ages, reference views, places and whether they have a voice of their own.
  async function loadPeople() {
    const data = await request('/api/character-studio/collection').catch(() => null), items = (data?.state || data)?.items || [];
    s.people = new Map(items.map(row => [row.id, { id: row.id, name: row.name || '', age: row.appearance?.age || '', height: row.appearance?.height || '',
      face: row.references?.portrait?.assetId || row.references?.front?.assetId || row.coverId || '', refs: Object.keys(row.references || {}).length,
      voice: Boolean(row.voice) }]));
  }
  async function anglesOf(id) { if (s.angles.has(id)) return; s.angles.set(id, null);
    const body = await request('/api/canvas/angles/' + encodeURIComponent(id)).catch(() => null); s.angles.set(id, (body?.pictures || body?.set?.pictures || []).length); paint(); }
  // The places a scene can be shot in: Set studio places with stage cameras (a chosen picture made into a camera of the
  // set, blender-stage.mjs), each camera with its picture. A newer version of a place lists the cameras of the versions it was
  // made from as well, so only the newest version that holds them is offered.
  async function loadSets() { const list = ((await request('/api/blender-houses?view=library').catch(() => null))?.items || []).filter(row => row.kind === 'place' && row.state === 'ready'), out = new Map();
    const staged = await Promise.all(list.map(async row => ({ row, stage: await request('/api/blender-houses/' + encodeURIComponent(row.id) + '/stage').catch(() => null) })));
    const withCams = staged.filter(({ stage }) => stage?.cameras?.length), older = new Set(withCams.flatMap(({ row, stage }) => stage.cameras.map(c => c.setId).filter(id => id !== row.id)));
    for (const { row, stage } of withCams) if (!older.has(row.id)) out.set(row.id, { id: row.id, name: row.name, cameras: stage.cameras.map(c => ({ id: c.name, name: c.name, url: c.url || '' })) });
    s.sets = out; const at = s.story && s.scene ? sceneAt(s.story, s.scene) : null, box = host?.querySelector('[data-ds-where]'); if (at && box && s.editing !== 'sc:where') box.outerHTML = whereSec(at.scene);
    const stagesBox = host?.querySelector('section#ds-places'); if (s.story && stagesBox && s.editing !== 'places') stagesBox.outerHTML = placesMarkup(s.story); }
  async function load() {
    const mine = ++epoch; s.error = ''; s.editing = ''; s.history = false; s.confirmPurge = '';
    try {
      const id = storyId();
      if (!s.people.size) await loadPeople();
      if (id) { void loadSets(); s.story = await request('/api/canvas/stories/' + encodeURIComponent(id)); s.common = (await request('/api/canvas/stories/common-rules').catch(() => null))?.rules || []; for (const row of s.story.cast) void anglesOf(row.characterId);
        if (!s.boards.length) s.boards = (await request('/api/canvas/boards').catch(() => ({ items: [] }))).items || []; }
      // (The list's covers are the stories' stage pictures: the sets are read before it is shown, so the covers are the same on a
      // fresh load and on coming back from a story — they showed faces first, stage pictures after a story had been opened.)
      else { s.story = null; const [data] = await Promise.all([request('/api/canvas/stories'), s.sets?.size ? null : loadSets().catch(() => {})]); s.items = data.items || []; s.trash = data.trash || []; }
    } catch (error) { if (mine === epoch) s.error = error.message || tr('error'); }
    if (mine === epoch) { s.loading = false; paint(); if (s.story) { void loadAis().then(() => { if (mine === epoch) paintAskBoxes(); }); watch(thinking(s.story) ? 3000 : 8000); if (s.scene) void loadProd(s.scene); } }
  }
  async function save(set) { if (!s.story || s.busy) return; s.busy = true; paint();
    try { s.story = await request('/api/canvas/stories/' + encodeURIComponent(s.story.id), { set }); s.editing = '';
      if (s.override) { const proposal = s.override.id; s.override = null; s.story = await request(`/api/canvas/stories/${encodeURIComponent(s.story.id)}/proposals/${encodeURIComponent(proposal)}/edited`, {}); } for (const row of s.story.cast) void anglesOf(row.characterId); }
    catch (error) { report(error); } finally { s.busy = false; paint(); } }

  // --- the list -------------------------------------------------------------------------------------------------------
  const person = id => s.people.get(id);
  const faces = ids => ids.map(person).filter(row => row?.face).slice(0, 3).map(row => `<img src="${esc(asset(row.face, 'thumbnail'))}" alt="" title="${esc(row.name)}" loading="lazy">`).join('');
  function listMarkup() {
    // (cover: the story's first stage picture, a URL of its own — face: an asset id. Once the sets were loaded, the cover went
    // through the asset address too and every card showed a broken picture.)
    const cards = s.items.map(item => { const cover = item.stages?.[0] ? s.sets.get(item.stages[0].setId)?.cameras[0]?.url || '' : '', face = item.cast.map(person).find(row => row?.face)?.face;
      const now = item.now, share = item.scenes ? Math.round(item.done / item.scenes * 100) : 0, finished = item.scenes && item.done === item.scenes;
      return `<button type="button" class="ds-card" data-ds="open" data-id="${esc(item.id)}"><span class="ds-cover">${cover || face ? `<img src="${esc(cover || asset(face))}" alt="" loading="lazy">` : `<span class="ds-cover-empty">${I.board}</span>`}${item.genres[0] ? `<span class="ds-genre">${esc(item.genres.slice(0, 2).join(' · '))}</span>` : ''}<span class="ds-faces">${faces(item.cast)}</span></span>
        <span class="ds-card-body"><span class="ds-card-title">${esc(item.title)}${item.working ? `<small>${esc(tr('working'))}</small>` : ''}</span><span class="ds-card-line">${esc(item.logline || tr('noLogline'))}</span>
        <span class="ds-card-meta"><span>${esc(now ? tr('progress', { no: now.no, done: now.done, scenes: now.scenes }) : tr('noEpisodes'))}</span><span class="ds-bar"><i style="width:${share}%"${finished ? ' class="is-done"' : ''}></i></span><span>${esc(when(item.updatedAt))}</span></span></span></button>`; }).join('');
    const make = s.creating ? `<form class="ds-new is-open" data-ds-form="create"><label>${esc(tr('newTitle'))}<input name="title" maxlength="120" placeholder="${esc(tr('newTitleHint'))}" autocomplete="off"></label><label>${esc(tr('newIdea'))}<textarea name="idea" rows="3" maxlength="2000" placeholder="${esc(tr('newIdeaHint'))}"></textarea></label><span class="ds-row"><button type="button" class="ds-btn" data-ds="create-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri">${esc(tr('create'))}</button></span></form>`
      : `<button type="button" class="ds-new" data-ds="create-open"><b>${I.plus}</b><span>${esc(tr('newStory'))}</span><small>${esc(tr('newStoryHint'))}</small></button>`;
    const trash = !s.trashOpen ? '' : `<div class="ds-trash"><h3>${esc(tr('trash'))}</h3>${s.trash.length ? s.trash.map(item => `<div class="ds-trash-row"><span>${esc(item.title)}</span><span class="ds-grow"></span><button type="button" class="ds-btn" data-ds="restore" data-id="${esc(item.id)}">${esc(tr('restore'))}</button>${s.confirmPurge === item.id ? `<button type="button" class="ds-btn is-bad" data-ds="purge" data-id="${esc(item.id)}">${esc(tr('purgeSure'))}</button>` : `<button type="button" class="ds-btn" data-ds="purge-ask" data-id="${esc(item.id)}">${esc(tr('purge'))}</button>`}</div>`).join('') : `<p class="ds-muted">${esc(tr('trashEmpty'))}</p>`}</div>`;
    // (The page's own title bar already says "Stories": this bar holds only what is done here.)
    return `<header class="ds-top"><span class="ds-muted">${esc(tr(s.items.length === 1 ? 'countOne' : 'count', { n: s.items.length }))}</span><span class="ds-grow"></span><button type="button" class="ds-btn" data-ds="trash">${I.trash}<span>${esc(tr('trash'))}${s.trash.length ? ` (${s.trash.length})` : ''}</span></button><button type="button" class="ds-btn is-pri" data-ds="create-open">${I.plus}<span>${esc(tr('newStory'))}</span></button></header>
      <div class="ds-list">${trash}<div class="ds-grid">${cards}${make}</div></div>`;
  }
  const when = iso => { const ms = Date.now() - Date.parse(iso || 0); if (!(ms >= 0)) return ''; const m = Math.round(ms / 60000); return m < 1 ? tr('justNow') : m < 60 ? tr('minutesAgo', { n: m }) : m < 1440 ? tr('hoursAgo', { n: Math.round(m / 60) }) : tr('daysAgo', { n: Math.round(m / 1440) }); };

  // --- the bible ------------------------------------------------------------------------------------------------------
  const lines = value => String(value || '').split('\n').map(row => row.trim()).filter(Boolean);
  const head = (key, label, extra = '') => `<h4>${esc(label)}${extra}${s.editing === key ? '' : `<button type="button" class="ds-edit" data-ds="edit" data-key="${key}">${I.edit}<span>${esc(tr('edit'))}</span></button>`}</h4>`;
  const formEnd = () => `<div class="ds-form-end"><button type="button" class="ds-btn" data-ds="edit-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri"${s.busy ? ' disabled' : ''}>${esc(tr('save'))}</button></div>`;
  function heroMarkup(story) {
    if (s.editing === 'hero') return `<form class="ds-blk ds-form" data-ds-form="hero"><div class="ds-grid2"><label>${esc(tr('title'))}<input name="title" maxlength="120" value="${esc(story.title)}"></label><label>${esc(tr('genres'))}<input name="genres" value="${esc(story.genres.join(', '))}" placeholder="${esc(tr('genresHint'))}"></label>
      <label>${esc(tr('ratio'))}<select name="ratio">${RATIOS.map(r => `<option${r === story.ratio ? ' selected' : ''}>${r}</option>`).join('')}</select></label><label>${esc(tr('minutes'))}<input name="minutes" type="number" min="1" max="120" value="${story.minutes}"></label></div>
      <label class="ds-check"><input type="checkbox" name="working"${story.working ? ' checked' : ''}><span>${esc(tr('workingLabel'))}</span></label>${formEnd()}</form>`;
    return `<div class="ds-hero"><div><h2>${esc(story.title)}${story.working ? `<small>${esc(tr('working'))}</small>` : ''}</h2><div class="ds-chips">${story.genres.map((g, i) => `<span class="ds-chip${i === 0 ? ' is-pink' : ''}">${esc(g)}</span>`).join('')}<span class="ds-chip is-blue">${esc(tr('perEpisode', { n: story.minutes, ratio: story.ratio }))}</span></div></div><button type="button" class="ds-edit" data-ds="edit" data-key="hero">${I.edit}<span>${esc(tr('edit'))}</span></button></div>`;
  }
  function overviewMarkup(story) {
    if (s.editing === 'overview') return `<form class="ds-blk ds-form" id="ds-overview" data-ds-form="overview"><h4>${esc(tr('logline'))}</h4><label>${esc(tr('logline'))}<textarea name="logline" rows="3" maxlength="600" placeholder="${esc(tr('loglineHint'))}">${esc(story.logline)}</textarea></label><label>${esc(tr('intent'))}<textarea name="intent" rows="4" maxlength="2000" placeholder="${esc(tr('intentHint'))}">${esc(story.intent)}</textarea></label>${formEnd()}</form>`;
    return `<section class="ds-blk" id="ds-overview">${head('overview', tr('logline'))}${story.logline ? `<p class="ds-logline">${esc(story.logline)}</p>` : `<p class="ds-muted">${esc(tr('loglineHint'))}</p>`}${story.intent ? `<p class="ds-p"><b>${esc(tr('intent'))}</b> — ${esc(story.intent)}</p>` : ''}</section>`;
  }
  // A voice of their own, in the small player the canvas uses.
  const voice = id => person(id)?.voice ? `<div class="ds-voice" data-ds-player><button type="button" class="ds-pl" data-ds="play" aria-label="${esc(tr('play'))}"><span class="ds-on">${I.play}</span><span class="ds-off">${I.pause}</span></button><span class="ds-pl-bar" data-ds-seek><i></i></span><small class="ds-pl-time">${esc(tr('ownVoice'))}</small><audio src="/api/canvas/voices/${esc(encodeURIComponent(id))}" preload="metadata"></audio></div>` : `<div class="ds-voice is-none"><small>${esc(tr('noVoice'))}</small></div>`;
  function castMarkup(story) {
    if (s.editing === 'cast') { const free = [...s.people.values()].filter(row => !story.cast.some(c => c.characterId === row.id) && row.name).sort((a, b) => a.name.localeCompare(b.name));
      return `<form class="ds-blk ds-form" id="ds-cast" data-ds-form="cast"><h4>${esc(tr('cast'))}</h4>${story.cast.map((row, i) => { const p = person(row.characterId) || { name: '?' };
        return `<div class="ds-cast-edit" data-index="${i}"><span class="ds-cast-who">${p.face ? `<img src="${esc(asset(p.face, 'thumbnail'))}" alt="">` : ''}<b>${esc(p.name)}</b><button type="button" class="ds-x" data-ds="cast-drop" data-index="${i}" title="${esc(tr('remove'))}">${I.x}</button></span>
          <div class="ds-grid2"><label>${esc(tr('role'))}<input name="role" maxlength="80" value="${esc(row.role)}" placeholder="${esc(tr('roleHint'))}"></label><label>${esc(tr('want'))}<input name="want" maxlength="400" value="${esc(row.want)}"></label><label>${esc(tr('hide'))}<input name="hide" maxlength="400" value="${esc(row.hide)}"></label><label>${esc(tr('speech'))}<input name="speech" maxlength="400" value="${esc(row.speech)}"></label></div><label>${esc(tr('bond'))}<textarea name="bond" rows="2" maxlength="600" placeholder="${esc(tr('bondHint'))}">${esc(row.bond || '')}</textarea></label></div>`; }).join('')}
        ${free.length ? `<label class="ds-add">${esc(tr('addPerson'))}<select name="add"><option value="">${esc(tr('choose'))}</option>${free.map(row => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('')}</select></label>` : ''}${formEnd()}</form>`; }
    const cards = story.cast.map(row => { const p = person(row.characterId); if (!p) return `<div class="ds-pc is-gone">${esc(tr('personGone'))}</div>`; const angles = s.angles.get(row.characterId);
      return `<div class="ds-pc">${p.face ? `<img src="${esc(asset(p.face, 'thumbnail'))}" alt="">` : '<span class="ds-face-empty"></span>'}<div class="ds-pc-head"><div class="ds-pc-n"><b>${esc(p.name)}</b><small>${esc([p.age && tr('age', { n: p.age }), p.height && p.height + 'cm', row.role].filter(Boolean).join(' · '))}</small></div>
        <div class="ds-tags">${Number.isFinite(angles) ? `<span>${esc(tr('angles', { n: angles }))}</span>` : ''}<span>${esc(tr('refs', { n: p.refs }))}</span></div></div>
        <dl><dt>${esc(tr('want'))}</dt><dd>${esc(row.want || '—')}</dd><dt>${esc(tr('hide'))}</dt><dd>${esc(row.hide || '—')}</dd><dt>${esc(tr('speech'))}</dt><dd>${esc(row.speech || '—')}</dd><dt>${esc(tr('bond'))}</dt><dd>${esc(row.bond || '—')}</dd></dl>${voice(row.characterId)}</div>`; }).join('');
    return `<section class="ds-blk" id="ds-cast">${head('cast', tr('cast'), `<span class="ds-note">${esc(tr('linked'))}</span>`)}${cards ? `<div class="ds-cast">${cards}</div>` : `<p class="ds-muted">${esc(tr('castEmpty'))}</p>`}</section>`;
  }
  // The story's stages: the places it keeps coming back to, each a Set studio place with its stage cameras. A place is no
  // one's own: any person can be in any stage. (Made in Set studio: a chosen picture of the room becomes a camera of the set.)
  function placesMarkup(story) {
    const sets = s.sets || new Map(), setOptions = chosen => `<option value="">${esc(tr('stageSetNone'))}</option>${[...sets.values()].map(row => `<option value="${esc(row.id)}"${chosen === row.id ? ' selected' : ''}>${esc(row.name)}</option>`).join('')}`;
    const row = stage => `<div class="ds-stage-row"><input type="hidden" name="stage-id" value="${esc(stage?.id || '')}"><input name="stage-name" maxlength="60" placeholder="${esc(tr('stageName'))}" value="${esc(stage?.name || '')}"><select name="stage-set">${setOptions(stage?.setId)}</select><input name="stage-note" maxlength="300" placeholder="${esc(tr('stageNote'))}" value="${esc(stage?.note || '')}"></div>`;
    if (s.editing === 'places') return `<form class="ds-blk ds-form" id="ds-places" data-ds-form="places"><h4>${esc(tr('places'))}</h4><p class="ds-muted ds-small">${esc(sets.size ? tr('stagesHint') : tr('placesNone'))}</p>
      <div class="ds-stage-rows">${[...story.stages, null].map(row).join('')}</div>
      <label>${esc(tr('needs'))}<textarea name="needs" rows="3" placeholder="${esc(tr('needsHint'))}">${esc(story.needs.map(row => row.by ? `${row.name} | ${row.by}` : row.name).join('\n'))}</textarea></label>${formEnd()}</form>`;
    const tiles = story.stages.map(stage => { const set = sets.get(stage.setId), picture = set?.cameras[0]?.url || '';
        return `<div class="ds-pl-tile">${picture ? `<img src="${esc(picture)}" alt="" loading="lazy">` : ''}<span>${esc(stage.name)}</span><small>${esc([set ? tr('stageCameras', { n: set.cameras.length }) : tr('stageMissing'), stage.note].filter(Boolean).join(' · '))}</small></div>`; }).join('')
      + story.needs.map(row => `<div class="ds-pl-tile is-need"><span>+ ${esc(row.name)}</span>${row.by ? `<small>${esc(row.by)}</small>` : ''}</div>`).join('');
    return `<section class="ds-blk" id="ds-places">${head('places', tr('places'), `<span class="ds-note">${esc(tr('linkedPlaces'))}</span>`)}${tiles ? `<div class="ds-places">${tiles}</div>` : `<p class="ds-muted">${esc(tr('placesEmpty'))}</p>`}</section>`;
  }
  // The common rules hold for every story (what the engine can and cannot make); a story's own rules are its tone and lines.
  function rulesMarkup(story, key) {
    const list = key === 'common' ? s.common : story[key], note = key === 'common' ? `<span class="ds-note">${esc(tr('commonNote'))}</span>` : ''; if (s.editing === key) return `<form class="ds-blk ds-form" id="ds-${key}" data-ds-form="${key}"><h4>${esc(tr(key))}${note}</h4><textarea name="${key}" rows="6" placeholder="${esc(tr('rulesHint'))}">${esc(list.join('\n'))}</textarea>${formEnd()}</form>`;
    return `<section class="ds-blk${key === 'common' ? ' is-common' : ''}" id="ds-${key}">${head(key, tr(key), note)}${list.length ? `<ul class="ds-rules">${list.map(row => `<li>${esc(row)}</li>`).join('')}</ul>` : `<p class="ds-muted">${esc(tr(key + 'Empty'))}</p>`}</section>`;
  }
  // A story's scene tags: what a scene gives the viewer, named and coloured per story.
  const tagChip = tag => `<i class="ds-tag is-c-${esc(tag.colour)}">${esc(tag.name)}</i>`;
  const tagRow = (tag = { key: '', name: '', colour: 'gray' }) => `<div class="ds-tag-edit" data-key="${esc(tag.key)}"><input name="tag" maxlength="20" value="${esc(tag.name)}" placeholder="${esc(tr('tagName'))}"><span class="ds-swatches">${TAG_COLOURS.map(colour => `<label class="ds-sw is-c-${colour}" title="${esc(tr('colour_' + colour))}"><input type="radio" name="c-${esc(tag.key || 'n')}" value="${colour}"${tag.colour === colour ? ' checked' : ''}><i></i></label>`).join('')}</span><button type="button" class="ds-x" data-ds="tag-drop" title="${esc(tr('remove'))}">${I.x}</button></div>`;
  function tagsMarkup(story) {
    if (s.editing === 'tags') return `<form class="ds-blk ds-form" id="ds-tags" data-ds-form="tags"><h4>${esc(tr('tags'))}</h4><p class="ds-muted ds-small">${esc(tr('tagsNote'))}</p><div class="ds-tag-edits">${story.tags.map(tagRow).join('')}</div>
      <div class="ds-form-end"><button type="button" class="ds-btn" data-ds="tag-add">${I.plus}<span>${esc(tr('tagAdd'))}</span></button><span class="ds-grow"></span><button type="button" class="ds-btn" data-ds="edit-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri"${s.busy ? ' disabled' : ''}>${esc(tr('save'))}</button></div></form>`;
    return `<section class="ds-blk" id="ds-tags">${head('tags', tr('tags'), `<span class="ds-note">${esc(tr('tagsNote'))}</span>`)}${story.tags.length ? `<div class="ds-beats">${story.tags.map(tagChip).join('')}</div>` : `<p class="ds-muted">${esc(tr('tagsEmpty'))}</p>`}</section>`;
  }
  const tagPick = (story, beats = []) => `<span class="ds-beat-pick">${story.tags.map(tag => `<label class="ds-beat is-c-${esc(tag.colour)}"><input type="checkbox" name="beat" value="${esc(tag.key)}"${beats.includes(tag.key) ? ' checked' : ''}><span>${esc(tag.name)}</span></label>`).join('')}</span>`;
  const memoInput = (value = '') => `<input class="ds-memo-in" name="memo" maxlength="600" value="${esc(value)}" placeholder="${esc(tr('memoHint'))}">`;
  const stateChip = state => `<span class="ds-st is-${state}"><i></i>${esc(tr('state_' + state))}</span>`;
  function episodeMarkup(story, episode, index) {
    const key = 'ep:' + episode.id;
    if (s.editing === key) return `<form class="ds-blk ds-form" id="ds-ep-${episode.no}" data-ds-form="episode" data-index="${index}"><h4>${esc(tr('episode', { no: episode.no }))}</h4><div class="ds-grid2"><label>${esc(tr('epTitle'))}<input name="title" maxlength="120" value="${esc(episode.title)}"></label><label>${esc(tr('epLine'))}<input name="line" maxlength="400" value="${esc(episode.line)}"></label></div>
      <div class="ds-scene-edits">${episode.scenes.map((scene, i) => `<div class="ds-scene-edit" data-scene="${esc(scene.id)}"><span class="ds-no">${String(i + 1).padStart(2, '0')}</span><input name="title" maxlength="120" value="${esc(scene.title)}" placeholder="${esc(tr('sceneTitle'))}"><input name="line" maxlength="600" value="${esc(scene.line)}" placeholder="${esc(tr('sceneLine'))}">
        ${tagPick(story, scene.beats)}
        <select name="state">${STATES.map(state => `<option value="${state}"${scene.state === state ? ' selected' : ''}>${esc(tr('state_' + state))}</option>`).join('')}</select>
        <select name="canvas"><option value="">${esc(tr('noCanvas'))}</option>${s.boards.map(board => `<option value="${esc(board.id)}"${scene.canvasId === board.id ? ' selected' : ''}>${esc(board.name || board.id)}</option>`).join('')}</select>
        <button type="button" class="ds-x" data-ds="scene-drop" title="${esc(tr('remove'))}">${I.x}</button>${memoInput(scene.memo)}</div>`).join('')}</div>
      <div class="ds-form-end"><button type="button" class="ds-btn" data-ds="scene-add">${I.plus}<span>${esc(tr('sceneAdd'))}</span></button><button type="button" class="ds-btn is-bad-ghost" data-ds="episode-drop" data-index="${index}">${esc(tr('episodeDrop'))}</button><span class="ds-grow"></span><button type="button" class="ds-btn" data-ds="edit-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri"${s.busy ? ' disabled' : ''}>${esc(tr('save'))}</button></div></form>`;
    const done = episode.scenes.filter(scene => scene.state === 'done').length, state = !episode.scenes.length ? 'plan' : done === episode.scenes.length ? 'done' : episode.scenes.some(scene => scene.state !== 'plan') ? 'making' : 'plan';
    return `<section class="ds-blk" id="ds-ep-${episode.no}">${head(key, tr('episode', { no: episode.no }), `<span class="ds-note">${esc(tr('episodeMeta', { n: episode.scenes.length, done }))}</span>`)}<div class="ds-ep">
      <div class="ds-ep-h"><b>${esc(episode.title || tr('untitledEpisode'))}</b>${episode.line ? `<small>${esc(episode.line)}</small>` : ''}<span class="ds-grow"></span>${stateChip(state)}</div>
      ${episode.scenes.length ? episode.scenes.map((scene, i) => `<div class="ds-row${scene.state === 'making' ? ' is-cur' : ''}${s.scene === scene.id ? ' is-sel' : ''}" data-ds="scene-open" data-id="${esc(scene.id)}" role="button" tabindex="0"><span class="ds-no">${String(i + 1).padStart(2, '0')}</span><span class="ds-tt"><b>${esc(scene.title || tr('untitledScene'))}</b><span>${esc(scene.line)}</span>${scene.memo ? `<small class="ds-memo" title="${esc(tr('memo'))}">${I.edit}<em>${esc(scene.memo)}</em></small>` : ''}</span>
        <span class="ds-beats">${story.tags.filter(tag => scene.beats.includes(tag.key)).map(tagChip).join('')}</span>
        ${scene.canvasId ? `<button type="button" class="ds-open" data-ds="canvas" data-id="${esc(scene.canvasId)}" title="${esc(tr('openCanvas'))}">${I.board}</button>` : '<span class="ds-open-none"></span>'}${stateChip(scene.state)}</div>`).join('') : `<p class="ds-muted ds-pad">${esc(tr('scenesEmpty'))}</p>`}</div></section>`;
  }
  // --- the story's devices --------------------------------------------------------------------------------------------
  // What the story is made of, as many as it needs, of kinds it can add to. Where each is used is read from the scenes.
  const kindOf = (story, key) => story.kinds.find(kind => kind.key === key) || { key, name: key, colour: 'gray' };
  const kindChip = (kind, text = kind.name, attrs = '') => `<span class="ds-kind is-c-${esc(kind.colour)}"${attrs}><i></i>${esc(text)}</span>`;
  const swatches = (name, chosen) => `<span class="ds-swatches">${TAG_COLOURS.map(colour => `<label class="ds-sw is-c-${colour}" title="${esc(tr('colour_' + colour))}"><input type="radio" name="${name}" value="${colour}"${chosen === colour ? ' checked' : ''}><i></i></label>`).join('')}</span>`;
  const two = n => String(n).padStart(2, '0');
  const flat = story => story.episodes.flatMap(episode => episode.scenes.map((scene, i) => ({ episode, scene, i })));
  const stateName = device => tr(device.state === 'live' && device.kind === 'secret' ? 'dstate_hinting' : 'dstate_' + device.state);
  function usedIn(story, id) {
    const chips = [];
    for (const episode of story.episodes) {
      const using = episode.scenes.map((scene, i) => ({ scene, i, use: (scene.devices || []).find(row => row.id === id) })).filter(row => row.use); if (!using.length) continue;
      if (using.length > 1 && using.length === episode.scenes.length) chips.push({ label: tr('epAll', { no: episode.no }), scene: using[0].scene.id, reveal: using.some(row => row.use.use === 'reveal') });
      else for (const row of using) chips.push({ label: tr('epScene', { no: episode.no, n: row.i + 1 }), scene: row.scene.id, reveal: row.use.use === 'reveal' });
    }
    return chips;
  }
  const usedChips = chips => chips.map(row => `<button type="button" class="ds-sc${row.reveal ? ' is-reveal' : ''}" data-ds="scene-open" data-id="${esc(row.scene)}">${esc(row.label)}</button>`).join('');
  function deviceCard(story, device) {
    const kind = kindOf(story, device.kind), used = usedIn(story, device.id);
    const chips = usedChips(used) + (!used.length && device.planned ? `<span class="ds-sc">${esc(device.planned)}</span>` : '') + (device.kind === 'secret' ? `<span class="ds-sc is-reveal">${esc(tr('revealChip', { when: device.reveal || tr('undecided') }))}</span>` : '');
    return `<article class="ds-dev is-c-${esc(kind.colour)}" id="ds-dev-${esc(device.id)}"><div class="ds-dev-h">${kindChip(kind)}<span class="ds-dev-st is-${device.state}">${esc(stateName(device))}</span><button type="button" class="ds-edit" data-ds="edit" data-key="dev:${esc(device.id)}">${I.edit}<span>${esc(tr('edit'))}</span></button></div>
      <b class="ds-dev-t">${esc(device.title)}</b>${device.line ? `<p class="ds-dev-p">${esc(device.line)}</p>` : ''}${device.points.length ? `<ul class="ds-dev-ul">${device.points.map(point => `<li>${esc(point)}</li>`).join('')}</ul>` : ''}
      <div class="ds-used"><span class="ds-used-k">${esc(tr(used.length ? 'usedIn' : 'willUse'))}</span>${chips || `<span class="ds-note">${esc(tr('undecided'))}</span>`}</div></article>`;
  }
  // The kinds, to pick from, and a new one made on the spot.
  const kindPop = (story, box) => `<div class="ds-pop" data-pop-box="${box}" hidden><div class="ds-pop-h">${esc(tr('kind'))}</div>${story.kinds.map(kind => `<button type="button" class="ds-pop-row is-c-${esc(kind.colour)}" data-ds="kind-pick" data-key="${esc(kind.key)}"><i class="ds-dot"></i><span>${esc(kind.name)}</span><small>${story.devices.filter(device => device.kind === kind.key).length}</small></button>`).join('')}
    <div class="ds-pop-sep"></div><div class="ds-pop-h">${esc(tr('kindNew'))}</div><div class="ds-newkind"><input name="newKind" maxlength="20" placeholder="${esc(tr('kindName'))}" autocomplete="off"><div class="ds-sw-row">${swatches('newKindColour', 'green')}<button type="button" class="ds-btn is-pri" data-ds="kind-make">${esc(tr('make'))}</button></div></div></div>`;
  function deviceForm(story, device) {
    const id = device?.id || 'new', d = s.draft?.id === id ? s.draft : device || { kind: story.kinds.some(kind => kind.key === s.kindFilter) ? s.kindFilter : story.kinds[0]?.key, title: '', line: '', points: [], state: 'ready', planned: '', reveal: '' };
    const kind = kindOf(story, d.kind), used = device ? usedIn(story, device.id) : [];
    return `<form class="ds-dev ds-dev-form ds-form is-c-${esc(kind.colour)}" data-ds-form="device" data-id="${esc(id)}">
      <div class="ds-dev-top"><div class="ds-fl">${esc(tr('kind'))}<span class="ds-popwrap"><button type="button" class="ds-picker" data-ds="pop" data-pop="kind">${kindChip(kind)}<span class="ds-caret">▾</span></button>${kindPop(story, 'kind')}</span><input type="hidden" name="kind" value="${esc(d.kind)}"></div>
        <label>${esc(tr('devTitle'))}<input name="title" maxlength="120" value="${esc(d.title)}" required autocomplete="off"></label></div>
      <label>${esc(tr('devLine'))}<textarea name="line" rows="2" maxlength="600">${esc(d.line)}</textarea></label>
      <div class="ds-dev-mid"><label><span class="ds-lh">${esc(tr('devPoints'))}<small>${esc(tr('oneALine'))}</small></span><textarea name="points" rows="5">${esc(d.points.join('\n'))}</textarea></label>
        <div class="ds-dev-side"><div class="ds-fl">${esc(tr('devState'))}<span class="ds-seg">${DEVICE_STATES.map(state => `<label><input type="radio" name="state" value="${state}"${d.state === state ? ' checked' : ''}><span>${esc(tr('dstate_' + state))}</span></label>`).join('')}</span></div>
          <div class="ds-fl"><span class="ds-lh">${esc(tr(used.length ? 'usedIn' : 'willUse'))}<small>${esc(tr('autoFill'))}</small></span>${used.length ? `<span class="ds-used is-flat">${usedChips(used)}</span>` : `<input name="planned" maxlength="120" value="${esc(d.planned)}" placeholder="${esc(tr('plannedHint'))}" autocomplete="off">`}</div>
          <label class="ds-reveal"${d.kind === 'secret' ? '' : ' hidden'}>${esc(tr('reveal'))}<input name="reveal" maxlength="120" value="${esc(d.reveal)}" placeholder="${esc(tr('revealHint'))}" autocomplete="off"></label></div></div>
      <div class="ds-form-end">${device ? `<button type="button" class="ds-btn is-bad-ghost" data-ds="dev-drop" data-id="${esc(device.id)}">${esc(tr('devDrop'))}</button>` : ''}<span class="ds-grow"></span><button type="button" class="ds-btn" data-ds="edit-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri"${s.busy ? ' disabled' : ''}>${esc(tr('save'))}</button></div></form>`;
  }
  function readDevice(form) { const get = name => form.elements.namedItem(name), id = form.dataset.id, was = s.story.devices.find(device => device.id === id);
    return { id, kind: get('kind').value, title: get('title').value.trim(), line: get('line').value.trim(), points: lines(get('points').value), state: form.querySelector('[name="state"]:checked')?.value || 'ready', planned: get('planned') ? get('planned').value.trim() : was?.planned || '', reveal: get('reveal').value.trim() }; }
  function devicesMarkup(story) {
    const only = story.kinds.some(kind => kind.key === s.kindFilter) ? s.kindFilter : '', list = story.devices.filter(device => !only || device.kind === only);
    const filters = `<div class="ds-filters"><button type="button" class="ds-f${only ? '' : ' is-on'}" data-ds="kind-filter" data-key="">${esc(tr('all'))}<small>${story.devices.length}</small></button>${story.kinds.map(kind => `<button type="button" class="ds-f is-c-${esc(kind.colour)}${only === kind.key ? ' is-on' : ''}" data-ds="kind-filter" data-key="${esc(kind.key)}"><i class="ds-dot"></i>${esc(kind.name)}<small>${story.devices.filter(device => device.kind === kind.key).length}</small></button>`).join('')}
      <span class="ds-popwrap"><button type="button" class="ds-f is-add" data-ds="pop" data-pop="kind-new">${I.plus}${esc(tr('kindMake'))}</button><div class="ds-pop" data-pop-box="kind-new" hidden><form class="ds-newkind" data-ds-form="kind"><div class="ds-pop-h">${esc(tr('kindNew'))}</div><input name="name" maxlength="20" placeholder="${esc(tr('kindName'))}" required autocomplete="off"><div class="ds-sw-row">${swatches('colour', 'green')}<button class="ds-btn is-pri">${esc(tr('make'))}</button></div></form></div></span></div>`;
    const cards = list.map(device => s.editing === 'dev:' + device.id ? deviceForm(story, device) : deviceCard(story, device)).join('')
      + (s.editing === 'dev:new' ? deviceForm(story, null) : `<button type="button" class="ds-dev is-new" data-ds="edit" data-key="dev:new">${I.plus}<span>${esc(tr('deviceAdd'))}</span></button>`);
    return `<section class="ds-blk" id="ds-devices"><h4>${esc(tr('devices'))}<span class="ds-note">${esc(tr('devicesNote'))}</span><button type="button" class="ds-edit is-acc" data-ds="edit" data-key="dev:new">${I.plus}<span>${esc(tr('deviceAdd'))}</span></button></h4>${filters}<div class="ds-devs">${cards}</div></section>`;
  }

  // --- a scene, opened beside the bible --------------------------------------------------------------------------------
  // What it takes on (what the scene before it left, or, for the first, written here), its situation, its flow of cuts, who
  // is where in what, its lines, its memo, what it leaves for the next one, and the devices it uses.
  function sceneAt(story, id) { const all = flat(story), at = all.findIndex(row => row.scene.id === id); return at < 0 ? null : { ...all[at], prev: all[at - 1] || null, next: all[at + 1] || null }; }
  const sceneName = (row, here) => `${row.episode !== here ? tr('episodeShort', { no: row.episode.no }) + ' ' : ''}${two(row.i + 1)} ${row.scene.title || tr('untitledScene')}`;
  const kvs = (rows, kind) => `<div class="ds-kvs">${rows.map(row => `<div class="ds-kv${kind}"><span>${esc(row.k)}</span><em>${esc(row.v)}</em></div>`).join('')}</div>`;
  const pairText = rows => rows.map(row => row.k ? `${row.k}: ${row.v}` : row.v).join('\n');
  const parsePairs = text => lines(text).map(row => { const at = row.indexOf(':'); return at > 0 && at <= 30 ? { k: row.slice(0, at).trim(), v: row.slice(at + 1).trim() } : { k: '', v: row }; });
  const emptyLine = () => `<p class="ds-muted ds-small">${esc(tr('empty'))}</p>`;
  const secHead = (key, label, note = '', edit = true) => `<div class="ds-sec-h">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}${edit ? `<button type="button" class="ds-edit" data-ds="edit" data-key="sc:${key}">${I.edit}<span>${esc(tr('edit'))}</span></button>` : ''}</div>`;
  const secForm = (key, label, body, note = '') => `<form class="ds-sec ds-form is-editing" data-ds-form="scene" data-part="${key}"><div class="ds-sec-h">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</div>${body}${formEnd()}</form>`;
  const pairsSec = (key, label, rows, kind, note = '') => s.editing === 'sc:' + key ? secForm(key, label, `<textarea name="pairs" rows="5" placeholder="${esc(tr('pairsHint'))}">${esc(pairText(rows))}</textarea>`, tr('pairsNote'))
    : `<section class="ds-sec">${secHead(key, label, note)}${rows.length ? kvs(rows, kind) : emptyLine()}</section>`;
  const flowRow = (story, cut = { text: '', tag: '', secs: 0 }, n = 1, direction = false) => `<div class="ds-fe${direction ? ' is-cut' : ''}" data-ds-changed="${esc(cut.changed || '')}" data-ds-flow="${esc((cut.flow || []).join(','))}"><span class="ds-grip" title="${esc(tr('flowDrag'))}">⋮⋮</span><span class="ds-num">${n}</span><input name="text" maxlength="300" value="${esc(cut.text)}" placeholder="${esc(tr('cutHint'))}" autocomplete="off"><select name="tag"><option value="">${esc(tr('noTag'))}</option>${story.tags.map(tag => `<option value="${esc(tag.key)}"${cut.tag === tag.key ? ' selected' : ''}>${esc(tag.name)}</option>`).join('')}</select><span class="ds-secs"><input name="secs" type="number" min="0" max="600" value="${cut.secs || ''}" placeholder="0"><small>${esc(tr('secs'))}</small></span><button type="button" class="ds-x" data-ds="row-drop" title="${esc(tr('remove'))}">${I.x}</button>${direction ? `<input class="ds-fe-sub" name="beat" maxlength="200" value="${esc(cut.beat || '')}" placeholder="${esc(tr('cutBeatHint'))}" autocomplete="off"><input class="ds-fe-sub" name="intent" maxlength="200" value="${esc(cut.intent || '')}" placeholder="${esc(tr('cutIntentHint'))}" autocomplete="off"><input class="ds-fe-sub" name="shot" maxlength="300" value="${esc(cut.shot || '')}" placeholder="${esc(tr('cutShotHint'))}" autocomplete="off">` : ''}</div>`;
  const lineRow = (story, row = { who: '', text: '', tone: '' }) => `<div class="ds-le"><select name="who"><option value="">${esc(tr('who'))}</option>${story.cast.map(c => `<option value="${esc(c.characterId)}"${row.who === c.characterId ? ' selected' : ''}>${esc(person(c.characterId)?.name || '?')}</option>`).join('')}</select><input name="text" maxlength="300" value="${esc(row.text)}" placeholder="${esc(tr('lineText'))}" autocomplete="off"><input name="tone" maxlength="80" value="${esc(row.tone)}" placeholder="${esc(tr('lineTone'))}" autocomplete="off"><button type="button" class="ds-x" data-ds="row-drop" title="${esc(tr('remove'))}">${I.x}</button></div>`;
  // The scene's direction: written after its story (a pass of the AI of its own), the cuts the canvas makes.
  function cutsSec(story, scene) {
    const cuts = scene.cuts || [], total = cuts.reduce((sum, cut) => sum + cut.secs, 0);
    if (s.editing === 'sc:cuts') return secForm('cuts', tr('cuts'), `<div class="ds-fes" data-ds-rows>${(cuts.length ? cuts : [undefined]).map((cut, i) => flowRow(story, cut, i + 1, true)).join('')}</div><button type="button" class="ds-addrow" data-ds="row-add" data-kind="cut">${I.plus}<span>${esc(tr('cutAdd'))}</span></button>`, tr('flowDrag'));
    const direct = `<button type="button" class="ds-edit is-acc" data-ds="direct"${!scene.flow.length || thinking(story) ? ' disabled' : ''} title="${esc(tr(scene.flow.length ? 'directHint' : 'directNeedsFlow'))}">${I.ai}<span>${esc(tr(cuts.length ? 'directAgain' : 'directAi'))}</span></button>`;
    return `<section class="ds-sec"><div class="ds-sec-h">${esc(tr('cuts'))}${cuts.length ? `<small>${esc(tr('cutsNote', { n: cuts.length, t: mmss(total) }))}</small>` : ''}<span class="ds-push">${direct}${cuts.length ? `<button type="button" class="ds-edit" data-ds="edit" data-key="sc:cuts">${I.edit}<span>${esc(tr('edit'))}</span></button>` : ''}</span></div>
      ${cuts.length ? `<div class="ds-flow">${cuts.map((cut, i) => `<div class="ds-cut"><span class="ds-num">${i + 1}</span><span class="ds-cut-t">${esc(cut.text)}${cut.flow?.length ? ` <small class="ds-cut-f">${esc(tr('cutFlow', { n: cut.flow.join(', ') }))}</small>` : ''}${cut.beat ? `<small class="ds-cut-x"><b>${esc(tr('cutBeat'))}</b> ${esc(cut.beat)}</small>` : ''}${cut.intent ? `<small class="ds-cut-x"><b>${esc(tr('cutIntent'))}</b> ${esc(cut.intent)}</small>` : ''}${cut.shot ? `<small class="ds-cut-x"><b>${esc(tr('cutShot'))}</b> ${esc(cut.shot)}</small>` : ''}${cut.camera ? `<small class="ds-cut-x${cut.camera.stage ? '' : ' is-new'}"><b>${esc(tr('cutCamera'))}</b> ${esc([cut.camera.move && cut.camera.move !== 'fixed' ? tr('move_' + cut.camera.move) : '', cut.camera.where, cut.camera.stage || tr('cutCameraNew')].filter(Boolean).join(' · '))}</small>` : ''}${cut.changed ? `<small class="ds-cut-x is-changed"><b>${esc(tr('cutChanged'))}</b> ${esc(cut.changed)}</small>` : ''}</span><span></span><span class="ds-cut-s">${cut.secs ? mmss(cut.secs) : ''}</span></div>`).join('')}</div>`
        : `<p class="ds-muted ds-small">${esc(tr(scene.flow.length ? 'cutsEmpty' : 'directNeedsFlow'))}</p>`}</section>`;
  }
  function flowSec(story, scene) {
    const total = scene.flow.reduce((sum, cut) => sum + cut.secs, 0);
    if (s.editing === 'sc:flow') return secForm('flow', tr('flow'), `<div class="ds-fes" data-ds-rows>${(scene.flow.length ? scene.flow : [undefined]).map((cut, i) => flowRow(story, cut, i + 1)).join('')}</div><button type="button" class="ds-addrow" data-ds="row-add" data-kind="flow">${I.plus}<span>${esc(tr('cutAdd'))}</span></button>`, tr('flowDrag'));
    const counts = story.tags.map(tag => [tag, scene.flow.filter(cut => cut.tag === tag.key).length]).filter(([, n]) => n);
    return `<section class="ds-sec">${secHead('flow', tr('flow'), scene.flow.length ? tr('flowNote', { t: mmss(total) }) : '')}${scene.flow.length ? `<div class="ds-flow">${scene.flow.map((cut, i) => { const tag = story.tags.find(row => row.key === cut.tag);
      return `<div class="ds-cut"><span class="ds-num">${i + 1}</span><span class="ds-cut-t">${esc(cut.text)}${cut.beat ? `<small class="ds-cut-x"><b>${esc(tr('cutBeat'))}</b> ${esc(cut.beat)}</small>` : ''}${cut.intent ? `<small class="ds-cut-x"><b>${esc(tr('cutIntent'))}</b> ${esc(cut.intent)}</small>` : ''}${cut.shot ? `<small class="ds-cut-x"><b>${esc(tr('cutShot'))}</b> ${esc(cut.shot)}</small>` : ''}${cut.changed ? `<small class="ds-cut-x is-changed"><b>${esc(tr('cutChanged'))}</b> ${esc(cut.changed)}</small>` : ''}</span>${tag ? tagChip(tag) : '<span></span>'}<span class="ds-cut-s">${cut.secs ? mmss(cut.secs) : ''}</span></div>`; }).join('')}</div>
      <div class="ds-flow-sum">${esc(tr('flowSum', { t: mmss(total) }))}${counts.map(([tag, n]) => ` · ${esc(tag.name)} ${n}`).join('')} · ${esc(tr('cuts', { n: scene.flow.length }))}</div>` : emptyLine()}</section>`;
  }
  function linesSec(story, scene) {
    if (s.editing === 'sc:lines') return secForm('lines', tr('lines'), `<div class="ds-les" data-ds-rows>${(scene.lines.length ? scene.lines : [undefined]).map(row => lineRow(story, row)).join('')}</div><button type="button" class="ds-addrow" data-ds="row-add" data-kind="lines">${I.plus}<span>${esc(tr('lineAdd'))}</span></button>`);
    return `<section class="ds-sec">${secHead('lines', tr('lines'))}${scene.lines.length ? `<div class="ds-lns">${scene.lines.map(row => { const at = story.cast.findIndex(c => c.characterId === row.who);
      return `<div class="ds-ln"><span class="ds-who is-p${at < 0 ? 'x' : at % 4}">${esc(person(row.who)?.name || '')}</span><span>${esc(row.text)}</span><span class="ds-tone">${esc(row.tone)}</span></div>`; }).join('')}</div>` : emptyLine()}</section>`;
  }
  function sceneDevicesSec(story, scene) {
    const chosen = scene.devices || [];
    const chips = chosen.map(row => { const device = story.devices.find(item => item.id === row.id); if (!device) return '';
      return `<button type="button" class="ds-kind is-c-${esc(kindOf(story, device.kind).colour)}" data-ds="dev-goto" data-id="${esc(device.id)}"><i></i>${esc(device.title + (row.use !== 'use' ? ' · ' + tr('use_' + row.use) : ''))}</button>`; }).join('');
    const groups = story.kinds.map(kind => { const list = story.devices.filter(device => device.kind === kind.key); if (!list.length) return '';
      return `<div class="ds-pop-h">${esc(kind.name)}</div>` + list.map(device => { const on = chosen.find(row => row.id === device.id);
        return `<div class="ds-dv${on ? ' is-on' : ''}"><button type="button" class="ds-dv-pick" data-ds="scene-dev" data-id="${esc(device.id)}"><span class="ds-cb">${on ? '✓' : ''}</span><span>${esc(device.title)}</span></button>${on && device.kind === 'secret' ? `<span class="ds-mini">${['hint', 'reveal'].map(use => `<button type="button" class="${on.use === use ? 'is-on' : ''}" data-ds="scene-dev-use" data-id="${esc(device.id)}" data-use="${use}">${esc(tr('use_' + use))}</button>`).join('')}</span>` : `<small>${esc(stateName(device))}</small>`}</div>`; }).join(''); }).join('');
    return `<section class="ds-sec"><div class="ds-sec-h">${esc(tr('sceneDevices'))}<span class="ds-popwrap ds-push"><button type="button" class="ds-edit is-acc" data-ds="pop" data-pop="scene-dev">${I.plus}<span>${esc(tr('pick'))}</span></button><div class="ds-pop is-wide is-right" data-pop-box="scene-dev" hidden>${groups || `<p class="ds-muted ds-small ds-pad">${esc(tr('devicesEmpty'))}</p>`}
      <div class="ds-pop-sep"></div><form class="ds-newdev" data-ds-form="newdev"><input name="title" maxlength="120" placeholder="${esc(tr('newDeviceHint'))}" required autocomplete="off"><button class="ds-btn">${I.plus}<span>${esc(tr('newDevice'))}</span></button></form></div></span></div><div class="ds-kinds">${chips || emptyLine()}</div></section>`;
  }
  function whereSec(scene) { const sets = s.sets || new Map(), stages = s.story?.stages || [], place = scene.place || null, stage = place?.stageId && stages.find(row => row.id === place.stageId), cams = id => sets.get(id)?.cameras || [];
    if (s.editing === 'sc:where') return secForm('where', tr('where'), `<select name="place-stage" class="ds-where-set"><option value="">${esc(tr('whereNone'))}</option>${stages.map(row => `<option value="${esc(row.id)}"${place?.stageId === row.id ? ' selected' : ''}>${esc(row.name)}</option>`).join('')}<option value="__once"${place?.once ? ' selected' : ''}>${esc(tr('whereOnce'))}</option></select>
      ${stages.map(row => `<div class="ds-where-spots" data-set-spots="${esc(row.id)}"${place?.stageId === row.id ? '' : ' hidden'}>${cams(row.setId).map(c => `<label class="ds-where-spot"><input type="checkbox" name="place-spot" value="${esc(c.id)}"${place?.stageId === row.id && (place.cameras || []).includes(c.id) ? ' checked' : ''}><span class="ds-where-pic">${c.url ? `<img src="${esc(c.url)}" alt="" loading="lazy">` : ''}</span><span>${esc(c.name || '')}</span></label>`).join('') || `<p class="ds-muted ds-small">${esc(tr('stageMissing'))}</p>`}</div>`).join('')}
      <div class="ds-where-spots" data-set-spots="__once"${place?.once ? '' : ' hidden'}><input name="place-once" maxlength="300" value="${esc(place?.once || '')}" placeholder="${esc(tr('whereOnceHint'))}"></div>`, stages.length ? tr('whereHint') : tr('whereNoStages'));
    if (place?.once) return `<section class="ds-sec" data-ds-where>${secHead('where', tr('where'), tr('whereOnce'))}<p class="ds-small">${esc(place.once)}</p></section>`;
    const spots = stage ? cams(stage.setId).filter(c => (place.cameras || []).includes(c.id)) : [];
    return `<section class="ds-sec" data-ds-where>${secHead('where', tr('where'), stage ? stage.name : '')}${stage ? (spots.length ? `<div class="ds-where-list">${spots.map(c => `<figure class="ds-where-spot is-view"><span class="ds-where-pic">${c.url ? `<img src="${esc(c.url)}" alt="" loading="lazy">` : ''}</span><figcaption>${esc(c.name || '')}</figcaption></figure>`).join('')}</div>` : `<p class="ds-muted ds-small">${esc(tr('whereNoSpots'))}</p>`) : emptyLine()}</section>`; }
  function panelMarkup(story) {
    const at = sceneAt(story, s.scene), { scene, prev, next } = at;
    const carry = prev ? `<section class="ds-sec">${secHead('carry', tr('carryIn'), tr('carryFrom', { name: sceneName(prev, at.episode) }), false)}${prev.scene.carryOut.length ? kvs(prev.scene.carryOut, ' is-in') : `<p class="ds-muted ds-small">${esc(tr('carryNone'))}</p>`}</section>`
      : pairsSec('carry', tr('carryIn'), scene.carryIn, ' is-in', tr('carryStart'));
    const situation = s.editing === 'sc:situation' ? secForm('situation', tr('situation'), `<textarea name="situation" rows="4" maxlength="1200" placeholder="${esc(tr('situationHint'))}">${esc(scene.situation)}</textarea>`)
      : `<section class="ds-sec">${secHead('situation', tr('situation'))}${scene.situation ? `<p class="ds-sit">${esc(scene.situation)}</p>` : emptyLine()}</section>`;
    const memo = s.editing === 'sc:memo' ? secForm('memo', tr('memo'), `<textarea name="memo" rows="2" maxlength="600" placeholder="${esc(tr('memoHint'))}">${esc(scene.memo)}</textarea>`)
      : `<section class="ds-sec">${secHead('memo', tr('memo'))}${scene.memo ? `<div class="ds-memo-box">${I.edit}<span>${esc(scene.memo)}</span></div>` : emptyLine()}</section>`;
    return `<aside class="ds-sp" data-ds-panel><div class="ds-sp-h"><span class="ds-no">${esc(tr('episodeShort', { no: at.episode.no }))} · ${two(at.i + 1)}</span><b>${esc(scene.title || tr('untitledScene'))}</b>${stateChip(scene.state)}<span class="ds-grow"></span>
      <button type="button" class="ds-btn ds-nav" data-ds="scene-open" data-id="${esc(prev?.scene.id || '')}"${prev ? '' : ' disabled'} title="${esc(tr('prevScene'))}">${I.back}</button><button type="button" class="ds-btn ds-nav" data-ds="scene-open" data-id="${esc(next?.scene.id || '')}"${next ? '' : ' disabled'} title="${esc(tr('nextScene'))}">${I.next}</button><button type="button" class="ds-btn ds-nav" data-ds="scene-close" title="${esc(tr('close'))}">${I.x}</button></div>
      <div class="ds-sp-b"><div data-ds-sprops>${sceneProposals(story, scene)}</div>${prodSec(scene)}${carry}${situation}${whereSec(scene)}${flowSec(story, scene)}${cutsSec(story, scene)}${pairsSec('setup', tr('setup'), scene.setup, '')}${linesSec(story, scene)}${memo}${pairsSec('out', tr('carryOut'), scene.carryOut, ' is-out', next ? tr('carryOutTo', { name: sceneName(next, at.episode) }) : '')}${sceneDevicesSec(story, scene)}</div>
      <div class="ds-sp-f"><span class="ds-popwrap"><button type="button" class="ds-btn is-ai" data-ds="pop" data-pop="ask-scene"${thinking(story) ? ' disabled' : ''}>${I.ai}<span>${esc(tr('fillAi'))}</span></button>${askBox('scene')}</span><span class="ds-grow"></span>${scene.canvasId ? `<button type="button" class="ds-btn" data-ds="canvas" data-id="${esc(scene.canvasId)}">${I.board}<span>${esc(tr('openCanvas'))}</span></button>` : ''}
        ${prodBusy(scene) ? '' : `<span class="ds-popwrap"><button type="button" class="ds-btn is-pri" data-ds="pop" data-pop="make"${(scene.cuts || []).length ? '' : ` disabled title="${esc(tr('makeNeedsCuts'))}"`}>${I.board}<span>${esc(tr(s.prods.get(scene.id) ? 'prodNew' : 'makeScene'))}</span></button>${makeBox()}</span>`}</div></aside>`;
  }
  // --- scene production (backend/scene-production.mjs): the scene made by code from its approved direction --------------
  const PROD_ACTIVE = ['planning', 'outfits-making', 'making'];
  const prodBusy = scene => { const row = s.prods.get(scene.id); return Boolean(row && (row.running || PROD_ACTIVE.includes(row.state) || ['outfits', 'stopped', 'blocked'].includes(row.state))); };
  const prodChip = state => `<span class="ds-st is-${state === 'done' ? 'done' : PROD_ACTIVE.includes(state) ? 'making' : ['failed', 'blocked'].includes(state) ? 'bad' : 'wait'}"><i></i>${esc(tr('prod_' + state))}</span>`;
  const imageOf = id => id ? '/api/gallery/images/' + encodeURIComponent(id) + '/file' : '';
  function prodSec(scene) {
    const row = s.prods.get(scene.id); if (!row) return '<div data-ds-prod></div>';
    const outfits = s.prodOutfits?.id === row.id ? s.prodOutfits.items : null;
    const problems = row.state === 'blocked' && (row.problems || []).length ? `<ul class="ds-prod-problems">${row.problems.slice(0, 12).map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '';
    const replan = ['blocked', 'failed', 'stopped', 'outfits'].includes(row.state) && !row.running ? `<span class="ds-popwrap"><button type="button" class="ds-btn" data-ds="pop">${I.ai}<span>${esc(tr('prodReplan'))}</span></button><div class="ds-pop is-ask" hidden><form class="ds-ask" data-ds-form="prod-replan" data-id="${esc(row.id)}"><div class="ds-pop-h">${esc(tr('prodReplan'))}</div><textarea name="note" rows="3" maxlength="1500" placeholder="${esc(tr('prodReplanHint'))}"></textarea><div class="ds-ask-end"><span></span><button class="ds-btn is-pri">${esc(tr('prodReplanGo'))}</button></div></form></div></span>` : '';
    const dress = row.state === 'outfits' || outfits?.length && row.state !== 'planning' ? `<div class="ds-prod-sub">${esc(tr('prodOutfits'))}${row.state === 'outfits' ? `<small>${esc(tr('prodOutfitsNote'))}</small>` : ''}</div>
      <div class="ds-prod-outfits">${(outfits || []).map(o => `<figure class="ds-prod-outfit">${o.assetId ? `<img src="${esc(imageOf(o.assetId))}" alt="" loading="lazy">` : '<span class="ds-prod-noimg"></span>'}<figcaption><b>${esc(o.name)}</b><span>${esc(o.outfit || '')}${o.isNew ? ` · ${esc(tr('prodNewOutfit'))}` : ''}</span>${o.wear ? `<small>${esc(o.wear)}</small>` : ''}</figcaption></figure>`).join('') || `<p class="ds-muted ds-small">${esc(tr('loading'))}</p>`}</div>
      ${row.state === 'outfits' ? `<div class="ds-prod-act"><button type="button" class="ds-btn is-pri" data-ds="prod-approve" data-id="${esc(row.id)}"${outfits?.every(o => o.assetId) ? '' : ' disabled'}>${esc(tr('prodApprove'))}</button>${replan}</div>` : ''}` : '';
    // A cut made but failing its check is not called done: it shows as having a problem (its problems on hover).
    const cutShown = c => c.status === 'done' && c.check && c.check.ok === false ? 'flawed' : c.status;
    const cuts = (row.cuts || []).length ? `<div class="ds-prod-sub">${esc(tr('prodCuts'))}<small>${esc(tr('prodCutsNote', { n: row.cuts.length, s: Math.round(row.cuts.reduce((sum, c) => sum + (c.spec?.seconds || 0), 0)) }))}</small></div><ol class="ds-prod-cuts">${row.cuts.map(c => `<li class="is-${esc(cutShown(c))}"><span class="ds-prod-no">C${c.no}</span><span class="ds-prod-t"><b>${esc(c.title)}</b><small>${esc(tr('prodCutLine', { s: c.spec?.seconds || 0, n: (c.lines || []).length }))}${c.startPicture ? ' · ' + esc(tr('prodInsert')) : ''}</small>${c.error ? `<small class="is-bad">${esc(c.error)}</small>` : ''}</span>
        <span class="ds-prod-cst"${cutShown(c) === 'flawed' && c.check?.problems?.length ? ` title="${esc(c.check.problems.join(' / '))}"` : ''}>${esc(tr('cut_' + cutShown(c)))}</span>${!row.running && !PROD_ACTIVE.includes(row.state) && ['done', 'failed'].includes(c.status) && row.outfitsApproved ? `<span class="ds-popwrap"><button type="button" class="ds-edit" data-ds="pop" title="${esc(tr('prodRedo'))}">${I.edit}</button><div class="ds-pop is-ask is-right" hidden><form class="ds-ask" data-ds-form="prod-redo" data-id="${esc(row.id)}" data-no="${c.no}"><div class="ds-pop-h">C${c.no} · ${esc(tr('prodRedo'))}</div><textarea name="note" rows="3" maxlength="1500" placeholder="${esc(tr('prodRedoHint'))}"></textarea><div class="ds-ask-end"><span></span><button class="ds-btn is-pri">${esc(tr('prodRedoGo'))}</button></div></form></div></span>` : ''}</li>`).join('')}</ol>` : '';
    const buttons = [row.state === 'making' ? `<button type="button" class="ds-btn" data-ds="prod-stop" data-id="${esc(row.id)}">${esc(tr('prodStop'))}</button>` : '',
      row.state === 'stopped' && !row.running ? `<button type="button" class="ds-btn is-pri" data-ds="prod-go" data-id="${esc(row.id)}">${esc(tr('prodGo'))}</button>` : '',
      row.boardId ? `<button type="button" class="ds-btn" data-ds="canvas" data-id="${esc(row.boardId)}">${I.board}<span>${esc(tr('prodCanvas'))}</span></button>` : '', row.state !== 'outfits' ? replan : ''].filter(Boolean).join('');
    return `<section class="ds-sec ds-prod" data-ds-prod><div class="ds-sec-h">${esc(tr('prodTitle'))}${prodChip(row.state)}${row.step ? `<small>${esc(row.step)}</small>` : ''}</div>
      ${row.error ? `<p class="ds-prod-err">${esc(row.error)}</p>` : ''}${problems}${dress}${cuts}${buttons ? `<div class="ds-prod-act">${buttons}</div>` : ''}</section>`;
  }
  let prodTimer = null;
  async function loadProd(sceneId = s.scene) {
    clearTimeout(prodTimer); if (!sceneId || !host) return;
    try { const data = await request('/api/canvas/productions?sceneId=' + encodeURIComponent(sceneId)); s.prods.set(sceneId, data.items?.[0] || null); } catch { /* shown again on the next round */ }
    const row = s.prods.get(sceneId);
    if (row && (row.state === 'outfits' || row.outfitsApproved || (row.newOutfits || []).length) && !(s.prodOutfits?.id === row.id && s.prodOutfits.state === row.state && s.prodOutfits.items.every(o => o.assetId)))
      try { s.prodOutfits = { id: row.id, state: row.state, items: (await request('/api/canvas/productions/' + encodeURIComponent(row.id) + '/outfits')).outfits || [] }; } catch { /* again next round */ }
    if (s.scene !== sceneId || !host) return;
    const box = host.querySelector('[data-ds-prod]'), open = box?.querySelector('.ds-pop:not([hidden])') || box?.contains(globalThis.document.activeElement);
    if (box && !open) { const scene = sceneAt(s.story, sceneId).scene, hasMake = host.querySelector('[data-pop="make"]') !== null; box.outerHTML = prodSec(scene); if (hasMake === prodBusy(scene)) paintFoot(); }
    prodTimer = setTimeout(() => void loadProd(sceneId), row && (row.running || PROD_ACTIVE.includes(row.state)) ? 4000 : 20000);
  }
  function paintFoot() { const at = s.scene && sceneAt(s.story, s.scene), foot = host?.querySelector('.ds-sp-f'); if (!at || !foot || foot.querySelector('.ds-pop:not([hidden])')) return; const html = panelMarkup(s.story), box = globalThis.document.createElement('div'); box.innerHTML = html; const next = box.querySelector('.ds-sp-f'); if (next) foot.replaceWith(next); }
  function saveScene(id, patch) { const episodes = structuredClone(s.story.episodes); for (const episode of episodes) for (const scene of episode.scenes) if (scene.id === id) Object.assign(scene, patch); return save({ episodes }); }
  const renumber = wrap => wrap?.querySelectorAll('.ds-num').forEach((cell, i) => { cell.textContent = i + 1; });
  // --- the AI ---------------------------------------------------------------------------------------------------------
  // Asked from the top (the story) or a scene's panel (that scene); it answers with proposals, one a part, applied here.
  const AI_NAMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', grok: 'Grok' };
  const thinking = story => (story.asks || []).some(row => row.status === 'thinking');
  const aiPick = () => { let kept = {}; try { kept = JSON.parse(globalThis.localStorage?.getItem('awiw.stories.ai') || '{}') || {}; } catch {}
    const providers = s.ai.providers || [], provider = providers.find(row => row.id === kept.provider) || providers.find(row => row.id === 'claude') || providers[0];
    const model = provider && (provider.models.find(row => row.id === kept.model) || provider.models.find(row => row.id === 'opus') || provider.models.find(row => row.id === s.ai.defaults.models?.[provider.id]) || provider.models.find(row => row.isDefault) || provider.models[0]);
    const depth = model && (model.efforts.find(row => row === kept.reasoning) || model.efforts.find(row => row === s.ai.defaults.reasoning?.[provider.id]) || model.defaultEffort || model.efforts.find(row => row === 'medium') || model.efforts[0] || '');
    return { provider, model, depth }; };
  async function loadAis() { if (s.ai.providers) return;
    try { const data = await request('/api/synavique/config'); s.ai.defaults = data.defaults || {};
      s.ai.providers = (data.providers || []).filter(row => row && AI_NAMES[row.id] && row.status === 'ready' && Array.isArray(row.models)).map(row => ({ id: row.id, models: row.models.filter(model => model && typeof model.id === 'string')
        .map(model => ({ id: model.id, name: model.name || model.id, isDefault: model.isDefault === true, defaultEffort: model.defaultReasoningEffort || '', efforts: (model.reasoningEfforts || []).map(item => item?.id).filter(Boolean) })) })).filter(row => row.models.length);
    } catch { s.ai.providers = []; } }
  function askBox(scope) {
    const pick = aiPick(), option = (value, label, on) => `<option value="${esc(value)}"${value === on ? ' selected' : ''}>${esc(label)}</option>`;
    const choose = !s.ai.providers ? `<p class="ds-muted ds-small">${esc(tr('aiLooking'))}</p>` : !pick.provider ? `<p class="ds-muted ds-small">${esc(tr('noAi'))}</p>`
      : `<div class="ds-ai-pick"><select name="provider" data-ds-ai="provider">${s.ai.providers.map(row => option(row.id, AI_NAMES[row.id] + (row.id === 'claude' ? ' · ' + tr('aiRecommended') : ''), pick.provider.id)).join('')}</select><select name="model" data-ds-ai="model">${pick.provider.models.map(row => option(row.id, row.name, pick.model?.id)).join('')}</select>${pick.model?.efforts.length ? `<select name="reasoning" data-ds-ai="reasoning">${pick.model.efforts.map(row => option(row, row, pick.depth)).join('')}</select>` : ''}</div>`;
    return `<div class="ds-pop is-ask${scope === 'story' ? ' is-right' : ' is-up'}" data-pop-box="ask-${scope}" hidden><form class="ds-ask" data-ds-form="ask" data-scope="${scope}"><div class="ds-pop-h">${esc(tr(scope === 'scene' ? 'fillAi' : 'askAi'))}</div>
      <textarea name="text" rows="4" maxlength="2000" placeholder="${esc(tr(scope === 'scene' ? 'askHintScene' : s.story?.episodes.length || s.story?.logline ? 'askHint' : 'askHintNew'))}"></textarea>${choose}
      <div class="ds-ask-end"><small>${esc(tr('askNote'))}</small><button class="ds-btn is-pri"${pick.provider ? '' : ' disabled'}>${I.ai}<span>${esc(tr('send'))}</span></button></div></form></div>`;
  }
  // Making the scene on a canvas of its own: the drama preset is started there with the scene's bible, by the AI chosen here.
  function makeBox() {
    const pick = aiPick(), option = (value, label, on) => `<option value="${esc(value)}"${value === on ? ' selected' : ''}>${esc(label)}</option>`;
    const choose = !s.ai.providers ? `<p class="ds-muted ds-small">${esc(tr('aiLooking'))}</p>` : !pick.provider ? `<p class="ds-muted ds-small">${esc(tr('noAi'))}</p>`
      : `<div class="ds-ai-pick"><select name="provider" data-ds-ai="provider">${s.ai.providers.map(row => option(row.id, AI_NAMES[row.id] + (row.id === 'claude' ? ' · ' + tr('aiRecommended') : ''), pick.provider.id)).join('')}</select><select name="model" data-ds-ai="model">${pick.provider.models.map(row => option(row.id, row.name, pick.model?.id)).join('')}</select>${pick.model?.efforts.length ? `<select name="reasoning" data-ds-ai="reasoning">${pick.model.efforts.map(row => option(row, row, pick.depth)).join('')}</select>` : ''}</div>`;
    return `<div class="ds-pop is-ask is-up is-right" data-pop-box="make" hidden><form class="ds-ask" data-ds-form="make"><div class="ds-pop-h">${esc(tr('makeScene'))}</div><p class="ds-muted ds-small">${esc(tr('makeNote'))}</p>
      <textarea name="text" rows="2" maxlength="1500" placeholder="${esc(tr('makeHint'))}"></textarea>${choose}<div class="ds-ask-end"><small>${esc(tr('makeCost'))}</small><button class="ds-btn is-pri"${pick.provider && !s.busy ? '' : ' disabled'}>${I.board}<span>${esc(tr('makeGo'))}</span></button></div></form></div>`;
  }
  const people = () => [...s.people.values()].filter(row => row.name).map(row => ({ id: row.id, name: row.name, age: row.age, height: row.height, voice: row.voice }));
  const stagePlaces = () => [...(s.sets || new Map()).values()].map(row => ({ setId: row.id, name: row.name, cameras: row.cameras.map(camera => camera.name) }));
  async function sendAsk(storyId, scope, text) {
    const pick = aiPick(); if (!pick.provider) return report(new Error(tr('noAi')));
    const body = { scope, text, people: people(), places: stagePlaces(), ai: { provider: pick.provider.id, model: pick.model?.id || '', reasoning: pick.depth || '' }, ...(scope !== 'story' ? { sceneId: s.scene } : {}) };
    try { const story = await request(`/api/canvas/stories/${encodeURIComponent(storyId)}/ask`, body); if (s.story?.id === storyId) { s.story = story; paint(); } watch(); } catch (error) { report(error); }
  }
  // The open story is read again every few seconds (more often while the AI works), so what changed elsewhere — the AI, another
  // window, the canvas — shows here; while a form is open only the AI's parts are redrawn, so nothing typed is lost.
  let watching = null, ticking = null;
  const mark = story => JSON.stringify([story.updatedAt, (story.asks || []).map(row => [row.id, row.status]), (story.proposals || []).map(row => [row.id, row.status])]);
  function watch(delay = 3000) {
    clearInterval(ticking); ticking = setInterval(() => { for (const cell of host?.querySelectorAll('[data-ds-since]') || []) cell.textContent = mmss((Date.now() - Date.parse(cell.dataset.dsSince)) / 1000); }, 1000);
    clearTimeout(watching);
    const round = async () => { watching = null; if (!s.story || !host) return; const id = s.story.id; let story; try { story = await request('/api/canvas/stories/' + encodeURIComponent(id)); } catch { story = null; }
      if (s.story?.id !== id || !host) return;
      if (story && mark(story) !== mark(s.story)) { if (s.editing || s.busy || host.querySelector('.ds-pop:not([hidden])') || host.contains(globalThis.document.activeElement) && globalThis.document.activeElement.matches('input, textarea, select')) { s.story = { ...s.story, asks: story.asks, proposals: story.proposals }; paintAi(); } else { s.story = story; paint(); } }
      watching = setTimeout(round, thinking(s.story) ? 3000 : 8000); };
    watching = setTimeout(round, delay);
  }
  function paintAi() { if (!host || !s.story) return; const rail = host.querySelector('.ds-rail'); if (rail) rail.outerHTML = railMarkup(s.story);
    const box = host.querySelector('[data-ds-sprops]'), at = s.scene && sceneAt(s.story, s.scene); if (box && at) box.innerHTML = sceneProposals(s.story, at.scene);
    for (const button of host.querySelectorAll('[data-pop="ask-story"], [data-pop="ask-scene"]')) button.disabled = thinking(s.story); }
  // What a proposal would make a part, shortly.
  const EDIT_KEYS = { title: 'hero', genres: 'hero', ratio: 'hero', minutes: 'hero', working: 'hero', logline: 'overview', intent: 'overview', tags: 'tags', rules: 'rules' };
  const listOf = items => `<ul class="ds-pv-ul">${items.map(item => `<li>${item}</li>`).join('')}</ul>`;
  const byId = (before, after, name) => { const was = new Map((before || []).map(row => [row.id, row])), now = new Set((after || []).map(row => row.id));
    return listOf([...(after || []).map(row => !was.has(row.id) ? `<b class="is-add">+</b>${esc(name(row))}` : JSON.stringify(was.get(row.id)) !== JSON.stringify(row) ? `<b class="is-chg">~</b>${esc(name(row))}` : ''),
      ...(before || []).filter(row => !now.has(row.id)).map(row => `<b class="is-del">−</b><s>${esc(name(row))}</s>`)].filter(Boolean)); };
  function preview(story, field, after, before) {
    if (typeof after === 'string' || typeof after === 'number') return `<p class="ds-pv-t">${esc(String(after))}</p>`;
    if (typeof after === 'boolean') return `<p class="ds-pv-t">${esc(after ? tr('workingLabel') : '—')}</p>`;
    if (['genres', 'rules'].includes(field)) return listOf(after.map(esc));
    if (['tags', 'kinds'].includes(field)) return `<div class="ds-kinds">${after.map(row => kindChip(row)).join('')}</div>`;
    if (field === 'devices') return byId(before, after, row => `${kindOf(story, row.kind).name} · ${row.title}`);
    if (field === 'cast') return listOf(after.map(row => `<b>${esc(person(row.characterId)?.name || '?')}</b> ${esc(row.role)}`));
    if (field === 'needs') return listOf(after.map(row => esc(row.name + (row.by ? ' · ' + row.by : ''))));
    if (field === 'stages') return listOf(after.map(row => esc(row.name || '?')));
    if (field === 'episodes') return listOf(after.map(ep => `<b>${esc(tr('episodeShort', { no: ep.no }))}</b> ${esc(ep.title || tr('untitledEpisode'))} <small>${esc(tr('episodeMeta', { n: ep.scenes.length, done: ep.scenes.filter(sc => sc.state === 'done').length }))}</small>`));
    return '';
  }
  function scenePreview(story, after) {
    const parts = { situation: v => `<p class="ds-pv-t">${esc(v)}</p>`, memo: v => `<p class="ds-pv-t">${esc(v)}</p>`, title: v => `<p class="ds-pv-t">${esc(v)}</p>`, line: v => `<p class="ds-pv-t">${esc(v)}</p>`,
      cuts: v => listOf(v.map((cut, i) => `<b>${i + 1}</b> ${esc(cut.text)}${cut.flow?.length ? ` <small>· ${esc(tr('cutFlow', { n: cut.flow.join(', ') }))}</small>` : ''}${cut.intent ? `<br><small>${esc(tr('cutIntent'))} · ${esc(cut.intent)}</small>` : ''}${cut.shot ? `<br><small>${esc(tr('cutShot'))} · ${esc(cut.shot)}</small>` : ''}${cut.camera ? `<br><small>${esc(tr('cutCamera'))} · ${esc([cut.camera.where, cut.camera.stage || tr('cutCameraNew')].filter(Boolean).join(' · '))}</small>` : ''}${cut.secs ? ` <small>${mmss(cut.secs)}</small>` : ''}`)) + `<small class="ds-pv-sum">${esc(tr('cutsNote', { n: v.length, t: mmss(v.reduce((sum, cut) => sum + cut.secs, 0)) }))}</small>`,
      flow: v => listOf(v.map((cut, i) => { const tag = story.tags.find(row => row.key === cut.tag); return `<b>${i + 1}</b> ${esc(cut.text)}${tag ? ' ' + tagChip(tag) : ''}${cut.secs ? ` <small>${mmss(cut.secs)}</small>` : ''}`; })) + `<small class="ds-pv-sum">${esc(tr('flowSum', { t: mmss(v.reduce((sum, cut) => sum + cut.secs, 0)) }))}</small>`,
      lines: v => listOf(v.map(row => `<b>${esc(person(row.who)?.name || '')}</b> ${esc(row.text)}${row.tone ? ` <small>${esc(row.tone)}</small>` : ''}`)),
      carryIn: v => listOf(v.map(row => esc(`${row.k}: ${row.v}`))), setup: v => listOf(v.map(row => esc(`${row.k}: ${row.v}`))), carryOut: v => listOf(v.map(row => esc(`${row.k}: ${row.v}`))),
      beats: v => `<div class="ds-kinds">${story.tags.filter(tag => v.includes(tag.key)).map(tagChip).join('')}</div>`,
      devices: v => listOf(v.map(row => esc((story.devices.find(item => item.id === row.id)?.title || '?') + (row.use !== 'use' ? ' · ' + tr('use_' + row.use) : '')))) };
    const NAMES = { title: 'sceneTitle', line: 'sceneLine', beats: 'tags', situation: 'situation', carryIn: 'carryIn', setup: 'setup', flow: 'flow', cuts: 'cuts', lines: 'lines', memo: 'memo', carryOut: 'carryOut', devices: 'sceneDevices' };
    return Object.entries(after).map(([key, value]) => `<div class="ds-pv-part"><span class="ds-pv-k">${esc(tr(NAMES[key] || key))}</span>${parts[key] ? parts[key](value) : ''}</div>`).join('');
  }
  function proposalCard(story, row) {
    const at = row.kind === 'scene' ? sceneAt(story, row.sceneId) : null, head = row.kind === 'scene' ? `${esc(tr('sceneProposal'))} · ${at ? esc(sceneName(at, null)) : '?'}` : esc(tr(FIELD_NAMES[row.field] || row.field));
    const body = row.kind === 'scene' ? scenePreview(story, row.after) : preview(story, row.field, row.after, row.before);
    const notes = row.review?.notes || [], review = row.review ? `<div class="ds-review"><b>${esc(tr(row.review.failed ? 'reviewFailed' : notes.length ? 'reviewHead' : 'reviewClean', { n: notes.length }))}</b>${notes.length ? listOf(notes.map(note => `${note.where ? `<em>${esc(note.where)}</em> ` : ''}${esc(note.what)}${note.fix ? `<br><small>→ ${esc(note.fix)}</small>` : ''}`)) + `<button type="button" class="ds-btn" data-ds="review-redo" data-id="${esc(row.id)}"${thinking(story) ? ' disabled' : ''}>${I.ai}<span>${esc(tr('reviewRedo'))}</span></button>` : ''}</div>` : '';
    return `<div class="ds-prop"><div class="ds-prop-h"><b>${head}</b></div>${row.why ? `<p class="ds-prop-why">${esc(row.why)}</p>` : ''}${review}<div class="ds-pv">${body}</div>
      <div class="ds-prop-end"><button type="button" class="ds-btn" data-ds="prop-reject" data-id="${esc(row.id)}">${esc(tr('reject'))}</button>${EDIT_KEYS[row.field] ? `<button type="button" class="ds-btn" data-ds="prop-edit" data-id="${esc(row.id)}">${esc(tr('applyEdit'))}</button>` : ''}
      ${row.kind === 'scene' && s.scene !== row.sceneId ? `<button type="button" class="ds-btn" data-ds="scene-open" data-id="${esc(row.sceneId)}">${esc(tr('viewScene'))}</button>` : ''}<span class="ds-grow"></span><button type="button" class="ds-btn is-pri" data-ds="prop-apply" data-id="${esc(row.id)}">${esc(tr('apply'))}</button></div></div>`;
  }
  function askRow(row) {
    const who = [AI_NAMES[row.provider] || row.provider, row.model].filter(Boolean).join(' · ');
    const state = row.status === 'thinking' ? `<span class="ds-spin"></span><span>${esc(tr(row.phase === 'review' ? 'reviewing' : 'thinking'))}</span><span class="ds-since" data-ds-since="${esc(row.at)}">${mmss((Date.now() - Date.parse(row.at)) / 1000)}</span><button type="button" class="ds-btn ds-ask-stop" data-ds="ask-cancel" data-id="${esc(row.id)}">${esc(tr('cancelAsk'))}</button>`
      : row.status === 'failed' ? `<span class="is-bad">${esc(tr('askFailed', { error: row.error || '' }))}</span>` : row.status === 'cancelled' ? `<span>${esc(tr('askCancelled'))}</span>`
      : `<span>${esc(row.made ? tr('askDone', { n: row.made }) : tr('askNone'))}</span>${row.took ? `<small>${mmss(row.took)}</small>` : ''}`;
    return `<div class="ds-askrow is-${row.status}">${row.text ? `<p class="ds-ask-q">${esc(row.text)}</p>` : ''}${row.status === 'done' && row.say ? `<p class="ds-ask-say">${esc(row.say)}</p>` : ''}<div class="ds-ask-st">${state}</div><small class="ds-ask-who">${esc(who)}</small></div>`;
  }
  function sceneProposals(story, scene) {
    const open = story.proposals.filter(row => row.status === 'open' && row.kind === 'scene' && row.sceneId === scene.id), ask = [...(story.asks || [])].reverse().find(row => row.scope !== 'story' && row.sceneId === scene.id);
    if (!open.length && !(ask && (ask.status === 'thinking' || Date.now() - Date.parse(ask.at) < 600000))) return '';
    return `<div class="ds-sprops">${ask && (ask.status !== 'done' || !open.length) ? askRow(ask) : ''}${open.map(row => proposalCard(story, row)).join('')}</div>`;
  }
  function railMarkup(story) {
    const open = story.proposals.filter(row => row.status === 'open'), steps = story.continuity || [], last = [...(story.asks || [])].reverse().find(row => row.scope !== 'scene');
    return `<aside class="ds-rail"><div class="ds-rh">${esc(tr('proposals'))}${open.length > 1 ? `<button type="button" class="ds-edit is-acc" data-ds="prop-all">${esc(tr('applyAll', { n: open.length }))}</button>` : ''}</div>
      ${last ? askRow(last) : ''}${open.map(row => proposalCard(story, row)).join('')}${!open.length && !last ? `<p class="ds-muted ds-small">${esc(tr('proposalsEmpty'))}</p>` : ''}
      <div class="ds-rh">${esc(tr('continuity'))}<small>${esc(tr('continuityAuto'))}</small></div>${steps.length ? '' : `<p class="ds-muted ds-small">${esc(tr('continuityEmpty'))}</p>`}</aside>`;
  }
  const FIELD_NAMES = { title: 'title', working: 'title', genres: 'genres', ratio: 'ratio', minutes: 'minutes', logline: 'logline', intent: 'intent', kinds: 'kinds', devices: 'devices', cast: 'cast', stages: 'places', needs: 'places', rules: 'rules', tags: 'tags', episodes: 'episodes' };
  function historyMarkup(story) {
    const rows = [...story.history].reverse();
    return `<div class="ds-drawer" data-ds-overlay><div class="ds-drawer-box"><div class="ds-drawer-h"><b>${esc(tr('history'))}</b><button type="button" class="ds-x" data-ds="history">${I.x}</button></div>
      ${rows.length ? rows.map(row => `<div class="ds-hist"><span class="ds-hist-who is-${row.by}">${esc(tr(row.by === 'ai' ? 'byAi' : 'byPerson'))}</span><span class="ds-hist-what"><b>${esc(tr(FIELD_NAMES[row.field] || row.field))}</b>${row.why ? `<small>${esc(/^put back/.test(row.why) ? tr('putBackWhy') : row.why)}</small>` : ''}</span><span class="ds-hist-when">${esc(when(row.at))}</span><button type="button" class="ds-btn" data-ds="put-back" data-id="${esc(row.id)}">${esc(tr('putBack'))}</button></div>`).join('') : `<p class="ds-muted">${esc(tr('historyEmpty'))}</p>`}</div></div>`;
  }
  function bibleMarkup(story) {
    const firstCanvas = story.episodes.flatMap(ep => ep.scenes).find(scene => scene.state !== 'done' && scene.canvasId)?.canvasId || story.episodes.flatMap(ep => ep.scenes).find(scene => scene.canvasId)?.canvasId || '';
    const toc = [['overview', tr('overview')], ['devices', tr('devices'), story.devices.length], ['cast', tr('cast'), story.cast.length], ['places', tr('places'), story.stages.length + (story.needs.length ? '+' + story.needs.length : '')], ['tags', tr('tags'), story.tags.length], ['rules', tr('rules')], ['common', tr('common')]];
    return `<header class="ds-top"><button type="button" class="ds-crumb" data-ds="list">${I.back}<span>${esc(tr('stories'))}</span></button><span class="ds-sep">›</span><b class="ds-crumb-now">${esc(story.title)}</b><span class="ds-sep">›</span><span class="ds-crumb-sub">${esc(tr('bible'))}</span><span class="ds-grow"></span>
      <button type="button" class="ds-btn" data-ds="history">${I.clock}<span>${esc(tr('history'))}</span></button><span class="ds-popwrap"><button type="button" class="ds-btn is-ai" data-ds="pop" data-pop="ask-story"${thinking(story) ? ' disabled' : ''}>${I.ai}<span>${esc(tr('askAi'))}</span></button>${askBox('story')}</span>
      <button type="button" class="ds-btn is-pri" data-ds="canvas" data-id="${esc(firstCanvas)}">${I.board}<span>${esc(tr('openCanvasTop'))}</span></button><button type="button" class="ds-btn ds-icon" data-ds="remove" title="${esc(tr('removeStory'))}">${I.trash}</button></header>
      <div class="ds-bible${s.scene && sceneAt(story, s.scene) ? ' is-detail' : ''}"><nav class="ds-toc"><div class="ds-toc-h">${esc(tr('bible'))}</div>${toc.map(([key, label, n]) => `<a href="#" data-ds="toc" data-target="ds-${key}"><span>${esc(label)}</span>${n !== undefined && n !== 0 && n !== '0' ? `<small>${esc(String(n))}</small>` : ''}</a>`).join('')}
        <div class="ds-toc-h">${esc(tr('episodes'))}</div>${story.episodes.map(ep => `<a href="#" data-ds="toc" data-target="ds-ep-${ep.no}"><span>${esc(tr('episodeShort', { no: ep.no }))}</span><small>${ep.scenes.length ? `${ep.scenes.filter(sc => sc.state === 'done').length}/${ep.scenes.length}` : esc(tr('planned'))}</small></a>`).join('')}<a href="#" data-ds="episode-add" class="ds-toc-add">${I.plus}<span>${esc(tr('episodeAdd'))}</span></a></nav>
        <div class="ds-body" data-ds-body>${heroMarkup(story)}${overviewMarkup(story)}${devicesMarkup(story)}${castMarkup(story)}${placesMarkup(story)}${tagsMarkup(story)}${rulesMarkup(story, 'rules')}${rulesMarkup(story, 'common')}${story.episodes.map((ep, i) => episodeMarkup(story, ep, i)).join('')}</div>${s.scene && sceneAt(story, s.scene) ? panelMarkup(story) : railMarkup(story)}</div>${s.history ? historyMarkup(story) : ''}`;
  }
  function paint() {
    if (!host) return; const body = host.querySelector('[data-ds-body]'), keep = body ? body.scrollTop : 0, panel = host.querySelector('.ds-sp-b'), keepPanel = panel ? panel.scrollTop : 0;
    host.innerHTML = `<div class="ds">${s.loading ? `<p class="ds-muted ds-pad">${esc(tr('loading'))}</p>` : s.error ? `<div class="ds-error"><p>${esc(s.error)}</p><button type="button" class="ds-btn" data-ds="list">${esc(tr('backToList'))}</button></div>` : s.story ? bibleMarkup(s.override ? { ...s.story, [s.override.field]: s.override.value } : s.story) : listMarkup()}</div>`;
    const next = host.querySelector('[data-ds-body]'); if (next) next.scrollTop = keep; const nextPanel = host.querySelector('.ds-sp-b'); if (nextPanel) nextPanel.scrollTop = keepPanel;
    if (s.keepPop) { const box = host.querySelector(`[data-pop-box="${s.keepPop}"]`); if (box) box.hidden = false; s.keepPop = ''; }
    host.querySelector('.ds-form :is(input:not([type=checkbox],[type=hidden],[type=radio]), textarea):not(.ds-pop *)')?.focus({ preventScroll: true });
  }

  // --- what a form says, as a change -----------------------------------------------------------------------------------
  function submit(form) {
    const story = s.story, kind = form.dataset.dsForm, get = name => form.elements.namedItem(name);
    if (kind === 'create') { const title = get('title').value.trim(), idea = get('idea')?.value.trim() || ''; if (!title) return; s.busy = true;
      void request('/api/canvas/stories', { title }).then(async made => { s.creating = false; if (idea) { await loadAis(); await sendAsk(made.id, 'story', `${tr('draftFrom', { title })}\n${idea}`); } go(made.id); }).catch(report).finally(() => { s.busy = false; }); return; }
    if (kind === 'make') { const pick = aiPick(), sceneId = s.scene; if (!pick.provider || s.busy) return; s.busy = true; form.closest('.ds-pop').hidden = true;
      return void request('/api/canvas/productions', { storyId: story.id, sceneId, note: get('text').value.trim(), ai: { provider: pick.provider.id, model: pick.model?.id || '', reasoning: pick.depth || '' } })
        .then(made => { s.busy = false; s.prods.set(sceneId, made); s.prodOutfits = null; toast(tr('prodStarted')); paint(); void loadProd(sceneId); }).catch(error => { s.busy = false; report(error); paint(); }); }
    if (kind === 'prod-replan' || kind === 'prod-redo') { form.closest('.ds-pop').hidden = true; const note = get('note').value.trim();
      return void request('/api/canvas/productions/' + encodeURIComponent(form.dataset.id) + (kind === 'prod-redo' ? '/cuts/' + form.dataset.no + '/redo' : '/replan'), { note })
        .then(row => { s.prods.set(row.sceneId, row); toast(tr(kind === 'prod-redo' ? 'prodRedoStarted' : 'prodReplanStarted')); paint(); void loadProd(row.sceneId); }).catch(report); }
    if (kind === 'ask') { const text = get('text').value.trim(), scope = form.dataset.scope; if (scope === 'story' && !text) return get('text').focus(); form.closest('.ds-pop').hidden = true; return void sendAsk(story.id, scope, text); }
    if (kind === 'hero') return void save({ title: get('title').value, genres: get('genres').value.split(',').map(row => row.trim()).filter(Boolean), ratio: get('ratio').value, minutes: Number(get('minutes').value), working: get('working').checked });
    if (kind === 'overview') return void save({ logline: get('logline').value.trim(), intent: get('intent').value.trim() });
    if (kind === 'cast') { const cast = [...form.querySelectorAll('.ds-cast-edit')].map(row => { const was = story.cast[Number(row.dataset.index)]; const v = name => row.querySelector(`[name="${name}"]`).value.trim();
        return { characterId: was.characterId, role: v('role'), want: v('want'), hide: v('hide'), speech: v('speech'), bond: v('bond') }; }); const add = get('add')?.value; if (add) cast.push({ characterId: add });
      return void save({ cast }); }
    if (kind === 'places') { const stages = [...form.querySelectorAll('.ds-stage-row')].map(row => ({ id: row.querySelector('[name="stage-id"]').value, name: row.querySelector('[name="stage-name"]').value.trim(), setId: row.querySelector('[name="stage-set"]').value, note: row.querySelector('[name="stage-note"]').value.trim() })).filter(row => row.name && row.setId).map(row => row.id ? row : { name: row.name, setId: row.setId, note: row.note });
      const needs = lines(get('needs').value).map(row => { const [name, by = ''] = row.split('|').map(part => part.trim()); return { name, by }; }); return void save({ stages, needs }); }
    if (kind === 'rules') return void save({ rules: lines(get('rules').value) });
    if (kind === 'device') { const d = readDevice(form); s.draft = null; const devices = d.id === 'new' ? [...story.devices, { ...d, id: undefined }] : story.devices.map(row => row.id === d.id ? { ...row, ...d } : row); return void save({ devices }); }
    if (kind === 'kind') { const name = get('name').value.trim(); if (!name) return; return void save({ kinds: [...story.kinds, { name, colour: form.querySelector('[name="colour"]:checked')?.value || 'gray' }] }); }
    if (kind === 'newdev') { const title = get('title').value.trim(), id = s.scene; if (!title) return;
      return void save({ devices: [...story.devices, { kind: story.kinds.find(row => row.key === 'event')?.key || story.kinds[0]?.key, title, state: 'ready' }] }).then(() => { const made = s.story.devices.at(-1), scene = sceneAt(s.story, id)?.scene;
        if (made && scene) { s.keepPop = 'scene-dev'; return saveScene(id, { devices: [...scene.devices, { id: made.id, use: 'use' }] }); } }).then(() => { s.keepPop = 'scene-dev'; paint(); }); }
    if (kind === 'scene') { const part = form.dataset.part, patch = {}, rows = selector => [...form.querySelectorAll(selector)], v = (row, name) => row.querySelector(`[name="${name}"]`).value.trim();
      if (part === 'carry') patch.carryIn = parsePairs(get('pairs').value); if (part === 'setup') patch.setup = parsePairs(get('pairs').value); if (part === 'out') patch.carryOut = parsePairs(get('pairs').value);
      if (part === 'where') { const stageId = get('place-stage').value; patch.place = stageId === '__once' ? (get('place-once').value.trim() ? { once: get('place-once').value.trim() } : null) : stageId ? { stageId, cameras: [...form.querySelectorAll(`[data-set-spots="${CSS.escape(stageId)}"] input:checked`)].map(input => input.value) } : null; }
      if (part === 'situation') patch.situation = get('situation').value.trim(); if (part === 'memo') patch.memo = get('memo').value.trim();
      if (part === 'flow') patch.flow = rows('.ds-fe').map(row => ({ text: v(row, 'text'), tag: v(row, 'tag'), secs: Number(v(row, 'secs')) || 0 }));
      if (part === 'cuts') patch.cuts = rows('.ds-fe').map(row => ({ flow: (row.dataset.dsFlow || '').split(',').map(Number).filter(Boolean), ...(v(row, 'beat') ? { beat: v(row, 'beat') } : {}), text: v(row, 'text'), intent: v(row, 'intent'), shot: v(row, 'shot'), ...(row.dataset.dsChanged ? { changed: row.dataset.dsChanged } : {}), secs: Number(v(row, 'secs')) || 0 }));
      if (part === 'lines') patch.lines = rows('.ds-le').map(row => ({ who: v(row, 'who'), text: v(row, 'text'), tone: v(row, 'tone') }));
      return void saveScene(s.scene, patch); }
    if (kind === 'common') { s.busy = true; paint(); return void request('/api/canvas/stories/common-rules', { rules: lines(get('common').value) }).then(data => { s.common = data.rules || []; s.editing = ''; }).catch(report).finally(() => { s.busy = false; paint(); }); }
    if (kind === 'tags') return void save({ tags: [...form.querySelectorAll('.ds-tag-edit')].map(row => ({ key: row.dataset.key, name: row.querySelector('[name="tag"]').value.trim(), colour: row.querySelector('input[type=radio]:checked')?.value || 'gray' })).filter(tag => tag.name) });
    if (kind === 'episode') { const index = Number(form.dataset.index), episodes = structuredClone(story.episodes), episode = episodes[index];
      episode.title = get('title').value.trim(); episode.line = get('line').value.trim();
      episode.scenes = [...form.querySelectorAll('.ds-scene-edit')].map(row => { const was = episode.scenes.find(scene => scene.id === row.dataset.scene) || {}; const canvasId = row.querySelector('[name="canvas"]').value;
        return { id: was.id || row.dataset.scene, title: row.querySelector('[name="title"]').value.trim(), line: row.querySelector('[name="line"]').value.trim(), beats: [...row.querySelectorAll('[name="beat"]:checked')].map(input => input.value), memo: row.querySelector('[name="memo"]').value.trim(), state: row.querySelector('[name="state"]').value, ...(canvasId ? { canvasId } : {}) }; });
      return void save({ episodes }); }
  }
  function sceneRow(form) { const at = form.querySelectorAll('.ds-scene-edit').length + 1, id = globalThis.crypto.randomUUID(), wrap = form.querySelector('.ds-scene-edits');
    wrap.insertAdjacentHTML('beforeend', `<div class="ds-scene-edit" data-scene="${id}"><span class="ds-no">${String(at).padStart(2, '0')}</span><input name="title" maxlength="120" placeholder="${esc(tr('sceneTitle'))}"><input name="line" maxlength="600" placeholder="${esc(tr('sceneLine'))}">${tagPick(s.story)}<select name="state">${STATES.map(state => `<option value="${state}">${esc(tr('state_' + state))}</option>`).join('')}</select><select name="canvas"><option value="">${esc(tr('noCanvas'))}</option>${s.boards.map(board => `<option value="${esc(board.id)}">${esc(board.name || board.id)}</option>`).join('')}</select><button type="button" class="ds-x" data-ds="scene-drop" title="${esc(tr('remove'))}">${I.x}</button>${memoInput()}</div>`);
    wrap.lastElementChild.querySelector('input').focus(); }
  function openCanvas(id) { try { if (id) globalThis.localStorage?.setItem('awiw.director.canvas.v1', id); } catch {} if (typeof navigate === 'function') navigate('director', 'canvas'); else globalThis.location.hash = '#director/canvas'; }

  // --- the small voice player ------------------------------------------------------------------------------------------
  const mmss = sec => { const v = Math.max(0, Math.floor(Number(sec) || 0)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  function showPlayer(box) { const audio = box.querySelector('audio'), length = Number.isFinite(audio.duration) ? audio.duration : 0; box.querySelector('.ds-pl-bar i').style.width = (length ? audio.currentTime / length * 100 : 0) + '%';
    box.querySelector('.ds-pl-time').textContent = length ? `${mmss(audio.currentTime)} / ${mmss(length)}` : tr('ownVoice'); box.classList.toggle('is-playing', !audio.paused); }
  let seeking = null; const seekAt = (bar, x) => { const audio = bar.closest('[data-ds-player]').querySelector('audio'), r = bar.getBoundingClientRect(); if (Number.isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(1, (x - r.left) / r.width)) * audio.duration; };

  async function act(name, target) {
    const id = target?.dataset.id || '';
    if (name === 'open') return go(id);
    if (name === 'list') return go('');
    if (name === 'create-open') { s.creating = true; return paint(); }
    if (name === 'create-cancel') { s.creating = false; return paint(); }
    if (name === 'trash') { s.trashOpen = !s.trashOpen; return paint(); }
    if (name === 'restore') { await request('/api/canvas/stories/' + id + '/restore', {}).catch(report); return load(); }
    if (name === 'purge-ask') { s.confirmPurge = id; return paint(); }
    if (name === 'purge') { await request('/api/canvas/stories/' + id + '/purge', { confirm: true }).catch(report); return load(); }
    if (name === 'edit') { s.editing = target.dataset.key; s.draft = null; paint(); if (s.editing === 'dev:new') host.querySelector('[data-ds-form="device"]')?.scrollIntoView({ block: 'nearest' }); return; }
    if (name === 'scene-open') { if (!id) return; s.scene = id; if (s.editing.startsWith('sc:')) s.editing = ''; paint(); void loadProd(id); host.querySelector(`.ds-row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }); return; }
    if (name === 'scene-close') { s.scene = ''; if (s.editing.startsWith('sc:')) s.editing = ''; return paint(); }
    if (name === 'pop') { const box = target.closest('.ds-popwrap').querySelector('.ds-pop'), open = box.hidden; for (const other of host.querySelectorAll('.ds-pop')) other.hidden = true; box.hidden = !open; if (open) box.querySelector('input:not([type=radio])')?.focus({ preventScroll: true }); return; }
    if (name === 'kind-filter') { s.kindFilter = target.dataset.key; return paint(); }
    if (name === 'kind-pick') { const form = target.closest('form'), kind = kindOf(s.story, target.dataset.key); form.elements.namedItem('kind').value = kind.key;
      form.querySelector('.ds-picker .ds-kind').outerHTML = kindChip(kind); form.className = form.className.replace(/is-c-\w+/, 'is-c-' + kind.colour); form.querySelector('.ds-reveal').hidden = kind.key !== 'secret'; target.closest('.ds-pop').hidden = true; return; }
    if (name === 'kind-make') { const form = target.closest('form'), name2 = form.elements.namedItem('newKind').value.trim(); if (!name2) return form.elements.namedItem('newKind').focus();
      const draft = readDevice(form), colour = form.querySelector('[name="newKindColour"]:checked')?.value || 'gray'; await save({ kinds: [...s.story.kinds, { name: name2, colour }] });
      const made = s.story.kinds.at(-1); if (made?.name === name2) { s.draft = { ...draft, kind: made.key }; s.editing = 'dev:' + draft.id; paint(); } return; }
    if (name === 'dev-drop') { const devices = s.story.devices.filter(row => row.id !== id); return save({ devices }); }
    if (name === 'dev-goto') { s.kindFilter = ''; s.editing = ''; paint(); host.querySelector('#ds-dev-' + CSS.escape(id))?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (name === 'scene-dev' || name === 'scene-dev-use') { const scene = sceneAt(s.story, s.scene)?.scene; if (!scene) return; const device = s.story.devices.find(row => row.id === id); let devices = [...scene.devices];
      if (name === 'scene-dev') devices = devices.some(row => row.id === id) ? devices.filter(row => row.id !== id) : [...devices, { id, use: device?.kind === 'secret' ? 'hint' : 'use' }];
      else devices = devices.map(row => row.id === id ? { ...row, use: target.dataset.use } : row);
      s.keepPop = 'scene-dev'; await saveScene(s.scene, { devices }); s.keepPop = 'scene-dev'; return paint(); }
    if (name === 'row-add') { const form = target.closest('form'), wrap = form.querySelector('[data-ds-rows]');
      wrap.insertAdjacentHTML('beforeend', target.dataset.kind === 'flow' || target.dataset.kind === 'cut' ? flowRow(s.story, undefined, wrap.children.length + 1, target.dataset.kind === 'cut') : lineRow(s.story)); renumber(wrap); wrap.lastElementChild.querySelector('input').focus(); return; }
    if (name === 'direct') return void sendAsk(s.story.id, 'direction', '');
    // The review's notes, sent back to the writer as the request to write the scene (or its direction) again.
    if (name === 'review-redo') { const row = s.story.proposals.find(item => item.id === id), notes = row?.review?.notes || []; if (!row || !notes.length) return;
      s.scene = row.sceneId; return void sendAsk(s.story.id, row.after?.cuts ? 'direction' : 'scene', tr('reviewRedoText') + '\n' + notes.map(note => `- ${note.where ? note.where + ': ' : ''}${note.what}${note.fix ? ' → ' + note.fix : ''}`).join('\n')); }
    if (name === 'row-drop') { const wrap = target.closest('[data-ds-rows]'); target.closest('.ds-fe, .ds-le')?.remove(); renumber(wrap); return; }
    if (name === 'edit-cancel') { s.editing = ''; s.override = null; return paint(); }
    if (name === 'prop-apply' || name === 'prop-reject') { try { s.story = await request(`/api/canvas/stories/${encodeURIComponent(s.story.id)}/proposals/${encodeURIComponent(id)}/${name === 'prop-apply' ? 'apply' : 'reject'}`, {}); } catch (error) { report(error); } return paint(); }
    if (name === 'prop-all') { try { s.story = await request(`/api/canvas/stories/${encodeURIComponent(s.story.id)}/apply-all`, {}); } catch (error) { report(error); } return paint(); }
    if (name === 'prop-edit') { const row = s.story.proposals.find(item => item.id === id); if (!row) return; s.override = { id, field: row.field, value: row.after }; s.editing = EDIT_KEYS[row.field]; paint();
      host.querySelector('.ds-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (name === 'ask-cancel') { try { s.story = await request(`/api/canvas/stories/${encodeURIComponent(s.story.id)}/asks/${encodeURIComponent(id)}/cancel`, {}); } catch (error) { report(error); } return; }
    if (name === 'history') { s.history = !s.history; return paint(); }
    if (name === 'put-back') { try { s.story = await request('/api/canvas/stories/' + s.story.id + '/put-back', { historyId: id }); toast(tr('putBackDone')); } catch (error) { report(error); } return paint(); }
    if (name === 'remove') { if (!s.story) return; await request('/api/canvas/stories/' + s.story.id, undefined, 'DELETE').then(() => toast(tr('removed'))).catch(report); return go(''); }
    if (name === 'toc') { host.querySelector('#' + target.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (name === 'episode-add') { const episodes = [...s.story.episodes, { title: '', line: '', scenes: [] }]; await save({ episodes }); const added = s.story.episodes.at(-1); if (added) { s.editing = 'ep:' + added.id; paint(); host.querySelector('#ds-ep-' + added.no)?.scrollIntoView({ block: 'start' }); } return; }
    if (name === 'episode-drop') { const episodes = s.story.episodes.filter((_, i) => i !== Number(target.dataset.index)); return save({ episodes }); }
    if (name === 'scene-add') return sceneRow(target.closest('form'));
    if (name === 'tag-add') { const wrap = target.closest('form').querySelector('.ds-tag-edits'); if (wrap.children.length >= 8) return; wrap.insertAdjacentHTML('beforeend', tagRow({ key: 'n' + globalThis.crypto.randomUUID().slice(0, 8), name: '', colour: TAG_COLOURS[wrap.children.length % TAG_COLOURS.length] })); wrap.lastElementChild.querySelector('input').focus(); return; }
    if (name === 'tag-drop') { target.closest('.ds-tag-edit')?.remove(); return; }
    if (name === 'scene-drop') { target.closest('.ds-scene-edit')?.remove(); return; }
    if (name === 'cast-drop') { const cast = s.story.cast.filter((_, i) => i !== Number(target.dataset.index)); return save({ cast }).then(() => { s.editing = 'cast'; paint(); }); }
    if (name === 'canvas') return openCanvas(id);
    if (name === 'prod-approve' || name === 'prod-stop' || name === 'prod-go') { target.disabled = true;
      const row = await request('/api/canvas/productions/' + encodeURIComponent(id) + '/' + { 'prod-approve': 'approve-outfits', 'prod-stop': 'stop', 'prod-go': 'go' }[name], {}).catch(error => { target.disabled = false; report(error); return null; });
      if (row) { s.prods.set(row.sceneId, row); if (name === 'prod-approve') toast(tr('prodApproved')); paint(); void loadProd(row.sceneId); } return; }
    if (name === 'play') { const box = target.closest('[data-ds-player]'), audio = box.querySelector('audio'); for (const other of host.querySelectorAll('[data-ds-player] audio')) if (other !== audio) other.pause(); if (audio.paused) void audio.play().catch(() => {}); else audio.pause(); }
  }

  function mount(element) {
    host = element; controller = new AbortController(); const options = { signal: controller.signal };
    host.addEventListener('click', event => { if (!event.target.closest('.ds-popwrap')) for (const box of host.querySelectorAll('.ds-pop:not([hidden])')) box.hidden = true;
      const target = event.target.closest('[data-ds]'); if (!target || target.disabled) { if (event.target.matches('[data-ds-overlay]')) { s.history = false; paint(); } return; } event.preventDefault(); void Promise.resolve(act(target.dataset.ds, target)).catch(report); }, options);
    host.addEventListener('change', event => { if (event.target.name !== 'place-stage') return; for (const group of event.target.form.querySelectorAll('[data-set-spots]')) group.hidden = group.dataset.setSpots !== event.target.value; }, options);
    host.addEventListener('change', event => { const what = event.target.dataset?.dsAi; if (!what) return; const pick = aiPick(), kept = { provider: pick.provider?.id, model: pick.model?.id, reasoning: pick.depth };
      kept[what] = event.target.value; if (what === 'provider') { delete kept.model; delete kept.reasoning; } if (what === 'model') delete kept.reasoning;
      try { globalThis.localStorage?.setItem('awiw.stories.ai', JSON.stringify(kept)); } catch {}
      const pop = event.target.closest('.ds-pop'), box = pop.dataset.popBox, text = pop.querySelector('textarea').value; pop.outerHTML = box === 'make' ? makeBox() : askBox(box.replace('ask-', ''));
      const next = host.querySelector(`[data-pop-box="${box}"]`); next.hidden = false; next.querySelector('textarea').value = text; }, options);
    host.addEventListener('submit', event => { event.preventDefault(); submit(event.target); }, options);
    host.addEventListener('keydown', event => { const pop = host.querySelector('.ds-pop:not([hidden])');
      if (event.key === 'Enter' && event.target.matches?.('.ds-row[data-ds]')) { event.preventDefault(); void act('scene-open', event.target); return; }
      if (event.key === 'Escape') { if (pop) pop.hidden = true; else if (s.history) { s.history = false; paint(); } else if (s.editing) { s.editing = ''; paint(); } else if (s.creating) { s.creating = false; paint(); } else if (s.scene) { s.scene = ''; paint(); } } }, options);
    let dragging = null;
    host.addEventListener('pointerdown', event => { const grip = event.target.closest('.ds-grip'); if (grip) grip.closest('.ds-fe').draggable = true; }, options);
    host.addEventListener('dragstart', event => { if (event.target.matches?.('.ds-fe')) { dragging = event.target; dragging.classList.add('is-drag'); event.dataTransfer.effectAllowed = 'move'; } }, options);
    host.addEventListener('dragover', event => { const over = event.target.closest?.('.ds-fe'); if (!dragging || !over || over === dragging || over.parentElement !== dragging.parentElement) return; event.preventDefault();
      const r = over.getBoundingClientRect(); over.parentElement.insertBefore(dragging, event.clientY < r.top + r.height / 2 ? over : over.nextSibling); }, options);
    host.addEventListener('dragend', () => { if (!dragging) return; dragging.classList.remove('is-drag'); dragging.draggable = false; renumber(dragging.parentElement); dragging = null; }, options);
    host.addEventListener('pointerup', event => { const row = event.target.closest?.('.ds-fe'); if (row && !dragging) row.draggable = false; }, options);
    host.addEventListener('pointerdown', event => { const bar = event.target.closest('[data-ds-seek]'); if (bar) { seeking = bar; seekAt(bar, event.clientX); } }, options);
    globalThis.addEventListener('pointermove', event => { if (seeking) { if (event.buttons === 0) seeking = null; else seekAt(seeking, event.clientX); } }, options);
    globalThis.addEventListener('pointerup', () => { seeking = null; }, options);
    for (const type of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ended']) host.addEventListener(type, event => { const box = event.target?.closest?.('[data-ds-player]'); if (box) showPlayer(box); }, { ...options, capture: true });
    globalThis.document?.addEventListener('visibilitychange', () => { if (globalThis.document.visibilityState === 'visible' && s.story) watch(0); }, options);
    globalThis.addEventListener('hashchange', () => { if (String(globalThis.location.hash).startsWith('#director/stories')) void load(); }, options);
    s.loading = true; paint(); void load();
  }
  function paintAskBoxes() { for (const scope of ['story', 'scene']) { const box = host?.querySelector(`[data-pop-box="ask-${scope}"]`); if (box && box.hidden) box.outerHTML = askBox(scope); }
    const make = host?.querySelector('[data-pop-box="make"]'); if (make && make.hidden) make.outerHTML = makeBox(); }
  function unmount() { clearTimeout(prodTimer); clearTimeout(watching); clearInterval(ticking); watching = null; ++epoch; controller?.abort(); controller = null; host = null; }
  return { mount, unmount };
}
