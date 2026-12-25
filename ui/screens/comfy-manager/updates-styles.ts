// The updates screen: the version in big numbers beside the picture of light, the custom nodes in their own column with
// the last operation under them, the action buttons at the bottom right. Moved from src/studio-comfy-manager.css
// (.upx rules, 235-576; 2026-12-20): same places and sizes; near-identical colours and 1-step type sizes merged into
// ui/design-values.css (SCREEN.md lists them).
import { css } from 'lit';

export const updatesStyles = css`
  :host {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-stage); color: var(--color-ink); isolation: isolate; font-size: var(--font-size-14); line-height: 1.5;
    --e: cubic-bezier(.2, .85, .2, 1);
    /* the picture's width and where the words start, by page width (old --px and --lab) */
    --px: 300px; --lab: 640px; --figure-left: 60px; --edge: 56px; --stack-left: 60px;
    --top-edge: max(56px, calc(50% - 1020px + 56px)); --top-left: var(--top-edge);
  }
  /* The app's floating side menu: the top line and the picture stand clear of it (old src/sidebar-island.css: 84px). */
  @media (min-width: 721px) and (min-height: 860px) { :host { --top-left: 84px; --figure-left: 84px; } }
  @media (max-width: 1700px) { :host { --px: 230px; --lab: 470px; } }
  @media (max-width: 1400px) { :host { --px: 170px; --lab: 340px; --figure-left: 36px; --edge: 36px; --stack-left: 36px; --top-edge: 36px; --top-left: 36px; } }
  /* On a very wide page the picture and the words stand in the middle of it. */
  @media (min-width: 2300px) { :host { --figure-left: calc(50% - 848px); --stack-left: calc(50% - 872px); } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .link { color: var(--color-node-git); transition: color .2s; }
  .link:hover:not(:disabled) { color: var(--color-ink); }
  .pill { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .pill:is([data-status=current], [data-status=complete], [data-status=loaded]) { color: var(--color-updates-loaded); }
  .pill:is([data-status=available], [data-status=warning], [data-status=running], [data-status=queued]) { color: var(--color-attention); }
  .pill[data-status=failed] { color: var(--color-danger); }
  pre { margin: 6px 0 0; max-height: 200px; overflow: auto; font: var(--font-size-12) var(--font-family-mono); line-height: 1.6; color: var(--color-ink-muted); white-space: pre-wrap; word-break: break-all; }
  details > summary { list-style: none; cursor: pointer; }
  details > summary::-webkit-details-marker { display: none; }

  /* Painted in page order (no z-index): the light, the picture, the words, the top line, the buttons, the busy line. */
  .bg { position: absolute; inset: 0; pointer-events: none; background: var(--backdrop-updates); }
  .bg::after { content: ''; position: absolute; inset: 0; background: var(--backdrop-updates-found); opacity: 0; transition: opacity 1.2s; }
  :host([data-found]) .bg::after { opacity: 1; }
  .beam { position: absolute; left: calc(var(--figure-left) + var(--px) - 240px); width: 480px; top: -10%; bottom: -10%; pointer-events: none; background: var(--beam-updates); filter: blur(46px); animation: breathe 7s ease-in-out infinite; }
  @keyframes breathe { 50% { opacity: .55; transform: scaleX(1.12); } }
  .work { position: absolute; inset: 0; container-type: size; }
  .stage { --pt: clamp(96px, 13cqh, 150px); position: absolute; inset: 0; overflow: hidden auto; scrollbar-width: none;
    mask-image: linear-gradient(transparent 50px, var(--color-stage) 120px, var(--color-stage) calc(100% - 170px), transparent calc(100% - 70px)); }
  /* only where the page has height to spare do the words start level with the top of the picture */
  @container (min-height: 1300px) { .stage { --pt: calc(50cqh - 333px); } }
  .stack { display: grid; grid-template-columns: minmax(320px, 460px) minmax(280px, 520px); column-gap: 64px; align-content: start; justify-content: start;
    box-sizing: border-box; min-height: 100%; margin-left: var(--stack-left); padding: var(--pt) 64px 190px var(--lab); }
  @media (max-width: 1700px) { .stack { column-gap: 48px; padding-right: 48px; } }
  @media (max-width: 1400px) { .stack { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 32px; padding-right: 36px; } }
  .cola, .colb { min-width: 0; }
  .colb { align-self: start; position: sticky; top: calc(var(--pt) - 6px); display: flex; flex-direction: column; max-height: calc(100cqh - var(--pt) - 130px); margin: -6px -6px 0; padding: 6px 6px 0; overflow: hidden; }

  /* the core: its kind, the version in big numbers, the runtime facts, what to do */
  .core { padding: 0 0 8px; }
  .kind { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; }
  .kind h3 { font-size: var(--font-size-13); font-weight: 500; letter-spacing: .16em; text-transform: uppercase; color: var(--color-violet); }
  .kind > span:not(.pill) { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .big { display: flex; align-items: baseline; gap: 18px; margin: 2px 0 6px; }
  .big dd { font-size: var(--font-size-version); font-weight: 760; letter-spacing: -.05em; line-height: 1; color: var(--color-updates-core-light); font-variant-numeric: tabular-nums; white-space: nowrap; }
  @media (max-width: 1700px) { .big dd { font-size: var(--font-size-version-mid); } }
  @media (max-width: 1400px) { .big dd { font-size: var(--font-size-version-small); } }
  .big > span { font-size: var(--font-size-44); font-weight: var(--weight-bold); color: var(--color-attention); }
  .big > div + span + div dd { font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.04em; color: var(--color-attention); }
  .facts { display: flex; flex-wrap: wrap; gap: 2px 18px; font-size: var(--font-size-13); }
  .facts > div { display: flex; gap: 6px; align-items: baseline; }
  .facts small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts span { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-ink-muted); }
  .core-action { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; margin-top: 12px; }
  .core-action:empty { display: none; }
  .core-action .notice { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: baseline; max-width: 540px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .core-action .ready { font-size: var(--font-size-13); color: var(--color-success); }
  .core-go { display: inline-flex; align-items: center; height: 44px; padding: 0 24px; border: 0; border-radius: var(--radius-pill); cursor: pointer;
    background: var(--color-accent); color: var(--color-on-accent); font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-bold); transition: transform .3s var(--e), filter .3s; }
  .core-go:hover:not(:disabled) { transform: scale(1.04); filter: brightness(1.06); }
  .core-go:disabled { opacity: .4; cursor: default; }
  .core-evidence { margin-top: 8px; max-width: 560px; }
  .core-evidence > summary { font-size: var(--font-size-13); color: var(--color-attention); }
  .core-evidence > p { padding-top: 6px; font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); }
  .first { margin-top: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .support { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 22px; margin-top: 14px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .awiw { display: inline-flex; align-items: baseline; gap: 10px; }
  .awiw strong { font-size: var(--font-size-13); font-weight: 500; color: var(--color-ink-muted); }
  .awiw small { margin-left: 4px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }
  .awiw .link { font-size: var(--font-size-13); }
  .components > summary { font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color .2s; }
  .components > summary:hover { color: var(--color-ink); }
  .components > summary::after { content: '+'; margin-left: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .components[open] > summary::after { content: '−'; }
  .components[open] { flex-basis: 100%; }
  .components dl { padding: 8px 0 4px; }
  .components dl > div { display: flex; align-items: baseline; gap: 12px; padding: 3px 0; font-size: var(--font-size-13); }
  .components dt { flex: 0 1 auto; min-width: 0; color: var(--color-ink-muted); }
  .components dd { flex: none; font: var(--font-size-13) var(--font-family-mono); color: var(--color-updates-soft); }
  .components dd:empty { display: none; }
  .components dd + dd { font-family: inherit; color: var(--color-attention); }

  /* earlier updates under the core; their recovery copies open in the same place */
  .past { margin-top: 30px; }
  .past h4 { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 2px 16px; box-sizing: border-box; min-height: 34px; padding-bottom: 6px; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-ink-subtle); }
  .past h4 > span { flex: none; }
  .old { display: flex; align-items: center; gap: 4px 16px; box-sizing: border-box; width: 100%; min-height: 52px; padding: 8px 0; overflow: hidden; opacity: .75; text-align: left; transition: opacity .4s; }
  .old:nth-of-type(n+3) { opacity: .5; }
  .old:nth-of-type(n+6) { opacity: .32; }
  .old:hover, .old[aria-pressed=true], .old:focus-visible { opacity: 1; }
  .old strong { flex: none; max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-updates-soft); font-variant-numeric: tabular-nums; transition: color .3s; }
  .old[aria-pressed=true] strong { color: var(--color-ink); }
  .old time { flex: none; font-size: var(--font-size-13); font-variant-numeric: tabular-nums; color: var(--color-ink-muted); white-space: nowrap; }
  .old .pill { flex: none; }
  .old small { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .keep-toggle { flex: none; margin-left: auto; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .04em; color: var(--color-ink-muted); transition: color .3s; }
  .keep-toggle:hover, .keep-toggle:focus-visible { color: var(--color-ink); }
  .keep-toggle[aria-expanded=true]::before { content: '←'; margin-right: 8px; }
  .keep-help, .keep-note { margin: 4px 0 14px; max-width: 440px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-muted); }
  .keep-note { color: var(--color-updates-keep); }
  .old.bak { opacity: 1; animation: bak-in .5s cubic-bezier(.2, .8, .2, 1) both; }
  .old.bak:disabled { cursor: default; }
  .bak em { flex: none; font-style: normal; font-size: var(--font-size-13); letter-spacing: .04em; color: var(--color-ink-subtle); transition: color .3s; }
  .bak b { flex: none; margin-left: auto; font: var(--font-size-14) var(--font-family-mono); font-weight: 500; color: var(--color-updates-soft); font-variant-numeric: tabular-nums; transition: color .3s, opacity .3s; }
  .bak[data-mark=backupsWillGo] :is(strong, b) { color: var(--color-ink-muted); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--color-updates-keep) 60%, transparent); }
  .bak[data-mark=backupsWillGo] em { color: var(--color-updates-keep); }
  .bak[data-mark=backupsKeep] strong { color: var(--color-ink); }
  .bak[data-mark=backupsKeep] em { color: var(--color-updates-kept); }
  .bak:not(:disabled):hover strong { color: var(--color-ink); }
  @keyframes bak-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .keep-act { display: flex; align-items: center; gap: 20px; margin: 18px 0 0; padding-top: 16px; border-top: 1px solid var(--color-line); }
  .keep-act p { flex: 1; font-size: var(--font-size-14); color: var(--color-updates-soft); }
  .keep-go { flex: none; padding: 10px 22px; border: 0; border-radius: var(--radius-pill); cursor: pointer; font: inherit; font-size: var(--font-size-14); font-weight: var(--weight-medium);
    background: color-mix(in srgb, var(--color-updates-keep) 15%, transparent); color: var(--color-updates-keep-ink); transition: background .25s, color .25s; }
  .keep-go:not(:disabled):hover, .keep-go:focus-visible { background: color-mix(in srgb, var(--color-updates-keep) 25%, transparent); color: var(--color-ink); }
  .keep-go:disabled { background: var(--color-line); color: var(--color-ink-subtle); cursor: default; }

  /* the custom nodes: a heading, the offered and speaking ones as rows, the quiet and left-out ones folded */
  .nodes { flex: 0 1 auto; min-height: 110px; overflow: hidden auto; scrollbar-width: none; margin: -6px -6px 0; padding: 6px 6px 26px; scroll-padding-block: 8px 30px; mask: linear-gradient(var(--color-stage) calc(100% - 30px), transparent); }
  .zone { display: flex; align-items: baseline; gap: 14px; height: 38px; }
  .zone h3 { font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-node-git); }
  .zone small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .selection { display: flex; gap: 14px; }
  .selection button { font-size: var(--font-size-13); color: var(--color-ink-muted); transition: color .2s; }
  .selection button:hover { color: var(--color-ink); }
  .row { box-sizing: border-box; display: flex; align-items: center; flex-wrap: nowrap; gap: 4px 16px; min-width: 0; transition: opacity .25s; }
  .row:has(details[open]) { flex-wrap: wrap; }
  .row.node { min-height: 44px; flex-wrap: wrap; gap: 0 12px; padding: 5px 0; }
  .row.line { min-height: 30px; flex-wrap: wrap; gap: 0 12px; padding: 3px 0; }
  .nodes[data-dim] .row:not([data-hot]) { opacity: .4; }
  .pick { display: flex; align-items: center; gap: 12px; flex: 0 1 auto; min-width: 0; max-width: 100%; cursor: pointer; }
  .pick input { appearance: none; flex: none; width: 16px; height: 16px; margin: 0; border-radius: var(--radius-pill); box-shadow: var(--shadow-ring-faint); cursor: pointer; transition: background .3s, box-shadow .3s; }
  .pick input:checked { background: var(--color-attention); box-shadow: var(--shadow-updates-pick); }
  .pick input:disabled { visibility: hidden; width: 0; margin-right: -12px; }
  .main { display: flex; align-items: baseline; gap: 12px; min-width: 0; max-width: 100%; }
  .main strong { flex: 0 1 auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-18); font-weight: var(--weight-medium); letter-spacing: -.01em; }
  .main small, .origin { display: none; }
  .line .main strong { font-size: var(--font-size-14); font-weight: 500; color: var(--color-updates-soft); }
  .versions { flex: none; font: var(--font-size-14) var(--font-family-mono); color: var(--color-ink-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .line .versions { font-size: var(--font-size-13); }
  .versions .unnamed { font-family: var(--font-family-ui); }
  .arrow { margin: 0 8px; color: var(--color-attention); }
  .arrow ~ .identity { color: var(--color-attention); }
  .versions .note { margin-left: 10px; font: var(--font-size-12) var(--font-family-ui); color: var(--color-ink-subtle); }
  .note-col { flex: none; min-width: 0; max-width: 100%; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .note-col:has(details[open]) { flex-basis: 100%; }
  .evidence > summary { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; font-size: var(--font-size-13); color: var(--color-attention); }
  .evidence > summary span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .evidence .chev { flex: none; filter: invert(1); }
  .evidence:is([data-state=current], [data-state=unknown]) > summary { color: var(--color-ink-muted); }
  .evidence > div { max-width: 560px; padding: 6px 0 12px; font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); }
  .local { margin-top: 6px; }
  .local summary { font-size: var(--font-size-13); color: var(--color-node-git); }
  .local h4 { margin-top: 8px; font-size: var(--font-size-12); font-weight: 500; color: var(--color-ink-subtle); }
  .small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .calm, .omitted { margin-top: 14px; }
  :is(.calm, .omitted) > summary { display: flex; align-items: baseline; gap: 14px; height: 34px; }
  .calm > summary strong { font-size: var(--font-size-16); font-weight: var(--weight-medium); color: var(--color-updates-soft); }
  .omitted > summary h4 { font-size: var(--font-size-14); font-weight: 500; color: var(--color-ink-muted); }
  .omitted > summary small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  :is(.calm, .omitted) > summary::after { content: '+'; color: var(--color-ink-subtle); }
  :is(.calm, .omitted)[open] > summary::after { content: '−'; }
  .lines { display: grid; min-width: 0; overflow: hidden; margin-inline: -6px; padding: 2px 6px 12px; }
  .empty { padding: 10px 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }

  /* the last operation, with a fixed place under the node list */
  .side { flex: 0 0 auto; max-height: 58%; overflow-y: auto; scrollbar-width: none; margin: 8px -6px 0; padding: 6px; scroll-padding-block: 8px; }
  .history-head h3 { margin-bottom: 18px; font-size: var(--font-size-13); font-weight: 500; letter-spacing: .12em; color: var(--color-ink-muted); }

  /* the top line: the screen's name, the environment, when it was checked, what the check found */
  .top { position: absolute; left: var(--top-left); right: var(--top-edge); top: 26px; display: flex; gap: 22px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .top > b { flex: none; font-size: var(--font-size-14); font-weight: var(--weight-medium); color: var(--color-ink); white-space: nowrap; }
  .top > small { flex: none; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .env { color: var(--color-updates-soft); }
  .found { min-width: 0; margin-left: auto; overflow: hidden; text-align: right; text-overflow: ellipsis; white-space: nowrap; font-size: var(--font-size-13); color: var(--color-updates-soft); }
  .found .c { color: var(--color-violet); }
  .found .n { color: var(--color-node-git); }
  .found em { font-style: normal; color: var(--color-attention); }
  .found i { margin: 0 10px; font-style: normal; color: var(--color-ink-subtle); }
  @media (max-width: 1400px) { .top { gap: 14px; } .top > small { display: none; } .found i { margin: 0 7px; } }

  /* the actions at the bottom right */
  .act { position: absolute; right: var(--edge); bottom: 44px; display: flex; align-items: center; gap: 16px; }
  .act > div { max-width: 330px; font-size: var(--font-size-13); line-height: 1.6; text-align: right; color: var(--color-ink-subtle); }
  .act > div small { font-size: inherit; }
  .act > div strong { display: block; font-weight: 500; color: var(--color-ink-muted); }
  .act > button { display: inline-flex; align-items: center; height: 56px; padding: 0 30px; border: 0; border-radius: var(--radius-pill); cursor: pointer;
    background: var(--color-line); color: var(--color-ink); font: inherit; font-size: var(--font-size-16); font-weight: var(--weight-medium); transition: transform .3s var(--e), filter .3s; }
  .act > button.primary { background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); }
  .act > button:hover:not(:disabled) { transform: scale(1.04); filter: brightness(1.06); }
  .act > button:disabled { opacity: .45; cursor: default; }
  @media (max-width: 1400px) { .act { bottom: 30px; } .act > div { display: none; } .act > button { height: 48px; padding: 0 24px; } }
  .script { position: relative; display: inline-flex; align-items: center; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); cursor: pointer; white-space: nowrap; }
  .script input { position: absolute; opacity: 0; pointer-events: none; }
  .script i { position: relative; display: block; flex: none; width: 34px; height: 20px; border-radius: var(--radius-pill); background: var(--color-line-strong); transition: background .25s; }
  .script i::after { content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--color-updates-soft); transition: transform .25s var(--e), background .25s; }
  .script input:checked + i { background: color-mix(in srgb, var(--color-accent) 33%, transparent); }
  .script input:checked + i::after { transform: translateX(14px); background: var(--color-accent); }
  .script input:focus-visible + i { outline: var(--focus-outline); outline-offset: var(--focus-gap); }

  /* while the installation is read: one quiet line where the version will stand */
  .reading { margin: 14px 0 0; font-size: var(--font-size-28); font-weight: var(--weight-light); letter-spacing: -.01em; line-height: 1.25; color: var(--color-updates-core-light); animation: reading 2.6s ease-in-out infinite; }
  @media (max-width: 1400px) { .reading { font-size: var(--font-size-22); } }
  @keyframes reading { 0%, 100% { opacity: .38; } 50% { opacity: .9; } }
  .wait-error { max-width: 460px; margin: 14px 0 16px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); }
  :host-context([data-motion=reduced]) :is(.beam, .reading, .old.bak) { animation: none; }
  :host-context([data-motion=reduced]) * { transition: none; }
`;
