// Looking a draft over and sending it (T11·T12, old src/civitai-studio.js:237-260 and src/civitai-studio-view.js:61,106-112):
// the send area under an open draft's envelope (the button that gathers the postcards or folds the letter, its lights, and
// the recovery field when a send stopped without knowing Civitai's answer), and the page that shows what goes into the
// envelope. Sending drops the postcards (or the folded letter) into the open envelope one after another (90 ms apart,
// turned ±2°), closes the flap, and when Civitai has the draft turns the envelope over and stamps it (old T:241-253).
import { css, html, nothing, svg } from 'lit';
import type { Draft, DraftReview } from '../../data/civitai-studio-types.ts';
import { zoomOf } from '../../parts/side-menu.ts';
import { envelopeFace, FLAP_UP, mini, POCKET } from './desk.ts';
import { tr } from './text.ts';
import { articleStats, bytes, plain, ratio, readiness, thumbUrl, untitled } from './view.ts';

/** One light under the send button: what it checks and whether it is done. */
export type Light = { ok: boolean; label: string };
export type SendActions = { review(): void; recover(remoteId: number): void };
type ReviewActions = { close(): void; send(): void; detail(): void };
/** The steps of sending, marked on the screen (old data-send): in (dropping in), seal (flap closed, waiting), turn, mark (stamped). */
export type SendPhase = '' | 'in' | 'seal' | 'turn' | 'mark';

/** How long each step lasts (old T:246-252): dropping in takes 90 ms a card and 650 ms more, sealing at least 800 ms. */
export const SEND_TIMES = { card: 90, drop: 650, seal: 800, turn: 700, mark: 1400 };

const FLAP_DOWN = svg`<svg class="sd-flapdown" viewBox="0 0 100 62" preserveAspectRatio="none" aria-hidden="true"><path class="kr-down" d="M0 0 L100 0 L57 55 Q50 63 43 55 Z"/><path class="kr-down-edge" d="M0 0 L43 55 Q50 63 57 55 L100 0" vector-effect="non-scaling-stroke"/></svg>`;

/** The send area of an open draft (old TV:61): an unknown send asks for the number of the draft Civitai already made. */
export function sendArea(d: Draft, busy: boolean, lights: Light[], on: SendActions) {
  const article = d.kind === 'article', sentPost = d.state === 'submitted' && !article;
  const recover = (event: Event) => {
    const field = (event.target as HTMLElement).closest('.sd-send')?.querySelector<HTMLInputElement>('input[type=number]');
    on.recover(Number(field?.value));
  };
  const label = busy ? tr('working') : d.state === 'partial' ? tr('resumeReview') : d.remote && article ? tr('lookChanged') : article ? tr('foldLetter') : tr('gatherReview');
  return html`<div class="sd-send">${d.state === 'uncertain'
    ? html`<label class="sd-label">${tr('recoverNumber')}<input class="sd-field" type="number" min="1"></label><button type="button" class="sd-pill" ?disabled=${busy} @click=${recover}>${tr('recover')}</button>`
    : html`<button type="button" class="sd-pill" ?disabled=${busy || sentPost} @click=${on.review}>${label}</button>`}
    <div class="sd-lights">${lights.map(row => html`<span data-ok=${row.ok}><i></i>${row.label}</span>`)}</div>
    <p class="sd-small">${sentPost ? tr('sentNote') : tr('beforeClose')}</p></div>`;
}

/** The line of facts over the open envelope (old TV:110). */
function facts(r: DraftReview, d: Draft) {
  const size = [...r.images, ...r.attachments].reduce((total, row) => total + (Number(row.size) || 0), 0), tags = r.tags.join(', ') || tr('noneLower');
  if (d.kind === 'article') {
    const stats = articleStats(r.content || '');
    return html`<b>${untitled(r.title)}</b> · ${tr('category')} ${d.category ? d.category.name : html`<span class="sd-warn">${tr('noneLower')}</span>`} · ${tr('rating')} ${d.rating || '—'} · ${tr('tags')} ${tags}<br>
      ${stats.characters.toLocaleString()}${tr('characters')} · ${tr('headings')} ${stats.headings} · ${tr('picturesWord')} ${r.images.length} · ${tr('filesWord')} ${r.attachments.length} · ${bytes(size)}`;
  }
  const bare = d.images.filter(image => readiness(image).status !== 'ready').length, hidden = r.images.filter(row => row.hideMeta).length;
  return html`<b>${untitled(r.title)}</b> · ${r.images.length} ${tr(r.images.length === 1 ? 'postcard' : 'postcardsCount')} · ${bytes(size)} · ${tr('tags')} ${tags}<br>
    ${tr('backGoes')}${bare ? html` · <span class="sd-warn">${bare} ${tr('withoutStamp')}</span>` : nothing}${hidden ? ` · ${hidden} ${tr('promptHidden')}` : ''}`;
}

/** What goes into the envelope: the postcards in a row over the open envelope (or the folded letter), the address side under it (old TV:107-112). */
export function reviewView(r: DraftReview, d: Draft, busy: boolean, ko: boolean, on: ReviewActions) {
  const cards = d.kind === 'article' ? [] : r.images.map(row => ({ row, image: d.images.find(image => image.galleryId === row.galleryId) }));
  const sum = cards.reduce((total, card) => total + (card.image ? ratio(card.image) : .75), 0) || 1;
  const cover = d.images.find(image => image.galleryId === d.coverId);
  return html`<section class="sd-rv"><header class="sd-rvhead"><small class="sd-eyebrow">${tr('beforeSending')}</small><h1>${tr('intoEnvelope')}</h1>
      <p class="sd-rvfacts">${facts(r, d)}<br><small>${tr('unpublishedNote')}</small> <button type="button" class="sd-t sd-link" @click=${on.detail}>${tr('seeAllSent')}</button></p></header>
    <div class="sd-env sd-rvenv" data-side="flap"><span class="sd-envin"><i class="sd-lining"></i>${FLAP_UP}
      <div class="sd-rvrow" style="--sum:${sum.toFixed(3)};--gaps:${Math.max(0, cards.length - 1)}">${d.kind === 'article' ? mini(untitled(r.title), plain(r.content || '').slice(0, 200), cover?.galleryId)
        : cards.map((card, index) => { const shape = (card.image ? ratio(card.image) : .75).toFixed(3); return html`<span class="sd-card" data-id=${card.row.galleryId} style="aspect-ratio:${shape};--n:${index}">
          <img src=${thumbUrl(card.row.galleryId)} alt=${card.row.name}><em>${index + 1}${index === 0 ? ' · ' + tr('cover') : ''}</em></span>`; })}</div>
      ${POCKET}${FLAP_DOWN}</span>${envelopeFace({ kind: d.kind, title: r.title, updatedAt: '' }, r.tags, ko)}</div>
    <div class="sd-rvacts"><button type="button" class="sd-t" @click=${on.close}>${tr('notYet')}</button><button type="button" class="sd-pill" ?disabled=${busy} @click=${on.send}>${tr('closeAndSend')}</button></div>
    <p class="sd-rvwait" role="status">${tr('takingToCivitai')}</p></section>`;
}

/** Sends every postcard (or the folded letter) toward the middle of the open envelope, shrunk to fit and turned ±2°, one
 *  90 ms after another (old flyIn, T:135). Returns how many went, for the time the drop takes. */
export function flyIn(root: ParentNode) {
  const envelope = root.querySelector<HTMLElement>('.sd-rvenv'), items = [...root.querySelectorAll<HTMLElement>('.sd-rvrow > *')];
  if (!envelope) return items.length;
  const e = envelope.getBoundingClientRect(), zoom = zoomOf(envelope);
  items.forEach((item, index) => {
    const c = item.getBoundingClientRect();
    if (!c.height) return;
    const scale = Math.min(1, e.height * .72 / c.height, e.width * .8 / c.width);
    item.style.transitionDelay = index * SEND_TIMES.card + 'ms';
    item.style.transform = `translate(${(e.left + e.width / 2 - (c.left + c.width / 2)) / zoom}px,${(e.top + e.height * .52 - (c.top + c.height / 2)) / zoom}px) scale(${scale}) rotate(${index % 2 ? 2 : -2}deg)`;
  });
  return items.length;
}

/** The look-over page and the steps of sending (old src/studio-civitai-publishing.css:115,346-374). */
export const sendStyles = css`
  .sd-flapdown { position: absolute; left: 0; top: 0; z-index: var(--layer-envelope-3); width: 100%; height: 62%; overflow: visible; transform-origin: 50% 0; transform: scaleY(0);
    transition: transform .3s ease-in; filter: drop-shadow(var(--shadow-flap)); pointer-events: none; }
  .kr-down { fill: var(--color-kraft-flap); }
  .kr-down-edge { fill: none; stroke: var(--color-kraft-flap-edge); stroke-width: 1; opacity: .6; }
  .sd-rvhead { position: absolute; left: var(--pad); right: var(--pad); top: 22px; text-align: center; }
  .sd-rvhead h1 { margin-left: auto; margin-right: auto; font-size: var(--font-size-review-title); }
  .sd-rvfacts { margin-top: 10px; font-size: var(--font-size-14); line-height: 1.7; color: var(--color-ink-muted); }
  .sd-rvfacts b { color: var(--color-ink); }
  .sd-rvfacts small { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .sd-rvfacts .sd-t { margin-left: 10px; min-height: 0; font-size: var(--font-size-13); }
  .sd-rvenv { position: absolute; left: 50%; top: 57cqh; height: 27cqh; transform: translateX(-50%); }
  .sd-rvrow { position: absolute; left: 50%; bottom: calc(100% + 14.5cqh); z-index: var(--layer-envelope-1); display: flex; justify-content: center; align-items: flex-end; gap: 14px;
    width: calc(100cqw - 2 * var(--pad)); transform: translateX(-50%); pointer-events: none; }
  .sd-rvrow .sd-card { height: min(19cqh, calc((100cqw - 2 * var(--pad) - var(--gaps) * 14px) / var(--sum) - 6px)); rotate: 0deg; cursor: default; transition: transform .7s var(--ease), opacity .25s; }
  .sd-rvrow .sd-mini { width: min(520px, 60cqw); aspect-ratio: 100 / 40; rotate: -1.5deg; transition: transform .7s var(--ease), opacity .25s; }
  .sd-rvrow .sd-mini b { font-size: var(--font-size-18); margin-top: 5%; }
  .sd-rvrow .sd-mini img + b { margin-top: 13%; }
  .sd-rvrow .sd-mini em { font-size: var(--font-size-12); }
  .sd-rvenv .sd-face { transform: scaleX(0); transition: transform .3s ease-in; }
  .sd-rvenv .sd-mark { opacity: 0; transform: rotate(-13deg) scale(1.9); transition: transform .32s cubic-bezier(.3, 1.7, .5, 1), opacity .15s; }
  .sd-rvacts { position: absolute; left: 0; right: 0; top: calc(84cqh + 30px); display: flex; justify-content: center; align-items: center; gap: 30px; transition: opacity .3s; }
  .sd-rvacts .sd-pill { width: auto; margin: 0; padding: 8px 30px; }
  .sd-rvwait { position: absolute; left: 0; right: 0; top: calc(84cqh + 42px); text-align: center; font-size: var(--font-size-14); color: var(--color-ink-muted); opacity: 0; transition: opacity .4s .6s; pointer-events: none; }
  .sd[data-send] .sd-rvacts { opacity: 0; pointer-events: none; }
  .sd[data-send] .sd-rvfacts .sd-t { visibility: hidden; }
  .sd[data-send=seal] .sd-rvwait { opacity: 1; }
  .sd:is([data-send=seal], [data-send=turn], [data-send=mark]) .sd-rvrow > * { opacity: 0; }
  .sd:is([data-send=seal], [data-send=turn], [data-send=mark]) .sd-flapup { transform: scaleY(0); transition: transform .3s ease-in; }
  .sd:is([data-send=seal], [data-send=turn], [data-send=mark]) .sd-flapdown { transform: scaleY(1); transition: transform .34s ease-out .3s; }
  .sd:is([data-send=turn], [data-send=mark]) .sd-rvenv .sd-envin { transform: scaleX(0); transition: transform .3s ease-in; }
  .sd:is([data-send=turn], [data-send=mark]) .sd-rvenv .sd-face { transform: scaleX(1); transition: transform .3s ease-out .3s; }
  .sd[data-send=mark] .sd-rvenv .sd-mark { opacity: .88; transform: rotate(-13deg) scale(1); }
`;
