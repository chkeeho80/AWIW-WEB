// The article's writing page: the cover, the title and the words in the middle, the contents left, what goes with it right,
// and the boards over the text (the format bar, the "/" menu, the block gutter).
import { css } from 'lit';

export const letterStyles = css`
  .sd-doc { position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none; }
  .sd-article { width: var(--wide); margin-left: var(--at); padding: 96px 0 200px; }
  .sd-cover { display: block; width: 100%; border-radius: var(--radius-8); overflow: hidden; }
  .sd-cover img { display: block; width: 100%; height: auto; max-height: 440px; aspect-ratio: 850 / 440; object-fit: cover; }
  .sd-cover.is-empty { padding: 40px 0; color: var(--color-ink-muted); text-align: left; transition: color .2s; }
  .sd-cover.is-empty b { display: block; font-size: var(--font-size-24); font-weight: var(--weight-bold); } .sd-cover.is-empty span { color: var(--color-studio-faint); }
  .sd-cover.is-empty:hover:not(:disabled) { color: var(--color-ink); }
  .sd-covercap { display: flex; gap: 20px; margin-top: 10px; font-size: var(--font-size-14); }
  .sd .sd-arttitle { display: block; width: 100%; margin-top: 30px; padding: 0; border: 0; outline: 0; background: none; color: var(--color-ink); font: inherit; font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.035em; line-height: 1.2; resize: none; overflow: hidden; }
  .sd-surface { position: relative; margin-top: 26px; }
  .sd-gutter { position: absolute; left: -62px; z-index: var(--layer-letter-gutter); display: flex; gap: 2px; }
  .sd-gutter button { width: 24px; height: 30px; border-radius: var(--radius-6); color: var(--color-studio-faint); font-size: var(--font-size-18); line-height: 1; }
  .sd-gutter [draggable] { cursor: grab; }
  .sd-landing { position: absolute; left: 0; right: 0; height: 2px; border-radius: var(--radius-6); background: var(--color-accent); pointer-events: none; }
  .sd-gutter button:hover { background: var(--color-line-strong); color: var(--color-ink); }
  .sd-bar-format { position: absolute; z-index: var(--layer-letter-format); display: flex; align-items: center; padding: 6px; border-radius: var(--radius-14); background: var(--color-raised-3); box-shadow: var(--shadow-letter-board); }
  .sd-fmain { display: flex; }
  .sd-fb, .sd-fmore > summary { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-radius: var(--radius-8); color: var(--color-ink); font-size: var(--font-size-15); font-weight: var(--weight-medium); white-space: nowrap; }
  .sd-fb:hover:not(:disabled), .sd-fmore > summary:hover { background: var(--color-line-strong); }
  .sd-fb[aria-pressed=true] { color: var(--color-accent); }
  .sd-fmore { position: relative; } .sd-fmore > summary { list-style: none; cursor: pointer; color: var(--color-ink-muted); } .sd-fmore > summary::-webkit-details-marker { display: none; }
  .sd-fmore > div { position: absolute; right: -6px; top: calc(100% + 12px); z-index: var(--layer-letter-more); width: 210px; padding: 6px; border-radius: var(--radius-14); background: var(--color-raised-3); box-shadow: var(--shadow-letter-board); }
  .sd-fmore > div .sd-fb { width: 100%; }
  .sd-blockmenu { position: absolute; left: -62px; z-index: var(--layer-letter-menu); width: 220px; padding: 6px; border-radius: var(--radius-14); background: var(--color-raised-3); box-shadow: var(--shadow-letter-board); }
  .sd-blockmenu .sd-fb { width: 100%; font-weight: var(--weight-regular); }
  .sd-blockmenu .icon { width: 16px; height: 16px; filter: invert(1); opacity: .6; }
  .sd-outline { position: absolute; left: var(--left); top: 34%; max-height: 50%; overflow: hidden auto; scrollbar-width: none; }
  .sd-outline small { color: var(--color-studio-faint); font-size: var(--font-size-14); font-weight: var(--weight-medium); }
  .sd-outline button { display: block; max-width: 100%; margin-top: 9px; overflow: hidden; text-overflow: ellipsis; color: var(--color-studio-faint); font-size: var(--font-size-15); font-weight: var(--weight-medium); text-align: left; white-space: nowrap; }
  .sd-outline button[data-level="3"] { padding-left: 14px; }
  .sd-outline button:is(:hover, [aria-current=true]) { color: var(--color-ink); }
  .sd-meta { position: absolute; right: 60px; top: 84px; bottom: 30px; display: grid; align-items: center; overflow: hidden auto; scrollbar-width: none; }
  .sd-meta > div { min-width: 0; padding: 4px; } .sd-meta h5:first-child { margin-top: 0; } .sd-meta h5 { margin-top: 24px; } .sd-meta .sd-tags { margin-top: 4px; }
  .sd-choice { display: flex; flex-wrap: wrap; gap: 3px 17px; margin-top: 6px; color: var(--color-studio-faint); }
  .sd-choice button { color: var(--color-studio-faint); font-weight: var(--weight-medium); } .sd-choice button:hover:not(:disabled) { color: var(--color-ink-muted); }
  .sd-choice button[aria-pressed=true] { color: var(--color-ink); }
  .sd-choice .is-quiet { font-weight: var(--weight-regular); }
  .sd-suggest { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 6px; font-size: var(--font-size-15); } .sd-suggest span { color: var(--color-studio-faint); }
  .sd-template { max-height: 220px; margin-top: 12px; padding: 14px 20px; border-radius: var(--radius-12); overflow: auto; scrollbar-width: thin; background: var(--color-line); color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 1.65; }
`;
