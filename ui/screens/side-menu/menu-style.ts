import { css } from 'lit';
import { glass } from './glass.ts';

export const menuStyles = [glass, css`
  :host { position: sticky; top: 0; left: 0; z-index: var(--layer-menu); height: var(--awiw-viewport-height, 100dvh); line-height: 1.5; }
  /* A low window keeps the menu in a column of its own beside the page (ui/screens/app-shell/page.css). */
  @media (max-height: 859.98px) { :host { z-index: var(--layer-menu-column); } }
  a, button { font: inherit; color: inherit; text-decoration: none; cursor: pointer; }
  button { padding: 0; border: 0; background: none; text-align: start; }
  :host { --focus-gap: -5px; }
  :focus-visible { border-radius: var(--radius-14); }
  .icon { display: block; flex: none; width: 18px; height: 18px; opacity: .62; background: currentcolor; mask: var(--icon) center / contain no-repeat; transition: opacity .14s; }
  .item { position: relative; display: flex; align-items: center; color: var(--color-menu-word); transition: color .14s; }
  .item .icon { background: var(--color-menu-icon); }
  .item:hover { color: var(--color-ink); }
  .item:hover .icon, .item[aria-current] .icon { opacity: 1; }
  .item[aria-current] { color: var(--color-ink); }
  .item[aria-current] .icon { background: var(--color-accent); }
  .brand { flex: none; display: flex; align-items: center; }
  .brand img { height: auto; pointer-events: none; }
  kbd { font: inherit; font-size: var(--font-size-11); color: var(--color-menu-quiet); white-space: nowrap; }
  .sections, .tools { display: flex; flex-direction: column; }
  .caption { margin: 0; }

  /* ---------- the island ---------- */
  :host(:not([narrow])) {
    & .dock {
      position: absolute; left: 10px; top: calc(50% - 50px); translate: 0 -50%; width: 52px; max-height: calc(100% - 128px); padding: 8px 0;
      display: flex; flex-direction: column; overflow: hidden; border-radius: var(--radius-menu);
    }
    & .brand { justify-content: center; height: 34px; margin-bottom: 2px; }
    & .brand img { opacity: .92; transition: opacity .14s; }
    & .brand:hover img { opacity: 1; }
    & .item { flex: none; justify-content: center; width: 52px; height: 38px; }
    & .caption { flex: none; height: 8px; }
    & .sections { flex: 0 1 auto; min-height: 0; overflow: hidden auto; scrollbar-width: none; overscroll-behavior-y: contain; }
    & .tools { position: relative; flex: none; margin-top: 7px; padding-top: 7px; }
    & .tools::before { content: ''; position: absolute; left: 16px; right: 16px; top: 0; height: 1px; background: var(--color-menu-line); }
    & .new { position: absolute; right: 13px; top: 8px; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); box-shadow: var(--shadow-menu-dot); }
    & awiw-machine { position: absolute; left: 10px; bottom: 14px; }
  }
  .light { position: absolute; left: 10px; top: 0; width: 2px; height: 20px; border-radius: var(--radius-2); background: var(--color-accent); box-shadow: var(--shadow-menu-light); pointer-events: none; transition: translate .46s cubic-bezier(.3, 1.25, .4, 1); }
  /* While work runs a light climbs the island's edge. */
  .is-working::after { content: ''; position: absolute; left: 0; bottom: -80px; width: 2px; height: 80px; background: linear-gradient(to top, transparent, var(--color-accent), transparent); pointer-events: none; }
  @container style(--motion:full) { .is-working::after { animation: climb 2s cubic-bezier(.5, 0, .4, 1) infinite; } }
  @keyframes climb { from { bottom: -80px; } to { bottom: 100%; } }

  /* ---------- what comes out beside an icon ---------- */
  .beside { position: fixed; inset: auto; margin: 0; min-width: 150px; padding: 10px 0; border: 0; border-radius: var(--radius-18); color: var(--color-ink); overflow: hidden; }
  @container style(--motion:full) { .beside { animation: out .16s cubic-bezier(.2, .8, .2, 1); } }
  .beside p { display: flex; align-items: baseline; gap: 14px; margin: 0; padding: 2px 22px 6px 20px; font-size: var(--font-size-14-5); white-space: nowrap; }
  .beside p:only-child { padding-bottom: 2px; }
  .beside a { display: flex; align-items: center; height: 32px; padding: 0 22px 0 20px; color: var(--color-menu-page); white-space: nowrap; transition: color .14s, translate .16s ease-out; }
  .beside small { margin-left: auto; padding-left: 14px; color: var(--color-accent); font-size: var(--font-size-13); }
  .beside a:hover { color: var(--color-ink); translate: 3px 0; }
  .beside a[aria-current] { color: var(--color-ink); }
  @keyframes out { from { opacity: 0; translate: -8px 0; } }

  /* ---------- the drawer ---------- */
  :host([narrow]) { position: fixed; inset: 0; z-index: var(--layer-menu-drawer); visibility: hidden; transition: visibility 180ms; }
  :host([narrow][open]) { visibility: visible; transition: none; }
  .scrim { position: absolute; inset: 0; background: var(--color-menu-scrim); backdrop-filter: blur(2px); opacity: 0; cursor: default; transition: opacity 180ms; }
  :host([open]) .scrim { opacity: 1; }
  :host([narrow]) {
    & .body { position: absolute; inset: 0 auto 0 0; width: 232px; padding: 16px 12px; display: flex; flex-direction: column; background: var(--color-menu-drawer); border-inline-end: 1px solid var(--color-menu-line); translate: -100% 0; transition: translate 180ms; }
    & .dock { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--color-scrollbar) transparent; background: none; backdrop-filter: none; box-shadow: none; }
    & .is-working::after { display: none; }
    & .brand { height: 38px; margin: 0 0 12px 12px; }
    & .item { gap: 12px; width: 100%; min-height: 36px; padding: 0 12px; }
    & .sections, & .tools { gap: 2px; }
    & .tools { margin-top: 12px; }
    & kbd { margin-left: auto; }
    & .caption { padding: 14px 12px 4px; font-size: var(--font-size-10-5); letter-spacing: .14em; text-transform: uppercase; color: var(--color-menu-quiet); }
    & .pages { display: flex; flex-direction: column; padding-bottom: 6px; }
    & .pages a { display: flex; align-items: center; min-height: 30px; padding: 0 12px 0 42px; font-size: var(--font-size-13-5); color: var(--color-menu-quiet); }
    & .pages a:is(:hover, [aria-current]) { color: var(--color-ink); }
    & .new { margin-left: auto; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-11); }
    & awiw-machine { flex: none; margin-top: 12px; padding: 12px 12px 0; border-top: 1px solid var(--color-menu-line); }
  }
  :host([narrow][open]) .body { translate: 0; }

  :host-context([data-motion=reduced]) :is(.light, .beside, .beside a, .body, .scrim) { transition: none; animation: none; }
  :host-context([data-motion=reduced]) .is-working::after { display: none; }
`];
