import {css} from 'lit';

/** The line of light under the chosen tool; it slides to the next one. The bar carries data-light. */
export const toolLight=css`
[data-light] {position:relative}
[data-light]:has([aria-pressed=true])::after {position:absolute;content:'';left:var(--at);width:var(--width);bottom:0;height:2px;background:var(--color-accent);transition:left var(--duration-slow) var(--ease-motion),width var(--duration-slow) var(--ease-motion);box-shadow:var(--shadow-edit-beam)}
`;
export function placeLight(root){
  const bar=root.querySelector('[data-light]'),tool=bar?.querySelector('[aria-pressed=true]');
  if(!tool)return;
  bar.style.setProperty('--at',tool.offsetLeft+'px');
  bar.style.setProperty('--width',tool.offsetWidth+'px');
}
