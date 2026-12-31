// The workspace's looks: the off scene over the empty stage, the line over the canvas and what drops under it.
// Written from the old screen's computed values (2026-12-20, round 5, measured
// through the proxy); the host lets the canvas under it take every click except on what it draws.
import { css } from 'lit';

export const workspaceStyles = css`
  :host { display: block; pointer-events: none; color: var(--color-ink); container-type: size; }
  .off, awiw-question, awiw-comfy-node-pack, awiw-comfy-node-guide, awiw-comfy-templates { pointer-events: auto; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }

  /* The off scene */
  .off { position: absolute; inset: 0; overflow: hidden; background: var(--color-stage); color: var(--color-ink); text-align: left; }
  .off::before { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--backdrop-workspace-off); }
  .art {
    position: absolute; right: 2cqw; top: 50%; width: min(66cqw, 1320px); height: auto; transform: translateY(-52%); fill: none;
    -webkit-mask: var(--mask-workspace-art); mask: var(--mask-workspace-art); }
  @container style(--motion:full) { .art { animation: rest 7s ease-in-out infinite; } }
  .node rect { stroke: var(--color-workspace-node-line); stroke-width: 1.2; fill: var(--color-workspace-node-fill); transition: stroke .5s, opacity .6s; }
  .node path { stroke: var(--color-workspace-node-head); stroke-width: 2.4; stroke-linecap: round; }
  .node .row { stroke: var(--color-workspace-node-row); stroke-width: 8; }
  .node .pic { stroke: var(--color-workspace-pic-line); stroke-width: 1; fill: var(--color-violet); fill-opacity: .035; transition: fill-opacity 1.2s .5s, fill .8s; }
  .wire { stroke: var(--color-workspace-wire); stroke-width: 1.5; }
  .light {
    stroke: var(--color-violet); stroke-width: 2.6; stroke-linecap: round; stroke-dasharray: 16 84; stroke-dashoffset: 100; opacity: .34;
    filter: drop-shadow(0 0 6px var(--color-violet));   transition: stroke .5s, opacity .6s; }
  @container style(--motion:full) { .light { animation: run 9s linear infinite; animation-delay: calc(var(--i) * -2.1s); } }
  .off[data-state=checking] .light { opacity: .8; animation-duration: 3.2s; }
  .off[data-state=checking] .pic { fill-opacity: .09; }
  .off:has(.start:is(:hover, :focus-visible)) .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 2.2s; }
  .off:has(.start:hover) .node rect { stroke: var(--color-workspace-node-line-lit); }
  .off:has(.start:is(:hover, :focus-visible)) .pic { fill: var(--color-accent); fill-opacity: .2; }
  .off[data-state=starting] .art { animation: none; opacity: 1; }
  .off[data-state=starting] .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 1.8s; }
  .off[data-state=starting] .node rect { stroke: var(--color-workspace-node-line-warm); }
  .off[data-state=starting] .pic { fill: var(--color-accent); fill-opacity: .16; }
  @container style(--motion:full) { .off[data-state=starting] .pic { animation: warm 2.4s ease-in-out infinite; } }

  .words { position: absolute; left: clamp(44px, 8cqw, 170px); top: 50%; transform: translateY(-54%); display: block; width: min(600px, calc(100cqw - 88px)); }
  .words > * { display: block; box-sizing: border-box; margin: 0; }
  h2 { font-size: var(--font-size-scene); font-weight: 740; letter-spacing: var(--tracking-display); line-height: 1.04; color: var(--color-ink); white-space: nowrap; word-break: keep-all; }
  .body { margin-top: 22px; max-width: 540px; font-size: var(--font-size-16); line-height: 1.65; color: var(--color-ink-muted); word-break: keep-all; }
  .note { margin-top: 12px; min-height: 21px; max-width: 460px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-violet); transition: color .3s; }
  .off[data-state=starting] .note { color: var(--color-accent); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: min(600px, 100%); }
  .ways { display: flex; align-items: center; gap: 28px; margin-top: 26px; }
  .ways button { box-sizing: border-box; font-size: var(--font-size-14); color: var(--color-ink-muted); white-space: nowrap; transition: color .2s, transform .35s var(--ease-out), filter .2s; }
  .ways button:hover { color: var(--color-ink); }
  .launcher::after { content: ' →'; }
  .ways .start { display: inline-flex; align-items: center; height: 58px; padding: 0 34px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-16); font-weight: var(--weight-bold); }
  .ways .start:hover { color: var(--color-on-accent); transform: scale(1.04); filter: brightness(1.06); }
  .with { margin-top: 18px; min-height: 20px; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); word-break: keep-all; }
  @container (max-width: 1100px) { .art { width: 78cqw; right: -6cqw; opacity: .6; } }
  @container (min-height: 1300px) {
    .words { width: min(760px, calc(100cqw - 88px)); }
    h2 { font-size: var(--font-size-scene-wide); }
    .body { font-size: var(--font-size-20); max-width: 680px; }
    .note, .with { font-size: var(--font-size-16); }
    .ways button { font-size: var(--font-size-16); }
    .ways .start { height: 70px; padding: 0 42px; font-size: var(--font-size-18); }
  }

  /* The line over the canvas, where the other ComfyUI pages have theirs */
  .line { position: absolute; left: var(--canvas-left); right: var(--canvas-edge); top: 0; height: var(--canvas-top); display: var(--canvas-line); align-items: center; gap: 22px; white-space: nowrap;
    font-size: var(--font-size-14); color: var(--color-ink-muted); pointer-events: auto; transition: opacity .3s; }
  .off ~ .line { opacity: 0; pointer-events: none; }
  .line button { display: inline-flex; align-items: center; gap: 8px; line-height: 36px; transition: color var(--duration-fast), opacity var(--duration-fast); }
  .line button:hover { color: var(--color-ink); }
  .line button:disabled { opacity: .4; cursor: default; }
  .line .env { min-width: 0; font-weight: var(--weight-medium); color: var(--color-ink); }
  .env span { overflow: hidden; text-overflow: ellipsis; }
  .env::before { content: ''; flex: none; width: 7px; height: 7px; margin-right: 3px; border-radius: 50%; background: var(--color-accent); box-shadow: var(--shadow-glow-accent); }
  @container style(--motion:full) { .env::before { animation: lamp 3s ease-in-out infinite; } }
  .env[data-lamp=off]::before { background: none; color: var(--color-ink-muted); box-shadow: var(--shadow-ring-current); animation: none; }
  .env::after { content: '↗'; color: var(--color-ink-subtle); transition: translate .3s var(--ease-out); }
  .env:hover::after { translate: 2px -2px; }
  .status { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--color-progress); }
  .status:empty { display: none; }
  .line .nodes { color: var(--color-progress); }
  .timer { font-variant-numeric: tabular-nums; }
  @container style(--motion:full) { .timer { animation: said .4s var(--ease-out); } }
  .timer b { font-weight: var(--weight-regular); }
  .timer[data-state=running] { color: var(--color-accent); }
  .timer[data-state=error] { color: var(--color-danger); }
  .line nav { display: flex; align-items: center; gap: 26px; margin-left: auto; }
  .line .go { font-weight: var(--weight-bold); color: var(--color-ink); }
  .icon { display: block; width: 15px; height: 15px; flex: none; background: currentColor; -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat; }

  /* What another screen sent, and the reload question: under the line, only while there is something to say */
  .sent, awiw-question { position: absolute; top: calc(var(--canvas-top) + 16px); left: calc(var(--canvas-left) + 16px); right: calc(var(--canvas-edge) + 16px); margin: 0 auto; width: min(720px, 100% - var(--canvas-left) - var(--canvas-edge) - 32px); }
  .sent { display: grid; gap: 10px; }
  .sent > * { pointer-events: auto; }

  @media (max-width: 1100px) { .line { gap: 14px; } .line nav { gap: 16px; } }
  @media (max-width: 720px) { .line nav { overflow-x: auto; scrollbar-width: none; } .line .env { flex: 0 1 120px; } }

  @keyframes rest { 0%, 100% { opacity: .72; } 50% { opacity: 1; } }
  @keyframes run { from { stroke-dashoffset: 100; } to { stroke-dashoffset: -100; } }
  @keyframes warm { 0%, 100% { fill-opacity: .1; } 50% { fill-opacity: .26; } }
  @keyframes said { from { opacity: 0; translate: -8px 0; } }
  @keyframes lamp { 50% { opacity: .55; } }
`;
