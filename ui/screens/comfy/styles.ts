// The shell fills the page; the leaf it shows fills the shell. Only the shell's own error line and the "Continue workflow
// creation" strip (old comfy.css .comfy-metadata-resume) are drawn here.
import { css } from 'lit';

export const shellStyles = css`
  :host { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-base); }
  ::slotted(*) { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; }
  ::slotted([hidden]) { display: none; }
  .error { flex: none; margin: 0; padding: var(--spacing-8) var(--spacing-12); font-size: var(--font-size-13); color: var(--color-danger); }
  .error a { margin-left: var(--spacing-12); color: var(--color-ink); }
  .resume { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 20px; padding: 8px 12px;
    border-bottom: 1px solid var(--color-line); background: color-mix(in srgb, var(--color-accent) 12%, transparent); }
  .resume strong { font-size: var(--font-size-13); }
  .resume p { margin: 0; font-size: var(--font-size-12); line-height: 1.6; color: var(--color-ink-muted); }
  .resume-actions { display: flex; gap: 8px; }
`;
