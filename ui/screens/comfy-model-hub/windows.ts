// The model hub's two windows, drawn inside the hub (their looks are windowStyles): the review of what would be
// downloaded (valid for 10 minutes; nothing starts before "Start downloads") and the folders — the ComfyUI folders the hub
// looked in, or where each chosen file would be saved and why.
import { html, nothing, type TemplateResult } from 'lit';
import { getLocale } from '../../../shared/i18n.js';
import type { HubInventory, HubReview, HubReviewFile } from '../../data/comfy-types.ts';
import '../../parts/dialog/dialog.ts';
import { tr } from './text.ts';
import { bytes, safeUrl, translated, type Row } from './view.ts';

type Routing = (destination: { routingRule?: string; loaderRoot?: string; configured?: boolean } | undefined) => TemplateResult | typeof nothing;
const size = (value: unknown) => bytes(value) || tr('sizeUnchecked');
const pathOf = (item: string | { path: string }) => typeof item === 'string' ? item : item.path;

export function reviewWindow(review: HubReview, name: string, busy: boolean, close: () => void, start: () => void) {
  const allExisting = review.files.every(file => file.status === 'existing'), connect = review.files.some(file => file.configured === false);
  const toGet = review.files.filter(file => file.status !== 'existing'), have = review.files.filter(file => file.status === 'existing');
  const row = (file: HubReviewFile) => html`<article class="rv-file" data-review-file=${file.status === 'existing' ? 'existing' : 'download'}>
    <div class="rv-line"><strong>${file.filename}</strong><span class="state" data-status=${file.status === 'existing' ? 'verified' : 'download'}>${tr(file.status === 'existing' ? 'verified' : 'download')}</span><span class="rv-size">${size(file.sizeBytes)}</span></div>
    <p class="rv-to"><span>→</span><code title=${file.destination}>${file.destination}</code></p>
    <details><summary>${tr('verification')}</summary><p>${safeUrl(file.sourceUrl) ? html`<a href=${safeUrl(file.sourceUrl)} target="_blank" rel="noopener noreferrer">${file.repo || tr('officialFile')} ↗</a>` : file.repo || ''} · ${size(file.sizeBytes)}</p>
      ${file.routingRule ? html`<p class="routing">${tr('folderRule')}: ${tr(`routing-${['category', 'kind', 'hub', 'comfy', 'one-time'].includes(file.routingRule) ? file.routingRule : 'comfy'}`)}</p>` : nothing}
      <p>SHA256 <code>${file.sha256}</code></p><p>${tr('revision')} <code>${file.revision}</code></p></details></article>`;
  return html`<awiw-dialog open heading=${tr('reviewTitle')} close-label=${tr('close')} ?busy=${busy} @awiw-close=${close}>
    <div class="window"><p class="lead">${name}</p>
      <div class="total"><span>${size(review.downloadSize)}</span><strong>${tr('downloadSize')}</strong></div>
      <div class="rv-beam" aria-hidden="true">${review.files.map(file => html`<i data-have=${String(file.status === 'existing')} style=${`flex-grow:${Math.max((Number(file.sizeBytes) || 0) / 1024 ** 3, .35).toFixed(3)}`}></i>`)}</div>
      <p class="rv-note">${tr('reviewExplained')}</p>
      ${allExisting ? html`<p class="verified" role="status">${tr(connect ? 'allPresentConnect' : 'allPresent')}</p>` : nothing}
      ${(review.warnings || []).map(warning => html`<p class="warning">${warning}</p>`)}
      ${toGet.length ? html`<h3>${tr('toDownloadHeading')} <small>${toGet.length}</small></h3>${toGet.map(row)}` : nothing}
      ${have.length ? html`<h3>${tr('alreadyHere')} <small>${have.length}</small></h3>${have.map(row)}` : nothing}
      <p class="rv-note">${tr('assetRegistrationHelp')}</p>
      <div class="rv-foot"><button type="button" class="chip" ?disabled=${busy} @click=${close}>${tr('cancel')}</button>
        <button type="button" class="go" ?disabled=${busy || !review.files.some(file => file.status === 'download') && !connect} @click=${start}>${tr(allExisting && connect ? 'connectExisting' : 'startDownloads')}</button></div></div>
  </awiw-dialog>`;
}

export function infoWindow(kind: 'locations' | 'destinations', inventory: HubInventory | null, rows: readonly Row[], close: () => void, routing: Routing) {
  const folders = inventory?.folders ?? [], manual = inventory?.manualFolders ?? [], warnings = inventory?.warnings ?? [];
  const groups = [...new Set(folders.map(item => item.label || item.role || ''))];
  const content = kind === 'locations'
    ? html`<p>${tr('locationsHelp')}</p>${inventory?.configSource ? html`<p>${tr(inventory.configSource === 'running' ? 'runningPaths' : 'presetPaths')}${inventory.presetName ? ` · ${inventory.presetName}` : ''}</p>` : nothing}
      <dl>${groups.map(name => { const items = folders.filter(item => (item.label || item.role || '') === name); return html`<div><dt>${name} <small>${items.length}</small></dt><dd>${items.map(item => html`<code>${item.path}</code>`)}</dd></div>`; })}</dl>
      ${manual.length ? html`<h4>${tr('manualFolders')}</h4><p>${tr('manualFoldersHelp')}</p>${manual.map(item => html`<code>${pathOf(item)}</code>`)}` : nothing}
      ${inventory?.extraConfigFiles?.length ? html`<h4>${tr('extraConfigurations')}</h4>${inventory.extraConfigFiles.map(item => html`<code>${pathOf(item)}</code>`)}` : nothing}
      ${warnings.map(value => html`<p class="warning">${typeof value === 'string' ? value : value.message}</p>`)}
      <a class="chip" href="#comfy/launcher" @click=${close}>${tr('openLauncher')}</a>`
    : html`<p>${tr('oneTimeDestinationHelp')}</p>${rows.map(row => html`<section><h4>${translated(row.component, 'label', getLocale()) || row.component.role}</h4>
        <code>${row.destinationPath || row.destination?.path || tr('noDestination')}</code>${routing(row.destinationPath ? { routingRule: 'one-time' } : row.destination)}</section>`)}`;
  return html`<awiw-dialog open heading=${kind === 'locations' ? tr('searchedLocations') : tr('saveLocations')} close-label=${tr('close')} @awiw-close=${close}><div class="window">${content}</div></awiw-dialog>`;
}
