// The custom nodes screen: the names are the screen. A node that is on carries light in the line before its name, in the
// colour of where it came from. Moved from src/studio-comfy-manager.css 591-882 (2026-12-20): same places and sizes;
// near-identical colours and 1-step type sizes merged into ui/design-values.css (SCREEN.md lists them).
import { css } from 'lit';

/** What both management screens share: plain text elements and buttons, the busy line and the failure line. */
export const managerStyles = css`
  h3, h4, p, dl, dd, dt, ul { margin: 0; padding: 0; font: inherit; }
  ul { list-style: none; }
  /* plain buttons: no look of their own (zero weight, so each kind below sets its own) */
  :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
  :where(button.bare:disabled) { opacity: .35; cursor: default; }
  button.bare:focus-visible, a:focus-visible { outline: 2px solid var(--color-ink-faint); outline-offset: 3px; border-radius: var(--radius-4); }
  a { color: inherit; text-decoration: none; }
  .go::after { content: ' →'; }
  .working { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); margin: 0; padding: 6px 16px; border-radius: var(--radius-16); background: var(--color-line); font-size: var(--font-size-13); color: var(--color-ink); }
  /* a failure stands at the right of the top line; pressing it puts it away */
  .failure { position: absolute; right: var(--top-edge); top: 24px; max-width: min(760px, 48%); margin: 0;
    color: var(--color-danger); font-size: var(--font-size-14); line-height: 1.5; text-align: right; cursor: pointer; animation: nx-open .4s var(--e); }
  .failure::after { content: '  ×'; color: var(--color-ink-faint); }
  @media (max-width: 1400px) { .failure { max-width: 44%; font-size: var(--font-size-13); } }
  @keyframes nx-open { from { opacity: 0; transform: translateY(14px); } }
`;

export const nodesStyles = css`
  :host {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-stage); color: var(--color-ink); isolation: isolate; font-size: var(--font-size-14); line-height: 1.5;
    --e: cubic-bezier(.2, .8, .2, 1);
    /* the inset of the top line and the room for the side column, by page width (old @media max-width:1400px) */
    --edge: 56px; --side: min(500px, 30cqw); --wall-left: 150px; --wall-gap: 330px; --wall-room: 190px; --wall-fill: 46cqh;
    --top-edge: max(56px, calc(50% - 1020px + 56px)); --top-left: var(--top-edge); --rows-left: var(--wall-left);
  }
  @media (max-width: 1400px) { :host { --edge: 36px; --wall-left: 120px; --wall-gap: 190px; --wall-room: 180px; --wall-fill: 40cqh; } }
  /* The app's floating side menu: the top line and the names stand clear of it (old src/sidebar-island.css: 84px, 198px). */
  @media (min-width: 721px) and (min-height: 860px) { :host { --top-left: 84px; } }
  @media (min-width: 1401px) and (min-height: 860px) { :host { --rows-left: 198px; } }
  /* Painted in page order (no z-index): the light, the names and the side, the top line, then the busy and failure lines. */
  .bg { position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(900px 700px at 18% 60%, var(--color-nodes-light-1), transparent 70%), radial-gradient(700px 600px at 85% 10%, var(--color-nodes-light-2), transparent 70%); }

  /* the top line: the screen's name, the environment, the filters */
  .top { position: absolute; left: var(--top-left); right: var(--top-edge); top: 26px;
    display: flex; gap: 22px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  @media (max-width: 1400px) { .top { gap: 14px; } }
  .top > b { flex: none; color: var(--color-ink); font-weight: var(--weight-medium); white-space: nowrap; }
  .filters { flex: none; display: flex; gap: 18px; margin-left: 14px; transition: opacity var(--duration-base); }
  .filters button { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; transition: color var(--duration-fast); }
  .filters button:hover, .filters button[aria-pressed=true] { color: var(--color-ink); }
  .filters small { margin-left: 5px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }

  /* the wall of names */
  .work { position: absolute; top: 0; bottom: 0; left: 50%; width: min(100%, 2040px); transform: translateX(-50%); container-type: size; }
  .wall, .side { --fs: clamp(var(--font-size-wall-min), min(calc(var(--wall-fill) / (var(--n) + 1.4)), calc((100cqw - var(--wall-gap) - var(--side)) / (var(--len) * .6))), var(--font-size-wall-max)); }
  .wall { position: absolute; inset: 84px 0 0 0; transition: filter .5s, opacity .5s; }
  .rows { height: 100%; overflow-y: auto; scrollbar-width: none; padding: 8cqh 0 26cqh var(--rows-left);
    mask: linear-gradient(transparent, var(--color-ink) 9%, var(--color-ink) 80%, transparent); }
  .row { position: relative; display: flex; align-items: baseline; gap: 22px; width: max-content; max-width: calc(100cqw - var(--wall-room) - var(--side)); padding: 5px 0;
    --o: var(--color-node-local); --c: var(--o); }
  .row[data-source=git] { --o: var(--color-node-git); }
  .row[data-source=registry] { --o: var(--color-violet); }
  .row[data-review] { --c: var(--color-attention); }
  :host([data-enter]) .row { animation: nx-in .7s var(--e) both; animation-delay: calc(var(--i) * 55ms); }
  @keyframes nx-in { from { opacity: 0; transform: translateY(18px); } }
  .name { all: unset; box-sizing: border-box; min-width: 0; cursor: pointer; }
  .name strong { display: block; font-size: var(--fs); font-weight: var(--weight-bold); letter-spacing: -.035em; line-height: 1.12; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    transition: letter-spacing .45s var(--e);
    background: linear-gradient(100deg, var(--color-ink) 0 42%, var(--color-glow-warm) 48%, var(--c) 50%, var(--color-glow-warm) 52%, var(--color-ink) 58% 100%);
    background-size: 260% 100%; background-position: 130% 0; background-clip: text; -webkit-text-fill-color: transparent; }
  .row:hover .name strong { letter-spacing: -.02em; animation: nx-sweep 2.6s linear infinite; }
  @keyframes nx-sweep { from { background-position: 130% 0; } to { background-position: -130% 0; } }
  .meta { display: flex; gap: 14px; align-items: baseline; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .meta .version { font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-muted); }
  .meta .origin { color: var(--o); opacity: .92; }
  .meta .origin::before { content: ''; display: inline-block; width: 14px; height: 2px; margin-right: 7px; vertical-align: middle; border-radius: var(--radius-4); background: currentcolor; }
  .meta .flag { color: var(--color-attention); }
  .meta .awiw { color: var(--color-ink); }
  /* the line before the name: a switch; light runs along it while the node is on */
  .pw { position: absolute; right: calc(100% + 18px); top: 50%; width: 96px; height: 22px; transform: translateY(-50%); }
  @media (max-width: 1400px) { .pw { width: 72px; } }
  .pw::before { content: ''; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: linear-gradient(90deg, transparent, var(--c)); opacity: .55; transition: opacity .4s; }
  .pw::after { content: ''; position: absolute; top: 50%; left: 0; width: 34px; height: 3px; margin-top: -1.5px; border-radius: var(--radius-4);
    background: linear-gradient(90deg, transparent, var(--c) 70%, var(--color-glow-warm)); filter: drop-shadow(0 0 6px var(--c));
    animation: nx-run var(--pd, 2.8s) linear infinite; animation-delay: var(--dl, 0s); }
  @keyframes nx-run { from { left: -10px; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } to { left: 66px; opacity: 0; } }
  .pw:hover::before { opacity: 1; }
  .pw:disabled { opacity: 1; }
  .row[data-off] .name strong { animation: none; background: none; -webkit-text-fill-color: transparent; -webkit-text-stroke: 1px var(--color-ink-faint); }
  .row[data-off] .pw::after { animation: none; opacity: 0; }
  .row[data-off] .pw::before { opacity: .18; background: var(--color-ink); }
  .row[data-off] .meta { opacity: .6; }
  .empty { font-size: var(--font-size-20); font-weight: var(--weight-light); color: var(--color-ink-subtle); }
  /* the app's "reduce motion": the light stands still and names arrive at once */
  :host-context([data-motion=reduced]) :is(.row, .row:hover .name strong, .reading, .one) { animation: none; }
  :host-context([data-motion=reduced]) .pw::after { animation: none; left: 30px; }
  /* many nodes: one strip that swells where the pointer is */
  :host([data-many]) .rows { padding-top: 19cqh; padding-bottom: 34cqh; }
  :host([data-many]) .strip { position: relative; height: calc(var(--n) * 40px); --fs: var(--font-size-28); }
  :host([data-many]) .row { position: absolute; left: 0; top: calc(var(--k) * 40px); height: 40px; align-items: center; padding: 0; animation: none; transform-origin: left center; will-change: transform; }
  @media (max-width: 1400px) {
    .row { flex-direction: column; align-items: flex-start; gap: 0; padding: 4px 0 8px; }
    .meta { font-size: var(--font-size-12); }
    .pw { top: calc(var(--fs) * .56 + 4px); }
    :host([data-many]) .row { flex-direction: row; align-items: center; gap: 16px; padding: 0; }
    :host([data-many]) .pw { top: 50%; }
  }

  /* the right side: find and bring in, what was taken out, the last operation */
  .side { position: absolute; right: calc(var(--edge) + 16px); top: 19cqh; bottom: 0; width: var(--side); padding-bottom: 60px; overflow-y: auto; scrollbar-width: none; transition: opacity .4s; }
  @media (max-width: 1400px) { :host { --side: min(340px, 32cqw); } .side { right: 36px; } }
  h4.label, .history-head h3 { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); margin-bottom: 14px; }
  .find { display: block; width: 100%; height: 64px; padding: 0 24px; border: 0; outline: 0; border-radius: var(--radius-16); appearance: none;
    background: var(--color-line); color: var(--color-ink); font-family: var(--font-family-ui); font-size: var(--font-size-13); line-height: 1; transition: background var(--duration-fast); }
  .find:focus { background: var(--color-line-strong); }
  .find::placeholder { color: var(--color-ink-faint); }
  .find::-webkit-search-cancel-button { display: none; }
  @media (max-width: 1400px) { .find { height: 52px; padding: 0 18px; font-size: var(--font-size-16); border-radius: var(--radius-16); } }
  .lime { display: inline-flex; align-items: center; height: 46px; margin-top: 14px; padding: 0 22px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent);
    font-size: var(--font-size-14); font-weight: var(--weight-bold); transition: transform .3s var(--e), filter var(--duration-fast); }
  .lime:hover:not(:disabled) { transform: translateY(-2px); filter: brightness(1.06); }
  .lime.wide { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 46px; }
  .hint { margin-top: 14px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
  .link { display: inline-block; font-size: var(--font-size-14); color: var(--color-node-git); }
  .link:hover { color: var(--color-ink); }
  .browse { margin-top: 10px; }
  .kind { display: flex; gap: 16px; align-items: baseline; margin-top: 16px; font-size: var(--font-size-14); color: var(--color-node-git); }
  .kind .browse { margin-left: auto; margin-top: 0; }
  .input-row { display: flex; gap: 12px; align-items: flex-end; margin-top: 14px; }
  .input-row label { flex: 1; }
  .soft { height: 46px; padding: 0 16px; border-radius: var(--radius-12); background: var(--color-line); font-size: var(--font-size-14); white-space: nowrap; }
  label.field { display: block; }
  label.field > span { display: block; margin: 10px 0 6px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  label.field input { display: block; width: 100%; height: 46px; padding: 0 16px; border: 0; outline: 0; border-radius: var(--radius-12); appearance: none;
    background: var(--color-line); color: var(--color-ink); font-family: var(--font-family-ui); font-size: var(--font-size-14); line-height: 1; }
  details.more { margin-top: 16px; }
  details.more > summary { list-style: none; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color var(--duration-fast); }
  details.more > summary::-webkit-details-marker { display: none; }
  details.more > summary:hover { color: var(--color-ink); }
  details.more p { margin-top: 8px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-subtle); }
  /* where the new node will go: only the line and the full path (the folder and the help are for screen readers' order only) */
  .destination { display: grid; margin-top: 18px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .destination > :is(span:first-child, code, p:not(.path-error)) { display: none; }
  .destination strong { margin-top: 4px; font-family: var(--font-family-mono); font-size: var(--font-size-14); line-height: 1.55; font-weight: var(--weight-regular); color: var(--color-ink); word-break: break-all; }
  .path-error { margin-top: 8px; font-size: var(--font-size-14); color: var(--color-danger); }
  form > .lime { margin-top: 22px; }
  .state { margin-top: 16px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .packages { margin-top: 6px; max-height: 36cqh; overflow-y: auto; scrollbar-width: none; }
  .packages button { display: block; width: 100%; padding: 8px 0; }
  .packages strong { display: block; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.25; color: var(--color-ink-muted); transition: color var(--duration-fast); overflow-wrap: anywhere; }
  .packages button:hover strong { color: var(--color-ink); }
  .packages small { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .package { margin-top: 16px; }
  .package-head { display: flex; gap: 14px; align-items: baseline; }
  .package-head h3 { flex: 1; min-width: 0; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.2; overflow-wrap: anywhere; }
  .package-head button { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .intro { margin-top: 8px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
  .package-facts { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 5px 14px; margin-top: 12px; font-size: var(--font-size-13); }
  .package-facts dt { color: var(--color-ink-subtle); }
  .package-facts dd { color: var(--color-ink); word-break: break-all; }
  .versions { margin-top: 14px; }
  .versions > span { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); margin-bottom: 6px; }
  .versions > div { display: flex; flex-wrap: wrap; gap: 4px 16px; max-height: 92px; overflow-y: auto; scrollbar-width: none; }
  .versions button { font: var(--font-size-14) var(--font-family-mono); color: var(--color-ink-subtle); padding: 3px 0; transition: color var(--duration-fast); }
  .versions button:hover:not(:disabled) { color: var(--color-ink); }
  .versions button[aria-pressed=true] { color: var(--color-node-git); }
  .versions small { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); }
  .version-info { margin-top: 12px; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .version-info summary { color: var(--color-ink-subtle); cursor: pointer; }
  .package-actions { display: flex; gap: 16px; align-items: center; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .package-actions .lime { margin-left: auto; }
  .check { display: flex; gap: 8px; align-items: center; margin-top: 10px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .away { margin-top: 7cqh; }
  .away-row { display: flex; gap: 16px; align-items: baseline; padding: 5px 0; }
  .away-row > span { min-width: 0; margin-right: auto; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.03em; -webkit-text-stroke: 1px var(--color-ink-faint); color: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  @media (max-width: 1400px) { .away-row > span { font-size: var(--font-size-18); } }
  .away-row button { font-size: var(--font-size-13); color: var(--color-node-git); white-space: nowrap; }
  .away-row button.ask { color: var(--color-ink-muted); }
  .away-row button.purge, .away-row em { color: var(--color-danger); }
  .away-row em { font-size: var(--font-size-13); font-style: normal; white-space: nowrap; }
  .last { margin-top: 6cqh; }
  .more-line { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: baseline; margin-top: 5cqh; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .more-line strong { font-weight: var(--weight-medium); color: var(--color-ink-muted); }
  .more-line small { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); margin-left: 6px; }
  .more-line p { flex-basis: 100%; font-size: var(--font-size-13); }

  /* one node, opened where it stands */
  :host([data-open]) .wall { filter: blur(9px); opacity: .22; pointer-events: none; }
  :host([data-open]) :is(.side, .filters) { opacity: 0; pointer-events: none; }
  .one { position: absolute; inset: 0; padding: 17cqh 120px 40px var(--wall-left); overflow-y: auto; scrollbar-width: none; animation: nx-open .5s var(--e); }
  @media (max-width: 1400px) { .one { padding: 15cqh 48px 30px 120px; } }
  .back { position: absolute; left: var(--edge); top: 84px; font-size: var(--font-size-13); color: var(--color-ink-muted); transition: color var(--duration-fast); }
  .back:hover { color: var(--color-ink); }
  .one h3.title { --title: min(var(--font-size-node-title-max), calc((100cqw - 300px) / (var(--len) * .6))); font-size: var(--title);
    font-weight: var(--weight-bold); letter-spacing: -.05em; line-height: 1; white-space: nowrap; color: var(--color-ink); }
  .one[data-off] h3.title { -webkit-text-stroke: 1.5px var(--color-ink-faint); color: transparent; }
  .one { --o: var(--color-node-local); }
  .one[data-source=git] { --o: var(--color-node-git); }
  .one[data-source=registry] { --o: var(--color-violet); }
  .switch-line { display: flex; align-items: center; gap: 18px; margin-top: 26px; }
  .sw { position: relative; flex: none; width: 74px; height: 38px; border-radius: var(--radius-pill); background: var(--color-line-strong); transition: background var(--duration-base); }
  .sw::after { content: ''; position: absolute; left: 5px; top: 5px; width: 28px; height: 28px; border-radius: 50%; background: var(--color-ink-muted);
    transition: transform .35s var(--e), background var(--duration-base), box-shadow var(--duration-base); }
  .sw[aria-checked=true] { background: color-mix(in srgb, var(--o) 24%, transparent); color: var(--o); }
  .sw[aria-checked=true]::after { transform: translateX(36px); background: var(--o); box-shadow: var(--shadow-glow-wide); }
  .switch-line b { font-size: var(--font-size-20); font-weight: var(--weight-medium); white-space: nowrap; }
  .switch-line small { font-size: var(--font-size-14); line-height: 1.5; color: var(--color-ink-muted); max-width: 560px; }
  .body { display: grid; grid-template-columns: minmax(0, 560px) minmax(0, 420px); gap: 90px; margin-top: 54px; }
  @media (max-width: 1400px) { .body { gap: 44px; margin-top: 36px; } }
  .facts { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 9px 18px; font-size: var(--font-size-16); line-height: 1.5; }
  .facts dt { font-size: var(--font-size-14); color: var(--color-ink-subtle); }
  .facts dd { color: var(--color-ink); word-break: break-all; }
  .facts code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.5; }
  .facts a { color: var(--color-node-git); }
  .notice, .source-help { margin-top: 22px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); max-width: 540px; }
  .notice, .source-help.warning { color: var(--color-attention); }
  .change-actions { display: flex; gap: 16px; align-items: baseline; margin-top: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .change-actions button { font-size: var(--font-size-14); color: var(--color-ink); }
  .included { margin-top: 24px; }
  .included h4 { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); margin-bottom: 8px; }
  .included span { display: inline-block; margin: 0 12px 4px 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .does .actions button, .own button.act { display: block; padding: 9px 0; font-size: var(--font-size-18); font-weight: var(--weight-medium); color: var(--color-ink); transition: color var(--duration-fast), transform .3s var(--e); }
  .does .actions button:hover:not(:disabled), .own button.act:hover:not(:disabled) { transform: translateX(8px); }
  .does .run { margin-top: 18px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); max-width: 420px; }
  .does .run button { margin-left: 8px; font-size: var(--font-size-14); color: var(--color-node-git); }
  .own { margin-top: 30px; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .own strong { font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .14em; color: var(--color-ink-subtle); }
  .own .act { flex-basis: 100%; }
  .node-history { margin-top: 30px; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .node-history > div { display: flex; gap: 12px; align-items: baseline; padding: 2px 0; }
  .node-history a { display: inline-block; margin-top: 8px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }

  /* while the installation is being read */
  .reading, .wait-error { position: absolute; left: var(--wall-left); top: 22cqh; }
  .reading { font-size: var(--font-size-28); font-weight: var(--weight-light); color: var(--color-ink); animation: nx-breathe 2.6s ease-in-out infinite; }
  @media (max-width: 1400px) { .reading { font-size: var(--font-size-22); } }
  @keyframes nx-breathe { 0%, 100% { opacity: .38; } 50% { opacity: .9; } }
  .wait-error { max-width: 560px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-attention); }

  /* tall pages: the names and the side column sit in the middle (old @container min-height:1300px) */
  @container (min-height: 1300px) {
    :host(:not([data-many])) .rows { padding-top: calc(50cqh - 84px - var(--n) * (var(--fs) * 1.12 + 10px) / 2 - 3cqh); }
    :host(:not([data-many])) .side { top: calc(50cqh - var(--n) * (var(--fs) * 1.12 + 10px) / 2 - 3cqh); }
    .one { padding-top: calc(50cqh - 330px); }
    h4.label, .history-head h3 { font-size: var(--font-size-14); }
    .find { height: 76px; font-size: var(--font-size-28); border-radius: var(--radius-24); padding: 0 28px; }
    .hint, .browse .link, .kind { font-size: var(--font-size-16); }
    .away-row > span { font-size: var(--font-size-28); }
    .away-row button, .history-head a { font-size: var(--font-size-16); }
    .meta { font-size: var(--font-size-16); }
    .meta .version { font-size: var(--font-size-14); }
  }
`;
