// The workspace's looks: the off scene over the empty stage, the bar floating at the bottom of the canvas, its ⋯ panel,
// the reload question above the bar. Written from the old screen's computed values (2026-12-20, round 5, measured
// through the proxy); the host lets the canvas under it take every click except on what it draws.
import { css } from 'lit';

export const workspaceStyles = css`
  :host { display: block; pointer-events: none; color: var(--color-ink); container-type: size; }
  .off, .dock, awiw-question, awiw-comfy-node-pack, awiw-comfy-node-guide, awiw-comfy-check, awiw-comfy-templates { pointer-events: auto; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }

  /* The off scene */
  .off { position: absolute; inset: 0; overflow: hidden; background: var(--color-stage); color: var(--color-ink); text-align: left; }
  .off::before { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--backdrop-workspace-off); }
  .art {
    position: absolute; right: 2cqw; top: 50%; width: min(66cqw, 1320px); height: auto; transform: translateY(-52%); fill: none;
    -webkit-mask: var(--mask-workspace-art); mask: var(--mask-workspace-art); animation: rest 7s ease-in-out infinite;
  }
  .node rect { stroke: var(--color-workspace-node-line); stroke-width: 1.2; fill: var(--color-workspace-node-fill); transition: stroke .5s, opacity .6s; }
  .node path { stroke: var(--color-workspace-node-head); stroke-width: 2.4; stroke-linecap: round; }
  .node .row { stroke: var(--color-workspace-node-row); stroke-width: 8; }
  .node .pic { stroke: var(--color-workspace-pic-line); stroke-width: 1; fill: var(--color-violet); fill-opacity: .035; transition: fill-opacity 1.2s .5s, fill .8s; }
  .wire { stroke: var(--color-workspace-wire); stroke-width: 1.5; }
  .light {
    stroke: var(--color-violet); stroke-width: 2.6; stroke-linecap: round; stroke-dasharray: 16 84; stroke-dashoffset: 100; opacity: .34;
    filter: drop-shadow(0 0 6px var(--color-violet)); animation: run 9s linear infinite; animation-delay: calc(var(--i) * -2.1s); transition: stroke .5s, opacity .6s;
  }
  .off[data-state=checking] .light { opacity: .8; animation-duration: 3.2s; }
  .off[data-state=checking] .pic { fill-opacity: .09; }
  .off:has(.start:is(:hover, :focus-visible)) .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 2.2s; }
  .off:has(.start:hover) .node rect { stroke: var(--color-workspace-node-line-lit); }
  .off:has(.start:is(:hover, :focus-visible)) .pic { fill: var(--color-accent); fill-opacity: .2; }
  .off[data-state=starting] .art { animation: none; opacity: 1; }
  .off[data-state=starting] .light { opacity: 1; stroke: var(--color-accent); filter: drop-shadow(0 0 8px var(--color-accent)); animation-duration: 1.8s; }
  .off[data-state=starting] .node rect { stroke: var(--color-workspace-node-line-warm); }
  .off[data-state=starting] .pic { fill: var(--color-accent); fill-opacity: .16; animation: warm 2.4s ease-in-out infinite; }

  .words { position: absolute; left: clamp(44px, 8cqw, 170px); top: 50%; transform: translateY(-54%); display: block; width: min(600px, calc(100cqw - 88px)); }
  .words > * { display: block; box-sizing: border-box; margin: 0; }
  h2 { font-size: var(--font-size-scene); font-weight: 740; letter-spacing: var(--tracking-display); line-height: 1.04; color: var(--color-ink); white-space: nowrap; word-break: keep-all; }
  .body { margin-top: 22px; max-width: 540px; font-size: var(--font-size-16); line-height: 1.65; color: var(--color-ink-muted); word-break: keep-all; }
  .note { margin-top: 12px; min-height: 21px; max-width: 460px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-violet); transition: color .3s; }
  .off[data-state=starting] .note { color: var(--color-accent); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: min(600px, 100%); }
  .ways { display: flex; align-items: center; gap: 28px; margin-top: 26px; }
  .ways button { box-sizing: border-box; font-size: var(--font-size-14); color: var(--color-ink-muted); white-space: nowrap; transition: color .2s, transform .35s var(--ease-out), filter .2s; }
  .ways button:hover { color: var(--color-ink); }
  .ways button:focus-visible { outline: 2px solid var(--color-ink-subtle); outline-offset: 4px; border-radius: var(--radius-pill); }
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

  /* The bar */
  .dock {
    position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; width: max-content; max-width: calc(100% - 28px);
    box-sizing: border-box; padding: 8px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-raised-2) 96%, transparent); backdrop-filter: blur(18px);
    box-shadow: var(--shadow-dock); color: color-mix(in srgb, var(--color-ink) 86%, transparent); font-size: var(--font-size-14);
    transition: transform .5s var(--ease-out), opacity .3s, translate .5s var(--ease-out); animation: dock .6s var(--ease-out);
  }
  .off ~ .dock { opacity: 0; pointer-events: none; translate: 0 24px; }
  .dock :is(button, summary) {
    box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; padding: 9px 16px; border-radius: var(--radius-pill);
    color: inherit; font-size: var(--font-size-14); line-height: 1.3; cursor: pointer; transition: background .18s, color .18s, transform .3s var(--ease-out);
  }
  .dock :is(button, summary):hover { background: var(--color-line); color: var(--color-ink); transform: translateY(-2px); }
  .dock :is(button, summary):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .dock button:disabled { cursor: default; }
  .icon { display: block; width: 14px; height: 14px; flex: none; opacity: .7; background: currentColor; -webkit-mask: var(--icon) center / contain no-repeat; mask: var(--icon) center / contain no-repeat; }
  .env { padding-left: 14px; }
  .env::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--color-accent); box-shadow: var(--shadow-glow-accent); animation: lamp 3s ease-in-out infinite; }
  .dock[data-lamp=off] .env::before { background: none; color: var(--color-ink-muted); box-shadow: var(--shadow-ring-current); animation: none; }
  .toolbar { display: flex; align-items: center; gap: 2px; }
  .dock .nodes { padding: 6px 12px; border-radius: var(--radius-8); font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-muted); }
  .dock .nodes:is([data-node-state=missing], [data-node-state=update-available], [data-node-state=unloaded]) { color: var(--color-progress); background: color-mix(in srgb, var(--color-progress) 11%, transparent); }
  .status { display: none; }
  .status:not([data-state=ready]) { display: block; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 10px; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-progress); }
  .status:is([data-state=reloadFailed], [data-state=reloadUnconfirmed]) { max-width: 280px; white-space: normal; }
  .timer { display: inline-flex; align-items: center; gap: 5px; color: var(--color-ink-muted); white-space: nowrap; font-size: var(--font-size-12); line-height: 1.25; font-variant-numeric: tabular-nums; }
  .timer svg { width: 15px; height: 15px; flex: none; }
  .timer > span { min-width: 5ch; }
  .timer[data-state=running] { color: var(--color-accent); }
  .actions { display: flex; order: 9; }
  .actions [hidden] { display: none; }
  .actions button { width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }
  nav { display: flex; align-items: center; gap: 2px; padding-left: 8px; border-left: 1px solid var(--color-line); }
  .dock .go { margin-right: 4px; padding: 9px 20px; background: var(--color-accent); color: var(--color-on-accent); font-weight: 650; }
  .dock .go:hover { background: var(--color-accent); color: var(--color-on-accent); filter: brightness(1.08); }
  .more-wrap { position: relative; }
  .dock .more { list-style: none; width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }
  .more::-webkit-details-marker { display: none; }
  .more-wrap[open] > .more { background: var(--color-line); color: var(--color-ink); }
  .more-body {
    position: absolute; right: -46px; bottom: calc(100% + 18px); display: grid; gap: 18px; width: 340px; max-height: 60vh; overflow: auto; box-sizing: border-box;
    padding: 22px 24px; border-radius: var(--radius-24); background: color-mix(in srgb, var(--color-raised-1) 96%, transparent); backdrop-filter: blur(18px);
    box-shadow: var(--shadow-dock-panel); animation: pop .35s var(--ease-out);
  }
  .more-body section { margin: 0; }
  .more-body h3 { margin: 0 0 8px; font-size: var(--font-size-13); font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  .more-body :is(p, small, dd, dt) { margin: 0; font-size: var(--font-size-13); line-height: 1.7; color: var(--color-ink-muted); }
  .more-body small { display: block; margin-top: 12px; }
  .more-body dl { display: grid; gap: 8px; margin: 0 0 12px; }
  .more-body dl div { display: flex; justify-content: space-between; gap: 12px; }
  .more-body dd { font-family: var(--font-family-mono); }
  /* The last check (old studio-comfy-workspace.css:35-36): a warning pill when it needs fixing, up to three lines in boxes. */
  .verdict { display: inline-block; margin-bottom: 8px; padding: 3px 8px; border-radius: var(--radius-pill); font-size: var(--font-size-11); line-height: 16px;
    color: var(--color-progress); background: color-mix(in srgb, var(--color-progress) 14%, transparent); }
  .verdict[data-valid=true] { color: var(--color-success); background: color-mix(in srgb, var(--color-success) 14%, transparent); }
  .more-body .diagnostic { margin-top: 8px; padding: 9px; border: 1px solid var(--color-line); border-radius: var(--radius-8); background: var(--color-raised-2);
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .dock .pill { display: inline-flex; margin-top: 10px; padding: 7px 14px; background: var(--color-line); font-size: var(--font-size-13); color: var(--color-ink); }
  .dock .fold .icon { width: 19px; height: 19px; }
  .dock .fold { width: 38px; padding: 9px 0; justify-content: center; color: var(--color-ink-muted); }

  .run[hidden] { display: none; }
  .run { display: grid; grid-template-rows: 2px 2px; gap: 1px; width: 100%; height: 5px; margin-top: 3px; }
  .rail { position: relative; height: 2px; overflow: hidden; background: var(--color-run-track); --run: var(--color-run); --sheen: var(--color-run-sheen); }
  .rail + .rail { --run: var(--color-run-node); --sheen: var(--color-run-node-sheen); }
  .rail > span { position: relative; display: block; height: 100%; overflow: hidden; background: var(--run); transition: width 420ms var(--ease-out); }
  .run[data-state=running] .rail > span::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent 20%, var(--sheen) 50%, transparent 80%); transform: translateX(-100%); opacity: 0; animation: sheen 3.8s cubic-bezier(.4, 0, .2, 1) infinite; }
  .rail[data-indeterminate=true] > span { width: 100%; background: transparent; }
  .run[data-state=running] .rail[data-indeterminate=true] > span { width: 36%; background: linear-gradient(90deg, transparent, var(--run) 25%, var(--run) 75%, transparent); animation: wander 2.8s cubic-bezier(.4, 0, .2, 1) infinite; }
  .run[data-state=running] .rail[data-indeterminate=true] > span::after { content: none; }

  /* Folded: only the environment's lamp and name, and the arrow that brings the bar back. */
  .dock[data-folded=true] { padding: 6px; gap: 0; }
  .dock[data-folded=true] > :not(.env, .fold) { display: none; }
  .dock[data-folded=true] .env { padding: 8px 6px 8px 14px; }
  .dock[data-folded=true] .env span { max-width: 240px; overflow: hidden; text-overflow: ellipsis; }
  .dock[data-folded=true] .fold { width: auto; padding: 8px 10px; color: inherit; }
  .dock[data-folded=true] .fold .icon { rotate: 180deg; }

  awiw-question { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); width: min(720px, calc(100% - 56px)); }

  @media (max-width: 1560px) {
    .dock .nodes[data-node-state=ready] { display: none; }
    .dock :is(button, summary) { padding-inline: 13px; }
    .env span { max-width: 150px; overflow: hidden; text-overflow: ellipsis; }
  }
  @media (max-width: 1340px) {
    .dock { left: 76px; transform: none; animation: none; }
    .dock:not([data-folded=true]) .env span { display: none; }
    .dock:not([data-folded=true]) .env { padding: 9px 6px 9px 12px; }
  }
  @media (prefers-reduced-motion: reduce) {
    :host-context(:root:not([data-motion=full])) :is(.rail > span, .rail > span::after) { animation: none; transition: none; }
  }

  @keyframes rest { 0%, 100% { opacity: .72; } 50% { opacity: 1; } }
  @keyframes run { from { stroke-dashoffset: 100; } to { stroke-dashoffset: -100; } }
  @keyframes warm { 0%, 100% { fill-opacity: .1; } 50% { fill-opacity: .26; } }
  @keyframes dock { from { opacity: 0; transform: translate(-50%, 40px); } }
  @keyframes pop { from { opacity: 0; transform: translateY(12px) scale(.97); } }
  @keyframes lamp { 50% { opacity: .55; } }
  @keyframes sheen { 0%, 12% { transform: translateX(-100%); opacity: 0; } 28%, 68% { opacity: 1; } 88%, 100% { transform: translateX(100%); opacity: 0; } }
  @keyframes wander { 0% { transform: translateX(-100%); opacity: 0; } 20%, 80% { opacity: 1; } 100% { transform: translateX(280%); opacity: 0; } }
`;
