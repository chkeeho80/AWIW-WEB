// The desk: every draft as an envelope, one kind at a time (old src/civitai-studio-view.js:31-58). An open envelope is a
// draft still only on this PC — its first three postcards or its folded letter peek out; a sent one lies address side up
// with the DRAFT stamp and its first tags. Everything an envelope shows comes with the one list request (preview).
import { html, nothing, svg } from 'lit';
import { live } from 'lit/directives/live.js';
import type { DraftKind, DraftRow } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';
import { deskMeta, FIND_FROM, plain, shownDrafts, stampDay, thumbUrl, untitled } from './view.ts';

type DeskState = {
  rows: DraftRow[]; loading: boolean; error: string; kind: DraftKind; query: string; busy: boolean;
  /** The draft whose envelope travels to or from this desk (it does not rise with the others). */
  moving: string;
};
type DeskActions = {
  kind(kind: DraftKind): void; query(words: string): void; open(id: string): void; create(): void; importFile(): void; retry(): void;
};

export const FLAP_UP = svg`<svg class="sd-flapup" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><defs><pattern id="sd-st" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="kr-stripe" width="8" height="8"/><rect class="kr-stripe-line" width="1" height="8"/></pattern></defs><path class="kr-flap" d="M0 60 L43 6 Q50 -2 57 6 L100 60 Z"/><path class="kr-edge" d="M0 60 L43 6 Q50 -2 57 6 L100 60" vector-effect="non-scaling-stroke"/></svg>`;
export const POCKET = svg`<svg class="sd-pocket" viewBox="0 0 100 66" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sd-kr" x1="0" y1="0" x2="1" y2="1"><stop class="kr-a" offset="0"/><stop class="kr-b" offset=".5"/><stop class="kr-c" offset="1"/></linearGradient></defs><path class="kr-body" d="M0 2 Q0 0 2 1 L46 25 Q50 27.5 54 25 L98 1 Q100 0 100 2 L100 63 Q100 66 97 66 L3 66 Q0 66 0 63 Z"/><path class="kr-crease" d="M1 65 L44 33 Q50 29 56 33 L99 65" vector-effect="non-scaling-stroke"/><path class="kr-rim" d="M0 2 L46 25 Q50 27.5 54 25 L100 2" vector-effect="non-scaling-stroke"/></svg>`;

/** The red DRAFT stamp with the day (old TV:38); the Korean word is shorter, so it is set larger and wider. */
export function stamp(day: string, ko: boolean) {
  return svg`<svg class="sd-mark" viewBox="0 0 100 100" aria-hidden="true"><g><circle cx="50" cy="50" r="46" stroke-width="3"/><circle cx="50" cy="50" r="38" stroke-width="1.2"/><path d="M6 37h88M6 63h88" stroke-width="1.6"/></g><text x="50" y=${ko ? 58 : 57} text-anchor="middle" font-size=${ko ? 24 : 19} font-weight="800" letter-spacing=${ko ? 3 : 1.5}>${tr('stampDraft')}</text><text x="50" y="29" text-anchor="middle" font-size="8.5" font-weight="700" letter-spacing="2">CIVITAI</text><text x="50" y="77" text-anchor="middle" font-size="7.5" letter-spacing="1">${stampDay(day)}</text></svg>`;
}

/** The address side: to whom, the title, the first tags, the stamp. */
export function envelopeFace(row: Pick<DraftRow, 'kind' | 'title' | 'updatedAt'>, tags: string[], ko: boolean) {
  return html`<span class="sd-face"><small>${tr(row.kind === 'article' ? 'toArticles' : 'toCivitai')}</small><b>${untitled(row.title)}</b><span>${tags.slice(0, 6).join('　')}</span>${stamp(row.updatedAt, ko)}</span>`;
}

/** A folded letter: its cover, title and first words, or two pen lines when it has none (old TV:42). */
export function mini(title: string, text: string, cover?: string) {
  return html`<span class="sd-mini">${cover ? html`<img src=${thumbUrl(cover)} alt="" loading="lazy">` : nothing}<b>${title}</b>${text ? html`<em>${text}</em>` : html`<i></i><i></i>`}</span>`;
}

function inside(row: DraftRow) {
  const preview = row.preview;
  if (row.kind === 'article') {
    return mini(untitled(row.title), plain(preview?.excerpt || '').slice(0, 120), preview?.cover?.galleryId);
  }
  return (preview?.images || []).slice(0, 3).map((image, order) => html`<img class="sd-pk" data-i=${order} src=${thumbUrl(image.galleryId)} alt="" loading="lazy">`);
}

function envelope(row: DraftRow, index: number, on: DeskActions, ko: boolean, moving: boolean) {
  const sent = row.state === 'submitted', meta = deskMeta(row);
  return html`<button type="button" class="sd-lot" data-id=${row.id} data-sent=${sent} ?data-moving=${moving} style="animation-delay:${Math.min(index, 10) * 50}ms" @click=${() => on.open(row.id)}>
    <span class="sd-env" data-side=${sent ? 'addr' : 'flap'}>${sent ? envelopeFace(row, row.preview?.tags || [], ko)
      : html`<span class="sd-envin"><i class="sd-lining"></i>${FLAP_UP}<span class="sd-peek">${inside(row)}</span>${POCKET}</span>`}</span>
    <strong>${untitled(row.title)}</strong><small><b data-state=${row.state}>${meta.state}</b> · ${meta.count} · ${meta.day}</small></button>`;
}

export function desk(s: DeskState, on: DeskActions, ko: boolean) {
  const shown = shownDrafts(s.rows, s.kind, s.query);
  const kinds: [DraftKind, string][] = [['images', tr('postcards')], ['article', tr('letters')]];
  const none = s.loading ? tr('readingDrafts') : s.query ? tr('noTitleMatch') : tr(s.kind === 'article' ? 'noLetters' : 'noPostcards');
  return html`<section class="sd-desk">
    <header class="sd-head"><div><small class="sd-eyebrow">${tr('studio')}</small><h1>${tr('readyToSend')}</h1><p class="sd-sub">${tr('deskSub')}</p></div>
      ${s.rows.length > FIND_FROM || s.query ? html`<input class="sd-field sd-find" type="search" .value=${live(s.query)} placeholder=${tr('findDraft')} aria-label=${tr('findDraft')}
        @input=${(event: Event) => on.query((event.target as HTMLInputElement).value)}>` : nothing}</header>
    <nav class="sd-kinds" aria-label=${tr('kindOfDraft')}>${kinds.map(([kind, label]) => html`<button type="button" class="sd-t" aria-pressed=${s.kind === kind} @click=${() => on.kind(kind)}>${label}<small>${s.rows.filter(row => row.kind === kind).length}</small></button>`)}</nav>
    <div class="sd-deskin"><div class="sd-piles">${shown.length ? shown.map((row, index) => envelope(row, index, on, ko, row.id === s.moving)) : html`<p class="sd-none">${none}</p>`}</div></div>
    <p class="sd-hint">${tr('deskHint')}</p>
    <div class="sd-tools"><button type="button" class="sd-t sd-link" ?disabled=${s.busy} @click=${on.create}>${tr(s.kind === 'article' ? 'newLetter' : 'newEnvelope')}</button><button type="button" class="sd-t" @click=${on.importFile}>${tr('importDraft')}</button></div>
  </section>`;
}
