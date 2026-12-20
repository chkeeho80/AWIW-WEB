// The back of one postcard (old src/civitai-studio-view.js:76-95 outgoing, resourcesEditor, one): the prompt, the settings,
// what Civitai receives and the raw JSON on the left; the models as stamps on the right, with the line that says whether the
// prompt is shown and the front of the card to see it large. The other postcards wait in a strip under it.
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Draft, DraftImage, DraftResource } from '../../data/civitai-studio-types.ts';
import type { DraftWork } from './save.ts';
import { tr } from './text.ts';
import { ratio, readiness, references, safePreview, saveLabel, thumbUrl } from './view.ts';

export const PARAMETERS: [string, string][] = [['sampler', 'sampler'], ['scheduler', 'scheduler'], ['steps', 'steps'], ['cfgScale', ''], ['seed', 'seed'], ['Size', 'size']];
/** The fields carry the setting's own name in every language (old TV:82 drew them untranslated); the outgoing line translates. */
const FIELD_NAMES: Record<string, string> = { sampler: 'Sampler', scheduler: 'Scheduler', steps: 'Steps', cfgScale: 'CFG', seed: 'Seed', Size: 'Size' };
const label = ([key, word]: [string, string]) => word ? tr(word) : key === 'cfgScale' ? 'CFG' : key;
const clock = (seconds: unknown) => { const s = Math.max(0, Math.round(Number(seconds) || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

type BackActions = {
  close(): void; image(id: string): void; text(name: 'positive' | 'negative', value: string): void; parameter(key: string, value: string): void; meta(text: string): void;
  resource(index: number, key: 'weight' | 'included' | 'versionId' | 'type', value: string | boolean): void; removeResource(index: number): void; addResource(): void;
  applyResources(): void; findResource(): void; toggleMeta(): void; move(id: string, by: number): void; gallery: ((id: string) => void) | null; removeImage(id: string): void; expand(id: string): void;
};
type BackView = { work: DraftWork; image: DraftImage; previews: Map<number, string | null> };

/** The stamp's picture, a blank paper square until its preview is known (old resourceThumbnail). */
const stampPicture = (url: unknown) => html`<span class="sd-thumb">${safePreview(url) ? html`<img src=${url} alt="" loading="lazy">` : nothing}</span>`;

function outgoing(image: DraftImage) {
  const check = readiness(image), meta = image.meta || {};
  const information = [image.positive ? tr('prompt') : '', image.negative ? tr('negative') : '',
    ...PARAMETERS.filter(([key]) => meta[key] !== undefined && meta[key] !== null && meta[key] !== '').map(row => label(row) + ' ' + meta[row[0]])].filter(Boolean);
  const omitted = [...image.resources.filter(row => row.included === false).map(row => row.name || '#' + row.versionId), ...(check.unresolved.length ? [check.unresolved.length + ' ' + tr('notIdentified')] : [])];
  const stamps = check.resources.map(row => (row.name || '#' + row.versionId) + (row.versionName ? ' · ' + row.versionName : '') + (row.weight !== null && row.weight !== undefined ? ' · ' + row.weight : ''));
  return html`<section class="sd-out"><h3>${tr('receives')}</h3><dl><dt>${tr('stamps')}</dt><dd>${stamps.length ? stamps.map((line, i) => html`${i ? html`<br>` : nothing}${line}`) : tr('none')}</dd>
    <dt>${tr('howMade')}</dt><dd>${image.hideMeta ? tr('hiddenOnCivitai') : information.join(' · ') || tr('nothing')}</dd>${omitted.length ? html`<dt>${tr('leftOut')}</dt><dd>${omitted.join(' · ')}</dd>` : nothing}</dl></section>`;
}

function stamp(r: DraftResource, index: number, image: DraftImage, view: BackView, on: BackActions, locked: boolean) {
  const found = references(image), name = r.name || found.find(ref => Number(ref.versionId) === Number(r.versionId))?.name || tr('modelVersion') + ' #' + (r.versionId || '—');
  const description = [r.type, r.versionName].filter(Boolean).join(' · ');
  const showWeight = r.weight !== null && r.weight !== undefined && r.weight !== '' || /^(lora|locon|dora)$/i.test(String(r.type || ''));
  const number = (key: 'weight' | 'versionId') => (event: Event) => on.resource(index, key, (event.target as HTMLInputElement).value);
  const weight = html`<input class="sd-field sd-num" type="number" step="0.05" .value=${live(r.weight === null || r.weight === undefined ? '' : String(r.weight))} aria-label=${tr('strength')} title=${tr('strength')} placeholder="—" ?disabled=${locked} @input=${number('weight')}>`;
  return html`<div class="sd-stamp" data-on=${r.included !== false} style="--i:${index}"><span class="sd-perf">${stampPicture(view.previews.get(Number(r.versionId)))}</span>
    <button type="button" class="sd-t sd-x" title=${tr('takeOff')} aria-label="${tr('takeOff')} ${name}" ?disabled=${locked} @click=${() => on.removeResource(index)}>×</button>
    <div class="sd-resname" title=${name + ' · ' + description + (r.versionId ? ' · #' + r.versionId : '')}><strong>${name}</strong><small>${description}</small></div>
    ${showWeight ? html`<label class="sd-str"><span>${tr('strength')}</span>${weight}</label>` : nothing}
    <label class="sd-sendit" title=${tr('sentToCivitai')}><input type="checkbox" .checked=${live(r.included !== false)} ?disabled=${locked} @change=${(event: Event) => on.resource(index, 'included', (event.target as HTMLInputElement).checked)}><i></i><span>${tr('sent')}</span><span>${tr('notSent')}</span></label>
    <details class="sd-ids" ?open=${!r.versionId}><summary>${tr('fixNumber')}</summary><div><label>${tr('versionNumber')}<input class="sd-field" type="number" min="1" .value=${live(r.versionId ? String(r.versionId) : '')} ?disabled=${locked} @input=${number('versionId')}></label>
      <label>${tr('kind')}<input class="sd-field" .value=${live(String(r.type || ''))} ?disabled=${locked} @input=${(event: Event) => on.resource(index, 'type', (event.target as HTMLInputElement).value)}></label>${showWeight ? nothing : html`<label>${tr('strengthOptional')}${weight}</label>`}</div></details></div>`;
}

function stamps(d: Draft, image: DraftImage, view: BackView, on: BackActions, locked: boolean) {
  const full = image.resources.length >= 20, found = references(image), ready = readiness(image), named = (row: { name?: string; air?: string; hash?: string }) => row.name || row.air || row.hash || tr('unnamed');
  return html`<section class="sd-resources"><h3>${tr('stampsHeading')} <small>${image.resources.filter(r => r.included !== false).length} / 20</small></h3>
    <div class="sd-stamps">${image.resources.map((r, index) => stamp(r, index, image, view, on, locked))}<button type="button" class="sd-spot" ?disabled=${full || locked} @click=${on.findResource}>+ ${tr('putStamp')}<br>${tr('aStamp')}</button></div>
    ${image.resources.some(r => r.included !== false) ? nothing : html`<p class="sd-warn sd-nostamp">${tr('noStampWarn')}</p>`}
    <div class="sd-words"><button type="button" class="sd-t" ?disabled=${full || locked} @click=${on.addResource}>${tr('addByNumber')}</button>${d.images.length > 1 ? html`<button type="button" class="sd-t" ?disabled=${locked} @click=${on.applyResources}>${tr('sameStamps')}</button>` : nothing}</div>
    ${ready.unresolved.length ? html`<p class="sd-warn">${tr('foundNotIdentified')} · ${ready.unresolved.map(named).join(' · ')}</p>` : found.length ? html`<p class="sd-small">${tr('foundInPicture')} · ${found.map(named).join(' · ')}</p>` : nothing}</section>`;
}

export function back(view: BackView, on: BackActions) {
  const { work, image } = view, d = work.draft!, index = d.images.indexOf(image), locked = work.locked(), meta = image.meta || {};
  const metaText = work.metadata.get(d.id + ':' + image.galleryId) ?? JSON.stringify(meta, null, 2);
  const words = (name: 'positive' | 'negative') => (event: Event) => on.text(name, (event.target as HTMLTextAreaElement).value);
  return html`<section class="sd-one" ?data-solo=${d.images.length < 2}>
    <button type="button" class="sd-t sd-back" @click=${on.close}>← ${tr('allPostcards')}</button>
    <div class="sd-backcard sd-onpaper" data-id=${image.galleryId}><div class="sd-bl">
      <div class="sd-prompts"><label class="sd-label">${tr('prompt')}<textarea class="sd-field sd-area sd-pr" rows="4" maxlength="32768" placeholder=${tr('promptPlaceholder')} .value=${live(image.positive || '')} ?disabled=${locked} @input=${words('positive')}></textarea></label>
        <label class="sd-label">${tr('negative')}<textarea class="sd-field sd-area" rows="1" maxlength="32768" placeholder=${tr('none')} .value=${live(image.negative || '')} ?disabled=${locked} @input=${words('negative')}></textarea></label></div>
      <h3>${tr('settings')}</h3><div class="sd-params">${PARAMETERS.map(row => { const value = meta[row[0]] === undefined || meta[row[0]] === null ? '' : String(meta[row[0]]);
        return html`<label>${FIELD_NAMES[row[0]]}<input class="sd-field" .value=${live(value)} title=${value} placeholder="—" ?disabled=${locked} @input=${(event: Event) => on.parameter(row[0], (event.target as HTMLInputElement).value)}></label>`; })}</div>
      ${outgoing(image)}
      <details class="sd-raw"><summary>${tr('rawJson')}</summary><textarea class="sd-field sd-area" aria-label=${tr('rawJsonLabel')} rows="8" .value=${live(metaText)} ?disabled=${locked} @input=${(event: Event) => on.meta((event.target as HTMLTextAreaElement).value)}></textarea></details></div>
    <div class="sd-br">${stamps(d, image, view, on, locked)}<div class="sd-brfoot"><p class="sd-line">${tr('to')} <b>Civitai</b><br>${tr(image.hideMeta ? 'metaHidden' : 'metaShown')}
      <button type="button" class="sd-t sd-link" ?disabled=${locked} @click=${on.toggleMeta}>${tr(image.hideMeta ? 'showThem' : 'hideThem')}</button><br><small>${tr('originalKeeps')}</small></p>
      <button type="button" class="sd-front" title=${tr('seeFront')} @click=${() => on.expand(image.galleryId)}><span>${tr('front')} · ${index + 1} / ${d.images.length}${index === 0 ? ' · ' + tr('cover') : ''}<br>${image.name}<br>${image.width} × ${image.height}${image.mediaType === 'video' ? ' · ' + clock(image.duration) + (image.audio ? ' · ' + tr('withSound') : '') : ''}</span>
        ${image.mediaType === 'video' ? html`<i class="sd-vid" aria-label=${tr('video')}><b>▶</b>${clock(image.duration)}</i>` : nothing}<img src=${thumbUrl(image.galleryId)} alt=${image.name}></button></div></div></div>
    ${d.images.length > 1 ? html`<div class="sd-film">${d.images.map((row, order) => row === image ? nothing : html`<button type="button" class="sd-card" data-id=${row.galleryId} aria-label="${order + 1} · ${row.name}" style="aspect-ratio:${ratio(row).toFixed(3)}" @click=${() => on.image(row.galleryId)}><img src=${thumbUrl(row.galleryId)} alt="" loading="lazy"></button>`)}</div>` : nothing}
    <div class="sd-words sd-imgacts"><button type="button" class="sd-t" ?disabled=${index === 0 || locked} @click=${() => on.move(image.galleryId, -1)}>${tr('moveEarlier')}</button><button type="button" class="sd-t" ?disabled=${index === d.images.length - 1 || locked} @click=${() => on.move(image.galleryId, 1)}>${tr('moveLater')}</button>
      ${on.gallery ? html`<button type="button" class="sd-t" @click=${() => on.gallery!(image.galleryId)}>${tr('openInLibrary')}</button>` : nothing}<button type="button" class="sd-t sd-danger" ?disabled=${locked} @click=${() => on.removeImage(image.galleryId)}>${tr('takeOut')}</button></div>
    <p class="sd-hint">Esc · ${tr('turnBack')}${d.images.length > 1 ? '　　' + tr('nextPostcard') : ''}</p>
    <div class="sd-tools"><span class="sd-state" role="status">${saveLabel(work)}</span></div>
  </section>`;
}
