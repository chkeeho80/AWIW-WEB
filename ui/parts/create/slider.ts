import {css,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';

// A number that is slid: its name, the number itself (typed when wanted, also past the slider's end) and the slider under them.
type Slider={label:string;value:number;min:number;max:number;step:number|'any';change:(value:number,e:Event)=>void;
  /** The part of the range people really use. */
  from?:number;to?:number;field?:string;editing?:string;note?:string;disabled?:boolean};
export function slider({label,value,min,max,step,change,from=min,to=max,field,editing,note,disabled}:Slider){
  const heard=(e:Event)=>{const input=e.target as HTMLInputElement;if(input.validity.valid)change(input.valueAsNumber,e)};
  const at=Math.min(1,Math.max(0,(value-from)/(to-from)));
  return html`<div class="slider"><label><span>${label}</span><input type="number" required data-ci-field=${field??nothing} data-work-editing=${editing??nothing}
      min=${min} max=${max} step=${step} ?disabled=${disabled} .value=${live(String(value))} @input=${heard}></label>
    <input type="range" aria-label=${label} min=${from} max=${to} step=${step} ?disabled=${disabled} style="--at:${at}" .value=${live(String(value))} @input=${heard}>
    ${note?html`<small>${note}</small>`:nothing}</div>`;
}
export const sliderStyles=css`
  .slider {display:grid;gap:4px;width:150px}
  .slider label {display:flex;align-items:baseline;justify-content:space-between;gap:10px}
  .slider input[type=number] {width:6ch;height:26px;padding:0;border:0;border-radius:var(--radius-6);background:transparent;color:var(--create-paper);font-size:var(--font-size-16);font-weight:700;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
  .slider input[type=number]::-webkit-inner-spin-button {appearance:none}
  .slider input[type=range] {appearance:none;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--color-accent) calc(var(--at) * 100%),var(--create-line) 0) center/100% 3px no-repeat;cursor:pointer}
  .slider input[type=range]::-webkit-slider-thumb {appearance:none;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--create-paper);transition:scale var(--duration-fast)}
  .slider input[type=range]:is(:hover,:active)::-webkit-slider-thumb {scale:1.2}
  .slider small {color:var(--create-muted)}
`;
