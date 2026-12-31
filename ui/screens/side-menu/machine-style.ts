import { css } from 'lit';
import { glass } from './glass.ts';

export const machineStyles = [glass, css`
  :host { line-height: 1.5; }
  a { font: inherit; color: inherit; text-decoration: none; cursor: pointer; }
  b { font-weight: var(--weight-regular); }
  :host { --focus-gap: -5px; }
  :focus-visible { border-radius: var(--radius-14); }
  .ring { position: relative; display: block; flex: none; width: 36px; height: 36px; }
  .ring svg { display: block; rotate: -90deg; }
  circle { fill: none; stroke-width: 2; stroke: var(--color-menu-track); }
  .used { stroke: var(--color-menu-value); stroke-linecap: round; transition: stroke-dashoffset .6s cubic-bezier(.2, .8, .2, 1), stroke .4s; }
  .is-high .used { stroke: var(--color-progress); }
  .is-full .used { stroke: var(--color-menu-full); }
  .ring b { position: absolute; inset: 0; display: grid; place-items: center; font-size: var(--font-size-11); color: var(--color-menu-value); font-variant-numeric: tabular-nums; }
  .summary { display: flex; flex-direction: column; justify-content: center; min-width: 0; white-space: nowrap; }
  .summary b, .comfy { font-size: var(--font-size-13-5); }
  .summary small { font-size: var(--font-size-12); color: var(--color-menu-word); }
  .plug { flex: none; width: 18px; height: 18px; background: var(--color-menu-off); mask: url('/public/icons/plug-zap.svg') center / contain no-repeat; transition: background .3s, filter .3s; }
  .is-on .plug { background: var(--color-accent); filter: drop-shadow(var(--shadow-menu-plug)); }
  .comfy { display: flex; align-items: center; white-space: nowrap; }
  .copy { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
  .copy small { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--font-size-13); color: var(--color-menu-word); }
  .is-on small { color: var(--color-accent); }
  dl { margin: 0; }
  dl div { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 20px; font-size: var(--font-size-12); }
  dt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-menu-word); }
  dd { margin: 0; color: var(--color-menu-value); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .is-high dd { color: var(--color-progress); }
  .is-full dd { color: var(--color-menu-full); }
  select { display: block; width: 100%; height: 26px; margin-top: 6px; padding: 0 8px; border: 0; border-radius: var(--radius-8); background: var(--color-menu-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-12); }
  option { background: var(--color-menu-drawer); }
  .note { display: block; margin-top: 4px; font-size: var(--font-size-12); line-height: 18px; color: var(--color-menu-word); }
  .is-tight { color: var(--color-progress); }
  .said { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  /* ---------- the island ---------- */
  :host(:not([narrow])) {
    & .island { position: relative; width: 52px; height: 86px; border-radius: var(--radius-menu); overflow: hidden; transition: width .28s cubic-bezier(.2, .8, .2, 1), height .28s cubic-bezier(.2, .8, .2, 1); }
    & .is-lined { width: 256px; }
    & .is-open { width: 256px; height: var(--opened); }
    & slot::slotted(*) { position: absolute; left: 0; top: 0; width: 256px; height: 52px; }
    & .ring { position: absolute; left: 8px; top: 8px; pointer-events: none; }
    & .summary { position: absolute; left: 60px; top: 0; height: 52px; pointer-events: none; }
    & .details { position: absolute; left: 60px; top: 92px; width: 180px; }
    & .comfy { position: absolute; left: 0; right: 0; top: 52px; height: 34px; }
    & .copy { margin: 0 16px 0 60px; }
    & .plug { position: absolute; left: 17px; top: 8px; }
    & .summary, & .details, & .copy { opacity: 0; transition: opacity .16s; }
    & .is-open :is(.summary, .details, .copy), & .is-lined .copy { opacity: 1; transition-delay: .08s; }
    & .pc:focus-visible { outline: none; }
    & .pc:focus-visible .ring { outline: var(--focus-outline); border-radius: 50%; }
  }
  /* While work runs a wide light goes slowly round the edge and shines into the glass. */
  .round { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity .3s; }
  @container style(--motion:full) { .round { animation: round 5.5s linear infinite; } }
  .round.is-shown { opacity: 1; }
  .round i { position: absolute; inset: 0; filter: blur(5px); opacity: .5; }
  .round i::before, .round::after { content: ''; position: absolute; background: conic-gradient(from var(--menu-turn), var(--menu-round)); mask: linear-gradient(var(--color-ink) 0 0) content-box exclude, linear-gradient(var(--color-ink) 0 0); }
  .round i::before { inset: -5px; padding: 9px; border-radius: var(--radius-pill); }
  .round::after { inset: 0; padding: 1.3px; border-radius: var(--radius-menu); }
  @keyframes round { to { --menu-turn: 360deg; } }

  /* ---------- the drawer: one under the other ---------- */
  :host([narrow]) {
    & .island { display: flex; flex-direction: column; gap: 10px; background: none; backdrop-filter: none; box-shadow: none; }
    & .comfy { gap: 12px; }
    & .pc { display: grid; grid-template-columns: 36px minmax(0, 1fr); column-gap: 12px; }
    & .details { grid-column: 1 / -1; margin-top: 8px; }
  }

  :host-context([data-motion=reduced]) :is(.island, .used, .round) { transition: none; animation: none; }
  :host-context([data-motion=reduced]) .round { --menu-round: var(--color-accent), var(--color-accent); }
  :host-context([data-motion=reduced]) .round.is-shown { opacity: .45; }
`];
