// The off scene's picture: four ComfyUI-like nodes joined by wires, with light running along the wires. The same drawing
// as the old screen (src/comfy-workspace.js ensureSurface); styles.ts colours it.
import { svg } from 'lit';

const node = (x: number, y: number, h: number, rows: number) => svg`<g class="node"><rect x=${x} y=${y} width="260" height=${h} rx="14"/><path d="M${x + 18} ${y + 30}h109"/>
  ${Array.from({ length: rows }, (_, i) => svg`<path class="row" d="M${x + 18} ${y + 62 + i * 26}h${i % 2 ? 130 : 177}"/>`)}</g>`;
const WIRES = ['M330 190C380 190 380 150 430 150', 'M330 230C380 230 380 420 430 420', 'M690 150C750 150 750 270 810 270', 'M690 420C750 420 750 330 810 330'];

export const offlineArt = svg`<svg class="art" viewBox="0 0 1180 620" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
  ${node(70, 120, 170, 3)}${node(430, 60, 190, 4)}${node(430, 340, 160, 3)}
  <g class="node"><rect x="810" y="180" width="300" height="250" rx="14"/><path d="M828 210h126"/><rect class="pic" x="828" y="232" width="264" height="180" rx="8"/></g>
  ${WIRES.map(d => svg`<path class="wire" d=${d}/>`)}
  ${WIRES.map((d, i) => svg`<path class="light" style=${`--i:${i}`} pathLength="100" d=${d}/>`)}
</svg>`;
