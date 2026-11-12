// The film as a free canvas of typed cards. A card is made from the work and
// from GET /clips; pressing a card's function makes a new card that grows from
// it (voices under a person, takes under a clip), and nothing already made is
// replaced. Every card can be moved on its own and stays where it was left.
// Whoever starts an operation — this screen or an AI through the API — the
// same cards appear, because both are drawn from the same state.
import { t } from './i18n.js';
import './locales/film-canvas.js';
import { createProductionAssetsCanvas } from './production-assets-canvas.js';
import { readUiScale } from './ui-geometry.js';

const tc = (key, values) => t('filmCanvas.' + key, values);
export const filmCanvasText = tc;
const RUNNING = new Set(['preparing', 'generating', 'assembling', 'stopping']);
const NARRATOR = 'narrator', W = 236, CLIP_W = 204, RESULT_W = 176, RESULT_H = 142, GAP = 14;
const SIZE = { story: [W, 148], person: [W, 92], place: [W, 92], scene: [W, 104], clip: [CLIP_W, 112], take: [RESULT_W, RESULT_H], voice: [RESULT_W, RESULT_H], film: [W, 160] };
const safeUrl = value => typeof value === 'string' && /^\/api\/(?:film|comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f"<>]/.test(value) ? value : '';

// Every card the film has and what each grew from. Where a card sits is not decided here.
export function filmCanvasGraph(work, clips) {
  const nodes = [{ key: 'story', kind: 'story' }], edges = [], beats = clips?.beats || [], active = RUNNING.has(clips?.operation?.status), current = active ? clips?.current : null;
  const add = (node, from, soft) => { nodes.push(node); if (from) edges.push({ from, to: node.key, ...(soft ? { soft: true } : {}) }); return node.key; };
  const spoken = new Set((work.scenes || []).flatMap(scene => scene.shots.map(shot => shot.line?.speaker).filter(Boolean)));
  let material = 'story';
  for (const id of [...work.cast.map(row => row.id), ...(spoken.has(NARRATOR) ? [NARRATOR] : [])]) {
    const person = add({ key: 'person:' + id, kind: 'person', id, beside: material }, 'story', true); material = person;
    const voices = (clips?.casting?.[id]?.candidates || []).map(item => item.id);
    if (current?.speaker === id && current.promptId && !voices.includes(current.promptId)) voices.push(current.promptId);
    let under = person;
    voices.forEach((voice, number) => { under = add({ key: `voice:${id}:${voice}`, kind: 'voice', id: voice, speaker: id, number, under, pending: current?.speaker === id && current.promptId === voice }, person); });
  }
  for (const row of work.locations) material = add({ key: 'place:' + row.id, kind: 'place', id: row.id, beside: material }, 'story', true);
  let above = null;
  for (const [index, scene] of work.scenes.entries()) {
    const key = add({ key: 'scene:' + scene.id, kind: 'scene', id: scene.id, index, above }, above || 'story', true); above = key;
    for (const id of new Set(scene.shots.flatMap(shot => [...shot.castIds, ...(shot.line ? [shot.line.speaker] : [])]))) edges.push({ from: 'person:' + id, to: key, link: true });
    if (scene.locationId) edges.push({ from: 'place:' + scene.locationId, to: key, link: true });
    let beside = key;
    for (const beat of beats.filter(row => row.sceneId === scene.id)) {
      const clip = add({ key: 'clip:' + beat.id, kind: 'clip', id: beat.id, scene: key, beside }, key); beside = clip; let under = clip, used = null;
      for (const pass of ['draft', 'final']) { const record = beat[pass], takes = (record?.takes || []).filter(take => take.url).map(take => take.promptId);
        if (current?.beatId === beat.id && current.pass === pass && current.promptId && !takes.includes(current.promptId)) takes.push(current.promptId);
        takes.forEach((take, number) => { under = add({ key: `take:${pass}:${take}`, kind: 'take', id: take, pass, beat: beat.id, scene: key, number, under, pending: current?.beatId === beat.id && current.pass === pass && current.promptId === take }, clip); });
        if (record?.selected && takes.includes(record.selected)) used = `take:${pass}:${record.selected}`; }
      if (used) edges.push({ from: used, to: 'film', soft: true });
    }
  }
  nodes.push({ key: 'film', kind: 'film' });
  return { nodes, edges };
}

// A card is placed once, beside what it grew from, where nothing else is. Cards
// that already have a place — the person's or an earlier one — are left alone.
export function placeFilmCanvas(graph, positions, wanted = null) {
  const placed = new Map(), fresh = [];
  const box = (node, at) => { const [w, h] = SIZE[node.kind], value = { ...node, x: at[0], y: at[1], w, h }; placed.set(node.key, value); return value; };
  for (const node of graph.nodes) if (positions.has(node.key)) box(node, positions.get(node.key));
  // The nearest free spot to where the card wants to be: rings of growing size around it, so a new branch lands close to what it grew from.
  const touch = (x, y, w, h, item) => x < item.x + item.w + GAP && x + w + GAP > item.x && y < item.y + item.h + GAP && y + h + GAP > item.y;
  const clear = (x, y, w, h, skip) => ![...placed.values()].some(item => item !== skip && touch(x, y, w, h, item));
  const free = (x, y, w, h, skip) => { const step = 52;
    for (let ring = 0; ring < 60; ring++) { const tries = [];
      for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === ring) tries.push([dx, dy]);
      tries.sort((a, b) => (Math.abs(a[0]) * 1.4 + Math.abs(a[1]) - (a[1] > 0 ? .1 : 0)) - (Math.abs(b[0]) * 1.4 + Math.abs(b[1]) - (b[1] > 0 ? .1 : 0)));
      for (const [dx, dy] of tries) { const at = [Math.round(x + dx * step), Math.round(y + dy * step)]; if (at[0] >= 0 && at[1] >= 0 && clear(at[0], at[1], w, h, skip)) return at; } }
    return [Math.round(x), Math.round(y)]; };
  const bottom = test => Math.max(0, ...[...placed.values()].filter(test).map(item => item.y + item.h));
  for (const node of graph.nodes) { if (placed.has(node.key)) continue;
    const [w, h] = SIZE[node.kind], at = key => placed.get(key); let slot = [0, 0];
    if (wanted && !wanted.used && wanted.kind === node.kind) { wanted.used = true; slot = [wanted.x, wanted.y]; }
    else { let end = null;
      if (node.kind === 'person' || node.kind === 'place') { const side = at(node.beside); slot = side.kind === 'story' ? [side.x + side.w + 96, side.y] : [side.x + side.w + 48, side.y];
        // Taken already: the new one goes to the end of the row instead of into the middle of it.
        if (!clear(slot[0], slot[1], w, h)) slot = [Math.max(...[...placed.values()].filter(item => item.kind === 'person' || item.kind === 'place').map(item => item.x + item.w)) + 48, side.y]; }
      else if (node.kind === 'voice' || node.kind === 'take') { const up = at(node.under); slot = [up.x, up.y + up.h + GAP]; }
      else if (node.kind === 'scene') { const up = node.above && at(node.above), story = at('story'); end = at('film');
        slot = up ? [Math.max(...[...placed.values()].filter(item => item.key === up.key || item.scene === up.key).map(item => item.x + item.w)) + 72, up.y] : [story.x, bottom(item => ['story', 'person', 'place', 'voice'].includes(item.kind)) + 72]; }
      else if (node.kind === 'clip') { const side = at(node.beside); end = at('film'); slot = side.kind === 'scene' ? [side.x, side.y + side.h + 40] : [side.x + side.w + 28, side.y]; }
      else if (node.kind === 'film') { const all = [...placed.values()], line = all.filter(item => ['scene', 'clip', 'take'].includes(item.kind)), first = all.find(item => item.kind === 'scene'); slot = [Math.max(0, ...(line.length ? line : all).map(item => item.x + item.w)) + 96, first ? first.y : 0]; }
      slot = free(slot[0], slot[1], w, h, end);
      // The finished film stands at the end of the line: it makes way for a scene or clip that grows where it stood.
      if (end && touch(slot[0], slot[1], w, h, end)) { positions.set(node.key, slot); fresh.push(node.key); box(node, slot); placed.delete('film');
        const to = free(Math.max(...[...placed.values()].filter(item => ['scene', 'clip', 'take'].includes(item.kind)).map(item => item.x + item.w)) + 96, end.y, end.w, end.h); positions.set('film', to); box(graph.nodes.find(item => item.key === 'film'), to); continue; } }
    positions.set(node.key, slot); fresh.push(node.key); box(node, slot); }
  const boxes = graph.nodes.map(node => placed.get(node.key));
  return { boxes, fresh, bounds: { width: Math.max(400, ...boxes.map(item => item.x + item.w)), height: Math.max(300, ...boxes.map(item => item.y + item.h)) } };
}

export function createFilmCanvas({ esc, button, input, select, request, workPath, getWork, getOptions = () => null, busy = () => false, dirty = () => false, flush = async () => {}, reload = async () => {}, report = () => {}, act = () => {} }) {
  let root = null, clips = null, selected = 'story', pending = '', ticking = false, fitted = false, layerKey = '', inspectorKey = '', barKey = '', boxes = new Map(), edges = [], events = null;
  let positions = new Map(), loaded = false, saveTimer = null, drag = null, spot = null, wanted = null;
  const pan = createProductionAssetsCanvas({ getViewport: () => root?.querySelector('[data-fc-viewport]'), getLayer: () => root?.querySelector('[data-fc-layer]'), alignTop: true, minScale: .2, maxScale: 2 });
  const picture = sourceId => /^[\w-]{1,160}$/.test(sourceId || '') ? `/api/comfy/environments/${encodeURIComponent(getWork().environmentId)}/video/sources/${encodeURIComponent(sourceId)}/file` : '';
  const thumb = (sourceId, name = 'fc-thumb') => { const url = picture(sourceId); return url ? `<img class="${name}" src="${esc(url)}" alt="" loading="lazy" draggable="false">` : `<span class="${name} fc-nopic">${esc(tc('noPicture'))}</span>`; };
  const speakerName = id => id === NARRATOR ? tc('narrator') : getWork().cast.find(row => row.id === id)?.name || id;
  const running = () => RUNNING.has(clips?.operation?.status) || Boolean(pending);
  const chip = (state, label) => `<span class="fc-chip" data-state="${state}">${esc(label)}</span>`;
  const beatOf = id => clips?.beats.find(row => row.id === id);
  const takeOf = (beat, pass, id) => beat?.[pass]?.takes?.find(row => row.promptId === id) || null;
  const voiceOf = (speaker, id) => clips?.casting?.[speaker]?.candidates?.find(row => row.id === id) || null;
  const passState = (beat, pass) => { const record = beat[pass];
    if (clips?.current?.beatId === beat.id && clips.current.pass === pass && RUNNING.has(clips.operation?.status)) return 'running';
    if (clips?.queue?.includes(beat.id) && clips.operation?.pass === pass && RUNNING.has(clips.operation.status)) return 'queued';
    return !record ? 'none' : record.stale ? 'stale' : record.status === 'complete' ? 'ok' : record.status === 'flagged' ? 'warn' : 'bad'; };
  const issueText = issue => { const key = 'issue_' + issue.code, value = tc(key); return value === 'filmCanvas.' + key ? issue.message || issue.code : value; };
  const issueList = rows => rows.length ? `<ul class="fc-issues">${rows.map(issue => `<li>${esc(issueText(issue))}</li>`).join('')}</ul>` : '';
  const seedText = seed => seed?.kind === 'shift' ? tc('seedShift', { n: (seed.semitones > 0 ? '+' : '') + seed.semitones }) : seed?.kind === 'preset' ? tc('seedPreset', { name: seed.presetId }) : seed?.kind === 'source' ? tc('seedSource') : tc('seedDefault');
  // A clip's or a voice's picture: a still frame until the card is chosen, then a player in place.
  const media = (url, at, chosen) => !url ? `<span class="fc-shot fc-nopic">${esc(tc('making'))}</span>` : chosen ? `<video class="fc-shot fc-play" src="${esc(url)}" controls preload="metadata" playsinline></video>` : `<video class="fc-shot" src="${esc(url)}#t=${at.toFixed(1)}" preload="metadata" muted playsinline tabindex="-1"></video>`;

  function cardMarkup(box) {
    const work = getWork(), chosen = box.key === selected, open = tone => `<article class="fc-card fc-${box.kind}${chosen ? ' is-selected' : ''}" data-cf-action="cv-select" data-value="${esc(box.key)}" data-tone="${tone || ''}" tabindex="0" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px">`;
    if (box.kind === 'story') return `${open()}<span class="fc-kind">${esc(tc('story'))}</span><strong class="fc-clamp2">${esc(work.name)}</strong><p class="fc-clamp3">${esc(work.story?.logline || tc('noLogline'))}</p><span class="fc-meta">${esc(tc('storyMeta', { scenes: work.scenes.length, seconds: Math.round(work.duration || 0) }))}</span></article>`;
    if (box.kind === 'person') { const narrator = box.id === NARRATOR, member = work.cast.find(row => row.id === box.id), count = clips?.casting?.[box.id]?.candidates?.length || 0, making = clips?.operation?.speaker === box.id && running();
      const voice = making ? chip('running', tc('voiceMaking')) : clips?.voices?.[box.id] ? chip('ok', tc('voiceChosen')) : count ? chip('warn', tc('voiceCandidates', { count })) : chip('none', tc('voiceNone'));
      return `${open(making ? 'running' : '')}${narrator ? `<span class="fc-thumb fc-nopic">${esc(tc('voiceOnly'))}</span>` : thumb(member?.references[0]?.sourceId)}<div class="fc-text"><span class="fc-kind">${esc(tc(narrator ? 'narratorKind' : 'person'))}</span><strong class="fc-clamp1">${esc(narrator ? tc('narrator') : member?.name || '')}</strong>${voice}</div></article>`; }
    if (box.kind === 'place') { const place = work.locations.find(row => row.id === box.id);
      return `${open()}${thumb(place?.references[0]?.sourceId)}<div class="fc-text"><span class="fc-kind">${esc(tc('place'))}</span><strong class="fc-clamp2">${esc(place?.name || '')}</strong></div></article>`; }
    if (box.kind === 'voice') { const item = voiceOf(box.speaker, box.id), used = clips?.casting?.[box.speaker]?.chosen === box.id;
      return `${open(box.pending ? 'running' : used ? 'final' : '')}${media(box.pending ? '' : safeUrl(item?.url), 1.5, chosen)}<div class="fc-row"><strong>${esc(tc('candidate', { number: box.number + 1 }))}</strong>${box.pending ? chip('running', tc('state_running')) : used ? chip('ok', tc('chosen')) : item?.ok === false ? chip('warn', tc('wordsOff')) : ''}</div><span class="fc-meta fc-clamp1">${esc(speakerName(box.speaker))} · ${esc(seedText(item?.seed))}</span></article>`; }
    if (box.kind === 'scene') { const scene = work.scenes[box.index], issues = (clips?.issues || []).filter(issue => issue.sceneId === scene.id).length;
      return `${open(issues ? 'warn' : '')}<span class="fc-kind">${esc(tc('sceneName', { number: box.index + 1 }))}</span><strong class="fc-clamp2">${esc(scene.title || '')}</strong><div class="fc-row"><span class="fc-meta">${esc(tc('sceneMeta', { shots: scene.shots.length, seconds: Math.round(scene.shots.reduce((sum, shot) => sum + shot.duration, 0)) }))}</span>${issues ? chip('warn', tc('issues', { count: issues })) : ''}</div></article>`; }
    if (box.kind === 'clip') { const beat = beatOf(box.id), scene = work.scenes.find(row => row.id === beat.sceneId), first = scene?.shots.find(shot => shot.id === beat.shotIds[0]), draft = passState(beat, 'draft'), final = passState(beat, 'final');
      const both = [draft, final], tone = both.includes('running') ? 'running' : both.includes('bad') ? 'bad' : both.includes('warn') ? 'warn' : final === 'ok' ? 'final' : draft === 'ok' ? 'draft' : '';
      return `${open(tone)}<div class="fc-row"><strong>${esc(tc('clipName', { number: beat.sceneIndex + 1, order: beat.index + 1 }))}</strong><span class="fc-meta">${esc(tc('seconds', { seconds: Math.round(beat.duration) }))}${beat.speaker ? ' · ' + esc(speakerName(beat.speaker)) : ''}</span></div><p class="fc-clamp2">${esc(beat.lines?.[0]?.text || first?.prompt || '')}</p><div class="fc-row">${chip(draft, tc('draft') + ' ' + tc('state_' + draft))}${chip(final, tc('final') + ' ' + tc('state_' + final))}</div></article>`; }
    if (box.kind === 'take') { const beat = beatOf(box.beat), record = beat?.[box.pass], take = takeOf(beat, box.pass, box.id), used = record?.selected === box.id;
      return `${open(box.pending ? 'running' : used ? (box.pass === 'final' ? 'final' : 'draft') : take?.ok === false ? 'warn' : '')}${media(box.pending ? '' : safeUrl(take?.url), (take?.lead || 0) + 0.6, chosen)}<div class="fc-row"><strong>${esc(tc('takeName', { pass: tc(box.pass), number: box.number + 1 }))}</strong>${box.pending ? chip('running', tc('state_running')) : used ? chip('ok', tc('inUse')) : ''}</div>${take?.ok === false || take?.stale ? `<div class="fc-flags">${take?.ok === false ? chip('warn', tc('state_warn')) : ''}${take?.stale ? chip('stale', tc('scriptChanged')) : ''}</div>` : ''}</article>`; }
    const films = clips?.films || {}, line = pass => chip(films[pass] ? 'ok' : 'none', tc(pass + 'Film') + ' ' + (films[pass] ? tc('seconds', { seconds: Math.round(films[pass].duration) }) : tc('state_none')));
    return `${open(films.final ? 'final' : films.draft ? 'draft' : '')}<span class="fc-kind">${esc(tc('film'))}</span><strong class="fc-clamp2">${esc(work.name)}</strong><div class="fc-col">${line('draft')}${line('final')}</div></article>`;
  }
  // The functions of the chosen card, on the canvas right above it. What a function makes appears as a new card.
  function menuMarkup(box) {
    const off = running(), b = (action, label, value = '', more = {}) => button(action, label, { value, disabled: off, ...more }); let items = '';
    if (box.kind === 'story') items = b('add-cast', tc('addPerson')) + b('add-location', tc('addPlace')) + b('add-scene', tc('addScene'));
    else if (box.kind === 'person') items = b('cv-cast', tc(clips?.casting?.[box.id]?.candidates?.length ? 'moreVoices' : 'makeVoices'), box.id, { primary: true }) + (box.id === NARRATOR ? '' : b('del-cast', tc('remove'), box.id, { quiet: true }));
    else if (box.kind === 'voice') items = box.pending || clips?.casting?.[box.speaker]?.chosen === box.id ? '' : b('cv-pick-voice', tc('useVoice'), box.speaker + ':' + box.id, { primary: true });
    else if (box.kind === 'place') items = b('pick-location', tc('choosePicture'), box.id) + b('del-location', tc('remove'), box.id, { quiet: true });
    else if (box.kind === 'scene') items = b('cv-scene-draft', tc('sceneDraft'), box.id, { primary: true }) + b('add-shot', tc('addShot'), box.id) + b('del-scene', tc('remove'), box.id, { quiet: true });
    else if (box.kind === 'clip') { const beat = beatOf(box.id); items = b('cv-clip-draft', tc(beat?.draft?.takes?.length ? 'again' : 'makeDraftOne'), box.id, { primary: true }) + b('cv-clip-final', tc('toFinal'), box.id); }
    else if (box.kind === 'take') items = box.pending ? '' : (beatOf(box.beat)?.[box.pass]?.selected === box.id ? '' : b('cv-pick-take', tc('useTake'), `${box.pass}:${box.beat}:${box.id}`, { primary: true })) + b(box.pass === 'draft' ? 'cv-clip-draft' : 'cv-clip-final', tc('again'), box.beat) + (box.pass === 'draft' ? b('cv-clip-final', tc('toFinal'), box.beat) : '');
    else if (box.kind === 'film') items = b('cv-draft', tc('makeDraft'), '', { primary: true }) + b('cv-final', tc('makeFinal'));
    return items ? `<div class="fc-menu" data-fc-menu style="left:${box.x}px;top:${box.y - 42}px">${items}</div>` : '';
  }
  // A line leaves the side of a card that faces what grew from it.
  function edgeMarkup() {
    return edges.map(edge => { const a = boxes.get(edge.from), b = boxes.get(edge.to); if (!a || !b) return ''; let d;
      if (b.y >= a.y + a.h - 4) { const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y, bend = Math.max(12, (y2 - y1) / 2); d = `M${x1} ${y1}C${x1} ${y1 + bend},${x2} ${y2 - bend},${x2} ${y2}`; }
      else { const right = b.x >= a.x, x1 = right ? a.x + a.w : a.x, y1 = a.y + a.h / 2, x2 = right ? b.x : b.x + b.w, y2 = b.y + b.h / 2, bend = Math.max(30, Math.abs(x2 - x1) / 2) * (right ? 1 : -1); d = `M${x1} ${y1}C${x1 + bend} ${y1},${x2 - bend} ${y2},${x2} ${y2}`; }
      return `<path class="${edge.soft ? 'is-soft' : edge.link ? 'is-link' : ''}${selected === edge.from || selected === edge.to ? ' is-hot' : ''}" d="${d}"/>`; }).join('');
  }
  function barMarkup() {
    const op = clips?.operation, active = running(), beats = clips?.beats || [], done = pass => beats.filter(beat => passState(beat, pass) === 'ok').length;
    const status = !clips ? tc('loading') : op && RUNNING.has(op.status)
      ? op.speaker ? tc('opCasting', { name: speakerName(op.speaker), count: (clips.casting?.[op.speaker]?.candidates?.length || 0) + 1 }) : op.status === 'assembling' ? tc('opAssembling') : tc(op.pass === 'final' ? 'opFinal' : 'opDraft', { done: done(op.pass || 'draft'), total: beats.length })
      : op?.failures?.length ? tc('opFailures', { count: op.failures.length }) : tc('idle', { draft: done('draft'), final: done('final'), total: beats.length });
    return `<div class="fc-actions">${button('cv-draft', tc('makeDraft'), { primary: true, disabled: active || !beats.length })}${button('cv-final', tc('makeFinal'), { disabled: active || !beats.length })}${button('stop', tc('stop'), { disabled: !active })}<span class="fc-status" data-running="${active}">${esc(status)}</span></div>`
      + `<div class="fc-actions"><span class="fc-status">${esc(tc('hint'))}</span>${button('cv-tidy', tc('tidy'), { quiet: true })}${button('cv-fit', tc('fit'), { quiet: true })}${button('cv-zoom-out', '−', { quiet: true })}${button('cv-zoom-in', '+', { quiet: true })}</div>`;
  }
  // The right column holds what does not fit on a card: long texts and a larger player.
  function inspectorMarkup() {
    const work = getWork(), box = boxes.get(selected) || { kind: 'story' }, id = box.id, lock = busy() || running() ? 'disabled' : '';
    const head = (label, title) => `<div class="fc-ihead"><span class="fc-kind">${esc(label)}</span><h2>${esc(title)}</h2></div>`, player = url => safeUrl(url) ? `<video src="${esc(url)}" controls preload="metadata" playsinline></video>` : '';
    if (box.kind === 'person') { const narrator = id === NARRATOR, member = work.cast.find(row => row.id === id); if (!narrator && !member) return '';
      return head(tc(narrator ? 'narratorKind' : 'person'), narrator ? tc('narrator') : member.name)
        + (narrator ? `<p class="cf-muted">${esc(tc('narratorHelp'))}</p>` : `<div class="fc-pictures">${member.references.map(row => thumb(row.sourceId, 'fc-picture')).join('')}</div>${input(`cast.${id}.name`, tc('name'), member.name, { attributes: lock })}${input(`cast.${id}.description`, tc('description'), member.description, { rows: 2, attributes: lock })}<p class="cf-muted">${esc(tc(member.characterId ? 'fromCharacter' : 'notCharacter'))}</p>`)
        + `<h3>${esc(tc('voice'))}</h3><p class="cf-muted">${esc(clips?.voices?.[id] ? tc('voiceChosenHelp') : tc('voiceHelp'))}</p>`; }
    if (box.kind === 'voice') { const item = voiceOf(box.speaker, id); return head(tc('voice'), `${speakerName(box.speaker)} · ${tc('candidate', { number: box.number + 1 })}`) + player(item?.url) + `<p class="cf-muted">${esc(seedText(item?.seed))}</p>${item?.heard ? `<p class="cf-muted">${esc(tc('heard', { text: item.heard }))}</p>` : ''}`; }
    if (box.kind === 'place') { const place = work.locations.find(row => row.id === id); if (!place) return '';
      return head(tc('place'), place.name) + `<div class="fc-pictures">${place.references.map(row => thumb(row.sourceId, 'fc-picture fc-wide')).join('') || `<span class="fc-picture fc-wide fc-nopic">${esc(tc('noPicture'))}</span>`}</div>`
        + input(`locations.${id}.name`, tc('name'), place.name, { attributes: lock }) + input(`locations.${id}.description`, tc('description'), place.description, { rows: 6, attributes: lock }); }
    if (box.kind === 'scene') { const scene = work.scenes.find(row => row.id === id); if (!scene) return '';
      return head(tc('sceneName', { number: work.scenes.indexOf(scene) + 1 }), scene.title || '') + input(`scenes.${id}.title`, tc('title'), scene.title, { attributes: lock })
        + select(`scenes.${id}.locationId`, tc('place'), scene.locationId || '', [['', tc('noPlace')], ...work.locations.map(row => [row.id, row.name])], lock)
        + input(`scenes.${id}.time`, tc('time'), scene.time, { attributes: lock }) + input(`scenes.${id}.mood`, tc('mood'), scene.mood, { attributes: lock })
        + input(`scenes.${id}.wardrobe`, tc('wardrobe'), scene.wardrobe, { rows: 4, attributes: lock, placeholder: tc('wardrobeHelp') }) + input(`scenes.${id}.blocking`, tc('blocking'), scene.blocking, { rows: 4, attributes: lock, placeholder: tc('blockingHelp') })
        + issueList((clips?.issues || []).filter(issue => issue.sceneId === id)); }
    if (box.kind === 'take') { const beat = beatOf(box.beat), take = takeOf(beat, box.pass, id);
      return head(tc('takeName', { pass: tc(box.pass), number: box.number + 1 }), beat ? tc('clipName', { number: beat.sceneIndex + 1, order: beat.index + 1 }) : '') + player(take?.url)
        + (take?.heard ? `<p class="cf-muted">${esc(tc('heard', { text: take.heard }))}</p>` : '') + (take?.stale ? `<p class="cf-muted">${esc(tc('scriptChangedHelp'))}</p>` : '') + issueList(take?.issues || []); }
    if (box.kind === 'clip') { const beat = beatOf(id), scene = beat && work.scenes.find(row => row.id === beat.sceneId); if (!scene) return `<p class="cf-muted">${esc(tc('clipGone'))}</p>`;
      const options = getOptions() || {}, speakers = [['', tc('noLine')], ...work.cast.map(row => [row.id, row.name]), [NARRATOR, tc('narrator')]];
      const shots = beat.shotIds.map(shotId => scene.shots.find(row => row.id === shotId)).filter(Boolean).map((shot, index) => { const path = `scenes.${scene.id}.shots.${shot.id}`;
        return `<fieldset class="fc-shotform"><legend>${esc(tc('shotName', { number: index + 1 }))}</legend><div class="fc-two">${select(path + '.framing', tc('framing'), shot.framing, [['', '—'], ...(options.framings || []).map(value => [value, value])], lock)}${input(path + '.duration', tc('length'), shot.duration, { type: 'number', attributes: `min="2" max="15" step="0.5" ${lock}` })}</div>`
          + input(path + '.prompt', tc('action'), shot.prompt, { rows: 5, attributes: lock }) + select(path + '.line.speaker', tc('speaker'), shot.line?.speaker || '', speakers, lock)
          + (shot.line ? input(path + '.line.text', tc('line'), shot.line.text, { rows: 2, attributes: lock }) + input(path + '.line.direction', tc('direction'), shot.line.direction, { attributes: lock }) : '') + `</fieldset>`; }).join('');
      return head(tc('clipName', { number: beat.sceneIndex + 1, order: beat.index + 1 }), scene.title || '') + shots; }
    if (box.kind === 'film') { const films = clips?.films || {}, film = pass => films[pass] && safeUrl(films[pass].url) ? `<h3>${esc(tc(pass + 'Film'))}</h3><video src="${esc(films[pass].url)}?v=${encodeURIComponent(films[pass].key || '')}" controls preload="metadata" playsinline></video>` : '';
      return head(tc('film'), work.name) + (film('final') + film('draft') || `<p class="cf-muted">${esc(tc('noFilm'))}</p>`)
        + (clips?.operation?.failures?.length ? `<h3>${esc(tc('failures'))}</h3><ul class="fc-issues">${clips.operation.failures.map(row => `<li>${esc(row.message || '')}</li>`).join('')}</ul>` : ''); }
    return head(tc('story'), work.name) + input('story.logline', tc('logline'), work.story.logline, { rows: 2, attributes: lock }) + input('story.synopsis', tc('synopsis'), work.story.synopsis, { rows: 4, attributes: lock })
      + input('story.style', tc('style'), work.story.style, { rows: 5, attributes: lock }) + (clips?.issues?.length ? `<h3>${esc(tc('checks'))}</h3>` + issueList(clips.issues) : '');
  }
  const layer = () => root?.querySelector('[data-fc-layer]');
  const cardNode = key => [...(layer()?.querySelectorAll('.fc-card') || [])].find(node => node.dataset.value === key);
  function savePositions() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (getWork()) void request(workPath('/canvas'), { positions: Object.fromEntries([...positions].filter(([key]) => boxes.has(key))) }).catch(() => {}); }, 500); }
  function drawEdges() { const svg = root?.querySelector('.fc-edges'); if (svg) svg.innerHTML = edgeMarkup(); }
  function drawMenu() { const host = layer(); if (!host) return; host.querySelector('[data-fc-menu]')?.remove(); const box = boxes.get(selected); if (box && !spot) host.insertAdjacentHTML('beforeend', menuMarkup(box)); }
  function openSpot() { const host = layer(), off = running(); host.querySelector('[data-fc-spot]')?.remove(); host.querySelector('[data-fc-menu]')?.remove();
    host.insertAdjacentHTML('beforeend', `<div class="fc-menu fc-spot" data-fc-spot style="left:${spot.x}px;top:${spot.y}px"><span class="fc-kind">${esc(tc('putHere'))}</span>${button('cv-new-person', tc('person'), { disabled: off })}${button('cv-new-place', tc('place'), { disabled: off })}${button('cv-new-scene', tc('newScene'), { disabled: off })}</div>`); }
  function closeSpot() { if (!spot) return; spot = null; layer()?.querySelector('[data-fc-spot]')?.remove(); drawMenu(); }
  function choose(key) {
    if (key === selected && !spot) return; const before = selected; selected = key; spot = null; layer()?.querySelector('[data-fc-spot]')?.remove();
    for (const item of new Set([before, key])) { const box = boxes.get(item), node = box && cardNode(item); if (node) node.outerHTML = cardMarkup(box); }
    drawEdges(); drawMenu(); render();
  }
  function render(force = false) {
    const work = getWork(); if (!root || !work) return;
    const beats = clips?.beats || [], states = beats.map(beat => [beat.id, passState(beat, 'draft'), passState(beat, 'final'), beat.duration, beat.speaker, beat.lines?.[0]?.text]);
    const bar = JSON.stringify([Boolean(clips), clips?.operation, clips?.current, pending, busy(), states]);
    if (force || bar !== barKey) { barKey = bar; root.querySelector('[data-fc-bar]').innerHTML = barMarkup(); }
    if (!clips || drag) return;
    if (!loaded) { loaded = true; positions = new Map(Object.entries(clips.canvas?.positions || {})); }
    const graph = filmCanvasGraph(work, clips), placed = placeFilmCanvas(graph, positions, wanted);
    // What was just put on a chosen spot is the chosen card, so its functions are at hand.
    if (wanted?.used) { const made = placed.fresh.find(key => key.startsWith(wanted.kind + ':')); if (made) selected = made; wanted = null; }
    boxes = new Map(placed.boxes.map(box => [box.key, box])); edges = graph.edges; if (placed.fresh.length) savePositions();
    if (!boxes.has(selected)) selected = 'story';
    const shape = JSON.stringify([placed.boxes.map(box => [box.key, box.pending]), work.name, work.story?.logline, work.duration, work.cast.map(row => [row.name, row.references[0]?.sourceId]), work.locations.map(row => [row.name, row.references[0]?.sourceId]),
      work.scenes.map(scene => [scene.title, scene.shots.length, scene.shots[0]?.prompt, scene.shots.reduce((sum, shot) => sum + shot.duration, 0)]), states, clips.voices, Object.values(clips.casting || {}).map(value => [value.chosen, value.candidates.map(item => item.ok)]),
      beats.map(beat => ['draft', 'final'].map(pass => [beat[pass]?.selected, (beat[pass]?.takes || []).map(take => [take.ok, take.stale])])), clips.operation?.speaker, running(), clips.films?.draft?.key, clips.films?.final?.key, (clips.issues || []).map(issue => issue.sceneId)]);
    if (force || shape !== layerKey) { layerKey = shape; const host = layer(), playing = host.querySelector('.fc-play'), resume = playing && !playing.paused ? playing.currentTime : null;
      host.style.width = placed.bounds.width + 'px'; host.style.height = placed.bounds.height + 'px';
      host.innerHTML = `<svg class="fc-edges" width="${placed.bounds.width}" height="${placed.bounds.height}" aria-hidden="true">${edgeMarkup()}</svg>` + placed.boxes.map(cardMarkup).join('');
      pan.setBounds(placed.bounds); if (!fitted) { fitted = true; pan.fit(); } drawMenu(); if (spot) openSpot();
      if (resume !== null) { const again = host.querySelector('.fc-play'); if (again) { again.currentTime = resume; void again.play().catch(() => {}); } } }
    const box = boxes.get(selected) || {}, beat = beatOf(box.kind === 'clip' ? box.id : box.beat);
    const detail = JSON.stringify([selected, busy(), running(), box.pending, clips.voices?.[box.id], clips.films, clips.issues, clips.operation?.failures, beat?.shotIds, beat && takeOf(beat, box.pass, box.id), box.kind === 'voice' && voiceOf(box.speaker, box.id),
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
    if (name === 'cv-select') { wanted = null; return choose(value); }
    if (name === 'cv-fit') return pan.fit();
    if (name === 'cv-zoom-in' || name === 'cv-zoom-out') return pan.zoomBy(name === 'cv-zoom-in' ? 1.25 : 0.8);
    if (name === 'cv-tidy') { positions = new Map(); fitted = false; return render(true); }
    if (name === 'cv-new-person' || name === 'cv-new-place' || name === 'cv-new-scene') { if (!spot) return; wanted = { kind: name.slice(7), x: spot.x, y: spot.y }; closeSpot(); return act(name === 'cv-new-person' ? 'add-cast' : name === 'cv-new-place' ? 'add-location' : 'add-scene'); }
    if (name === 'cv-cast') return run('/casting', { speaker: value });
    if (name === 'cv-pick-voice') { const at = value.indexOf(':'); return run('/cast', { speaker: value.slice(0, at), candidateId: value.slice(at + 1) }); }
    if (name === 'cv-pick-take') { const [pass, beatId, promptId] = value.split(':'); return run('/pick', { pass, beatId, promptId }); }
    if (name === 'cv-draft' || name === 'cv-final') return run('/produce', { pass: name === 'cv-draft' ? 'draft' : 'final' });
    if (name === 'cv-scene-draft') { const ids = (clips?.beats || []).filter(beat => 'scene:' + beat.sceneId === 'scene:' + value).map(beat => beat.id); return ids.length ? run('/produce', { pass: 'draft', beatIds: ids, assemble: false }) : undefined; }
    if (name === 'cv-clip-draft' || name === 'cv-clip-final') return run('/produce', { pass: name === 'cv-clip-draft' ? 'draft' : 'final', beatIds: [value], retake: true, assemble: false });
  }
  // The canvas has no edge: a card dropped off the top or left moves the whole plan over instead, and the view with it, so nothing appears to jump.
  function settle() { const all = [...boxes.values()]; if (!all.length || !root) return;
    const dx = Math.max(0, -Math.min(...all.map(box => box.x))), dy = Math.max(0, -Math.min(...all.map(box => box.y)));
    if (dx || dy) { for (const box of all) { box.x += dx; box.y += dy; positions.set(box.key, [box.x, box.y]); const node = cardNode(box.key); if (node) { node.style.left = box.x + 'px'; node.style.top = box.y + 'px'; } }
      const now = pan.getView(); pan.setView({ x: now.x - dx * now.scale, y: now.y - dy * now.scale, scale: now.scale }); drawEdges(); drawMenu(); }
    const bounds = { width: Math.max(400, ...all.map(box => box.x + box.w)), height: Math.max(300, ...all.map(box => box.y + box.h)) }, host = layer();
    host.style.width = bounds.width + 'px'; host.style.height = bounds.height + 'px'; pan.setBounds(bounds); }
  function reset() { clips = null; selected = 'story'; fitted = loaded = false; layerKey = inspectorKey = barKey = ''; positions = new Map(); boxes = new Map(); edges = []; drag = spot = wanted = null; clearTimeout(saveTimer);
    if (root) { layer().innerHTML = ''; root.querySelector('[data-fc-inspector]').innerHTML = ''; } }
  function mount(element) {
    root = element; root.innerHTML = `<div class="fc-bar" data-fc-bar></div><div class="fc-main"><div class="fc-viewport" data-fc-viewport tabindex="0" aria-label="${esc(tc('canvas'))}"><div class="fc-layer" data-fc-layer></div></div><aside class="fc-inspector" data-fc-inspector></aside></div>`;
    const doc = root.ownerDocument, win = doc.defaultView, view = root.querySelector('[data-fc-viewport]'); events = new win.AbortController(); const options = { signal: events.signal };
    root.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.fc-card')) { event.preventDefault(); event.target.click(); } }, options);
    // A card is moved by itself; the canvas is moved by dragging empty ground. This listener runs before the pan's.
    view.addEventListener('pointerdown', event => { const card = event.target.closest('.fc-card');
      if (!card) { if (!event.target.closest('.fc-menu')) closeSpot(); return; }
      if (event.button !== 0 || event.target.closest('button,a,input,textarea,select,.fc-play')) return;
      const at = positions.get(card.dataset.value); if (!at) return;
      event.stopPropagation(); drag = { key: card.dataset.value, id: event.pointerId, x: event.clientX, y: event.clientY, from: [...at], moved: false }; }, { ...options, capture: true });
    doc.addEventListener('pointermove', event => { if (!drag || event.pointerId !== drag.id) return;
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
      const scale = pan.getView().scale * readUiScale(win), at = [Math.round(drag.from[0] + (event.clientX - drag.x) / scale), Math.round(drag.from[1] + (event.clientY - drag.y) / scale)], box = boxes.get(drag.key), node = cardNode(drag.key);
      if (!drag.moved) pan.setView(pan.getView()); drag.moved = true; event.preventDefault(); positions.set(drag.key, at); if (box) { box.x = at[0]; box.y = at[1]; } if (node) { node.style.left = at[0] + 'px'; node.style.top = at[1] + 'px'; node.classList.add('is-dragging'); }
      drawEdges(); if (drag.key === selected) drawMenu(); }, options);
    const drop = event => { if (!drag || event.pointerId !== drag.id) return; const { key, moved } = drag; drag = null; cardNode(key)?.classList.remove('is-dragging'); if (moved) { settle(); savePositions(); } };
    doc.addEventListener('pointerup', drop, options); doc.addEventListener('pointercancel', drop, options);
    // An empty spot, pressed twice, offers what can be put there.
    view.addEventListener('dblclick', event => { if (event.target.closest('.fc-card,.fc-menu') || !clips) return; const rect = view.getBoundingClientRect(), ui = readUiScale(win), now = pan.getView();
      spot = { x: Math.round(((event.clientX - rect.left) / ui - now.x) / now.scale), y: Math.round(((event.clientY - rect.top) / ui - now.y) / now.scale) }; openSpot(); }, options);
    layerKey = inspectorKey = barKey = ''; fitted = false; pan.mount();
  }
  function unmount() { events?.abort(); events = null; clearTimeout(saveTimer); pan.dispose(); root = null; drag = null; }
  return { mount, unmount, render, tick, action, reset };
}
