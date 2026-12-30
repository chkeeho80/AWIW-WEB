// The words beside an open post: its title and words, the models that go with its pictures, whether their prompts are shown,
// and the way to Civitai. A picture on its own has its own models, prompt and settings. A post on Civitai is read only; one
// that stopped on the way goes on from there; one whose answer never came asks for the number of the draft made there.
import { html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import { visitDomain } from '../../data/civitai-settings.ts';
import type { Draft, DraftImage, DraftResource, Published } from '../../data/civitai-studio-types.ts';
import { cover } from './covers.ts';
import type { DraftWork } from './save.ts';
import { tr } from './text.ts';
import { carried, clock, counts, hasGone, isLora, isPublic, kindOf, MODEL_LIMIT, modelName, modelsOf, POST_LIMIT, remoteId, remoteUrl, standing, thereNow, unknownModels, untitled } from './view.ts';

/** The six settings Civitai shows, by the name they have in the data sent. They carry their own name in every language. */
export const SETTINGS: [string, string][] = [['sampler', 'Sampler'], ['scheduler', 'Scheduler'], ['steps', 'Steps'], ['cfgScale', 'CFG'], ['seed', 'Seed'], ['Size', '']];

export type PostActions = {
  field(name: 'title' | 'detail' | 'modelVersionId', value: string): void; addTags(text: string): void; removeTag(index: number): void;
  save(): void; recoveryCopy(): void; useSaved(): void; duplicate(): void; exportFile(): void; remove(): void;
  add(): void; one(id: string): void; look(): void; recover(remoteId: number): void; notThere(): void;
  find(images: string[]): void; dropModel(versionId: number): void; hideAll(hide: boolean): void;
  model(index: number, key: 'weight' | 'included', value: string | boolean): void; removeModel(index: number): void; sameModels(): void; hide(): void; sending(key: 'sendJpg' | 'sendWorkflow', on: boolean): void;
  text(name: 'positive' | 'negative', value: string): void; setting(key: string, value: string): void; raw(): void;
  move(to: number): void; library(): void; takeOut(): void;
};
type PostView = { work: DraftWork; busy: boolean; domain: string; image: DraftImage | null; at: 'open' | 'one'; there?: Published };

const value = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value;
/** A switch: whether something goes to Civitai. */
const toggle = (on: boolean, label: string, disabled: boolean, act: () => void) => html`<label class="switch"><input type="checkbox" role="switch" aria-label=${label} .checked=${live(on)} ?disabled=${disabled} @change=${act}></label>`;

export function tagsField(d: Draft, locked: boolean, on: Pick<PostActions, 'addTags' | 'removeTag'>) {
  const max = d.kind === 'article' ? 100 : 5;
  const key = (event: KeyboardEvent) => {
    const field = event.target as HTMLInputElement;
    if (event.isComposing || !['Enter', ','].includes(event.key)) return;
    event.preventDefault(); if (locked) return;
    on.addTags(field.value.replace(/^\s*#/, '')); field.value = '';
  };
  return html`<div class="sd-tags">${d.tags.map((tag, index) => html`<button type="button" title=${tr('takeOff')} aria-label="${tr('removeTag')} ${tag}" ?disabled=${locked} @click=${() => on.removeTag(index)}>#${tag}</button>`)}
    ${d.tags.length < max ? html`<input maxlength="60" placeholder=${tr('addTagHint')} aria-label=${tr('addTag')} ?disabled=${locked} @keydown=${key}>` : nothing}<small>${d.tags.length} / ${max}</small></div>`;
}

/** What keeping this post needs saying: that it is saved, or what to do when it could not be. */
function saving(work: DraftWork, on: Pick<PostActions, 'save' | 'recoveryCopy' | 'useSaved'>) {
  const say = work.saving ? tr('savingNow') : work.dirty ? tr('savingSoon') : tr('savedHere');
  return work.saveError ? html`<p class="sd-trouble" role="alert">${tr('couldNotSave')} ${work.saveError}<span>
      ${work.conflicted ? html`<button type="button" class="sd-pill" @click=${on.useSaved}>${tr('useSaved')}</button>` : html`<button type="button" class="sd-pill" ?disabled=${work.locked()} @click=${on.save}>${tr('saveAgain')}</button>`}
      <button type="button" class="sd-word" @click=${on.recoveryCopy}>${tr('recoveryCopy')}</button></span></p>` : html`<span role="status">${say}</span>`;
}
/** The quiet row at the end: what is seldom needed. */
export function foot(view: Pick<PostView, 'work' | 'busy'>, on: PostActions, more: TemplateResult | typeof nothing = nothing) {
  const { work, busy } = view, d = work.draft!, at = standing(d);
  return html`${work.saveError ? saving(work, on) : nothing}<div class="sd-foot">${work.saveError || at !== 'local' && at !== 'changed' ? nothing : saving(work, on)}${more}
    <button type="button" class="sd-word" ?disabled=${busy} @click=${on.duplicate}>${tr(at === 'sent' && d.kind === 'images' ? 'duplicateNew' : 'duplicate')}</button><button type="button" class="sd-word" @click=${on.exportFile}>${tr('saveAsFile')}</button>
    ${['unsure', 'going'].includes(at) ? nothing : html`<button type="button" class="sd-word" ?disabled=${busy} @click=${on.remove}>${tr(remoteId(d) ? 'removeOnlyHere' : 'removeHere')}</button>`}</div>`;
}

/** One model: its picture, its name, what is told of it, and what can be done with it. */
const model = (row: DraftResource, told: unknown, acts: unknown = nothing, off = false) => html`<div class="sd-with ${off ? 'is-off' : ''}">${cover(row)}<div><b>${modelName(row)}</b><span>${told}</span></div><div class="sd-acts">${acts}</div></div>`;
const about = (row: DraftResource) => [kindOf(row.type), row.versionName].filter(Boolean).join(' · ');

/** The models that go with the pictures of a post, once each. */
function models(images: DraftImage[], remove?: (id: number) => void) {
  return modelsOf(images).map(({ row, n }) => model(row, [about(row), images.length < 2 ? '' : n === images.length ? tr('inAll') : tr('inSome', { n })].filter(Boolean).join(' · '),
    remove ? html`<button type="button" class="sd-off" title=${tr('takeOffAll')} aria-label="${tr('takeOffAll')} · ${modelName(row)}" @click=${() => remove(Number(row.versionId))}>×</button>` : nothing));
}

/** One way of sending on a line: its name and a switch, what it means under the pointer. */
const way = (title: string, note: string, on: boolean, locked: boolean, act: () => void) => html`<span title=${note}>${title}${toggle(on, title, locked, act)}</span>`;
const asJpg = (d: Draft, locked: boolean, on: Pick<PostActions, 'sending'>) => way(tr(d.kind === 'article' ? 'picturesJpg' : 'sendJpg'), tr(d.sendJpg !== false ? 'jpgOn' : 'jpgOff'), d.sendJpg !== false, locked, () => on.sending('sendJpg', d.sendJpg === false));
/** How the pictures go up. A post of videos only has nothing to choose; an article only ever shows its pictures, so no workflow is asked about. */
export const sending = (d: Draft, locked: boolean, on: Pick<PostActions, 'sending'>) => { const pictures = d.images.filter(image => image.mediaType !== 'video'), hidden = pictures.length && pictures.every(image => image.hideMeta), goes = d.sendWorkflow === true, article = d.kind === 'article';
  return !pictures.length && !article ? nothing : html`<div class="sd-ways">${asJpg(d, locked, on)}${article ? nothing : way(tr('sendWorkflow'), tr(!goes ? 'workflowOff' : hidden ? 'workflowHidden' : 'workflowOn'), goes, locked, () => on.sending('sendWorkflow', !goes))}</div>`; };

/** Many pictures: what they carry, together, and the way to the ones that need a look. */
function whole(view: PostView, on: PostActions) {
  const d = view.work.draft!, locked = view.work.locked(), n = d.images.length, bare = d.images.filter(image => !carried(image).length && !unknownModels(image).length), odd = d.images.filter(image => unknownModels(image).length), hidden = d.images.filter(image => image.hideMeta).length;
  return html`<h5>${tr('modelsWith')}</h5>${models(d.images, locked ? undefined : on.dropModel)}
    <div class="sd-line"><button type="button" class="sd-more" ?disabled=${locked} @click=${() => on.find(d.images.map(image => image.galleryId))}>+ ${tr('findOnCivitai')}</button></div>
    ${bare.length ? html`<div class="sd-model is-warn"><b>${tr('noModelIn', { n: bare.length })}</b><button type="button" class="sd-pill" @click=${() => on.one(bare[0].galleryId)}>${tr('see')}</button></div>` : nothing}
    ${odd.length ? html`<div class="sd-model is-warn"><b>${tr('unknownIn', { n: odd.length })}</b><button type="button" class="sd-pill" @click=${() => on.one(odd[0].galleryId)}>${tr('see')}</button></div>` : nothing}
    <div class="sd-with is-apart"><div><b>${tr('promptAndSettings')}</b><span>${!hidden ? tr('allShown') : hidden === n ? tr('allHidden') : tr('someHidden', { n: n - hidden, hidden })}</span></div><div class="sd-acts">${toggle(hidden < n, tr('showPrompts'), locked, () => on.hideAll(hidden < n))}</div></div>`;
}

/** What one picture carries. `solo`: the post holds only this one. */
function picture(view: PostView, image: DraftImage, solo: boolean, on: PostActions) {
  const d = view.work.draft!, locked = view.work.locked(), read = standing(d) !== 'local' && standing(d) !== 'changed', index = d.images.indexOf(image), unknown = unknownModels(image), rows = image.resources || [], meta = image.meta || {};
  const setting = (key: string) => meta[key] === undefined || meta[key] === null ? '' : String(meta[key]);
  return html`${solo ? html`<h5>${tr(read ? 'modelsWent' : 'goesWithPicture')}</h5>` : nothing}
    ${unknown.length ? html`<div class="sd-model is-warn"><div><b>${tr('notOnCivitai')}</b><span>${unknown.join(' · ')}</span></div>${read ? nothing : html`<button type="button" class="sd-pill" ?disabled=${locked} @click=${() => on.find([image.galleryId])}>${tr('findIt')}</button>`}</div>`
      : !rows.length ? html`<div class="sd-model is-warn"><div><b>${tr('noModelWritten')}</b><span>${read ? '' : tr('noModelNote')}</span></div></div>` : nothing}
    ${rows.map((row, i) => { const goes = row.included !== false, weighed = isLora(row) || row.weight !== null && row.weight !== undefined, name = modelName(row), strength = row.weight === null || row.weight === undefined ? '' : String(row.weight);
      return model(row, !goes ? tr('notSent') : html`${about(row)}${!weighed || read && !strength ? nothing : html` · ${tr('strength')} ${read ? strength : html`<input class="sd-weight"
          type="number" step="0.05" .value=${live(strength)} placeholder="—" aria-label="${tr('strength')} ${name}" ?disabled=${locked} @input=${(event: Event) => on.model(i, 'weight', value(event))}>`}`}`,
        read ? nothing : html`${toggle(goes, name, locked, () => on.model(i, 'included', !goes))}<button type="button" class="sd-off" title=${tr('takeOff')} aria-label="${tr('takeOff')} ${name}" ?disabled=${locked} @click=${() => on.removeModel(i)}>×</button>`, !goes); })}
    ${read ? nothing : html`<div class="sd-line"><button type="button" class="sd-more" ?disabled=${locked || rows.length >= MODEL_LIMIT} @click=${() => on.find([image.galleryId])}>+ ${tr('findOnCivitai')}</button>
      ${solo || !rows.length ? nothing : html`<button type="button" class="sd-word" ?disabled=${locked} @click=${on.sameModels}>${tr('sameModels')}</button>`}</div>`}
    <div class="sd-with is-apart"><div><b>${tr('promptAndSettings')}</b><span>${image.hideMeta ? tr('hiddenNote') : tr('allShown')}</span></div><div class="sd-acts">${read ? nothing : toggle(!image.hideMeta, tr('showPrompts'), locked, on.hide)}</div></div>
    ${read ? html`<div class="sd-made ${image.hideMeta ? 'is-dim' : ''}">${image.positive ? html`<p class="sd-prompt" ?data-solo=${solo}>${image.positive}</p>` : nothing}${image.negative ? html`<p class="sd-negative"><span>${tr('negative')}</span>${image.negative}</p>` : nothing}
      <div class="sd-settings">${SETTINGS.filter(([key]) => setting(key)).map(([key, label]) => html`<span>${label || tr('size')} <b>${setting(key)}</b></span>`)}</div></div>` : html`<div class="sd-made ${image.hideMeta ? 'is-dim' : ''}"><textarea class="sd-prompt" ?data-solo=${solo} maxlength="32768" aria-label=${tr('prompt')} placeholder=${tr('promptHint')} .value=${live(image.positive || '')} ?disabled=${locked} @input=${(event: Event) => on.text('positive', value(event))}></textarea>
      <label class="sd-negative"><span>${tr('negative')}</span><input maxlength="32768" placeholder=${tr('none')} .value=${live(image.negative || '')} ?disabled=${locked} @input=${(event: Event) => on.text('negative', value(event))}></label>
      <div class="sd-settings">${SETTINGS.map(([key, label]) => { const now = setting(key); return html`<label>${label || tr('size')}<input .value=${live(now)} title=${now} placeholder="—" style="width:${Math.min(22, Math.max(3, now.length + 1))}ch" ?disabled=${locked} @input=${(event: Event) => on.setting(key, value(event))}></label>`; })}</div></div>`}
    ${solo ? nothing : html`<div class="sd-foot">${read ? nothing : html`<button type="button" class="sd-word" ?disabled=${locked || !index} @click=${() => on.move(index - 1)}>${tr('earlier')}</button><button type="button" class="sd-word" ?disabled=${locked || index === d.images.length - 1} @click=${() => on.move(index + 1)}>${tr('later')}</button>
      <button type="button" class="sd-word" ?disabled=${locked || !index} @click=${() => on.move(0)}>${tr('asCover')}</button>`}${ofPicture(on, read, locked)}</div>`}`;
}
const ofPicture = (on: PostActions, read: boolean, locked: boolean) => html`<button type="button" class="sd-word" @click=${on.library}>${tr('seeInLibrary')}</button><button type="button" class="sd-word" @click=${on.raw}>${tr('rawData')}</button>
  ${read ? nothing : html`<button type="button" class="sd-word" ?disabled=${locked} @click=${on.takeOut}>${tr('takeOut')}</button>`}`;

/** The answer of a send never came: the number of the draft made there tells whether it arrived. */
export const numberForm = (busy: boolean, on: Pick<PostActions, 'recover' | 'notThere'>, there: 'posts' | 'articles') => html`<form class="sd-number" @submit=${(event: Event) => { event.preventDefault(); on.recover(Number(new FormData(event.target as HTMLFormElement).get('number'))); }}>
  <label>${tr('numberThere')}<input name="number" type="number" min="1" required placeholder=${tr('numberHint')}></label><button class="sd-go is-small" ?disabled=${busy}>${tr('check')}</button></form>
  <div class="sd-line"><a class="sd-word" href=${civitaiVisitUrl('https://civitai.com/' + there, visitDomain.get())} target="_blank" rel="noopener noreferrer">${tr('lookThere')} ↗</a><button type="button" class="sd-word" ?disabled=${busy} @click=${on.notThere}>${tr('notThere')}</button></div>`;

/** The words beside an open post. */
export function beside(view: PostView, on: PostActions) {
  const { work, busy, image, domain } = view, d = work.draft!, n = d.images.length, at = standing(d), locked = work.locked();
  if (view.at === 'one' && image && n > 1) {
    const index = d.images.indexOf(image);
    return html`<div class="sd-nth"><b>${index + 1}<i> / ${n}</i></b><span>${[index ? '' : tr('cover'), image.mediaType === 'video' ? tr('video') + ' ' + clock(image.duration) + (image.audio ? ' · ' + tr('withSound') : '') : '', image.width ? `${image.width} × ${image.height}` : ''].filter(Boolean).join(' · ')}</span></div>${picture(view, image, false, on)}`;
  }
  const head = html`<h2>${untitled(d.title)}</h2>`, words = d.detail ? html`<p class="sd-said">${d.detail}</p>` : nothing, tags = d.tags.length ? html`<div class="sd-tags">${d.tags.map(tag => html`<span>#${tag}</span>`)}</div>` : nothing;
  const problem = d.error ? html`<p class="sd-reason">${d.error}</p>` : nothing, with_ = modelsOf(d.images).length ? html`<h5>${tr(at === 'sent' ? 'modelsWent' : 'modelsWith')}</h5>${models(d.images)}` : nothing;
  const now = { ...thereNow({ updatedAt: d.updatedAt, there: view.there }), open: isPublic(view.there), gone: view.there?.gone };
  if (at === 'sent') return html`${head}<p class="sd-say">${[counts(d.images), now.words, now.marks].filter(Boolean).join(' · ')}<br>${tr(now.open ? 'publicNote' : now.gone ? 'goneNote' : 'sentNote')}</p>${words}${tags}${n === 1 ? picture(view, d.images[0], true, on) : with_}
    <div class="sd-bar">${remoteId(d) ? html`<a class="sd-go" href=${remoteUrl(d, domain)} target="_blank" rel="noopener noreferrer">${tr('openOnCivitai')} ↗</a>` : nothing}</div>${foot(view, on)}`;
  if (at === 'unsure') return html`${head}<p class="sd-say">${tr('unsureNote')}</p>${problem}
    ${numberForm(busy, on, 'posts')}${foot(view, on)}`;
  if (at === 'stopped') { const gone = d.images.filter(hasGone).length;
    return html`${head}<p class="sd-say">${gone < n ? html`<b class="is-bad">${tr('stoppedNote', { n, at: gone })}</b> ${tr('stoppedRest', { n: n - gone })}` : html`<b class="is-bad">${tr('stoppedAfter')}</b>`} ${tr('stoppedLocked')}</p>${problem}${with_}
      <div class="sd-bar"><button type="button" class="sd-go" ?disabled=${busy} @click=${on.look}>${tr('goOnSending')}</button></div>${foot(view, on)}`; }
  if (at === 'going') return html`${head}<p class="sd-say" role="status">${d.state === 'creating' ? tr('makingDraft') : tr('goingNote', { n, at: d.images.filter(hasGone).length })}</p>${with_}`;
  return html`<input class="sd-title-field" maxlength="200" placeholder=${tr('titleHint')} aria-label=${tr('postTitle')} .value=${live(d.title)} ?disabled=${locked} @input=${(event: Event) => on.field('title', value(event))}>
    <textarea class="sd-words-field" maxlength="32768" placeholder=${tr('wordsHint')} aria-label=${tr('postWords')} .value=${live(d.detail)} ?disabled=${locked} @input=${(event: Event) => on.field('detail', value(event))}></textarea>
    ${tagsField(d, locked, on)}
    <input class="sd-linked" inputmode="numeric" placeholder="+ ${tr('linkModel')}" title=${tr('linkModel')} aria-label=${tr('linkModel')} .value=${live(d.modelVersionId ? String(d.modelVersionId) : '')} ?disabled=${locked} @input=${(event: Event) => on.field('modelVersionId', value(event).replace(/\D/g, ''))}>
    ${problem}${!n ? html`<p class="sd-say">${tr('emptyPost')}</p>` : n === 1 ? picture(view, d.images[0], true, on) : whole(view, on)}${sending(d, locked, on)}
    <div class="sd-bar"><button type="button" class="sd-go" ?disabled=${busy || !n} @click=${on.look}>${n > 1 ? tr('sendMany', { n }) : tr('send')}</button><small>${tr('asDraft')}</small></div>
    ${foot(view, on, n === 1 ? ofPicture(on, false, locked) : nothing)}`;
}

/** Under the pictures of an open post: adding more, and what can be done with them. */
export function under(d: Draft, locked: boolean, on: PostActions) {
  const n = d.images.length, at = standing(d);
  if (at !== 'local') return n > 1 && at !== 'unsure' && at !== 'going' ? html`<span>${tr('pressToSee')}</span>` : nothing;
  return html`<button type="button" class="sd-word" ?disabled=${locked || n >= POST_LIMIT} @click=${on.add}>+ ${tr('addMore')}</button><span>${n} / ${POST_LIMIT}</span>${n > 1 ? html`<span>${tr('dragAndPress')}</span>` : nothing}`;
}
