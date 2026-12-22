import { css } from 'lit';

export const timelineStyles = css`
  :host { z-index: var(--layer-canvas-bar); left: 0; right: 0; bottom: 0; display: flex; flex-direction: column; gap: 10px; min-height: 150px; padding: 12px; border-top: 1px solid var(--canvas-line); }
  :host([tab]) { left: 50%; right: auto; bottom: 10px; min-height: 0; padding: 0; transform: translateX(-50%); border: 1px solid var(--canvas-line); border-radius: var(--radius-pill); box-shadow: var(--shadow-canvas-float); transition: transform var(--duration-fast), border-color var(--duration-fast); }
  :host([tab]:hover) { transform: translate(-50%, -2px); border-color: color-mix(in srgb, var(--canvas-accent) 45%, transparent); }
  .opener { display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 24px; border: 0; background: none; color: var(--canvas-ink); font-size: var(--font-size-11); white-space: nowrap; cursor: pointer; }
  .opener::before { content: ''; position: absolute; left: calc(50% - 9px); top: 3px; width: 18px; height: 2px; border-radius: var(--radius-2); background: color-mix(in srgb, var(--canvas-ink) 22%, transparent); }
  .opener svg { width: 12px; height: 12px; } .opener:hover svg { color: var(--canvas-accent); }
  .opener i { width: 3px; height: 3px; border-radius: var(--radius-50pct); background: currentColor; opacity: .45; }
  .opener span { opacity: .7; font-variant-numeric: tabular-nums; }
  b { font-weight: var(--weight-bold); }
  .grip { position: relative; flex: none; height: 10px; cursor: ns-resize; touch-action: none; }
  .grip::after { content: ''; position: absolute; left: calc(50% - 19px); top: 4px; width: 38px; height: 3px; border-radius: var(--radius-2); background: color-mix(in srgb, var(--canvas-ink) 20%, transparent); }
  header { position: relative; display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 12px 8px; }
  .title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; min-width: 0; }
  .title span, .time { color: var(--canvas-soft); font-size: var(--font-size-12); font-variant-numeric: tabular-nums; }
  .title .stale { color: var(--canvas-warn-ink); }
  .time { min-width: 84px; text-align: center; }
  .tools { display: inline-flex; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-9); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); }
  .tools button { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; background: none; font-size: var(--font-size-12); white-space: nowrap; cursor: pointer; }
  .tools button + button { border-left: 1px solid var(--canvas-line); }
  .tools button:hover:not(:disabled) { background: color-mix(in srgb, var(--canvas-ink) 8%, transparent); }
  .tools button.on { color: var(--canvas-accent); }
  .tools button.lead, .tools button.lead:hover:not(:disabled) { background: var(--canvas-accent); color: var(--canvas-on-accent); }
  .tools button:disabled { opacity: .4; cursor: default; }
  .levels { position: absolute; z-index: var(--layer-canvas-marquee); right: 12px; bottom: calc(100% + 18px); display: grid; gap: 8px; width: 270px; padding: 10px 12px; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); }
  .level { display: grid; grid-template-columns: 64px 1fr 50px; align-items: center; gap: 8px; color: var(--canvas-soft); font-size: var(--font-size-12); }
  .level input { width: 100%; accent-color: var(--canvas-accent); }
  .level em { color: var(--canvas-ink); font-style: normal; font-variant-numeric: tabular-nums; text-align: right; }
  .about { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 38px; margin: 0 12px 8px; padding: 5px 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); font-size: var(--font-size-12); }
  .about label { display: flex; align-items: center; gap: 4px; color: var(--canvas-soft); }
  .about input { width: 52px; height: 24px; padding: 0 6px; border: 1px solid var(--canvas-line); border-radius: var(--radius-6); background: transparent; color: var(--canvas-ink); }
  .soft { color: var(--canvas-soft); } .btn.bad { color: var(--canvas-bad); }
  .btn.ask { border-color: color-mix(in srgb, var(--canvas-accent) 55%, var(--canvas-line)); color: var(--canvas-accent); }
  .body { flex: 1; min-height: 0; padding: 0 12px 10px; overflow: auto; }
  .lanes { display: grid; grid-template-columns: 86px max-content; gap: 6px 8px; user-select: none; }
  .label { position: sticky; z-index: var(--layer-canvas-3); left: 0; display: flex; align-items: center; gap: 6px; padding-right: 4px; background: var(--canvas-panel); color: var(--canvas-soft); font-size: var(--font-size-12); }
  .label em { display: inline-grid; place-items: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: var(--radius-8); background: var(--canvas-accent-soft); color: var(--canvas-accent); font-size: var(--font-size-10); font-style: normal; }
  .lane { position: relative; height: 26px; border-radius: var(--radius-6); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); }
  .lane.ruler, .lane.cuts, .lane.seams { background: none; }
  .lane.ruler { height: 16px; } .lane.cuts { height: 54px; } .lane.seams { height: 18px; } .lane.curve { height: 34px; } .lane.folded { height: 20px; }
  .tick { position: absolute; top: 1px; transform: translateX(-50%); color: var(--canvas-soft); font-size: var(--font-size-10); font-variant-numeric: tabular-nums; }
  .tick:first-child { transform: none; }
  .clip { position: absolute; top: 0; height: 54px; padding: 4px 6px; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-7); background: var(--canvas-card); cursor: pointer; touch-action: none; }
  .clip.plan { border-style: dashed; background: transparent; }
  .clip.working { border-color: var(--canvas-accent); }
  .clip.on { outline: 2px solid var(--canvas-accent); outline-offset: 1px; }
  .clip img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: .35; }
  .clip.plan img { opacity: .15; }
  .clip .cut, small { position: relative; display: block; padding-right: 18px; font-size: var(--font-size-11); }
  small { color: var(--canvas-soft); font-size: var(--font-size-10); font-variant-numeric: tabular-nums; }
  .says { color: var(--canvas-talk); }
  .dots { position: absolute; top: 6px; right: 6px; display: flex; gap: 3px; }
  .dots i { width: 7px; height: 7px; border-radius: var(--radius-50pct); background: color-mix(in srgb, var(--canvas-ink) 20%, transparent); }
  .dots .pictured { background: var(--canvas-warn-ink); } .dots .filmed { background: var(--canvas-air); }
  .end { position: absolute; inset: 0 0 0 auto; width: 8px; cursor: ew-resize; }
  .end:hover { background: color-mix(in srgb, var(--canvas-accent) 45%, transparent); }
  .seam { position: absolute; top: 0; width: 18px; height: 18px; margin-left: -9px; padding: 0; border: 1px solid var(--canvas-line); border-radius: var(--radius-50pct); background: var(--canvas-panel); color: var(--canvas-soft); font-size: var(--font-size-10); line-height: 16px; cursor: pointer; }
  .seam.j { border-color: var(--canvas-talk); color: var(--canvas-talk); } .seam.l { border-color: var(--canvas-air); color: var(--canvas-air); }
  .seam:disabled { opacity: .3; cursor: not-allowed; }
  .block { position: absolute; top: 3px; height: 20px; padding: 0 7px; overflow: hidden; border-radius: var(--radius-4); color: var(--canvas-on-accent); font-size: var(--font-size-11); line-height: 20px; text-overflow: ellipsis; white-space: nowrap; touch-action: none; }
  .block.talk { background: var(--canvas-talk); opacity: .85; } .block.act { background: color-mix(in srgb, var(--canvas-ink) 18%, transparent); color: var(--canvas-ink); } .block.mute { opacity: .45; }
  .block.air { --in: color-mix(in srgb, var(--canvas-air) 85%, transparent); --out: color-mix(in srgb, var(--canvas-air) 25%, transparent); background: linear-gradient(90deg, var(--out), var(--in) 6%, var(--in) 94%, var(--out)); cursor: grab; }
  .block.music { --in: color-mix(in srgb, var(--canvas-music) 90%, transparent); --out: color-mix(in srgb, var(--canvas-music) 15%, transparent); background: linear-gradient(90deg, var(--out), var(--in) var(--rise), var(--in) calc(100% - var(--fall)), var(--out)); cursor: grab; }
  .block.on { outline: 2px solid var(--canvas-ink); outline-offset: 1px; }
  .handle { position: absolute; inset: 0 auto 0 0; width: 9px; cursor: ew-resize; } .handle.right { inset: 0 0 0 auto; }
  .missing { position: absolute; top: 3px; height: 20px; padding: 0 8px; overflow: hidden; border: 1px dashed color-mix(in srgb, var(--canvas-ink) 25%, transparent); border-radius: var(--radius-4); background: none; color: var(--canvas-soft); font-size: var(--font-size-11); line-height: 1; text-align: left; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
  .missing:hover, .missing.busy { border-color: var(--canvas-accent); color: var(--canvas-accent); }
  .missing.busy { border-style: solid; background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--canvas-accent) 12%, transparent) 0 10px, transparent 10px 20px); cursor: progress; }
  .bar { position: absolute; top: 3px; height: 6px; border-radius: var(--radius-2); background: var(--canvas-air); } .bar.music { top: 11px; background: var(--canvas-music); } .bar.waits { opacity: .35; }
  .hint { position: absolute; left: 6px; top: 2px; color: var(--canvas-soft); font-size: var(--font-size-11); white-space: nowrap; }
  .over { position: absolute; top: 1px; height: 24px; border: 1px solid var(--canvas-talk); border-radius: var(--radius-4); background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--canvas-talk) 55%, transparent) 0 4px, transparent 4px 8px); pointer-events: none; }
  .lane svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  polyline { fill: none; vector-effect: non-scaling-stroke; } .songline { stroke: var(--canvas-loud); stroke-width: 2; } .airline { stroke: var(--canvas-air); opacity: .8; }
  .now { position: absolute; z-index: var(--layer-canvas-2); top: -2px; bottom: -2px; left: var(--now, 0); width: 2px; background: var(--canvas-now); pointer-events: none; }
  .preview { position: absolute; z-index: var(--layer-canvas-tool); right: 16px; bottom: calc(100% + 10px); width: 300px; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-black); box-shadow: var(--shadow-canvas-panel); }
  .preview video, .preview img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .preview span { position: absolute; left: 8px; bottom: 6px; padding: 1px 6px; border-radius: var(--radius-6); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-11); }
  :host-context([data-motion=reduced]) { transition: none; }
`;
