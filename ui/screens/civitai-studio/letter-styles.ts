// The article's writing page: the cover, the title and the words in the middle, the contents left, what goes with it right,
// and the boards over the text (the format bar, the "/" menu, the block gutter).
import { css } from 'lit';

export const letterStyles = css`
  .sd-doc { position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none; }
  .sd-article { width: var(--wide); margin-left: var(--at); padding: 96px 0 200px; }
  .sd-doc.is-rest { -webkit-mask: linear-gradient(var(--color-ink) calc(100% - 200px), transparent); mask: linear-gradient(var(--color-ink) calc(100% - 200px), transparent); }
  .is-rest .letter-body, .sd-shown { min-height: 0; padding-bottom: 0; } .is-rest .sd-covercap { visibility: hidden; } .sd-shown { opacity: .6; }
  .is-rest .sd-rich:hover .letter-body > :not(:hover) { opacity: .5; }
  .sd[data-at=blank] .letter-body { min-height: 0; }
  .sd-caret { position: absolute; z-index: var(--layer-letter-gutter); width: 2px; border-radius: var(--radius-6); background: var(--color-accent); pointer-events: none; }
  .sd-doc :is(textarea, .letter-body) { caret-color: var(--color-accent); }
  .sd-lamp { position: absolute; left: calc(var(--at) - 420px); top: calc(33% - 560px); width: 1500px; height: 1200px; background: var(--studio-lamp); pointer-events: none; }
  .is-away { opacity: 0; visibility: hidden; }
  .sd-titles, .sd-start { position: absolute; right: 60px; width: var(--meta); top: 66px; bottom: 30px; z-index: var(--layer-studio-words); padding: 30px 0; overflow: hidden auto; scrollbar-width: none; display: grid; align-content: safe center;
    -webkit-mask: linear-gradient(transparent, var(--color-ink) 30px calc(100% - 60px), transparent); mask: linear-gradient(transparent, var(--color-ink) 30px calc(100% - 60px), transparent); }
  .sd-new { display: block; padding: 10px 0 18px; font-size: var(--font-size-18); }
  .sd-title { display: block; width: 100%; padding: 12px 0; color: var(--color-studio-faint); text-align: left; }
  .sd-title b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.02em; line-height: 1.36; word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; }
  .sd-title span { display: block; margin-top: 3px; font-size: var(--font-size-15); } .sd-title span[data-at=stopped] { color: var(--color-board-bad); } .sd-title span:is([data-at=unsure], [data-at=changed], [data-at=going]) { color: var(--color-attention); }
  .sd-title:is(:hover, :focus-visible), .is-on > .sd-title { color: var(--color-ink); } .is-on > .sd-title b { font-size: var(--font-size-30); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.28; }
  .sd-about { display: grid; grid-template-rows: 0fr; opacity: 0; } .is-on > .sd-about { grid-template-rows: 1fr; opacity: 1; } .sd-about > div { min-height: 0; overflow: hidden; }
  .sd-about p { color: var(--color-ink-muted); line-height: 1.7; } .sd-about .sd-titletags { color: var(--color-studio-faint); } .sd-about .is-warn { margin-top: 6px; color: var(--color-attention); } .sd-about .sd-bar { margin: 18px 0 14px; }
  .sd-start h2 { font-size: var(--font-size-30); font-weight: var(--weight-bold); letter-spacing: -.03em; } .sd-start p { margin-top: 10px; color: var(--color-ink-muted); line-height: 1.65; } .sd-start h5 { margin: 36px 0 6px; } .sd-start .sd-title { padding: 9px 0; }
  @container style(--motion: full) {
    .sd-article { transition: padding-top .6s var(--ease-motion); }
    .sd-doc.is-coming { animation: sd-come .55s var(--ease-motion) both; } .sd-doc.is-leaving { animation: sd-go-off .26s ease-in both; }
    .is-rest .letter-body > * { transition: opacity .25s; } .sd-caret { animation: sd-blink 1.1s steps(1) infinite; } .sd-lamp { animation: sd-in 1.2s both; }
    :is(.sd-titles, .sd-meta) { transition: opacity .28s, visibility .28s, transform .5s var(--ease-motion); } .sd-meta.is-away { transform: translateX(40px); }
    .sd-title { transition: color .2s; } .sd-title b { transition: font-size .45s var(--ease-motion); } .sd-about { transition: grid-template-rows .45s var(--ease-motion), opacity .3s; } .sd-start { animation: sd-in .4s .1s both; }
  }
  @keyframes sd-come { from { opacity: 0; transform: translateY(calc(var(--way) * 110px)); } }
  @keyframes sd-go-off { to { opacity: 0; transform: translateY(calc(var(--way) * -70px)); } }
  @keyframes sd-blink { 55% { opacity: 0; } }
  .sd-cover { display: block; width: 100%; border-radius: var(--radius-8); overflow: hidden; }
  .sd-cover img { display: block; width: 100%; height: auto; max-height: 440px; aspect-ratio: 850 / 440; object-fit: cover; object-position: 50% 22%; }
  .sd-cover.is-empty { padding: 40px 0; color: var(--color-ink-muted); text-align: left; transition: color .2s; }
  .sd-cover.is-empty b { display: block; font-size: var(--font-size-24); font-weight: var(--weight-bold); } .sd-cover.is-empty span { color: var(--color-studio-faint); } .is-rest .sd-cover.is-empty b { font-size: var(--font-size-18); }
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
