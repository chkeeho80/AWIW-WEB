// The looks of the custom nodes screen: a line above, and under it every pack with what it does, written as large as the
// room allows; the one pointed at opens where it stands and a soft light goes to it. Laid out for 1920 × 1000 and drawn
// larger or smaller as a whole (nodes.ts, measureRoom); where each one stands is worked out in wall.ts.
import { css } from 'lit';

export const nodeStyles = css`
  h1, p { margin: 0; font: inherit; } a { color: inherit; text-decoration: none; }
  :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; } :where(button.bare:disabled) { opacity: .4; cursor: default; }
  :host { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-stage); isolation: isolate; word-break: keep-all; }
  .stage { position: absolute; left: 0; top: 0; overflow: hidden; font-size: var(--font-size-node-fact); color: var(--color-ink-muted); }
  .glow { position: absolute; left: -850px; top: -380px; width: 1700px; height: 760px; border-radius: 50%; pointer-events: none; background: radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 11%, transparent), transparent); transform: translate(var(--light-x, 800px), var(--light-y, 500px)); transition: transform 1.1s var(--ease-board), opacity .8s; }
  .glow.amber { opacity: 0; background: radial-gradient(closest-side, color-mix(in srgb, var(--color-progress) 15%, transparent), transparent); } .wrong .glow { opacity: 0; } .wrong .glow.amber { opacity: 1; }
  header { position: absolute; left: var(--left); right: 56px; top: 24px; height: 36px; display: flex; justify-content: space-between; align-items: center; z-index: var(--layer-node-top); font-size: var(--font-size-14); } header > button:hover { color: var(--color-ink); }
  header button, .bar button, .acts > *, .facts button, footer :is(button, a, label) { transition: color var(--duration-fast); }

  /* the line above */
  .bar { position: absolute; left: var(--left); right: 90px; top: 78px; display: grid; gap: 14px; } .bar > div { min-height: 52px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 34px; }
  .q { flex: none; width: 440px; height: 50px; padding: 0 20px; border: 0; border-radius: var(--radius-16); outline: 0; background: color-mix(in srgb, var(--color-ink) 6%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-16); transition: background var(--duration-fast); } .q:hover { background: color-mix(in srgb, var(--color-ink) 9%, transparent); } .q:focus { background: color-mix(in srgb, var(--color-ink) 12%, transparent); } .q::placeholder { color: var(--color-ink-subtle); } .q::-webkit-search-cancel-button { opacity: .5; filter: grayscale(1) invert(1); cursor: pointer; }
  .bar .good { color: var(--color-accent); } .bar .bad { color: var(--color-progress); } .bar p.good, .bar p.bad, .find b { font-weight: var(--weight-medium); } .bar button:not(.lead) { color: var(--color-ink-muted); } .bar p button:not(.lead) { margin-left: 14px; color: var(--color-ink); } .bar button:not(.lead):enabled:hover { color: var(--color-ink); }
  .find b { margin-left: 6px; font-variant-numeric: tabular-nums; color: var(--color-ink); } .bar .find.on, .find.on b, .bar button.go:enabled { color: var(--color-accent); }
  .bar .note { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; } .note.bad { font-size: var(--font-size-21); line-height: 1.45; } .note .lead { padding: 9px 20px; font-size: var(--font-size-node-fact); }
  h1 { font-size: var(--font-size-node-3); font-weight: var(--weight-medium); line-height: 1.3; letter-spacing: -.024em; color: var(--color-ink); text-wrap: pretty; overflow-wrap: anywhere; } .none h1.bad { color: var(--color-progress); }
  .lead { padding: 12px 26px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-medium); line-height: 1.3; } .lead:hover:enabled { filter: brightness(1.08); }

  /* nothing here, or not read yet */
  .none { position: absolute; left: var(--left); right: 90px; top: 34%; } .none h1 { font-size: var(--font-size-node-1); letter-spacing: -.03em; } .none h1 span { color: color-mix(in srgb, var(--color-ink) 50%, transparent); } .none .q { display: block; width: 720px; height: 64px; margin-top: 40px; font-size: var(--font-size-20); } .none .lead { margin-top: 34px; }
  .wait { animation: wait var(--duration-breath) ease-in-out infinite alternate; } @keyframes wait { to { opacity: .55; } }

  /* the packs */
  .probe { visibility: hidden; pointer-events: none; height: 0; } .probe .line { transition: none; } .gone { pointer-events: none; }
  .wall { position: absolute; left: calc(var(--left) - 8px); padding-left: 8px; overflow: hidden auto; scrollbar-width: none; --at: 1em; --long: .66em; }
  .s1 { --large: var(--font-size-node-1); } .s2 { --large: var(--font-size-node-2); } .s3 { --large: var(--font-size-node-3); } .s4 { --large: var(--font-size-node-4); } .s5 { --large: var(--font-size-node-5); } .s6 { --large: var(--font-size-23); } .s7 { --large: var(--font-size-18); }
  .mid { --at: .78em; --opened: var(--font-size-node-4); } .many { --at: .88em; --opened: var(--font-size-node-5); }
  .it { position: absolute; left: 8px; top: 0; transition: opacity var(--duration-base); } .it[data-set] { transition: transform .5s var(--ease-board), opacity var(--duration-base); }
  .hd { display: block; width: 100%; cursor: pointer; } [data-set] > .hd { transition: transform .5s var(--ease-board); }
  .line { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--large); line-height: 1.34; letter-spacing: -.02em; color: color-mix(in srgb, var(--color-ink) 50%, transparent); transition: font-size .5s var(--ease-board); }
  .line b { margin-right: .42em; font-weight: var(--weight-medium); color: color-mix(in srgb, var(--color-ink) 86%, transparent); } .line b, .say { transition: color var(--duration-base), opacity var(--duration-base); } .say { font-size: var(--at); }
  .line small { margin-right: 1em; vertical-align: .12em; font-size: var(--font-size-node-tag); letter-spacing: 0; color: var(--color-ink-subtle); } .line small.new { color: var(--color-accent); }
  .off :is(.line b, .say) { color: var(--color-ink-faint); } .bad :is(.line b, .say) { color: var(--color-progress); } .good .say { color: var(--color-accent); }
  .busy { display: inline-block; width: 8px; height: 8px; margin-right: .7em; vertical-align: .14em; border-radius: 50%; background: var(--color-accent); animation: busy 1s ease-in-out infinite; } @keyframes busy { 50% { opacity: .25; } }
  .on .it:not(.open) { opacity: .42; } .alone .it:not(.open) { opacity: 0; pointer-events: none; }
  .it.open { z-index: var(--layer-node-open); } .open:not(.bad) .line b, .open:not(.bad, .good) .say { color: var(--color-ink); }
  .open .line { font-size: var(--opened, var(--large)); text-overflow: clip; } .few .open .line, .alone .open .line { white-space: normal; text-wrap: pretty; overflow-wrap: anywhere; } .alone .open .line { font-size: var(--font-size-node-2); --at: 1em; } :is(.few, .alone) .open.long .say { font-size: var(--long); }
  .wall:not(.few, .alone) .open .say { opacity: 0; }

  /* what the opened one says */
  .bd { position: absolute; left: 0; right: 0; top: 0; pointer-events: none; opacity: 0; transition: opacity var(--duration-fast); font-size: var(--font-size-18); } .open > .bd { pointer-events: auto; opacity: 1; transition: opacity var(--duration-base) .08s; } .alone .bd { padding-bottom: 24px; } :is(.mid, .many):not(.alone) .bd { font-size: var(--font-size-15); }
  .full { margin-bottom: 10px; font-size: var(--font-size-24); font-weight: 500; line-height: 1.42; letter-spacing: -.016em; text-wrap: pretty; overflow-wrap: anywhere; color: var(--color-ink); } .many .full { font-size: var(--font-size-20); } .full.good { color: var(--color-accent); } .full.bad { color: var(--color-progress); }
  .orig { max-width: 1200px; margin-bottom: 10px; font-size: var(--font-size-20); line-height: 1.5; overflow-wrap: anywhere; } .many .orig { font-size: var(--font-size-16); }
  .facts { line-height: 1.7; } .facts p:empty { display: none; } .facts b { font-weight: var(--weight-medium); color: var(--color-ink); } .facts button { margin-left: 18px; font-weight: 500; color: var(--color-ink); } .facts button:first-child { margin-left: 0; } .facts button:hover:enabled { color: var(--color-accent); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 1.5em; margin-top: 14px; } .acts > :not(.lead):not(:disabled):hover { color: var(--color-ink); } :is(.mid, .many):not(.alone) .acts .lead { padding: 9px 20px; } .acts > .sure { color: var(--color-progress); }
  .kids { columns: 5; column-gap: 40px; margin: 12px 0 22px; line-height: 1.95; } .kids.one { columns: 1; font-size: var(--font-size-node-5); } .kids span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .kids .use { color: var(--color-ink); font-weight: var(--weight-medium); }
  .versions { margin: 6px 0 18px; } .versions div { display: grid; grid-template-columns: 220px 160px minmax(0, 1fr) auto; gap: 20px; align-items: baseline; max-width: 1300px; padding: 11px 0; } .versions b { font-size: var(--font-size-node-4); font-weight: var(--weight-medium); letter-spacing: -.02em; color: var(--color-ink); } .versions p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .versions em { font-style: normal; } .versions button { color: var(--color-accent); }
  pre { margin: 10px 0 18px; font: var(--font-size-15) var(--font-family-mono); line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }

  footer { position: absolute; left: var(--left); right: 56px; bottom: 26px; display: flex; gap: 34px; font-size: var(--font-size-14); color: var(--color-ink-subtle); } footer :is(button, a, label) { color: var(--color-ink-muted); cursor: pointer; } footer span :is(button, label) { margin-left: 6px; } footer :is(button:enabled, a, label):hover { color: var(--color-ink); } footer .drop { margin-left: auto; } footer input { position: absolute; width: 1px; height: 1px; opacity: 0; } label:focus-within { outline: var(--focus-outline); outline-offset: var(--focus-gap); }
  .alert { position: absolute; left: 0; right: 0; bottom: 58px; text-align: center; font-size: var(--font-size-15); color: var(--color-progress); }
  @container style(--motion:reduced) { *, *::before, *::after { animation: none; transition: none; } }
`;
