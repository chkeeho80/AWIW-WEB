// How the plan of a short looks: the frames, what they are made of, and the words in them.
import { css } from 'lit';

export const shortStyles = css`
  [contenteditable] { outline: none; } [contenteditable=plaintext-only] { cursor: text; user-select: text; }
  [data-empty]::before { content: attr(data-hint); opacity: .45; }
  .head { position: absolute; display: flex; flex-direction: column; gap: calc(var(--short) * 6); width: calc(var(--short) * 1480); }
  .title, h1 { width: fit-content; min-width: 4em; margin: 0; font-size: var(--font-size-short-title); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.2; }
  .story, .head p { width: fit-content; min-width: 12em; max-width: 100%; margin: 0; color: var(--canvas-soft); font-size: var(--font-size-short-lead); line-height: 1.45; position: relative; }
  .story:not(:focus) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .story:focus { z-index: var(--layer-canvas-menu); background: var(--canvas-ground); }
  .ran { margin-left: 8px; color: var(--canvas-ink); }
  .shine { background: linear-gradient(100deg, var(--canvas-soft) 30%, var(--canvas-ink) 50%, var(--canvas-soft) 70%) 0 0 / 220% 100%; background-clip: text; color: transparent; animation: shine 2.6s linear infinite; }
  .sum { position: absolute; color: var(--canvas-soft); font-size: var(--font-size-short-lead); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .sum b { color: var(--canvas-ink); font-size: var(--font-size-short-title); letter-spacing: -.03em; } .sum.over b { color: var(--canvas-warm); }

  .back { position: absolute; display: flex; align-items: center; gap: 8px; padding: 4px 0; border: 0; background: none; color: var(--canvas-soft); font-size: var(--font-size-short-text); white-space: nowrap; cursor: pointer; transition: color .2s; } .back:hover { color: var(--canvas-ink); } .back svg { width: max(18px, calc(var(--short) * 24)); }

  .cut, .material { position: absolute; transition: left .8s var(--ease-short), top .8s var(--ease-short), width .8s var(--ease-short), height .8s var(--ease-short), opacity .4s; }
  .dragging .cut, .dragging .material { transition-duration: .35s, .35s, .35s, .35s, .3s; } .cut.pulling, .dragging:has(.pulling) .cut, .dragging:has(.pulling) .material { transition-duration: .08s, .08s, .08s, .08s, .3s; }
  .cut { border-radius: var(--radius-short); cursor: grab; }
  .arriving .pane { animation: open .95s var(--ease-short) both; animation-delay: calc(var(--i) * 70ms); } .arriving :is(.no, .words, .sec) { animation: arrive .7s var(--ease-short) both; animation-delay: calc(var(--i) * 70ms + .6s); } .arriving :is(.x, .grip) { animation: show .3s 1.1s both; } .arriving .material { animation: arrive .8s var(--ease-short) .9s both; }
  .pane { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; background: linear-gradient(165deg, color-mix(in srgb, var(--c, var(--canvas-accent)) 17%, var(--canvas-card)), var(--canvas-card) 72%); box-shadow: var(--shadow-direct); transition: box-shadow .3s, transform .3s var(--ease-short); }
  .cut:hover .pane, .cut.lit .pane { box-shadow: var(--shadow-direct-lit); }
  .wait { opacity: .32; }
  .words { position: absolute; inset: calc(var(--short) * 44) calc(var(--short) * 20) calc(var(--short) * 66); display: flex; flex-direction: column; gap: calc(var(--short) * 12); overflow: hidden auto; scrollbar-width: none; padding-bottom: calc(var(--short) * 18); box-sizing: border-box; mask-image: linear-gradient(var(--canvas-black) calc(100% - var(--short) * 22), transparent); }
  .no { position: absolute; left: calc(var(--short) * 20); top: calc(var(--short) * 16); color: color-mix(in srgb, var(--canvas-ink) 50%, transparent); font-size: var(--font-size-short-small); font-weight: var(--weight-bold); }
  .what, .line { word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; }
  .what { font-size: var(--what); font-weight: var(--weight-medium); line-height: 1.45; }
  .line { color: var(--canvas-voice); font-size: var(--says); font-weight: var(--weight-bold); line-height: 1.38; }
  .line:not([data-empty])::before { content: '“'; } .line:not([data-empty])::after { content: '”'; }
  .line[data-empty] { font-size: var(--font-size-short-small); font-weight: var(--weight-medium); opacity: 0; transition: opacity .2s; } .cut:hover .line[data-empty], .line[data-empty]:focus { opacity: 1; } .line[data-empty]:focus::before { content: ''; }
  .sec { position: absolute; left: calc(var(--short) * 20); bottom: calc(var(--short) * 13); font-size: var(--font-size-short-seconds); font-weight: var(--weight-bold); letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
  .sec small { margin-left: 2px; color: var(--canvas-soft); font-size: var(--font-size-short-small); font-weight: var(--weight-medium); letter-spacing: 0; }
  .grip { position: absolute; z-index: var(--layer-canvas-3); top: 0; bottom: 0; right: calc(var(--short) * -13); width: calc(var(--short) * 26); cursor: ew-resize; }
  .grip::after { content: ''; position: absolute; left: calc(50% - 2px); top: 50%; width: 4px; height: calc(var(--short) * 110); border-radius: var(--radius-pill); background: var(--canvas-white); opacity: 0; transform: translateY(-50%) scaleY(.5); transition: opacity .2s, transform .3s var(--ease-short); }
  .cut:hover .grip::after { opacity: .45; } .grip:hover::after, .pulling .grip::after { opacity: 1; transform: translateY(-50%); }
  .x { position: absolute; z-index: var(--layer-canvas-2); right: calc(var(--short) * 12); top: calc(var(--short) * 12); width: max(24px, calc(var(--short) * 30)); height: max(24px, calc(var(--short) * 30)); padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-shade-low); font-size: var(--font-size-short-small); line-height: 1; cursor: pointer; opacity: 0; transition: opacity .2s, background .2s, color .2s; }
  .cut:hover .x { opacity: .8; } .x:hover, .x:focus-visible { background: var(--canvas-bad); color: var(--canvas-black); opacity: 1; }
  .cut.held { z-index: var(--layer-canvas-menu); cursor: grabbing; transition: none; } .held .pane { box-shadow: var(--shadow-short-held); transform: rotate(1.2deg) scale(1.02); }
  .busy { pointer-events: none; } .busy .words, .busy .face { opacity: .7; } .busy .pane::after { content: ''; position: absolute; inset: 0; background: linear-gradient(100deg, transparent 35%, color-mix(in srgb, var(--c, var(--canvas-accent)) 20%, transparent) 50%, transparent 65%) 0 0 / 260% 100%; animation: pass 2.4s linear infinite; animation-delay: calc(var(--i) * 130ms); }
  .two .words { inset: calc(var(--short) * 32) calc(var(--short) * 14) calc(var(--short) * 44); gap: calc(var(--short) * 6); } .two .no { left: calc(var(--short) * 14); top: calc(var(--short) * 10); } .two .sec { left: calc(var(--short) * 14); bottom: calc(var(--short) * 8); font-size: var(--font-size-short-5); }

  .gap { position: absolute; z-index: var(--layer-canvas-marquee); display: grid; place-items: center; pointer-events: none; }
  .gap button { width: max(26px, calc(var(--short) * 34)); height: max(26px, calc(var(--short) * 34)); flex: none; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-accent); color: var(--canvas-on-accent); font-size: var(--font-size-short-lead); line-height: 1; cursor: pointer; pointer-events: auto; opacity: 0; transform: scale(.5); transition: opacity .25s, transform .25s var(--ease-short); }
  .stage:has(.grip:hover) .gap button { opacity: .4; transform: scale(.75); } .gap button:is(:hover, :focus-visible) { opacity: 1; transform: none; }

  .face { position: absolute; inset: 0; overflow: hidden; border-radius: var(--radius-short-small); background: linear-gradient(160deg, color-mix(in srgb, var(--c) 26%, var(--canvas-card)), var(--canvas-card) 80%); box-shadow: var(--shadow-canvas-line), var(--shadow-canvas-float); transition: box-shadow .3s, transform .4s var(--ease-short), opacity .3s; }
  .material:hover .face, .material.lit .face { color: var(--c); box-shadow: var(--shadow-short-lit); transform: translateY(-4px); }
  .face img { width: 100%; height: 100%; object-fit: cover; }
  .tell { height: 100%; mask-image: linear-gradient(var(--canvas-black) calc(100% - var(--short) * 34), transparent calc(100% - var(--short) * 6)); padding: calc(var(--short) * 13); overflow: hidden auto; scrollbar-width: none; color: color-mix(in srgb, var(--c) 45%, var(--canvas-white)); font-size: var(--font-size-short-text); font-weight: var(--weight-medium); line-height: 1.42; word-break: keep-all; overflow-wrap: anywhere; }
  .name { position: absolute; left: 50%; top: calc(100% + var(--short) * 9); min-width: 2em; max-width: calc(100% + var(--short) * 34); overflow: hidden; transform: translateX(-50%); font-size: var(--font-size-short-text); font-weight: var(--weight-bold); text-overflow: ellipsis; white-space: nowrap; }
  :host([flying]) :is(.head, .sum, .back) { opacity: 0; transition: opacity .25s; } :host([flying]) :is(.words, .sec, .no, .name, .grip, .x) { opacity: 0; transition: opacity .3s; }
  @keyframes show { from { opacity: 0; } }
  @keyframes arrive { from { opacity: 0; transform: translateY(calc(var(--short) * 24)); } }
  /* A frame opens from the thread its story ran on. */
  @keyframes open { 0% { clip-path: inset(49.6% 50% round var(--radius-short)); filter: brightness(3); } 45% { clip-path: inset(49.6% 0 round var(--radius-short)); filter: brightness(2.4); } 100% { clip-path: inset(0 round var(--radius-short)); } }
  @keyframes shine { to { background-position: -220% 0; } }
  @keyframes pass { from { background-position: 160% 0; } to { background-position: -100% 0; } }
  :host-context([data-motion=reduced]) * { animation: none; transition: none; }
`;
