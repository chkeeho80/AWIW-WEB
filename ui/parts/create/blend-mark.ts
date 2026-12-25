// The mark of a blend: a small triangle whose three corners are its models, with light from each as thick as its share. Every ratio
// has its own shape, so the same mark stands wherever the blend is named.
import {css,html,svg} from 'lit';
import {BLEND_PARTS} from '../../../shared/model-blend.js';

const CORNERS=[[13,1],[1,22],[25,22]],TONES=['first','second','third'];
export function blendMark(shares:number[]){
  const [x,y]=[0,1].map(axis=>shares.reduce((sum,share,i)=>sum+CORNERS[i][axis]*share/BLEND_PARTS,0));
  return html`<svg class="blend-mark" viewBox="0 0 26 24" fill="none" stroke-linecap="round" aria-hidden="true"><path class="edge" d="M13 1 1 22H25Z" stroke-linejoin="round"/>
    ${shares.map((share,i)=>share?svg`<path d=${`M${CORNERS[i].join(' ')}L${x} ${y}`} style=${`stroke:var(--blend-${TONES[i]})`} stroke-width=${1+share*.3}/>`:'')}<circle cx=${x} cy=${y} r="2.6"/></svg>`;
}
export const blendMarkStyles=css`
  .blend-mark {flex:none;width:19px;aspect-ratio:26/24;overflow:visible}
  .blend-mark .edge {stroke:color-mix(in srgb,var(--color-ink) 28%,transparent);stroke-width:1.2}
  .blend-mark circle {fill:var(--color-ink)}
`;
