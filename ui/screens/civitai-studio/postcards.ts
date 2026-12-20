// A post: its postcards laid out on the table, the envelope beside them with the words that go on it (old
// src/civitai-studio-view.js:60-74). The postcards take the largest size at which all of them fit (old T:112 fitTable);
// a card says when it is the cover and when its stamps (the models) are missing or need a look.
import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import type { Draft, DraftImage } from '../../data/civitai-studio-types.ts';
import { stamp } from './desk.ts';
import type { DraftWork } from './save.ts';
import { sendArea, type Light } from './send.ts';
import { tr } from './text.ts';
import { readiness, ratio, saveLabel, thumbUrl } from './view.ts';

type PostActions = {
  desk(): void; pick(video: boolean): void; image(id: string): void; field(name: 'title' | 'detail' | 'modelVersionId', value: string): void;
  addTags(text: string): void; removeTag(index: number): void; review(): void; recover(remoteId: number): void; save(): void; recoveryCopy(): void; useSaved(): void; duplicate(): void; exportFile(): void; remove(): void;
  dragStart(id: string): void; drop(id: string): void; dragEnd(): void; failed(src: string): void; loaded(src: string): void;
};
type PostView = { work: DraftWork; busy: boolean; ko: boolean; domain: string; unavailable: Set<string> };

/** A picture that may fail to load: hidden, with "Original image unavailable" in its place (old src/studio-image-fallback.js). */
function picture(src: string, view: Pick<PostView, 'unavailable'>, on: Pick<PostActions, 'failed' | 'loaded'>, extra: { cls?: string; alt?: string; i?: number; lazy?: boolean } = {}) {
  const gone = view.unavailable.has(src);
  return html`<img class=${extra.cls || nothing} data-i=${extra.i ?? nothing} src=${src} alt=${extra.alt || ''} loading=${extra.lazy === false ? 'eager' : 'lazy'} draggable="false" ?hidden=${gone}
    @error=${() => on.failed(src)} @load=${() => on.loaded(src)}>${gone ? html`<span class="sd-gone" role="status" title=${tr('imageUnavailable')}><img class="icon" src="/public/icons/image.svg" alt=""><span>${tr('imageUnavailable')}</span></span>` : nothing}`;
}

const clock = (seconds: unknown) => { const s = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const videoMark = (image: DraftImage) => image.mediaType === 'video' ? html`<i class="sd-vid" aria-label=${tr('video')}><b>▶</b>${clock(image.duration)}</i>` : nothing;
const cardNote = (image: DraftImage, index: number) => {
  const ready = readiness(image).status;
  return [index === 0 ? tr('cover') : '', ready === 'missing' ? tr('noStamp') : ready === 'attention' ? tr('stampToCheck') : ''].filter(Boolean).join(' · ');
};

/** The largest card height (110–420 px, 6 px steps) at which every card fits on the table without scrolling (old T:112). */
export function fitTable(table: HTMLElement | null) {
  const cards = table ? [...table.querySelectorAll<HTMLElement>('.sd-card[data-r]')] : [];
  if (!table || !cards.length) return;
  const width = table.clientWidth - 10, height = table.clientHeight - 10, gap = 20;
  if (!(width > 0 && height > 0)) return;
  let best = 110;
  for (let size = Math.min(420, height); size >= 110; size -= 6) {
    let x = 0, y = 0;
    for (const card of cards) { const w = Number(card.dataset.r) * size + 6; if (x && x + w > width) { x = 0; y += size + gap; } x += w + gap; }
    if (y + size <= height) { best = size; break; }
  }
  table.style.setProperty('--h', best + 'px');
}

function tagsView(d: Draft, locked: boolean, on: PostActions) {
  const max = d.kind === 'article' ? 100 : 5;
  const key = (event: KeyboardEvent) => {
    const field = event.target as HTMLInputElement;
    if (event.isComposing || !['Enter', ','].includes(event.key)) return;
    event.preventDefault(); if (locked) return;
    on.addTags(field.value); field.value = '';
  };
  return html`<div class="sd-tags"><h3>${tr('tags')} <small>${d.tags.length} / ${max}</small></h3><div class="sd-tagwords">${d.tags.map((tag, index) => html`<span>${tag}<button type="button"
    aria-label="${tr('removeTag')} ${tag}" title=${tr('remove')} ?disabled=${locked} @click=${() => on.removeTag(index)}>×</button></span>`)}${d.tags.length < max ? html`<input class="sd-field sd-tagadd"
    maxlength="60" placeholder=${tr('addTagEnter')} aria-label=${tr('addTag')} ?disabled=${locked} @keydown=${key}>` : nothing}</div></div>`;
}

/** The lights under the send button: a title, postcards, and every postcard stamped (old TV:59). */
const lights = (d: Draft): Light[] => [{ ok: !!d.title.trim(), label: tr('lightTitle') }, { ok: d.images.length > 0, label: tr('lightPostcards') + ' ' + d.images.length },
  { ok: d.images.length > 0 && d.images.every(image => readiness(image).status === 'ready'), label: tr('lightStamps') }];

/** The words under an open draft: its saving, the way to it on Civitai, saving again, duplicate, export, remove; a letter adds Undo (old TV:27). */
export function tools(view: PostView, on: Pick<PostActions, 'save' | 'recoveryCopy' | 'useSaved' | 'duplicate' | 'exportFile' | 'remove'>, undo?: () => void): TemplateResult {
  const { work, busy } = view, d = work.draft!, remoteId = Number((d.remote as { id?: unknown } | null)?.id), hasRemote = Number.isSafeInteger(remoteId) && remoteId > 0;
  return html`<div class="sd-tools"><span class="sd-state" role="status" data-save-state=${work.state}>${saveLabel(work)}</span>
    ${hasRemote ? html`<a class="sd-t" href=${civitaiVisitUrl(`https://civitai.com/${d.kind === 'article' ? 'articles' : 'posts'}/${remoteId}`, view.domain)} target="_blank" rel="noopener noreferrer">${tr('openOnCivitai')} ↗</a>` : nothing}
    ${work.saveError ? html`<button type="button" class="sd-t" ?disabled=${work.locked()} @click=${on.save}>${tr('saveAgain')}</button><button type="button" class="sd-t" @click=${on.recoveryCopy}>${tr('recoveryCopy')}</button>` : nothing}
    ${work.conflicted ? html`<button type="button" class="sd-t" @click=${on.useSaved}>${tr('useSaved')}</button>` : nothing}
    ${undo ? html`<button type="button" class="sd-t" ?disabled=${work.locked()} @click=${undo}>${tr('undo')}</button>` : nothing}
    <button type="button" class="sd-t" ?disabled=${busy} @click=${on.duplicate}>${tr('duplicate')}</button><button type="button" class="sd-t" @click=${on.exportFile}>${tr('saveAsFile')}</button>
    <button type="button" class="sd-t sd-danger" ?disabled=${busy || ['uncertain', 'partial'].includes(d.state)} @click=${on.remove}>${tr('removeDraft')}</button></div>`;
}

export function post(view: PostView, on: PostActions) {
  const { work, busy } = view, d = work.draft!, count = d.images.length, sent = d.state === 'submitted', locked = work.locked();
  const field = (name: 'title' | 'detail' | 'modelVersionId') => (event: Event) => on.field(name, (event.target as HTMLInputElement).value);
  const cards = d.images.map((image, index) => {
    const r = ratio(image).toFixed(3);
    return html`<button type="button" class="sd-card" draggable=${locked ? 'false' : 'true'} data-id=${image.galleryId} data-ready=${readiness(image).status} data-r=${r}
      aria-label="${index + 1} · ${image.name}" style="aspect-ratio:${r};--n:${index}" @click=${() => on.image(image.galleryId)}
      @dragstart=${(event: DragEvent) => { if (locked) return; on.dragStart(image.galleryId); event.dataTransfer?.setData('text/plain', 'awiw-studio-image'); }}
      @dragover=${(event: DragEvent) => event.preventDefault()} @drop=${(event: DragEvent) => { event.preventDefault(); on.drop(image.galleryId); }} @dragend=${on.dragEnd}>
      ${picture(thumbUrl(image.galleryId), view, on)}${videoMark(image)}<em>${cardNote(image, index)}</em></button>`;
  });
  return html`<section class="sd-post">
    <button type="button" class="sd-t sd-back" @click=${on.desk}>← ${tr('toDesk')}</button>
    <span class="sd-adds"><button type="button" class="sd-t sd-link sd-more" ?disabled=${count >= 20 || locked} @click=${() => on.pick(false)}>+ ${tr(count ? 'morePostcards' : 'choosePostcards')}</button><button type="button"
      class="sd-t sd-link sd-more" ?disabled=${count >= 20 || locked} @click=${() => on.pick(true)}>+ ${tr('addVideo')}</button></span>
    ${d.error ? html`<p class="sd-warn sd-posterr" role="alert">${d.error}</p>` : nothing}
    <div class="sd-table"><div class="sd-cards">${count ? cards : html`<button type="button" class="sd-card sd-blank sd-onpaper" ?disabled=${locked} @click=${() => on.pick(false)}><b>${tr('firstPostcard')}</b><span>${tr('chooseAPicture')}</span></button>`}</div></div>
    <aside class="sd-side"><div class="sd-sidein"><p class="sd-cap">${tr('envelopeFront')}</p>
      <div class="sd-env sd-onpaper" data-side="addr" data-writing><div class="sd-face"><small>${tr('toCivitai')}</small>
        <input class="sd-field sd-etitle" .value=${live(d.title)} maxlength="200" placeholder=${tr('postTitle')} aria-label=${tr('postTitle')} ?disabled=${locked} @input=${field('title')}>
        ${tagsView(d, locked, on)}
        <textarea class="sd-field sd-area sd-ewords" rows="2" maxlength="32768" placeholder=${tr('postWords')} aria-label=${tr('postWordsLabel')} .value=${live(d.detail)} ?disabled=${locked} @input=${field('detail')}></textarea>
        <label class="sd-eline"><span>${tr('linkModel')}</span><input class="sd-field" .value=${live(d.modelVersionId ? String(d.modelVersionId) : '')} inputmode="numeric" placeholder="—" ?disabled=${locked} @input=${field('modelVersionId')}></label>
        ${sent ? stamp(d.updatedAt, view.ko) : nothing}</div></div>
      ${sendArea(d, busy, lights(d), on)}</div></aside>
    <p class="sd-hint">${count ? tr('clickToTurn') : ''}${count > 1 ? '　　' + tr('dragOrder') : ''}</p>
    ${tools(view, on)}
  </section>`;
}

/** What removing a draft takes and what it leaves, said with its own postcards in view (old T:39-42). */
export function removeQuestion(d: Draft) {
  const videos = d.images.filter(image => image.mediaType === 'video').length, pictures = d.images.length - videos, name = d.title || tr('untitled');
  const holds = d.kind === 'article' ? tr('holdsLetter') : [pictures ? (pictures > 1 ? tr('pictures', { n: pictures }) : tr('picture')) : '', videos ? (videos > 1 ? tr('videos', { n: videos }) : tr('oneVideo')) : ''].filter(Boolean).join(' · ') || tr('holdsEmpty');
  const originals = tr(videos && pictures ? 'originalsBoth' : videos ? 'originalsVideos' : 'originalsPictures');
  return { title: tr('askRemove'), yes: tr('yesRemove'), danger: true, cards: d.images.slice(0, 3),
    facts: [[tr('removed'), tr('thisDraft') + ' — ' + name + ' · ' + holds], [tr('stays'), ((d.remote as { url?: unknown } | null)?.url ? tr('remoteStays') : '') + originals]] as [string, string][] };
}
