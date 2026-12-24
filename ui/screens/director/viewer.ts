// A made picture or video on the whole screen with nothing over it, and what is known of it beside it. The arrows go through
// what is next to it: the made ones of the group it stands in.
import { css, html } from 'lit';
import { base } from '../../parts/base.ts';
import { besidePicture, closeBeside } from '../../parts/press-beside.ts';
import { ICON } from './icons.ts';
import { DeskPart, deskStyles } from './part.ts';
import { tr } from './words.ts';

/** What an AI saw is kept up to this long; a longer one was cut. */
const SEES_LIMIT = 690;

export class CanvasViewer extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-large); inset: 0; display: flex; background: var(--canvas-shade-deep); }
    .stage { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .stage > img, video { display: block; width: 100%; height: 100%; object-fit: contain; }
    .round { position: absolute; top: 50%; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; transform: translateY(-50%); border: 1px solid var(--canvas-glass-line); border-radius: var(--radius-50pct); background: var(--canvas-shade); color: var(--canvas-white); cursor: pointer; }
    .round:hover { background: var(--canvas-glass-lit); }
    .round svg, .shut svg { width: 18px; height: 18px; stroke-width: 1.8; }
    .previous { left: 16px; } .next { right: 16px; }
    aside { display: flex; flex-direction: column; flex: none; gap: 12px; width: 320px; padding: 16px 18px; border-left: 1px solid var(--canvas-line); background: var(--canvas-panel); overflow-y: auto; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--canvas-soft); font-size: var(--font-size-12); }
    .shut { width: 32px; height: 32px; padding: 0; background: transparent; }
    h3 { font-size: var(--font-size-16); line-height: 1.35; overflow-wrap: anywhere; }
    h4 { margin-bottom: 4px; color: var(--canvas-soft); font-size: var(--font-size-12); font-weight: var(--weight-bold); }
    section p { line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
    footer { display: flex; flex-direction: column; gap: 8px; margin-top: auto; padding-top: 8px; }
    .note.ok { color: var(--canvas-ink); }
    @media (max-width: 760px) { :host { flex-direction: column; } aside { width: 100%; max-height: 40%; border-left: 0; border-top: 1px solid var(--canvas-line); } }
  `];
  constructor() { super(); closeBeside(this, () => this.#show(''), event => { const at = event.composedPath()[0]; return at instanceof HTMLImageElement ? besidePicture(event, at) : at instanceof Element && at.matches('.stage'); }); }
  protected get live() { return !!this.desk.view.card(this.desk.large); }
  get #card() { return this.desk.view.card(this.desk.large)!; }
  get #near() { return this.desk.view.neighbours(this.#card, card => !!this.desk.media(card)); }
  protected firstUpdated() { this.renderRoot.querySelector<HTMLElement>('.shut')!.focus({ preventScroll: true }); }
  #show(id: string) { this.desk.large = id; this.desk.paint(); }
  #step(by: number) { const { rows } = this.#near, at = rows.indexOf(this.#card); if (rows.length > 1) this.#show(rows[(at + by + rows.length) % rows.length].id); }
  key(event: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === 'Escape') this.#show(''); else if (by) this.#step(by); else return;
    event.preventDefault();
  }
  render() {
    const { desk } = this, { view, talk } = desk, card = this.#card, shown = desk.media(card)!, { group, rows } = this.#near, check = view.result(card)?.check, name = view.titleOf(card), used = view.cutsStarted(card), several = rows.length > 1;
    const waits = group && view.currentStep()?.group?.id === group.id && talk.paused()?.kind === 'approve', sees = check?.sees?.trim() || '', stage = group ? desk.groupName(group) : '';
    const part = (label: string, text = '') => text ? html`<section><h4>${tr(label)}</h4><p>${text}</p></section>` : '';
    const arrow = (side: 'previous' | 'next', label: string, by: number) => html`<button type="button" class="round ${side}" title=${tr(label)} aria-label=${tr(label)} @click=${() => this.#step(by)}>${ICON[side]}</button>`;
    return html`<div class="stage">
        ${shown.kind === 'video' ? html`<video src=${shown.url} controls autoplay playsinline></video>` : html`<img src=${shown.url} alt=${name} draggable="false">`}
        ${several ? html`${arrow('previous', 'viewPrev', -1)}${arrow('next', 'viewNext', 1)}` : ''}</div>
      <aside role="dialog" aria-modal="true" aria-label=${name}>
        <header><span class="cut">${[several ? tr('viewCount', { n: rows.indexOf(card) + 1, of: rows.length }) : '', stage].filter(Boolean).join(' · ')}</span>
          <button type="button" class="btn shut" title=${tr('viewClose')} aria-label=${tr('viewClose')} @click=${() => this.#show('')}>${ICON.close}</button></header>
        <h3>${name}</h3>
        ${part(view.pendingIn(card) ? 'usedInPending' : 'usedInLabel', used.map(cut => 'C' + cut).join(' · '))}${part('intentLabel', card.intent)}
        ${part('seesLabel', sees.length >= SEES_LIMIT && !/[.!?。]$/.test(sees) ? sees + '…' : sees)}${part(check?.ok === false ? 'viewIssue' : 'viewChecked', check?.note)}
        <footer>${talk.looks().includes(card) ? html`<button type="button" class="btn lead" @click=${() => desk.go(talk.chooseLook(card))}>${tr('lookChooseCard')}</button><p class="note">${tr('lookChooseHint')}</p>`
          : waits ? html`<button type="button" class="btn lead" @click=${() => desk.go(talk.approve(group))}>${tr('viewApprove', { name: stage })}</button><p class="note">${tr('viewApproveHint')}</p>`
          : group?.approved && !group.approved.changed ? html`<p class="note ok">${tr('viewApproved', { name: stage })}</p>` : ''}
          <p class="note">${tr('viewKeys')}</p></footer></aside>`;
  }
}
customElements.define('awiw-canvas-viewer', CanvasViewer);
