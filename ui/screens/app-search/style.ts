import { css } from 'lit';

/** A dark sheet in the middle of the page, beside the side menu. What is found are plain lines that light. */
export const searchStyles = css`
  :host { display: contents; }
  button { padding: 0; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
  dialog {
    position: fixed; inset: 0; margin: auto; translate: calc(var(--sidebar-width, 0px) / 2) -4dvh;
    width: min(640px, calc(var(--awiw-viewport-width, 100vw) - var(--sidebar-width, 0px) - 48px)); max-height: calc(var(--awiw-viewport-height, 100dvh) * .72);
    padding: 0; border: 0; border-radius: var(--radius-12); overflow: hidden;
    background: var(--create-surface); color: var(--color-ink); box-shadow: var(--shadow-app-search);
  }
  dialog[open] { display: flex; flex-direction: column; }
  dialog::before { content: ''; position: absolute; left: 0; top: 22px; bottom: 22px; width: 2px; border-radius: var(--radius-2); background: var(--beam-app-search); opacity: .8; }
  dialog::backdrop { background: var(--color-app-search-veil); backdrop-filter: blur(3px); }
  .icon { display: block; flex: none; background: currentcolor; mask: var(--icon) center / contain no-repeat; }
  .ask { flex: none; display: flex; align-items: center; gap: 14px; padding: 20px 22px 14px 28px; }
  label { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; }
  label .icon { width: 19px; height: 19px; opacity: .55; }
  input {
    flex: 1; min-width: 0; height: 40px; padding: 0; border: 0; background: none; color: inherit;
    font: inherit; font-size: var(--font-size-20); font-weight: var(--weight-light); letter-spacing: -.01em;
  }
  /* The line being typed on is the only one: the caret says it. */
  input:focus-visible { outline: 0; }
  input::placeholder { color: var(--color-menu-quiet); }
  input::-webkit-search-cancel-button { display: none; }
  .close { flex: none; height: 26px; padding: 0 10px; border-radius: var(--radius-pill); background: var(--color-menu-line); color: var(--color-menu-word); font-size: var(--font-size-11-5); transition: color .14s, background .14s; }
  .close:hover { color: var(--color-ink); background: var(--color-menu-track); }
  .results { overflow: auto; padding: 0 12px 16px 14px; scrollbar-width: thin; }
  h3 { margin: 14px 14px 4px; font-size: var(--font-size-10-5); font-weight: 500; line-height: 1.5; letter-spacing: .16em; text-transform: uppercase; color: var(--color-menu-quiet); }
  p { margin: 0; padding: 18px 14px 8px; color: var(--color-menu-word); }
  .line {
    position: relative; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 36px; padding: 4px 14px; border-radius: var(--radius-10);
    color: var(--color-menu-word); font-size: var(--font-size-14-5); line-height: 1.5; text-align: start; text-decoration: none; outline: 0; transition: color .14s;
    & span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    & small { flex: none; margin-left: auto; color: var(--color-menu-quiet); font-size: var(--font-size-12); white-space: nowrap; }
    & img { flex: none; width: 34px; height: 42px; object-fit: cover; border-radius: var(--radius-6); }
    & .icon { width: 22px; height: 22px; margin: 0 6px; opacity: .6; }
    &:is(:hover, :focus-visible) { color: var(--color-ink); }
    &:is(:hover, :focus-visible) span { translate: 3px 0; }
    &:focus-visible::before { content: ''; position: absolute; left: 0; top: calc(50% - 8px); width: 2px; height: 16px; border-radius: var(--radius-2); background: var(--color-accent); box-shadow: var(--shadow-glow-accent); }
  }
  @container style(--motion:full) {
    dialog[open] { animation: arrive .2s cubic-bezier(.2, .8, .2, 1); }
    .line span { transition: translate .16s ease-out; }
  }
  @keyframes arrive { from { opacity: 0; transform: translateY(10px) scale(.985); } }
`;
