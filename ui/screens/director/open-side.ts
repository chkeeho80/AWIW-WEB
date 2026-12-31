// The right side of an opened card (open-card.ts): what it is told, what is minded, the model and the values it is made with, and
// what makes it. A take the pointer rests on is read here as it was made, with what differs from the card in another colour.
import { css, html } from 'lit';
import type { Card, Settings, Take } from '../../data/director-types.ts';
import type { EngineCatalog } from '../../data/director-board.ts';
import { shownTake } from '../../data/director-board.ts';
import { kindOf, VIDEO_MAKERS } from '../../../shared/canvas-direct.js';
import { goesInEnglish } from '../../../shared/spoken-lines.js';
import { CAPTIONS, LEVELS } from '../../../shared/canvas-direct-join.js';
import { CAPTION_LOOKS } from '../../../shared/caption-looks.js';
import { KEYS, METERS, SONG_MODELS, SOUND_MODEL, SPEECH, SUNG } from '../../../shared/canvas-direct-sound.js';
import { base, emit } from '../../parts/base.ts';
import { openLoraDial } from '../../parts/lora-dial/dial.ts';
import { modelDot, modelFaceStyles } from '../../parts/model-chooser/chooser.ts';
import { DIRECT_KINDS, editorOf, fromPictures, isSound, lockSeed, makerOf, materials, mindable, modelIn, MOST_LORAS, nameOf, onwards, outOfDate, say, seedOf, shapeOf, SHAPES, sizeFor, stopping, takesSize, unfit, voicesOver, wordsOf, unsaid } from './direct.ts';
import type { DirectKind } from './direct.ts';
import { fileStem } from './form.ts';
import { DeskPart, deskStyles } from './part.ts';
import { sideStyles } from './open-card-styles.ts';
import { spell } from './time-line.ts';
import './value.ts';

type Choice = { value: string; label: string };
type Range = { min: number; max: number; by: number };
const list = (values: readonly string[], name = (value: string) => value): Choice[] => values.map(value => ({ value, label: name(value) }));

export class OpenSide extends DeskPart {
  static properties = { card: { attribute: false }, over: { attribute: false }, catalog: { attribute: false }, planning: { type: Boolean }, look: { attribute: false }, fine: { state: true }, adding: { state: true }, saying: { state: true } };
  declare card: Card;
  /** The take the pointer rests on. */
  declare over: Take | null;
  declare catalog: EngineCatalog | null;
  /** The next length is being set on the line of time. */
  declare planning: boolean;
  /** Of a film to be joined: '' not made yet, 'same' as it was made, 'new' something was changed since. */
  declare look: '' | 'same' | 'new';
  declare fine: boolean;
  /** Something of one's own to mind is being written. */
  declare adding: boolean;
  /** The words really sent are shown. */
  declare saying: boolean;
  static styles = [base, deskStyles, modelFaceStyles, sideStyles, css`
    :host { display: flex; flex-direction: column; min-height: 0; font-size: var(--font-size-open-small); line-height: 1.5; }
    /* (What is told scrolls when there is no room for all of it; the button that makes it always stands.) */
    .told { display: flex; flex-direction: column; flex: 0 1 auto; gap: calc(var(--u) * 1.3); min-height: 0; margin: 0 -6px; padding: 0 6px calc(var(--u) * 1.3); overflow: hidden auto; scrollbar-width: none; mask-image: linear-gradient(to top, transparent, var(--canvas-black) calc(var(--u) * 1.3)); }
    .told > *, .doing { flex: none; }
    .care > small { display: block; margin-bottom: calc(var(--u) * .4); }
    .new-care { width: calc(var(--u) * 13); outline: none; user-select: text; }
    .sent { margin-top: calc(var(--u) * .8); color: var(--canvas-soft); line-height: 1.6; overflow-wrap: anywhere; user-select: text; }
    .sent.note { font-size: var(--font-size-open-note); opacity: .8; }
    .care > .quiet { display: block; margin-top: calc(var(--u) * .5); font-size: var(--font-size-open-note); }
    .vals { display: flex; flex-wrap: wrap; gap: calc(var(--u) * 1.2) calc(var(--u) * 2); }
    .seed { text-align: left; line-height: 1.15; }
    .seed small { display: block; margin-bottom: calc(var(--u) * .15); }
    .seed b { display: block; font-size: var(--font-size-open-value); font-weight: var(--weight-medium); letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
    .seed:hover b, .seed[aria-pressed=true] b { color: var(--canvas-accent); }
    .seed.differs b { color: var(--canvas-warm); }
    @keyframes lit { 0%, 55% { filter: drop-shadow(0 0 calc(var(--u) * .25) var(--canvas-accent)); } }
    @container style(--motion:full) { .lit { animation: lit 2s var(--ease-out); } }
    .fine { display: flex; flex-direction: column; gap: calc(var(--u) * 1.1); }
    .loras { display: flex; flex-wrap: wrap; align-items: flex-end; gap: calc(var(--u) * .7) calc(var(--u) * 1.6); }
    .loras span { display: flex; align-items: flex-end; gap: calc(var(--u) * .5); }
    .off { color: var(--canvas-soft); font-size: var(--font-size-open-text); line-height: 1.3; }
    .off:hover { color: var(--canvas-ink); }
  `];
  constructor() { super(); this.over = null; this.catalog = null; this.planning = false; this.look = ''; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  /** Where the first words of a new card are written, if that is here. */
  focusWords() { const words = this.renderRoot.querySelector<HTMLTextAreaElement>('textarea.words'), blank = words && /\[[^\]]+\]/.exec(words.value); words?.focus({ preventScroll: true }); if (blank) words!.setSelectionRange(blank.index, blank.index + blank[0].length); }

  /** The model and its values were just put in from elsewhere: they are shown, and light up once. */
  light() { this.fine = true; void this.updateComplete.then(() => { for (const part of this.renderRoot.querySelectorAll<HTMLElement>('.model, .fine')) { part.classList.remove('lit'); void part.offsetWidth; part.classList.add('lit'); } }); }

  // --- the hands -----------------------------------------------------------
  #set(values: Partial<Settings>) { this.desk.setValues(this.card, values); }
  #generation(values: Settings['generation']) { this.#set({ generation: { ...this.card.settings?.generation, ...values } }); }
  #cared = (event: Event) => { if (!this.adding) return; this.adding = false; const line = (event.target as HTMLInputElement).value.trim(), { card } = this; if (line && !card.ownCare?.includes(line)) this.desk.set(card, { ownCare: [...card.ownCare || [], line] }); };
  #addLora = () => {
    const { desk, card } = this, { choice } = modelIn(desk, card), rows = () => card.settings?.loras || [];
    desk.go(desk.boards.loraFiles(card.kind === 'video' ? 'video' : 'image').then(files => { openLoraDial(() => ({ source: desk.boards.loraSource(() => [choice?.file || ''].filter(Boolean), () => card, choice), files, selected: rows().map(row => row.name), label: choice?.name,
      add: name => { if (rows().length >= MOST_LORAS) { desk.toast(say('loraMost', { n: MOST_LORAS }), { kind: 'error' }); return false; } this.#set({ loras: [...rows(), { name, strengthModel: 1, strengthClip: 1 }] }); return true; } })); }));
  };

  // --- the values ----------------------------------------------------------
  /** One of the card's own values: a number to drag, or one of a few. What another take was made with shows where it differs. */
  #value(label: string, key: keyof Settings, now: string | number, how: { range?: Range; choices?: Choice[]; shown?: string; small?: boolean; keep?: (value: string | number) => Partial<Settings> }) {
    const { over, card } = this, mine = card.settings?.[key], theirs = over?.settings[key];
    return html`<awiw-card-value ?small=${how.small} .label=${label} .value=${now} .shown=${how.shown ?? how.choices?.find(row => row.value === String(now))?.label ?? ''} .range=${how.range} .choices=${how.choices} ?differs=${Boolean(over) && String(mine ?? '') !== String(theirs ?? '')}
      @value=${(event: CustomEvent<string | number>) => this.#set(how.keep ? how.keep(event.detail) : { [key]: event.detail === '' ? undefined : event.detail })}></awiw-card-value>`;
  }
  #sized(seen: Settings, given: boolean, by: Range) {
    const { desk, card, over } = this, own = card.settings || {}, free = !given || Boolean(seen.resize), long = Math.max(seen.width || 1024, seen.height || 1024), shapes = [...given ? [{ value: '', label: say('same') }] : [], ...list(Object.keys(SHAPES))];
    return html`<awiw-card-value .label=${say('shape')} .value=${free ? shapeOf(seen) : ''} .shown=${free ? shapeOf(seen) : say('same')} .choices=${shapes} ?differs=${Boolean(over) && shapeOf(own) !== shapeOf(seen)} @value=${(event: CustomEvent<string>) => { this.#set(event.detail ? { ...sizeFor(card, event.detail, long), resize: given || undefined } : { resize: undefined }); if (!desk.media(card)) desk.set(card, { size: undefined }); }}></awiw-card-value>
      ${free || card.kind === 'video' ? html`<awiw-card-value .label=${say('size')} .value=${Math.min(long, by.max)} .range=${by} ?differs=${Boolean(over) && Math.max(own.width || 0, own.height || 0) !== long} @value=${(event: CustomEvent<number>) => this.#set(sizeFor(card, shapeOf(own), event.detail))}></awiw-card-value>` : ''}`;
  }
  #seed(seen: Settings, made?: Take) {
    const { over, card, desk } = this, held = seedOf(card, seen), last = seedOf(card, made?.settings), still = over || card.lock;
    return html`<button type="button" class="seed ${over && last !== held ? 'differs' : ''}" title=${say('seedHint')} aria-pressed=${Boolean(card.lock)} @click=${() => lockSeed(desk, card)}><small>${say('seed')}${still || made ? ' · ' + say(over ? 'seedThis' : card.lock ? 'seedLock' : 'seedNew') : ''}</small><b>${still ? held : last ?? say('seedNew')}</b></button>`;
  }
  #loras(added: NonNullable<Settings['loras']>) {
    const own = this.card.settings?.loras || [];
    return html`<div class="loras">${added.map((row, at) => html`<span><button type="button" class="off" title=${say('loraDrop', { name: fileStem(row.name) })} aria-label=${say('loraDrop', { name: fileStem(row.name) })} @click=${() => this.#set({ loras: own.filter((_, index) => index !== at) })}>×</button><awiw-card-value small .label=${fileStem(row.name)} .value=${row.strengthModel} .range=${{ min: -2, max: 2, by: .05 }} @value=${(event: CustomEvent<number>) => this.#set({ loras: own.map((one, index) => index === at ? { ...one, strengthModel: event.detail, strengthClip: event.detail } : one) })}></awiw-card-value></span>`)}<button type="button" class="quiet" @click=${this.#addLora}>${say('loraAdd')}</button></div>`;
  }
  /** What each kind of card is made with: its main values, the finer ones, and the names of those for the button that opens them. */
  #values(kind: string, seen: Settings, made?: Take): { main: unknown; fine?: unknown; names?: string[] } {
    const { desk, card, over } = this, board = desk.board!, seed = this.#seed(seen, made), auto = (rows: string[] = []) => [{ value: '', label: say('auto') }, ...list(rows)];
    if (kind === 'image') {
      const edits = over ? Boolean(over.inputs?.length) : fromPictures(board, card), model = modelIn(desk, card, seen, edits), recipe = this.catalog?.recipes?.find(row => row.id === seen.recipeId), { generation = {} } = seen, held = card.settings?.generation || {}, sized = takesSize(desk, card);
      const number = (key: 'steps' | 'cfg', value: number | undefined, range: Range) => html`<awiw-card-value small .label=${say(key)} .value=${value ?? ''} .range=${range} @value=${(event: CustomEvent<number>) => edits ? this.#set({ editSteps: event.detail }) : this.#generation({ [key]: event.detail })}></awiw-card-value>`;
      const way = (key: 'sampler' | 'scheduler') => html`<awiw-card-value small .label=${say(key)} .value=${held[key] || ''} .shown=${generation[key] || recipe?.defaults?.[key] || say('auto')} .choices=${auto(this.catalog?.options?.[`${key}s`])} @value=${(event: CustomEvent<string>) => this.#generation({ [key]: event.detail || undefined })}></awiw-card-value>`;
      return { main: html`${sized ? this.#sized(seen, edits, { min: 512, max: 2048, by: 64 }) : ''}${seed}`, names: [say('steps'), ...edits ? [] : [say('cfg'), say('sampler')], ...sized ? [say('lora')] : []],
        fine: html`<div class="vals">${number('steps', edits ? seen.editSteps ?? editorOf(seen)?.steps : generation.steps ?? model.choice?.steps, { min: 1, max: 100, by: 1 })}${edits ? '' : html`${number('cfg', generation.cfg ?? model.choice?.cfg ?? 1, { min: 1, max: 15, by: .1 })}${way('sampler')}${way('scheduler')}`}</div>
          ${sized ? this.#loras(seen.loras || []) : ''}${!edits && recipe?.supportsNegativePrompt ? html`<textarea class="short" aria-label=${say('neg')} placeholder=${say('neg')} .value=${seen.negativePrompt || ''} @input=${(event: Event) => this.#set({ negativePrompt: (event.target as HTMLTextAreaElement).value })}></textarea>` : ''}` };
    }
    if (kind === 'video') {
      const maker = over?.maker || makerOf(desk, card, seen), follow = VIDEO_MAKERS[maker as 'scail-2']?.follow, rows = materials(board, card), given = rows.some(row => ['start', 'from'].includes(row.role)) || Boolean(follow) && rows.some(row => row.role !== 'motion'), recipe = this.catalog?.recipes?.find(row => row.id === maker);
      const quick = recipe?.samplingProfiles?.find(row => row.id !== 'base' && row.available !== false), steps = recipe?.limits?.steps, song = rows.some(row => row.role === 'song'), fast = seen.samplingProfileId && quick?.id === seen.samplingProfileId;
      const range = steps && steps.min < steps.max && !fast ? { min: steps.min, max: steps.max, by: 1 } : undefined, own = !seen.videoModel && !seen.modelName;
      return { main: html`${maker === 'h3-swap' ? '' : this.#sized(seen, given, { min: 512, max: follow ? 1120 : 1344, by: 32 })}${follow || song ? '' : this.#value(say('ownSound'), 'generateAudio', seen.generateAudio === false ? 'no' : 'yes', { choices: [{ value: 'yes', label: say('soundYes') }, { value: 'no', label: say('soundNo') }], keep: value => ({ generateAudio: value === 'no' ? false : undefined }) })}${seed}`,
        ...(follow ? {} : { names: [...quick && own ? [say('quick')] : [], ...range ? [say('steps')] : [], say('lora')], fine: html`<div class="vals">${quick && (own || fast) ? this.#value(say('quick'), 'samplingProfileId', fast ? quick.id : '', { small: true, choices: [{ value: '', label: say('quickNo') }, { value: quick.id, label: say('quickYes', { n: quick.steps }) }] }) : ''}
          ${range ? this.#value(say('steps'), 'steps', seen.steps ?? modelIn(desk, card, seen).choice?.steps ?? recipe?.defaults?.steps ?? '', { small: true, range }) : ''}</div>${this.#loras(seen.loras || [])}` }) };
    }
    if (kind === 'song') {
      const model = SONG_MODELS.all[seen.recipeId as 'yue2'] || SONG_MODELS.all.yue2, score = 'score' in model && model as unknown as { bpm: number; keyscale: string; timesignature: string }, steps = this.#value(say('steps'), 'steps', seen.steps ?? model.steps, { small: true, range: { min: 1, max: 100, by: 1 } });
      return { main: html`${score ? html`${this.#value(say('bpm'), 'bpm', seen.bpm ?? score.bpm, { range: { min: 40, max: 200, by: 1 } })}${this.#value(say('key'), 'keyscale', seen.keyscale || score.keyscale, { choices: list(KEYS, keyName) })}` : this.#value(say('whenCut'), 'whenCut', seen.whenCut || '', { choices: [{ value: '', label: say('cutMore') }, { value: 'keep', label: say('cutKeep') }] })}${seed}`,
        names: [say('steps'), ...score ? [say('meter'), say('language')] : []], fine: html`<div class="vals">${steps}${score ? html`${this.#value(say('meter'), 'timesignature', seen.timesignature || score.timesignature, { small: true, choices: Object.entries(METERS).map(([value, label]) => ({ value, label })) })}${this.#value(say('language'), 'language', seen.language || '', { small: true, choices: [{ value: '', label: say('langWords') }, ...Object.entries(SUNG).map(([value, name]) => ({ value, label: say('lang.' + name) }))] })}` : ''}</div>` };
    }
    if (kind === 'sound') return { main: seed, names: [say('steps')], fine: html`<div class="vals">${this.#value(say('steps'), 'steps', seen.steps ?? SOUND_MODEL.steps, { small: true, range: { min: 1, max: 50, by: 1 } })}</div>` };
    if (kind === 'voice') {
      const { speech } = desk.boards, wired = over ? over.inputs?.length : materials(board, card).length, kept = seen.voiceId || '', here = (rows: { id: string; name: string }[], id: string) => !id || rows.some(row => row.id === id) ? rows : [...rows, { id, name: say('voiceGone') }];
      const pick = (label: string, key: 'voiceId' | 'modelId' | 'lora', rows: { id: string; name: string }[], none?: string) => rows.length + (none ? 1 : 0) > 1 ? this.#value(label, key, seen[key] || (none ? '' : SPEECH.id), { choices: [...none ? [{ value: '', label: none }] : [], ...rows.map(row => ({ value: row.id, label: row.name }))] }) : '';
      return { main: html`${wired ? '' : pick(say('voice'), 'voiceId', here(speech.kept, kept), say('voiceNew'))}${pick(say('model'), 'modelId', speech.models)}${pick(say('lora'), 'lora', speech.loras, say('caption.none'))}${seed}` };
    }
    const sounds = materials(board, card).filter(row => row.role !== 'clip'), levels = seen.levels || {}, percent = { min: 0, max: 100, by: 5 }, loud = (id: string, name: string, usual: number) => this.#value(name, 'levels', levels[id] ?? usual, { range: percent, shown: `${levels[id] ?? usual}%`, keep: value => ({ levels: { ...card.settings?.levels, [id]: Number(value) } }) });
    return { main: html`${loud('own', say('loudOwn'), LEVELS.own)}${sounds.map(row => loud(row.card.id, nameOf(desk, row.card), LEVELS[row.role as 'song' | 'bed']))}${this.#value(say('captions'), 'captions', seen.captions || 'none', { choices: list(CAPTIONS, at => say('caption.' + at)) })}${(seen.captions || 'none') === 'none' ? '' : this.#value(say('captionLook'), 'captionLook', seen.captionLook || 'plain', { choices: list(Object.keys(CAPTION_LOOKS), look => say('look.' + look)) })}
      ${sounds.some(row => row.role === 'song') ? this.#value(say('titled'), 'titled', seen.titled ? 'yes' : 'no', { choices: [{ value: 'no', label: say('caption.none') }, { value: 'yes', label: say('titledYes') }], keep: value => ({ titled: value === 'yes' || undefined }) }) : ''}${this.#value(say('fade'), 'fade', seen.fade ? 'yes' : 'no', { choices: [{ value: 'no', label: say('fadeNo') }, { value: 'yes', label: say('fadeYes') }], keep: value => ({ fade: value === 'yes' || undefined }) })}` };
  }

  // --- what is seen --------------------------------------------------------
  #care(kind: string, words: string) {
    const { desk, card, over } = this, care = over ? over.care || [] : card.care || [], own = over ? over.ownCare || [] : card.ownCare || [], minded = mindable(desk, card), toggle = (id: string) => desk.set(card, { care: care.includes(id) ? care.filter(row => row !== id) : [...care, id] }), joins = kind === 'join';
    if (!joins && !['image', 'video'].includes(kind)) return '';
    return html`<div class="care"><small>${say(joins ? 'careJoin' : 'care')}</small><div class="chips">${minded.map(row => html`<button type="button" aria-pressed=${care.includes(row.id)} title=${row.say || say('careHint.' + row.id)} @click=${() => toggle(row.id)}>${say('care.' + row.id)}</button>`)}
        ${joins ? '' : html`${own.map(line => html`<button type="button" aria-pressed="true" title=${line} @click=${() => desk.set(card, { ownCare: own.filter(row => row !== line) })}>${line}</button>`)}
        ${this.adding ? html`<input class="new-care" maxlength="400" placeholder=${say('careNew')} aria-label=${say('careAdd')} @blur=${this.#cared} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') (event.target as HTMLElement).blur(); }}>` : html`<button type="button" class="plus" @click=${() => { this.adding = true; void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.new-care')?.focus()); }}>${say('careAdd')}</button>`}`}</div>
      ${joins ? '' : html`${this.saying ? html`<p class="sent">${words}</p>${goesInEnglish(words) ? html`<p class="sent note">${say('sentEnglish')}</p>` : ''}` : ''}<button type="button" class="quiet" aria-expanded=${this.saying} @click=${() => { this.saying = !this.saying; }}>${say(this.saying ? 'sentHide' : 'sentShow')}</button>`}</div>`;
  }
  #model(seen: Settings, edits: boolean) {
    const model = modelIn(this.desk, this.card, seen, edits), about = [model.choice?.version, model.choice?.family].filter(Boolean).join(' · ') || (model.list ? '' : say('off'));
    return html`<button type="button" class="model" title=${say('chooseModel')} @click=${() => emit(this, 'model')}>${model.choice ? modelDot(model.choice) : ''}<span><b>${model.name || say('chooseModel')}</b><small>${about}</small></span></button>`;
  }
  #title() { const { desk, card } = this; return html`<input class="title" maxlength="120" aria-label=${say('name')} placeholder=${say('kind.' + kindOf(card))} .value=${card.title} @change=${(event: Event) => desk.set(card, { title: (event.target as HTMLInputElement).value.trim() })}>`; }
  /** A sound brought in from outside: what it is says how other cards take it. */
  #held() {
    const { desk, card } = this; if (!isSound(card)) return this.#title();
    return html`${this.#title()}<div class="care"><small>${say('soundIs')}</small><div class="chips">${(['song', 'voice', 'sound'] as DirectKind[]).map(kind => html`<button type="button" aria-pressed=${kindOf(card) === kind} @click=${() => desk.setSoundKind(card, DIRECT_KINDS[kind].mode!)}>${say('kind.' + kind)}</button>`)}</div></div>`;
  }
  #makes(kind: string, busy: boolean, why: string, made?: Take) {
    const { desk, card, look } = this, old = !busy && outOfDate(desk, card), after = onwards(desk.board!, card.id), line = ['video', 'song', 'sound'].includes(kind) && Boolean(made) && !VIDEO_MAKERS[makerOf(desk, card) as 'scail-2']?.follow, make = kind === 'join' ? !look ? 'joinMake' : look === 'new' ? 'joinNew' : 'again' : made ? 'again' : 'make';
    return html`<div class="doing">${busy ? html`<button type="button" class="go" @click=${() => desk.go(desk.boards.stopMaking(card.id))}>${say('stop')}</button>` : html`<button type="button" class="go" ?disabled=${Boolean(why)} @click=${() => emit(this, 'make', {})}>${say(make)}</button>
        ${why || card.lock || kind !== 'image' ? '' : html`<button type="button" class="quiet" @click=${() => emit(this, 'make', { count: 4 })}>${say('four')}</button>`}
        ${line ? html`<button type="button" class="quiet" aria-pressed=${this.planning} title=${say('lengthHint')} @click=${() => emit(this, 'plan', !this.planning)}>${say('lengthNow', { n: spell(Math.round((card.settings?.seconds || 6) * 10) / 10) })}</button>` : ''}`}
      ${old && after.length > 1 ? html`<button type="button" class="quiet warm" @click=${() => desk.go((async () => { for (const id of after) { const next = desk.view.card(id); if (next) await desk.makeByHand(next); } })())}>${say('staleAll')}</button>` : ''}</div>`;
  }
  render() {
    const { desk, over, card } = this, board = desk.board!, kind = kindOf(card); if (desk.view.holds(card)) return this.#held();
    const own = card.settings || {}, seen = over?.settings || own, busy = desk.view.working(card), made = shownTake(board, card.id), result = desk.view.result(card), why = busy ? '' : stopping(desk, card), odd = busy ? null : unfit(desk, card), edits = kind === 'image' && (over ? Boolean(over.inputs?.length) : fromPictures(board, card)), as = JSON.stringify;
    const words = over?.sent || (made && !made.did && !over && as([made.settings.prompt, made.care || [], made.ownCare || []]) === as([own.prompt, card.care || [], card.ownCare || []]) ? made.sent : '') || wordsOf(desk, card), silent = kind === 'video' && (over?.maker || makerOf(desk, card)) === 'h3-swap', { main, fine, names = [] } = this.#values(kind, seen, made);
    const typed = (key: 'prompt' | 'direction') => (event: Event) => { this.#set({ [key]: (event.target as HTMLTextAreaElement).value }); if (key === 'prompt') { desk.boards.recall?.input(event, card); emit(this, 'written'); } }, written = ['image', 'video', 'song'].includes(kind) && !silent, note = (over || made)?.note, spoken = kind === 'voice', english = (over || (made?.settings.direction === own.direction ? made : null))?.english;
    return html`<div class="told">${this.#title()}
      ${written ? html`<textarea class="words ${kind === 'song' ? 'short' : ''}" aria-label=${say('words.' + kind)} placeholder=${say('words.' + kind)} spellcheck="false" .value=${seen.prompt || ''} ?readonly=${Boolean(over)} @input=${typed('prompt')} @compositionend=${typed('prompt')}></textarea>` : silent ? html`<p class="calm">${say('noWords')}</p>` : ''}
      ${spoken ? html`<textarea class="short" aria-label=${say('mood')} placeholder=${say(seen.voiceId || (over ? over.inputs?.length : materials(board, card).length) ? 'moodKept' : 'mood')} maxlength=${SPEECH.directed} spellcheck="false" .value=${seen.direction || ''} ?readonly=${Boolean(over)} @input=${typed('direction')}></textarea>${english ? html`<p class="sent note">${say('moodSent', { english })}</p>` : ''}` : ''}
      ${['song', 'sound'].includes(kind) && (over || made)?.sent && goesInEnglish(seen.prompt || '') ? html`<p class="sent note">${say('moodSent', { english: (over || made)!.sent })}</p>` : ''}
      ${silent ? '' : this.#care(kind, words)}
      ${['voice', 'join'].includes(kind) ? '' : this.#model(seen, edits)}
      ${over ? '' : desk.boards.recall?.strip(card) || ''}
      <div class="vals">${main}</div>
      ${fine ? html`<button type="button" class="quiet" aria-expanded=${this.fine} @click=${() => { this.fine = !this.fine; }}>${this.fine ? say('fineHide') : [say('fine'), names.join(', ')].join(' · ')}</button>${this.fine ? html`<div class="fine">${fine}</div>` : ''}` : ''}
      ${result?.status === 'failed' ? html`<p class="why bad">${result.error}</p>` : ''}${!busy && outOfDate(desk, card) ? html`<p class="why">${say('stale')}</p>` : ''}${note && !busy ? html`<p class="why">${say('note.' + note)}</p>` : ''}
      ${voicesOver(desk, card) && !busy && !over ? html`<p class="why">${say('voicesMost')}</p>` : ''}${unsaid(desk, card) && !busy && !over ? html`<p class="why">${say('unsaid')}</p>` : ''}
      ${why && (odd || made || own.prompt || own.lyrics || kind === 'join') ? html`<p class="why">${why}${odd?.fit ? html` <button type="button" class="quiet" @click=${() => this.#set({ recipeId: odd.fit, modelName: undefined, videoModel: undefined, samplingProfileId: undefined, steps: undefined })}>${say('useFitting', { name: odd.name })}</button>` : ''}</p>` : ''}</div>
      ${this.#makes(kind, busy, why, made)}`;
  }
}
/** "C major" as it is read here. */
const keyName = (key: string) => { const [note, mode] = key.split(' '); return `${note} ${say(mode)}`; };
customElements.define('awiw-open-side', OpenSide);
declare global { interface HTMLElementTagNameMap { 'awiw-open-side': OpenSide } }
