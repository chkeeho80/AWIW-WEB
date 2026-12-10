// Film: the direct editing screen. The film work lives on the server
// (/api/film); this screen edits its story, cast, locations, scenes and shots,
// starts generation and shows each shot's takes.
import { renameInPlace } from './rename-in-place.js';
import { t } from './i18n.js';
import './locales/composer-film.js';
import { createFilmCanvas, filmCanvasText } from './film-canvas.js';
import { newComposerEnvironment } from './composer-execution-environment.js';

const tr = (key, values) => t('composerFilm.' + key, values);
const copy = value => JSON.parse(JSON.stringify(value));
const opaque = value => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const uid = () => globalThis.crypto.randomUUID();
const ACTIVE = new Set(['preparing', 'speaking', 'generating', 'assembling', 'stopping']);
const clock = value => { const seconds = Math.max(0, Math.round(Number(value) || 0)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
export const safeFilmUrl = value => typeof value === 'string' && /^\/api\/(?:film|comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
// Face first, then the whole figure, so a shot keeps both identity and build.
const REFERENCE_VIEWS = ['front', 'portrait', 'fullbody', 'fullBody', 'bodyFront', 'profileLeft', 'profileRight', 'threeQuarterLeft', 'threeQuarterRight'];

export function createFilmComposer({ escapeHtml = fallbackEscape, toast = () => {}, navigate = () => {}, fetcher = (...args) => fetch(...args), storage, pollMs = 2500 } = {}) {
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  const esc = escapeHtml;
  const state = { works: [], work: null, environments: [], catalog: null, voices: [], options: null, shotId: '', collapsed: new Set(), loading: false, task: '', error: '', dirty: false, saving: false, playing: null };
  let host = null, controller = null, timer = null, saveTimer = null, savePromise = null, epoch = 0, editVersion = 0, statusKey = '', dialog = null, picker = null;
  try { state.activeId = storage?.getItem('awiw.composer.film.v1') || ''; } catch { state.activeId = ''; }
  // The canvas is the film's main view; the list editor stays one switch away.
  try { state.view = storage?.getItem('awiw.composer.film.view') === 'list' ? 'list' : 'canvas'; } catch { state.view = 'canvas'; }

  const request = async (path, body) => {
    const response = await fetcher(path, { signal: controller?.signal, method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error?.message || data.error || tr('error')), { status: response.status, code: data.error?.code });
    return data;
  };
  const workPath = (suffix = '') => '/api/film/works/' + encodeURIComponent(state.work.id) + suffix;
  const busy = () => Boolean(state.task) || ACTIVE.has(state.work?.execution?.status) || ACTIVE.has(state.work?.operation?.status);
  const execution = id => state.work?.execution?.shots?.find(row => row.id === id);
  const allShots = () => (state.work?.scenes || []).flatMap(scene => scene.shots.map(shot => ({ scene, shot })));
  const findShot = id => allShots().find(row => row.shot.id === id);
  const maxSeconds = () => state.work?.limits?.maxShotSeconds || 15;
  const remember = () => { try { storage?.setItem('awiw.composer.film.v1', state.work?.id || ''); } catch {} };

  // ---- markup helpers ----------------------------------------------------
  const button = (action, label, { value = '', primary = false, small = true, disabled = false, quiet = false } = {}) =>
    `<button type="button" class="button${primary ? ' primary' : ''}${small ? ' cf-small' : ''}${quiet ? ' cf-quiet' : ''}" data-cf-action="${action}"${value ? ` data-value="${esc(value)}"` : ''}${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  const input = (path, label, value, { type = 'text', placeholder = '', attributes = '', rows = 0 } = {}) => `<label class="field"><span>${esc(label)}</span>${rows
    ? `<textarea data-cf-path="${esc(path)}" rows="${rows}" placeholder="${esc(placeholder)}" ${attributes}>${esc(value ?? '')}</textarea>`
    : `<input data-cf-path="${esc(path)}" type="${type}" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}" ${attributes}>`}</label>`;
  const select = (path, label, value, choices, attributes = '') => `<label class="field"><span>${esc(label)}</span><select data-cf-path="${esc(path)}" ${attributes}>${choices.map(([id, name]) => `<option value="${esc(id)}"${id === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
  const chip = (status) => `<span class="cf-chip" data-tone="${esc(status)}">${esc(tr('status_' + status))}</span>`;
  const thumbnail = assetId => opaque(assetId) ? `<img src="/api/gallery/images/${encodeURIComponent(assetId)}/thumbnail" alt="" loading="lazy">` : '';
  // A recorded voice (cloned for every line) is listed beside the preset speakers.
  const voiceValue = voice => voice?.presetId ? 'clone:' + voice.presetId : voice?.voice || '';
  const voiceChoices = voice => { const current = voiceValue(voice), names = [...new Set([...(state.voices || []), ...(current && !current.startsWith('clone:') ? [current] : [])])];
    return [['', tr('voiceNone')], ...(state.voicePresets || []).map(preset => ['clone:' + preset.id, `${preset.name} · ${tr('voiceRecorded')}`]), ...names.map(name => [name, name])]; };
  const title = (key, extra = '') => `<div class="cf-heading"><h2>${esc(tr(key))}</h2>${extra}</div>`;

  function shell() {
    return `<section class="cf-workspace"><header class="cf-toolbar"><div class="cf-title"><h1 data-cf-name></h1><span class="cf-muted" data-cf-save></span></div><div class="cf-actions">${button('new', tr('newFilm'))}${button('open', tr('open'))}${button('rename', tr('rename'))}${button('view', filmCanvasText('viewList'))}${button('legacy', tr('legacy'), { quiet: true })}</div></header>`
      + `<div class="cf-empty" data-cf-empty hidden></div><section class="fc" data-cf-canvas hidden></section><div class="cf-body" data-cf-body hidden><section class="cf-card cf-timeline" data-cf-timeline></section>`
      + `<div class="cf-columns"><aside class="cf-column cf-left" data-cf-left></aside><section class="cf-column cf-center" data-cf-center></section><aside class="cf-column cf-right" data-cf-inspector></aside></div></div>`
      + `<p class="cf-error" data-cf-error role="alert" hidden></p><footer class="cf-dock" data-cf-dock></footer><div data-cf-dialogs></div></section>`;
  }
  function leftMarkup() {
    const work = state.work, locked = busy() ? 'disabled' : '', recipes = state.catalog?.recipes || [];
    const cast = work.cast.map(row => `<article class="cf-row" data-cast="${esc(row.id)}"><div class="cf-row-head">${thumbnail(row.references[0]?.assetId)}<div><strong>${esc(row.name)}</strong><span class="cf-muted">${esc(tr('pictures', { count: row.references.length }))}</span></div>${button('del-cast', tr('remove'), { value: row.id, quiet: true, disabled: busy() })}</div>`
      + input(`cast.${row.id}.description`, tr('description'), row.description, { placeholder: tr('descriptionPlaceholder'), attributes: locked })
      + `<div class="cf-grid2">${select(`cast.${row.id}.voice.voice`, tr('voice'), voiceValue(row.voice), voiceChoices(row.voice), locked)}${input(`cast.${row.id}.voice.instruction`, tr('voiceDirection'), row.voice?.instruction || '', { attributes: locked })}</div></article>`).join('');
    const locations = work.locations.map(row => `<article class="cf-row" data-location="${esc(row.id)}"><div class="cf-row-head">${thumbnail(row.references[0]?.assetId) || `<span class="cf-nopic">${esc(tr('noPicture'))}</span>`}<div class="cf-grow">${input(`locations.${row.id}.name`, tr('locationName'), row.name, { attributes: locked })}</div></div>`
      + input(`locations.${row.id}.description`, tr('locationDescription'), row.description, { placeholder: tr('locationPlaceholder'), rows: 2, attributes: locked })
      + `<div class="cf-actions">${button('pick-location', tr('choosePicture'), { value: row.id, disabled: busy() })}${button('del-location', tr('remove'), { value: row.id, quiet: true, disabled: busy() })}</div></article>`).join('');
    return `<section class="cf-card">${title('story')}${input('story.logline', tr('logline'), work.story.logline, { rows: 2, attributes: locked })}${input('story.synopsis', tr('synopsis'), work.story.synopsis, { rows: 4, attributes: locked })}${input('story.style', tr('style'), work.story.style, { rows: 2, placeholder: tr('stylePlaceholder'), attributes: locked })}${input('story.language', tr('language'), work.story.language, { attributes: locked })}</section>`
      + `<section class="cf-card">${title('cast', button('add-cast', tr('addCast'), { disabled: busy() }))}${cast || `<p class="cf-muted">${esc(tr('castEmpty'))}</p>`}</section>`
      + `<section class="cf-card">${title('locations', button('add-location', tr('addLocation'), { disabled: busy() }))}${locations}</section>`
      + `<section class="cf-card">${title('sound')}${select('sound.dialogue', tr('dialogue'), work.sound.dialogue, ['voice', 'native', 'narration'].map(id => [id, tr('dialogue_' + id)]), locked)}`
      + `<label class="cf-check"><input type="checkbox" data-cf-path="sound.ambience" ${work.sound.ambience ? 'checked' : ''} ${locked}><span>${esc(tr('ambience'))}</span></label>`
      + `${select('sound.narrator.voice', tr('narrator'), voiceValue(work.sound.narrator), voiceChoices(work.sound.narrator), locked)}<div class="cf-grid2">${input('sound.musicVolumeDb', tr('musicVolume'), work.sound.musicVolumeDb, { type: 'number', attributes: `min="-40" max="0" step="1" ${locked}` })}${input('sound.duckDb', tr('duck'), work.sound.duckDb, { type: 'number', attributes: `min="-30" max="0" step="1" ${locked}` })}</div></section>`
      + `<section class="cf-card">${title('video')}${select('settings.recipeId', tr('model'), work.settings.recipeId, (recipes.length ? recipes : [{ id: work.settings.recipeId }]).filter(row => row.supportsReferenceImages !== false || row.id === work.settings.recipeId).map(row => [row.id, row.name || row.id]), locked)}`
      + `<div class="cf-grid3">${input('settings.width', tr('width'), work.settings.width, { type: 'number', attributes: `step="32" ${locked}` })}${input('settings.height', tr('height'), work.settings.height, { type: 'number', attributes: `step="32" ${locked}` })}${input('settings.fps', tr('fps'), work.settings.fps, { type: 'number', attributes: locked })}</div></section>`;
  }
  function shotMarkup(scene, shot, index, sceneIndex) {
    const work = state.work, row = execution(shot.id), locked = busy() ? 'disabled' : '', base = `scenes.${scene.id}.shots.${shot.id}`, status = row?.status || 'pending';
    const framings = [['', tr('any')], ...(state.options?.framings || []).map(id => [id, id])], movements = [['', tr('any')], ...(state.options?.movements || []).map(id => [id, id])];
    const speakers = [['', tr('noLine')], ...work.cast.map(member => [member.id, member.name]), ['narrator', tr('narratorName')]];
    const members = work.cast.map(member => `<label class="cf-castchip"><input type="checkbox" data-cf-cast="${esc(shot.id)}" value="${esc(member.id)}" ${shot.castIds.includes(member.id) ? 'checked' : ''} ${locked}><span>${esc(member.name)}</span></label>`).join('');
    return `<article class="cf-shot${state.shotId === shot.id ? ' is-selected' : ''}" data-shot="${esc(shot.id)}"><header class="cf-shot-head" data-cf-action="select-shot" data-value="${esc(shot.id)}"><strong>${esc(`${sceneIndex + 1}-${index + 1}`)}</strong><span data-cf-chip>${chip(status)}</span><span class="cf-muted cf-mono">${esc(shot.duration + 's')}</span><span class="cf-grow"></span>`
      + `${button('shot-up', '↑', { value: shot.id, quiet: true, disabled: busy() })}${button('shot-down', '↓', { value: shot.id, quiet: true, disabled: busy() })}${button('dup-shot', tr('duplicateShot'), { value: shot.id, quiet: true, disabled: busy() })}${button('del-shot', tr('deleteShot'), { value: shot.id, quiet: true, disabled: busy() })}${button('gen-shot', tr(row?.takes?.length ? 'retakeShot' : 'generateShot'), { value: shot.id, primary: true, disabled: busy() })}</header>`
      + `<div class="cf-shot-body">${input(base + '.prompt', tr('prompt'), shot.prompt, { rows: 3, placeholder: tr('promptPlaceholder'), attributes: locked })}`
      + `<div class="cf-castrow">${members}</div><div class="cf-grid4">${input(base + '.duration', tr('duration'), shot.duration, { type: 'number', attributes: `min="2" max="${maxSeconds()}" step="0.5" ${locked}` })}${select(base + '.framing', tr('framing'), shot.framing, framings, locked)}${select(base + '.movement', tr('movement'), shot.movement, movements, locked)}`
      + `${select(base + '.continuity', tr('continuity'), shot.continuity, index ? [['cut', tr('continuity_cut')], ['continue', tr('continuity_continue')], ['return', tr('continuity_return')]] : [['cut', tr('continuity_cut')]], locked)}</div>`
      + `<div class="cf-line"><div class="cf-grid3">${select(base + '.line.speaker', tr('line'), shot.line?.speaker || '', speakers, locked)}${input(base + '.line.direction', tr('lineDirection'), shot.line?.direction || '', { attributes: `${shot.line ? '' : 'disabled'} ${locked}` })}${select(base + '.sound', tr('shotSound'), shot.sound, (state.options?.shotSounds || ['auto']).map(id => [id, tr('sound_' + id)]), locked)}</div>`
      + `${shot.line ? input(base + '.line.text', tr('lineText'), shot.line.text, { rows: 2, attributes: `maxlength="600" ${locked}` }) : ''}</div></div></article>`;
  }
  function centerMarkup() {
    const work = state.work, locked = busy() ? 'disabled' : '';
    const scenes = work.scenes.map((scene, sceneIndex) => { const closed = state.collapsed.has(scene.id), base = `scenes.${scene.id}`, seconds = scene.shots.reduce((sum, shot) => sum + shot.duration, 0);
      const music = scene.music ? `<span class="cf-muted">♪ ${esc(scene.music.name || scene.music.assetId.slice(0, 14))}</span>${button('clear-music', tr('remove'), { value: scene.id, quiet: true, disabled: busy() })}` : '';
      return `<section class="cf-card cf-scene" data-scene="${esc(scene.id)}"><header class="cf-scene-head"><button type="button" class="cf-toggle" data-cf-action="toggle-scene" data-value="${esc(scene.id)}" aria-label="${esc(tr(closed ? 'expand' : 'collapse'))}">${closed ? '▸' : '▾'}</button><strong>${esc(tr('scene', { number: sceneIndex + 1 }))}</strong><input class="cf-scene-title" data-cf-path="${base}.title" value="${esc(scene.title)}" placeholder="${esc(tr('sceneTitle'))}" ${locked}><span class="cf-muted cf-mono">${scene.shots.length} · ${clock(seconds)}</span>`
        + `${button('scene-up', '↑', { value: scene.id, quiet: true, disabled: busy() })}${button('scene-down', '↓', { value: scene.id, quiet: true, disabled: busy() })}${button('play-scene', tr('playScene'), { value: scene.id, quiet: true })}${button('gen-scene', tr('generateScene'), { value: scene.id, disabled: busy() || !scene.shots.length })}${button('del-scene', tr('deleteScene'), { value: scene.id, quiet: true, disabled: busy() })}</header>`
        + (closed ? '' : `<div class="cf-scene-meta">${input(base + '.summary', tr('summary'), scene.summary, { rows: 2, attributes: locked })}<div class="cf-grid3">${select(base + '.locationId', tr('location'), scene.locationId || '', [['', tr('noLocation')], ...work.locations.map(row => [row.id, row.name])], locked)}${input(base + '.time', tr('time'), scene.time, { placeholder: tr('timePlaceholder'), attributes: locked })}${input(base + '.mood', tr('mood'), scene.mood, { attributes: locked })}</div>`
          + `${input(base + '.wardrobe', tr('wardrobe'), scene.wardrobe, { placeholder: tr('wardrobePlaceholder'), attributes: locked })}${input(base + '.blocking', tr('blocking'), scene.blocking || '', { placeholder: tr('blockingPlaceholder'), attributes: locked })}<div class="cf-actions"><span class="cf-muted">${esc(tr('music'))}</span>${music}${button('pick-music', tr('chooseMusic'), { value: scene.id, disabled: busy() })}</div></div>`
          + `<div class="cf-shots">${scene.shots.map((shot, index) => shotMarkup(scene, shot, index, sceneIndex)).join('')}</div><div class="cf-actions">${button('add-shot', tr('addShot'), { value: scene.id, disabled: busy() })}</div>`) + `</section>`; }).join('');
    return `${scenes}<div class="cf-actions cf-addscene">${button('add-scene', tr('addScene'), { disabled: busy(), small: false })}</div>`;
  }
  function timelineMarkup() {
    const work = state.work, total = work.duration || 1;
    return `<div class="cf-tl-head"><strong>${esc(work.name)}</strong><span class="cf-muted cf-mono">${clock(work.duration)} · ${work.scenes.length} / ${allShots().length}</span></div><div class="cf-tl-track">${work.scenes.map((scene, index) => { const seconds = scene.shots.reduce((sum, shot) => sum + shot.duration, 0);
      return seconds ? `<div class="cf-tl-scene" style="flex:${(seconds / total).toFixed(5)} 1 0" title="${esc(`${index + 1}. ${scene.title}`)}"><span class="cf-tl-label">${index + 1}</span><div class="cf-tl-shots">${scene.shots.map(shot => `<button type="button" class="cf-tl-shot${state.shotId === shot.id ? ' is-selected' : ''}" style="flex:${shot.duration} 1 0" data-tone="${esc(execution(shot.id)?.status || 'pending')}" data-cf-action="select-shot" data-value="${esc(shot.id)}" aria-label="${esc(shot.title || shot.id)}"></button>`).join('')}</div></div>` : ''; }).join('')}</div>`;
  }
  function inspectorMarkup() {
    const found = findShot(state.shotId), row = found && execution(found.shot.id);
    if (!found) return `<section class="cf-card">${title('inspector')}<p class="cf-muted">${esc(tr('noShot'))}</p></section>${filmsMarkup()}`;
    const url = safeFilmUrl(state.playing?.url || row?.url), takes = (row?.takes || []).filter(take => take.status === 'complete' && safeFilmUrl(take.url));
    return `<section class="cf-card">${title('inspector', `<span data-cf-chip-inspector>${chip(row?.status || 'pending')}</span>`)}<div class="cf-stage">${url ? `<video data-cf-video src="${esc(url)}" controls playsinline preload="metadata"></video>` : `<p class="cf-muted">${esc(tr('noTake'))}</p>`}</div>`
      + (row?.error ? `<p class="cf-error">${esc(row.error)}</p>` : '')
      + (row?.review ? `<div class="cf-review" data-tone="${esc(row.review.status)}"><strong>${esc(tr('review_' + row.review.status))}</strong>${row.review.issues.map(item => `<span>${esc(tr('issue_' + item.code) === 'composerFilm.issue_' + item.code ? item.text : tr('issue_' + item.code))}</span>`).join('')}</div>` : '')
      + (row?.speech ? `<div class="cf-speech"><span class="cf-muted">${esc(tr('speech'))}</span>${row.speech.status === 'ready' && safeFilmUrl(row.speech.url) ? `<audio controls preload="none" src="${esc(row.speech.url)}?v=${encodeURIComponent(String(row.speech.duration))}"></audio>` : `<span class="cf-muted">${esc(tr('speechMissing'))}</span>`}</div>${row.speech.ok === false ? `<p class="cf-review" data-tone="flagged">${esc(tr('speechUnclear', { heard: row.speech.heard || '' }))}</p>` : ''}` : '')
      + `<h3>${esc(tr('takes'))}</h3><div class="cf-takes">${takes.length ? takes.map(take => `<div class="cf-take${take.promptId === row.selectedCandidateId ? ' is-current' : ''}"><button type="button" class="cf-take-play" data-cf-action="play-take" data-value="${esc(take.url)}">▶ ${esc(tr('take', { number: take.takeNumber ?? '' }))}</button>${take.promptId === row.selectedCandidateId ? `<span class="cf-muted">${esc(tr('usingTake'))}</span>` : button('use-take', tr('useTake'), { value: take.promptId, disabled: busy() })}</div>`).join('') : `<p class="cf-muted">${esc(tr('noTake'))}</p>`}</div></section>${filmsMarkup()}`;
  }
  function filmsMarkup() {
    const films = state.work?.execution?.films || [];
    return films.length ? `<section class="cf-card">${title('savedFilms')}${films.map(film => `<div class="cf-take${film.current ? ' is-current' : ''}"><span class="cf-mono">${esc(film.finishedAt ? new Date(film.finishedAt).toLocaleString() : '')}</span>${opaque(film.assetId) ? `<a class="button cf-small" href="/api/gallery/images/${encodeURIComponent(film.assetId)}/file" target="_blank" rel="noopener">▶</a>${button('open-film', tr('openInLibrary'), { value: film.assetId, quiet: true })}` : ''}</div>`).join('')}</section>` : '';
  }
  function dockMarkup() {
    const work = state.work, running = busy(), operation = work?.operation, progress = work?.execution?.progress || { completed: 0, total: 0 };
    const phase = operation?.phase && tr('phase_' + operation.phase) !== 'composerFilm.phase_' + operation.phase ? tr('phase_' + operation.phase) : '';
    const label = !work ? '' : work.execution?.status === 'stopping' ? tr('stopping') : running ? phase || tr('phase_preparing') : phase || tr('ready');
    return work ? `<div class="cf-dock-status"><strong>${esc(label)}</strong><span class="cf-muted cf-mono">${esc(tr('progress', { done: progress.completed, total: progress.total, duration: clock(work.duration) }))}</span>${progress.total ? `<progress value="${progress.completed}" max="${progress.total}"></progress>` : ''}</div>`
      + `<div class="cf-actions">${button('stop', tr('stop'), { small: false, disabled: !running })}${button('gen-all', tr('generateAll'), { small: false, disabled: running || !progress.total })}${button('save-film', tr('saveFilm'), { small: false, primary: true, disabled: running || !progress.total || progress.completed < progress.total })}</div>` : '';
  }

  // ---- painting ----------------------------------------------------------
  const keys = {};
  const once = (name, key, render) => { if (keys[name] === key) return; keys[name] = key; render(); };
  const region = name => host.querySelector(`[data-cf-${name}]`);
  const canvas = createFilmCanvas({ esc, button, input, select, request, workPath, getWork: () => state.work, getOptions: () => state.options, busy, dirty: () => state.dirty || state.saving, flush: () => flush(), report: problem => report(problem), act: (name, value) => action(name, value),
    reload: async () => { const own = epoch, id = state.work?.id; if (!id) return; const data = await request(workPath()); if (own === epoch && state.work?.id === id && !state.dirty) { state.work = data; paintStatus(); } } });
  function paintStatus() {
    if (!host || !state.work) return;
    if (state.view === 'canvas') { canvas.render(); region('error').hidden = !state.error; region('error').textContent = state.error || ''; region('save').textContent = state.saving ? tr('saving') : state.dirty ? '' : tr('saved'); return; }
    const work = state.work, shots = work.execution?.shots || [];
    once('timeline', JSON.stringify([work.name, work.duration, state.shotId, shots.map(row => [row.id, row.status]), work.scenes.map(scene => scene.shots.map(shot => shot.duration))]), () => { region('timeline').innerHTML = timelineMarkup(); });
    for (const row of shots) { const node = host.querySelector(`[data-shot="${row.id}"] [data-cf-chip]`); if (node && node.dataset.status !== row.status) { node.dataset.status = row.status; node.innerHTML = chip(row.status); } }
    const selected = execution(state.shotId);
    once('inspector', JSON.stringify([state.shotId, selected, state.playing?.url, work.execution?.films, busy()]), () => { region('inspector').innerHTML = inspectorMarkup(); });
    once('dock', JSON.stringify([work.operation, work.execution?.progress, work.execution?.status, work.duration, busy()]), () => { region('dock').innerHTML = dockMarkup(); });
    const error = state.error || (!busy() && ['failed', 'interrupted'].includes(work.operation?.status) ? work.operation.error : '');
    region('error').hidden = !error; region('error').textContent = error || '';
    region('save').textContent = state.saving ? tr('saving') : state.dirty ? '' : tr('saved');
  }
  function paint() {
    if (!host) return;
    const work = state.work; region('name').textContent = work?.name || tr('title');
    const onCanvas = state.view === 'canvas', toggle = host.querySelector('.cf-toolbar [data-cf-action="view"]');
    region('body').hidden = !work || onCanvas; region('canvas').hidden = !work || !onCanvas; region('dock').hidden = Boolean(work) && onCanvas; region('empty').hidden = Boolean(work);
    if (toggle) { toggle.textContent = filmCanvasText(onCanvas ? 'viewList' : 'viewCanvas'); toggle.disabled = !work; }
    for (const node of host.querySelectorAll('.cf-toolbar [data-cf-action="rename"]')) node.disabled = !work || busy();
    if (!work) { region('empty').innerHTML = state.loading ? `<p class="cf-muted">${esc(tr('loading'))}</p>` : `<h2>${esc(tr('emptyTitle'))}</h2><p class="cf-muted">${esc(tr('emptyHelp'))}</p><div class="cf-actions">${button('new', tr('newFilm'), { primary: true, small: false })}${state.works.length ? button('open', tr('open'), { small: false }) : ''}</div>`;
      region('dock').innerHTML = ''; region('error').hidden = !state.error; region('error').textContent = state.error; return; }
    if (onCanvas) { for (const key of Object.keys(keys)) delete keys[key]; canvas.render(true); paintStatus(); return; }
    region('left').innerHTML = leftMarkup(); region('center').innerHTML = centerMarkup();
    for (const key of Object.keys(keys)) delete keys[key];
    paintStatus();
  }
  const report = problem => { if (problem?.name === 'AbortError') return; state.error = problem?.message || tr('error'); toast(state.error, { kind: 'error' }); if (state.work) paintStatus(); else paint(); };

  // ---- saving ------------------------------------------------------------
  const payload = () => { const work = state.work; return { revision: work.revision, name: work.name, settings: work.settings, story: work.story, sound: work.sound, cast: work.cast, locations: work.locations,
    scenes: work.scenes.map(scene => ({ ...scene, music: scene.music ? { assetId: scene.music.assetId, volumeDb: scene.music.volumeDb || 0 } : null })) }; };
  const adopt = data => { const work = state.work; for (const key of ['revision', 'execution', 'duration', 'limits', 'operation', 'updatedAt', 'reels']) work[key] = data[key]; };
  function edited() { editVersion++; state.dirty = true; state.error = ''; clearTimeout(saveTimer); saveTimer = setTimeout(() => void flush().catch(report), 700); if (host) region('save').textContent = ''; }
  async function flush() {
    clearTimeout(saveTimer); if (savePromise) await savePromise.catch(() => {});
    if (!state.dirty || !state.work) return;
    const own = epoch, version = editVersion, id = state.work.id; state.saving = true; if (host) paintStatus();
    savePromise = (async () => {
      try { const data = await request(workPath(), payload()); if (own !== epoch || state.work?.id !== id) return;
        adopt(data); if (version === editVersion) state.dirty = false;
      } catch (problem) {
        if (own === epoch && problem.code === 'film_stale') { state.dirty = false; toast(tr('conflict')); await activate(id); return; }
        throw problem;
      } finally { state.saving = false; savePromise = null; if (own === epoch && host && state.work) paintStatus(); }
    })();
    await savePromise; if (state.dirty && own === epoch) await flush();
  }

  // ---- loading -----------------------------------------------------------
  async function loadCatalog() {
    if (!state.work) return;
    try { state.catalog = await request(`/api/comfy/environments/${encodeURIComponent(state.work.environmentId)}/video/catalog`); } catch { state.catalog = null; }
  }
  async function refresh() {
    const own = epoch; state.loading = true; paint();
    const [works, options, voices, environments] = await Promise.allSettled([request('/api/film/works'), request('/api/film/options'), request('/api/voice/catalog'), request('/api/comfy/environments')]);
    if (own !== epoch) return;
    if (works.status === 'fulfilled') state.works = works.value.items || []; else state.error = works.reason.message;
    if (options.status === 'fulfilled') state.options = options.value;
    if (environments.status === 'fulfilled') state.environments = environments.value.items || [];
    if (voices.status === 'fulfilled') { const catalog = voices.value, profiles = [catalog.tts, ...(Array.isArray(catalog.ttsModels) ? catalog.ttsModels : [])].filter(Boolean);
      state.voices = [...new Set(profiles.flatMap(profile => (profile.voices || []).map(item => typeof item === 'string' ? item : item?.id)).filter(Boolean))];
      state.voicePresets = (catalog.voicePresets || []).filter(preset => preset?.ready && opaque(preset.id)).map(preset => ({ id: preset.id, name: preset.name || preset.id })); }
    state.loading = false; paint();
  }
  async function activate(id) {
    if (!opaque(id)) return; await flush().catch(() => {});
    const own = epoch; state.loading = true;
    try { const data = await request('/api/film/works/' + encodeURIComponent(id)); if (own !== epoch) return;
      state.work = data; state.dirty = false; state.error = ''; state.playing = null; state.shotId = allShots()[0]?.shot.id || ''; remember(); canvas.reset(); await loadCatalog();
    } catch (problem) { if (problem.status === 404) { state.work = null; remember(); } else throw problem; }
    finally { if (own === epoch) { state.loading = false; paint(); if (state.view === 'canvas') void canvas.tick(); } }
  }
  async function createWork() {
    if (!state.environments.length) throw new Error(tr('noEnvironment'));
    const binding = newComposerEnvironment(state.environments);
    let catalog = null; try { catalog = await request(`/api/comfy/environments/${encodeURIComponent(binding.environmentId)}/video/catalog`); } catch {}
    const recipes = catalog?.recipes || [], recipe = recipes.find(row => row.id === 'fasth3-omni') || recipes.find(row => row.supportsReferenceImages) || { id: 'fasth3-omni', defaults: {} };
    const data = await request('/api/film/works', { name: tr('untitled'), environmentId: binding.environmentId, ...(binding.executionBinding ? { executionBinding: binding.executionBinding } : {}),
      settings: { ...copy(recipe.defaults || {}), recipeId: recipe.id, width: 1344, height: 768, fps: 24, output: { ...copy(recipe.defaults?.output || {}), format: 'mp4', folder: 'AWIW/Film' } },
      scenes: [{ title: '', shots: [] }] });
    state.works = [{ id: data.id, name: data.name, updatedAt: data.updatedAt, scenes: 1, shots: 0, duration: 0 }, ...state.works];
    state.work = data; state.catalog = catalog; state.dirty = false; state.shotId = ''; remember(); canvas.reset(); paint(); if (state.view === 'canvas') void canvas.tick();
  }
  async function poll() {
    // The canvas reads the clip state on every tick, whoever started the operation.
    if (host && state.work && state.view === 'canvas') void canvas.tick();
    if (!host || !state.work || state.dirty || state.saving || state.task || !busy()) return;
    const own = epoch, id = state.work.id;
    try { const data = await request(workPath()); if (own !== epoch || state.work?.id !== id || state.dirty) return;
      const before = busy(), shape = JSON.stringify(state.work.scenes); state.work = data;
      if (before !== busy() || shape !== JSON.stringify(data.scenes)) paint(); else paintStatus();
    } catch (problem) { if (problem.name !== 'AbortError') state.error = problem.message; }
  }
  async function command(suffix, body = {}) {
    await flush(); const own = epoch; state.task = suffix; state.error = ''; paintStatus();
    try { const data = await request(workPath(suffix), { revision: state.work.revision, ...body }); if (own === epoch) { state.work = data; state.playing = null; } }
    finally { if (own === epoch) { state.task = ''; paint(); } }
  }

  // ---- edits -------------------------------------------------------------
  const emptyVoice = () => ({ modelId: '', voice: '', language: '', instruction: '', seed: 0 });
  function setPath(path, raw, node) {
    const work = state.work, parts = path.split('.'); let target, rest, structural = false;
    if (parts[0] === 'cast') { target = work.cast.find(row => row.id === parts[1]); rest = parts.slice(2); }
    else if (parts[0] === 'locations') { target = work.locations.find(row => row.id === parts[1]); rest = parts.slice(2); }
    else if (parts[0] === 'scenes') { target = work.scenes.find(row => row.id === parts[1]); rest = parts.slice(2);
      if (rest[0] === 'shots') { target = target?.shots.find(row => row.id === rest[1]); rest = rest.slice(2); } }
    else { target = work[parts[0]]; rest = parts.slice(1); }
    if (!target || !rest.length) return false;
    let value = node.type === 'checkbox' ? node.checked : node.type === 'number' ? Number(raw) : raw;
    if (node.type === 'number' && !Number.isFinite(value)) return false;
    const key = rest.join('.');
    if ((key === 'voice.voice' || key === 'narrator.voice') && String(value).startsWith('clone:')) { const { voice: _voice, ...kept } = target[rest[0]] || emptyVoice(); target[rest[0]] = { ...kept, voice: '', presetId: value.slice(6) }; }
    else if (key === 'voice.voice' || key === 'narrator.voice') { const owner = rest[0]; if (target[owner]) delete target[owner].presetId; target[owner] = value ? { ...(target[owner] || emptyVoice()), voice: value } : target[owner]?.instruction ? { ...target[owner], voice: '' } : null; }
    else if (key === 'voice.instruction') target.voice = { ...(target.voice || emptyVoice()), instruction: value };
    else if (key === 'line.speaker') { target.line = value ? { speaker: value, text: target.line?.text || '', direction: target.line?.direction || '' } : null; structural = true; }
    else if (key === 'line.text' || key === 'line.direction') { if (!target.line) return false; target.line[rest[1]] = value; }
    else if (key === 'locationId') target.locationId = value || null;
    else if (key === 'duration') { target.duration = Math.max(2, Math.min(maxSeconds(), Math.round(value * 10) / 10)); }
    else target[key] = value;
    return { structural };
  }
  function onInput(event) {
    const node = event.target.closest('[data-cf-path]'); if (!node || !state.work || busy()) return;
    if (node.tagName === 'SELECT' || node.type === 'checkbox') return;
    if (setPath(node.dataset.cfPath, node.value, node)) { edited(); if (node.dataset.cfPath.endsWith('.duration')) paintStatus(); }
  }
  function onChange(event) {
    if (!state.work || busy()) return;
    const member = event.target.closest('[data-cf-cast]');
    if (member) { const found = findShot(member.dataset.cfCast); if (!found) return; const ids = new Set(found.shot.castIds); if (member.checked) ids.add(member.value); else ids.delete(member.value);
      found.shot.castIds = state.work.cast.map(row => row.id).filter(id => ids.has(id)).slice(0, 4); edited(); return; }
    const node = event.target.closest('[data-cf-path]'); if (!node) return;
    const result = setPath(node.dataset.cfPath, node.value, node); if (!result) return; edited();
    if (result.structural) { region('center').innerHTML = centerMarkup(); for (const key of Object.keys(keys)) delete keys[key]; paintStatus(); if (state.view === 'canvas') canvas.render(true); }
    else if (node.dataset.cfPath === 'settings.recipeId') void loadCatalog().then(paint);
  }
  const newShot = previous => ({ id: uid(), title: '', prompt: '', castIds: previous ? [...previous.castIds] : [], duration: 6, framing: '', movement: '', continuity: 'cut', sound: 'auto', line: null });
  const move = (list, index, delta) => { const target = index + delta; if (target < 0 || target >= list.length) return false; const [item] = list.splice(index, 1); list.splice(target, 0, item); return true; };
  const structural = () => { edited(); paint(); };
  const confirmed = text => host.ownerDocument.defaultView.confirm(text);

  // ---- dialogs -----------------------------------------------------------
  function closeDialog() { picker = null; if (dialog) { try { dialog.close(); } catch {} dialog.remove(); dialog = null; } }
  function openDialog(html, className = '') {
    closeDialog(); dialog = host.ownerDocument.createElement('dialog'); dialog.className = 'composer-work-dialog cf-dialog ' + className; dialog.innerHTML = html;
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); }); region('dialogs').append(dialog); dialog.showModal(); return dialog;
  }
  const dialogHead = text => `<header class="cf-heading"><h2>${esc(text)}</h2>${button('close-dialog', tr('close'), { quiet: true })}</header>`;
  function showWorks() {
    openDialog(dialogHead(tr('open')) + `<div class="cf-list">${state.works.length ? state.works.map(work => `<article class="cf-row-head"><div class="cf-grow"><strong>${esc(work.name)}</strong><span class="cf-muted">${esc(`${clock(work.duration)} · ${work.scenes} / ${work.shots} · ${new Date(work.updatedAt).toLocaleString()}`)}</span></div>${button('open-work', tr('open'), { value: work.id, primary: work.id === state.work?.id })}</article>`).join('') : `<p class="cf-muted">${esc(tr('noWorks'))}</p>`}</div>`);
  }
  function showRename() {
    if (renameInPlace(host.querySelector('[data-cf-name]'), { value: state.work.name || '', label: tr('name'), onKeep: next => { state.work.name = next; structural(); } })) return;
    openDialog(`<form data-cf-rename>${dialogHead(tr('rename'))}<label class="field"><span>${esc(tr('name'))}</span><input name="name" maxlength="160" required value="${esc(state.work.name)}"></label><div class="cf-actions">${button('close-dialog', tr('cancel'))}<button class="button primary cf-small">${esc(tr('save'))}</button></div></form>`);
    dialog.querySelector('form').addEventListener('submit', event => { event.preventDefault(); const name = new FormData(event.target).get('name').trim(); if (!name) return; state.work.name = name; closeDialog(); structural(); });
  }
  async function showCharacters() {
    openDialog(dialogHead(tr('chooseCharacter')) + `<div class="cf-list" data-cf-list><p class="cf-muted">${esc(tr('loading'))}</p></div>`);
    const own = dialog, data = await request('/api/character-studio/collection'); if (dialog !== own) return;
    const items = (data.state?.items || data.collection?.state?.items || []).filter(item => item && typeof item === 'object')
      .map(item => ({ id: item.id, name: item.name || '', references: REFERENCE_VIEWS.map(view => ({ view, ...item.references?.[view] })).filter(row => row.approved === true && opaque(row.assetId)) })).filter(item => opaque(item.id) && item.references.length);
    picker = { kind: 'cast', items };
    dialog.querySelector('[data-cf-list]').innerHTML = items.length ? items.map(item => `<article class="cf-row-head">${thumbnail(item.references[0].assetId)}<div class="cf-grow"><strong>${esc(item.name)}</strong><span class="cf-muted">${esc(tr('pictures', { count: Math.min(3, item.references.length) }))}</span></div>${button('choose-character', tr('use'), { value: item.id, disabled: state.work.cast.some(row => row.characterId === item.id) })}</article>`).join('') : `<p class="cf-muted">${esc(tr('noCharacters'))}</p>`;
  }
  const videoSource = async assetId => { const data = await request(`/api/comfy/environments/${encodeURIComponent(state.work.environmentId)}/video/sources`, { assetId }), source = data.source || data; if (!opaque(source.id)) throw new Error(tr('error')); return source.id; };
  async function chooseCharacter(id) {
    const item = picker?.items.find(row => row.id === id); if (!item) return; const references = [];
    for (const row of item.references.slice(0, 3)) references.push({ view: row.view, assetId: row.assetId, sourceId: await videoSource(row.assetId) });
    let name = (item.name || 'Character').slice(0, 80); while (state.work.cast.some(row => row.name.toLowerCase() === name.toLowerCase())) name = (name + ' 2').slice(0, 80);
    state.work.cast.push({ id: uid(), name, description: '', characterId: item.id, references, voice: null }); closeDialog(); structural();
  }
  async function loadAssets() {
    if (!picker || !dialog) return; const own = dialog, list = dialog.querySelector('[data-cf-list]'); list.innerHTML = `<p class="cf-muted">${esc(tr('loading'))}</p>`;
    const params = new URLSearchParams({ mediaType: picker.mediaType, q: picker.query, offset: String(picker.offset), limit: '24', sort: 'recent' }), data = await request('/api/gallery/images?' + params); if (dialog !== own) return;
    const items = (data.items || []).filter(item => item.mediaType === picker.mediaType || picker.mediaType === 'image' && !item.mediaType); picker.total = data.total || 0;
    list.className = picker.mediaType === 'image' ? 'cf-list cf-assetgrid' : 'cf-list';
    list.innerHTML = items.length ? items.map(item => picker.mediaType === 'image'
      ? `<button type="button" class="cf-asset" data-cf-action="choose-asset" data-value="${esc(item.id)}" title="${esc(item.file || item.name || '')}">${thumbnail(item.id)}</button>`
      : `<article class="cf-row-head"><div class="cf-grow"><strong>${esc(item.file || item.name || item.id)}</strong><span class="cf-muted">${esc([clock(item.duration), item.folder].filter(Boolean).join(' · '))}</span></div>${button('choose-asset', tr('use'), { value: item.id })}</article>`).join('') : `<p class="cf-muted">${esc(tr('noAssets'))}</p>`;
    dialog.querySelector('[data-cf-pages]').innerHTML = `<span class="cf-muted cf-mono">${picker.total ? picker.offset + 1 : 0}–${Math.min(picker.total, picker.offset + items.length)} / ${picker.total}</span>${button('assets-previous', tr('previous'), { disabled: !picker.offset })}${button('assets-next', tr('next'), { disabled: picker.offset + 24 >= picker.total })}`;
  }
  function showAssets(kind, targetId) {
    openDialog(dialogHead(tr(kind === 'music' ? 'chooseMusicTitle' : 'choosePictureTitle')) + `<label class="field"><span>${esc(tr('search'))}</span><input type="search" data-cf-search></label><div class="cf-list" data-cf-list></div><div class="cf-actions" data-cf-pages></div>`, 'cf-wide');
    picker = { kind, targetId, mediaType: kind === 'music' ? 'audio' : 'image', query: '', offset: 0, total: 0 };
    let wait; dialog.querySelector('[data-cf-search]').addEventListener('input', event => { clearTimeout(wait); wait = setTimeout(() => { if (!picker) return; picker.query = event.target.value.trim(); picker.offset = 0; void loadAssets().catch(report); }, 300); });
    void loadAssets().catch(report);
  }
  async function chooseAsset(assetId) {
    if (!picker || !opaque(assetId)) return;
    if (picker.kind === 'music') { const scene = state.work.scenes.find(row => row.id === picker.targetId); if (scene) scene.music = { assetId, volumeDb: 0 }; }
    else { const location = state.work.locations.find(row => row.id === picker.targetId); if (location) location.references = [{ assetId, sourceId: await videoSource(assetId) }]; }
    closeDialog(); structural();
  }

  // ---- actions -----------------------------------------------------------
  function playNext() { const queue = state.playing; if (!queue) return; queue.index++; if (queue.index >= queue.urls.length) { state.playing = null; paintStatus(); return; } queue.url = queue.urls[queue.index].url; state.shotId = queue.urls[queue.index].id; paintStatus(); host.querySelector('[data-cf-video]')?.play().catch(() => {}); }
  async function action(name, value) {
    const work = state.work, scenes = work?.scenes, sceneOf = id => scenes.find(scene => scene.id === id), found = work && findShot(value);
    if (name === 'new') { if (busy()) return toast(tr('busy')); await flush(); return createWork(); }
    if (name === 'open') return showWorks();
    if (name === 'open-work') { closeDialog(); return activate(value); }
    if (name === 'legacy') return navigate('director/film?legacy=1');
    if (name === 'close-dialog') return closeDialog();
    if (name === 'view') { state.view = state.view === 'canvas' ? 'list' : 'canvas'; try { storage?.setItem('awiw.composer.film.view', state.view); } catch {} paint(); if (state.view === 'canvas') void canvas.tick(); return; }
    if (!work) return;
    if (name.startsWith('cv-')) return canvas.action(name, value);
    if (name === 'select-shot') { if (state.shotId !== value || state.playing) { state.shotId = value; state.playing = null; for (const node of host.querySelectorAll('.cf-shot')) node.classList.toggle('is-selected', node.dataset.shot === value); paintStatus(); } return; }
    if (name === 'toggle-scene') { if (state.collapsed.has(value)) state.collapsed.delete(value); else state.collapsed.add(value); return paint(); }
    if (name === 'play-take') { state.playing = { urls: [{ id: state.shotId, url: value }], index: 0, url: value }; paintStatus(); return host.querySelector('[data-cf-video]')?.play().catch(() => {}); }
    if (name === 'play-scene') { const urls = sceneOf(value).shots.map(shot => ({ id: shot.id, url: safeFilmUrl(execution(shot.id)?.url) })).filter(row => row.url); if (!urls.length) return;
      state.playing = { urls, index: 0, url: urls[0].url }; state.shotId = urls[0].id; paintStatus(); return host.querySelector('[data-cf-video]')?.play().catch(() => {}); }
    if (name === 'open-film') return navigate('assets/videos?asset=' + encodeURIComponent(value));
    if (name === 'stop') return command('/stop');
    if (busy()) return toast(tr('busy'));
    if (name === 'rename') return showRename();
    if (name === 'add-cast') return showCharacters();
    if (name === 'choose-character') return chooseCharacter(value);
    if (name === 'pick-location') return showAssets('location', value);
    if (name === 'pick-music') return showAssets('music', value);
    if (name === 'choose-asset') return chooseAsset(value);
    if (name === 'assets-previous' || name === 'assets-next') { picker.offset = Math.max(0, picker.offset + (name === 'assets-next' ? 24 : -24)); return loadAssets(); }
    if (name === 'clear-music') { sceneOf(value).music = null; return structural(); }
    if (name === 'del-cast') { work.cast = work.cast.filter(row => row.id !== value); for (const { shot } of allShots()) { shot.castIds = shot.castIds.filter(id => id !== value); if (shot.line?.speaker === value) shot.line = null; } return structural(); }
    if (name === 'add-location') { work.locations.push({ id: uid(), name: `Location ${work.locations.length + 1}`, description: '', references: [] }); return structural(); }
    if (name === 'del-location') { work.locations = work.locations.filter(row => row.id !== value); for (const scene of scenes) if (scene.locationId === value) scene.locationId = null; return structural(); }
    if (name === 'add-scene') { const last = scenes.at(-1); scenes.push({ id: uid(), title: '', summary: '', locationId: last?.locationId || null, time: last?.time || '', mood: '', wardrobe: last?.wardrobe || '', blocking: '', music: null, shots: [newShot(last?.shots.at(-1))] }); state.shotId = scenes.at(-1).shots[0].id; return structural(); }
    if (name === 'del-scene') { if (!confirmed(tr('confirmDeleteScene'))) return; work.scenes = scenes.filter(scene => scene.id !== value); return structural(); }
    if (name === 'scene-up' || name === 'scene-down') { if (move(scenes, scenes.findIndex(scene => scene.id === value), name === 'scene-up' ? -1 : 1)) structural(); return; }
    if (name === 'add-shot') { const scene = sceneOf(value), shot = newShot(scene.shots.at(-1)); scene.shots.push(shot); state.shotId = shot.id; return structural(); }
    if (name === 'gen-scene') return command('/generate', { sceneIds: [value] });
    if (name === 'gen-all') return command('/generate');
    if (name === 'save-film') return command('/save');
    if (name === 'use-take') return command('/take', { shotId: state.shotId, candidateId: value });
    if (!found) return;
    const list = found.scene.shots, index = list.indexOf(found.shot);
    if (name === 'del-shot') { if (!confirmed(tr('confirmDeleteShot'))) return; list.splice(index, 1); if (list[0]) list[0].continuity = 'cut'; if (state.shotId === value) state.shotId = list[Math.min(index, list.length - 1)]?.id || ''; return structural(); }
    if (name === 'dup-shot') { const next = { ...copy(found.shot), id: uid() }; list.splice(index + 1, 0, next); state.shotId = next.id; return structural(); }
    if (name === 'shot-up' || name === 'shot-down') { if (move(list, index, name === 'shot-up' ? -1 : 1)) { list[0].continuity = 'cut'; structural(); } return; }
    if (name === 'gen-shot') { state.shotId = value; return command('/generate', { shotIds: [value], retake: true }); }
  }

  async function mount(element) {
    unmount(); host = element; const own = epoch; controller = new (host.ownerDocument.defaultView.AbortController)(); host.innerHTML = shell(); canvas.mount(region('canvas'));
    host.addEventListener('click', event => { const node = event.target.closest('[data-cf-action]'); if (!node || node.disabled) return;
      if (node.dataset.cfAction === 'select-shot' && event.target.closest('button') && event.target.closest('button') !== node) return;
      event.preventDefault(); void Promise.resolve(action(node.dataset.cfAction, node.dataset.value)).catch(report); }, { signal: controller.signal });
    host.addEventListener('focusin', event => { const node = event.target.closest('.cf-shot'); if (node && state.work) void action('select-shot', node.dataset.shot); }, { signal: controller.signal });
    host.addEventListener('input', onInput, { signal: controller.signal }); host.addEventListener('change', onChange, { signal: controller.signal });
    host.addEventListener('ended', event => { if (event.target.matches?.('[data-cf-video]')) playNext(); }, { capture: true, signal: controller.signal });
    try { await refresh(); if (own !== epoch) return; const wanted = state.work?.id || state.activeId; if (opaque(wanted) && state.works.some(work => work.id === wanted)) await activate(wanted); else if (state.works[0]) await activate(state.works[0].id); } catch (problem) { report(problem); }
    if (own === epoch) timer = setInterval(() => void poll(), pollMs);
  }
  function unmount() { canvas.unmount(); ++epoch; clearInterval(timer); clearTimeout(saveTimer); closeDialog(); controller?.abort(); controller = null; host = null; for (const key of Object.keys(keys)) delete keys[key]; if (state.dirty) void flush().catch(() => {}); }
  return { mount, unmount, openWork(value) { const id = typeof value === 'string' ? value : value?.workId; if (!opaque(id)) return false; state.activeId = id; if (host) void activate(id).catch(report); return true; } };
}
