// Choosing one of a few words (Size: Auto 100% 125% 150%; Language: 한국어 English): a group of native buttons, the
// chosen one pressed. Not an element: the buttons already give focus, keys and an accessible name, so the screen draws
// this piece inside its own shadow root and adds `choicesStyles` to its styles. The looks of `.word` are in controls.ts;
// here only the group, the larger size of a settings page and the dot before the chosen word. A screen whose chosen
// words are not lime sets --choices-on (and --choices-off for the others), as settings does with its amber.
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
    <button type="button" class="word" aria-pressed=${String(option.id === value)} ?disabled=${disabled || option.disabled}
      @click=${() => { if (option.id !== value) onPick(option.id); }}>${option.label}</button>`)}</span>`;

export const choicesStyles = css`
  .choices { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-24); }
  /* the dot stands in the word's own left room, so choosing a word never moves it (the old settings words: dot at the
     left edge, the word 16px in) */
  .choices .word { position: relative; margin: 0; padding-left: var(--spacing-16); }
  .choices .word[aria-pressed=false] { color: var(--choices-off, var(--color-ink-muted)); }
  .choices .word[aria-pressed=true] { color: var(--choices-on, var(--color-accent)); }
  .choices.large .word { font-size: var(--font-size-22); }
  .choices .word[aria-pressed=true]::before {
    content: ''; position: absolute; left: 0; top: 50%; width: 7px; height: 7px; margin-top: -3px; border-radius: 50%; background: currentcolor;
  }
`;
