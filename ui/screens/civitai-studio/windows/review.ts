// What is sent, all of it (CW8, old TV:119 reviewDialog): the title, the counts, every picture with its size, whether its prompt
// is shown and the data sent with it, the article's body, the files. Opened from "See everything that is sent" while looking a
// draft over; "Back to the envelope" or Esc closes it. Nothing is asked of the server: it shows the review the screen holds.
import { LitElement, css, html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { renderStudioMarkdown } from '../../../../shared/studio-markdown.js';
import type { DraftReview } from '../../../data/civitai-studio-types.ts';
import { tr } from '../text.ts';
import { bytes, thumbUrl, untitled } from '../view.ts';
import { studioSheet } from './sheet.ts';

export class StudioReviewWindow extends LitElement {
  static properties = { review: { attribute: false } };
  declare review: DraftReview | null;
  /** Closes the window (the screen keeps the review). */
  close: () => void = () => {};

  constructor() { super(); this.review = null; }

  static styles = [...studioSheet, css`
    dl { display: flex; flex-wrap: wrap; gap: 10px 48px; margin: 0 0 22px; }
    dt { font-size: var(--font-size-12); color: var(--color-ink-muted); }
    dd { margin: 2px 0 0; font-size: var(--font-size-16); overflow-wrap: anywhere; }
    section { display: flex; gap: 18px; align-items: flex-start; margin: 0 0 16px; }
    section img { flex: none; width: 96px; height: 128px; object-fit: cover; border-radius: var(--radius-4); background: var(--color-postcard-blank); }
    section > div { min-width: 0; flex: 1; }
    strong { display: block; font-size: var(--font-size-16); font-weight: var(--weight-medium); overflow-wrap: anywhere; }
    small { display: block; margin: 2px 0 4px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    summary { margin: 0 0 14px; font-size: var(--font-size-studio-text); line-height: 1.65; color: var(--color-ink-muted); cursor: pointer; }
    pre { max-height: 260px; margin: 0 0 12px; padding: 12px 16px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--color-ink) 7%, transparent);
      font-family: var(--font-family-mono); font-size: var(--font-size-12); line-height: 1.6; white-space: pre-wrap; overflow: auto; scrollbar-width: thin; }
    .body { padding: 4px 0 14px; font-size: var(--font-size-studio-text); line-height: 1.7; color: color-mix(in srgb, var(--color-ink) 80%, transparent); }
    .body img { max-width: 100%; border-radius: var(--radius-8); }
    footer { justify-content: flex-end; }
  `];

  protected updated() { const sheet = this.renderRoot.querySelector('dialog'); if (sheet && !sheet.open) sheet.showModal(); }

  render() {
    const r = this.review;
    if (!r) return nothing;
    // The body's pictures are this draft's own (old previewHtml: a picture not in the draft shows no address).
    const picture = (id: string) => r.images.some(image => image.galleryId === id) ? `/api/gallery/images/${encodeURIComponent(id)}/file` : null;
    return html`<dialog class="sv-sheet" aria-label=${tr('goesToCivitai')} @cancel=${(event: Event) => { event.preventDefault(); this.close(); }}><div class="in">
      <h2>${tr('goesToCivitai')}</h2><p>${tr('goesToCivitaiNote')}</p>
      <dl><div><dt>${tr('titleWord')}</dt><dd>${untitled(r.title)}</dd></div><div><dt>${tr('picturesWord')}</dt><dd>${r.images.length}</dd></div>
        <div><dt>${tr('attachedFiles')}</dt><dd>${r.attachments.length}</dd></div><div><dt>${tr('tags')}</dt><dd>${r.tags.join(', ') || '—'}</dd></div></dl>
      ${r.images.map(image => html`<section><img src=${thumbUrl(image.galleryId)} alt=""><div><strong>${image.name}</strong>
        <small>${bytes(Number(image.size) || 0)} · ${tr(image.hideMeta ? 'promptHiddenRow' : 'promptShownRow')}</small>
        <details><summary>${tr('dataSent')}</summary><pre>${JSON.stringify(image.meta, null, 2)}</pre></details></div></section>`)}
      ${r.content ? html`<details><summary>${tr('sentBody')}</summary><div class="body">${unsafeHTML(renderStudioMarkdown(r.content, { imageUrl: picture }))}</div></details>` : nothing}
      ${r.attachments.map(file => html`<p>${file.name} · ${bytes(file.size)}</p>`)}
      <footer><button type="button" class="primary" @click=${() => this.close()}>${tr('backToEnvelope')}</button></footer>
    </div></dialog>`;
  }
}
customElements.define('awiw-studio-review', StudioReviewWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-studio-review': StudioReviewWindow } }
