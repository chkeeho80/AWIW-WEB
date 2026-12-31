// How the launcher looks: the state as a headline at the left with the settings as one sentence under it, the
// start-up output at the right, past runs as marks across the bottom, all in a room lit in the state's colour.
// The block sits in the middle of the page and never closer than 78 px to the top (the top line is above it).
import { css } from 'lit';

export const launcherStyles = css`
  :host {
    position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
    display: block; container-type: size; background: var(--color-stage); word-break: keep-all;
    --pad-left: max(64px, calc((100% - 1960px) / 2)); --pad-right: max(56px, calc((100% - 1960px) / 2)); --gap: 64px;
    /* The output's row height follows the page height: 50 px on a full-height page, about 40 px at 720 px. */
    --log-row: clamp(30px, (100cqh - 400px) / 8, 50px);
    --state: var(--color-ink-faint); --state-ink: var(--color-ink-muted);
    --glow-1: color-mix(in srgb, var(--color-info) 11%, transparent); --glow-2: color-mix(in srgb, var(--color-info) 8%, transparent); --glow-3: transparent;
    transition: --glow-1 1.8s ease, --glow-2 1.8s ease, --glow-3 1.8s ease, --state 1.2s ease, --state-ink 1.2s ease;
  }
  /* The app's floating side menu: what stood at a page's left edge stands clear of it. */
  @media (min-width: 721px) and (min-height: 860px) { :host { --pad-left: 84px; } }
  @media (max-width: 1400px) { :host { --gap: 40px; --pad-left: 44px; --pad-right: 36px; } }
  :host([power=on]), :host([power=justOn]) {
    --state: var(--color-accent); --state-ink: var(--color-accent);
    --glow-1: color-mix(in srgb, var(--color-accent) 19%, transparent); --glow-2: color-mix(in srgb, var(--color-success) 15%, transparent); --glow-3: color-mix(in srgb, var(--color-accent) 7%, transparent);
  }
  :host(:is([power=starting], [power=slow])) {
    --state: var(--color-progress); --state-ink: var(--color-progress);
    --glow-1: color-mix(in srgb, var(--color-progress) 18%, transparent); --glow-2: color-mix(in srgb, var(--color-danger) 11%, transparent); --glow-3: color-mix(in srgb, var(--color-progress) 6%, transparent);
  }
  :host([power=stopping]) {
    --state: color-mix(in srgb, var(--color-progress) 80%, var(--color-ink-faint)); --state-ink: color-mix(in srgb, var(--color-progress) 80%, var(--color-ink-muted));
    --glow-1: color-mix(in srgb, var(--color-progress) 11%, transparent);
  }
  :host([power=failed]) {
    --state: var(--color-danger); --state-ink: var(--color-danger);
    --glow-1: color-mix(in srgb, var(--color-danger) 15%, transparent); --glow-2: color-mix(in srgb, var(--color-danger) 11%, transparent);
  }

  /* the room: lit and slowly breathing while ComfyUI is on, cold and still while it is off */
  .room, .grain { position: absolute; pointer-events: none; }
  .room {
    inset: -12%;
    background: radial-gradient(46% 52% at 22% 22%, var(--glow-1) 0, transparent 70%), radial-gradient(44% 56% at 88% 86%, var(--glow-2) 0, transparent 72%),
      radial-gradient(30% 34% at 58% 40%, var(--glow-3) 0, transparent 75%);
    opacity: calc(.35 + .65 * var(--heat, 1));
  }
  @container style(--motion:full) { :host(:is([power=on], [power=justOn])) .room { animation: room 28s ease-in-out infinite alternate; } }
  @container style(--motion:full) { :host(:is([power=starting], [power=slow])) .room { animation: room 9s ease-in-out infinite alternate; } }
  .grain {
    inset: 0; opacity: .07; mix-blend-mode: overlay;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E");
  }

  h1, h3, p { margin: 0; }
  .word, .quiet { color: var(--color-ink-muted); font-weight: var(--weight-regular); }
  .word:disabled { opacity: .45; }

  /* top line */
  .top {
    position: absolute; left: var(--pad-left); right: var(--pad-right); top: 24px; display: flex; justify-content: space-between; align-items: center;
    gap: 20px; height: 36px; font-size: var(--font-size-14); color: var(--color-ink-muted);
  }
  .top-side { display: flex; gap: 26px; align-items: center; }
  .env { color: var(--color-ink); font-weight: var(--weight-medium); anchor-name: --env; }
  .env::after {
    content: ''; display: inline-block; width: 6px; height: 6px; margin-left: 11px;
    border-right: 1.5px solid var(--color-ink-muted); border-bottom: 1.5px solid var(--color-ink-muted); transform: rotate(45deg) translateY(-3px);
  }
  .return {
    padding: 6px var(--spacing-16); border-radius: var(--radius-pill); background: var(--color-line); color: var(--color-ink);
    font-weight: var(--weight-medium); text-decoration: none; white-space: nowrap; transition: background var(--duration-fast);
  }
  .return:hover { background: var(--color-line-strong); }
  .board {
    position-anchor: --env; position-try-fallbacks: flip-block; inset: auto; top: anchor(bottom); left: anchor(left);
    margin: var(--spacing-8) 0 0 calc(-1 * var(--spacing-8)); min-width: 340px; max-width: 440px; max-height: min(560px, 80vh); overflow: auto; scrollbar-width: none;
    padding: var(--spacing-12); border: 0; border-radius: var(--radius-24); color: var(--color-ink);
    background: color-mix(in srgb, var(--color-raised-2) 92%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover);
  }
  .board:popover-open { animation: open var(--duration-base) var(--ease-out); }

  /* the page: the left and right columns, past runs under both; at least 78px above and 16px below, as the old page measured */
  .page {
    position: relative; height: 100%; display: grid; grid-template-columns: minmax(340px, 36%) minmax(0, 1fr);
    grid-template-rows: minmax(78px, 1fr) minmax(0, auto) auto minmax(16px, 1fr); column-gap: var(--gap);
    padding: 0 var(--pad-right) 0 var(--pad-left);
  }
  .left { grid-area: 2 / 1; min-width: 0; }
  .right { grid-area: 2 / 2; min-width: 0; min-height: 0; display: flex; flex-direction: column; }

  /* the state */
  /* the old app's h1 rule made the line a centred row with 12px between the lamp and the words */
  h1 {
    display: flex; align-items: center; gap: 12px;
    font-size: var(--font-size-display); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.08; white-space: nowrap;
    color: var(--state-ink); transition: color 1.2s ease;
  }
  h1::before {
    content: ''; flex: none; width: .2em; height: .2em; margin-right: .3em; border-radius: 50%;
    background: var(--state); outline: .07em solid color-mix(in srgb, var(--state) 22%, transparent);
    filter: drop-shadow(0 0 .25em color-mix(in srgb, var(--state) 70%, transparent));
  }
  :host(:is([power=off], [power=loading], [power=interrupted])) h1::before { background: transparent; outline: 0; filter: none; border: .035em solid var(--state); }
  @container style(--motion:full) { :host(:is([power=on], [power=justOn])) h1::before { animation: lamp 3.6s ease-in-out infinite; } }
  @container style(--motion:full) { :host(:is([power=starting], [power=slow], [power=stopping])) h1::before { animation: lamp 1s ease-in-out infinite; } }
  .sec { margin-left: 14px; font-weight: var(--weight-regular); font-variant-numeric: tabular-nums; font-size: var(--font-size-28); letter-spacing: 0; color: var(--state); }
  .since { margin-top: 14px; min-height: 25px; font-size: var(--font-size-16); line-height: 1.5; color: var(--color-ink-muted); }
  .facts { margin-top: 0; min-height: 20px; font: var(--font-size-12) var(--font-family-mono); line-height: 1.6; color: var(--color-ink-faint); text-wrap: balance; }
  .notice, .error { margin-top: 12px; max-width: 520px; font-size: var(--font-size-14); line-height: 1.6; overflow-wrap: anywhere; }
  .notice { color: var(--color-accent); }
  .error { padding-left: 14px; border-left: 2px solid var(--color-danger); color: var(--color-danger); }

  /* the settings as one sentence */
  .say {
    margin-top: min(5.5vh, 56px); max-width: 520px; min-height: 1px; font-size: var(--font-size-20); line-height: 1.85; color: var(--color-ink-muted);
    text-wrap: pretty; transition: opacity .4s;
  }
  :host(:is([power=starting], [power=slow], [power=stopping])) .say:not(.keep) { opacity: .45; pointer-events: none; }
  .say .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  .say .word.changed { color: var(--color-accent); }
  .say b { color: var(--color-ink); font-weight: var(--weight-medium); }
  .say code { font: var(--weight-medium) var(--font-size-18) var(--font-family-mono); }
  /* a word and its mark never part: a mark alone could still start a line after the word's own box */
  .nb { display: inline-block; white-space: nowrap; }
  [slot=help] { display: block; }
  .manage { display: block; width: 100%; padding: var(--spacing-8) var(--spacing-12); border-radius: var(--radius-8); text-align: start; color: var(--color-ink-muted); }
  .manage:hover { background: var(--color-line); color: var(--color-ink); }

  /* the buttons */
  .acts { margin-top: min(4.5vh, 46px); display: flex; flex-wrap: wrap; align-items: center; gap: 10px 26px; min-height: 48px; font-size: var(--font-size-16); }
  .acts .primary { height: auto; padding: 12px 26px; }
  .acts .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  .acts .quiet { font-weight: var(--weight-medium); }
  .acts a { text-decoration: none; }
  .note { flex-basis: 100%; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); }
  .note.changed { color: var(--color-accent); opacity: .85; }

  /* the output of the run on show */
  .runline { display: flex; gap: 18px; align-items: center; height: 0; overflow: hidden; opacity: 0; font-size: var(--font-size-13); color: var(--color-ink-muted);
    transition: opacity .3s, height .3s var(--ease-out); }
  .runline.on { height: 30px; opacity: 1; }
  .runline .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  :is(awiw-log-view, awiw-core-steps) { flex: 0 1 auto; min-height: 0; }

  /* past runs */
  .runs { grid-area: 3 / 1 / 4 / 3; min-width: 0; padding: 40px 0 30px; }
  .rhead { display: flex; justify-content: space-between; align-items: center; gap: 24px; font-size: var(--font-size-13); }
  .rinfo { flex: 1; min-width: 0; height: 22px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--color-ink-muted); }
  .rinfo b { color: var(--color-ink); font-weight: var(--weight-medium); }
  .rhead a { text-decoration: none; }
  .ticks { display: flex; align-items: flex-end; gap: 5px; height: 62px; margin-top: 6px; padding-bottom: 22px; box-sizing: content-box; }
  .tick { position: relative; flex: 1 1 7px; max-width: 13px; min-width: 3px; height: 100%; display: flex; align-items: flex-end; }
  .tick i { display: block; width: 100%; min-height: 6px; border-radius: var(--radius-4); background: var(--color-raised-3); transition: background var(--duration-fast), height .5s var(--ease-out); }
  .tick:hover i { background: var(--color-ink-muted); }
  .tick.selected i { background: var(--color-ink); }
  .tick.interrupted i { background: var(--color-progress); }
  .tick.failed i { background: var(--color-danger); }
  .tick.not-ready i { background: transparent; border: 1.5px solid var(--color-ink-faint); }
  .tick.current i { background: var(--color-accent); }
  :host(:is([power=off], [power=failed])) .tick.current i { background: var(--color-ink-subtle); }
  .tick.day-start { margin-left: 26px; }
  .tick[data-day]::before {
    content: attr(data-day); position: absolute; left: 0; top: 100%; margin-top: 5px; white-space: nowrap;
    font-size: var(--font-size-11); color: var(--color-ink-faint);
  }

  /* a question asked on the page */
  .ask { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); width: max-content; max-width: min(720px, 90%); }

  /* a remote ComfyUI: the state, what can be done, no settings */
  .plain { position: relative; padding: max(16vh, 110px) var(--pad-right) 0 var(--pad-left); max-width: calc(640px + var(--pad-left)); }
  .plain .since { margin-top: 14px; }
  .remote { margin-top: 34px; font-size: var(--font-size-14); line-height: 1.7; color: var(--color-ink-muted); }
  .remote h3 { margin-bottom: 8px; font-size: var(--font-size-18); color: var(--color-ink); }
  .plain .acts .primary { padding: 12px 26px; }

  @media (max-width: 1400px) {
    h1 { font-size: var(--font-size-44); }
    .sec { font-size: var(--font-size-18); }
    .say code { font-size: var(--font-size-14); }
    .say { font-size: var(--font-size-18); line-height: 1.8; }
    .acts { font-size: var(--font-size-14); }
  }
  @media (max-height: 780px) {
    .top { top: 14px; }
    .runs { padding: 18px 0; }
    .say, .acts { margin-top: 3vh; }
    .ticks { height: 44px; }
  }
  @keyframes room { from { transform: translate3d(-2%, -1.5%, 0) scale(1); } to { transform: translate3d(2.5%, 2%, 0) scale(1.08); } }
  @keyframes lamp { 50% { opacity: .55; } }
  @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
`;
