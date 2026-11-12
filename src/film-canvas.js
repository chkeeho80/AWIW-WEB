// The film drawn as typed cards on a pan-and-zoom canvas: story → people and
// places → scenes with their clips → film. Every card is derived from the work
// and from GET /clips, so whoever starts an operation — this screen or an AI
// through the API — the canvas redraws from the same state.
import { t } from './i18n.js';
import './locales/film-canvas.js';
import { createProductionAssetsCanvas } from './production-assets-canvas.js';

const tc = (key, values) => t('filmCanvas.' + key, values);
export const filmCanvasText = tc;
const RUNNING = new Set(['preparing', 'generating', 'assembling', 'stopping']);
const NARRATOR = 'narrator', W = 236, MATERIAL_H = 92, CLIP_W = 204, CLIP_H = 178, GAP = 76;
const safeUrl = value => typeof value === 'string' && /^\/api\/(?:film|comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f"<>]/.test(value) ? value : '';

// Positions are presentation only: columns left to right, scenes stacked, clips in script order.
export function layoutFilmCanvas(work, clips) {
  const nodes = [{ key: 'story', kind: 'story', x: 0, y: 0, w: W, h: 148 }], groups = [], edges = [], beats = clips?.beats || [];
  const spoken = new Set((work.scenes || []).flatMap(scene => scene.shots.map(shot => shot.line?.speaker).filter(Boolean)));
  const x1 = W + GAP; let y = 0;
  for (const id of [...work.cast.map(row => row.id), ...(spoken.has(NARRATOR) ? [NARRATOR] : [])]) { nodes.push({ key: 'person:' + id, kind: 'person', id, x: x1, y, w: W, h: MATERIAL_H }); y += MATERIAL_H + 14; }
  y += 14;
  for (const row of work.locations) { nodes.push({ key: 'place:' + row.id, kind: 'place', id: row.id, x: x1, y, w: W, h: MATERIAL_H }); y += MATERIAL_H + 14; }
  const materials = y, x2 = x1 + W + GAP; let right = x2 + CLIP_W + 28; y = 0;
  for (const [index, scene] of work.scenes.entries()) {
    const own = beats.filter(beat => beat.sceneId === scene.id), count = Math.max(1, own.length), width = 28 + count * CLIP_W + (count - 1) * 12, height = 40 + CLIP_H + 14;
    groups.push({ key: 'scene:' + scene.id, kind: 'scene', id: scene.id, index, x: x2, y, w: width, h: height });
    own.forEach((beat, order) => nodes.push({ key: 'clip:' + beat.id, kind: 'clip', id: beat.id, x: x2 + 14 + order * (CLIP_W + 12), y: y + 40, w: CLIP_W, h: CLIP_H }));
    for (const id of new Set(scene.shots.flatMap(shot => [...shot.castIds, ...(shot.line ? [shot.line.speaker] : [])]))) edges.push({ from: 'person:' + id, to: 'scene:' + scene.id });
    if (scene.locationId) edges.push({ from: 'place:' + scene.locationId, to: 'scene:' + scene.id });
    edges.push({ from: 'scene:' + scene.id, to: 'film' });
    right = Math.max(right, x2 + width); y += height + 22;
  }
  const scenes = Math.max(0, y - 22);
  for (const node of nodes.slice(1).filter(node => node.kind !== 'clip')) edges.push({ from: 'story', to: node.key, soft: true });
  nodes.push({ key: 'film', kind: 'film', x: right + GAP, y: Math.max(0, scenes / 2 - 80), w: W, h: 160 });
  return { nodes, groups, edges, bounds: { width: right + GAP + W, height: Math.max(materials, scenes, 160) } };
}

export function createFilmCanvas({ esc, button, input, select, request, workPath, getWork, getOptions = () => null, busy = () => false, dirty = () => false, flush = async () => {}, reload = async () => {}, report = () => {} }) {
  let root = null, clips = null, selected = 'story', pending = '', ticking = false, fitted = false, layerKey = '', inspectorKey = '', barKey = '', graph = null;
  const pan = createProductionAssetsCanvas({ getViewport: () => root?.querySelector('[data-fc-viewport]'), getLayer: () => root?.querySelector('[data-fc-layer]'), alignTop: true, minScale: .25, maxScale: 2 });
  const picture = sourceId => /^[\w-]{1,160}$/.test(sourceId || '') ? `/api/comfy/environments/${encodeURIComponent(getWork().environmentId)}/video/sources/${encodeURIComponent(sourceId)}/file` : '';
  const thumb = (sourceId, name = 'fc-thumb') => { const url = picture(sourceId); return url ? `<img class="${name}" src="${esc(url)}" alt="" loading="lazy" draggable="false">` : `<span class="${name} fc-nopic">${esc(tc('noPicture'))}</span>`; };
  const speakerName = id => id === NARRATOR ? tc('narrator') : getWork().cast.find(row => row.id === id)?.name || id;
  const running = () => RUNNING.has(clips?.operation?.status) || Boolean(pending);
  const take = record => record?.takes?.find(row => row.promptId === record.selected) || record?.takes?.at(-1) || null;
  const chip = (state, label) => `<span class="fc-chip" data-state="${state}">${esc(label)}</span>`;
  const passState = (beat, pass) => { const record = beat[pass];
    if (clips?.current?.beatId === beat.id && clips.current.pass === pass) return 'running';
    if (clips?.queue?.includes(beat.id) && clips.operation?.pass === pass && RUNNING.has(clips.operation.status)) return 'queued';
    return !record ? 'none' : record.stale ? 'stale' : record.status === 'complete' ? 'ok' : record.status === 'flagged' ? 'warn' : 'bad'; };
  const issueText = issue => { const key = 'issue_' + issue.code, value = tc(key); return value === 'filmCanvas.' + key ? issue.message || issue.code : value; };
  const issueList = rows => rows.length ? `<ul class="fc-issues">${rows.map(issue => `<li>${esc(issueText(issue))}</li>`).join('')}</ul>` : '';
  const seedText = seed => seed?.kind === 'shift' ? tc('seedShift', { n: (seed.semitones > 0 ? '+' : '') + seed.semitones }) : seed?.kind === 'preset' ? tc('seedPreset', { name: seed.presetId }) : seed?.kind === 'source' ? tc('seedSource') : tc('seedDefault');

  function cardMarkup(node) {
    const work = getWork(), open = `<article class="fc-card fc-${node.kind}" data-cf-action="cv-select" data-value="${esc(node.key)}" tabindex="0" style="left:${node.x}px;top:${node.y}px;width:${node.w}px;height:${node.h}px"`;
    if (node.kind === 'story') return `${open}><span class="fc-kind">${esc(tc('story'))}</span><strong class="fc-clamp2">${esc(work.name)}</strong><p class="fc-clamp3">${esc(work.story?.logline || tc('noLogline'))}</p><span class="fc-meta">${esc(tc('storyMeta', { scenes: work.scenes.length, seconds: Math.round(work.duration || 0) }))}</span></article>`;
    if (node.kind === 'person') { const narrator = node.id === NARRATOR, member = work.cast.find(row => row.id === node.id), cast = clips?.casting?.[node.id], making = clips?.operation?.speaker === node.id && running();
      const voice = making ? chip('running', tc('voiceMaking')) : clips?.voices?.[node.id] ? chip('ok', tc('voiceChosen')) : cast?.candidates?.length ? chip('warn', tc('voiceCandidates', { count: cast.candidates.length })) : chip('none', tc('voiceNone'));
      return `${open} data-tone="${making ? 'running' : ''}">${narrator ? `<span class="fc-thumb fc-nopic">${esc(tc('voiceOnly'))}</span>` : thumb(member?.references[0]?.sourceId)}<div class="fc-text"><span class="fc-kind">${esc(tc(narrator ? 'narratorKind' : 'person'))}</span><strong class="fc-clamp1">${esc(narrator ? tc('narrator') : member?.name || '')}</strong>${voice}</div></article>`; }
    if (node.kind === 'place') { const place = work.locations.find(row => row.id === node.id);
      return `${open}>${thumb(place?.references[0]?.sourceId)}<div class="fc-text"><span class="fc-kind">${esc(tc('place'))}</span><strong class="fc-clamp2">${esc(place?.name || '')}</strong></div></article>`; }
    if (node.kind === 'clip') { const beat = clips.beats.find(row => row.id === node.id), draft = passState(beat, 'draft'), final = passState(beat, 'final'), record = beat.final?.url ? beat.final : beat.draft, url = safeUrl(record?.url), at = (take(record)?.lead || 0) + 0.6;
      const both = [draft, final], tone = both.includes('running') ? 'running' : both.includes('bad') ? 'bad' : both.includes('warn') ? 'warn' : final === 'ok' ? 'final' : draft === 'ok' ? 'draft' : '';
      return `${open} data-tone="${tone}">${url ? `<video class="fc-shot" src="${esc(url)}#t=${at.toFixed(1)}" preload="metadata" muted playsinline tabindex="-1"></video>` : `<span class="fc-shot fc-nopic">${esc(tc('notMade'))}</span>`}`
        + `<div class="fc-row"><strong>${esc(tc('clipName', { number: beat.sceneIndex + 1, order: beat.index + 1 }))}</strong><span class="fc-meta">${esc(tc('seconds', { seconds: Math.round(beat.duration) }))}${beat.speaker ? ' · ' + esc(speakerName(beat.speaker)) : ''}</span></div>`
        + `<div class="fc-row">${chip(draft, tc('draft') + ' ' + tc('state_' + draft))}${chip(final, tc('final') + ' ' + tc('state_' + final))}</div></article>`; }
    const films = clips?.films || {}, line = pass => chip(films[pass] ? 'ok' : 'none', tc(pass + 'Film') + ' ' + (films[pass] ? tc('seconds', { seconds: Math.round(films[pass].duration) }) : tc('state_none')));
    return `${open} data-tone="${films.final ? 'final' : films.draft ? 'draft' : ''}"><span class="fc-kind">${esc(tc('film'))}</span><strong class="fc-clamp2">${esc(work.name)}</strong><div class="fc-col">${line('draft')}${line('final')}</div></article>`;
  }
  function groupMarkup(group) {
    const scene = getWork().scenes[group.index], issues = (clips?.issues || []).filter(issue => issue.sceneId === scene.id);
    return `<section class="fc-group" data-cf-action="cv-select" data-value="${esc(group.key)}" tabindex="0" style="left:${group.x}px;top:${group.y}px;width:${group.w}px;height:${group.h}px"><header><span class="fc-kind">${esc(tc('sceneName', { number: group.index + 1 }))}</span><strong class="fc-clamp1">${esc(scene.title || '')}</strong>${issues.length ? chip('warn', tc('issues', { count: issues.length })) : ''}</header></section>`;
  }
  function edgeMarkup() {
    const boxes = new Map([...graph.nodes, ...graph.groups].map(box => [box.key, box]));
    return graph.edges.map(edge => { const a = boxes.get(edge.from), b = boxes.get(edge.to); if (!a || !b) return '';
      const x1 = a.x + a.w, y1 = a.kind === 'scene' ? a.y + 20 : a.y + a.h / 2, x2 = b.x, y2 = b.kind === 'scene' ? b.y + 20 : b.y + b.h / 2, bend = Math.max(30, (x2 - x1) / 2);
      return `<path${edge.soft ? ' class="is-soft"' : ''} data-from="${esc(edge.from)}" data-to="${esc(edge.to)}" d="M${x1} ${y1}C${x1 + bend} ${y1},${x2 - bend} ${y2},${x2} ${y2}"/>`; }).join('');
  }
  function barMarkup() {
    const op = clips?.operation, active = running(), beats = clips?.beats || [], done = pass => beats.filter(beat => passState(beat, pass) === 'ok').length;
    const status = !clips ? tc('loading') : op && RUNNING.has(op.status)
      ? op.speaker ? tc('opCasting', { name: speakerName(op.speaker), count: (clips.casting?.[op.speaker]?.candidates?.length || 0) + 1 }) : op.status === 'assembling' ? tc('opAssembling') : tc(op.pass === 'final' ? 'opFinal' : 'opDraft', { done: done(op.pass || 'draft'), total: beats.length })
      : op?.failures?.length ? tc('opFailures', { count: op.failures.length }) : tc('idle', { draft: done('draft'), final: done('final'), total: beats.length });
    return `<div class="fc-actions">${button('cv-draft', tc('makeDraft'), { primary: true, disabled: active || !beats.length })}${button('cv-final', tc('makeFinal'), { disabled: active || !beats.length })}${button('stop', tc('stop'), { disabled: !active })}<span class="fc-status" data-running="${active}">${esc(status)}</span></div>`
      + `<div class="fc-actions">${button('add-cast', tc('addPerson'), { quiet: true, disabled: active })}${button('add-location', tc('addPlace'), { quiet: true, disabled: active })}${button('add-scene', tc('addScene'), { quiet: true, disabled: active })}${button('cv-fit', tc('fit'), { quiet: true })}${button('cv-zoom-out', '−', { quiet: true })}${button('cv-zoom-in', '+', { quiet: true })}</div>`;
  }
  function inspectorMarkup() {
    const work = getWork(), at = selected.indexOf(':'), kind = at < 0 ? selected : selected.slice(0, at), id = at < 0 ? '' : selected.slice(at + 1), stopped = running(), lock = busy() || stopped ? 'disabled' : '';
    const head = (label, title) => `<div class="fc-ihead"><span class="fc-kind">${esc(label)}</span><h2>${esc(title)}</h2></div>`;
    if (kind === 'person') { const narrator = id === NARRATOR, member = work.cast.find(row => row.id === id); if (!narrator && !member) return '';
      const cast = clips?.casting?.[id], making = clips?.operation?.speaker === id && stopped;
      const candidates = (cast?.candidates || []).map((item, index) => { const url = safeUrl(item.url), chosen = cast.chosen === item.id;
        return `<article class="fc-candidate${chosen ? ' is-chosen' : ''}">${url ? `<video src="${esc(url)}" controls preload="metadata" playsinline></video>` : ''}<div class="fc-row"><span><strong>${esc(tc('candidate', { number: index + 1 }))}</strong> <span class="fc-meta">${esc(seedText(item.seed))}${item.ok === false ? ' · ' + esc(tc('wordsOff')) : ''}</span></span>${chosen ? chip('ok', tc('chosen')) : button('cv-pick-voice', tc('useVoice'), { value: id + ':' + item.id, disabled: stopped })}</div></article>`; }).join('');
      return head(tc(narrator ? 'narratorKind' : 'person'), narrator ? tc('narrator') : member.name)
        + (narrator ? `<p class="cf-muted">${esc(tc('narratorHelp'))}</p>` : `<div class="fc-pictures">${member.references.map(row => thumb(row.sourceId, 'fc-picture')).join('')}</div>${input(`cast.${id}.name`, tc('name'), member.name, { attributes: lock })}${input(`cast.${id}.description`, tc('description'), member.description, { rows: 2, attributes: lock })}<p class="cf-muted">${esc(tc(member.characterId ? 'fromCharacter' : 'notCharacter'))}</p>`)
        + `<h3>${esc(tc('voice'))}</h3><p class="cf-muted">${esc(making ? tc('voiceMaking') : clips?.voices?.[id] ? tc('voiceChosenHelp') : tc('voiceHelp'))}</p>${candidates}<div class="fc-actions">${button('cv-cast', tc(cast?.candidates?.length ? 'moreVoices' : 'makeVoices'), { value: id, disabled: stopped })}${narrator ? '' : button('del-cast', tc('remove'), { value: id, quiet: true, disabled: stopped })}</div>`; }
    if (kind === 'place') { const place = work.locations.find(row => row.id === id); if (!place) return '';
      return head(tc('place'), place.name) + `<div class="fc-pictures">${place.references.map(row => thumb(row.sourceId, 'fc-picture fc-wide')).join('') || `<span class="fc-picture fc-wide fc-nopic">${esc(tc('noPicture'))}</span>`}</div>`
        + input(`locations.${id}.name`, tc('name'), place.name, { attributes: lock }) + input(`locations.${id}.description`, tc('description'), place.description, { rows: 6, attributes: lock })
        + `<div class="fc-actions">${button('pick-location', tc('choosePicture'), { value: id, disabled: stopped })}${button('del-location', tc('remove'), { value: id, quiet: true, disabled: stopped })}</div>`; }
    if (kind === 'scene') { const scene = work.scenes.find(row => row.id === id); if (!scene) return '';
      return head(tc('sceneName', { number: work.scenes.indexOf(scene) + 1 }), scene.title || '') + input(`scenes.${id}.title`, tc('title'), scene.title, { attributes: lock })
        + select(`scenes.${id}.locationId`, tc('place'), scene.locationId || '', [['', tc('noPlace')], ...work.locations.map(row => [row.id, row.name])], lock)
        + input(`scenes.${id}.time`, tc('time'), scene.time, { attributes: lock }) + input(`scenes.${id}.mood`, tc('mood'), scene.mood, { attributes: lock })
        + input(`scenes.${id}.wardrobe`, tc('wardrobe'), scene.wardrobe, { rows: 4, attributes: lock, placeholder: tc('wardrobeHelp') }) + input(`scenes.${id}.blocking`, tc('blocking'), scene.blocking, { rows: 4, attributes: lock, placeholder: tc('blockingHelp') })
        + issueList((clips?.issues || []).filter(issue => issue.sceneId === id))
        + `<div class="fc-actions">${button('add-shot', tc('addShot'), { value: id, disabled: stopped })}${button('del-scene', tc('remove'), { value: id, quiet: true, disabled: stopped })}</div>`; }
    if (kind === 'clip') { const beat = clips?.beats.find(row => row.id === id), scene = beat && work.scenes.find(row => row.id === beat.sceneId); if (!scene) return `<p class="cf-muted">${esc(tc('clipGone'))}</p>`;
      const options = getOptions() || {}, speakers = [['', tc('noLine')], ...work.cast.map(row => [row.id, row.name]), [NARRATOR, tc('narrator')]];
      const player = pass => { const record = beat[pass], url = safeUrl(record?.url), shown = take(record), state = passState(beat, pass); if (!record) return '';
        return `<h3>${esc(tc(pass))} ${chip(state, tc('state_' + state))}</h3>${url ? `<video src="${esc(url)}" controls preload="metadata" playsinline></video>` : ''}${shown?.heard ? `<p class="cf-muted">${esc(tc('heard', { text: shown.heard }))}</p>` : ''}${issueList(shown?.issues || [])}`; };
      const shots = beat.shotIds.map(shotId => scene.shots.find(row => row.id === shotId)).filter(Boolean).map((shot, index) => { const path = `scenes.${scene.id}.shots.${shot.id}`;
        return `<fieldset class="fc-shotform"><legend>${esc(tc('shotName', { number: index + 1 }))}</legend><div class="fc-two">${select(path + '.framing', tc('framing'), shot.framing, [['', '—'], ...(options.framings || []).map(value => [value, value])], lock)}${input(path + '.duration', tc('length'), shot.duration, { type: 'number', attributes: `min="2" max="15" step="0.5" ${lock}` })}</div>`
          + input(path + '.prompt', tc('action'), shot.prompt, { rows: 5, attributes: lock }) + select(path + '.line.speaker', tc('speaker'), shot.line?.speaker || '', speakers, lock)
          + (shot.line ? input(path + '.line.text', tc('line'), shot.line.text, { rows: 2, attributes: lock }) + input(path + '.line.direction', tc('direction'), shot.line.direction, { attributes: lock }) : '') + `</fieldset>`; }).join('');
      return head(tc('clipName', { number: beat.sceneIndex + 1, order: beat.index + 1 }), scene.title || '') + player('final') + player('draft')
        + `<div class="fc-actions">${button('cv-clip-draft', tc('clipDraft'), { value: id, disabled: stopped })}${button('cv-clip-final', tc('clipFinal'), { value: id, disabled: stopped })}</div>` + shots; }
    if (kind === 'film') { const films = clips?.films || {}, film = pass => films[pass] && safeUrl(films[pass].url) ? `<h3>${esc(tc(pass + 'Film'))}</h3><video src="${esc(films[pass].url)}?v=${encodeURIComponent(films[pass].key || '')}" controls preload="metadata" playsinline></video>` : '';
      return head(tc('film'), work.name) + (film('final') + film('draft') || `<p class="cf-muted">${esc(tc('noFilm'))}</p>`)
        + `<div class="fc-actions">${button('cv-draft', tc('makeDraft'), { disabled: stopped })}${button('cv-final', tc('makeFinal'), { disabled: stopped })}</div>`
        + (clips?.operation?.failures?.length ? `<h3>${esc(tc('failures'))}</h3><ul class="fc-issues">${clips.operation.failures.map(row => `<li>${esc(row.message || '')}</li>`).join('')}</ul>` : ''); }
    return head(tc('story'), work.name) + input('story.logline', tc('logline'), work.story.logline, { rows: 2, attributes: lock }) + input('story.synopsis', tc('synopsis'), work.story.synopsis, { rows: 4, attributes: lock })
      + input('story.style', tc('style'), work.story.style, { rows: 5, attributes: lock }) + (clips?.issues?.length ? `<h3>${esc(tc('checks'))}</h3>` + issueList(clips.issues) : '');
  }
  function mark() {
    if (!root) return;
    for (const node of root.querySelectorAll('.fc-card,.fc-group')) node.classList.toggle('is-selected', node.dataset.value === selected);
    for (const path of root.querySelectorAll('.fc-edges path')) path.classList.toggle('is-hot', path.dataset.from === selected || path.dataset.to === selected);
  }
  function render(force = false) {
    const work = getWork(); if (!root || !work) return;
    const beats = clips?.beats || [], states = beats.map(beat => [beat.id, passState(beat, 'draft'), passState(beat, 'final'), beat.draft?.selected, beat.final?.selected, beat.duration, beat.speaker]);
    const bar = JSON.stringify([Boolean(clips), clips?.operation, clips?.current, pending, busy(), states]);
    if (force || bar !== barKey) { barKey = bar; root.querySelector('[data-fc-bar]').innerHTML = barMarkup(); }
    if (!clips) return;
    const casting = Object.entries(clips.casting || {}).map(([speaker, value]) => [speaker, value.candidates.length, value.chosen]);
    const shape = JSON.stringify([work.name, work.story?.logline, work.duration, work.cast.map(row => [row.id, row.name, row.references[0]?.sourceId]), work.locations.map(row => [row.id, row.name, row.references[0]?.sourceId]),
      work.scenes.map(scene => [scene.id, scene.title, scene.locationId, scene.shots.map(shot => [shot.id, shot.castIds, shot.line?.speaker])]), states, clips.voices, casting, clips.operation?.speaker, running(), clips.films?.draft?.key, clips.films?.final?.key, (clips.issues || []).map(issue => issue.sceneId)]);
    if (force || shape !== layerKey) { layerKey = shape; graph = layoutFilmCanvas(work, clips); const layer = root.querySelector('[data-fc-layer]');
      layer.style.width = graph.bounds.width + 'px'; layer.style.height = graph.bounds.height + 'px';
      layer.innerHTML = `<svg class="fc-edges" width="${graph.bounds.width}" height="${graph.bounds.height}" aria-hidden="true">${edgeMarkup()}</svg>` + graph.groups.map(groupMarkup).join('') + graph.nodes.map(cardMarkup).join('');
      pan.setBounds(graph.bounds); if (!fitted) { fitted = true; pan.fit(); } mark(); }
    const detail = JSON.stringify([selected, busy(), running(), clips.current, clips.voices, casting, clips.films, clips.issues, clips.operation?.failures, states.find(row => 'clip:' + row[0] === selected), beats.find(beat => 'clip:' + beat.id === selected)?.shotIds,
      work.cast.map(row => [row.id, row.references.map(item => item.sourceId)]), work.locations.map(row => [row.id, row.references.map(item => item.sourceId)]), work.scenes.map(scene => scene.shots.map(shot => [shot.id, Boolean(shot.line)]))]);
    if (force || detail !== inspectorKey) { inspectorKey = detail; root.querySelector('[data-fc-inspector]').innerHTML = inspectorMarkup(); }
  }
  async function tick() {
    const work = getWork(); if (!root || !work || ticking) return; ticking = true;
    try { const data = await request(workPath('/clips')); if (getWork()?.id !== work.id) return; clips = data;
      if (data.revision !== getWork().revision && !dirty() && !pending) await reload(); render(); }
    catch (problem) { if (problem?.name !== 'AbortError' && !clips) report(problem); }
    finally { ticking = false; }
  }
  async function run(suffix, body) {
    await flush(); pending = suffix; render();
    try { clips = await request(workPath(suffix), { revision: getWork().revision, ...body }); } finally { pending = ''; }
    await reload(); render(true);
  }
  function action(name, value) {
    if (name === 'cv-select') { if (selected !== value) { selected = value; mark(); render(); } return; }
    if (name === 'cv-fit') return pan.fit();
    if (name === 'cv-zoom-in' || name === 'cv-zoom-out') return pan.zoomBy(name === 'cv-zoom-in' ? 1.25 : 0.8);
    if (name === 'cv-cast') return run('/casting', { speaker: value });
    if (name === 'cv-pick-voice') { const at = value.indexOf(':'); return run('/cast', { speaker: value.slice(0, at), candidateId: value.slice(at + 1) }); }
    if (name === 'cv-draft' || name === 'cv-final') return run('/produce', { pass: name === 'cv-draft' ? 'draft' : 'final' });
    if (name === 'cv-clip-draft' || name === 'cv-clip-final') return run('/produce', { pass: name === 'cv-clip-draft' ? 'draft' : 'final', beatIds: [value], retake: true, assemble: false });
  }
  function reset() { clips = null; selected = 'story'; fitted = false; layerKey = inspectorKey = barKey = ''; if (root) { root.querySelector('[data-fc-layer]').innerHTML = ''; root.querySelector('[data-fc-inspector]').innerHTML = ''; } }
  function mount(element) {
    root = element; root.innerHTML = `<div class="fc-bar" data-fc-bar></div><div class="fc-main"><div class="fc-viewport" data-fc-viewport tabindex="0" aria-label="${esc(tc('canvas'))}"><div class="fc-layer" data-fc-layer></div></div><aside class="fc-inspector" data-fc-inspector></aside></div>`;
    root.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.fc-card,.fc-group')) { event.preventDefault(); event.target.click(); } });
    layerKey = inspectorKey = barKey = ''; fitted = false; pan.mount();
  }
  function unmount() { pan.dispose(); root = null; }
  return { mount, unmount, render, tick, action, reset };
}
