// The one place a model is chosen: on a canvas card, in Create › Image, Video and Music. What it is chosen for (the card, or the
// chip pressed) comes to the middle, the models downloaded here fan out of it on an arc, and light in the colours of the one in the
// middle pours into the card. Pressing that one puts it in. Its steps and guidance are dragged sideways, and it can be kept with
// them under a name. A model that cannot be used is there too, with why. New preset: the arc then holds only the model files, the one in
// the middle brings the values of its maker's workflow, and what is set here is kept under the name written.
import { css, html, nothing } from 'lit';
import type { PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { live } from 'lit/directives/live.js';
import { t } from '../../../shared/i18n.js';
import '../../../shared/locales/model-chooser.js';
import { VIDEO_WAYS } from '../../../shared/model-choice.js';
import { modelStem } from '../../../shared/composer-lora-assets.js';
import type { ChoiceKind, ChosenLora, ModelChoice, ModelChoices, ModelList, ModelValues } from '../../data/model-choices.ts';
import { AskWindow } from '../ask-window.ts';
import { base, motionReduced } from '../base.ts';
import { LoraPicker } from '../create/lora-picker.ts';
import type { LoraSource } from '../lora-dial/dial.ts';
import type { Question } from '../question/question.ts';
import '../question/question.ts';
import '../word-menu/word-menu.ts';
import { pictureLight, plainLight, plate, pour, toneOf } from './light.ts';

export type ModelAnswer = { choice: ModelChoice; values: ModelValues; loras: string[] };
/** The models one is drawn from by lot: as they are kept, and what they are from now on. */
export type Several = { now(list: ModelList): ModelChoice[]; put(choices: ModelChoice[]): void };
type ModelRequest = {
  choices: ModelChoices; environmentId: string; kind: ChoiceKind; signal: AbortSignal;
  /** For a Create screen: every way of making is listed, also one still to be made ready. */
  create?: boolean;
  /** The list as last read, shown until it has been read anew. */
  list?: ModelList | null;
  /** The entry in use now, and the steps and guidance set beside its own. */
  now(list: ModelList): ModelChoice | null; values?: ModelValues;
  loras?: { source(choice: ModelChoice): LoraSource; files(): Promise<string[]>; rows: { name: string }[] };
  /** What it is chosen for: where that stands, what it shows, and its shape (width over height). */
  from: { element: HTMLElement; picture?: string; title: string; ratio?: number };
  use(answer: ModelAnswer): void;
  /** Only which model is asked: no numbers, and it is not kept under a name from here. */
  only?: boolean;
  /** Several can be chosen: what is put in stays in the card, and one is drawn from them each time. */
  several?: Several;
  /** The models kept by the person changed. */
  kept?(): void;
};
type Box = { x: number; y: number; w: number; h: number };
/** What a new preset is so far; its model is the one in the middle, its numbers `values`. */
type Draft = { name: string; sampler: string; scheduler: string; loras: Required<Pick<ChosenLora, 'name' | 'strengthModel'>>[]; of: string };
type Row = { choice: ModelChoice; group: string; key: string };

const tr = (key: string, values?: Record<string, unknown>): string => t('modelChooser.' + key, values);
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value)), mix = (a: number, b: number, at: number) => a + (b - a) * at, ease = (at: number) => 1 - (1 - at) ** 3;
export const modelTitle = (choice: ModelChoice) => choice.engine === '' ? tr('auto') : choice.name || choice.file;
const usable = (choice: ModelChoice) => !choice.why || Boolean(choice.open);

/** A number dragged sideways, or moved with ↑ ↓. */
const dragged = (from: number, step: number, put: (value: number) => void) => (event: PointerEvent) => {
  const field = event.currentTarget as HTMLElement, x = event.clientX;
  if (event.button !== 0) return;
  field.setPointerCapture(event.pointerId);
  const move = (next: PointerEvent) => put(from + Math.round((next.clientX - x) / 9) * step);
  field.addEventListener('pointermove', move);
  field.addEventListener('lostpointercapture', () => field.removeEventListener('pointermove', move), { once: true });
};
const stepped = (from: number, step: number, put: (value: number) => void) => (event: KeyboardEvent) => {
  const by = ({ ArrowUp: step, ArrowDown: -step } as Record<string, number>)[event.key];
  if (by) { event.preventDefault(); event.stopPropagation(); put(from + by); }
};

/** The round picture and the name of the model in use, as the button that opens the chooser. */
export const modelDot = (choice: ModelChoice | null) => html`<i class="model-face" style="--tone:var(${toneOf(choice?.family)});${choice?.picture ? `background:url(${JSON.stringify(choice.picture).replaceAll('"', "'")}) center 22% / cover` : ''}"></i>`;
export const modelFace = (choice: ModelChoice | null, name = choice ? modelTitle(choice) : '') => html`${modelDot(choice)}<span class="cut">${name}</span>`;
export const modelFaceStyles = css`.model-face { flex: none; display: inline-block; width: var(--model-face, 22px); height: var(--model-face, 22px); border-radius: var(--radius-50pct); background: repeating-conic-gradient(var(--tone) 0 7deg, color-mix(in srgb, var(--tone) 30%, var(--canvas-ground)) 9deg 22deg, var(--tone) 24deg); }`;
export const severalOf = (count: number) => tr('several', { count });
export const modelChipLabel = (name: string) => tr('chip', { name });

class ModelChooser extends AskWindow<void> {
  static properties = Object.fromEntries(['list', 'word', 'target', 'centre', 'values', 'added', 'way', 'error', 'saving', 'open', 'draft', 'pool'].map(name => [name, { state: true }]));
  declare list: ModelList | null;
  declare word: string;
  /** The row the arc turns to, and the one it stands at. */
  declare target: number;
  declare centre: number;
  /** Steps and guidance set here for the row in the middle, and the LoRAs to go on with it. */
  declare values: ModelValues;
  declare added: string[];
  /** How a model of an unknown family is to be made. */
  declare way: string;
  declare error: string;
  declare saving: boolean;
  declare open: boolean;
  declare draft: Draft | null;
  /** Those one is drawn from; with one of them it is simply the one in use. */
  declare pool: ModelChoice[];
  request!: ModelRequest;
  protected readonly none = undefined;
  #rows: Row[] = [];
  #now: ModelChoice | null = null;
  /** The values set beside those of the model in use. */
  #set: ModelValues = {};
  #files: string[] = [];
  #light = new Map<string, string[]>();
  #rot = 0; #come = 0; #gone = 0; #flying = -1; #last = 0; #time = 0; #frame = 0; #wheel = 0;
  readonly #picker = new LoraPicker(() => this.requestUpdate());

  constructor() {
    super();
    this.list = null; this.word = this.way = this.error = ''; this.target = this.centre = 0; this.values = {}; this.added = []; this.saving = false; this.open = true; this.draft = null; this.pool = [];
  }

  static styles = [base, modelFaceStyles, css`
    :host { display: contents; }
    dialog { position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; background: none; color: var(--color-ink); user-select: none; }
    dialog::backdrop { background: none; }
    dialog:focus { outline: none; }
    button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
    .ground { position: absolute; inset: 0; background: radial-gradient(circle, var(--canvas-dot) 1px, transparent 1.2px) 0 0 / 26px 26px var(--canvas-ground); }
    canvas.light { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .card { position: absolute; display: flex; flex-direction: column; overflow: hidden; border-radius: var(--radius-22); background: var(--canvas-card); box-shadow: var(--shadow-canvas-card), var(--shadow-model); }
    .card .shown { flex: 1; min-height: 0; margin: 6px 6px 0; overflow: hidden; border-radius: var(--radius-14); background: var(--canvas-ground); }
    .card .shown > img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .card .choosing { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; height: 100%; color: var(--color-ink-muted); font-size: var(--font-size-13); }
    .card .choosing img { width: 64px; opacity: .5; }
    .card strong { margin: 9px 16px 0; overflow: hidden; font-size: var(--font-size-14); font-weight: var(--weight-medium); text-overflow: ellipsis; white-space: nowrap; }
    .card .chip { display: flex; align-items: center; gap: 8px; align-self: flex-start; max-width: calc(100% - 20px); height: 32px; margin: 6px 10px 9px; padding: 0 13px 0 5px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 7%, transparent); font-size: var(--font-size-13); }
    .card .chip.many { padding-left: 13px; }
    .card .pool { display: grid; grid-template-columns: repeat(var(--across), minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); gap: 5px; height: 100%; }
    .pool button { position: relative; overflow: hidden; border-radius: var(--radius-8); background: color-mix(in srgb, var(--tone) 34%, var(--canvas-ground)); color: color-mix(in srgb, var(--tone) 45%, var(--color-ink)); font-size: var(--font-size-13); }
    .pool button:last-child { grid-column: span var(--last); }
    .pool button:hover { filter: brightness(1.2); }
    .pool img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 22%; }
    @container style(--motion:full) { .pool button { animation: put-in .45s var(--ease-out); } }
    @keyframes put-in { from { opacity: 0; transform: translateY(-46%) scale(.5); } }
    .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .model { position: absolute; left: 0; top: 0; overflow: hidden; border-radius: var(--radius-14); background: color-mix(in srgb, var(--tone) 34%, var(--canvas-ground)); box-shadow: var(--shadow-model); will-change: transform; }
    .model img, .model canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .model::after { content: ''; position: absolute; inset: 0; background: var(--canvas-ground); opacity: var(--dim, .55); transition: opacity var(--duration-base); }
    .model:hover::after { opacity: calc(var(--dim, .55) * .4); }
    .model b { position: absolute; left: 14px; right: 12px; bottom: 12px; color: color-mix(in srgb, var(--tone) 45%, var(--color-ink)); font-size: var(--font-size-16); font-weight: var(--weight-medium); line-height: 1.25; text-align: left; overflow-wrap: anywhere; }
    .model.off img { filter: grayscale(1); }
    .model.mine { box-shadow: var(--shadow-model-mine); }
    .model.in::before { content: '✓'; position: absolute; z-index: var(--layer-model-words); right: 10px; top: 10px; width: 28px; border-radius: var(--radius-50pct); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-15); line-height: 28px; text-align: center; }
    /* Lime means chosen here. */
    .model { --focus-outline: 1.5px solid color-mix(in srgb, var(--color-ink) 60%, transparent); }

    .side, input.find, .out, .fresh, .asked, .hint { z-index: var(--layer-model-words); transition: opacity var(--duration-base), translate var(--duration-slow) var(--ease-out); }
    .side { position: absolute; }
    .families { display: grid; justify-items: end; gap: 2px; transform-origin: 100% 0; }
    .families button { padding: 2.5px 0; color: var(--color-ink-muted); font-size: var(--font-size-15); line-height: 1.4; transition: color var(--duration-fast), font-size var(--duration-base); }
    .families button:hover { color: var(--color-ink); }
    .families [aria-current=true] { color: var(--color-ink); font-size: var(--font-size-22); font-weight: var(--weight-medium); }
    .families small { margin-left: 8px; color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    .about { transform-origin: 0 0; }
    h1, .name { width: 100%; margin: 0; padding: 0; border: 0; background: none; color: inherit; font-family: inherit; font-size: var(--font-size-30); font-weight: var(--weight-medium); line-height: 1.2; letter-spacing: var(--tracking-display); overflow-wrap: anywhere; user-select: text; }
    .name { display: block; width: auto; max-width: 100%; padding: 2px 12px; margin-left: -12px; border-radius: var(--radius-12); resize: none; field-sizing: content; }
    .name:hover, .name:focus { outline: 0; background: color-mix(in srgb, var(--color-ink) 7%, transparent); }
    p { margin: 8px 0 0; color: var(--color-ink-muted); text-wrap: balance; }
    .why { margin-top: 18px; color: var(--canvas-warm); font-size: var(--font-size-15); }
    .ways { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .ways button { height: 34px; padding: 0 14px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); font-size: var(--font-size-13); }
    .ways button:hover { background: color-mix(in srgb, var(--color-ink) 15%, transparent); }
    .ways [aria-pressed=true] { background: var(--color-ink); color: var(--color-on-accent); }
    .numbers { display: flex; gap: 30px; margin-top: 24px; }
    .numbers > div { color: var(--color-ink-muted); font-size: var(--font-size-13); }
    .numbers b, .numbers [data-find-lora] { display: block; color: var(--color-ink); font-size: var(--font-size-36); font-weight: var(--weight-regular); line-height: 1.2; font-variant-numeric: tabular-nums; }
    .numbers b { cursor: ew-resize; touch-action: none; }
    .numbers b[aria-disabled=true] { color: var(--color-ink-subtle); cursor: default; }
    .numbers b.set, .numbers [data-find-lora]:hover { color: var(--color-accent); }
    .extra { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
    .extra button { max-width: 100%; height: 28px; padding: 0 12px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-accent) 16%, transparent); font-size: var(--font-size-12); }
    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; margin-top: 26px; }
    .go { height: 44px; padding: 0 24px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-15); font-weight: var(--weight-medium); }
    .go.held { background: color-mix(in srgb, var(--color-ink) 12%, transparent); color: inherit; }
    .go.held:hover { background: color-mix(in srgb, var(--color-ink) 19%, transparent); }
    .go:disabled { background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: var(--color-ink-subtle); cursor: default; }
    .quiet { height: 44px; color: var(--color-ink-muted); }
    .quiet:hover { color: var(--color-ink); }
    awiw-question { margin-top: 14px; }
    .fresh { position: absolute; right: 126px; top: 22px; height: 40px; padding: 0 18px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); }
    .fresh:hover { background: color-mix(in srgb, var(--color-ink) 15%, transparent); }
    .fresh::before { content: '+'; margin-right: 8px; color: var(--color-ink-muted); }
    .asked { position: absolute; left: 0; right: 0; top: 22px; margin: 0; color: var(--color-ink); font-size: var(--font-size-18); font-weight: var(--weight-medium); line-height: 40px; text-align: center; pointer-events: none; }
    .name::placeholder { color: var(--color-ink-subtle); }
    .new .name { min-width: 220px; padding-block: 6px; background: color-mix(in srgb, var(--color-ink) 7%, transparent); }
    .new .numbers, .new .acts { margin-top: 16px; }
    .pickers { display: flex; gap: 30px; margin-top: 12px; color: var(--color-ink-muted); font-size: var(--font-size-13); }
    .pickers awiw-word-menu { display: block; font-size: var(--font-size-18); }
    .lines { display: grid; grid-template-columns: minmax(0, max-content) auto auto; justify-content: start; align-items: center; gap: 0 14px; max-height: 84px; margin-top: 12px; padding-right: 10px; overflow-y: auto; scrollbar-width: thin; font-size: var(--font-size-14); }
    .lines div { display: contents; }
    .lines div > * { min-height: 28px; line-height: 28px; } .lines b { text-align: right; }
    .lines b { font-weight: var(--weight-regular); font-variant-numeric: tabular-nums; cursor: ew-resize; touch-action: none; }
    .lines b:hover, .lines button:hover { color: var(--color-accent); }
    .lines button { justify-self: start; color: var(--color-ink-muted); }
    input.find { position: absolute; left: 50%; top: 22px; width: 280px; height: 40px; margin-left: -140px; padding: 0 18px; border: 0; outline: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: inherit; font: inherit; text-align: center; }
    input.find:focus { background: color-mix(in srgb, var(--color-ink) 13%, transparent); }
    input.find::placeholder { color: var(--color-ink-subtle); }
    .out { position: absolute; right: 26px; top: 22px; height: 40px; padding: 0 18px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); }
    .out:hover { background: color-mix(in srgb, var(--color-ink) 15%, transparent); }
    .hint { position: absolute; left: 0; right: 0; bottom: 18px; margin: 0; color: var(--color-ink-subtle); font-size: var(--font-size-13); text-align: center; pointer-events: none; }
    input.find, .hint, .out, .fresh, .asked, .card strong, .card .chip { zoom: var(--k, 1); }
    .shut .side, .shut input.find, .shut .out, .shut .fresh, .shut .asked, .shut .hint { opacity: 0; pointer-events: none; }
    .shut .about { translate: 30px; } .shut .families { translate: -30px; }
  `];

  // --- the rows ------------------------------------------------------------
  /** Kept ones first, then families from the largest, and last what cannot be used. */
  #gather() {
    const { list } = this;
    if (!list) return;
    if (this.draft) {
      // A new preset starts from a model file here that can be made with. How one is made that the app cannot tell is asked; those of an unknown family stand last.
      const known = new Set(list.items.filter(choice => !choice.why).map(choice => choice.family));
      const group = (choice: ModelChoice) => choice.family || (choice.why ? tr('other') : modelTitle(choice));
      this.#rows = list.items.filter(choice => choice.file && (!choice.why || choice.why === 'unknown-family' && (!choice.family || known.has(choice.family)))).map(choice => ({ choice, group: group(choice), key: choice.id }))
        .sort((a, b) => Number(a.group === tr('other')) - Number(b.group === tr('other')) || a.group.localeCompare(b.group) || Number(Boolean(b.choice.standard)) - Number(Boolean(a.choice.standard)) || modelTitle(a.choice).localeCompare(modelTitle(b.choice)));
      return;
    }
    const word = this.word.trim().toLowerCase(), many = new Map<string, number>(), named = (choice: ModelChoice) => choice.family || (this.request.kind === 'image' ? tr('other') : modelTitle(choice));
    for (const choice of list.items) if (usable(choice)) many.set(named(choice), (many.get(named(choice)) || 0) + 1);
    const group = (choice: ModelChoice) => !usable(choice) ? tr('off') : choice.preset ? tr('mine') : named(choice), rank = (choice: ModelChoice) => !usable(choice) ? 1 : choice.preset ? -1e6 : -(many.get(named(choice)) || 0);
    this.#rows = [...list.mine, ...list.items].filter(choice => !word || [modelTitle(choice), choice.file, choice.family, choice.version].join(' ').toLowerCase().includes(word)).map(choice => ({ choice, group: group(choice), key: choice.id }))
      .sort((a, b) => rank(a.choice) - rank(b.choice) || a.group.localeCompare(b.group) || (this.request.kind === 'edit' ? 0 : modelTitle(a.choice).localeCompare(modelTitle(b.choice))) || (a.choice.version || '').localeCompare(b.choice.version || ''));
  }
  /** Reads the models. One already shown stays in the middle, `stay` comes there, and otherwise the one in use does. */
  async #read(stay = '') {
    const { choices, environmentId, kind, create } = this.request, first = !this.list;
    try { this.list = await choices.list(environmentId, kind, create); this.error = ''; } catch (error) { if (first) this.error = (error as Error).message || tr('failed'); return; }
    if (this.#flying >= 0 || !this.open) return;
    this.#stand(first ? '' : stay || this.#rows[this.target]?.key, !first && !stay);
  }
  #stand(key = '', quiet = false) {
    this.#now = this.request.now(this.list!); this.pool = this.request.several?.now(this.list!) ?? []; this.#gather();
    const at = this.#rows.findIndex(row => row.key === key), used = this.#now, { values = {} } = this.request;
    this.#rot = this.target = this.centre = Math.max(0, at >= 0 ? at : this.#rows.findIndex(row => row.key === used?.id));
    this.#set = used ? Object.fromEntries((['steps', 'cfg'] as const).filter(name => Number.isFinite(values[name]) && values[name] !== used[name]).map(name => [name, values[name]])) : {};
    if (!quiet || at < 0) this.values = this.#rows[this.target]?.choice === used ? { ...this.#set } : {};
  }
  get #middle() { return this.#rows[this.target]?.choice; }
  /** The middle one as it would be used: one of an unknown family with the way chosen for it. */
  get #chosen(): ModelChoice | undefined {
    const choice = this.#middle, like = this.#way(this.way);
    if (choice?.why !== 'unknown-family' || !this.way) return choice;
    // (One kept in a node without its way has its own numbers already.)
    return { ...choice, recipe: this.way, why: '', ...(like && !choice.preset ? { steps: like.steps, cfg: like.cfg, sampler: like.sampler, scheduler: like.scheduler } : {}) };
  }
  #way(id?: string) { return this.list?.recipes?.find(row => row.id === id); }
  #go(at: number) {
    const next = clamp(at, 0, Math.max(0, this.#rows.length - 1));
    if (next === this.target || this.#flying >= 0) return;
    this.target = next; this.values = !this.draft && this.#rows[next]?.choice === this.#now ? { ...this.#set } : {}; this.way = this.error = '';
    if (this.draft) this.#fill();
  }
  #find = (event: Event) => { this.word = (event.target as HTMLInputElement).value; this.#gather(); this.#rot = this.target = this.centre = 0; this.values = {}; this.way = ''; };

  // --- choosing ------------------------------------------------------------
  get #held() { return this.pool.some(({ id }) => id === this.#middle?.id); }
  /** Puts the middle one among those drawn from, or takes it out. The last one stays: something has to draw. */
  #lot = () => {
    const choice = this.#chosen, { several } = this.request, held = this.#held;
    if (!several || !choice || this.#flying >= 0 || !this.open || (held ? this.pool.length < 2 : !usable(choice))) return;
    this.pool = held ? this.pool.filter(({ id }) => id !== choice.id) : [...this.pool, choice];
    several.put(this.pool); this.#now = this.request.now(this.list!);
  };
  /** Pressing the middle one: it is the one from now on, or with several chosen it goes in or out. */
  #press = () => { if (this.pool.length > 1) this.#lot(); else this.#use(); };
  #show(id: string) { if (this.word) { this.word = ''; this.#gather(); } this.#go(this.#rows.findIndex(({ key }) => key === id)); }
  #use = () => {
    if (this.draft) return;
    const choice = this.#chosen;
    if (!choice || !usable(choice) || this.#flying >= 0 || !this.open) return;
    const answer = { choice, values: { ...this.values }, loras: this.added };
    if (motionReduced()) { this.request.use(answer); this.leave(); return; }
    this.#flying = this.target; this.#gone = 0;
    // Set down in the card when its picture has reached it; the card then goes back to its place.
    setTimeout(() => { if (!this.isConnected) return; this.#now = choice; this.pool = []; this.request.use(answer); this.leave(); }, 420);
  };
  leave = () => {
    if (!this.open) return;
    if (this.draft) { this.#begin(); return; }
    this.open = false; this.#picker.close();
    if (motionReduced() || !this.#frame) this.#end();
  };
  #end() { this.answer(undefined); }
  /** Writes to the shelf; what comes of it stands in the middle. */
  async #save(write: () => Promise<string>, named = false) {
    if (this.saving) return;
    this.saving = true; this.error = '';
    try {
      const preset = await write();
      this.word = ''; this.added = []; this.draft = null; this.values = {}; await this.#read('preset:' + preset); this.request.kept?.();
      if (named) { await this.updateComplete; const field = this.renderRoot.querySelector<HTMLTextAreaElement>('.name'); field?.focus(); field?.select(); }
    } catch (error) { this.error = (error as Error).message || tr('saveFailed'); } finally { this.saving = false; }
  }
  #keep() {
    const choice = this.#chosen!, { choices, kind } = this.request;
    return this.#save(() => choices.keep(kind, choice, this.values, this.added, tr('keepName', { name: modelTitle(choice) }).slice(0, 60)), true);
  }
  #change() {
    const choice = this.#chosen!, { choices, kind } = this.request;
    return this.#save(async () => { await choices.change(kind, choice, this.values, this.added); return choice.preset!; });
  }

  // --- a new preset --------------------------------------------------------
  /** Starts one from the model in the middle, or leaves it. */
  async #begin() {
    const from = this.#middle?.file;
    this.error = this.way = this.word = ''; this.added = []; this.values = {};
    this.draft = this.draft ? null : { name: '', sampler: '', scheduler: '', loras: [], of: '' };
    this.#gather();
    this.#rot = this.target = this.centre = Math.max(0, this.#rows.findIndex(row => from && row.choice.file === from));
    if (!this.draft) return;
    this.#fill();
    await this.updateComplete; this.renderRoot.querySelector<HTMLElement>('.name')?.focus({ preventScroll: true });
  }
  /** The values of its family's workflow. LoRAs stay only with a model of the same way. */
  #fill() {
    const { sampler = '', scheduler = '', recipe, recipes } = this.#chosen || {}, of = recipe || (recipes || []).join();
    this.draft = { ...this.draft!, sampler, scheduler, of, loras: of && of === this.draft!.of ? this.draft!.loras : [] };
  }
  #make = () => {
    const choice = this.#chosen, { draft } = this, { choices, kind } = this.request;
    if (!draft?.name.trim() || !choice || choice.why) return;
    return this.#save(() => choices.keep(kind, { ...choice, sampler: draft.sampler, scheduler: draft.scheduler, loras: draft.loras }, this.values, [], draft.name.trim().replace(/\s+/g, ' ')));
  };
  #sketch(choice: ModelChoice) {
    const draft = this.draft!, { loras, kind } = this.request, put = (part: Partial<Draft>) => { this.draft = { ...draft, ...part }; }, asks = this.#middle!.why, way = this.#way(choice.recipe)?.name || (choice.recipes || []).map(id => id in VIDEO_WAYS ? tr('way_' + id) : id).join(', ');
    const picks = (['sampler', 'scheduler'] as const).filter(key => this.list?.[`${key}s`]?.length), weigh = (at: number, strengthModel: number) => put({ loras: draft.loras.map((row, index) => index === at ? { ...row, strengthModel } : row) });
    return html`<div class="new"><textarea class="name" rows="1" maxlength="60" placeholder=${tr('nameIt')} aria-label=${tr('nameIt')} .value=${live(draft.name)} @input=${(event: Event) => put({ name: (event.target as HTMLTextAreaElement).value })}
          @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void this.#make(); } }}></textarea>
      <p>${choice.file.split(/[\\/]/).pop()}</p>
      ${asks ? html`<p class="why">${tr(this.#middle!.family ? 'likeWhich' : 'madeLike')}</p><div class="ways">${this.#middle!.ways?.map(id => html`<button type="button" aria-pressed=${this.way === id} @click=${() => { this.way = id; this.values = {}; this.#fill(); }}>${this.#way(id)?.name || id}</button>`)}</div>` : ''}
      ${choice.why ? '' : html`${kind === 'image' ? html`<p>${tr('filled', { name: way })}</p>` : way ? html`<p>${way}</p>` : ''}
        <div class="numbers">${this.#number('steps', choice)}${this.#number('cfg', choice)}
          ${loras ? html`<div>${tr('lora')}${this.#picker.view(loras.source(choice), this.#files, draft.loras, name => { this.draft = { ...this.draft!, loras: [...this.draft!.loras, { name, strengthModel: 1 }] }; return true; }, '+')}</div>` : ''}</div>
        ${picks.length ? html`<div class="pickers">${picks.map(key => html`<div>${tr(key)}<awiw-word-menu .value=${draft[key]} .label=${draft[key] || tr('itsOwn')} .options=${[...(kind === 'image' ? [] : ['']), ...this.list![`${key}s`]!].map(id => ({ id, label: id || tr('itsOwn') }))}
          @awiw-pick=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); put({ [key]: event.detail.value }); }}></awiw-word-menu></div>`)}</div>` : ''}
        ${draft.loras.length ? html`<div class="lines" @wheel=${(event: Event) => event.stopPropagation()}>${draft.loras.map((row, at) => html`<div><span class="cut" title=${row.name}>${modelStem(row.name)}</span>
            <b role="spinbutton" tabindex="0" aria-label=${row.name} aria-valuenow=${row.strengthModel} aria-valuemin="-4" aria-valuemax="4"
              @pointerdown=${dragged(row.strengthModel, .05, value => weigh(at, +clamp(value, -4, 4).toFixed(2)))} @keydown=${stepped(row.strengthModel, .05, value => weigh(at, +clamp(value, -4, 4).toFixed(2)))}>${row.strengthModel.toFixed(2)}</b>
            <button type="button" aria-label=${tr('takeOff', { name: row.name })} @click=${() => put({ loras: draft.loras.filter((_, index) => index !== at) })}>×</button></div>`)}</div>` : ''}`}
      <div class="acts"><button type="button" class="go" ?disabled=${this.saving || Boolean(choice.why) || !draft.name.trim()} @click=${this.#make}>${tr('savePreset')}</button></div>
      ${this.error ? html`<p class="why" role="alert">${this.error}</p>` : ''}</div>`;
  }
  async #rename(choice: ModelChoice, name: string) {
    if (!name || name === choice.name) return;
    try { await this.request.choices.rename(choice.preset!, name); choice.name = name; this.request.kept?.(); } catch (error) { this.error = (error as Error).message; }
    this.requestUpdate();
  }
  async #forget(choice: ModelChoice) {
    if (!await this.renderRoot.querySelector<Question>('awiw-question')!.ask('no')) return;
    try { await this.request.choices.forget(choice.preset!); await this.#read(choice.id); this.request.kept?.(); } catch (error) { this.error = (error as Error).message; }
  }

  // --- drawing -------------------------------------------------------------
  render() {
    const { request, centre, draft, pool } = this, many = pool.length > 1, reach = 6, first = Math.max(0, centre - reach);
    return html`<dialog class=${this.open ? '' : 'shut'} aria-label=${tr('title')} tabindex="-1" @wheel=${this.#turn} @keydown=${this.#key}>
      <div class="ground" @click=${this.leave}></div>
      <div class="card"><div class="shown">${many ? this.#pool() : request.from.picture ? html`<img src=${request.from.picture} alt="" draggable="false">` : html`<div class="choosing"><img src="/public/brand/awiw-compact-light.png" alt="" draggable="false">${tr('choosing')}</div>`}</div>
        <strong>${draft ? tr('new') : request.from.title}</strong><span class="chip ${many && !draft ? 'many' : ''}">${draft ? modelFace(this.#middle || null, draft.name.trim() || tr('noName')) : many ? severalOf(pool.length) : modelFace(this.#now)}</span></div>
      <canvas class="light"></canvas>
      ${repeat(this.#rows.slice(first, centre + reach + 1), row => row.key, (row, offset) => this.#cover(row, first + offset))}
      <nav class="side families">${this.#families()}</nav>
      <section class="side about">${this.#about()}</section>
      ${draft ? html`<p class="asked">${tr('startsFrom')}</p>` : html`<input class="find" type="search" placeholder=${tr('find')} aria-label=${tr('find')} .value=${live(this.word)} @input=${this.#find}>
        ${this.list && request.kind !== 'edit' && !request.only ? html`<button type="button" class="fresh" @click=${() => this.#begin()}>${tr('new')}</button>` : ''}`}
      <button type="button" class="out" @click=${this.leave}>${tr(draft ? 'cancel' : 'close')}</button>
      <p class="hint">${tr(draft ? 'hintNew' : many ? 'hintLot' : request.several ? 'hintSeveral' : request.only ? 'hintOnly' : 'hint')}</p>
    </dialog>`;
  }
  #pool() {
    const { pool } = this, across = pool.length < 4 ? pool.length : Math.ceil(Math.sqrt(pool.length));
    return html`<div class="pool" style="--across:${across};--last:${across - (pool.length - 1) % across}">${repeat(pool, ({ id }) => id, choice => html`<button type="button" style="--tone:var(${toneOf(choice.family)})" title=${modelTitle(choice)} aria-label=${modelTitle(choice)}
      @click=${() => this.#show(choice.id)}>${choice.picture ? html`<img src=${choice.picture} alt="" draggable="false">` : modelTitle(choice)}</button>`)}</div>`;
  }
  #cover({ choice }: Row, at: number) {
    const drawn = (event: Event) => { const picture = event.target as HTMLImageElement; this.#light.set(choice.id, pictureLight(picture)); };
    const lost = () => { choice.picture = ''; this.requestUpdate(); };
    return html`<button type="button" class="model ${usable(choice) ? '' : 'off'} ${choice.preset ? 'mine' : ''} ${this.pool.length > 1 && this.pool.some(({ id }) => id === choice.id) ? 'in' : ''}" data-at=${at} style="--tone:var(${toneOf(choice.family)})" tabindex=${at === this.target ? 0 : -1} aria-current=${at === this.target}
      aria-label=${[modelTitle(choice), choice.version].filter(Boolean).join(' · ')} @click=${() => at === this.target ? this.#press() : this.#go(at)}>
      ${choice.picture ? html`<img src=${choice.picture} alt="" draggable="false" @load=${drawn} @error=${lost}>` : html`<canvas width="296" height="400" data-plate></canvas><b>${modelTitle(choice)}</b>`}</button>`;
  }
  #families() {
    const rows = this.#rows, groups = [...new Set(rows.map(row => row.group))], now = rows[this.target]?.group;
    return groups.map(group => html`<button type="button" aria-current=${group === now} @click=${() => this.#go(rows.findIndex(row => row.group === group))}>${group}<small>${rows.filter(row => row.group === group).length}</small></button>`);
  }
  #about() {
    const choice = this.#chosen, middle = this.#middle;
    if (!choice || !middle) return this.error ? html`<h1>${tr('failed')}</h1><p>${this.error}</p><div class="acts"><button type="button" class="go" @click=${() => this.#read()}>${tr('again')}</button></div>` : html`<h1>${tr(this.list ? 'none' : 'loading')}</h1>`;
    if (this.draft) return this.#sketch(choice);
    const { kind, loras, only, several } = this.request, many = this.pool.length > 1, held = many && this.#held, plain = kind !== 'edit' && !only, ready = usable(choice), inUse = middle === this.#now, changed = this.added.length > 0 || (['steps', 'cfg'] as const).some(key => this.values[key] !== (inUse ? this.#set[key] : undefined)), keeps = !choice.preset || this.added.length > 0 || Object.values(this.values).some(Number.isFinite), sub = [choice.version, choice.family, choice.bytes ? (choice.bytes / 1e9).toFixed(1) + 'GB' : '', kind === 'video' && choice.recipes?.length === 1 && choice.recipes[0] in VIDEO_WAYS ? tr('way_' + choice.recipes[0]) : ''];
    return html`${choice.preset ? html`<textarea class="name" rows="1" maxlength="60" aria-label=${tr('rename')} .value=${live(choice.name)} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); (event.target as HTMLElement).blur(); } }}
          @change=${(event: Event) => void this.#rename(middle, (event.target as HTMLTextAreaElement).value.replace(/\s+/g, ' ').trim())}></textarea>` : html`<h1>${modelTitle(choice)}</h1>`}
      <p>${choice.engine === '' ? tr('autoNote') : sub.filter(Boolean).join(' · ')}</p>
      ${choice.standard && ready && plain ? html`<p>${tr('official')}</p>` : ''}
      ${choice.preset ? html`<p>${[choice.sampler, choice.scheduler, ...(choice.loras || []).map(row => modelStem(row.name) + ' ' + (row.strengthModel ?? 1))].filter(Boolean).join(' · ')}</p>` : ''}
      ${middle.why && !held ? html`<p class="why">${tr('why_' + middle.why)}${middle.reason ? html`<br>${middle.reason}` : ''}</p>` : ''}
      ${middle.why === 'unknown-family' && !held ? html`<div class="ways">${middle.ways?.map(id => html`<button type="button" aria-pressed=${this.way === id} @click=${() => { this.way = id; }}>${this.list?.recipes?.find(row => row.id === id)?.name || id}</button>`)}</div>` : ''}
      ${ready && plain && !choice.why ? html`<div class="numbers">${this.#number('steps', choice)}${this.#number('cfg', choice)}
        ${loras ? html`<div>${tr('lora')}${this.#picker.view(loras.source(choice), this.#files, [...loras.rows, ...(choice.loras || []), ...this.added.map(name => ({ name }))], name => { this.added = [...this.added, name]; return true; }, '+')}</div>` : ''}</div>
        ${this.added.length ? html`<div class="extra">${this.added.map(name => html`<button type="button" class="cut" title=${name} @click=${() => { this.added = this.added.filter(row => row !== name); }}>${name.split(/[\\/]/).pop()!.replace(/\.[a-z]+$/i, '')} ×</button>`)}</div>` : ''}` : ''}
      <div class="acts"><button type="button" class="go ${held ? 'held' : ''}" ?disabled=${!ready && !held} @click=${this.#press}>${tr(held ? 'takeOut' : !ready ? 'cannot' : many ? 'putIn' : choice.why ? 'open' : changed ? 'useValues' : inUse ? 'current' : 'use')}</button>
        ${several && ready && (many || !inUse) ? html`<button type="button" class="quiet" @click=${many ? this.#use : this.#lot}>${tr(many ? 'onlyThis' : 'putIn')}</button>` : ''}
        ${ready && plain && !choice.why && keeps ? html`${choice.preset ? html`<button type="button" class="quiet" ?disabled=${this.saving} @click=${() => this.#change()}>${tr('save')}</button>` : ''}
          <button type="button" class="quiet" ?disabled=${this.saving} @click=${() => this.#keep()}>${tr(choice.preset ? 'saveNew' : 'keep')}</button>` : ''}
        ${choice.preset ? html`<button type="button" class="quiet" @click=${() => this.#forget(middle)}>${tr('forget')}</button>` : ''}</div>
      <awiw-question danger .text=${tr('forgetAsk', { name: choice.name })} yes-label=${tr('yes')} no-label=${tr('no')}></awiw-question>
      ${this.error ? html`<p class="why" role="alert">${this.error}</p>` : ''}`;
  }
  /** A number dragged sideways (or moved with ↑ ↓). One the model does not let change stands still. */
  #number(key: 'steps' | 'cfg', choice: ModelChoice) {
    if (choice[key] === undefined || choice[key] === null) return nothing;
    const own = this.values[key], shown = own ?? choice[key]!, fixed = key === 'steps' && Boolean(choice.fixedSteps), [low, high] = key === 'cfg' ? [0, 20] : choice.range || [1, 100], step = key === 'cfg' ? .1 : 1;
    const put = (value: number) => { const next = +clamp(Math.round(value / step) * step, low, high).toFixed(1); this.values = { ...this.values, [key]: next === choice[key] ? undefined : next }; };
    return html`<div>${tr(key)}<b class=${own === undefined ? '' : 'set'} role="spinbutton" tabindex="0" aria-label=${tr(key)} aria-valuenow=${shown} aria-valuemin=${low} aria-valuemax=${high} aria-disabled=${fixed} @pointerdown=${fixed ? nothing : dragged(shown, step, put)} @keydown=${fixed ? nothing : stepped(shown, step, put)}>${shown}</b></div>`;
  }

  #turn = (event: WheelEvent) => {
    event.preventDefault();
    this.#wheel += event.deltaY + event.deltaX;
    if (Math.abs(this.#wheel) < 40) return;
    this.#go(this.target + Math.sign(this.#wheel)); this.#wheel = 0;
  };
  #key = (event: KeyboardEvent) => {
    const from = event.composedPath()[0] as HTMLElement, typing = from instanceof HTMLTextAreaElement, by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
    if (typing || event.isComposing) return;
    if (by && !(from instanceof HTMLInputElement && from.value)) { event.preventDefault(); this.#go(this.target + by); }
    else if (event.key === 'Enter' && !(from instanceof HTMLButtonElement)) { event.preventDefault(); this.#press(); }
  };

  // --- moving --------------------------------------------------------------
  protected firstUpdated(changed: PropertyValues) {
    super.firstUpdated(changed);
    if (!this.isConnected) return;
    this.dialog.focus({ preventScroll: true });
    this.request.from.element.style.visibility = 'hidden';
    if (motionReduced()) this.#come = 1;
    this.#frame = requestAnimationFrame(this.#step);
    if (this.request.list) { this.list = this.request.list; this.#stand(); }
    void this.#read();
    void this.request.loras?.files().then(files => { this.#files = files; this.requestUpdate(); }, () => {});
  }
  protected updated(changed: PropertyValues) {
    super.updated(changed);
    for (const canvas of this.renderRoot.querySelectorAll<HTMLCanvasElement>('canvas[data-plate]')) {
      const at = canvas.closest<HTMLElement>('.model')?.dataset.at, choice = this.#rows[Number(at)]?.choice;
      if (!choice || canvas.dataset.plate === choice.id) continue;
      canvas.dataset.plate = choice.id; plate(canvas, modelTitle(choice), choice.family, this.request.kind === 'music');
    }
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this.#frame); this.#frame = 0; this.#picker.close();
    this.request.from.element.style.visibility = '';
  }
  /** Where the card stands: from its own place to the middle of the window. */
  #place(W: number, H: number, k: number, come: number): Box {
    const own = this.request.from.element.getBoundingClientRect(), left = this.dialog.getBoundingClientRect().left, foot = 76 * k, ratio = clamp(this.request.from.ratio || 1, .5, 1.9);
    const w = Math.min((H * .47 - foot) * ratio, W * .34, 1.35 * 640 * k), h = w / ratio + foot;
    return { x: mix(own.left - left, W / 2 - w / 2, come), y: mix(own.top, H * .475, come), w: mix(own.width, w, come), h: mix(own.height, h, come) };
  }
  #step = (now: number) => {
    const { dialog } = this, W = dialog.clientWidth, H = dialog.clientHeight, k = clamp(H / 1080, .82, 2), still = motionReduced(), past = Math.min(.05, (now - this.#last) / 1000 || 0), want = this.open ? 1 : 0;
    this.#last = now; this.#time += past;
    this.#come = still || Math.abs(want - this.#come) < .004 ? want : this.#come + (want - this.#come) * Math.min(1, past * (want ? 7 : 10));
    this.#rot = still || Math.abs(this.target - this.#rot) < .001 ? this.target : this.#rot + (this.target - this.#rot) * Math.min(1, past * 11);
    if (Math.round(this.#rot) !== this.centre) this.centre = Math.round(this.#rot);
    if (this.#flying >= 0) this.#gone = Math.min(1, this.#gone + past * 2.6);
    if (!want && !this.#come) { this.#end(); return; }
    const come = ease(this.#come), card = this.#place(W, H, k, come), root = this.renderRoot, shown = root.querySelector<HTMLElement>('.card')!;
    dialog.style.setProperty('--k', String(k)); root.querySelector<HTMLElement>('.ground')!.style.opacity = String(come);
    Object.assign(shown.style, { left: card.x + 'px', top: card.y + 'px', width: card.w + 'px', height: card.h + 'px', opacity: String(Math.min(1, this.#come * 6)) });
    this.#arc(W, H, k, card, come, still);
    this.#words(W, H, k, card);
    this.#frame = requestAnimationFrame(this.#step);
  };
  #arc(W: number, H: number, scale: number, card: Box, come: number, still: boolean) {
    const tall = H * .3, wide = tall * .74, top = H * .095, radius = Math.max(W * 1.05, 1300), step = wide * 1.12 / radius, out = [card.x + card.w / 2, card.y + card.h - 26 * scale], flying = this.#flying;
    for (const model of this.renderRoot.querySelectorAll<HTMLElement>('.model')) {
      const at = Number(model.dataset.at), far = Math.abs(at - this.#rot), late = still ? come : clamp(come * 1.7 - far * .1, 0, 1), k = ease(late), angle = (at - this.#rot) * step, near = Math.max(0, 1 - far);
      let x = mix(out[0], W / 2 + radius * Math.sin(angle), k), y = mix(out[1], top + tall / 2 + radius * (1 - Math.cos(angle)), k), size = mix(.12, .86 + near * .16, k), seen = late;
      if (flying === at) { const gone = this.#gone ** 2; x = mix(x, card.x + 27 * scale, gone); y = mix(y, card.y + card.h - 25 * scale, gone); size = mix(size, .07, gone); seen = this.open ? 1 - Math.max(0, gone - .85) * 6 : 0; }
      else if (flying >= 0) { const gone = ease(this.#gone); y -= gone * 90; seen *= 1 - gone; }
      const off = model.classList.contains('off');
      Object.assign(model.style, { width: wide + 'px', height: tall + 'px', zIndex: String(100 - Math.round(far * 2)), opacity: String(Math.max(0, seen)), transform: `translate(${x - wide / 2}px,${y - tall / 2}px) rotate(${angle * k}rad) scale(${size})` });
      model.style.setProperty('--dim', String(off ? .5 - near * .25 : .58 * (1 - near)));
    }
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>('canvas.light')!, fine = Math.min(2, devicePixelRatio), pen = canvas.getContext('2d')!, choice = this.#rows[this.centre]?.choice;
    if (canvas.width !== Math.round(W * fine) || canvas.height !== Math.round(H * fine)) { canvas.width = Math.round(W * fine); canvas.height = Math.round(H * fine); }
    pen.setTransform(fine, 0, 0, fine, 0, 0); pen.clearRect(0, 0, W, H);
    if (!choice) return;
    let light = this.#light.get(choice.id);
    if (!light) { light = plainLight(choice.family); if (!choice.picture) this.#light.set(choice.id, light); }
    const calm = 1 - Math.min(1, Math.abs(this.target - this.#rot) * 1.4), power = clamp(come * 2 - 1, 0, 1) * (usable(choice) ? 1 : .12) * (.25 + .75 * calm);
    if (power > .01) pour(pen, { x: W / 2 - wide / 2, y: top, w: wide, h: tall }, card, light, power, this.#time, still);
  }
  /** The families on the left of the card and the middle model's words on its right. */
  #words(W: number, H: number, k: number, card: Box) {
    const wide = H * .3 * .74, side = Math.max(card.w / 2, wide / 2) + W * .035, families = this.renderRoot.querySelector<HTMLElement>('.families')!, about = this.renderRoot.querySelector<HTMLElement>('.about')!, high = families.offsetHeight * k;
    Object.assign(about.style, { left: W / 2 + side + 'px', top: clamp(H * .97 - about.offsetHeight * k, H * .45, H * .53) + 'px', width: (W / 2 - side - 36) / k + 'px', maxWidth: '520px', transform: `scale(${k})` });
    Object.assign(families.style, { right: W / 2 + side + 'px', top: clamp(H * .71 - high / 2, H * .43, Math.max(H * .43, H * .95 - high)) + 'px', transform: `scale(${k})` });
  }
}
customElements.define('awiw-model-chooser', ModelChooser);

export function openModelChooser(request: ModelRequest) {
  const view = new ModelChooser();
  view.request = request;
  return view.ask(request.signal);
}
