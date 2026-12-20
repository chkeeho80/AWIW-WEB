// "About this picture" (old K:100-122,124-128,233-237,264-272,332-369): the picture steps aside and its maker, size and
// date, the words that made it (4 lines, then all of it), "Make a picture with these words", the negative words and the
// generation settings folded, why it matched a feed, and the models it was made with — each found in the library (Open
// model), on Civitai (a new Search for it) or not identified. A featured picture's details are read first when the server
// has not filled them in yet; the used models are matched once per picture (100 kept, only when all came back).
import { html, nothing } from 'lit';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import { imageResources } from '../../data/civitai-curate.ts';
import type { CurateImage, CurateReference, CurateRelation } from '../../data/civitai-types.ts';
import { isAbort } from '../../data/live.ts';
import { relationRows, resourceIdentity, searchWordsFor, splitMeta } from './rules.ts';
import { tr } from './text.ts';
import { thumbnailUrl } from './view.ts';

/** What "About this picture" needs from the screen. */
type AboutHost = {
  mode: string; domain: string;
  featuredImage(image: CurateImage, signal: AbortSignal): Promise<void>;
  changed(): void;
  act(action: 'creator-feed' | 'close' | 'copy' | 'prompt' | 'local-model' | 'search', value?: string): void;
};
const kept = new Map<number, { references: CurateReference[]; items: CurateRelation[] }>();
const previewNotice = (status: unknown) => status === 'filtered' ? tr('hiddenByRatings') : status === 'unrated' ? tr('unratedPreview') : '';
const tool = (label: string, act: () => void, disabled = false) => html`<button type="button" class="cg-tool" ?disabled=${disabled} @click=${act}>${label}</button>`;

export class About {
  image: CurateImage | null = null;
  busy = false; error = ''; promptOpen = false;
  relations: CurateRelation[] = []; relationBusy = false; relationError = '';
  private epoch = 0; private request: AbortController | null = null;
  private host: AboutHost;
  constructor(host: AboutHost) { this.host = host; }

  /** Opens for this picture: a featured picture without its details reads them, then the used models (old K:264-271). */
  show(image: CurateImage) {
    this.promptOpen = false; this.image = image; this.busy = false; this.error = '';
    this.relations = kept.get(image.id)?.items || []; this.relationBusy = false; this.relationError = '';
    this.host.changed();
    if (this.host.mode === 'featured' && image.enrichmentStatus !== 'complete') void this.details(image); else void this.loadRelations();
  }
  close() { this.epoch++; this.request?.abort(); this.request = null; this.image = null; }
  /** Leaving or new ratings: the matched models belong to the old ratings (old K:708). */
  static forget() { kept.clear(); }
  private signal() { this.request?.abort(); this.request = new AbortController(); return this.request.signal; }

  async details(image: CurateImage) {
    const token = ++this.epoch;
    this.busy = true; this.error = ''; this.host.changed();
    try { await this.host.featuredImage(image, this.signal()); }
    catch (error) { if (token !== this.epoch || isAbort(error)) return; this.error = (error as Error).message; }
    finally { if (token === this.epoch && this.image?.id === image.id) { this.busy = false; this.host.changed(); if (!this.error) void this.loadRelations(); } }
  }
  async loadRelations(force = false) {
    const image = this.image; if (!image) return;
    const token = ++this.epoch, saved = kept.get(image.id);
    if (saved && !force) { image.resources = saved.references; this.relations = saved.items; this.relationBusy = false; this.host.changed(); return; }
    this.relationBusy = true; this.relationError = ''; this.host.changed();
    try {
      const data = await imageResources({ imageId: image.id, references: (image.resources as unknown[]) || [], remote: true }, this.signal());
      if (token !== this.epoch || this.image?.id !== image.id) return;
      image.resources = data.references || image.resources || []; this.relations = data.items || [];
      this.relationError = data.warnings?.length ? (data.items?.some(item => item.attribution) ? tr('modelsSomeLinked') : tr('modelsSomeFailed')) : '';
      if (!this.relationError) { while (kept.size >= 100) kept.delete(kept.keys().next().value!); kept.set(image.id, { references: image.resources as CurateReference[], items: this.relations }); }
    } catch (error) { if (token === this.epoch && !isAbort(error)) this.relationError = (error as Error).message; }
    finally { if (token === this.epoch) { this.relationBusy = false; this.host.changed(); } }
  }
  /** "Stop" on the feed query stops this reading too; it starts again (old K:780). */
  resume() { if (this.image && this.relationBusy) void this.loadRelations(); }
  /** What a used model's "Find on Civitai" searches. */
  searchWords(index: number) { return searchWordsFor((this.image?.resources as CurateReference[] | undefined)?.[index], this.relations[index]); }

  private models() {
    const image = this.image!, resources = (image.resources as CurateReference[] | undefined) || [], act = this.host.act;
    const cards = relationRows(resources, this.relations).map(({ resource, index }) => {
      const match = this.relations[index], remote = match?.remote, attribution = match?.attribution, owned = match?.candidates?.find(item => ['exact', 'resource'].includes(item.confidence));
      const preview = owned?.previewSource === 'local' && owned.previewUrl || thumbnailUrl(remote?.previewUrl);
      const versionName = remote?.version || attribution?.versionName || resource.versionName, linked = attribution?.source === 'civitai-image-resources';
      const name = remote?.name || attribution?.name || owned?.name || resource.name || (resource.versionId ? tr('modelVersion', { id: resource.versionId }) : tr('model'));
      const modelId = attribution?.modelId || resource.modelId, versionId = attribution?.versionId || resource.versionId;
      const page = Number.isSafeInteger(modelId) && modelId! > 0 ? civitaiVisitUrl(`https://civitai.com/models/${modelId}${Number.isSafeInteger(versionId) && versionId! > 0 ? '?modelVersionId=' + versionId : ''}`, this.host.domain) : '';
      if (!remote && !owned && !linked && !modelId && !versionId) return this.relationBusy ? nothing : html`<article class="curate-unverified-reference"><strong>${tr('notIdentified')}</strong><small>${resource.name || resource.hash || ''}</small>
        <p>${tr('notIdentifiedText')}</p>${resource.name || resource.algorithm ? html`<button type="button" class="cg-link" @click=${() => act('search', String(index))}>${tr('searchCivitai')}</button>` : nothing}</article>`;
      const findable = remote?.versionId || resourceIdentity(resource);
      return html`<article class="curate-related-card">${preview ? html`<img src=${preview} alt="" loading="lazy" decoding="async">` : html`<span class="curate-resource-placeholder" aria-hidden="true">${previewNotice(remote?.previewStatus) || remote?.type || attribution?.type || resource.type || 'MODEL'}</span>`}<div>
        <strong title=${name}>${name}</strong>${versionName ? html`<small title=${versionName}>${versionName}</small>` : nothing}
        <span class="curate-presence ${owned ? 'owned' : ''}">${owned ? tr('inAssets') : linked ? tr('linkedOnCivitai') : remote ? tr('notInAssets') : tr('fromImage')}</span>
        ${linked && !remote && match?.error ? html`<small class="muted">${tr('pageDetailsMissing')}</small>` : nothing}
        ${owned ? html`<button type="button" class="cg-link" @click=${() => act('local-model', owned.id)}>${tr('openModel')}</button>`
          : linked && !remote && page ? html`<a class="cg-link" href=${page} target="_blank" rel="noopener noreferrer">${tr('onCivitai')} ↗</a>`
          : findable ? html`<button type="button" class="cg-link" @click=${() => act('search', String(index))}>${remote?.metadataOnly === true ? tr('modelDetails') : tr('detailsDownload')}</button>`
          : html`<small class="muted">${tr('noCivitaiId')}</small>`}</div></article>`;
    });
    return html`<h3>${tr('modelsUsed')}</h3>${this.relationBusy ? html`<p class="cg-note" role="status">${tr('checkingModels')}</p>` : nothing}
      ${this.relationError ? html`<p class="cg-warn">${this.relationError}</p><button type="button" class="cg-link" @click=${() => void this.loadRelations(true)}>${tr('retry')}</button>` : nothing}
      <div class="curate-related-grid">${cards}</div>${!resources.length && !this.relationBusy && !this.busy ? html`<p class="cg-note">${tr('noIdentities')}</p>` : nothing}`;
  }
  private meta() {
    const { simple, extra } = splitMeta(this.image!.meta as Record<string, unknown>);
    return html`<dl class="curate-facts">${simple.length ? simple.map(([key, value]) => html`<div><dt>${key}</dt><dd>${String(value ?? '')}</dd></div>`) : html`<p class="cg-facts-none">${tr('notRecorded')}</p>`}</dl>
      ${extra.length ? html`<details class="curate-extra-metadata"><summary>${tr('workflow')}</summary>${extra.map(([key, value]) => html`<h4>${key}</h4><pre>${typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}</pre>`)}</details>` : nothing}`;
  }

  render() {
    const image = this.image; if (!image) return nothing;
    const act = this.host.act, user = String(image.username || ''), facts = [(image.width || 0) > 0 && (image.height || 0) > 0 ? `${image.width} × ${image.height}` : '', String(image.createdAt || '').slice(0, 10)].filter(Boolean).join(' · ');
    const promptText = image.prompt ? String(image.prompt) : '', prompt = promptText || (image.metadataStatus === 'unknown' ? tr('notChecked') : tr('noPrompt'));
    const reasons = this.host.mode === 'feed' && Array.isArray(image.reasons) ? image.reasons as { label: string }[] : [];
    return html`<aside class="cg-about" aria-label=${tr('about')}>
      <h2><a href=${civitaiVisitUrl(`https://civitai.com/user/${encodeURIComponent(user)}`, this.host.domain)} target="_blank" rel="noopener noreferrer" title=${tr('creatorPage')}>${user || 'Civitai'}</a></h2>
      <p class="cg-sub">${facts}</p>
      <div class="cg-about-links">${tool(tr('addCreator'), () => act('creator-feed'), !user)}<a class="cg-tool" href=${civitaiVisitUrl(`https://civitai.com/images/${encodeURIComponent(image.id)}`, this.host.domain)} target="_blank" rel="noopener noreferrer">${tr('onCivitai')} ↗</a>${tool(tr('close'), () => act('close'))}</div>
      ${this.busy ? html`<p class="cg-note" role="status">${tr('loadingDetails')}</p>` : nothing}
      ${this.error ? html`<p class="cg-warn" role="alert">${this.error} ${tool(tr('retryDetails'), () => { if (this.host.mode === 'featured') void this.details(image); })}</p>` : nothing}
      <h3>${tr('words')}</h3><p class="curate-prompt ${this.promptOpen ? '' : 'is-short'}">${prompt}</p>
      ${image.promptTruncated && this.promptOpen ? html`<p class="cg-note">${tr('truncated')}</p>` : nothing}
      ${promptText ? html`<div class="cg-about-links">${promptText.length > 220 ? tool(this.promptOpen ? tr('showLess') : tr('readAll'), () => { this.promptOpen = !this.promptOpen; this.host.changed(); }) : nothing}${tool(tr('copyWords'), () => act('copy'))}${tool(tr('makePicture'), () => act('prompt'))}</div>` : nothing}
      ${image.negativePrompt ? html`<details><summary>${tr('negative')}</summary><p class="curate-prompt">${String(image.negativePrompt)}</p></details>` : nothing}
      <details><summary>${tr('settings')}</summary>${this.meta()}</details>
      ${reasons.length ? html`<h3>${tr('whyMatched')}</h3><p class="cg-note">${reasons.map(reason => reason.label).join(' · ')}</p>` : nothing}
      <section class="cg-models">${this.models()}</section></aside>`;
  }
}
