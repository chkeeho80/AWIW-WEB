// One picture of a card seen close, with the ones beside it an arrow away: a face to choose (choosing makes the character, so it is
// done here, after a proper look), a character's reference views and turned faces, or a card's earlier takes.
import { getLocale } from '../../../shared/i18n.js';
import { css, html } from 'lit';
import { angleUrl, assetUrl } from '../../data/director-board.ts';
import type { Shown } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import type { Look } from './desk.ts';
import { closeBeside } from '../../parts/press-beside.ts';
import { DeskPart, deskStyles } from './part.ts';
import { CAST_MODELS, REF_VIEWS } from './rules.ts';
import { tr } from './words.ts';

type Seen = { at: string; shown?: Pick<Shown, 'kind' | 'url'> | null; name?: string; extra?: string };
const TITLE = { faces: 'castLookTitle', views: 'refLookTitle', angles: 'angleLookTitle', takes: 'takeLookTitle' };

/** What there is to look at, in the order the arrows go. */
function seenIn({ desk }: DeskPart, { what, card: id }: Look): Seen[] {
  const { view, boards } = desk, card = view.card(id), picture = (url: string) => ({ kind: 'image' as const, url });
  if (!card) return [];
  if (what === 'takes') return view.takesOf(card).map(row => ({ at: row.id, shown: desk.media(row), name: tr('takesNo', { n: view.takeNo(row) }) }));
  if (what === 'angles') { const set = boards.anglesOf(card.characterId); return [...set?.pictures || []].sort((a, b) => a.target - b.target).map(row => ({ at: row.file, shown: picture(angleUrl(card.characterId!, row.file, set!.madeAt)), name: desk.angleName(row.target) })); }
  if (what === 'faces') return (view.result(card)?.candidates || []).map(row => ({ at: row.assetId, shown: picture(assetUrl(row.assetId)), name: CAST_MODELS[row.model || ''] }));
  return REF_VIEWS.map(role => card.pictures?.find(row => row.view === role)).filter(row => row !== undefined).map(({ assetId, view: role }) => {
    const score = view.result(card)?.scores?.[role]?.filter(Number.isFinite).at(-1);
    return { at: assetId, shown: picture(assetUrl(assetId)), name: tr('view_' + role), extra: score === undefined ? '' : tr('refScore', { score: score.toFixed(2) }) };
  });
}

export class CanvasLook extends DeskPart {
  static styles = [base, deskStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-look); inset: 0; display: flex; align-items: center; justify-content: center; background: var(--canvas-shade); }
    .panel { display: flex; flex-direction: column; gap: 10px; width: min(720px, calc(100% - 48px)); max-height: calc(100% - 48px); padding: 14px; }
    header, footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    header { font-size: var(--font-size-14); }
    b { font-weight: var(--weight-bold); }
    .stage { display: flex; flex: 1; align-items: center; justify-content: center; gap: 10px; min-height: 0; }
    img, video { display: block; min-width: 0; max-width: 100%; max-height: calc(100vh - 220px); object-fit: contain; border-radius: var(--radius-12); background: var(--canvas-black); }
    .arrow { flex: none; width: 40px; height: 40px; padding: 0; border-radius: var(--radius-50pct); font-size: var(--font-size-22); }
    .about { flex: 1; min-width: 0; }
    .about .note + .note { margin-top: 2px; }
  `];
  protected get live() { return !!this.desk.look; }
  get #rows() { return seenIn(this, this.desk.look!); }
  #close() { this.desk.look = null; this.desk.paint(); }
  #step(by: number) { const rows = this.#rows, look = this.desk.look!, at = rows.findIndex(row => row.at === look.at); this.desk.look = { ...look, at: rows[(at + by + rows.length) % rows.length].at }; this.desk.paint(); }
  /** Nothing else on the board moves while it is open. */
  key(event: KeyboardEvent) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === 'Escape') this.#close(); else if (by) this.#step(by); else return;
    event.preventDefault();
  }
  /** What it holds is gone (made again, chosen, removed): it closes. */
  protected updated() { if (!this.#rows.some(row => row.at === this.desk.look?.at)) this.#close(); }
  /** When a take was made, and what was found in it. */
  #takeNotes(id: string) {
    const own = this.desk.view.result(this.desk.view.card(id)), check = own?.check, score = own?.face?.score;
    return [own?.at ? tr('takeMade', { t: new Date(own.at).toLocaleString(getLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }) : '',
      check ? (check.ok ? tr('takeCheckOk') : tr('takeCheckOff', { note: check.note || '' })) + (check.by === 'person' ? ' · ' + tr('takeByPerson') : '') : tr('takeNoCheck'),
      Number.isFinite(score) ? tr('face', { n: score!.toFixed(2) }) : ''].filter(Boolean);
  }
  #foot({ what, card, at }: Look) {
    const { desk } = this;
    if (what === 'takes') return html`<footer><div class="about">${this.#takeNotes(at).map(line => html`<p class="note">${line}</p>`)}</div><button type="button" class="btn lead" title=${tr('useTakeHint')} @click=${() => desk.go(desk.useTake(at))}>${tr('useTake')}</button></footer>`;
    if (what !== 'faces') return '';
    const choose = () => { this.#close(); desk.go(desk.boards.chooseFace(card, at)); };
    return html`<footer><p class="note">${tr('castLookNote')}</p><button type="button" class="btn lead" @click=${choose}>${tr('castChoose')}</button></footer>`;
  }
  render() {
    const { desk } = this, look = desk.look!, rows = this.#rows, at = rows.findIndex(row => row.at === look.at), row = rows[at];
    if (!row) return '';
    const { shown, name, extra } = row, title = tr(TITLE[look.what]), whose = look.what === 'faces' ? title : desk.view.titleOf(desk.view.card(look.card)!);
    const arrow = (mark: string, label: string, by: number) => rows.length > 1 ? html`<button type="button" class="btn arrow" title=${tr(label)} aria-label=${tr(label)} @click=${() => this.#step(by)}>${mark}</button>` : '';
    return html`<div class="panel" role="dialog" aria-modal="true" aria-label=${title}>
      <header><span>${whose}${name ? html` · <b>${name}</b>` : ''}${extra ? ` · ${extra}` : ''} · ${at + 1} / ${rows.length}</span><button type="button" class="btn plain" title=${tr('aiClose')} aria-label=${tr('aiClose')} @click=${() => this.#close()}>×</button></header>
      <div class="stage">${arrow('‹', 'castLookPrev', -1)}${!shown ? '' : shown.kind === 'video' ? html`<video src=${shown.url} controls autoplay loop playsinline .muted=${true}></video>` : shown.kind === 'audio' ? html`<audio src=${shown.url} controls></audio>` : html`<img src=${shown.url} alt="" draggable="false">`}${arrow('›', 'castLookNext', 1)}</div>
      ${this.#foot(look)}</div>`;
  }
  constructor() { super(); closeBeside(this, () => this.#close()); }
}
customElements.define('awiw-canvas-look', CanvasLook);
