// The making box of the cards that are made another way: a new character, a sound, a movement carried over, clips joined.
import { html } from 'lit';
import type { Card, Kind } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { count, flag, named, pick, seconds, songAt, songSkip, words } from './form.ts';
import type { Choice } from './form.ts';
import { ICON } from './icons.ts';
import { CAST_MODELS, RATIOS } from './rules.ts';
import { soundSummary } from './sound-rules.ts';
import { tr } from './words.ts';

export const ratios: Choice[] = Object.keys(RATIOS).map(name => [name, name]);
const line = (label: string, value: string, max: number, placeholder: string, change: (value: string) => void) => html`<label class="field"><span>${tr(label)}</span>
  <input class="input" maxlength=${max} .value=${value} placeholder=${tr(placeholder)} @change=${(event: Event) => change((event.target as HTMLInputElement).value.trim())}></label>`;

/** Who a person is, and what they usually wear: that goes with every picture and video made with them unless a card says otherwise. */
export function characterForm(desk: Desk, card: Card, make: unknown) {
  const name = line('nameLabel', card.title, 120, card.casting ? 'namePlaceholderCast' : 'nameLabel', title => desk.set(card, { title })), wear = line('wearLabel', card.wear || '', 300, 'wearPlaceholder', text => desk.set(card, { wear: text }));
  if (!card.casting) return html`${name}${wear}<p class="note">${tr('wearNote')}</p>${card.about ? html`<p class="note"><b>${tr('aboutLabel')}</b> ${card.about}</p>` : ''}
    ${desk.boards.castHere(card.characterId) ? html`<div class="row"><button type="button" class="btn" @click=${() => desk.go(desk.growCast(card))}>${tr('castGrow')}</button><span class="note">${tr('castHere')}</span></div>` : ''}`;
  const all = Object.keys(CAST_MODELS), chosen = card.models?.length ? card.models : all;
  const toggle = (id: string) => { const next = all.filter(row => row === id ? !chosen.includes(row) : chosen.includes(row)); if (next.length) desk.edit(() => { if (next.length === all.length) delete card.models; else card.models = next; }); };
  return html`${name}${words(desk, card, 'prompt', 'promptCast', Boolean(card.characterId))}${wear}
    <div class="row">${named('castWay', pick('castWay', [['one', tr('castWayOne')], ['many', tr('castWayMany')]], card.spread ? 'many' : 'one', way => desk.set(card, { spread: way === 'many' || undefined, models: undefined })))}
      ${card.spread ? all.map(id => html`<button type="button" class="chip ${chosen.includes(id) ? 'on' : ''}" aria-pressed=${chosen.includes(id)} @click=${() => toggle(id)}>${CAST_MODELS[id]}</button>`)
        : pick('castModels', Object.entries(CAST_MODELS), card.models?.[0] || 'z-image-turbo', id => desk.set(card, { models: id === 'z-image-turbo' ? undefined : [id] }))}</div>
    <p class="note">${tr(card.characterId ? 'castNoteMore' : 'castNote')}</p>${make}`;
}
export function audioForm(desk: Desk, card: Card, model: unknown) {
  const music = card.mode === 'music', effect = card.mode === 'sound', long = card.seconds || 60;
  return html`${words(desk, card, 'prompt', music ? 'promptMusic' : effect ? 'promptSoundFx' : 'promptVoice')}${music ? words(desk, card, 'lyrics', 'lyrics') : ''}
    <div class="row opts dc-opts">${named('soundKind', pick('soundKind', [['voice', tr('voice')], ['music', tr('music')], ['sound', tr('soundEffect')]], card.mode || 'voice', mode => desk.set(card, { mode, ...(mode === card.mode ? {} : { recipeId: undefined, steps: undefined }) })))}${music || effect ? model : ''}
      ${music || effect ? named('length', pick('length', seconds([...new Set([...(music ? [30, 60, 120, 180] : [5, 10, 20, 30, 60, 120]), long])].sort((a, b) => a - b)), long, n => desk.set(card, { seconds: Number(n) }), { field: 'seconds' }))
        : named('voice', pick('voice', [['', tr('voiceDefault')], ...desk.boards.voices.map((row): Choice => [row.id, row.label])], card.voiceId || '', voiceId => desk.set(card, { voiceId })))}</div>`;
}
/** One of the things a card is made from, in a list; without it the row says what is missing. */
const part = (kind: Kind, text: string, there: boolean, more: unknown = '') => html`<li>${more ? '' : html`<i>${ICON[kind]}</i>`}${more}<span class="cut ${there ? '' : 'empty'}">${text}</span></li>`;

/** The one wired picture gives the person, the one wired video the movement. */
export function motionForm(desk: Desk, card: Card) {
  const ins = desk.view.inputs(card), swap = card.engine === 'swap', pictures = ins.filter(row => row.kind === 'image'), clips = ins.filter(row => row.kind === 'video');
  const row = (list: Card[], kind: Kind, empty: string) => part(kind, list.length === 1 ? desk.view.titleOf(list[0]) : tr(list.length ? 'motionOne' : empty), list.length === 1 && Boolean(desk.media(list[0])));
  const shown = clips.length === 1 && !desk.view.result(card) ? desk.media(clips[0]) : null, several = shown?.kind === 'video' && desk.boards.severalMove(clips[0], shown.key);
  return html`<ol class="parts">${row(pictures, 'image', 'motionNoPicture')}${row(clips, 'video', 'motionNoVideo')}</ol>
    ${several ? html`<p class="note warn"><b>${tr('motionSeveral')}</b> ${tr('motionSeveralHint')}</p>` : ''}<p class="note">${tr(swap ? 'motionSwapNote' : 'motionNote')}</p>`;
}
export function motionOptions(desk: Desk, card: Card) {
  const swap = card.engine === 'swap';
  return html`${named('motionEngine', pick('motionEngine', [['scail', tr('motionMove')], ['swap', tr('motionSwap')]], swap ? 'swap' : 'scail', engine => desk.set(card, { engine: engine === 'swap' ? 'swap' : undefined })))}
    ${swap ? named('motionPace', pick('motionPace', [['detail', tr('motionPaceDetail')], ['fast', tr('motionPaceFast')]], card.pace || 'detail', pace => desk.set(card, { pace: pace === 'fast' ? 'fast' : undefined })))
      : named('ratio', pick('ratio', ratios, card.ratio || '9:16', ratio => desk.reshape(card, ratio), { field: 'ratio' }))}
    ${named('length', pick('length', seconds(swap ? [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60] : [4, 5, 6, 7, 8, 10, 12, 15]), card.seconds || 5, n => desk.set(card, { seconds: Number(n) }), { field: 'seconds' }))}
    ${count('motionBegin', card.begin || 0, begin => desk.set(card, { begin: begin === undefined ? begin : Math.round(begin * 10) / 10 }), { hint: 'motionBeginHint', step: .1 })}`;
}
const spokenPreset = (desk: Desk) => ['shorts', 'drama'].includes(desk.board!.preset?.id || '');
const bedsOf = (desk: Desk, card: Card) => desk.view.inputs(card).filter(row => row.kind === 'audio');
const hasSong = (desk: Desk, card: Card) => bedsOf(desk, card).some(row => row.mode === 'music');

/** Nothing new is made: the wired videos play one after another. With a place in the song it is one cut made of its pieces. */
export function joinForm(desk: Desk, card: Card) {
  const { view } = desk, clips = view.inputs(card).filter(row => row.kind === 'video'), beds = bedsOf(desk, card), pieces = Number.isFinite(card.at);
  const move = (row: Card, index: number, step: number) => html`<button type="button" class="btn plain" title=${tr(step < 0 ? 'joinUp' : 'joinDown')} aria-label=${tr(step < 0 ? 'joinUp' : 'joinDown')} ?disabled=${!clips[index + step]} @click=${() => desk.moveClip(card, row.id, step)}>${step < 0 ? '↑' : '↓'}</button>`;
  return html`${clips.length || beds.length ? html`<ol class="parts">${clips.map((row, index) => html`<li><b>${index + 1}</b><i>${ICON.video}</i><span class="cut ${desk.media(row) ? '' : 'empty'}">${view.titleOf(row)}</span>${pieces ? html`${move(row, index, -1)}${move(row, index, 1)}` : ''}</li>`)}
      ${beds.map(row => html`<li class="bed"><b>♪</b><i>${ICON.audio}</i><span class="cut ${desk.media(row) ? '' : 'empty'}">${view.titleOf(row)}</span></li>`)}</ol>` : ''}
    <p class="note">${tr(!clips.length ? 'joinEmpty' : pieces ? 'piecesNote' : 'joinNote')}</p>
    ${!pieces && clips.length ? html`<div class="row sound"><span class="grow">${soundSummary(desk, card) || tr('soundNone2')}</span><button type="button" class="btn" @click=${() => { desk.soundOpen = true; desk.paint(); }}>${tr('soundOpen')}</button></div>` : ''}`;
}
export function joinOptions(desk: Desk, card: Card) {
  const pieces = Number.isFinite(card.at), song = hasSong(desk, card), lyric = song && !spokenPreset(desk), clips = desk.view.inputs(card).some(row => row.kind === 'video');
  return html`${song && (pieces || !spokenPreset(desk)) ? html`${songAt(desk, card, 'piecesAtHint', '–')}${pieces ? songSkip(desk, card) : ''}` : ''}
    ${song && !pieces ? flag(desk, card, 'titled', 'joinTitled', 'joinTitledHint') : ''}
    ${!pieces && (song || clips) ? html`${flag(desk, card, 'subtitled', lyric ? 'joinSubtitled' : 'joinLines', lyric ? 'joinSubtitledHint' : 'joinLinesHint')}
      ${card.subtitled && !lyric ? named('joinLinesAt', pick('joinLinesAt', [['', tr('joinLinesAtDefault')], ['top', tr('joinLinesAtTop')], ['middle', tr('joinLinesAtMiddle')], ['bottom', tr('joinLinesAtBottom')]], card.captionAt || '', captionAt => desk.set(card, { captionAt }))) : ''}` : ''}`;
}
