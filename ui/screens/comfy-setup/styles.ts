// The setup page: one sheet of plain text and words in the middle of the ComfyUI page (CHG-205: no cards, no boxes),
// big titles, a lime button for the one next step, folds for the details.
import { css } from 'lit';

export const setupStyles = css`
  :host {
    display: flex; flex-direction: column; align-items: center; flex: 1 1 0; min-height: 0; min-width: 0; overflow: hidden;
    container-type: inline-size; line-height: 1.65; word-break: keep-all; --facts-label: 190px;
    background: radial-gradient(46% 52% at 22% 22%, color-mix(in srgb, var(--color-accent) 10%, transparent) 0, transparent 70%),
      radial-gradient(44% 56% at 88% 86%, color-mix(in srgb, var(--color-success) 7%, transparent) 0, transparent 72%), var(--color-base);
  }
  .page {
    width: min(980px, calc(100% - 128px)); max-height: calc(100% - 96px); margin: auto; padding: 8px 0 40px; flex: none;
    overflow: auto; scrollbar-width: thin; scrollbar-color: var(--color-line-strong) transparent;
  }
  nav { display: flex; align-items: center; gap: 26px; margin: 0 0 18px; }
  .back { color: var(--color-ink-muted); text-decoration: none; transition: color var(--duration-fast); }
  .back::before { content: '← '; }
  .back:hover:not(:disabled) { color: var(--color-ink); }
  .again { margin: 0 0 22px; }
  .sheet { display: flow-root; }
  .sheet > * { max-width: 860px; }

  h2, h3, h4, p, ul, ol, pre { margin: 0; padding: 0; }
  h2 { font-size: var(--font-size-display); font-weight: var(--weight-bold); letter-spacing: var(--tracking-display); line-height: 1.08; text-wrap: balance; }
  @container (max-width: 1700px) { h2 { font-size: var(--font-size-44); } }
  header { margin-bottom: 30px; }
  header > p { margin-top: 16px; max-width: none; font-size: var(--font-size-16); line-height: 1.7; }
  h3 { margin: 0 0 12px; font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.02em; }
  h4 { margin: 22px 0 8px; font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  section { display: block; margin: 40px 0 0; }
  p { max-width: 700px; color: var(--color-ink-muted); }
  p + p { margin-top: 8px; }
  small { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  p small, strong small, .row small { display: inline; }
  a:not(.out, .back) { color: var(--color-ink); text-decoration: underline dashed var(--color-ink-faint); text-underline-offset: 5px; }
  code, pre { font-size: var(--font-size-13); line-height: 1.7; font-family: var(--font-family-mono); color: color-mix(in srgb, var(--color-ink) 80%, transparent); overflow-wrap: anywhere; white-space: pre-wrap; }
  pre { max-height: 340px; margin-top: 10px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--color-line-strong) transparent; }
  .notice, .error { display: block; max-width: 700px; margin: 16px 0 0; color: var(--color-progress); font-size: var(--font-size-14); }
  .notice :is(p, small) { color: inherit; opacity: .85; }
  .error { color: var(--color-danger); }

  /* outside links */
  .out { color: var(--color-ink); text-decoration: none; font-size: var(--font-size-14); transition: color var(--duration-fast), transform var(--duration-base) var(--ease-out); }
  .out::after { content: ' ↗'; color: var(--color-ink-subtle); }
  .out:hover { transform: translateY(-1px); }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 30px; margin-top: 22px; }
  .toolbar > small { display: inline; }
  section > :is(.primary, .out), section > p + :is(.primary, .out) { margin-top: 16px; }
  /* the guide's last step is a word that leads on, not a second lime button */
  .next { margin-top: 16px; font-weight: var(--weight-medium); }
  .next::after { content: ' →'; color: var(--color-accent); }

  /* choosing how to connect: two large words that light up */
  .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 0 64px; margin-top: 40px; }
  .choice {
    display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px 16px; align-content: start; align-items: baseline; text-align: start;
    color: var(--color-ink); transition: transform var(--duration-slow) var(--ease-out);
  }
  .choice > strong { grid-column: 1; font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.035em; line-height: var(--line-height-tight); transition: color var(--duration-base); }
  .choice > span { grid-column: 1 / -1; max-width: 640px; margin-top: 4px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
  .choice::after {
    content: '→'; grid-column: 2; grid-row: 1; font-size: var(--font-size-22); color: var(--color-accent); opacity: 0; transform: translateX(-14px);
    transition: opacity var(--duration-base), transform var(--duration-slow) var(--ease-out);
  }
  .choice:is(:hover, :focus-visible) { transform: translateX(6px); }
  .choice:is(:hover, :focus-visible) > strong { color: var(--color-accent); }
  .choice:is(:hover, :focus-visible)::after { opacity: 1; transform: none; }
  .manual { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 22px; margin-top: 30px; }

  /* fields */
  .field input:disabled { opacity: .5; }
  .path { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px 26px; align-items: end; margin-top: 20px; }
  /* "Analyze" as a word stands on the input's line, like the field's own "browse" word. */
  .path > .word { display: inline-flex; align-items: center; height: 52px; }
  .form > awiw-folder-field { margin-top: 20px; }
  .help { margin-top: 8px; }
  .options { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1.6fr) 130px; gap: 18px 26px; align-items: end; margin-top: 20px; }
  @container (max-width: 1180px) { .options { grid-template-columns: 1fr 1fr; } }
  @media (max-width: 1100px) { .options { grid-template-columns: 1fr; } }
  .words { display: grid; gap: var(--spacing-8); min-width: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .words > div { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 24px; min-height: 52px; font-size: var(--font-size-14); }
  .advanced { display: grid; gap: 12px; max-width: 560px; margin-top: 12px; }
  .advanced > .word { justify-self: start; }
  .inspection > .field { margin-top: 16px; }

  /* facts, marks, folds */
  .facts-at { margin-top: 14px; }
  .facts-at + .facts-at { margin-top: 22px; }
  .status { font-weight: var(--weight-medium); color: var(--color-ink-muted); white-space: nowrap; }
  .headline { display: flex; justify-content: space-between; align-items: baseline; gap: 24px; }
  .fold { display: block; margin-top: 16px; }
  .fold > summary { font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  .fold > :not(summary) { margin-top: 12px; }
  .folds { display: block; margin-top: 26px; }
  ul, ol { display: grid; gap: 7px; margin-top: 12px; max-width: 760px; list-style: none; color: var(--color-ink-muted); }
  .dots > li { position: relative; padding-left: 18px; }
  .dots > li::before { content: ''; position: absolute; left: 2px; top: .72em; width: 5px; height: 5px; border-radius: 50%; background: var(--color-ink-subtle); }
  .numbered { counter-reset: step; }
  .numbered > li { display: grid; grid-template-columns: 30px minmax(0, 1fr); counter-increment: step; }
  .numbered > li::before { content: counter(step); font-size: var(--font-size-13); line-height: 1.9; font-family: var(--font-family-mono); color: var(--color-ink-subtle); }
  .packages > li { display: flex; justify-content: space-between; gap: 20px; max-width: 560px; }
  .gpu { display: block; margin-top: 14px; }
  .gpu > strong { color: var(--color-ink); }
  .inspection > .headline h3 { margin: 0; }

  /* an installation and its progress */
  .job { margin-top: 0; }
  .job > header { display: flex; justify-content: space-between; align-items: baseline; gap: 24px; margin: 0; }
  .job > header h2 { font-size: var(--font-size-36); }
  .job > header p { margin-top: 8px; }
  awiw-progress { margin-top: 22px; }
  .job > .facts-at { margin-top: 24px; }
  .sage { margin-top: 26px; }
  .sage .headline { font-size: var(--font-size-16); color: var(--color-ink); }
  .steps > li { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; gap: 10px; align-items: baseline; }
  .steps > li[data-status=running] { color: var(--color-ink); }
  .steps > li:is([data-status=running], [data-status=complete]) > span:first-child { color: var(--color-accent); }
  .steps > li[data-status=failed] { color: var(--color-danger); }
  .history { display: grid; gap: 2px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 20px; align-items: baseline; padding: 8px 0; text-align: start; color: var(--color-ink-muted); transition: color var(--duration-fast); }
  .row:hover:not(:disabled) { color: var(--color-ink); }
  .row > span { display: grid; min-width: 0; }
  .row strong { font-weight: var(--weight-medium); color: var(--color-ink); }
  .row small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
