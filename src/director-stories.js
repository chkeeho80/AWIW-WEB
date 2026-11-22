// Stories: the list of stories and, opened, a story's bible — what the piece is, the three layers it is built on, its people
// and places (the app's own characters and their places, linked), the rules its scenes follow, its episodes and scenes (each
// with the canvas it is made on), and, beside them, what the AI proposes to change and what each scene left for the next one.
// Every part is changed by hand in place; every change is kept and can be put back.
import { t } from './i18n.js';
import './locales/director-stories.js';

const tr = (key, values) => t('directorStories.' + key, values);
const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const LAYERS = ['base', 'engine', 'event'], TAG_COLOURS = ['yellow', 'pink', 'red', 'blue', 'green', 'purple', 'gray'], STATES = ['plan', 'making', 'done'], RATIOS = ['16:9', '9:16', '1:1', '2.39:1'];
const asset = (id, part = 'file') => `/api/gallery/images/${encodeURIComponent(id)}/${part}`;
const I = {
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
  edit: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z"/></svg>',
  clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/></svg>',
  ai: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.3 3.4 3.4 1.3-3.4 1.3L8 11.2 6.7 7.8 3.3 6.5l3.4-1.3z"/><path d="M12.6 10.6l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z"/></svg>',
  board: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6h6M5 9h4"/></svg>',
  trash: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>',
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>',
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4L13 8z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z"/></svg>',
  x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
};

export function createDirectorStories({ escapeHtml = fallbackEscape, toast = () => {}, fetcher = (...args) => fetch(...args), navigate = null } = {}) {
  const esc = escapeHtml;
  let host = null, controller = null, epoch = 0;
  const s = { items: [], trash: [], story: null, common: [], people: new Map(), angles: new Map(), boards: [], editing: '', history: false, trashOpen: false, creating: false, loading: true, error: '', busy: false, confirmPurge: '' };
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
      voice: Boolean(row.voice), places: (row.places || []).map(place => ({ id: place.id, name: place.name || '', picture: place.pictures?.[0]?.assetId || '' })) }]));
  }
  async function anglesOf(id) { if (s.angles.has(id)) return; s.angles.set(id, null);
    const body = await request('/api/canvas/angles/' + encodeURIComponent(id)).catch(() => null); s.angles.set(id, (body?.pictures || body?.set?.pictures || []).length); paint(); }
  async function load() {
    const mine = ++epoch; s.error = ''; s.editing = ''; s.history = false; s.confirmPurge = '';
    try {
      const id = storyId();
      if (!s.people.size) await loadPeople();
      if (id) { s.story = await request('/api/canvas/stories/' + encodeURIComponent(id)); s.common = (await request('/api/canvas/stories/common-rules').catch(() => null))?.rules || []; for (const row of s.story.cast) void anglesOf(row.characterId);
        if (!s.boards.length) s.boards = (await request('/api/canvas/boards').catch(() => ({ items: [] }))).items || []; }
      else { s.story = null; const data = await request('/api/canvas/stories'); s.items = data.items || []; s.trash = data.trash || []; }
    } catch (error) { if (mine === epoch) s.error = error.message || tr('error'); }
    if (mine === epoch) { s.loading = false; paint(); }
  }
  async function save(set) { if (!s.story || s.busy) return; s.busy = true; paint();
    try { s.story = await request('/api/canvas/stories/' + encodeURIComponent(s.story.id), { set }); s.editing = ''; for (const row of s.story.cast) void anglesOf(row.characterId); }
    catch (error) { report(error); } finally { s.busy = false; paint(); } }

  // --- the list -------------------------------------------------------------------------------------------------------
  const person = id => s.people.get(id);
  const placeOf = (characterId, placeId) => person(characterId)?.places.find(row => row.id === placeId);
  const faces = ids => ids.map(person).filter(row => row?.face).slice(0, 3).map(row => `<img src="${esc(asset(row.face, 'thumbnail'))}" alt="" title="${esc(row.name)}" loading="lazy">`).join('');
  function listMarkup() {
    const cards = s.items.map(item => { const cover = item.places?.[0] ? placeOf(item.places[0].characterId, item.places[0].placeId)?.picture : '', face = item.cast.map(person).find(row => row?.face)?.face;
      const now = item.now, share = item.scenes ? Math.round(item.done / item.scenes * 100) : 0, finished = item.scenes && item.done === item.scenes;
      return `<button type="button" class="ds-card" data-ds="open" data-id="${esc(item.id)}"><span class="ds-cover">${cover || face ? `<img src="${esc(asset(cover || face))}" alt="" loading="lazy">` : `<span class="ds-cover-empty">${I.board}</span>`}${item.genres[0] ? `<span class="ds-genre">${esc(item.genres.slice(0, 2).join(' · '))}</span>` : ''}<span class="ds-faces">${faces(item.cast)}</span></span>
        <span class="ds-card-body"><span class="ds-card-title">${esc(item.title)}${item.working ? `<small>${esc(tr('working'))}</small>` : ''}</span><span class="ds-card-line">${esc(item.logline || tr('noLogline'))}</span>
        <span class="ds-card-meta"><span>${esc(now ? tr('progress', { no: now.no, done: now.done, scenes: now.scenes }) : tr('noEpisodes'))}</span><span class="ds-bar"><i style="width:${share}%"${finished ? ' class="is-done"' : ''}></i></span><span>${esc(when(item.updatedAt))}</span></span></span></button>`; }).join('');
    const make = s.creating ? `<form class="ds-new is-open" data-ds-form="create"><label>${esc(tr('newTitle'))}<input name="title" maxlength="120" placeholder="${esc(tr('newTitleHint'))}" autocomplete="off"></label><span class="ds-row"><button type="button" class="ds-btn" data-ds="create-cancel">${esc(tr('cancel'))}</button><button class="ds-btn is-pri">${esc(tr('create'))}</button></span></form>`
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
  function layersMarkup(story) {
    if (s.editing === 'layers') return `<form class="ds-blk ds-form" id="ds-layers" data-ds-form="layers"><h4>${esc(tr('layers'))}</h4><div class="ds-layers">${story.layers.map(row => `<div class="ds-ly is-${row.key}"><div class="ds-ly-k"><i>${'ABC'[LAYERS.indexOf(row.key)]}</i>${esc(tr('layer_' + row.key))}</div>
      <input name="${row.key}.title" maxlength="120" value="${esc(row.title)}" placeholder="${esc(tr('layerTitleHint_' + row.key))}"><textarea name="${row.key}.items" rows="4" placeholder="${esc(tr('itemsHint'))}">${esc(row.items.join('\n'))}</textarea><input name="${row.key}.when" maxlength="120" value="${esc(row.when)}" placeholder="${esc(tr('whenHint'))}"></div>`).join('')}</div>${formEnd()}</form>`;
    return `<section class="ds-blk" id="ds-layers">${head('layers', tr('layers'))}<div class="ds-layers">${story.layers.map(row => `<div class="ds-ly is-${row.key}"><div class="ds-ly-k"><i>${'ABC'[LAYERS.indexOf(row.key)]}</i>${esc(tr('layer_' + row.key))}</div>
      ${row.title ? `<b>${esc(row.title)}</b>` : `<b class="ds-muted">${esc(tr('layerTitleHint_' + row.key))}</b>`}${row.items.length ? `<ul>${row.items.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}<span class="ds-ly-when">${esc(row.when)}</span></div>`).join('')}</div></section>`;
  }
  // A voice of their own, in the small player the canvas uses.
  const voice = id => person(id)?.voice ? `<div class="ds-voice" data-ds-player><button type="button" class="ds-pl" data-ds="play" aria-label="${esc(tr('play'))}"><span class="ds-on">${I.play}</span><span class="ds-off">${I.pause}</span></button><span class="ds-pl-bar" data-ds-seek><i></i></span><small class="ds-pl-time">${esc(tr('ownVoice'))}</small><audio src="/api/canvas/voices/${esc(encodeURIComponent(id))}" preload="metadata"></audio></div>` : `<div class="ds-voice is-none"><small>${esc(tr('noVoice'))}</small></div>`;
  function castMarkup(story) {
    if (s.editing === 'cast') { const free = [...s.people.values()].filter(row => !story.cast.some(c => c.characterId === row.id) && row.name).sort((a, b) => a.name.localeCompare(b.name));
      return `<form class="ds-blk ds-form" id="ds-cast" data-ds-form="cast"><h4>${esc(tr('cast'))}</h4>${story.cast.map((row, i) => { const p = person(row.characterId) || { name: '?' };
        return `<div class="ds-cast-edit" data-index="${i}"><span class="ds-cast-who">${p.face ? `<img src="${esc(asset(p.face, 'thumbnail'))}" alt="">` : ''}<b>${esc(p.name)}</b><button type="button" class="ds-x" data-ds="cast-drop" data-index="${i}" title="${esc(tr('remove'))}">${I.x}</button></span>
          <div class="ds-grid2"><label>${esc(tr('role'))}<input name="role" maxlength="80" value="${esc(row.role)}" placeholder="${esc(tr('roleHint'))}"></label><label>${esc(tr('want'))}<input name="want" maxlength="400" value="${esc(row.want)}"></label><label>${esc(tr('hide'))}<input name="hide" maxlength="400" value="${esc(row.hide)}"></label><label>${esc(tr('speech'))}<input name="speech" maxlength="400" value="${esc(row.speech)}"></label></div></div>`; }).join('')}
        ${free.length ? `<label class="ds-add">${esc(tr('addPerson'))}<select name="add"><option value="">${esc(tr('choose'))}</option>${free.map(row => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('')}</select></label>` : ''}${formEnd()}</form>`; }
    const cards = story.cast.map(row => { const p = person(row.characterId); if (!p) return `<div class="ds-pc is-gone">${esc(tr('personGone'))}</div>`; const angles = s.angles.get(row.characterId);
      return `<div class="ds-pc">${p.face ? `<img src="${esc(asset(p.face, 'thumbnail'))}" alt="">` : '<span class="ds-face-empty"></span>'}<div class="ds-pc-head"><div class="ds-pc-n"><b>${esc(p.name)}</b><small>${esc([p.age && tr('age', { n: p.age }), p.height && p.height + 'cm', row.role].filter(Boolean).join(' · '))}</small></div>
        <div class="ds-tags">${Number.isFinite(angles) ? `<span>${esc(tr('angles', { n: angles }))}</span>` : ''}<span>${esc(tr('refs', { n: p.refs }))}</span><span>${esc(tr('placesN', { n: p.places.length }))}</span></div></div>
        <dl><dt>${esc(tr('want'))}</dt><dd>${esc(row.want || '—')}</dd><dt>${esc(tr('hide'))}</dt><dd>${esc(row.hide || '—')}</dd><dt>${esc(tr('speech'))}</dt><dd>${esc(row.speech || '—')}</dd></dl>${voice(row.characterId)}</div>`; }).join('');
    return `<section class="ds-blk" id="ds-cast">${head('cast', tr('cast'), `<span class="ds-note">${esc(tr('linked'))}</span>`)}${cards ? `<div class="ds-cast">${cards}</div>` : `<p class="ds-muted">${esc(tr('castEmpty'))}</p>`}</section>`;
  }
  function placesMarkup(story) {
    const all = story.cast.flatMap(row => (person(row.characterId)?.places || []).map(place => ({ ...place, characterId: row.characterId })));
    if (s.editing === 'places') return `<form class="ds-blk ds-form" id="ds-places" data-ds-form="places"><h4>${esc(tr('places'))}</h4>${all.length ? `<div class="ds-place-pick">${all.map(place => `<label class="ds-pick"><input type="checkbox" name="place" value="${esc(place.characterId + '|' + place.id)}"${story.places.some(row => row.characterId === place.characterId && row.placeId === place.id) ? ' checked' : ''}>${place.picture ? `<img src="${esc(asset(place.picture, 'thumbnail'))}" alt="">` : ''}<span>${esc(place.name)}</span></label>`).join('')}</div>` : `<p class="ds-muted">${esc(tr('placesNone'))}</p>`}
      <label>${esc(tr('needs'))}<textarea name="needs" rows="3" placeholder="${esc(tr('needsHint'))}">${esc(story.needs.map(row => row.by ? `${row.name} | ${row.by}` : row.name).join('\n'))}</textarea></label>${formEnd()}</form>`;
    const tiles = story.places.map(row => placeOf(row.characterId, row.placeId)).filter(Boolean).map(place => `<div class="ds-pl-tile">${place.picture ? `<img src="${esc(asset(place.picture))}" alt="" loading="lazy">` : ''}<span>${esc(place.name)}</span></div>`).join('')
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
      ${episode.scenes.length ? episode.scenes.map((scene, i) => `<div class="ds-row${scene.state === 'making' ? ' is-cur' : ''}"><span class="ds-no">${String(i + 1).padStart(2, '0')}</span><span class="ds-tt"><b>${esc(scene.title || tr('untitledScene'))}</b><span>${esc(scene.line)}</span>${scene.memo ? `<small class="ds-memo" title="${esc(tr('memo'))}">${I.edit}<em>${esc(scene.memo)}</em></small>` : ''}</span>
        <span class="ds-beats">${story.tags.filter(tag => scene.beats.includes(tag.key)).map(tagChip).join('')}</span>
        ${scene.canvasId ? `<button type="button" class="ds-open" data-ds="canvas" data-id="${esc(scene.canvasId)}" title="${esc(tr('openCanvas'))}">${I.board}</button>` : '<span class="ds-open-none"></span>'}${stateChip(scene.state)}</div>`).join('') : `<p class="ds-muted ds-pad">${esc(tr('scenesEmpty'))}</p>`}</div></section>`;
  }
  function railMarkup(story) {
    const proposals = (story.proposals || []).filter(row => row.status === 'open'), steps = story.continuity || [];
    return `<aside class="ds-rail"><div class="ds-rh">${esc(tr('proposals'))}</div>${proposals.length ? '' : `<p class="ds-muted ds-small">${esc(tr('proposalsEmpty'))}</p>`}
      <div class="ds-rh">${esc(tr('continuity'))}<small>${esc(tr('continuityAuto'))}</small></div>${steps.length ? '' : `<p class="ds-muted ds-small">${esc(tr('continuityEmpty'))}</p>`}</aside>`;
  }
  const FIELD_NAMES = { title: 'title', working: 'title', genres: 'genres', ratio: 'ratio', minutes: 'minutes', logline: 'logline', intent: 'intent', layers: 'layers', cast: 'cast', places: 'places', needs: 'places', rules: 'rules', tags: 'tags', episodes: 'episodes' };
  function historyMarkup(story) {
    const rows = [...story.history].reverse();
    return `<div class="ds-drawer" data-ds-overlay><div class="ds-drawer-box"><div class="ds-drawer-h"><b>${esc(tr('history'))}</b><button type="button" class="ds-x" data-ds="history">${I.x}</button></div>
      ${rows.length ? rows.map(row => `<div class="ds-hist"><span class="ds-hist-who is-${row.by}">${esc(tr(row.by === 'ai' ? 'byAi' : 'byPerson'))}</span><span class="ds-hist-what"><b>${esc(tr(FIELD_NAMES[row.field] || row.field))}</b>${row.why ? `<small>${esc(/^put back/.test(row.why) ? tr('putBackWhy') : row.why)}</small>` : ''}</span><span class="ds-hist-when">${esc(when(row.at))}</span><button type="button" class="ds-btn" data-ds="put-back" data-id="${esc(row.id)}">${esc(tr('putBack'))}</button></div>`).join('') : `<p class="ds-muted">${esc(tr('historyEmpty'))}</p>`}</div></div>`;
  }
  function bibleMarkup(story) {
    const firstCanvas = story.episodes.flatMap(ep => ep.scenes).find(scene => scene.state !== 'done' && scene.canvasId)?.canvasId || story.episodes.flatMap(ep => ep.scenes).find(scene => scene.canvasId)?.canvasId || '';
    const toc = [['overview', tr('overview')], ['layers', tr('layers')], ['cast', tr('cast'), story.cast.length], ['places', tr('places'), story.places.length + (story.needs.length ? '+' + story.needs.length : '')], ['tags', tr('tags'), story.tags.length], ['rules', tr('rules')], ['common', tr('common')]];
    return `<header class="ds-top"><button type="button" class="ds-crumb" data-ds="list">${I.back}<span>${esc(tr('stories'))}</span></button><span class="ds-sep">›</span><b class="ds-crumb-now">${esc(story.title)}</b><span class="ds-sep">›</span><span class="ds-crumb-sub">${esc(tr('bible'))}</span><span class="ds-grow"></span>
      <button type="button" class="ds-btn" data-ds="history">${I.clock}<span>${esc(tr('history'))}</span></button><button type="button" class="ds-btn is-ai" disabled title="${esc(tr('aiSoon'))}">${I.ai}<span>${esc(tr('askAi'))}</span></button>
      <button type="button" class="ds-btn is-pri" data-ds="canvas" data-id="${esc(firstCanvas)}">${I.board}<span>${esc(tr('openCanvasTop'))}</span></button><button type="button" class="ds-btn ds-icon" data-ds="remove" title="${esc(tr('removeStory'))}">${I.trash}</button></header>
      <div class="ds-bible"><nav class="ds-toc"><div class="ds-toc-h">${esc(tr('bible'))}</div>${toc.map(([key, label, n]) => `<a href="#" data-ds="toc" data-target="ds-${key}"><span>${esc(label)}</span>${n !== undefined && n !== 0 && n !== '0' ? `<small>${esc(String(n))}</small>` : ''}</a>`).join('')}
        <div class="ds-toc-h">${esc(tr('episodes'))}</div>${story.episodes.map(ep => `<a href="#" data-ds="toc" data-target="ds-ep-${ep.no}"><span>${esc(tr('episodeShort', { no: ep.no }))}</span><small>${ep.scenes.length ? `${ep.scenes.filter(sc => sc.state === 'done').length}/${ep.scenes.length}` : esc(tr('planned'))}</small></a>`).join('')}<a href="#" data-ds="episode-add" class="ds-toc-add">${I.plus}<span>${esc(tr('episodeAdd'))}</span></a></nav>
        <div class="ds-body" data-ds-body>${heroMarkup(story)}${overviewMarkup(story)}${layersMarkup(story)}${castMarkup(story)}${placesMarkup(story)}${tagsMarkup(story)}${rulesMarkup(story, 'rules')}${rulesMarkup(story, 'common')}${story.episodes.map((ep, i) => episodeMarkup(story, ep, i)).join('')}</div>${railMarkup(story)}</div>${s.history ? historyMarkup(story) : ''}`;
  }
  function paint() {
    if (!host) return; const body = host.querySelector('[data-ds-body]'), keep = body ? body.scrollTop : 0;
    host.innerHTML = `<div class="ds">${s.loading ? `<p class="ds-muted ds-pad">${esc(tr('loading'))}</p>` : s.error ? `<div class="ds-error"><p>${esc(s.error)}</p><button type="button" class="ds-btn" data-ds="list">${esc(tr('backToList'))}</button></div>` : s.story ? bibleMarkup(s.story) : listMarkup()}</div>`;
    const next = host.querySelector('[data-ds-body]'); if (next) next.scrollTop = keep;
    host.querySelector('[data-ds-form] input:not([type=checkbox]), [data-ds-form] textarea')?.focus({ preventScroll: true });
  }

  // --- what a form says, as a change -----------------------------------------------------------------------------------
  function submit(form) {
    const story = s.story, kind = form.dataset.dsForm, get = name => form.elements.namedItem(name);
    if (kind === 'create') { const title = get('title').value.trim(); if (!title) return; s.busy = true; void request('/api/canvas/stories', { title }).then(made => { s.creating = false; go(made.id); }).catch(report).finally(() => { s.busy = false; }); return; }
    if (kind === 'hero') return void save({ title: get('title').value, genres: get('genres').value.split(',').map(row => row.trim()).filter(Boolean), ratio: get('ratio').value, minutes: Number(get('minutes').value), working: get('working').checked });
    if (kind === 'overview') return void save({ logline: get('logline').value.trim(), intent: get('intent').value.trim() });
    if (kind === 'layers') return void save({ layers: LAYERS.map(key => ({ key, title: get(key + '.title').value.trim(), items: lines(get(key + '.items').value), when: get(key + '.when').value.trim() })) });
    if (kind === 'cast') { const cast = [...form.querySelectorAll('.ds-cast-edit')].map(row => { const was = story.cast[Number(row.dataset.index)]; const v = name => row.querySelector(`[name="${name}"]`).value.trim();
        return { characterId: was.characterId, role: v('role'), want: v('want'), hide: v('hide'), speech: v('speech') }; }); const add = get('add')?.value; if (add) cast.push({ characterId: add });
      return void save({ cast }); }
    if (kind === 'places') { const places = [...form.querySelectorAll('input[name="place"]:checked')].map(input => { const [characterId, placeId] = input.value.split('|'); return { characterId, placeId }; });
      const needs = lines(get('needs').value).map(row => { const [name, by = ''] = row.split('|').map(part => part.trim()); return { name, by }; }); return void save({ places, needs }); }
    if (kind === 'rules') return void save({ rules: lines(get('rules').value) });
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
    if (name === 'edit') { s.editing = target.dataset.key; return paint(); }
    if (name === 'edit-cancel') { s.editing = ''; return paint(); }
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
    if (name === 'play') { const box = target.closest('[data-ds-player]'), audio = box.querySelector('audio'); for (const other of host.querySelectorAll('[data-ds-player] audio')) if (other !== audio) other.pause(); if (audio.paused) void audio.play().catch(() => {}); else audio.pause(); }
  }

  function mount(element) {
    host = element; controller = new AbortController(); const options = { signal: controller.signal };
    host.addEventListener('click', event => { const target = event.target.closest('[data-ds]'); if (!target || target.disabled) { if (event.target.matches('[data-ds-overlay]')) { s.history = false; paint(); } return; } event.preventDefault(); void Promise.resolve(act(target.dataset.ds, target)).catch(report); }, options);
    host.addEventListener('submit', event => { event.preventDefault(); submit(event.target); }, options);
    host.addEventListener('keydown', event => { if (event.key === 'Escape') { if (s.history) { s.history = false; paint(); } else if (s.editing) { s.editing = ''; paint(); } else if (s.creating) { s.creating = false; paint(); } } }, options);
    host.addEventListener('pointerdown', event => { const bar = event.target.closest('[data-ds-seek]'); if (bar) { seeking = bar; seekAt(bar, event.clientX); } }, options);
    globalThis.addEventListener('pointermove', event => { if (seeking) { if (event.buttons === 0) seeking = null; else seekAt(seeking, event.clientX); } }, options);
    globalThis.addEventListener('pointerup', () => { seeking = null; }, options);
    for (const type of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'ended']) host.addEventListener(type, event => { const box = event.target?.closest?.('[data-ds-player]'); if (box) showPlayer(box); }, { ...options, capture: true });
    globalThis.addEventListener('hashchange', () => { if (String(globalThis.location.hash).startsWith('#director/stories')) void load(); }, options);
    s.loading = true; paint(); void load();
  }
  function unmount() { ++epoch; controller?.abort(); controller = null; host = null; }
  return { mount, unmount };
}
