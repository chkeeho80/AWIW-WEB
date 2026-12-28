// ComfyUI's version under the headline: the version, what is new with "Update" beside it, how a change ended, and
// (pressing the version) the versions before with the one that is kept.
import { css, html } from 'lit';
import { bytesText, dayText, say, tr } from './text.ts';
import type { VersionView } from './version.ts';

type VersionActions = { plan(way: 'update' | 'back'): void; back(): void; check(): void; clear(): void; toggled(open: boolean): void };

export const versionStyles = css`
  .ver { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 16px 0 0 -10px; min-height: 40px; font-size: var(--font-size-20); }
  .ver .which { padding: 6px 10px; border-radius: var(--radius-12); color: var(--color-ink-muted); white-space: nowrap; anchor-name: --version; transition: background var(--duration-fast); }
  .ver .which:is(:hover, [aria-expanded=true]) { background: var(--color-line); }
  .ver b { color: var(--color-ink); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
  .ver .to { color: var(--color-accent); font-weight: var(--weight-bold); }
  .arrow { margin: 0 8px; color: var(--color-ink-faint); }
  .go {
    padding: 8px 18px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-accent) 15%, transparent); color: var(--color-accent);
    font-size: var(--font-size-16); font-weight: var(--weight-medium); white-space: nowrap; transition: background var(--duration-fast);
  }
  .go:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 26%, transparent); }
  .calm, .ver .again { font-size: var(--font-size-14); }
  .calm { color: var(--color-ink-subtle); }
  .calm.bad { color: var(--color-progress); }
  .ver .again { padding: 6px 10px; margin: 0; color: var(--color-ink-muted); font-weight: var(--weight-regular); }
  /* a digit that changes rolls */
  .roll { display: inline-flex; height: 1.3em; overflow: hidden; line-height: 1.3em; }
  .roll i { font-style: normal; }
  .roll s { display: block; height: 1.3em; text-decoration: none; }
  .roll .turn { transform: translateY(-1.3em); }
  .past {
    position-anchor: --version; position-try-fallbacks: flip-block; inset: auto; top: anchor(bottom); left: anchor(left);
    width: 430px; max-height: min(560px, 80vh); margin: 6px 0 0; padding: 22px 24px 18px; overflow: auto; scrollbar-width: none; border: 0; border-radius: var(--radius-24); color: var(--color-ink);
    background: color-mix(in srgb, var(--color-raised-2) 94%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover); font-size: var(--font-size-14);
  }
  .past:popover-open { animation: open var(--duration-base) var(--ease-out); }
  .was { display: grid; grid-template-columns: 92px 1fr auto; gap: 14px; align-items: baseline; padding: 9px 0; color: var(--color-ink-subtle); }
  .was b { font-size: var(--font-size-16); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
  .was:not(.old) b { color: var(--color-ink); }
  .was .word { color: var(--color-accent); }
  .past p { font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-subtle); }
  .past .foot { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; margin-top: 12px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .past .foot .word { color: var(--color-ink); }
  @media (max-width: 1400px) { .ver { font-size: var(--font-size-18); } .go { font-size: var(--font-size-14); } }
  @container style(--motion: full) { .roll .turn { animation: turn .9s var(--ease-out) backwards; animation-delay: calc(var(--n) * 60ms); } }
  @keyframes turn { from { transform: none; } }
`;

const roll = (from: string, to: string) => html`<span class="roll" role="img" aria-label=${to}>${[...to].map((letter, at) =>
  from[at] === letter ? html`<i>${letter}</i>` : html`<i class="turn" style="--n:${at}"><s>${from[at] ?? ''}</s><s>${letter}</s></i>`)}</span>`;

export function versionLine(view: VersionView, { open, busy, checking }: { open: boolean; busy: boolean; checking: boolean }, on: VersionActions) {
  const { line, past } = view; if (!line) return '';
  const hide = (event: Event) => (event.currentTarget as Element).closest<HTMLElement>('[popover]')?.hidePopover();
  const row = (version: string, at: string | null, words: string[], old = false, act: unknown = '') =>
    html`<div class=${old ? 'was old' : 'was'}><b>${version}</b><span>${[at ? dayText(at) : '', ...words].filter(Boolean).join(' · ')}</span>${act}</div>`;
  return html`<div class="ver">
      <button type="button" class="which" popovertarget="past" aria-expanded=${open ? 'true' : 'false'}>ComfyUI ${line.rolls ? html`<b class=${view.bad ? '' : 'to'}>${roll(line.from, line.to)}</b>`
        : html`<b>${line.from}</b>${line.to ? html`<span class="arrow">→</span><b class="to">${line.to}</b>` : ''}`}</button>
      ${line.mark ? html`<span class=${line.mark.bad ? 'calm bad' : 'calm'} role="status">${say(line.mark.phrase)}</span>` : ''}
      ${line.go ? html`<button type="button" class="go" ?disabled=${busy} @click=${() => on.plan('update')}>${say(line.go)}</button>` : ''}
      ${line.back ? html`<button type="button" class="word again" ?disabled=${busy} @click=${on.back}>${say(line.back)}</button>` : ''}
    </div>
    <div id="past" class="past" popover="auto" @toggle=${(event: ToggleEvent) => on.toggled(event.newState === 'open')}>
      ${row(past.installed, past.at, [tr('inUse')])}
      ${past.previous ? row(past.previous.version, past.previous.at, [past.previous.bytes ? tr('keptSize', { size: bytesText(past.previous.bytes) }) : tr('kept')], false,
        past.previous.held ? '' : html`<button type="button" class="word" ?disabled=${busy} @click=${(event: Event) => { hide(event); on.plan('back'); }}>${tr('goBack')}</button>`) : ''}
      ${past.older.map(item => row(item.version, item.at, [], true))}
      ${past.unread ? html`<p>${tr('coreUnread')} ${say(past.unread)}</p>` : ''}
      ${past.copies.count && !past.held ? html`<div class="foot"><span>${tr('oldCopies', { count: past.copies.count, size: bytesText(past.copies.bytes) })}</span>
        <button type="button" class="word" ?disabled=${busy} @click=${(event: Event) => { hide(event); on.clear(); }}>${tr('emptyCopies')}</button></div>` : ''}
      <div class="foot"><span>${tr('keepsOne')}</span><button type="button" class="word" ?disabled=${busy || checking || view.running} @click=${on.check}>${tr(checking ? 'checkingNew' : 'checkNew')}</button></div>
    </div>`;
}
