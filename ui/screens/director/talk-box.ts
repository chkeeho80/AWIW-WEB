// The AI, asked right where it is needed: a small box at the picked cards or at an empty spot, with what was asked there and what
// came of it. Which AI, which model and how deeply it thinks are chosen in it.
import { css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { aiName } from '../../data/director-ai.ts';
import { assetUrl } from '../../data/director-board.ts';
import type { Ask, Size } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { askStyles, doingOf, etaOf, leaveOf, restOf } from './asking.ts';
import { ICON } from './icons.ts';
import { deskStyles, Floating, panelStyles } from './part.ts';
import type { Point } from './surface.ts';
import { isBusy, PRESETS, TALK_WIDTH } from './talk.ts';
import { tr } from './words.ts';
import './since.ts';

const DEPTHS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], STATES = ['done', 'failed', 'earlier', 'queued', 'running'];
const MARKS: Record<string, string> = { done: '✓', failed: '✕', earlier: '↧' };
const OPS = ['add', 'group', 'set', 'remove', 'wire', 'unwire', 'take', 'aside', 'line'];

class CanvasTalkBox extends Floating {
  static styles = [base, deskStyles, panelStyles, askStyles, css`
    :host { z-index: var(--layer-canvas-top); display: flex; flex-direction: column; gap: 10px; width: ${TALK_WIDTH}px; max-width: calc(100% - 24px); max-height: calc(100% - 82px); padding: 12px; border-color: var(--canvas-accent-soft); }
    header { display: flex; align-items: center; gap: 8px; min-height: 24px; }
    header svg { width: 16px; height: 16px; color: var(--canvas-accent); }
    header b { flex: 1; font-weight: var(--weight-bold); }
    header .btn { width: 24px; height: 24px; color: var(--canvas-soft); }
    .thread { display: flex; flex-direction: column; gap: 14px; min-height: 0; max-height: 320px; padding-right: 2px; overflow-y: auto; scrollbar-width: thin; user-select: text; }
    .turn { display: flex; flex-direction: column; gap: 6px; }
    .mine { align-self: flex-end; max-width: 88%; padding: 7px 11px; border-radius: var(--radius-canvas-bubble); background: var(--canvas-accent-soft); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
    .say { line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
    .bad { color: var(--canvas-bad); }
    .soft { color: var(--canvas-soft); font-size: var(--font-size-12); }
    .wait { display: flex; align-items: center; gap: 8px; color: var(--canvas-soft); font-size: var(--font-size-12); }
    .wait .btn, .by { margin-left: auto; }
    .by { color: var(--canvas-soft); font-size: var(--font-size-11); opacity: .8; }
    .found { color: var(--canvas-soft); font-size: var(--font-size-12); }
    .found p { margin-bottom: 3px; }
    .found ul { padding-left: 16px; color: var(--canvas-ink); list-style: disc; }
    .found .off { color: var(--canvas-warn-ink); }
    .record { padding: 6px 8px; border-radius: var(--radius-8); background: color-mix(in srgb, var(--canvas-ink) 8%, transparent); }
    .record ul { padding: 0; list-style: none; }
    .offer { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 6px; }
    .offer button { position: relative; aspect-ratio: 4 / 3; padding: 0; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-black); cursor: pointer; }
    .offer button:hover, .offer button:focus-visible { border-color: var(--canvas-accent); outline: none; }
    .offer img { width: 100%; height: 100%; object-fit: cover; }
    .offer em { position: absolute; left: 6px; bottom: 6px; padding: 3px 8px; border-radius: var(--radius-8); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-11); font-style: normal; }
    .heard { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 100%; padding: 6px; background: var(--canvas-card); color: var(--canvas-soft); font-size: var(--font-size-11); }
    .heard svg { width: 22px; height: 22px; }
    .form { display: flex; flex-direction: column; gap: 8px; }
    .form textarea { width: 100%; min-height: 56px; max-height: 160px; padding: 8px 10px; resize: none; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); background: transparent; font-size: var(--font-size-14); line-height: 1.55; field-sizing: content; }
    .form .row { flex-wrap: nowrap; }
    .form .select { max-width: 112px; height: 28px; padding: 0 6px; font-size: var(--font-size-12); }
    .form .ways .select { max-width: 150px; }
    .select option { background: var(--canvas-panel); }
  `];
  #opened: unknown = null;
  #seen = '';

  protected willUpdate() { this.hidden = !this.desk.board || !this.desk.talk.box; }
  protected updated() {
    super.updated();
    const { box } = this.desk.talk, thread = this.renderRoot.querySelector('.thread'), seen = JSON.stringify(this.desk.talk.turns().map(row => [row.id, row.status, row.say]));
    if (thread && seen !== this.#seen) thread.scrollTop = thread.scrollHeight;
    this.#seen = seen;
    if (box && box !== this.#opened) this.#field?.focus({ preventScroll: true });
    this.#opened = box;
  }
  protected spot(size: Size): Point | null {
    const { talk, surface } = this.desk, { box } = talk;
    if (!box) return null;
    // Where it does not hide what it brings: with the cards it is about, or left of the spot it was asked at.
    const cards = [...surface.boxes(box.cardIds).values()];
    if (cards.length) return surface.dock(cards, size);
    const [x, y] = box.at ? surface.toScreen(...box.at) : [surface.width / 2 + size[0] / 2 + 24, surface.free / 3];
    return surface.keepInside(x - size[0] - 24, y, size);
  }
  get #field() { return this.renderRoot.querySelector<HTMLTextAreaElement>('.form textarea'); }
  #close = () => { this.desk.talk.close(); this.desk.paint(); };
  #send = () => this.desk.go(this.desk.talk.send());
  #keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); this.#close(); }
    else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); this.#send(); }
  };

  /** What the app itself wrote down of a request: each card as it stands now, and what was not taken. */
  #record({ record }: Ask) {
    const { view } = this.desk;
    if (!record?.cards?.length && !record?.notDone?.length) return '';
    return html`<div class="found record"><p>${tr('recordLabel')}</p><ul>${(record.cards || []).map(row => {
      const card = view.card(row.id), now = card && view.result(card), state = now ? now.earlier ? 'earlier' : now.status : row.state, off = now?.check?.ok === false ? now.check.note || row.off : row.off;
      return html`<li class=${off || state === 'failed' ? 'off' : ''}>${off && state === 'done' ? '⚠' : MARKS[state] || '…'} ${row.title} · ${tr('recordState_' + (STATES.includes(state) ? state : 'none'))}${off ? ` — ${off}` : ''}${row.againFor?.length ? ` — ${tr('recordAgain', { from: row.againFor.join(', ') })}` : ''}</li>`;
    })}${(record.notDone || []).map(miss => html`<li class="off">⚠ ${tr('recordNotDone', { title: miss.title, keys: miss.keys.join(', ') })}</li>`)}</ul></div>`;
  }
  /** What it found when it looked: the plan it corrected before laying it out, and each card it was shown. */
  #found({ fixed = [], checks = [] }: Ask) {
    const off = checks.filter(row => !row.ok);
    return html`${fixed.length ? html`<div class="found"><p>${tr('aiFixed')}</p><ul>${fixed.map(row => html`<li>${row}</li>`)}</ul></div>` : ''}
      ${checks.length ? html`<div class="found"><p>${tr('aiChecked', { count: checks.length, off: off.length })}</p><ul>${off.map(row => html`<li class="off">${row.title || '—'}${row.note ? ' — ' + row.note : ''}</li>`)}</ul></div>` : ''}`;
  }
  #ended(item: Ask) {
    const { desk } = this, { talk } = desk, fresh = talk.freshOf(item).length, say = (text?: string, cls = 'say') => text ? html`<p class=${cls}>${text}</p>` : '';
    const why = (item.why || []).slice(0, 6).map(row => tr('aiWhy_' + (row.code || 'unknown'), { op: OPS.includes(row.op || '') ? tr('aiWhyOp_' + row.op) : row.op || '', what: row.what ? `'${row.what}'` : '' }).trim()).join(' · ');
    const by = [aiName(item.provider), item.model, item.took ? tr('aiTook', { seconds: item.took }) : ''].filter(Boolean).join(' · '), again = () => { talk.box!.text = item.text; desk.paint(); this.#field?.focus(); };
    const act = (label: string, does: () => void, values?: object) => html`<button type="button" class="btn small" @click=${does}>${tr(label, { ...values })}</button>`;
    return html`${this.#record(item)}${this.#found(item)}${item.status === 'stopped' ? say(tr('aiStopped'), 'soft') : say(item.error || (item.status === 'failed' ? tr('aiFailed') : ''), 'say bad')}
      ${item.skipped ? say([tr('aiSkipped', { count: item.skipped }), why].filter(Boolean).join(' '), 'soft') : ''}
      ${item.looked ? say(tr(item.found ? 'aiLooked' : 'aiLookedNone', { count: item.found, words: (item.searched || []).map(word => `“${word}”`).join(', ') }), 'soft') : ''}
      ${item.offer?.length ? html`<div class="offer">${item.offer.map(row => html`<button type="button" title=${row.name || ''} @click=${() => desk.go(talk.use(row.assetId))}>${row.kind === 'audio' ? html`<span class="heard">${ICON.audio}<span class="cut">${row.name || tr('audio')}</span></span>` : html`<img src=${assetUrl(row.assetId, 'thumbnail')} alt=${row.name || ''} loading="lazy">`}<em>${tr('aiUse')}</em></button>`)}</div>` : ''}
      <div class="row">${fresh ? act('aiShow', () => talk.showFresh(item), { count: fresh }) : ''}${item.changed?.some(row => desk.view.card(row.id)) ? act('aiRestore', () => talk.restore(item)) : ''}${item.status === 'done' ? '' : act('aiAgain', again)}<span class="by">${by}</span></div>`;
  }
  #turn(item: Ask) {
    const { desk } = this, busy = isBusy(item), rest = busy || item.status === 'waiting' ? null : desk.talk.paused();
    return html`<div class="turn"><p class="mine">${item.text}</p>${item.say ? html`<p class="say">${item.say}</p>` : ''}
      ${busy ? html`${this.#found(item)}${etaOf(item)}<div class="wait"><span class="spin"></span><span>${doingOf(item)} · <awiw-canvas-since .from=${item.at}></awiw-canvas-since></span><button type="button" class="btn small" @click=${() => desk.go(desk.boards.answerAsk(item.id, false))}>${tr('aiStop')}</button></div>`
        : item.status === 'waiting' ? leaveOf(desk, item) : this.#ended(item)}
      ${rest?.item.id === item.id ? restOf(desk, rest) : ''}</div>`;
  }
  #choose(what: 'provider' | 'model' | 'depth', label: string, rows: [string, string][], now?: string) {
    const { desk } = this;
    return html`<select class="select" aria-label=${tr(label)} title=${tr(label)} .value=${live(now || '')} @change=${(event: Event) => { desk.ai.choose(what, (event.target as HTMLSelectElement).value); desk.paint(); }}>${rows.map(([id, name]) => html`<option value=${id} ?selected=${id === now}>${name}</option>`)}</select>`;
  }
  #form() {
    const { ai, talk } = this.desk, box = talk.box!, way = PRESETS[box.preset], { providers, provider, model, depth } = ai;
    const option = (key: 'seconds' | 'ratio', label: string, rows: [number | string, string][]) => html`<select class="select" aria-label=${tr(label)} @change=${(event: Event) => { const { value } = event.target as HTMLSelectElement; Object.assign(box.options, { [key]: key === 'seconds' ? Number(value) : value }); }}>${rows.map(([value, name]) => html`<option value=${value} ?selected=${value === box.options[key]}>${tr(name)}</option>`)}</select>`;
    return html`<div class="form">${way ? html`<p class="note">${tr(way.note)}</p><div class="row ways">${option('seconds', 'length', way.lengths)}${option('ratio', 'ratio', [['16:9', 'filmWide'], ['9:16', 'filmTall'], ['1:1', 'filmSquare']])}</div>` : ''}
      <textarea rows=${way ? 4 : 2} maxlength="4000" placeholder=${box.group ? tr('reviseAsk', { name: this.desk.groupName(box.group) }) : tr(way ? way.ask : box.cardIds.length ? 'aiAskCard' : 'aiAskNew')} .value=${live(box.text)}
        @input=${(event: Event) => { box.text = (event.target as HTMLTextAreaElement).value; }} @keydown=${this.#keys}></textarea>
      ${!providers ? html`<p class="note">${tr('aiLooking')}</p>` : !provider || !model ? html`<p class="note bad">${tr('aiNone')}</p>` : html`<div class="row">
        ${this.#choose('provider', 'aiWhich', providers.map(row => [row.id, aiName(row.id) + (row.id === 'claude' ? ' · ' + tr('aiRecommended') : '')]), provider.id)}
        ${this.#choose('model', 'aiModel', provider.models.map(row => [row.id, row.name]), model.id)}
        ${depth ? this.#choose('depth', 'aiDepth', model.reasoningEfforts.map(row => [row.id, tr('aiDepthOption', { depth: DEPTHS.includes(row.id) ? tr('depth_' + row.id) : row.name })]), depth.id) : ''}
        <span class="grow"></span><button type="button" class="btn lead" @click=${this.#send}>${tr('aiSend')}</button></div>`}</div>`;
  }
  render() {
    const { desk } = this, { box } = desk.talk;
    if (!desk.board || !box) return '';
    const cards = desk.view.cards(box.cardIds), name = cards.length ? desk.view.titleOf(cards[0]) : '', turns = desk.talk.turns();
    return html`<header>${ICON.ai}<b class="cut">${box.preset ? tr(PRESETS[box.preset].name) : !cards.length ? tr('aiWhomNone') : cards.length === 1 ? name : tr('aiWhomMany', { name, count: cards.length - 1 })}</b>
        <button type="button" class="btn plain square" title=${tr('aiClose')} aria-label=${tr('aiClose')} @click=${this.#close}>${ICON.close}</button></header>
      ${turns.length ? html`<div class="thread">${repeat(turns, item => item.id, item => this.#turn(item))}</div>` : ''}${this.#form()}`;
  }
}
customElements.define('awiw-canvas-talk-box', CanvasTalkBox);
