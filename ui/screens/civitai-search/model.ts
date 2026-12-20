// An open model's words beside its big picture (the old screen's modelView/filesView/goView): name, creator and base,
// "add this creator to a feed", the versions, the pictures made with it, trigger words, the file to download (a verified
// SHA256 or it is locked), where it goes (the shared folder field, this download only), the description, the numbers, and the
// footer: Download · size (or open mine / nothing to download), See on Civitai, Close.
import { html, nothing } from 'lit';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import type { CivitaiFile, SearchVersion } from '../../data/civitai-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { describeCivitaiFile, groupCivitaiFiles } from '../../parts/civitai/files.ts';
import { tr as windowWord } from '../../parts/civitai/text.ts';
import { tr } from './text.ts';
import { bare, copiesOf, cover, ownedFile, ownedVersion, pillSize, selectedFile } from './view.ts';

type ModelView = {
  version: SearchVersion; versions: SearchVersion[]; mediaIndex: number; fileId: number; descOpen: boolean;
  busy: boolean; contextReady: boolean; domain: string;
  destination: string; sources: { name: string; path: string }[]; chooseFolder: ChooseFolder | null;
  act(action: string, value?: string | number, extra?: string): void;
};

const tool = (view: ModelView, label: unknown, action: string, value: string | number = '', options: { disabled?: boolean; title?: string; creator?: string } = {}) =>
  html`<button type="button" class="sv-tool" ?disabled=${Boolean(options.disabled)} title=${options.title ?? nothing} @click=${() => view.act(action, value, options.creator)}>${label}</button>`;
const link = (href: string, label: string) => html`<a class="sv-tool" href=${href} target="_blank" rel="noopener noreferrer">${label} ↗</a>`;

function files(view: ModelView) {
  const { version } = view, selected = selectedFile(version, view.fileId);
  if (version.metadataOnly === true) return html`<p class="sv-note">${tr('metadataOnly')}</p>`;
  const groups = groupCivitaiFiles(version.files);
  return html`${groups.length ? groups.map(group => html`<section data-file-group=${group.id}><h4>${group.label}<span>${group.files.length}</span></h4>${group.note
    ? html`<p class="group-note">${group.note}</p>` : nothing}${group.files.map(file => fileRow(view, file, selected))}</section>`)
    : html`<p class="sv-note">${tr('noFiles')}</p>`}<p class="sv-note">${tool(view, tr('checkAgain'), 'presence', '', { disabled: view.busy })}</p>`;
}
function fileRow(view: ModelView, file: CivitaiFile, selected: CivitaiFile | null) {
  const copies = copiesOf(file), hash = file.hashes?.SHA256, owned = ownedFile(file), locked = !hash && !owned, info = describeCivitaiFile(file);
  const detail = [info.title, info.details, owned ? tr('fileInLibrary') : hash ? tr('verified') : tr('noHash')].filter(Boolean).join(' · ');
  return html`<div class="sv-file${selected?.id === file.id ? ' is-on' : ''}${locked ? ' is-locked' : ''}"><label><input type="radio" name="file" value=${file.id} .checked=${selected?.id === file.id}
      ?disabled=${view.busy || locked} @change=${() => view.act('file', file.id)}><span><strong title=${file.name ?? ''}>${file.name}</strong><small>${detail}</small></span></label>
    <span class="sv-file-tools">${copies?.length ? copies.map((copy, index) => tool(view, tr('openMine') + (copies.length > 1 ? ' ' + (index + 1) : '') + ' ↗', 'owned', copy.id, { title: copy.path || '' })) : nothing}${hash
      ? tool(view, tr('copyHash'), 'copy-hash', file.id, { disabled: view.busy }) : nothing}</span></div>`;
}

function footer(view: ModelView) {
  const { version } = view, file = selectedFile(version, view.fileId), copies = copiesOf(file), owned = ownedFile(file), meta = version.metadataOnly === true;
  const canDownload = Boolean(file?.hashes?.SHA256 && view.contextReady && !meta), size = pillSize(file);
  const label = owned ? tr('openOwned') : meta || !file ? tr('noFile') : !file.hashes?.SHA256 ? tr('notYet') : `${tr('download')}${size ? ' · ' + size : ''}`;
  return html`<footer class="sv-go"><button type="button" class="sv-pill" ?disabled=${view.busy || (!owned && !canDownload)}
      @click=${() => view.act(owned ? 'owned' : 'download', owned ? copies?.[0]?.id || '' : file?.id || '')}>${label}</button>${link(civitaiVisitUrl(`https://civitai.com/models/${version.modelId}?modelVersionId=${version.id}`, view.domain), tr('onCivitai'))}${tool(view, html`${tr('close')}<kbd>Esc</kbd>`, 'back')}</footer>`;
}

export function modelView(view: ModelView) {
  const { version } = view, images = version.images || [], media = images[view.mediaIndex] || images[0];
  const creator = String(version.creator || '').trim(), by = String(media?.username || '').trim();
  const facts = ([[tr('model'), version.modelId], [tr('version'), version.id], [tr('published'), version.publishedAt?.slice(0, 10)], ['AIR', version.air], [tr('availability'), version.availability]] as [string, unknown][]).filter(item => item[1]);
  const text = String(version.description || '').trim(), mediaId = Number(media?.id);
  return html`<div class="sv-model-scroll"><h2>${version.modelName || version.name}</h2>
    <p class="sv-who">${[creator ? '@' + creator : 'Civitai', version.type, version.baseModel].filter(Boolean).join(' · ')}${ownedVersion(version) ? html` · <b>${tr('inMyLibrary')}</b>` : nothing}</p>
    ${creator ? html`<p class="sv-links">${tool(view, '+ ' + tr('addCreator'), 'creator-feed', '', { creator })}${link(civitaiVisitUrl(`https://civitai.com/user/${encodeURIComponent(creator)}`, view.domain), tr('creatorPage'))}</p>` : nothing}
    <h3>${tr('version')}</h3><div class="sv-vers">${view.versions.map(item => html`<button type="button" aria-pressed=${String(item.id === version.id)} ?disabled=${view.busy}
      @click=${() => view.act('version', item.id)}>${item.name}${item.baseModel && !bare(item.name).includes(bare(item.baseModel)) ? html`<em>${item.baseModel}</em>` : nothing}${ownedVersion(item) ? html`<small>${tr('haveIt')}</small>` : nothing}</button>`)}</div>
    ${images.length > 1 ? html`<h3>${tr('pictures')} · ${view.mediaIndex + 1} / ${images.length}</h3><div class="sv-samples">${images.map((sample, index) => html`<button type="button"
      aria-pressed=${String(view.mediaIndex === index)} aria-label=${`${tr('picture')} ${index + 1}`} @click=${() => view.act('media', index)}>${cover(sample) ? html`<img src=${cover(sample)!} alt="" loading="lazy">` : nothing}${sample.type === 'video' ? html`<i>▶</i>` : nothing}</button>`)}</div>` : nothing}
    ${by || media?.id ? html`<p class="sv-links sv-by">${by ? html`<span>${tr('pictureBy')} @${by}</span>${tool(view, '+ ' + tr('addFeed'), 'creator-feed', '', { creator: by })}` : nothing}${Number.isSafeInteger(mediaId) && mediaId > 0
      ? link(civitaiVisitUrl(`https://civitai.com/images/${mediaId}`, view.domain), tr('pictureOn')) : nothing}</p>` : nothing}
    ${version.triggerWords?.length ? html`<h3>${tr('triggers')}</h3><div class="sv-trig">${version.triggerWords.map((word, index) => html`<button type="button" @click=${() => view.act('copy-trigger', index)}>${word}</button>`)}</div>
      <p class="sv-links">${tool(view, tr('makePicture'), 'triggers')}</p>` : nothing}
    <h3>${tr('fileTo')}</h3><div class="sv-files">${files(view)}</div>
    ${version.metadataOnly ? nothing : html`<h3>${tr('whereTo')}</h3><div class="sv-dest"><awiw-folder-field .value=${view.destination} .choose=${view.chooseFolder} .shortcuts=${view.sources}
      placeholder=${windowWord('automatic')} pick-title=${windowWord('chooseFolder')} browse-label=${windowWord('browse')} clear-label=${windowWord('useDefault')}
      ?disabled=${!view.contextReady || view.busy} @awiw-input=${(event: CustomEvent<{ value: string }>) => view.act('destination', event.detail.value)}></awiw-folder-field>
      <small>${windowWord('destinationHelp')}</small>${tool(view, windowWord('folderSettings'), 'download-settings', '', { disabled: view.busy })}</div>`}
    ${text ? html`<h3>${tr('about')}</h3><p class="sv-about${view.descOpen ? ' is-open' : ''}">${text}</p>${text.length > 260 ? html`<p class="sv-links">${tool(view, view.descOpen ? tr('less') : tr('readAll'), 'desc')}</p>` : nothing}` : nothing}
    <p class="sv-facts">${facts.map(([label, value]) => html`<span>${label} <b>${value}</b></span>`)}</p></div>${footer(view)}`;
}
