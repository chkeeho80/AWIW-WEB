// "Name: value" lines (an environment's folder and Python, the system an installation found). A value that is not
// known shows the screen's "not checked" words, so a missing fact never looks like an empty one. With mono the values
// (folders, addresses) read in the fixed-width face; with large the lines read at page size (the connection states of
// the settings pages). A screen sets --facts-label for a wider name column.
import { css, html } from 'lit';

type Fact = { label: string; value: string };

export const factsStyles = css`
  .facts { display: grid; gap: var(--spacing-8); margin: 0; }
  .facts > div { display: grid; grid-template-columns: var(--facts-label, 140px) minmax(0, 1fr); gap: var(--spacing-16); align-items: baseline; }
  .facts dt { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts dd { margin: 0; font-size: var(--font-size-14); color: var(--color-ink); overflow-wrap: anywhere; }
  .facts.mono dd { font-family: var(--font-family-mono); }
  .facts.large { gap: 0; }
  .facts.large > div { padding: 5px 0; }
  .facts.large dt { font-size: var(--font-size-credit-note); }
  .facts.large dd { font-size: var(--font-size-credit-act); line-height: var(--line-height-body); }
  .facts dd.unknown { color: var(--color-ink-subtle); }
`;

export const facts = (rows: readonly Fact[], unknown: string, look: '' | 'mono' | 'large' = '') => html`<dl class="facts ${look}">${rows.map(row => html`
  <div><dt>${row.label}</dt><dd class=${row.value ? '' : 'unknown'}>${row.value || unknown}</dd></div>`)}</dl>`;
