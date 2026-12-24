import { t } from './i18n.js';
import './locales/voice-stage.js';
const vs = (key, values) => t('voiceStage.' + key, values);
export const CHARACTER_LINE_LIMIT = 160;
const ACTIVE = new Set(['queued', 'running']);
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const plain = value => typeof value === 'string' ? value.trim() : '';
export const base = '/api/voice-character';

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

export function createVoiceAudition({request,getDraft,onChange,setLine=()=>{},toast=()=>{}}){
  let polling = false, selection = 0;
  const state = { characters: null, loading: false, error: '', directing: false, starting: false, keeping: -1, cancelling: false, confirmKeep: -1, dismissing: false, confirmDismiss: false, audition: null, playing: -1, ownPlaying: false };
  const draft = () => getDraft().character;
  const who = () => state.characters?.find(item => item.id === draft().characterId) || null;
  const auditioning = () => ACTIVE.has(state.audition?.status);
  const fresh = () => draft().directions.length === 3 && draft().directionsLine === plain(getDraft().text);
  async function load(withLatest = true) {
    if (state.loading) return; state.loading = true; onChange();
    try { state.characters = (await request(base + '/characters')).items || []; state.error = ''; }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.loading = false; onChange(); }
    if (withLatest && draft().characterId && !draft().auditionId && who()) await latest(draft().characterId);
  }
  async function poll() {
    const id = draft().auditionId, own = selection; if (!id) { state.audition = null; return; }
    if (polling || state.cancelling || state.audition?.id === id && !auditioning()) return;
    polling = true;
    try { const next = await request(base + '/auditions/' + encodeURIComponent(id));
      if(own!==selection||id!==draft().auditionId||next.id!==id||next.characterId&&next.characterId!==draft().characterId)return; const changed = JSON.stringify(next) !== JSON.stringify(state.audition); state.audition = next; if (changed) onChange(); }
    catch (error) { if (own===selection && id===draft().auditionId && (error.statusCode ?? error.status) === 404) { draft().auditionId = ''; state.audition = null; onChange(true); } }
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
    const own = selection;
    try {
      const original = getDraft().text;
      const run = (await request(base + '/auditions?characterId=' + encodeURIComponent(characterId))).items?.[0];
      if (own !== selection || !run || getDraft().text!==original || run.characterId && run.characterId!==characterId || draft().characterId !== characterId || draft().auditionId) return;
      Object.assign(draft(), { auditionId: run.id, directions: run.candidates.map(row => ({ label: row.label, ...(row.note ? { note: row.note } : {}), how: row.how, voice: row.voice })), directionsLine: run.line, directionsBy: 'ai' });
      state.audition = run; setLine(run.line); onChange(true);
    } catch (error) { if (own === selection && error.name !== 'AbortError') { state.error = error.message; onChange(); } }
  }
  // Not using these candidates: asked once more on the link itself, then the three are deleted and the plan comes back.
  async function dismiss() {
    const run = state.audition; if (!run || auditioning() || state.dismissing) return;
    if (!state.confirmDismiss) { state.confirmKeep = -1; state.confirmDismiss = true; onChange(); return; }
    state.dismissing = true; state.confirmDismiss = false; onChange();
    try { await request(base + '/auditions/' + encodeURIComponent(run.id) + '/dismiss', {}); draft().auditionId = ''; state.audition = null; state.playing = -1; toast(vs('castDismissed')); }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.dismissing = false; onChange(true); }
  }
  const buttonLabel = () => fresh() ? vs('castMake') : vs('castPropose');
  async function propose() {
    const line = plain(getDraft().text); if (blocker() || !line) return;
    selection++;
    state.directing = true; state.error = ''; onChange();
    try { const answer = await request(base + '/directions', { characterId: who().id, line }); Object.assign(draft(), { directions: answer.directions, directionsLine: line, directionsBy: answer.by, auditionId: '' }); state.audition = null; }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.directing = false; onChange(true); }
  }
  async function make() {
    if (blocker() || !fresh()) return;
    selection++;
    state.starting = true; state.error = '';state.confirmDismiss = false;state.confirmKeep = -1;onChange();
    try {
      const characterId = who().id;
      const run = await request(base + '/auditions', { characterId, line: draft().directionsLine, directions: draft().directions });
      if (!run?.id || (run.characterId && run.characterId !== characterId)) throw Error(vs('castFailed'));
      state.audition = run; draft().auditionId = run.id;
    }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.starting = false; onChange(true); }
  }
  async function generate() { return fresh() ? make() : propose(); }
  async function cancel() {
    if (!auditioning() || state.cancelling) return;
    const {id} = state.audition;
    selection++; state.cancelling = true; onChange();
    try {
      const result = await request(base + '/auditions/' + encodeURIComponent(id) + '/cancel', {});
      if (result?.id === id && draft().auditionId === id) state.audition = result;
    } catch (error) { state.error = error.message; }
    state.cancelling = false; onChange();
  }
  async function keep(index) {
    const person = who(); if (!person || state.keeping >= 0 || state.dismissing || state.audition?.candidates?.[index]?.status !== 'complete' || state.audition?.characterId && state.audition.characterId !== person.id) return;
    // A voice they already have is replaced for good: asked once more on the button itself.
    state.confirmDismiss = false;
    if (person.ownVoice && state.confirmKeep !== index) { state.confirmKeep = index; onChange(); return; }
    state.keeping = index; state.confirmKeep = -1; onChange();
    try { state.audition = await request(base + '/auditions/' + encodeURIComponent(state.audition.id) + '/keep', { index }); toast(vs('castKept', { name: person.name }), { kind: 'success' }); await load(); }
    catch (error) { if (error.name !== 'AbortError') state.error = error.message; }
    finally { state.keeping = -1; onChange(); }
  }
  return {state,load,poll,blocker,buttonLabel,generate,cancel,who,auditioning,fresh,draft,
    async action(name,value){
      if (name === 'cast-pick') {
        if (auditioning() || state.starting || state.directing || state.keeping>=0 || state.dismissing) return;
        const characterId = ID.test(value || '') ? value : '';
        if (characterId === draft().characterId) return;
        selection++;
        Object.assign(draft(), restoreCharacterDraft({characterId}));
        Object.assign(state, {audition:null, confirmKeep:-1, confirmDismiss:false, playing:-1, ownPlaying:false, error:''});
        onChange(true);
        if (characterId) await latest(characterId);
        return;
      }
      if (name === 'cast-again') return propose();
      if (name === 'cast-dismiss') return dismiss();
      if (name === 'cast-keep') return keep(Number(value));
    }
  };
}
