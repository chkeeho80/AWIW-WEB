import { css } from 'lit';

export const workStyles = css`
  a { position: relative; display: flex; flex-direction: column; justify-content: center; height: 100%; color: inherit; text-decoration: none; cursor: pointer; }
  :host { --focus-gap: -5px; }
  a:focus-visible { border-radius: var(--radius-14); }
  .title, .stage { display: flex; gap: 6px; min-width: 0; line-height: 1.35; white-space: nowrap; }
  .title { font-size: var(--font-size-13-5); }
  .title b, .stage span { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: var(--weight-regular); }
  .title small { flex: none; font-size: inherit; color: var(--color-menu-word); }
  .stage { font-size: var(--font-size-12); color: var(--color-menu-word); }
  .stage em { flex: none; font-style: normal; color: var(--color-accent); font-variant-numeric: tabular-nums; }
  .track { position: relative; display: block; height: 1px; margin-top: 7px; background: var(--color-menu-track); }
  .track i { position: absolute; left: 0; top: -.5px; height: 2px; background: var(--color-accent); box-shadow: var(--shadow-glow-accent); transition: width .5s linear; }
  .is-moving i { width: 32%; }
  @container style(--motion:full) { .is-moving i { animation: sweep 1.5s ease-in-out infinite alternate; } }
  .is-waiting i { width: 100%; opacity: .25; box-shadow: none; }
  .is-late .track i { background: var(--color-progress); box-shadow: none; }
  @keyframes sweep { from { left: 0; } to { left: 68%; } }
  :host-context([data-motion=reduced]) .track i { animation: none; transition: none; }

  /* On the island the line hangs at the bottom edge. */
  :host-context([data-ui-viewport]:not([data-ui-viewport=mobile])) {
    & a { padding: 0 16px 0 60px; }
    & .track { position: absolute; left: 60px; right: 16px; top: 48px; margin: 0; }
  }
`;
