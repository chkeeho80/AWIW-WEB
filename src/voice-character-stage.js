import { t } from '../shared/i18n.js';
import { renderIcon } from './icons.js';
import './locales/voice-stage.js';

// Create › Voice › Find a character voice. The video model makes the chosen character say one line in three voices; the person
// listens and keeps one as the character's own voice (the voice the Director canvas keeps too). The stage, the dock's wording
// and the requests live here; the Voice composer hands it the draft and paints.
const vs = (key, values) => t('voiceStage.' + key, values);
export const CANDIDATE_COLORS = ['#7cc7ff', '#ff9d5c', '#b48cff'];
export const CHARACTER_LINE_LIMIT = 160;
const ACTIVE = new Set(['queued', 'running']);
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const plain = value => typeof value === 'string' ? value.trim() : '';
const picture = id => `/api/gallery/images/${encodeURIComponent(id)}/thumbnail`;
const base = '/api/voice-character';

export function restoreCharacterDraft(value) {
  const directions = Array.isArray(value?.directions) ? value.directions.map(row => ({ label: plain(row?.label).slice(0, 60), ...(plain(row?.note) ? { note: plain(row.note).slice(0, 120) } : {}), how: plain(row?.how).slice(0, 200), voice: plain(row?.voice).slice(0, 200) })).filter(row => row.label && row.how && row.voice) : [];
  return {
    characterId: ID.test(value?.characterId || '') ? value.characterId : '',
    directions: directions.length === 3 ? directions : [],
    directionsLine: typeof value?.directionsLine === 'string' ? value.directionsLine.slice(0, CHARACTER_LINE_LIMIT) : '',
    directionsBy: value?.directionsBy === 'ai' ? 'ai' : value?.directionsBy === 'default' ? 'default' : '',
    auditionId: /^voice_audition_[a-f0-9-]{36}$/.test(value?.auditionId || '') ? value.auditionId : '',
  };
}

export function createVoiceCharacterStage({ request, esc, getDraft, onChange, setLine = () => {}, toast = () => {} }) {
  let polling = false;
  const state = { characters: null, loading: false, error: '', directing: false, starting: false, keeping: -1, confirmKeep: -1, dismissing: false, confirmDismiss: false, audition: null, playing: -1, ownPlaying: false };
  const draft = () => getDraft().character;
  const who = () => state.characters?.find(item => item.id === draft().characterId) || null;
  const auditioning = () => ACTIVE.has(state.audition?.status);
  const fresh = () => draft().directions.length === 3 && draft().directionsLine === plain(getDraft().text);
  async function load() {
    if (state.loading) return; state.loading = true; onChange();
    try { state.characters = (await request(base + '/characters')).items || []; state.error = ''; }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.loading = false; onChange(); }
    if (draft().characterId && !draft().auditionId && who()) await latest(draft().characterId);
  }
  async function poll() {
    const id = draft().auditionId; if (!id) { state.audition = null; return; }
    if (polling || state.audition?.id === id && !auditioning()) return;
    polling = true;
    try { const next = await request(base + '/auditions/' + encodeURIComponent(id)); const changed = JSON.stringify(next) !== JSON.stringify(state.audition); state.audition = next; if (changed) onChange(); }
    catch (error) { if (error.status === 404) { draft().auditionId = ''; state.audition = null; onChange(true); } }
    finally { polling = false; }
  }
  // What the dock's button does now, or why it cannot.
  function blocker() {
    if (state.loading && !state.characters) return vs('castLoading');
    if (!who()) return vs('castChoose');
    if (auditioning()) return vs('castMaking', { done: state.audition.candidates.filter(row => !ACTIVE.has(row.status)).length + 1 });
    const line = plain(getDraft().text);
    if (!line) return vs('castLineNeeded', { name: who().name });
    if (line.length > CHARACTER_LINE_LIMIT) return vs('castLineLong', { count: CHARACTER_LINE_LIMIT });
    if (state.directing) return vs('castDirecting');
    if (state.starting) return vs('castStarting');
    return '';
  }
  // Picking a character brings back their latest candidates (made here, by the AI tools or before), so nothing made is lost.
  async function latest(characterId) {
    try {
      const run = (await request(base + '/auditions?characterId=' + encodeURIComponent(characterId))).items?.[0];
      if (!run || draft().characterId !== characterId || draft().auditionId) return;
      Object.assign(draft(), { auditionId: run.id, directions: run.candidates.map(row => ({ label: row.label, ...(row.note ? { note: row.note } : {}), how: row.how, voice: row.voice })), directionsLine: run.line, directionsBy: 'ai' });
      state.audition = run; setLine(run.line); onChange(true);
    } catch (error) { if (error.name !== 'AbortError') state.error = error.message; onChange(); }
  }
  // Not using these candidates: asked once more on the link itself, then the three are deleted and the plan comes back.
  async function dismiss() {
    const run = state.audition; if (!run || auditioning() || state.dismissing) return;
    if (!state.confirmDismiss) { state.confirmDismiss = true; onChange(); return; }
    state.dismissing = true; state.confirmDismiss = false; onChange();
    try { await request(base + '/auditions/' + encodeURIComponent(run.id) + '/dismiss', {}); draft().auditionId = ''; state.audition = null; state.playing = -1; toast(vs('castDismissed')); }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.dismissing = false; onChange(true); }
  }
  const buttonLabel = () => fresh() ? vs('castMake') : vs('castPropose');
  async function propose() {
    const line = plain(getDraft().text); if (blocker() || !line) return;
    state.directing = true; state.error = ''; onChange();
    try { const answer = await request(base + '/directions', { characterId: who().id, line }); Object.assign(draft(), { directions: answer.directions, directionsLine: line, directionsBy: answer.by, auditionId: '' }); state.audition = null; }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.directing = false; onChange(true); }
  }
  async function make() {
    if (blocker() || !fresh()) return;
    state.starting = true; state.error = ''; onChange();
    try { state.audition = await request(base + '/auditions', { characterId: who().id, line: draft().directionsLine, directions: draft().directions }); draft().auditionId = state.audition.id; }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.starting = false; onChange(true); }
  }
  async function generate() { return fresh() ? make() : propose(); }
  async function cancel() {
    if (!auditioning()) return;
    try { state.audition = await request(base + '/auditions/' + encodeURIComponent(state.audition.id) + '/cancel', {}); } catch (error) { state.error = error.message; }
    onChange();
  }
  async function keep(index) {
    const person = who(); if (!person || state.keeping >= 0) return;
    // A voice they already have is replaced for good: asked once more on the button itself.
    if (person.ownVoice && state.confirmKeep !== index) { state.confirmKeep = index; onChange(); return; }
    state.keeping = index; state.confirmKeep = -1; onChange();
    try { state.audition = await request(base + '/auditions/' + encodeURIComponent(state.audition.id) + '/keep', { index }); toast(vs('castKept', { name: person.name }), { kind: 'success' }); await load(); }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.keeping = -1; onChange(); }
  }
  function play(root, index) {
    const videos = [...root.querySelectorAll('[data-cast-video]')], own = root.querySelector('[data-cast-own]');
    own?.pause(); state.ownPlaying = false;
    for (const video of videos) if (Number(video.dataset.castVideo) !== index) { video.pause(); }
    const video = videos.find(item => Number(item.dataset.castVideo) === index); if (!video) return;
    if (!video.paused) { video.pause(); return; }
    video.currentTime = 0; video.muted = false; void video.play().catch(() => {});
  }
  function playOwn(root) {
    const audio = root.querySelector('[data-cast-own]'); if (!audio) return;
    for (const video of root.querySelectorAll('[data-cast-video]')) video.pause();
    if (!audio.paused) { audio.pause(); return; }
    audio.currentTime = 0; void audio.play().catch(() => {});
  }
  // The stage. Without a character: the cast to choose from. With one: who they are, then the three voices — planned, being made, or made.
  function render() {
    const person = who(), d = draft();
    if (!person) {
      const people = state.characters || [];
      const list = people.length ? `<div class="cvoice-cast-people">${people.map(item => `<button type="button" class="cvoice-cast-person" data-voice-action="cast-pick" data-value="${esc(item.id)}"><img src="${esc(picture(item.pictures[0]))}" alt="" loading="lazy"><b>${esc(item.name)}</b><small>${esc(item.ownVoice ? vs('castHasVoice') : vs('castNoVoice'))}</small></button>`).join('')}</div>`
        : `<p class="cvoice-cast-empty">${esc(state.loading || !state.characters ? vs('castLoading') : vs('castNone'))}</p>`;
      return `<div class="cvoice-cast" data-voice-line-area><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas><header><span class="cvoice-hello-kicker">${esc(vs('castKicker'))}</span><h2>${esc(vs('castTitle'))}</h2><p>${esc(vs('castHelp'))}</p></header>${list}${state.error ? `<p class="cvoice-error">${esc(state.error)}</p>` : ''}</div>`;
    }
    const own = person.ownVoice ? `<span class="cvoice-cast-own"><button type="button" data-voice-action="cast-own" aria-label="${esc(vs('castPlayOwn'))}">${renderIcon('play', { size: 12 })}</button>${esc(vs('castOwnVoice'))} · <q>${esc(person.ownVoice.text)}</q><audio data-cast-own preload="none" src="${base}/characters/${encodeURIComponent(person.id)}/voice?v=${encodeURIComponent(person.ownVoice.savedAt)}"></audio></span>` : `<span class="cvoice-cast-own">${esc(vs('castNoVoiceYet'))}</span>`;
    const head = `<header class="cvoice-cast-who"><img src="${esc(picture(person.pictures[0]))}" alt=""><div><h2>${esc(person.name)}</h2><p>${own}</p></div><button type="button" class="cvoice-cast-change" data-voice-action="cast-pick" data-value=""${auditioning() ? ' disabled' : ''}>${esc(vs('castOther'))}</button></header>`;
    const run = state.audition && state.audition.id === d.auditionId ? state.audition : null;
    let body;
    if (run) {
      body = `<ol class="cvoice-cands">${run.candidates.map((row, index) => {
        const done = row.status === 'complete', kept = run.kept?.index === index, color = CANDIDATE_COLORS[index];
        const thumb = done ? `<video data-cast-video="${index}" src="${base}/auditions/${encodeURIComponent(run.id)}/candidates/${index}/video" preload="metadata" playsinline></video>` : `<img src="${esc(picture(person.pictures[0]))}" alt="">`;
        const action = done ? kept ? `<span class="cvoice-cand-kept">${renderIcon('check', { size: 13 })}${esc(vs('castKeptShort', { name: person.name }))}</span>`
          : `<button type="button" class="cvoice-cand-keep" data-voice-action="cast-keep" data-value="${index}"${state.keeping >= 0 ? ' disabled' : ''}>${esc(state.keeping === index ? vs('castKeeping') : state.confirmKeep === index ? vs('castReplace') : vs('castKeep'))}</button>`
          : row.status === 'failed' ? `<span class="cvoice-cand-error" title="${esc(row.error || '')}">${esc(vs('castFailed'))}</span>` : row.status === 'canceled' ? `<span class="cvoice-cand-note">${esc(vs('castStopped'))}</span>` : `<span class="cvoice-cand-note">${esc(row.status === 'running' ? vs('castRowMaking') : vs('castRowWaiting'))}</span>`;
        return `<li class="cvoice-cand" data-status="${esc(row.status)}"${kept ? ' data-kept' : ''} style="--cvoice-cand:${color}"><span class="cvoice-cand-n">${String(index + 1).padStart(2, '0')}</span><button type="button" class="cvoice-cand-clip" data-voice-action="cast-play" data-value="${index}"${done ? '' : ' disabled'} aria-label="${esc(vs('castListen', { label: row.label }))}">${thumb}<i>${renderIcon('play', { size: 14 })}</i></button><span class="cvoice-cand-what"><b>${esc(row.label)}</b><small>${esc(row.note || row.how)}</small></span>${action}</li>`;
      }).join('')}</ol>${auditioning() ? `<p class="cvoice-cast-hint">${esc(vs('castMakingHint'))}</p>` : `<p class="cvoice-cast-hint">${esc(vs('castAgainHint'))} <button type="button" class="cvoice-cast-link${state.confirmDismiss ? ' is-confirm' : ''}" data-voice-action="cast-dismiss"${state.dismissing || state.keeping >= 0 ? ' disabled' : ''}>${esc(vs(state.dismissing ? 'castDismissing' : state.confirmDismiss ? 'castDismissConfirm' : 'castDismiss'))}</button></p>`}`;
    } else if (fresh()) {
      body = `<ol class="cvoice-cands is-plan">${d.directions.map((row, index) => `<li class="cvoice-cand" data-status="plan" style="--cvoice-cand:${CANDIDATE_COLORS[index]}"><span class="cvoice-cand-n">${String(index + 1).padStart(2, '0')}</span><span class="cvoice-cand-what"><b>${esc(row.label)}</b><small>${esc(row.note || row.how)}</small></span></li>`).join('')}</ol><p class="cvoice-cast-hint">${esc(vs(d.directionsBy === 'ai' ? 'castPlanAi' : 'castPlanDefault'))} <button type="button" class="cvoice-cast-link" data-voice-action="cast-again"${state.directing ? ' disabled' : ''}>${esc(vs('castProposeAgain'))}</button></p>`;
    } else body = `<p class="cvoice-cast-hint is-start">${esc(vs(state.directing ? 'castDirecting' : 'castStartHint', { name: person.name }))}</p>`;
    return `<div class="cvoice-cast is-chosen" data-voice-line-area><canvas class="cvoice-line" data-voice-line aria-hidden="true"></canvas>${head}${body}${state.error ? `<p class="cvoice-error">${esc(state.error)}</p>` : ''}</div>`;
  }
  return {
    state, load, poll, blocker, buttonLabel, generate, cancel, render, who, auditioning, fresh,
    key: () => JSON.stringify([draft(), state.characters?.map(item => [item.id, item.ownVoice?.savedAt]), state.loading, state.error, state.directing, state.starting, state.keeping, state.confirmKeep, state.dismissing, state.confirmDismiss, state.audition]),
    async action(name, value, root) {
      if (name === 'cast-pick') { if (auditioning()) return; draft().characterId = ID.test(value || '') ? value : ''; Object.assign(draft(), { auditionId: '' }); state.audition = null; state.confirmKeep = -1; state.confirmDismiss = false; onChange(true); if (draft().characterId) await latest(draft().characterId); return; }
      if (name === 'cast-again') return propose();
      if (name === 'cast-dismiss') return dismiss();
      if (name === 'cast-keep') return keep(Number(value));
      if (name === 'cast-play') return play(root, Number(value));
      if (name === 'cast-own') return playOwn(root);
    },
  };
}
