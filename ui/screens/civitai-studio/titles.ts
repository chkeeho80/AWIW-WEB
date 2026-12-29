// Beside the article on the first page: the titles of all of them, the chosen one with what it is, what it still lacks and its
// next step. Beside a new one's empty sheet: the templates it can start from, each shown on the sheet while it is pointed at.
import { html, nothing } from 'lit';
import type { Draft, DraftRow, StudioTemplate } from '../../data/civitai-studio-types.ts';
import { templateName } from './letter.ts';
import { tr } from './text.ts';
import { articleStats, day, isPublic, plain, remoteUrl, standing, thereNow } from './view.ts';

type TitleActions = { fresh(): void; choose(id: string): void; write(): void; look(): void; step(by: number): void };
const PAUSE = 240, TURN = 8;
let turned = 0;

/** An article without a title goes by its first words. */
const nameOf = (row: DraftRow) => { const first = plain(row.preview?.excerpt || ''); return row.title || (first.length > 40 ? first.slice(0, 40).replace(/[\s.,]+$/, '') + '…' : first) || tr('untitled'); };
const stateOf = (row: DraftRow) => {
  const at = standing(row), on = day(row.updatedAt);
  return at === 'local' ? tr('editedOn', { day: on }) : at === 'sent' ? thereNow(row).words : `${tr(at === 'changed' ? 'changedShort' : at === 'stopped' ? 'stoppedShort' : at === 'unsure' ? 'unsureShort' : 'goingShort')} · ${on}`;
};
/** What the chosen article is, once it has been read. */
function about(d: Draft, busy: boolean, domain: string, just: boolean, on: TitleActions) {
  const at = standing(d), stats = articleStats(d.content), open = at === 'local' || at === 'changed', ready = !!d.title.trim() && stats.characters > 0, all = ready && !!d.category;
  const go = (act: () => void, words: string) => html`<button type="button" class="sd-go" ?disabled=${busy} @click=${act}>${words}</button>`;
  return html`<p>${[tr('articleCounts', { n: stats.characters.toLocaleString(), minutes: stats.minutes }), d.category?.name].filter(Boolean).join(' · ')}</p>
    ${d.tags.length ? html`<p class="sd-titletags">${d.tags.slice(0, 8).map(tag => '#' + tag).join('  ')}</p>` : nothing}
    ${open && !all ? html`<p class="is-warn">${tr(ready ? 'pickCategory' : 'needsWords')}</p>` : nothing}${d.error ? html`<p class="sd-reason">${d.error}</p>` : nothing}
    <div class="sd-bar">${at === 'local' || at === 'changed' && !all ? go(on.write, tr('goOn')) : at === 'changed' ? go(on.look, tr('sendAgain')) : at === 'stopped' ? go(on.look, tr('goOnSending')) : at === 'unsure' ? go(on.write, tr('checkIt'))
      : at === 'sent' ? html`<a class="sd-go" href=${remoteUrl(d, domain)} target="_blank" rel="noopener noreferrer">${tr(just ? 'publishThere' : 'openOnCivitai')} ↗</a>` : nothing}
      ${at === 'changed' && all || at === 'sent' ? html`<button type="button" class="sd-word" @click=${on.write}>${tr('changeIt')}</button>` : nothing}</div>`;
}

export function titles(s: { rows: DraftRow[]; chosen: string; draft: Draft | null; just: string; busy: boolean; domain: string; away: boolean; query: string }, on: TitleActions) {
  // One turn of the wheel is one article, however finely the wheel reports it.
  const wheel = (event: WheelEvent) => { event.preventDefault(); event.stopPropagation(); if (Math.abs(event.deltaY) < TURN || event.timeStamp - turned < PAUSE) return; turned = event.timeStamp; on.step(Math.sign(event.deltaY)); };
  return html`<nav class="sd-titles ${s.away ? 'is-away' : ''}" ?inert=${s.away} aria-label=${tr('articles')} @wheel=${wheel}><div>
    <button type="button" class="sd-word is-lit sd-new" ?disabled=${s.busy} @click=${on.fresh}>+ ${tr('newArticle')}</button>
    ${s.rows.map(row => { const chosen = row.id === s.chosen; return html`<div class="sd-titled ${chosen ? 'is-on' : ''}"><button type="button" class="sd-title" aria-current=${String(chosen)} @click=${() => chosen ? on.write() : on.choose(row.id)}><b>${nameOf(row)}</b><span data-at=${standing(row)}>${stateOf(row)}</span></button>
      <div class="sd-about" ?inert=${!chosen}><div>${chosen && s.draft?.id === row.id ? about(s.draft, s.busy, s.domain, s.just === row.id && !isPublic(row.there), on) : nothing}</div></div></div>`; })}
    ${s.query && !s.rows.length ? html`<p class="sd-say" role="status">${tr('noTitleMatch')}</p>` : nothing}</div></nav>`;
}

const NOTES: Record<string, string> = { guide: 'noteGuide', release: 'noteRelease', workflow: 'noteWorkflow', formatting: 'noteFormatting' };
/** Beside the empty sheet of a new article. */
export const start = (first: boolean, templates: StudioTemplate[], on: { show(template: StudioTemplate | null): void; use(template: StudioTemplate): void }) => html`<aside class="sd-start"><div>
    <h2>${tr(first ? 'firstArticle' : 'newArticle')}</h2><p>${tr('newArticleNote')}</p>${templates.length ? html`<h5>${tr('startFrom')}</h5>` : nothing}
    ${templates.map(t => html`<button type="button" class="sd-title" @pointerenter=${() => on.show(t)} @pointerleave=${() => on.show(null)} @focus=${() => on.show(t)} @blur=${() => on.show(null)} @click=${() => on.use(t)}><b>${templateName(t)}</b>${NOTES[t.id] ? html`<span>${tr(NOTES[t.id])}</span>` : nothing}</button>`)}</div></aside>`;
