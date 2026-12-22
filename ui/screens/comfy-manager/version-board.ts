// The picture beside the Updates words: the core is one column of light, every custom node a small bundle of thin lines
// of light beside it (offered ones warm and quicker, left-out ones dim and lower; with no nodes the core's own lines).
// The installed version, the offered one above it and up to five earlier ones stand as marks on the column. Pointing at
// a node's row or line lights that node in both places. Moved from src/comfy-manager-layout.js and
// src/studio-comfy-manager.css (.upx-figure; 2026-12-20).
import { css, html, nothing } from 'lit';
import type { Strand } from './view.ts';

type Board = { strands: readonly Strand[]; installed: string; latest: string; coreMoves: boolean; earlier: readonly string[]; picked: ReadonlySet<string>; hot: string };

export function versionBoard(board: Board) {
  return html`<div class="figure" ?data-dim=${Boolean(board.hot)} aria-hidden="true"><span class="col"><i></i></span>
    ${board.strands.map(strand => html`<span class="str" data-id=${strand.id} ?data-off=${strand.off} ?data-up=${strand.up} ?data-own=${strand.own}
      ?data-picked=${strand.up && board.picked.has(strand.id)} ?data-hot=${Boolean(board.hot) && strand.id === board.hot}
      style=${`--f:${strand.f};--t:${strand.t}%;--d:${strand.d}s;--dl:${strand.dl}s`}><b></b></span>`)}
    ${board.coreMoves ? html`<span class="tick next" style="top:9%">${board.latest}</span>` : nothing}
    <span class="tick now" style="top:22%">${board.installed}</span>
    ${board.earlier.map((version, index) => html`<span class="tick" style=${`top:${34 + index * 10}%;opacity:${(.8 - index * .13).toFixed(2)}`}>${version}</span>`)}</div>`;
}

export const boardStyles = css`
  .figure { position: absolute; left: var(--figure-left); top: 50%; width: calc(var(--px) * 2); height: clamp(420px, 62%, 640px); transform: translateY(-52%); pointer-events: none; }
  .col { position: absolute; left: 30%; top: 6%; bottom: 16%; width: 14px; border-radius: var(--radius-8); background: var(--column-updates); box-shadow: var(--shadow-updates-column); transition: background .8s; }
  :host([data-core-found]) .col { background: var(--column-updates-found); }
  .col i { position: absolute; inset: 0; border-radius: var(--radius-8); overflow: hidden; mask: linear-gradient(transparent, var(--color-stage) 22%, var(--color-stage) 78%, transparent); }
  .col i::before, .col i::after { content: ''; position: absolute; left: -40%; right: -40%; height: 210px; top: 100%; background: var(--glow-updates-rise); animation: rise 7s linear infinite; }
  .col i::after { height: 130px; opacity: .7; animation-delay: -3.4s; }
  @keyframes rise { from { top: 100%; } to { top: -210px; } }
  .str { --c: var(--color-node-git); position: absolute; display: block; top: var(--t); bottom: 16%; left: calc(30% + 30px + var(--f) * var(--px)); width: 14px; transition: opacity .3s;
    mask: linear-gradient(transparent, var(--color-stage) 20%, var(--color-stage) 80%, transparent); }
  .str::before { content: ''; position: absolute; left: 6px; width: 2px; top: 0; bottom: 0; border-radius: var(--radius-4); color: var(--c); background: var(--c); opacity: .62; box-shadow: var(--shadow-updates-strand); transition: opacity .3s; }
  .str b { position: absolute; left: 0; right: 0; height: 150px; top: 100%; animation: rise var(--d) linear infinite; animation-delay: var(--dl);
    background: var(--glow-updates-tip), linear-gradient(var(--color-updates-tail), var(--c) 30%, transparent) 50% 10px / 2px 140px no-repeat; }
  .str[data-off] { --c: var(--color-updates-off); }
  .str[data-off]::before { opacity: .3; box-shadow: none; }
  .str[data-off] b { opacity: .45; }
  .str[data-up] { --c: var(--color-attention); }
  .str[data-up]::before { left: 5px; width: 4px; opacity: .55; box-shadow: var(--shadow-updates-strand-up); }
  .str[data-up][data-picked]::before { opacity: .95; }
  .str[data-up] b { background: var(--glow-updates-tip-up), linear-gradient(var(--color-updates-tail), var(--c) 30%, transparent) 50% 10px / 4px 140px no-repeat; }
  .str[data-own] { --c: var(--color-violet); }
  .str[data-own]::before { opacity: .42; }
  .figure[data-dim] .str:not([data-hot]) { opacity: .28; }
  .tick { position: absolute; left: calc(30% - 96px); width: 84px; text-align: right; font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-subtle); transform: translateY(-50%); white-space: nowrap; }
  .tick::after { content: ''; position: absolute; left: calc(100% + 4px); top: 50%; width: 8px; height: 1px; background: var(--color-ink-faint); }
  .tick.now { color: var(--color-updates-core-light); font-size: var(--font-size-14); }
  .tick.next { color: var(--color-attention); }
  :host-context([data-motion=reduced]) .col i::before, :host-context([data-motion=reduced]) .col i::after, :host-context([data-motion=reduced]) .str b { animation: none; }
`;
