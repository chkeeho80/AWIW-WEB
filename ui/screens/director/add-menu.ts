// What to put on the board. From a card's side: only what can stand there. On empty ground the window has two ways in: telling the
// AI, or making a card oneself — from a recipe, blank, or brought in from outside.
import { css, html, svg } from 'lit';
import type { TemplateResult } from 'lit';
import type { Card, Kind, Size } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { CANVAS_RECIPE_SETS, CANVAS_RECIPES, canvasRecipe } from '../../../shared/canvas-recipes.js';
import { ICON } from './icons.ts';
import { deskStyles, Floating, panelStyles } from './part.ts';
import { DIRECT_KINDS, rolesOf, say } from './direct.ts';
import type { DirectKind } from './direct.ts';
import { TAKES } from './rules.ts';
import type { Point } from './surface.ts';
import { said, tr } from './words.ts';

type Item = { key: string; label: string; icon: TemplateResult; words: string; act: () => void };
type Way = 'ai' | 'direct';
const DIRECT_ICONS: Record<DirectKind, TemplateResult> = { image: ICON.image, video: ICON.video, song: ICON.song, voice: ICON.voice, sound: ICON.audio, person: ICON.character, join: ICON.join };
// Each recipe's mark is drawn as the picture will be cut: the dashed line is the frame.
const CROP: Record<string, [number, number, number, number]> = { face: [9, 5, 26, 31], upper: [7, 3, 30, 38], outfit: [5, 4, 34, 38], place: [3, 8, 38, 28], prop: [6, 6, 32, 32], free: [5, 7, 34, 30] };
const MARK: Record<string, ReturnType<typeof svg>> = {
  face: svg`<ellipse cx="22" cy="20" rx="8.5" ry="10.5"/><path d="M13.5 18c1-6 4.5-9 8.5-9s7.5 3 8.5 9M15 34c2-3 4.5-4 7-4s5 1 7 4"/>`,
  upper: svg`<circle cx="22" cy="11" r="5.5"/><path d="M11 40V27c0-6 5-9 11-9s11 3 11 9v13M16 26v14M28 26v14"/>`,
  outfit: svg`<path d="M22 7a3 3 0 1 1 3 3l-3 2M22 12L8 20h28zM13 20l-3 6 5 2v12h14V28l5-2-3-6"/>`,
  place: svg`<path d="M4 34h36M12 34L17 14h10l5 20M17 14L12 8M27 14l5-6"/><rect x="19" y="20" width="6" height="8" rx="1"/>`,
  prop: svg`<path d="M22 9l12 6v14l-12 6-12-6V15zM10 15l12 6 12-6M22 21v14"/>`,
  free: svg`<rect x="8" y="10" width="28" height="24" rx="4" stroke-dasharray="3 3"/><path d="M22 17v10M17 22h10"/>`,
};
const glyph = (id: string) => { const [x, y, w, h] = CROP[id] || CROP.free; return html`<svg class="glyph" viewBox="0 0 44 44" aria-hidden="true">${MARK[id] || MARK.free}<rect class="crop" x=${x} y=${y} width=${w} height=${h} rx="3"/></svg>`; };

class CanvasAddMenu extends Floating {
  static properties = { way: { state: true }, query: { state: true }, told: { state: true } };
  declare way: Way;
  declare query: string;
  /** The recipe the pointer rests on: said in full under the recipes. */
  declare told: string;
  static styles = [base, deskStyles, panelStyles, css`
    :host { z-index: var(--layer-canvas-menu); display: flex; flex-direction: column; width: 420px; max-width: calc(100% - 24px); max-height: calc(100% - 70px); padding: 12px; animation: open var(--duration-fast) var(--ease-out); }
    :host([wide]) { width: 468px; }
    @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
    .ways { position: relative; display: grid; grid-template-columns: 1fr 1fr; flex: none; height: 42px; padding: 4px; border-radius: var(--radius-14); background: var(--canvas-card); }
    .ways i { position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: var(--radius-10); background: color-mix(in srgb, var(--canvas-ink) 9%, var(--canvas-card)); box-shadow: var(--shadow-canvas-line); transition: transform .45s var(--ease-out); }
    .ways[data-way=direct] i { transform: translateX(100%); }
    .ways button { position: relative; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 0; border: 0; background: none; color: var(--canvas-soft); font-weight: var(--weight-bold); cursor: pointer; transition: color .3s; }
    .ways svg { width: 16px; height: 16px; }
    .ways [aria-selected=true] { color: var(--canvas-ink); }
    .ways [aria-selected=true] svg { color: var(--canvas-accent); }
    .ways [aria-selected=true]:last-child svg { color: var(--canvas-warm); }
    .body { position: relative; min-height: 0; overflow: hidden auto; scrollbar-width: thin; }
    .pane { padding-top: 12px; transition: opacity .3s, transform .45s var(--ease-out); }
    .pane[inert] { position: absolute; inset: 0; overflow: hidden; opacity: 0; transform: translateX(24px); }
    .pane:first-child[inert] { transform: translateX(-24px); }

    .find { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 6px 0 12px; border-radius: var(--radius-12); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); cursor: text; }
    .find:focus-within { box-shadow: var(--shadow-canvas-focus); }
    .find svg { width: 17px; height: 17px; color: var(--canvas-soft); }
    .find.ask svg { color: var(--canvas-accent); }
    .find input { flex: 1; min-width: 0; padding: 0; border: 0; outline: none; background: transparent; font-size: var(--font-size-14); }
    .find input::placeholder { color: var(--canvas-soft); opacity: .75; }
    kbd { padding: 5px 7px; border-radius: var(--radius-7); background: var(--canvas-hover); color: var(--canvas-soft); font-family: inherit; font-size: var(--font-size-11); font-weight: var(--weight-bold); }
    .none { margin: 10px 4px 0; }
    .group { margin-top: 14px; }
    .group:first-child { margin-top: 0; }
    h4 { display: flex; justify-content: space-between; gap: 8px; margin: 0 4px 9px; color: var(--canvas-soft); font-size: var(--font-size-11); font-weight: var(--weight-bold); }
    h4 span { opacity: .75; font-weight: var(--weight-regular); }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(60px, 1fr)); gap: 8px; }
    .line { display: flex; flex-wrap: wrap; gap: 8px; }
    button { min-width: 0; }
    .tile { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; height: 76px; padding: 0 6px; border: 0; border-radius: var(--radius-12); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); font-size: var(--font-size-12); cursor: pointer; transition: background .2s, box-shadow .2s, transform .2s; }
    .tile svg { width: 20px; height: 20px; color: var(--canvas-soft); }
    .tile span, .bring span { max-width: 100%; }
    .tile:hover, .tile:focus-visible { outline: none; background: color-mix(in srgb, var(--canvas-accent) 10%, var(--canvas-card)); box-shadow: var(--shadow-canvas-focus); transform: translateY(-1px); }
    .tile:hover svg, .tile:focus-visible svg { color: var(--canvas-accent); }
    .bring { display: inline-flex; flex: 1 0 auto; align-items: center; justify-content: center; gap: 7px; height: 36px; padding: 0 8px; border: 0; border-radius: var(--radius-10); background: transparent; box-shadow: var(--shadow-canvas-line); color: var(--canvas-soft); font-size: var(--font-size-12); cursor: pointer; transition: color .2s, background .2s; }
    .four .bring { flex-basis: 22%; }
    .bring:hover, .bring:focus-visible { outline: none; background: var(--canvas-hover); color: var(--canvas-ink); }
    .say { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 0; border-radius: var(--radius-12); background: transparent; text-align: left; cursor: pointer; transition: background .2s; }
    .say::before { content: '“'; color: var(--canvas-accent); font-size: var(--font-size-18); line-height: 0; transform: translateY(4px); }
    .say:hover, .say:focus-visible { outline: none; background: color-mix(in srgb, var(--canvas-accent) 9%, transparent); }
    .drop { display: flex; gap: 8px; margin: 14px 4px 2px; font-size: var(--font-size-11); }
    .drop svg { width: 14px; height: 14px; margin-top: 2px; }

    .recipes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .recipe { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 12px 6px 10px; border: 0; border-radius: var(--radius-14); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); cursor: pointer; transition: background .25s, box-shadow .25s, transform .3s var(--ease-out); }
    .recipe b, .set b { font-size: var(--font-size-13); font-weight: var(--weight-bold); }
    .recipe small, .set small { color: var(--canvas-soft); font-size: var(--font-size-11); }
    .recipe small { max-width: 100%; }
    .glyph { width: 44px; height: 44px; color: var(--canvas-soft); transition: color .3s, transform .45s var(--ease-out); }
    .crop { stroke: var(--canvas-warm); stroke-dasharray: 3 3; opacity: 0; transition: opacity .3s; }
    .recipe:hover, .recipe:focus-visible { outline: none; background: color-mix(in srgb, var(--canvas-warm) 8%, var(--canvas-card)); box-shadow: var(--shadow-canvas-warm); transform: translateY(-2px); }
    .recipe:hover .glyph, .recipe:focus-visible .glyph { color: var(--canvas-ink); transform: scale(1.06); }
    .recipe:hover .crop, .recipe:focus-visible .crop { opacity: 1; }
    .told { min-height: 64px; margin: 10px 2px 0; padding: 10px 12px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--canvas-ink) 3%, transparent); }
    .told b { color: var(--canvas-ink); font-weight: var(--weight-bold); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .chips span { padding: 3px 7px; border-radius: var(--radius-7); background: var(--canvas-hover); font-size: var(--font-size-11); }
    .set { display: grid; gap: 6px; width: 100%; padding: 12px 14px 6px; border: 0; border-radius: var(--radius-14); background: linear-gradient(120deg, color-mix(in srgb, var(--canvas-warm) 9%, var(--canvas-card)), var(--canvas-card)); box-shadow: var(--shadow-canvas-line); text-align: left; cursor: pointer; }
    .set:hover, .set:focus-visible { outline: none; box-shadow: var(--shadow-canvas-warm); }
    .set small { display: block; margin-top: 3px; line-height: 1.45; }
    .map { width: 100%; height: 66px; }
    .map path { stroke: var(--canvas-warm); stroke-width: 1.2; stroke-dasharray: 4 4; animation: flow 1.4s linear infinite; }
    .map circle { fill: var(--canvas-card); stroke: var(--canvas-soft); stroke-width: 1.2; }
    .map .video { fill: color-mix(in srgb, var(--canvas-warm) 16%, var(--canvas-card)); stroke: var(--canvas-warm); }
    .map text { fill: var(--canvas-soft); stroke: none; font-size: var(--font-size-10); text-anchor: middle; }
    @keyframes flow { to { stroke-dashoffset: -16; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #opened: unknown = null;
  #was = 0;
  constructor() { super(); this.way = 'ai'; this.query = this.told = ''; }

  protected willUpdate(changed: Map<string, unknown>) {
    const { menu } = this.desk;
    this.hidden = !menu || !this.desk.board;
    if (menu !== this.#opened) { this.way = 'ai'; this.query = this.told = ''; }
    this.toggleAttribute('wide', !menu?.from);
    if (changed.has('way')) this.#was = this.renderRoot.querySelector<HTMLElement>('.body')?.offsetHeight || 0;
  }
  protected updated(changed: Map<string, unknown> = new Map()) {
    super.updated();
    const { menu } = this.desk, fresh = menu !== this.#opened, body = this.renderRoot.querySelector<HTMLElement>('.body');
    this.#opened = menu;
    if (!menu || !fresh && !changed.has('way')) return;
    // The window grows or shrinks to the other way instead of jumping.
    if (!fresh && body && this.#was && !motionReduced()) body.animate([{ height: this.#was + 'px' }, { height: body.offsetHeight + 'px' }], { duration: 450, easing: 'cubic-bezier(.22, 1, .36, 1)' });
    (this.renderRoot.querySelector<HTMLElement>('.pane:not([inert]) input') || this.renderRoot.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }
  protected spot(size: Size): Point | null { return this.desk.menu && this.desk.surface.keepInside(...this.desk.menu.screen, size); }

  // --- what there is to add -------------------------------------------------
  #item(key: string, label: string, icon: TemplateResult, act: () => void, words = ''): Item { return { key, label, icon, act, words: `${key} ${label} ${words}`.toLowerCase() }; }
  /** From a card: only what can take it. Into a card: only what it takes. On empty ground: anything. */
  #kinds() {
    const { desk } = this, from = desk.menu?.from, source = from && desk.view.card(from.id), out = from?.side === 'out', takes: Record<string, readonly string[]> = TAKES;
    if (desk.board!.direct) return this.#byHand(source || undefined, out);
    const goes = (source: Card | null | undefined, kind: Kind) => !source ? Boolean(takes[kind]) : (out ? takes[kind]?.includes(source.kind) : takes[source.kind]?.includes(kind)) || false;
    const kinds = (['text', 'image', 'video', 'audio'] as Kind[]).filter(kind => goes(source, kind)), person = !out && goes(source, 'character');
    const cast = () => { const card = desk.addHere('character', { casting: true, prompt: '', pictures: [], w: 300 }); if (card) { desk.blank = card.id; desk.paint(); } };
    const media = !out && (['image', 'video', 'audio'] as Kind[]).some(kind => goes(source, kind));
    return {
      cards: [...kinds.map(kind => this.#item(kind, tr(kind), ICON[kind], () => desk.addHere(kind))), ...(person ? [this.#item('new-character', tr('characterNewShort'), ICON.personAdd, cast, 'person ' + tr('characterNew'))] : [])],
      brings: [
        ...(media ? [this.#item('upload', tr('bring_upload'), ICON.upload, () => desk.chooseFiles(desk.placeFor('image'), from)), this.#item('library', tr('bring_library'), ICON.library, () => desk.pickFrom('library'))] : []),
        ...(person ? [this.#item('pick-character', tr('bring_pick-character'), ICON.character, () => desk.pickFrom('character'))] : []),
      ],
    };
  }
  /** The same on a canvas whose cards are made by hand. */
  #byHand(source: Card | undefined, out: boolean) {
    const { desk } = this, from = desk.menu?.from, all = Object.keys(DIRECT_KINDS) as DirectKind[], fits = all.filter(kind => { const card = DIRECT_KINDS[kind] as Card; return !source || (out ? rolesOf(source, card) : rolesOf(card, source)).length > 0 && !(kind === 'join' && !out); });
    const media = !out && fits.some(kind => kind !== 'person' && kind !== 'join'), person = !out && fits.includes('person');
    return {
      cards: fits.map(kind => this.#item(kind, say('kind.' + kind), DIRECT_ICONS[kind], () => desk.addDirect(kind))),
      brings: [...(media ? [this.#item('upload', tr('bring_upload'), ICON.upload, () => desk.chooseFiles(desk.placeFor('image'), from)), this.#item('library', tr('bring_library'), ICON.library, () => desk.pickFrom('library'))] : []),
        ...(person ? [this.#item('pick-character', tr('bring_pick-character'), ICON.character, () => desk.pickFrom('character'))] : [])],
    };
  }
  /** (Where cards are made by hand a person has a card of their own, and a blank picture card stands below.) */
  #recipes() { return CANVAS_RECIPES.filter(row => !this.desk.board!.direct || !['face', 'upper', 'free'].includes(row.id)).map(row => this.#item(row.id, said(row.label), glyph(row.id), () => this.desk.addRecipe(row.id), said(row.short))); }
  #sets() { return CANVAS_RECIPE_SETS.map(set => this.#item(set.id, said(set.label), html``, () => this.desk.addRecipeSet(set.id), said(set.short) + said(set.byHand))); }
  #found(items: Item[]) { const words = this.query.trim().toLowerCase(); return items.filter(item => item.words.includes(words)); }

  #ask(words: string) { if (words.trim()) this.desk.go(this.desk.talk.askNow(words, this.desk.menu?.at || this.desk.surface.centre())); }
  #keys(does: () => void) {
    return (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); this.desk.menu = null; this.desk.paint(); }
      else if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); does(); }
    };
  }
  /** What to say to the AI on this board: about the person already on it, or a first face when it is empty. */
  #sayings() {
    const { view, board } = this.desk, person = board!.nodes.find(card => card.kind === 'character' && card.title.trim()), pictures = board!.nodes.some(card => card.kind === 'image' && view.made(card));
    return [person ? tr('say_upper', { name: person.title.trim().slice(0, 24) }) : tr('say_face'), tr('say_outfit'), tr(pictures ? 'say_video' : 'say_place')];
  }

  // --- drawing it ----------------------------------------------------------
  #button(item: Item, cls: string) { return html`<button type="button" class=${cls} @click=${item.act}>${item.icon}<span class="cut">${item.label}</span></button>`; }
  #group(title: string, hint: string, inside: unknown) { return html`<div class="group"><h4>${tr(title)}${hint ? html`<span>${tr(hint)}</span>` : ''}</h4>${inside}</div>`; }
  #aiPane() {
    return html`<section class="pane" ?inert=${this.way !== 'ai'}><label class="find ask">${ICON.ai}<input autocomplete="off" placeholder=${tr('menuAskAi')} @keydown=${(event: KeyboardEvent) => this.#keys(() => this.#ask((event.target as HTMLInputElement).value))(event)}><kbd>Enter</kbd></label>
      ${this.#group('menuSay', 'menuSayHint', this.#sayings().map(words => html`<button type="button" class="say" @click=${() => this.#ask(words)}>${words}</button>`))}
      <p class="drop note">${ICON.upload}<span>${tr('menuDrop')}</span></p></section>`;
  }
  #told() {
    const row = canvasRecipe(this.told), model = row && (row.from ? tr('recipeEditAuto') : this.desk.boards.models.image?.recipes?.find(item => item.id === row.recipeId)?.name || 'Krea2 Turbo');
    return html`<div class="told note">${row ? html`<b>${said(row.label)}</b> · ${said(row.tip)}<div class="chips">${[model, row.ratio, tr('makeTakes')].filter(Boolean).map(text => html`<span>${text}</span>`)}</div>` : tr('recipeIdle')}</div>`;
  }
  #setMap() {
    const { direct } = this.desk.board!, at: [number, number, string][] = direct ? [[176, 17.5, say('kind.person')], [176, 52.5, 'outfit']] : [[56, 35, 'face'], [176, 17.5, 'upper'], [176, 52.5, 'outfit']];
    return html`<svg class="map" viewBox="0 0 420 70" aria-hidden="true"><path d="M193 17.5C260 17.5 290 35 348 35M193 52.5C260 52.5 290 35 348 35${direct ? '' : 'M70 35H352M73 35C115 35 120 17.5 159 17.5M73 35C115 35 120 52.5 159 52.5'}"/>
      ${at.map(([x, y, id]) => svg`<circle cx=${x} cy=${y} r="16"/><text x=${x} y=${y + 3.5}>${canvasRecipe(id) ? said(canvasRecipe(id)!.label).split(' ')[0] : id}</text>`)}<circle class="video" cx="368" cy="35" r="20"/><text x="368" y="38.5">${tr('video')}</text></svg>`;
  }
  #directPane() {
    const { cards, brings } = this.#kinds(), recipes = this.#found(this.#recipes()), sets = this.#found(this.#sets()), blank = this.#found(cards), brought = this.#found(brings), all = [...recipes, ...sets, ...blank, ...brought], tell = (id: string) => () => { this.told = id; };
    return html`<section class="pane" ?inert=${this.way !== 'direct'}><label class="find">${ICON.find}<input autocomplete="off" placeholder=${tr('menuFind')} .value=${this.query} @input=${(event: Event) => { this.query = (event.target as HTMLInputElement).value; }} @keydown=${this.#keys(() => { if (this.query.trim() && all.length === 1) all[0].act(); })}></label>
      ${all.length ? '' : html`<p class="none note">${tr('menuNone')}</p>`}
      ${recipes.length ? this.#group('menuRecipes', 'menuRecipesHint', html`<div class="recipes">${recipes.map(item => html`<button type="button" class="recipe" @click=${item.act} @pointerenter=${tell(item.key)} @focus=${tell(item.key)} @pointerleave=${tell('')}>${item.icon}<b>${item.label}</b><small class="cut">${said(canvasRecipe(item.key)!.short)}</small></button>`)}</div>${this.#told()}`) : ''}
      ${sets.length ? this.#group('menuSets', 'menuSetsHint', sets.map(item => html`<button type="button" class="set" @click=${item.act}><span><b>${item.label}</b><small>${said(CANVAS_RECIPE_SETS.find(set => set.id === item.key)![this.desk.board!.direct ? 'byHand' : 'short'])}</small></span>${this.#setMap()}</button>`)) : ''}
      ${blank.length ? this.#group('menuBlank', 'menuBlankHint', html`<div class="line ${blank.length > 6 ? 'four' : ''}">${blank.map(item => this.#button(item, 'bring'))}</div>`) : ''}
      ${brought.length ? this.#group('menuResource', '', html`<div class="line">${brought.map(item => this.#button(item, 'bring'))}</div>`) : ''}</section>`;
  }
  render() {
    const { menu, board } = this.desk;
    if (!menu || !board) return '';
    if (menu.from) {
      const { cards, brings } = this.#kinds();
      return html`${this.#group(menu.from.side === 'out' ? 'menuNext' : 'menuInput', '', html`<div class="tiles">${cards.map(item => this.#button(item, 'tile'))}</div>`)}
        ${brings.length ? this.#group('menuResource', '', html`<div class="line">${brings.map(item => this.#button(item, 'bring'))}</div>`) : ''}`;
    }
    const way = (key: Way, icon: TemplateResult, label: string) => html`<button type="button" role="tab" aria-selected=${this.way === key} @click=${() => { this.way = key; }}>${icon}<span>${tr(label)}</span></button>`;
    return html`<div class="ways" role="tablist" aria-label=${tr('menuModes')} data-way=${this.way}><i></i>${way('ai', ICON.ai, 'modeAi')}${way('direct', ICON.pen, 'modeDirect')}</div>
      <div class="body">${this.#aiPane()}${this.#directPane()}</div>`;
  }
}
customElements.define('awiw-canvas-add-menu', CanvasAddMenu);
