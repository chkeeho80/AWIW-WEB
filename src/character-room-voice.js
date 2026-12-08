import { registerMessages, t } from './i18n.js';

// Finding the character's own voice, in the room: at face distance the person says one line three times, each in a
// different voice; the one that is kept is the voice every later video of them speaks with. The making and keeping are
// the Voice page's (the /api/voice-character routes, which the AI tools use too) — this is only the way to them from here.

registerMessages('characterRoomVoice', {
  en: {
    find: 'Find a voice', again: 'Find another voice', remove: 'Remove the voice', kicker: 'The voice', title: 'How do they sound?',
    lineHelp: 'Write one line they would say. They say it three times, each in a different voice.', linePlaceholder: 'One line this person says',
    needName: 'Give them a name first.', needPictures: 'They need a confirmed face or upper-body picture first.',
    start: 'Find three voices', directing: 'Choosing three voices to try…', starting: 'Starting…', stop: 'Stop', close: 'Close',
    making: 'Making voice {number} of 3 · about three minutes each', rowMaking: 'being made…', rowWaiting: 'waiting', rowFailed: 'could not be made', rowStopped: 'stopped',
    listenHelp: 'Tap a voice to hear it.', keep: 'This voice', keeping: 'Keeping…', replace: 'Replace the voice they have', keepNote: 'The voice you keep goes into every video with them.',
    dismiss: 'Find three other voices', kept: '{name} now has a voice of their own.', voices: 'Voices to choose from', failed: 'No voice could be made.', stopped: 'Stopped before a voice was made.',
  },
  ko: {
    find: '목소리 찾기', again: '목소리 다시 찾기', remove: '목소리 지우기', kicker: '목소리', title: '어떤 목소리인가요?',
    lineHelp: '이 사람이 할 말을 한 줄 적어 주세요. 세 가지 목소리로 한 번씩 말해 봅니다.', linePlaceholder: '이 사람이 할 말 한 줄',
    needName: '먼저 이름을 지어 주세요.', needPictures: '확정된 얼굴이나 상반신 사진이 먼저 있어야 해요.',
    start: '세 가지 목소리 찾기', directing: '시험할 목소리 세 가지를 정하는 중…', starting: '시작하는 중…', stop: '멈추기', close: '닫기',
    making: '목소리 {number}/3 만드는 중 · 하나에 3분쯤', rowMaking: '만드는 중…', rowWaiting: '기다리는 중', rowFailed: '만들지 못했어요', rowStopped: '멈춤',
    listenHelp: '말을 누르면 그 목소리로 들려줍니다.', keep: '이 목소리로', keeping: '정하는 중…', replace: '지금 목소리를 이걸로 바꾸기', keepNote: '고른 목소리가 이 사람이 나오는 영상에 항상 함께 들어갑니다.',
    dismiss: '세 가지 다시 찾기', kept: '{name}에게 자기 목소리가 생겼어요.', voices: '고를 목소리', failed: '목소리를 만들지 못했어요.', stopped: '목소리가 만들어지기 전에 멈췄어요.',
  },
});
const vv = (key, values) => t('characterRoomVoice.' + key, values);
const BASE = '/api/voice-character', ACTIVE = new Set(['queued', 'running']), LIMIT = 160;
const WAVE = Array.from({ length: 34 }, (_, n) => `<i style="--n:${n};--h:${Math.round(5 + 20 * Math.abs(Math.sin(n * .55) * Math.cos(n * .17 + 1)))}"></i>`).join('');

/**
 * One finder for the page. before(): saves the page's characters to the app (the routes read them there);
 * after(): reads them back (a kept voice is written there). onChange(): repaint.
 */
export function createCharacterRoomVoice({ fetcher, before = async () => {}, after = async () => {}, onChange = () => {}, toast = () => {}, pollMs = 2500 }) {
  const state = { characterId: '', open: false, line: '', typing: false, phase: '', error: '', audition: null, chosen: -1, playing: -1, confirm: false };
  let timer = 0, player = null;
  async function request(path, body) {
    const response = await fetcher(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(data?.error?.message || data?.message || vv('failed')), { status: response.status });
    return data?.data || data;
  }
  const running = () => ACTIVE.has(state.audition?.status);
  const silence = () => { if (player) { player.pause(); player = null; } state.playing = -1; };
  function watch() {
    clearTimeout(timer);
    if (!state.open || !running()) return;
    timer = setTimeout(async () => {
      const id = state.audition?.id;
      try { const next = await request(BASE + '/auditions/' + encodeURIComponent(id)); if (state.audition?.id === id) { const changed = JSON.stringify(next) !== JSON.stringify(state.audition); state.audition = next; if (!running()) pickFirst(); if (changed) onChange(); } }
      catch (error) { if (error.status === 404 && state.audition?.id === id) { state.audition = null; onChange(); } }
      watch();
    }, pollMs);
  }
  const pickFirst = () => { if (state.chosen < 0 || state.audition?.candidates[state.chosen]?.status !== 'complete') state.chosen = state.audition ? state.audition.candidates.findIndex(row => row.status === 'complete') : -1; };
  // Opening brings back what was last made for them and not yet kept, so nothing made is lost by walking away.
  async function open(characterId, line = '') {
    silence(); Object.assign(state, { characterId, open: true, error: '', phase: '', confirm: false, chosen: -1, audition: null, line: state.characterId === characterId && state.line ? state.line : line });
    onChange();
    try {
      await before();
      const run = (await request(BASE + '/auditions?characterId=' + encodeURIComponent(characterId))).items?.[0];
      if (run && !run.kept && state.characterId === characterId && state.open) { state.audition = run; state.line = run.line; pickFirst(); onChange(); watch(); }
    } catch { /* The finder simply starts empty. */ }
  }
  function close() { silence(); clearTimeout(timer); state.open = false; state.confirm = false; onChange(); }
  async function start() {
    const line = state.line.replace(/\s+/g, ' ').trim().slice(0, LIMIT);
    if (!line || state.phase || running()) return;
    state.error = ''; state.phase = 'directing'; onChange();
    try {
      await before();
      const answer = await request(BASE + '/directions', { characterId: state.characterId, line });
      state.phase = 'starting'; onChange();
      state.audition = await request(BASE + '/auditions', { characterId: state.characterId, line, directions: answer.directions }); state.chosen = -1;
    } catch (error) { state.error = error.status === 404 ? vv('needPictures') : error.message; }
    state.phase = ''; onChange(); watch();
  }
  async function stop() { if (!running()) return; try { state.audition = { ...state.audition, ...(await request(BASE + '/auditions/' + encodeURIComponent(state.audition.id) + '/cancel', {})) }; } catch (error) { state.error = error.message; } onChange(); watch(); }
  async function dismiss() {
    const run = state.audition; if (!run || running() || state.phase) return;
    silence(); state.phase = 'starting'; onChange();
    try { await request(BASE + '/auditions/' + encodeURIComponent(run.id) + '/dismiss', {}); state.audition = null; state.chosen = -1; } catch (error) { state.error = error.message; }
    state.phase = ''; onChange();
  }
  function listen(index) {
    const run = state.audition, row = run?.candidates[index]; if (!row || row.status !== 'complete') return;
    const same = state.playing === index; silence(); state.chosen = index; state.confirm = false;
    if (!same) {
      player = new Audio(BASE + '/auditions/' + encodeURIComponent(run.id) + '/candidates/' + index + '/voice'); state.playing = index;
      const mine = player, done = () => { if (player === mine) { player = null; state.playing = -1; onChange(); } };
      mine.addEventListener('ended', done); mine.addEventListener('error', done); mine.play().catch(done);
    }
    onChange();
  }
  async function keep(hasVoice, name) {
    const run = state.audition, index = state.chosen; if (!run || index < 0 || state.phase) return;
    // A voice they already have is replaced for good: asked once more on the button itself.
    if (hasVoice && !state.confirm) { state.confirm = true; onChange(); return; }
    silence(); state.phase = 'keeping'; state.confirm = false; onChange();
    try { await request(BASE + '/auditions/' + encodeURIComponent(run.id) + '/keep', { index }); await after(); state.audition = null; state.open = false; toast(vv('kept', { name }), { kind: 'success' }); }
    catch (error) { state.error = error.message; }
    state.phase = ''; onChange();
  }
  return {
    state, open, close, running,
    isOpen: characterId => state.open && state.characterId === characterId,
    stop() { silence(); clearTimeout(timer); },
    /** What the room shows. ctx: { characterId, name, hasVoice, esc, blocked } → { side (beside the face), foot (the dock's button), links (under the voice) } */
    view(ctx) {
      const { esc } = ctx;
      if (!this.isOpen(ctx.characterId)) return { open: false, side: '', foot: '' };
      const run = state.audition, busy = Boolean(state.phase), error = state.error ? `<p class="cs-error">${esc(state.error)}</p>` : '';
      const head = `<p class="cr-kicker">${esc(vv('kicker'))}</p><h2>${esc(vv('title'))}</h2>`;
      const shut = `<button type="button" class="cs-note-link" data-cs-action="room-voice-close">${esc(vv('close'))}</button>`;
      if (!run) {
        const need = !ctx.name ? vv('needName') : '';
        const side = `<section class="cr-voices" data-phase="line">${head}<p class="cr-voices-help">${esc(vv('lineHelp'))}</p><label class="cr-line"><span class="sr-only">${esc(vv('linePlaceholder'))}</span><textarea data-cr-line rows="2" maxlength="${LIMIT}" placeholder="${esc(vv('linePlaceholder'))}"${busy ? ' disabled' : ''}>${esc(state.line)}</textarea></label>${need ? `<p class="cs-error">${esc(need)}</p>` : ''}${error}<div class="cs-note-links cr-acts">${shut}</div></section>`;
        const foot = busy ? `<span class="cs-stage-run" role="status"><span class="cs-spin"></span>${esc(vv(state.phase === 'directing' ? 'directing' : 'starting'))}</span>`
          : `<button type="button" class="cs-stage-make" data-cs-action="room-voice-start" data-cr-voice-start${ctx.blocked || need || !state.line.trim() ? ' disabled' : ''}><span>${esc(vv('start'))}</span></button>`;
        return { open: true, side, foot };
      }
      const live = running(), at = run.candidates.findIndex(row => row.status === 'running');
      const rows = run.candidates.map((row, index) => {
        const done = row.status === 'complete', on = done && index === state.chosen;
        const what = done ? row.note || '' : vv(row.status === 'running' ? 'rowMaking' : row.status === 'failed' ? 'rowFailed' : row.status === 'canceled' ? 'rowStopped' : 'rowWaiting');
        return `<button type="button" class="cr-vo${on ? ' is-on' : ''}${state.playing === index ? ' is-saying' : ''}" data-status="${esc(row.status)}" data-cs-action="room-voice-listen" data-value="${index}" aria-pressed="${on}"${done ? '' : ' disabled'}${row.error ? ` title="${esc(row.error)}"` : ''}><p>“${esc(run.line)}”</p><span class="cr-wave">${WAVE}</span><small><b>${esc(row.label)}</b>${what ? ' · ' + esc(what) : ''}</small></button>`;
      }).join('');
      const links = live || state.chosen < 0 ? '' : `<button type="button" class="cs-note-link" data-cs-action="room-voice-dismiss"${busy ? ' disabled' : ''}>${esc(vv('dismiss'))}</button>`;
      const side = `<section class="cr-voices" data-phase="${live ? 'making' : 'made'}">${head}<p class="cr-voices-help">${esc(live ? vv('making', { number: Math.max(1, at + 1) }) : state.chosen >= 0 ? vv('listenHelp') : run.status === 'canceled' ? vv('stopped') : run.error || vv('failed'))}</p><div class="cr-vos" role="group" aria-label="${esc(vv('voices'))}">${rows}</div>${error}<div class="cs-note-links cr-acts">${links}${shut}</div></section>`;
      const foot = live ? `<span class="cs-stage-run" role="status"><span class="cs-spin"></span>${esc(vv('making', { number: Math.max(1, at + 1) }))}</span><button type="button" class="cs-stage-ghost" data-cs-action="room-voice-stop"${run.cancelRequested ? ' disabled' : ''}>${esc(vv('stop'))}</button>`
        : state.chosen < 0 ? `<button type="button" class="cs-stage-make" data-cs-action="room-voice-dismiss"${busy ? ' disabled' : ''}><span>${esc(vv('dismiss'))}</span></button>`
        : `<span>${esc(vv('keepNote'))}</span><button type="button" class="cs-stage-make" data-cs-action="room-voice-keep"${ctx.blocked || busy || state.chosen < 0 ? ' disabled' : ''}><span>${esc(vv(state.phase === 'keeping' ? 'keeping' : state.confirm ? 'replace' : 'keep'))}</span></button>`;
      return { open: true, side, foot };
    },
    /** The two links under the voice in the room's list. */
    links(ctx) {
      const { esc } = ctx;
      return `<button type="button" class="cs-note-link" data-cs-action="room-voice-open"${ctx.blocked ? ' disabled' : ''}>${esc(vv(ctx.hasVoice ? 'again' : 'find'))}</button>${ctx.hasVoice ? `<button type="button" class="cs-note-link" data-cs-action="voice-remove"${ctx.blocked ? ' disabled' : ''}>${esc(vv('remove'))}</button>` : ''}`;
    },
    /** The dock's button when everything else is there and only the voice is missing. */
    invite(ctx) { return `<button type="button" class="cs-stage-make" data-cs-action="room-voice-open"${ctx.blocked ? ' disabled' : ''}><span>${ctx.esc(vv('find'))}</span></button>`; },
    /** After every paint: the line being written stays with its writer. */
    mount(host) {
      const input = host?.querySelector('[data-cr-line]'); if (!input) return;
      const button = host.querySelector('[data-cr-voice-start]'), wasEmpty = () => !state.line.trim();
      input.addEventListener('input', () => { const empty = wasEmpty(); state.line = input.value; if (button && empty !== wasEmpty() && !button.dataset.locked) button.disabled = wasEmpty(); });
      input.addEventListener('focus', () => { state.typing = true; }); input.addEventListener('blur', () => { state.typing = false; });
      input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); button?.click(); } });
      if (button?.disabled && state.line.trim()) button.dataset.locked = '1';
      if (state.typing) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); }
    },
    action(name, node, ctx) {
      if (name === 'room-voice-open') return open(ctx.characterId, ctx.line || '');
      if (name === 'room-voice-close') return close();
      if (name === 'room-voice-start') return start();
      if (name === 'room-voice-stop') return stop();
      if (name === 'room-voice-dismiss') return dismiss();
      if (name === 'room-voice-listen') return listen(Number(node.dataset.value));
      if (name === 'room-voice-keep') return keep(ctx.hasVoice, ctx.name);
    },
  };
}
