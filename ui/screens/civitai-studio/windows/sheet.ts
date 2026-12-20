// What the Studio's two full-screen sheets share inside (the stamp window and what-is-sent window): the Civitai sheet itself,
// the column that rises 11vh from the top, the 36 px title, grey 15 px lines, lime word buttons, the lime pill and the
// footer that sticks to the bottom (old src/studio-civitai-publishing.css:9-38,407-416 as drawn). The column is 820 px; the
// stamp window widens it (old .sd-wide, 1500 px).
import { css } from 'lit';
import { base } from '../../../parts/base.ts';
import { civitaiSheet } from '../../../parts/civitai/styles.ts';

export const studioSheet = [base, civitaiSheet, css`
  :host { display: contents; }
  .in { box-sizing: border-box; width: min(var(--sheet-width, 820px), calc(100% - var(--sheet-margin, 64px))); margin: 0 auto; padding: 11vh 0 0; line-height: 1.5; animation: sv-sheet-rise .45s var(--ease-out); }
  h2 { margin: 0 0 20px; font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.15; }
  p { margin: 0 0 14px; font-size: var(--font-size-studio-text); line-height: 1.65; color: var(--color-ink-muted); }
  .warn { color: var(--color-attention); }
  /* Every plain button of the old sheet was a lime word (15 px, regular). */
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
  button:disabled { cursor: default; opacity: .38; }
  .w { display: inline-flex; align-items: center; min-height: 36px; color: var(--color-accent); font-size: var(--font-size-studio-text); white-space: nowrap; transition: color var(--duration-fast); }
  .primary { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 0 28px; border-radius: var(--radius-pill);
    background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-studio-text); font-weight: var(--weight-medium); }
  .primary:hover { filter: brightness(1.08); }
  :focus-visible { outline: 2px solid var(--color-accent); outline-offset: 3px; }
  footer { position: sticky; bottom: -56px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 28px; margin-top: 18px; padding: 14px 0 70px;
    background: linear-gradient(transparent, var(--color-stage) 26%); }
  footer [role=status] { margin: 0 auto 0 0; font-size: var(--font-size-studio-text); line-height: 1.65; color: var(--color-ink-muted); }
`];
