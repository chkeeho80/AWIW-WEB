// What every part and screen starts from. Shadow DOM keeps outside selectors out but not inherited values
// (font, colour, size, spacing between letters, line height, case, white space), so each host sets its own here.
import { css } from 'lit';

export const base = css`
  :host {
    display: block; box-sizing: border-box;
    font-family: var(--font-family-ui); font-size: var(--font-size-14); font-weight: var(--weight-regular); font-style: normal;
    line-height: var(--line-height-body); letter-spacing: normal; word-spacing: normal; color: var(--color-ink);
    text-transform: none; text-align: start; text-indent: 0; text-shadow: none; white-space: normal; cursor: auto;
  }
  /* The app's own "reduce motion" setting (ui/screens/app-shell/preferences.ts marks the page), not the system's. */
  :host-context([data-motion=reduced]) { --duration-fast: 0ms; --duration-base: 0ms; --duration-slow: 0ms; --duration-breath: 0ms; }
  /* Not "inherit": an explicit inherit makes every animation frame of a parent restyle its children too (Civitai search, 2026-12-20). */
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  :focus-visible { outline: var(--focus-outline); outline-offset: var(--focus-gap); }
  :where(a, button, summary):where(:focus-visible) { border-radius: var(--radius-6); }
`;

/** The same setting for motion that runs in script. */
export const motionReduced = () => document.documentElement.dataset.motion === 'reduced';

/** Every part event crosses shadow boundaries so the screen around it hears it. */
export function emit<T>(from: Element, name: string, detail?: T) {
  from.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
}

/** The focused element itself, looking into shadow roots (document.activeElement stops at the first host). */
export function deepFocus(): HTMLElement | null {
  let element = document.activeElement as HTMLElement | null;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement as HTMLElement;
  return element;
}
