// Choosing one of a few words (Size: Auto 100% 125% 150%; Language: 한국어 English): a group of native buttons, the
// chosen one pressed. Not an element: the buttons already give focus, keys and an accessible name, so the screen draws
// this piece inside its own shadow root and adds `choicesStyles` to its styles. The looks of `.word` are in controls.ts;
// here only the group and the dot before the chosen word. The settings pages show the words large instead: the chosen one
// heavy and lit, the others light and dim, no dot. A screen whose chosen words are not lime sets --choices-on (Create does).
import { css, html } from 'lit';

type Choice = { id: string; label: string; disabled?: boolean };
type Choices = {
  options: readonly Choice[];
  value: string;
  /** What the group chooses, for screen readers ("Language"). */
  label: string;
  onPick: (id: string) => void;
  disabled?: boolean;
  size?: 'large';
};

/** Pressing the chosen word again changes nothing and says nothing. */
export const choices = ({ options, value, label, onPick, disabled = false, size }: Choices) => html`
  <span class="choices ${size ?? ''}" role="group" aria-label=${label}>${options.map(option => html`
    <button type="button" class=${size ? 'pick' : 'word'} aria-pressed=${String(option.id === value)} ?disabled=${disabled || option.disabled}
      @click=${() => { if (option.id !== value) onPick(option.id); }}>${option.label}</button>`)}</span>`;

export const choicesStyles = css`
  .choices { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-24); }
  /* the dot stands in the word's own left room, so choosing a word never moves it (the old settings words: dot at the
     left edge, the word 16px in) */
  .choices .word { position: relative; margin: 0; padding-left: var(--spacing-16); }
  .choices .word[aria-pressed=true] { color: var(--choices-on, var(--color-accent)); }
  .choices .word[aria-pressed=true]::before {
    content: ''; position: absolute; left: 0; top: 50%; width: 7px; height: 7px; margin-top: -3px; border-radius: 50%; background: currentcolor;
  }
  .choices.large { gap: 0 .85em; font-size: var(--font-size-credit-choice); letter-spacing: -.025em; }
  .pick { font-weight: var(--weight-light); color: color-mix(in srgb, var(--color-ink) 36%, transparent); white-space: nowrap; }
  .pick[aria-pressed=true] { font-weight: var(--weight-credit); color: var(--color-ink); }
  .pick:hover:not(:disabled) { color: var(--color-accent); }
  .pick:disabled:not([aria-pressed=true]) { opacity: .5; cursor: default; }
  @container style(--motion:full) { .pick { transition: color var(--duration-fast), font-weight var(--duration-base) var(--ease-out); } }
`;
