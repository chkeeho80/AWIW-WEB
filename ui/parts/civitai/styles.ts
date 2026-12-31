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

/** The full-screen sheet the Civitai screens open over the page (no frame: the page blurs behind a dark veil; the inside rises).
 *  Moved from the Search screen when the Studio's stamp window needed the same sheet (2026-12-20). */
export const civitaiSheet = css`
  .sv-sheet {
    position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0 0 56px; border: 0; border-radius: 0;
    background: var(--color-civitai-sheet); -webkit-backdrop-filter: blur(34px) saturate(1.15); backdrop-filter: blur(34px) saturate(1.15); box-shadow: none;
    color: var(--color-ink); overflow: hidden auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  .sv-sheet[open] { display: block; }
  @container style(--motion:full) { .sv-sheet[open] { animation: sv-sheet-in .32s ease; } }
  .sv-sheet::backdrop { background: transparent; }
  @keyframes sv-sheet-in { from { opacity: 0; } }
  @keyframes sv-sheet-rise { from { opacity: 0; transform: translateY(18px); } }
`;
