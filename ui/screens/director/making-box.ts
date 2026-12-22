// The making box: the picked card's own box, read from the top down — which card and how it stands, what it is made from, what was
// found, what it is to show, the words, what to fix when it is made again, its settings, and the button that makes it.
import { css, html } from 'lit';
import type { PropertyValues } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Card, Size, Step } from '../../data/director-types.ts';
import { stepUrl } from '../../data/director-board.ts';
import { firstBlank } from '../../../shared/canvas-recipes.js';
import { base } from '../../parts/base.ts';
import { pickerStyles } from '../../parts/create/lora-picker.ts';
import type { CanvasCard } from './card.ts';
import { findingsOf } from './findings.ts';
import { fileStem, flag, named, pick, seconds, songAt, songSkip, tick, words } from './form.ts';
import type { Choice } from './form.ts';
import { ICON } from './icons.ts';
import { LoraRow } from './lora-row.ts';
import { chooseVideoEngine, makesVideo, recipeOf, videoEngine } from './making-engine.ts';
import { audioForm, characterForm, joinForm, joinOptions, motionForm, motionOptions, ratios } from './making-kinds.ts';
import { deskStyles, Floating, panelStyles } from './part.ts';
import { nearestRatio } from './rules.ts';
import type { Point } from './surface.ts';
import { tr } from './words.ts';

const SYMPTOMS = ['face-other', 'face-mush', 'lips', 'frozen', 'stutter', 'appears', 'drift', 'moment', 'restage', 'again'], ONLY_VIDEO = ['lips', 'frozen', 'stutter'];
const FACE_VIEWS = ['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'bodyFront', 'bodyBack'];
type Fold = 'found' | 'fix' | 'join';

class CanvasMakingBox extends Floating {
  static styles = [base, deskStyles, panelStyles, pickerStyles, css`
    :host { z-index: var(--layer-canvas-bar); width: 600px; max-width: calc(100% - 32px); max-height: calc(100% - 70px); overflow: auto; scrollbar-width: thin; }
    .box { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; }
    .box > * { flex-shrink: 0; }
    header { display: flex; align-items: center; gap: 8px; min-width: 0; }
    header b { font-size: var(--font-size-15); }
    header small { flex: none; color: var(--canvas-soft); font-size: var(--font-size-12); }
    .state { height: 24px; padding: 0 10px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--tint, var(--canvas-soft)) 13%, transparent); font-size: var(--font-size-12); font-weight: var(--weight-medium); white-space: nowrap; }
    .field, .part { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
    .field > span, .part > span, .dc-cap { color: var(--canvas-soft); font-size: var(--font-size-12); font-weight: var(--weight-bold); }
    .field .input, .field textarea { padding: 8px 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-card); font-size: var(--font-size-13); line-height: 1.5; }
    .field .input { height: 36px; }
    .field textarea { min-height: 36px; resize: none; field-sizing: content; }
    .words { width: 100%; min-height: 68px; max-height: 220px; padding: 9px 12px; resize: vertical; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-card); font-size: var(--font-size-13); line-height: 1.55; }
    .words[readonly] { color: var(--canvas-soft); }
    .note.warn { color: var(--canvas-stage); }
    .note b { color: var(--canvas-ink); font-weight: var(--weight-medium); }

    .materials { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px; }
    .material { display: flex; flex-direction: column; align-items: center; gap: 5px; width: 60px; }
    .material em { max-width: 64px; color: var(--canvas-soft); font-size: var(--font-size-11); font-style: normal; }
    .thumb { position: relative; display: grid; place-items: center; width: 60px; height: 60px; overflow: hidden; border-radius: var(--radius-12); background: color-mix(in srgb, var(--canvas-ink) 9%, transparent); box-shadow: var(--shadow-canvas-line); color: var(--canvas-soft); }
    .thumb.face { box-shadow: var(--shadow-canvas-focus); }
    .thumb.taken { outline: 1px dashed var(--canvas-soft); }
    .thumb.off > svg { opacity: .45; }
    .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .thumb svg { width: 18px; height: 18px; }
    .thumb b, .thumb button { position: absolute; top: 3px; height: 16px; min-width: 16px; padding: 0 3px; border: 0; border-radius: var(--radius-8); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-10); line-height: 16px; text-align: center; }
    .thumb b { left: 3px; }
    .thumb button { right: 3px; font-size: var(--font-size-12); cursor: pointer; opacity: 0; transition: opacity var(--duration-fast); }
    .thumb:hover button, .thumb:focus-within button, .thumb.off button { opacity: 1; }
    .btn.more { width: 60px; height: 60px; padding: 0; border-style: dashed; border-radius: var(--radius-12); background: transparent; color: var(--canvas-soft); font-size: var(--font-size-12); }

    .opts .more { width: auto; height: 34px; padding: 0 12px; border-radius: var(--radius-10); }
    summary { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--canvas-soft); font-size: var(--font-size-13); list-style: none; cursor: pointer; }
    summary::-webkit-details-marker { display: none; }
    .fold { padding-top: 10px; border-top: 1px solid var(--canvas-line); }
    .fold > summary::before, .seen > summary::before { content: '▸'; width: 12px; transition: transform var(--duration-fast); }
    .fold[open] > summary::before, .seen[open] > summary::before { transform: rotate(90deg); }
    .fold > summary b { color: var(--canvas-accent); font-weight: var(--weight-medium); }
    .fold > .row { margin-top: 10px; gap: 6px; }
    .found { border-radius: var(--radius-12); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); box-shadow: var(--shadow-canvas-line); }
    .found > summary { gap: 10px; padding: 8px 12px; }
    .found > summary::after { content: '▾'; margin-left: auto; transition: transform var(--duration-fast); }
    .found[open] > summary::after { transform: rotate(180deg); }
    .inside { max-height: 240px; padding: 0 12px 4px; overflow: auto; border-top: 1px solid var(--canvas-line); scrollbar-width: thin; user-select: text; }
    .inside > * { padding: 9px 0; }
    .inside > * + * { border-top: 1px solid var(--canvas-line); }
    h4, .seen > summary { margin-bottom: 6px; color: var(--canvas-soft); font-size: var(--font-size-11); font-weight: var(--weight-bold); }
    .seen > summary { margin: 0; }
    .seen p { margin-top: 6px; color: var(--canvas-soft); }
    .state.ok { --tint: var(--canvas-ok); } .state.warn { --tint: var(--canvas-warn); } .state.bad { --tint: var(--canvas-bad); }
    .checks { display: grid; gap: 5px; }
    .checks li { display: flex; align-items: flex-start; gap: 8px; overflow-wrap: anywhere; line-height: 1.45; }
    .checks i { display: grid; place-items: center; flex: none; width: 16px; height: 16px; margin-top: 1px; border-radius: var(--radius-50pct); background: color-mix(in srgb, var(--tint, var(--canvas-ink)) 16%, transparent); color: var(--tint, inherit); font-size: var(--font-size-10); font-style: normal; font-weight: var(--weight-bold); }
    .checks .ok { --tint: var(--canvas-ok-ink); } .checks .off { --tint: var(--canvas-warn-ink); } .facts .off { color: var(--canvas-warn-ink); } .checks .soft { color: var(--canvas-soft); }
    .facts { display: flex; flex-wrap: wrap; gap: 6px; }
    .facts span { padding: 3px 8px; border-radius: var(--radius-7); background: color-mix(in srgb, var(--canvas-ink) 7%, transparent); color: var(--canvas-soft); font-size: var(--font-size-12); }
    .steps { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; color: var(--canvas-soft); font-size: var(--font-size-10); }
    .steps figure { width: 56px; margin: 0; cursor: zoom-in; text-align: center; }
    .steps img { display: block; width: 56px; height: 32px; object-fit: cover; border-radius: var(--radius-4); }
    .steps i { align-self: center; font-style: normal; }

    .chip { height: 28px; padding: 0 11px; border: 1px solid var(--canvas-line); border-radius: var(--radius-pill); background: var(--canvas-card); color: var(--canvas-soft); font-size: var(--font-size-12); cursor: pointer; }
    .chip:hover { color: var(--canvas-ink); }
    .chip.on { border-color: color-mix(in srgb, var(--canvas-accent) 60%, transparent); background: color-mix(in srgb, var(--canvas-accent) 15%, transparent); color: var(--canvas-accent); }
    .opts { padding-top: 10px; border-top: 1px solid var(--canvas-line); }
    .opt, .tick { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 4px 0 11px; border-radius: var(--radius-10); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); }
    .tick { padding: 0 12px; cursor: pointer; }
    .opt small { color: var(--canvas-soft); font-size: var(--font-size-11); white-space: nowrap; }
    .opt .select { max-width: 220px; padding: 0 4px; border: 0; background: transparent; font-weight: var(--weight-medium); }
    .select option { background: var(--canvas-panel); color: var(--canvas-ink); }
    .number { width: 72px; height: 26px; }
    .tick input[type=checkbox] { position: relative; flex: none; width: 28px; height: 16px; margin: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--canvas-ink) 20%, transparent); appearance: none; cursor: pointer; transition: background var(--duration-fast); }
    .tick input[type=checkbox]::after { content: ''; position: absolute; left: 2px; top: 2px; width: 12px; height: 12px; border-radius: var(--radius-50pct); background: var(--canvas-white); transition: transform var(--duration-fast); }
    .tick input:checked { background: var(--canvas-accent); }
    .tick input:checked::after { transform: translateX(12px); }
    .later { color: var(--canvas-soft); font-size: var(--font-size-12); }

    .parts { display: flex; flex-direction: column; gap: 4px; max-height: 260px; margin: 0; padding: 0; overflow-y: auto; list-style: none; }
    .parts li { display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 4px 0 8px; border-radius: var(--radius-9); background: var(--canvas-hover); }
    .parts li.bed { background: transparent; box-shadow: var(--shadow-canvas-line); }
    .parts b { min-width: 16px; color: var(--canvas-soft); font-variant-numeric: tabular-nums; text-align: center; }
    .parts .cut { flex: 1; }
    .parts .empty { color: var(--canvas-soft); font-style: italic; }
    .parts .btn { width: 26px; height: 24px; padding: 0; }
    .sound { color: var(--canvas-soft); }

    footer { position: sticky; z-index: var(--layer-canvas-1); bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 -16px -14px; padding: 12px 16px; border-top: 1px solid var(--canvas-line); background: color-mix(in srgb, var(--canvas-black) 14%, var(--canvas-panel)); }
    footer .btn.plain { height: 32px; color: var(--canvas-soft); }
    footer .btn.plain:hover:not(:disabled) { color: var(--canvas-ink); }
    .make { height: 38px; padding: 0 18px; border-color: transparent; border-radius: var(--radius-10); background: var(--canvas-accent); color: var(--canvas-on-accent); font-weight: var(--weight-bold); }
    .make:hover:not(:disabled) { border-color: transparent; opacity: .9; }
    .make.stop { border-color: var(--canvas-line); background: transparent; color: var(--canvas-ink); }
    .make small { opacity: .7; font-weight: var(--weight-regular); }
    /* What the companion offers for the words, put before the settings by its own code. */
    .dc-bar-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
    .dc-btn { height: 30px; padding: 0 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-9); background: var(--canvas-panel); cursor: pointer; }
    :host-context([data-motion=reduced]) * { transition: none; }
  `, LoraRow.styles];
  #card: Card | null = null;
  #open: Record<Fold, boolean> = { found: false, fix: false, join: false };
  #marked = { card: '', symptoms: new Set<string>() };
  readonly #loras = new LoraRow(() => this.requestUpdate());

  /** The card the box is for: the one picked card that can be made, while nothing else of its own is open on it. */
  get #shown() {
    const { desk } = this, card = desk.board && !desk.film && !desk.dragging ? desk.only : null;
    return card && card.kind !== 'text' && (!desk.view.holds(card) || card.kind === 'character') && !desk.talk.box?.cardIds.includes(card.id) && desk.strip?.id !== card.id && !desk.trimming ? card : null;
  }
  protected willUpdate() { this.#card = this.#shown; this.hidden = !this.#card; if (!this.#card) this.desk.boards.recall?.cancel(); }
  disconnectedCallback() { super.disconnectedCallback(); this.#loras.close(); this.desk.boards.recall?.cancel(); }
  protected updated(_changed?: PropertyValues) {
    super.updated();
    const card = this.#card, { desk } = this;
    if (!card) return;
    desk.boards.recall?.render(this.renderRoot, card);
    if (desk.blank !== card.id) return;
    desk.blank = '';
    const field = this.renderRoot.querySelector<HTMLTextAreaElement>('[data-dc-prompt]'), blank = firstBlank(field?.value);
    field?.focus({ preventScroll: true });
    if (blank) field?.setSelectionRange(blank[0], blank[1]);
  }
  protected spot(size: Size): Point | null {
    const box = this.#card && this.desk.surface.boxes([this.#card.id]).values().next().value;
    return box ? this.desk.surface.dock([box], size) : null;
  }

  #fold(key: Fold) { return (event: Event) => { this.#open[key] = (event.target as HTMLDetailsElement).open; }; }
  #btn(label: string, does: () => unknown, { cls = 'plain', hint = '', values }: { cls?: string; hint?: string; values?: Record<string, unknown> } = {}) {
    return html`<button type="button" class="btn ${cls}" title=${tr(hint || label, values)} @click=${does}>${tr(label, values)}</button>`;
  }
  #head(card: Card) {
    const { view } = this.desk, { standing } = findingsOf(this.desk, card), long = card.kind === 'video' ? view.result(card)?.seconds || card.seconds || 0 : 0;
    return html`<header>${ICON[card.kind]}<b class="cut" title=${view.titleOf(card)}>${view.titleOf(card)}</b><small>${[tr(card.kind), long ? tr('secShort', { n: Math.round(long * 10) / 10 }) : ''].filter(Boolean).join(' · ')}</small>
      <span class="grow"></span>${standing ? html`<span class="state ${standing.tone}"><i class="dot"></i>${standing.text}</span>` : ''}</header>`;
  }
  /** What it is made from: each can be taken out; a face taken over from the picture it is made from can be turned off and on. */
  #materials(card: Card) {
    const { desk } = this, { view } = desk, ins = view.inputs(card), taken = view.inheritedCast(card, true), off = card.inherit === false, seen: Record<string, number> = {};
    return html`<div class="part"><span>${tr('matsLabel')}</span><div class="materials">
      ${ins.map(row => { const shown = row.kind === 'text' ? null : desk.media(row), name = view.titleOf(row); seen[row.kind] = (seen[row.kind] || 0) + 1;
        return html`<span class="material"><span class="thumb" title=${name}>${shown?.kind === 'image' ? html`<img src=${shown.thumb || shown.url} alt="">` : ICON[row.kind]}<b>${seen[row.kind]}</b>
          <button type="button" title=${tr('dropInput')} aria-label=${tr('dropInput')} @click=${() => desk.unwire(row.id, card.id)}>×</button></span><em class="cut">${name}</em></span>`; })}
      ${taken.length === 1 ? html`<span class="thumb taken ${off ? 'off' : ''}" title=${tr(off ? 'castOff' : 'castTaken', { name: view.titleOf(taken[0]) })}>${ICON.character}
        <button type="button" title=${tr(off ? 'castOn' : 'dropInput')} aria-label=${tr(off ? 'castOn' : 'dropInput')} @click=${() => desk.edit(() => { if (off) delete card.inherit; else card.inherit = false; })}>${off ? '↺' : '×'}</button></span>` : ''}
      ${desk.facesFrom(card).map(face => html`<span class="thumb face" title=${tr('faceChip', { what: face.label })}>${face.src ? html`<img src=${face.src} alt="">` : ICON.character}<b>${face.angle ? Math.abs(face.angle) + '°' : tr('faceFrontShort')}</b></span>`)}
      ${this.#more(card)}</div></div>`;
  }
  #more(card: Card) { return html`<button type="button" class="btn more" @click=${(event: Event) => this.desk.openMenu(this.#below(event.currentTarget as HTMLElement), null, { id: card.id, side: 'in' })}>+ ${tr('reference')}</button>`; }
  /** Just under a button, on the screen of the board. */
  #below(button: HTMLElement): Point {
    let x = this.offsetLeft - this.scrollLeft, y = this.offsetTop - this.scrollTop + button.offsetHeight + 6;
    for (let at: HTMLElement | null = button; at && at !== this; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop; }
    return [x, y];
  }
  #found(card: Card) {
    const { desk } = this, own = desk.view.result(card), { standing, checks, engine, gist } = findingsOf(desk, card), size = own?.status === 'done' ? card.size || desk.media(card)?.size : undefined;
    const steps = card.kind === 'image' && own?.status === 'done' && own.steps && own.steps.length > 1 ? own.steps : [], sees = own?.check?.sees;
    if (desk.view.working(card) || !(checks.length || sees || steps.length || engine || size)) return '';
    return html`<details class="found" ?open=${this.#open.found} @toggle=${this.#fold('found')}><summary>${standing ? html`<span class="state ${standing.tone}">${standing.text}</span>` : ''}<span class="cut">${gist}</span></summary><div class="inside">
      ${checks.length ? html`<section><h4>${tr('detChecks')}</h4><ul class="checks">${checks.map(row => html`<li class=${row.tone}><i>${{ ok: '✓', off: '!', soft: '·' }[row.tone]}</i><span>${row.text}</span></li>`)}</ul></section>` : ''}
      ${sees ? html`<details class="seen"><summary>${tr('seesLabel')}</summary><p>${sees}</p></details>` : ''}
      ${steps.length ? html`<section title=${tr('madeHint')}><h4>${tr('detSteps')}</h4><div class="steps">${steps.map((row, at) => html`${at ? html`<i>›</i>` : ''}${this.#step(row)}`)}</div></section>` : ''}
      ${engine || size ? html`<section><h4>${tr('detMade')}</h4><div class="facts">${engine ? html`<span class=${engine.tone}>${engine.text}</span>` : ''}${size ? html`<span>${size[0]} × ${size[1]}</span>` : ''}</div></section>` : ''}</div></details>`;
  }
  #step(row: Step) {
    const [kind, who = ''] = (row.label || '').split(':'), label = tr('made_' + kind, { who }), url = stepUrl(this.desk.board!, row);
    const peek = (event: Event) => { const image = event.currentTarget as HTMLElement, { naturalWidth: w, naturalHeight: h } = image.querySelector('img')!; this.desk.hover({ shown: { kind: 'image', url, key: url }, label, ratio: w ? h / w : 1, near: image.getBoundingClientRect() }); };
    return html`<figure title=${label} @pointerenter=${peek} @pointerleave=${() => this.desk.hover(null)}><img src=${url} alt="" loading="lazy" draggable="false"><figcaption class="cut">${label}</figcaption></figure>`;
  }
  #intent(card: Card) {
    const { desk } = this;
    if (card.hand) return '';
    return html`<label class="field"><span>${tr('intentLabel')}</span><textarea rows="1" maxlength="400" placeholder=${tr('intentPlaceholder')} .value=${card.intent || ''}
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); (event.target as HTMLElement).blur(); } }}
      @change=${(event: Event) => desk.set(card, { intent: (event.target as HTMLTextAreaElement).value.replace(/\s+/g, ' ').trim().slice(0, 400) })}></textarea></label>`;
  }
  /** What is wrong with it, said with a press: it goes to the AI with what is known to help, and it fixes the card. */
  #fix(card: Card) {
    const { desk } = this;
    if (!desk.view.made(card) || desk.boards.asks.running.length) return '';
    if (this.#marked.card !== card.id) this.#marked = { card: card.id, symptoms: new Set() };
    const { symptoms } = this.#marked, mark = (key: string) => { if (!symptoms.delete(key)) symptoms.add(key); this.requestUpdate(); };
    const go = () => { const list = [...symptoms], shown = (this.getRootNode() as ShadowRoot).querySelector<CanvasCard>(`awiw-canvas-card[data-id="${card.id}"]`); this.#marked.symptoms.clear(); desk.go(desk.talk.fix(card, list, shown?.video?.currentTime)); };
    return html`<details class="fold" ?open=${symptoms.size > 0 || this.#open.fix} @toggle=${this.#fold('fix')}><summary>${tr('fixSummary')}${symptoms.size ? html`<b>${tr('fixPicked', { n: symptoms.size })}</b>` : ''}</summary>
      <div class="row">${SYMPTOMS.filter(key => card.kind === 'video' || !ONLY_VIDEO.includes(key)).map(key => html`<button type="button" class="chip ${symptoms.has(key) ? 'on' : ''}" aria-pressed=${symptoms.has(key)} @click=${() => mark(key)}>${tr('fix_' + key)}</button>`)}
        <span class="grow"></span>${symptoms.size ? this.#btn('fixGo', go, { cls: 'lead' }) : ''}</div></details>`;
  }
  #way(card: Card) {
    return named('makeWay', pick('makeWay', [['make', tr('modeMake')], ['join', tr('modeJoin')], ['motion', tr('modeMotion')]], ['join', 'motion'].includes(card.mode || '') ? card.mode! : 'make', mode => this.desk.set(card, { mode: mode === 'make' ? undefined : mode })));
  }
  #pictureOptions(card: Card, pictures: number) {
    const { desk } = this, ins = desk.view.inputs(card), recipe = pictures ? undefined : recipeOf(desk, card), people = ins.filter(row => row.kind === 'character').length;
    const recipes = desk.boards.recipes.length ? desk.boards.recipes : [{ id: 'krea2-turbo', name: 'Krea2 Turbo' }];
    const files = recipe?.checkpoints || [], own = card.modelName || '', checkpoints = (own && !files.includes(own) ? [own, ...files] : files).map((file): Choice => [file, fileStem(file)]);
    const choose = (id: string) => desk.set(card, { recipeId: id, ...(desk.boards.recipes.find(row => row.id === id)?.checkpoints ? {} : { modelName: undefined }) });
    return html`${pictures ? named('model', pick('model', [['auto', tr('editAuto')], ['flux3-reference-edit', tr('editFlux')], ['reference-edit', tr('editQwen')]], card.editEngine || 'auto', id => desk.set(card, { editEngine: id === 'auto' ? undefined : id }), { hint: tr('editEngineHint') }))
        : named('model', pick('model', recipes.map((row): Choice => [row.id, row.name]), card.recipeId || 'krea2-turbo', choose))}
      ${recipe?.checkpoints ? named('checkpoint', pick('checkpoint', own ? checkpoints : [['', tr('checkpointPick')], ...checkpoints], own, modelName => desk.set(card, { modelName }))) : ''}
      ${!pictures || card.close ? this.#shape(card) : ''}${this.#view(card)}
      ${ins.some(row => row.kind === 'video') ? flag(desk, card, 'carry', 'carryOn', 'carryHint') : ''}${pictures && people === 1 ? flag(desk, card, 'close', 'closeOn', 'closeHint') : ''}`;
  }
  /** A made card keeps the shape it was made in until it is made again: said where another was chosen since. */
  #shape(card: Card) {
    const { desk } = this, shown = desk.media(card), size = shown && (card.size || shown.size);
    return html`${named('ratio', pick('ratio', ratios, card.ratio || '16:9', ratio => desk.reshape(card, ratio), { field: 'ratio' }))}${size && card.ratio && nearestRatio(size) !== card.ratio ? html`<span class="later" title=${tr('ratioLaterHint')}>${tr('ratioLater')}</span>` : ''}`;
  }
  /** Which reference view of the people it is made with: read from the words, or chosen here. */
  #view(card: Card) {
    const { desk } = this;
    if (!desk.view.inputs(card).some(row => row.kind === 'character' && row.pictures?.length) && !desk.view.inheritedCast(card).length) return '';
    return named('viewLabel', pick('viewLabel', [['', tr('viewAuto')], ...FACE_VIEWS.map((view): Choice => [view, tr('view_' + view)])], card.view || '', view => desk.set(card, { view }), { hint: tr('viewHint') }));
  }
  #videoOptions(card: Card) {
    const { desk } = this, { view } = desk, engine = videoEngine(desk, card), ins = view.inputs(card), stills = ins.filter(row => row.kind === 'image' && desk.media(row)).length, long = card.seconds || 5;
    return html`${named('model', pick('videoModelLabel', engine.choices, engine.now, value => chooseVideoEngine(desk, value)))}${this.#shape(card)}
      ${named('length', pick('length', seconds([...(long < 5 ? [long] : []), 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]), long, n => desk.set(card, { seconds: Number(n) }), { hint: tr('lengthHint'), field: 'seconds' }))}${this.#view(card)}
      ${stills ? html`${tick('startFrom', card.start !== false, start => desk.set(card, { start }))}${card.start !== false && stills === 1 ? flag(desk, card, 'hold', 'holdShot', 'holdShotHint') : ''}` : ''}
      ${ins.some(row => row.kind === 'audio' && row.mode === 'music') ? html`${songAt(desk, card, 'songAtHint', '0')}${flag(desk, card, 'sing', 'songSing', 'songSingHint')}${songSkip(desk, card, view.result(card)?.lead)}` : ''}
      ${card.start !== false && stills > 1 ? tick('endsShot', Boolean(card.ends), on => desk.set(card, { ends: on || undefined, ...(on ? { hold: undefined } : {}) }), 'endsShotHint') : ''}`;
  }
  /** How a clip is laid in when the cuts are joined: a camera move made in the join, its own sound left out, its start cut close. */
  #joining(card: Card) {
    const { desk } = this, { view } = desk;
    if (!makesVideo(card) || view.inputs(card).some(row => row.kind === 'audio' && row.mode === 'music') || !view.outputs(card).some(row => row.mode === 'join')) return '';
    return html`<details class="fold" ?open=${this.#open.join} @toggle=${this.#fold('join')}><summary>${tr('joinOpts')}</summary><div class="row">
      ${named('joinMove', pick('joinMove', [['', tr('joinMoveNone')], ['out', tr('joinMoveOut')], ['in', tr('joinMoveIn')], ['close', tr('joinMoveClose')]], card.move || '', move => desk.set(card, { move }), { hint: tr('joinMoveHint') }))}
      ${flag(desk, card, 'mute', 'joinMute', 'joinMuteHint')}${flag(desk, card, 'tight', 'joinTight', 'joinTightHint')}</div></details>`;
  }
  #foot(card: Card) {
    const { desk } = this, { view, talk } = desk, own = view.result(card), busy = view.working(card), done = own?.status === 'done' && !busy, ins = view.inputs(card), clip = done && card.kind === 'video' && card.mode !== 'join';
    const speakers = clip ? ins.filter(row => row.kind === 'character' && row.characterId) : [], key = done ? own.fileId || (own.promptId ? own.promptId + ':' + own.index : '') : '', kept = Boolean(key && desk.board!.kept?.[key]);
    const keep = (on: boolean) => () => desk.go(desk.keepInLibrary(card, on)), look = () => desk.go(desk.openInLibrary(card)), join = card.kind === 'video' && card.mode === 'join', cast = card.kind === 'character';
    const label = cast ? card.characterId ? 'castMore' : 'castRun' : join ? desk.media(card) ? 'joinAgain' : 'joinRun' : desk.media(card) ? 'again' : 'make';
    const unready = card.kind === 'video' && card.mode === 'motion' && !(['image', 'video'] as const).every(kind => { const rows = ins.filter(row => row.kind === kind); return rows.length === 1 && desk.media(rows[0]); });
    return html`<footer>${done && own.earlier ? this.#btn('useTake', () => desk.go(desk.useTake(card.id)), { cls: '', hint: 'useTakeHint' }) : ''}
      ${clip && Number.isFinite(card.at) && ins.some(row => row.kind === 'audio' && row.mode === 'music' && desk.media(row)) ? this.#btn(own.lipsync ? 'lipsyncAgain' : 'lipsync', () => desk.go(desk.lipsync(card, question => confirm(question))), { hint: 'lipsyncHint' }) : ''}
      ${speakers.length === 1 ? this.#btn('voiceKeep', () => desk.go(talk.keepVoice(card, speakers[0])), { hint: 'voiceKeepHint', values: { name: view.titleOf(speakers[0]) } }) : ''}
      ${done && join ? kept ? this.#btn('assetOpen', look, { hint: 'assetOpenHint' }) : this.#btn('keepAsset', keep(true)) : ''}
      ${done && !join && !cast && own.promptId ? html`${this.#btn('assetOpen', look, { hint: 'assetOpenHint' })}${kept ? this.#btn('keepUndo', keep(false), { hint: 'keepUndoHint' }) : this.#btn('keepList', keep(true), { hint: 'keepListHint' })}` : ''}
      <span class="grow"></span>
      ${!busy && talk.looks().some(row => row.id === card.id) ? this.#btn('lookChooseCard', () => desk.go(talk.chooseLook(card)), { cls: 'lead', hint: 'lookChooseHint' }) : ''}
      ${card.kind === 'image' && !busy ? this.#btn('makeTakes', () => desk.go(desk.make(card, { quick: true, more: 3 })), { hint: 'makeTakesHint' }) : ''}
      ${busy ? html`<button type="button" class="btn make stop" @click=${() => desk.go(desk.boards.stopMaking(card.id))}>${ICON.stop}${tr('stop')}</button>`
        : html`<button type="button" class="btn make" ?disabled=${unready} @click=${() => desk.go(desk.make(card))}>${ICON.run}${tr(label)}${done && own.took! > 0 ? html`<small>${tr('etaMin', { n: Math.max(1, Math.round(own.took! / 60)) })}</small>` : ''}</button>`}</footer>`;
  }
  #body(card: Card) {
    const { desk } = this, own = desk.view.result(card), foot = this.#foot(card), failed = own?.status === 'failed' ? html`<p class="note bad">${own.error || tr('failed')}</p>` : '';
    if (card.kind === 'character') return characterForm(desk, card, html`${failed}${foot}`);
    const pictures = desk.view.inputs(card).filter(row => ['image', 'character'].includes(row.kind) && desk.media(row)).length, clip = makesVideo(card), join = card.mode === 'join', still = card.kind === 'image';
    const options = clip ? this.#videoOptions(card) : still ? this.#pictureOptions(card, pictures) : join ? joinOptions(desk, card) : motionOptions(desk, card), warn = clip ? videoEngine(desk, card).note : '';
    const head = html`${this.#head(card)}${join || card.mode === 'motion' ? '' : this.#materials(card)}${this.#found(card)}`;
    if (card.kind === 'audio') return html`${head}${audioForm(desk, card)}${failed}${foot}`;
    const about = clip || still ? html`${this.#intent(card)}<div class="part"><span>${tr('promptLabel')}</span>${words(desk, card, 'prompt', still ? pictures ? 'promptEdit' : 'promptImage' : 'promptVideo')}</div>` : join ? joinForm(desk, card) : motionForm(desk, card);
    const note = failed || (clip && !pictures ? html`<p class="note">${tr('videoFromWords')}</p>` : still && pictures ? html`<p class="note">${tr(pictures > 1 ? 'editNoteTwo' : 'editNote')}</p>` : '');
    return html`${head}${about}${note}${warn ? html`<p class="note ${warn === 'videoModelGone' ? 'warn' : ''}">${tr(warn)}</p>` : ''}
      ${still && !pictures && recipeOf(desk, card)?.checkpoints && !card.modelName ? html`<p class="note warn">${tr('checkpointNeeded')}</p>` : ''}
      ${this.#fix(card)}<div><div class="row opts dc-opts">${still ? '' : this.#way(card)}${options}${clip || still ? '' : this.#more(card)}</div></div>${clip || still && !pictures ? this.#loras.view(desk, card) : ''}${this.#joining(card)}${foot}`;
  }
  render() {
    const card = this.#card;
    // (The companion hears a field change before the card does.)
    const first = { handleEvent: (event: Event) => { if ((event.target as HTMLElement).dataset) this.desk.boards.recall?.change(event); }, capture: true };
    return card ? keyed(card.id, html`<div class="box" data-dc-bar @change=${first}>${this.#body(card)}</div>`) : '';
  }
}
customElements.define('awiw-canvas-making-box', CanvasMakingBox);
