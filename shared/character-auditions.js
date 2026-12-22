import { registerMessages, t } from './i18n.js';
import { appRequest } from './app-request.js';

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
export const vv = (key, values = {}) => t('characterRoomVoice.' + key, values);
export const BASE = '/api/voice-character', ACTIVE = new Set(['queued', 'running']), LIMIT = 160;
/**
 * One finder for the page. before(): saves the page's characters to the app (the routes read them there);
 * after(): reads them back (a kept voice is written there). onChange(): repaint.
 */
export function createCharacterAuditions({ fetcher, before = async () => {}, after = async () => {}, onChange = () => {}, toast = (_message, _options) => {}, pollMs = 2500 }) {
  const state = { characterId: '', open: false, line: '', typing: false, phase: '', error: '', audition: null, chosen: -1, playing: -1, confirm: false };
  let timer = 0, player = null;
  async function request(path, body) {
    const data = await appRequest(path, { body, fetcher, fallback: vv('failed') });
    return data?.data || data;
  }
  function trial(value) {
    if (!value?.id || !Array.isArray(value.candidates)) throw new Error(vv('failed'));
    return value;
  }
  const running = () => ACTIVE.has(state.audition?.status);
  const silence = () => { if (player) { player.pause(); player = null; } state.playing = -1; };
  function watch() {
    clearTimeout(timer);
    if (!state.open || !running()) return;
    timer = setTimeout(async () => {
      const id = state.audition?.id;
      try { const next = await request(BASE + '/auditions/' + encodeURIComponent(id)); if (state.audition?.id === id) { const changed = JSON.stringify(next) !== JSON.stringify(state.audition); state.audition = trial(next); if (!running()) pickFirst(); if (changed) onChange(); } }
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
      if (run && !run.kept && state.characterId === characterId && state.open) { state.audition = trial(run); state.line = run.line; pickFirst(); onChange(); watch(); }
    } catch { /* The finder simply starts empty. */ }
  }
  function close() { silence(); clearTimeout(timer); state.open = false; state.confirm = false; onChange(); }
  async function start() {
    const line = state.line.replace(/\s+/g, ' ').trim().slice(0, LIMIT);
    if (!line || state.phase || running()) return;
    const owner = state.characterId;
    state.error = ''; state.phase = 'directing'; onChange();
    try {
      await before();
      if (!state.open || owner !== state.characterId) return;
      const answer = await request(BASE + '/directions', { characterId: owner, line });
      if (!state.open || owner !== state.characterId) return;
      state.phase = 'starting'; onChange();
      const run = await request(BASE + '/auditions', { characterId: owner, line, directions: answer.directions });
      if (owner !== state.characterId) return;
      state.audition = trial(run); state.chosen = -1;
      if (!running()) pickFirst();
    } catch (error) { state.error = error.status === 404 ? vv('needPictures') : error.message; }
    finally {
      if (owner === state.characterId) { state.phase = ''; onChange(); watch(); }
    }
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
    state, open, close, running, start, cancel:stop, dismiss, listen, keep,
    isOpen: characterId => state.open && state.characterId === characterId,
    stop() { state.open=false; silence(); clearTimeout(timer); },
  };
}
