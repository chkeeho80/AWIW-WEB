// The Studio's first page: the posts made so far, each shown whole with everything in it, and under them the recent pictures a
// new post is gathered from by pressing them. The pictures themselves are the stage's (stage.ts); here are the words.
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import type { DraftKind, DraftRow } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';
import { counts, day, FIND_FROM, remoteUrl, standing, thereNow, untitled } from './view.ts';

type HomeState = { kind: DraftKind; rows: DraftRow[]; query: string; busy: boolean; loading: boolean; /** Posts are on the page. */ shown: number; /** There is nothing to gather from. */ bare: boolean; wallTop: number };
type HomeActions = { kind(kind: DraftKind): void; query(words: string): void; importFile(): void; library(video: boolean): void; makePictures(): void };

/** What stands under a post on the first page. */
export function caption(row: DraftRow, on: { open(): void }, just: string | null) {
  const at = standing(row), images = row.preview?.images || [], gone = images.filter(image => image.sent).length, there = at === 'sent' ? thereNow(row) : null;
  const say = at === 'stopped' ? tr('stoppedAt', { n: images.length, at: gone }) : at === 'unsure' ? tr('unsureShort') : at === 'going' ? tr('goingShort')
    : counts(images) + ' · ' + (at === 'local' ? tr('editedOn', { day: day(row.updatedAt) }) : there!.words);
  return html`<button type="button" class="sd-capname" @click=${on.open}>${untitled(row.title)}</button>
    <span data-at=${at}>${say}</span>${there?.marks ? html`<span>${there.marks}</span>` : nothing}
    ${just !== null ? html`<a class="sd-word is-lit" href=${remoteUrl(row, just)} target="_blank" rel="noopener noreferrer">${tr('publishThere')} ↗</a>` : nothing}`;
}
/** Under a post still being gathered. */
export const gathered = (images: { mediaType?: unknown }[], busy: boolean, go: () => void) =>
  html`<div class="sd-gathered"><p><b>${tr('newPost')}</b><span>${counts(images)}</span></p><button type="button" class="sd-go is-small" ?disabled=${busy} @click=${go}>${tr('goOn')}</button></div>`;

/** The top line of the first page: image posts or articles, finding one by its title, a post from a file. */
export function homeTop(s: Pick<HomeState, 'kind' | 'rows' | 'query' | 'busy'>, on: Pick<HomeActions, 'kind' | 'query' | 'importFile'>) {
  const of = (kind: DraftKind) => s.rows.filter(row => row.kind === kind).length, kinds: [DraftKind, string][] = [['images', tr('imagePosts')], ['article', tr('articles')]];
  const find = of(s.kind) > FIND_FROM || s.query;
  return html`<nav class="sd-kinds" aria-label=${tr('kindOfPost')}>${kinds.map(([kind, label]) => html`<button type="button" aria-pressed=${String(s.kind === kind)} @click=${() => on.kind(kind)}>${label}<small>${of(kind) || ''}</small></button>`)}</nav>
    <div class="sd-top">${find ? html`<input class="sd-find" type="search" .value=${live(s.query)} placeholder=${tr('findPost')} aria-label=${tr('findPost')} @input=${(event: Event) => on.query((event.target as HTMLInputElement).value)}>` : nothing}
      <button type="button" class="sd-word" ?disabled=${s.busy} @click=${on.importFile}>${tr('importPost')}</button></div>`;
}

/** The image posts' first page under it. */
export function home(s: HomeState, on: HomeActions) {
  return html`${homeTop(s, on)}
    ${s.loading ? html`<p class="sd-wait" role="status">${tr('readingPosts')}</p>`
      : !s.bare ? html`<div class="sd-gather" style="top:${(s.wallTop - 94).toFixed(0)}px"><div><h2>${tr(s.shown ? 'gatherTitle' : 'gatherFirst')}</h2><p>${tr(s.shown ? 'gatherNote' : 'gatherFirstNote')}</p></div>
          <span><button type="button" class="sd-word" @click=${() => on.library(false)}>${tr('fromLibrary')}</button><button type="button" class="sd-word" @click=${() => on.library(true)}>${tr('videoFromLibrary')}</button></span></div>` : nothing}
    ${s.query && !s.shown && !s.loading ? html`<p class="sd-wait" role="status">${tr('noTitleMatch')}</p>`
      : !s.loading && !s.shown && s.bare ? html`<div class="sd-none"><h2>${tr('nothingTitle')}</h2><p>${tr('nothingNote')}</p>
          <button type="button" class="sd-go" ?disabled=${s.busy} @click=${on.makePictures}>${tr('makePictures')}</button></div>` : nothing}`;
}
