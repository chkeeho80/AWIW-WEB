// The looks of native controls. They stay native elements (form, focus and accessible name come for free);
// only how they look lives here, once.
//   button.primary — the one lime button of a window or row
//   button.word    — a word that acts: no box, no underline; [aria-pressed=true] marks the chosen word of a group
//   button.quiet   — a fainter word (cancel, keep); .danger turns a word or primary red (remove, delete)
//   label.field    — a caption over a filled input or textarea of one height (never an underline); .plain for proportional type;
//                    .box for the squarer field of the settings pages (a select may sit in it too), .box.compact smaller type
//   label.switch   — a checkbox drawn as a switch; .soft for the larger settings switch (a tinted track, the knob alone in
//                    the colour --switch-on, the accent unless the screen sets another)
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
  /* .field.plain: words a person reads (a name, a key placeholder) in the screen's own type instead of mono */
  .field.plain :is(input, textarea) { font: var(--font-size-16) var(--font-family-ui); }
  .field :is(input, textarea):focus { background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
  .field :is(input, textarea)::placeholder { color: var(--color-ink-faint); }
  .field.box { gap: var(--spacing-12); font-size: var(--field-name, var(--font-size-14)); letter-spacing: .06em; }
  /* a screen measured against its own window gives the box its height and type (--field-height, --field-name, --field-type) */
  .field.box :is(input, select) {
    width: 100%; height: var(--field-height, var(--spacing-48)); padding: 0 var(--spacing-16); border: 0; border-radius: var(--radius-12); outline: 0;
    background: var(--color-line); color: var(--color-ink); font: var(--field-type, var(--font-size-16)) var(--font-family-ui); color-scheme: dark;
    transition: background var(--duration-fast), box-shadow var(--duration-fast);
  }
  .field.box :is(input, select):focus { background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
  .field.box :is(input, select):disabled { opacity: .5; }
  .field.box.compact :is(input, select) { padding: 0 var(--spacing-12); border-radius: var(--radius-8); font-size: var(--field-type, var(--font-size-13)); }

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
  .switch.soft input { width: 46px; height: 26px; background: var(--color-line); }
  .switch.soft input::after { left: 4px; top: 4px; width: 18px; height: 18px; background: var(--color-ink-subtle); }
  .switch.soft input:checked { background: color-mix(in srgb, var(--switch-on, var(--color-accent)) 22%, transparent); }
  .switch.soft input:checked::after { transform: translateX(20px); background: var(--switch-on, var(--color-accent)); }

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
