// Rows on one thread: seconds, a dot, a title, then marks or a few words, and lines of text under a row. The start-up
// output (log-view.ts) and the steps of a ComfyUI update (screens/comfy-launcher/steps.ts) are drawn with it.
// Columns: seconds (right-aligned) · the dot on the thread · title · marks · count. A section says its state in
// data-state (live, …); the thread's length comes from --thread, the row height from the screen (--log-row).
import { css } from 'lit';

export const thread = css`
  .scroll {
    flex: 0 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none;
    mask-image: linear-gradient(var(--color-ink) 0, var(--color-ink) calc(100% - 36px), transparent);
    transition: opacity var(--duration-slow);
  }
  .scroll { --focus-gap: -2px; }
  .inner { position: relative; display: grid; grid-template-columns: 56px 40px max-content minmax(0, 1fr) auto; align-content: start; padding: 6px 0 56px; }
  .thread { position: absolute; left: 75px; top: calc(6px + var(--row) / 2); width: 1px; height: var(--thread, 0px); background: linear-gradient(var(--color-line-strong), var(--color-line)); }
  section, .row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
  .row { align-items: center; height: var(--row); width: 100%; text-align: start; white-space: nowrap; }
  .offset { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-faint); text-align: right; }
  .dot { position: relative; justify-self: start; margin-left: 15px; width: 9px; height: 9px; border-radius: 50%; background: var(--color-accent); transition: background var(--duration-slow), outline-color var(--duration-slow); }
  section[data-state=live] .dot { outline: 5px solid color-mix(in srgb, var(--color-accent) 18%, transparent); }
  @container style(--motion:full) { section[data-state=live] .dot { animation: beat 1s ease-in-out infinite; } }
  .title { padding-right: 28px; font-size: var(--font-size-16); font-weight: var(--weight-medium); color: var(--color-ink); transition: color var(--duration-fast); }
  /* Newest marks at the right; when they do not fit, the oldest go off the left edge. Marks stand on 74% of the row. */
  .marks { display: flex; flex-direction: row-reverse; justify-content: safe flex-end; align-items: flex-end; gap: 2px; align-self: start;
    height: calc(var(--row) * .74); overflow: hidden; min-width: 0; }
  .marks i { flex: none; width: 4px; height: calc(5px + var(--long) * (var(--row) * .5 - 5px)); background: var(--color-ink-subtle); }
  .marks i.warning { background: var(--color-progress); }
  .marks i.error { background: var(--color-danger); }
  .marks i.success { background: var(--color-accent); }
  .marks i.system { background: var(--color-ink-muted); }
  .lines { grid-column: 3 / -1; min-width: 0; padding: 0 12px 8px 0; }
  .line { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font: var(--font-size-12) var(--font-family-mono); line-height: 21px; color: var(--color-ink-muted); user-select: text; }
  @container style(--motion:full) { .line.in { animation: arrive .35s ease-out; } }
  .line.warning { color: var(--color-progress); }
  .line.error { color: var(--color-danger); }
  .line.success { color: var(--color-accent); }
  .line.system { color: var(--color-ink); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 26px; min-height: 40px; padding: 4px 0 0 96px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .tools > span { display: flex; align-items: center; gap: 22px; }
  .tools .word { font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .tools .word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  @keyframes beat { 50% { outline-width: 9px; outline-color: transparent; } }
  @keyframes arrive { from { opacity: 0; filter: blur(3px); } }
`;
