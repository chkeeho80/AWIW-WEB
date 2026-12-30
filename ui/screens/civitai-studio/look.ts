// Before it goes: what stays on this PC on the left, what goes to Civitai on the right, the pictures (or an article's cover)
// between them, exactly as the server says it would send them. While it goes the pictures light up one by one as Civitai takes them.
import { html, nothing } from 'lit';
import type { Draft, DraftReview } from '../../data/civitai-studio-types.ts';
import { tr } from './text.ts';
import { cover } from './covers.ts';
import { articleStats, bytes, carried, counts, modelName, modelsOf, plain, unknownModels, untitled } from './view.ts';

type LookActions = { back(): void; send(): void; all(): void };
/** The sending, as far as the server has told: how many of the files are there. */
export type Going = { at: number; of: number; making: boolean };

const item = (title: unknown, note?: unknown) => html`<div class="sd-item"><b>${title}</b>${note ? html`<span>${note}</span>` : nothing}</div>`;
const lines = (rows: string[]) => rows.map((row, i) => html`${i ? html`<br>` : nothing}${row}`);

export function look(d: Draft, r: DraftReview, busy: boolean, going: Going | null, on: LookActions) {
  const article = d.kind === 'article', images = d.images, n = images.length, size = [...r.images, ...r.attachments].reduce((total, row) => total + (Number(row.size) || 0), 0), hidden = images.filter(image => image.hideMeta).length;
  const bare = images.filter(image => !carried(image).length).length, odd = images.filter(image => unknownModels(image).length).length, stats = article ? articleStats(r.content || '') : null;
  const drawn = r.images.filter(image => image.workflowNodes !== undefined), graphs = drawn.filter(image => image.workflowNodes), along = graphs.filter(image => image.workflowGoes), jpg = d.sendJpg !== false && drawn.length ? ' · JPG' : '';
  const kept = [...new Set(images.flatMap(image => image.resources.filter(row => row.included === false).map(modelName)))], several = (k: number) => n > 1 ? ' ' + tr('ofPictures', { n: k }) : '';
  return html`<div class="sd-stay"><h4>${tr('staysHere')}</h4>
      ${!article && hidden ? item(tr('promptAndSettings') + several(hidden), tr('hiddenStays')) : nothing}${!article && kept.length ? item(lines(kept), tr('modelsKept')) : nothing}
      ${!article && odd ? item(tr('unknownModel'), tr('unknownStays', { n: odd })) : nothing}${along.length < graphs.length ? item(tr('workflow') + several(graphs.length - along.length), tr('workflowStays')) : nothing}${item(tr('originals'), tr('originalsStay'))}</div>
    <div class="sd-goes"><h4>${tr('goesThere')}</h4>
      ${article ? item(untitled(r.title), plain(r.content || '').slice(0, 140)) : item(counts(images), bytes(size) + jpg + (n > 1 ? ' · ' + tr('firstIsCover') : ''))}
      ${article ? item(tr('articleHolds', { n: stats!.characters.toLocaleString(), pictures: r.images.length }), [r.attachments.length ? tr('filesWith', { n: r.attachments.length }) : '', bytes(size) + jpg].filter(Boolean).join(' · ')) : item(d.title || tr('withoutTitle'), d.detail)}
      ${article ? item(html`${d.category?.name || html`<i class="is-warn">${tr('noCategory')}</i>`} · ${d.rating}`) : nothing}${r.tags.length ? item(r.tags.map(tag => '#' + tag).join(' ')) : nothing}
      ${article ? nothing : item(tr('models'), html`${modelsOf(images).map(({ row, n: k }) => html`<span class="sd-goer">${cover(row)}${modelName(row)}${several(k)}</span>`)}${bare ? html`<i class="is-warn">${n > 1 ? tr('goWithout', { n: bare }) : tr('goesWithout')}</i>` : nothing}`)}
      ${!article && hidden < n ? item(tr('promptAndSettings') + several(n - hidden), n > 1 ? '' : tr('goesAlong')) : nothing}${!article && along.length ? item(tr('workflow') + several(along.length), tr('workflowGoes')) : nothing}
      <button type="button" class="sd-word" @click=${on.all}>${tr('seeAll')}</button></div>
    <div class="sd-send"><button type="button" class="sd-word" ?disabled=${!!going} ?data-away=${!!going} @click=${on.back}>${tr('notYet')}</button>
      <button type="button" class="sd-go ${going ? 'is-busy' : ''}" ?disabled=${busy || !!going} @click=${on.send}><span role="status">${!going ? tr('sendNow') : going.making || !going.of ? tr('makingDraft') : tr('uploading', { at: Math.min(going.of, going.at + 1), n: going.of })}</span></button></div>`;
}
