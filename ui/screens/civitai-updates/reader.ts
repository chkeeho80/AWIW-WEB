// Reading a post (old src/civitai-updates-view.js readerView): one 780 px column over the page with the big title, the
// cover, the saved text (the server's own HTML), the topics (pressing one shows only its news) and the next post; the
// post's headings at the left (the one being read lit); "Back to the front page" (Esc), "Fetch this post again" and
// "Open on Civitai ↗" at the bottom right.
import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import type { UpdateDetail, UpdateItem } from '../../data/civitai-types.ts';
import { dateTime, shortDate, tr } from './text.ts';
import { identity, postTopics } from './view.ts';

export type Heading = { level: string; text: string; element: HTMLElement };
type Reader = {
  host: { meta(item: UpdateItem): unknown };
  selected: string; detail: UpdateDetail | null; items: readonly UpdateItem[]; reading: boolean; detailError: string;
  fresh(item: UpdateItem | undefined): boolean; headings: readonly Heading[]; active: number; domain: string;
  onScroll(): void; onSection(index: number): void; onSelect(selected: string): void; onTopic(value: string, isTag: boolean): void;
  onClose(): void; onRefetch(): void;
};

const tool = (text: unknown, click: () => void, disabled = false) => html`<button class="un-tool" type="button" ?disabled=${disabled} @click=${click}>${text}</button>`;

function body({ host, detail, items, selected, reading, onTopic, onRefetch }: Reader) {
  const item = detail?.item, current = items.find(entry => identity(entry) === selected);
  if (!item) return html`<h2>${current?.title ?? ''}</h2><p class="un-note">${reading ? tr('bringing') : tr('notSavedText')}</p>`;
  const topics = postTopics(item);
  return html`${item.bodyCached && item.bodyUpdatedAt !== item.updatedAt ? html`<p class="un-warn">${tr('changed')} ${tool(tr('readLatest'), onRefetch, reading)}</p>` : nothing}${host.meta(item)}<h2>${item.title}</h2>${item.updatedAt !== item.publishedAt
    ? html`<p class="un-note">${tr('edited', { date: shortDate(item.updatedAt) })}</p>` : nothing}${detail!.warning ? html`<p class="un-warn" role="status">${detail!.warning} ${tr('showingSaved')}</p>` : nothing}${item.previewUrl
    ? html`<img class="un-cover" src=${item.previewUrl} alt="">` : nothing}${item.mediaHidden ? html`<p class="un-note">${tr('mediaHidden')}</p>` : nothing}<div class="un-prose">${item.bodyHtml
    ? unsafeHTML(item.bodyHtml) : html`<p>${item.body || tr('noText')}</p>`}</div>${topics.length ? html`<p class="un-tags">${topics.map(tag => tool(tag, () => onTopic(tag, item.tags.includes(tag))))}</p>` : nothing}${item.bodyTruncated
    ? html`<p class="un-note">${tr('truncated')}</p>` : nothing}${item.bodyFetchedAt ? html`<p class="un-note">${tr('textSaved', { time: dateTime(item.bodyFetchedAt) })}</p>` : nothing}`;
}

export function readerView(reader: Reader) {
  const { detail, items, selected, reading, detailError, fresh, headings, active, domain } = reader;
  const index = items.findIndex(entry => identity(entry) === selected), next = index >= 0 ? items[index + 1] : null;
  const page = detail?.item.pagePath || items[index]?.pagePath;
  // The column is drawn anew when the post, its text or its state changes, so it rises again (the old screen replaced it).
  const column = keyed(`${selected}|${reading}|${detail?.item.bodyFetchedAt ?? ''}|${detail ? 1 : 0}|${detailError}`, html`<div class="un-col">${detailError
    ? html`<p class="un-warn" role="alert">${detailError}${detail?.item ? ` ${tr('savedBelow')}` : ''}</p>` : nothing}${body(reader)}${next
    ? html`<button type="button" class="un-next" @click=${() => reader.onSelect(identity(next))}><small>${tr('next')}${fresh(next) ? ` · ${tr('nextNew')}` : ''}</small><strong>${next.title}</strong></button>` : nothing}</div>`);
  return html`<article class="un-reader" aria-label=${tr('post')}><div class="un-reader-scroll" aria-busy=${String(reading)} @scroll=${reader.onScroll}>
      <aside class="un-outline" ?hidden=${!headings.length}><h3>${tr('inThisPost')}</h3><nav aria-label=${tr('contents')}>${headings.map((heading, position) => html`<button type="button"
        data-level=${heading.level} class=${position === active ? 'is-active' : ''} aria-current=${position === active ? 'location' : nothing} @click=${() => reader.onSection(position)}>${heading.text}</button>`)}</nav></aside>
      ${column}</div>
    <div class="un-reader-tools">${tool(html`${tr('back')}<kbd>Esc</kbd>`, reader.onClose)}${tool(reading ? tr('fetching') : tr('fetchPost'), reader.onRefetch, reading)}${page
      ? html`<a class="un-tool" href=${civitaiVisitUrl(`https://civitai.com${page}`, domain)} target="_blank" rel="noopener noreferrer">${tr('openCivitai')} ↗</a>` : nothing}</div></article>`;
}
