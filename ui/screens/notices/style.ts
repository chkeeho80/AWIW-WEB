import { css } from 'lit';

export const noticeStyles = css`
  :host {
    position: fixed; inset: auto 16px var(--floor, 16px) auto; width: min(360px, calc(var(--awiw-viewport-width, 100vw) - 32px)); height: auto;
    max-height: calc(var(--awiw-viewport-height, 100dvh) - var(--floor, 16px) - 24px);
    margin: 0; padding: 0; border: 0; background: none; overflow: auto; scrollbar-width: thin; pointer-events: none;
  }
  :host(:popover-open) { display: flex; flex-direction: column; gap: 8px; }
  :host(:not(:popover-open)) { display: none; }
  .notice {
    flex: none; display: grid; grid-template-columns: 18px minmax(0, 1fr) 24px; gap: 10px; align-items: start; padding: 12px 10px 12px 12px;
    border: 1px solid var(--color-notice-line); border-radius: var(--radius-8); background: var(--create-panel); box-shadow: var(--shadow-notice); pointer-events: auto;
  }
  svg { width: 18px; height: 18px; margin-top: 1px; fill: none; stroke: var(--color-menu-word); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .is-success svg { stroke: var(--color-success); }
  .is-error svg { stroke: var(--color-danger); }
  p { margin: 0; font-size: var(--font-size-12); font-weight: 500; line-height: 20px; overflow-wrap: anywhere; }
  button { display: grid; place-items: center; width: 24px; height: 24px; margin: -2px 0; padding: 0; border: 0; border-radius: var(--radius-4); background: none; color: var(--color-menu-word); font: inherit; font-size: var(--font-size-20); line-height: 1; cursor: pointer; }
  button:hover { color: var(--color-ink); background: var(--color-menu-line); }
  details { margin-top: 5px; color: var(--color-menu-word); font-size: var(--font-size-11); }
  summary { width: fit-content; cursor: pointer; }
  details p { max-height: 180px; margin: 8px 0 0; padding-right: 4px; overflow: auto; scrollbar-width: thin; font-size: inherit; font-weight: inherit; line-height: 1.6; white-space: pre-wrap; }
  .leaving { opacity: 0; pointer-events: none; }
  @container style(--motion:full) {
    .notice { transition: opacity 160ms, translate 160ms; animation: arrive 160ms ease-out; }
    .leaving { translate: 0 6px; animation: none; }
  }
  @keyframes arrive { from { opacity: 0; translate: 0 6px; } }
`;
