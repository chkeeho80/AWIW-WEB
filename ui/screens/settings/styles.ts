// How settings looks: like the names at the end of a film. The frame (`frameStyles`): one line down the window, what a
// setting is called on its left, what is so on its right, large. With an item open the names stay exactly where they are
// and the right side becomes that item. The page (`pageStyles`, every leaf element uses it) goes on the same way: names
// small on the left, choices and facts large beside them, actions as soft pills. Lime marks only the open name and the
// word under the pointer. Every measure is in --credit (ui/design-values.css), so the picture is the same in any window.
import { css } from 'lit';

const RISE = css`@keyframes rise { from { opacity: 0; transform: translateY(calc(var(--credit) * 18)); } }`;

export const frameStyles = css`
  :host { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; container-type: size; background: var(--color-stage); user-select: none; }
  a { color: inherit; text-decoration: none; }
  nav { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; }
  .g + .g { margin-top: calc(var(--credit) * 46); }
  .r { display: grid; grid-template-columns: calc(var(--credit) * 532) auto; column-gap: calc(var(--credit) * 48); justify-content: start; align-items: baseline; height: calc(var(--credit) * 72); line-height: calc(var(--credit) * 72); }
  .k { justify-self: end; font-size: var(--font-size-credit-name); color: color-mix(in srgb, var(--color-ink) 50%, transparent); white-space: nowrap; }
  .r:hover .k, a.k:focus-visible { color: var(--color-ink); }
  .v { display: flex; align-items: baseline; gap: calc(var(--credit) * 34); white-space: nowrap; font-size: var(--font-size-credit-value); letter-spacing: -.03em; }
  .v .choices { display: contents; font-size: inherit; letter-spacing: inherit; }
  .v .choices .pick { color: color-mix(in srgb, var(--color-ink) 24%, transparent); }
  .r:hover .choices .pick { color: color-mix(in srgb, var(--color-ink) 42%, transparent); }
  .v .choices .pick[aria-pressed=true] { color: var(--color-ink); }
  .v .choices .pick:hover:not(:disabled) { color: var(--color-accent); }
  .v a { font-weight: var(--weight-credit); }
  .v a:is(.off, .unread) { font-weight: var(--weight-light); color: color-mix(in srgb, var(--color-ink) 42%, transparent); }
  .v a.bad { color: var(--color-danger); }
  .v a:hover { color: var(--color-accent); }
  .v small { margin-left: calc(var(--credit) * -14); font-size: var(--font-size-credit-label); letter-spacing: 0; color: var(--color-ink-subtle); }
  .v small.bad { color: var(--color-danger); }
  .v small.hint { opacity: 0; }
  .r:is(:hover, :focus-within) small.hint { opacity: 1; }

  /* an item open: the values step back, the names stay, the open one is lit */
  :host([open]) .v { opacity: 0; visibility: hidden; }
  :host([open]) .k { color: color-mix(in srgb, var(--color-ink) 34%, transparent); }
  :host([open]) a.k:is(:hover, :focus-visible) { color: var(--color-ink); }
  :host([open]) a.k[aria-current] { color: var(--color-accent); font-weight: var(--weight-credit); }

  .pane { position: absolute; inset: 0 0 0 calc(var(--credit) * 580 - 8px); overflow: auto; scrollbar-width: none; opacity: 0; visibility: hidden;
    padding: calc((100cqh - var(--credit) * 884) / 2 - var(--credit) * 8) calc(var(--credit) * 90) calc(var(--credit) * 60) 8px; }
  .pane::-webkit-scrollbar { display: none; }
  :host([open]) .pane { opacity: 1; visibility: visible; }
  h2 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 calc(var(--credit) * 36); margin: 0; font-size: var(--font-size-credit-title); font-weight: var(--weight-credit); line-height: 1.15; letter-spacing: -.045em; }
  h2 a { font-size: var(--font-size-credit-word); font-weight: var(--weight-light); color: color-mix(in srgb, var(--color-ink) 30%, transparent); }
  h2 a:hover { color: var(--color-ink); }
  h2 a[aria-current] { font-size: inherit; font-weight: inherit; color: inherit; }
  h2.bad { color: var(--color-danger); }
  .close { position: absolute; right: calc(var(--credit) * 50); top: calc(var(--credit) * 40); font-size: var(--font-size-credit-act); color: var(--color-ink-muted); opacity: 0; visibility: hidden; }
  .close:hover { color: var(--color-ink); }
  :host([open]) .close { opacity: 1; visibility: visible; }

  @container style(--motion:full) {
    .r { animation: rise .7s var(--ease-out) backwards; animation-delay: calc(var(--i) * 35ms); }
    .k, .v a, h2 a { transition: color var(--duration-base); }
    .v { transition: opacity var(--duration-base), visibility var(--duration-base); }
    .v small.hint { transition: opacity var(--duration-base); }
    .pane, .close { transition: opacity var(--duration-base), visibility var(--duration-base); }
  }
  ${RISE}
`;

export const pageStyles = css`
  :host { display: block; --facts-label: calc(var(--credit) * 230); --field-height: max(40px, var(--credit) * 48); --field-type: var(--font-size-credit-act); --field-name: var(--font-size-credit-note);
    word-break: keep-all; user-select: text; }
  .page { position: relative; padding-bottom: calc(var(--credit) * 20); }
  @container style(--motion:full) {
    .page > * { animation: rise .55s var(--ease-out) backwards; }
    .page > :nth-child(2) { animation-delay: 45ms; } .page > :nth-child(3) { animation-delay: 90ms; }
    .page > :nth-child(4) { animation-delay: 135ms; } .page > :nth-child(5) { animation-delay: 180ms; } .page > :nth-child(n+6) { animation-delay: 225ms; }
  }
  ${RISE}

  .say { margin: calc(var(--credit) * 16) 0 calc(var(--credit) * 30); max-width: calc(var(--credit) * 900); font-size: var(--font-size-credit-say); line-height: 1.6; color: var(--color-ink-muted); }
  .say .dim { white-space: nowrap; }
  .say :where(b) { font-weight: var(--weight-medium); color: var(--color-ink); overflow-wrap: anywhere; }
  .good { color: var(--color-ink); }
  .bad { color: var(--color-danger); }
  .dim { color: var(--color-ink-subtle); }

  /* a line: its name on the left, what is chosen or so beside it; a group's lines begin after a breath */
  .row { display: grid; grid-template-columns: calc(var(--credit) * 270) minmax(0, 1fr); align-items: baseline; padding: calc(var(--credit) * 11) 0; }
  .row > :nth-child(2) { min-width: 0; font-size: var(--font-size-credit-act); }
  .row.apart { margin-top: calc(var(--credit) * 34); }
  .label { padding-right: calc(var(--credit) * 24); font-size: var(--font-size-credit-label); line-height: 1.35; color: color-mix(in srgb, var(--color-ink) 50%, transparent); }
  .row.fact > :nth-child(2) { font-size: var(--font-size-credit-choice); letter-spacing: -.025em; line-height: 1.3; overflow-wrap: anywhere; }
  .row.fact :is(.dim, .good, .bad) { font-size: var(--font-size-credit-label); letter-spacing: 0; }
  .row.fact :is(.dim, .good, .bad):not(:first-child) { margin-left: .4em; }
  .note { display: block; margin-top: calc(var(--credit) * 8); max-width: calc(var(--credit) * 820); font-size: var(--font-size-credit-note); letter-spacing: 0; line-height: 1.6; color: var(--color-ink-subtle); }
  .state { display: block; margin-bottom: calc(var(--credit) * 12); font-size: var(--font-size-credit-choice); font-weight: var(--weight-credit); letter-spacing: -.025em; line-height: 1.3; }
  .state.bad { color: var(--color-danger); }
  .warn, .tell { margin: 0 0 calc(var(--credit) * 16); font-size: var(--font-size-credit-act); line-height: 1.5; }
  .warn { color: var(--color-danger); }
  .tell { color: var(--color-ink); }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--credit) * 12); font-size: var(--font-size-credit-act); }
  .line + .line, .fields + .line, .line + .note + .line { margin-top: calc(var(--credit) * 14); }

  /* an action: a soft pill; the main one lit, a dangerous one in red words */
  .act { height: max(40px, var(--credit) * 48); padding: 0 calc(var(--credit) * 24); border-radius: var(--radius-pill); font-size: var(--font-size-credit-act); font-weight: var(--weight-regular); letter-spacing: 0; white-space: nowrap;
    color: var(--color-ink); background: var(--color-line); transition: background var(--duration-fast); }
  .act:hover:not(:disabled) { background: var(--color-line-strong); }
  .act.main:not(:disabled) { color: var(--color-stage); background: var(--color-ink); }
  .act.main:hover:not(:disabled) { background: color-mix(in srgb, var(--color-ink) 86%, transparent); }
  /* Someone is waiting for this answer: the one lime button of the page. */
  .act.approve:not(:disabled) { color: var(--color-on-accent); background: var(--color-accent); font-weight: var(--weight-medium); }
  .act.approve:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 86%, var(--color-ink)); }
  .act.danger { color: var(--color-danger); }
  ul.tasks { margin: calc(var(--credit) * 12) 0 0; padding-left: 18px; font-size: var(--font-size-credit-note); color: var(--color-ink-muted); }
  awiw-question { margin-top: 12px; }

  /* typed values side by side (the fields look as controls.ts draws them) */
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: start; gap: 14px 18px; max-width: calc(var(--credit) * 900); }
  .fields + .fields { margin-top: 14px; }
  .line .field { flex: 0 1 calc(var(--credit) * 460); }
  .field small { font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
  .mono { font-family: var(--font-family-mono); font-size: var(--font-size-credit-note); }
  .choices .split { align-self: center; width: 1px; height: .8em; background: var(--color-line-strong); }
  /* how a connection is, in words */
  .headline { font-size: var(--font-size-credit-choice); font-weight: var(--weight-credit); letter-spacing: -.025em; line-height: 1.3; color: var(--color-ink-muted); }
  .headline.ok { color: var(--color-ink); }
  .headline.bad { color: var(--color-danger); }
  .headline + .act { margin-left: calc(var(--credit) * 12); }
  .count { font-size: var(--font-size-credit-note); color: var(--color-ink-muted); }
  .choices + .count { margin-left: calc(var(--credit) * 14); }
  .line .big { margin: 0; }
  .big { margin: 0 0 calc(var(--credit) * 8); max-width: calc(var(--credit) * 820); font-size: var(--font-size-credit-say); line-height: 1.55; color: var(--color-ink); }
  a { color: var(--color-ink-muted); text-decoration: underline; text-decoration-color: var(--color-line-strong); text-underline-offset: .25em; }
  a:hover { color: var(--color-ink); }
  .links { display: flex; flex-wrap: wrap; gap: 8px 24px; margin-top: calc(var(--credit) * 12); font-size: var(--font-size-credit-note); }
  pre.code { margin: 0 0 calc(var(--credit) * 16); max-height: calc(var(--credit) * 330); overflow: auto; padding: calc(var(--credit) * 22); border-radius: var(--radius-16); background: var(--color-raised-1);
    font: var(--font-size-credit-note) var(--font-family-mono); line-height: 1.7; color: var(--color-ink); white-space: pre; scrollbar-width: thin; }
  .row.step > .label::before { content: attr(data-step); margin-right: .7em; color: var(--color-ink); font-weight: var(--weight-credit); }

  /* a longer part folded under its name, "+" turning to × */
  details.more { padding: calc(var(--credit) * 11) 0; }
  details.more > summary { display: flex; align-items: baseline; gap: .6em; list-style: none; cursor: pointer; font-size: var(--font-size-credit-label); color: color-mix(in srgb, var(--color-ink) 50%, transparent); }
  details.more > summary:hover, details.more[open] > summary { color: var(--color-ink); }
  details.more > summary::-webkit-details-marker { display: none; }
  details.more > summary::after { content: '+'; transition: transform var(--duration-base) var(--ease-out); }
  details.more[open] > summary::after { transform: rotate(45deg); }
  details.more[open] > summary { margin-bottom: calc(var(--credit) * 12); }
  details.more .next { margin: var(--spacing-16) 0; }

  /* an address in a soft field, its copy at the end */
  .address { margin-top: calc(var(--credit) * 18); }
  .address .caption { display: block; margin-bottom: calc(var(--credit) * 8); font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
  .address .line { flex-wrap: nowrap; }
  code.url { flex: 0 1 calc(var(--credit) * 640); min-width: 0; height: max(40px, var(--credit) * 48); padding: 0 16px; display: flex; align-items: center; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    border-radius: var(--radius-12); background: var(--color-line); font: var(--font-size-credit-note) var(--font-family-mono); color: var(--color-ink); }
  .connector { display: inline-block; margin-top: 10px; font-size: var(--font-size-credit-note); }
`;
