// Two windows of plain facts. Everything that goes to Civitai, as the server will send it: each picture with its size, whether
// its prompt is shown and the data sent with it, an article's body, the files. And one picture's data as it is kept, to be read
// or changed as JSON.
import { LitElement, css, html, nothing } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { renderStudioMarkdown } from '../../../../shared/studio-markdown.js';
import type { Draft, DraftReview } from '../../../data/civitai-studio-types.ts';
import { base } from '../../../parts/base.ts';
import { controls } from '../../../parts/controls.ts';
import '../../../parts/dialog/dialog.ts';
import { tr } from '../text.ts';
import { bytes, carried, fileUrl, modelName, thumbUrl, untitled } from '../view.ts';

type Raw = { name: string; text: string; locked: boolean; write(text: string): void };

export class StudioDetails extends LitElement {
  static properties = { sent: { attribute: false }, raw: { attribute: false } };
  /** What goes to Civitai: the review and the draft it was made of. */
  declare sent: { review: DraftReview; draft: Draft } | null;
  declare raw: Raw | null;
  close: () => void = () => {};

  constructor() { super(); this.sent = null; this.raw = null; }

  static styles = [base, controls, css`
    :host { display: contents; }
    p { margin: 0 0 20px; color: var(--color-ink-muted); font-size: var(--font-size-15); }
    section { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 4px 18px; align-items: start; padding: 10px 0; }
    img { width: 74px; height: 74px; border-radius: var(--radius-6); object-fit: cover; background: var(--color-line); }
    b { display: block; font-size: var(--font-size-16); font-weight: var(--weight-medium); overflow-wrap: anywhere; }
    span { display: block; color: var(--color-ink-muted); font-size: var(--font-size-14); overflow-wrap: anywhere; }
    span.is-warn { color: var(--color-attention); }
    details { margin-top: 4px; } summary { color: var(--color-ink-subtle); font-size: var(--font-size-14); cursor: pointer; } summary:hover { color: var(--color-ink); }
    pre, textarea { box-sizing: border-box; width: 100%; margin: 8px 0 0; padding: 16px 20px; border: 0; border-radius: var(--radius-12); outline: 0; background: var(--color-line); color: var(--color-ink); font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.65; }
    pre { max-height: 260px; overflow: auto; white-space: pre-wrap; scrollbar-width: thin; }
    textarea { height: 420px; resize: vertical; }
    .body { margin: 10px 0 24px; color: var(--color-ink-muted); font-size: var(--font-size-15); line-height: 1.75; } .body img { width: auto; height: auto; max-width: 100%; }
  `];

  render() {
    const r = this.sent?.review, d = this.sent?.draft, raw = this.raw;
    // The body's pictures are this draft's own; any other shows no address.
    const picture = (id: string) => r?.images.some(image => image.galleryId === id) ? fileUrl(id) : null;
    return html`<awiw-dialog size="large" ?open=${!!(r || raw)} heading=${raw ? tr('rawData') : tr('everythingSent')} close-label=${tr('close')} @awiw-close=${() => this.close()}>
      ${raw ? html`<p>${raw.name} · ${tr('rawNote')}</p><textarea spellcheck="false" aria-label=${tr('rawData')} .value=${raw.text} ?readonly=${raw.locked} @input=${(event: Event) => raw.write((event.target as HTMLTextAreaElement).value)}></textarea>` : nothing}
      ${r && d ? html`<p>${untitled(r.title)} · ${tr('everythingNote')}</p>
        ${r.images.map(image => { const own = d.images.find(row => row.galleryId === image.galleryId), models = own && d.kind === 'images' ? carried(own) : [];
          return html`<section><img src=${thumbUrl(image.galleryId)} alt=""><div><b>${image.name}</b><span>${own?.width ? `${own.width} × ${own.height} · ` : ''}${bytes(Number(image.size) || 0)}${d.kind === 'images' ? ' · ' + tr(image.hideMeta ? 'promptHiddenRow' : 'promptShownRow') : ''}${d.kind === 'images' && image.workflowNodes ? ' · ' + (image.workflowGoes ? tr('workflowRow', { n: image.workflowNodes }) : tr('workflowNotRow')) : ''}</span>
            ${d.kind === 'images' ? html`<span class=${models.length ? '' : 'is-warn'}>${models.map(modelName).join(' · ') || tr('noModel')}</span>` : nothing}
            ${image.meta && Object.keys(image.meta).length ? html`<details><summary>${tr('dataSent')}</summary><pre>${JSON.stringify(image.meta, null, 2)}</pre></details>` : nothing}</div></section>`; })}
        ${r.attachments.map(file => html`<section><span></span><div><b>${file.name}</b><span>${bytes(file.size)}</span></div></section>`)}
        ${r.content ? html`<div class="body">${unsafeHTML(renderStudioMarkdown(r.content, { imageUrl: picture }))}</div>` : nothing}` : nothing}</awiw-dialog>`;
  }
}
customElements.define('awiw-studio-details', StudioDetails);
declare global { interface HTMLElementTagNameMap { 'awiw-studio-details': StudioDetails } }
