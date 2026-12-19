// What the Civitai windows share inside the app window frame (awiw-dialog): the grey lines of text, the lime words that
// act (the old sheets drew every plain button as a lime word), the warning line and the footer. Measured from the old
// windows as drawn (src/studio-civitai-curate.css:263-307,351-362 won over their own files): text 15 px grey, small 13 px.
import { css } from 'lit';

export const windowText = css`
  p { margin: 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .small { font-size: var(--font-size-13); }
  .go { color: var(--color-accent); font-weight: var(--weight-regular); }
  .go:hover:not(:disabled) { color: var(--color-ink); background: none; }
  .warn { color: var(--color-progress); }
  .primary { height: 46px; padding: 0 28px; font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  footer { display: flex; align-items: center; justify-content: flex-end; gap: 28px; min-height: 46px; }
`;
