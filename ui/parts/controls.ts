// The looks of native controls. They stay native elements (form, focus and accessible name come for free);
// only how they look lives here, once.
//   button.primary — the one lime button of a window or row
//   button.word    — a word that acts: no box, no underline; [aria-pressed=true] marks the chosen word of a group
//   button.quiet   — a fainter word (cancel, keep); .danger turns a word or primary red (remove, delete)
//   label.field    — a caption over a filled input or textarea of one height (never an underline)
//   label.switch   — a checkbox drawn as a switch
//   details.fold   — a folding section opened by its summary word
import { css } from 'lit';

export const controls = css`
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
  button:disabled { cursor: default; opacity: .45; }

  .primary {
    display: inline-flex; align-items: center; gap: var(--spacing-8); height: 52px; padding: 0 var(--spacing-24);
    border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent);
    font-size: var(--font-size-16); font-weight: var(--weight-bold); white-space: nowrap;
    transition: transform var(--duration-fast), filter var(--duration-fast);
  }
  .primary:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }

  .word, .quiet {
    display: inline; padding: 2px var(--spacing-8); margin: 0 calc(-1 * var(--spacing-8)); border-radius: var(--radius-8);
    font-weight: var(--weight-medium); white-space: nowrap; transition: background var(--duration-fast), color var(--duration-fast);
  }
  .quiet { color: var(--color-ink-muted); }
  .word:is(:hover, [aria-expanded=true]):not(:disabled), .quiet:hover:not(:disabled) { background: var(--color-line); color: var(--color-ink); }
  .word[aria-pressed=false] { color: var(--color-ink-muted); }
  .word[aria-pressed=true] { color: var(--color-accent); }
  .danger { color: var(--color-danger); }
  .primary.danger { background: var(--color-danger); color: var(--color-on-accent); }

  .field { display: grid; gap: var(--spacing-8); min-width: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .field :is(input, textarea) {
    width: 100%; height: 52px; padding: 0 var(--spacing-24); border: 0; border-radius: var(--radius-pill); outline: 0;
    background: var(--color-line); color: var(--color-ink); font: var(--font-size-14) var(--font-family-mono);
    transition: background var(--duration-fast), box-shadow var(--duration-fast);
  }
  .field textarea { height: auto; min-height: 104px; padding: var(--spacing-16) var(--spacing-24); border-radius: var(--radius-24); line-height: var(--line-height-body); resize: vertical; }
  .field :is(input, textarea):focus { background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
  .field :is(input, textarea)::placeholder { color: var(--color-ink-faint); }

  .switch { display: inline-flex; align-items: center; gap: var(--spacing-12); cursor: pointer; }
  .switch input {
    appearance: none; position: relative; flex: none; width: 34px; height: 20px; margin: 0; border-radius: var(--radius-pill);
    background: var(--color-line-strong); cursor: pointer; transition: background var(--duration-fast);
  }
  .switch input::after {
    content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%;
    background: var(--color-ink-muted); transition: transform var(--duration-fast) var(--ease-out), background var(--duration-fast);
  }
  .switch input:checked { background: var(--color-accent); }
  .switch input:checked::after { transform: translateX(14px); background: var(--color-on-accent); }
  .switch input:disabled { opacity: .45; cursor: default; }

  .fold > summary { display: inline-block; list-style: none; cursor: pointer; color: var(--color-ink-muted); border-radius: var(--radius-8); padding: 2px var(--spacing-8); margin-left: calc(-1 * var(--spacing-8)); }
  .fold > summary::-webkit-details-marker { display: none; }
  .fold > summary:hover { background: var(--color-line); color: var(--color-ink); }
  .fold > summary::after {
    content: ''; display: inline-block; width: 6px; height: 6px; margin-left: var(--spacing-8);
    border-right: 1.5px solid currentcolor; border-bottom: 1.5px solid currentcolor;
    transform: rotate(45deg) translateY(-3px); transition: transform var(--duration-fast);
  }
  .fold[open] > summary::after { transform: rotate(225deg) translate(-2px, -1px); }
`;
