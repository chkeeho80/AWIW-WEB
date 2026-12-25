import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as tr} from '../../../shared/i18n.js';
import {signatureDefaults} from '../../../shared/signature-shape.js';

// The words both editors put in the row of the tool in hand (their looks are in dock.ts).
export const signed=(value:number)=>value>0?'+'+value:value<0?'−'+-value:'0';
export const word=(label:unknown,on:boolean,run:(e:Event)=>void,note:unknown=nothing)=>html`<button type="button" aria-pressed=${on} @click=${run}>${label}${note===nothing?nothing:html`<u>${note}</u>`}</button>`;
export const gap=html`<i class="gap"></i>`;
export const colourWell=(label:unknown,value:string,change:(value:string)=>void)=>html`<label class="size">${label}<input type="color" .value=${live(value)} @input=${(e:Event)=>change((e.target as HTMLInputElement).value)}></label>`;

type Drag={label:string;value:number;min:number;max:number;step?:number;rest?:number;show?:(value:number)=>string;change:(value:number)=>void};
/** A word whose value follows the hand sideways; the wheel and the arrow keys move it a step, a double click puts it back. */
export function dragWord({label,value,min,max,step=1,rest=0,show=String,change}:Drag){
  const set=(next:number)=>{const v=Math.round(Math.min(max,Math.max(min,next))/step)*step;if(v!==value)change(Number(v.toFixed(2)))};
  return html`<span class="drag" role="slider" tabindex="0" aria-label=${label} aria-valuemin=${min} aria-valuemax=${max} aria-valuenow=${value} aria-valuetext=${show(value)}
    @pointerdown=${(e:PointerEvent)=>{
      if(e.button)return;
      const el=e.currentTarget as HTMLElement,from=e.clientX,start=value,stop=new AbortController(),{signal}=stop;
      el.setPointerCapture(e.pointerId);
      el.addEventListener('pointermove',m=>set(start+(m.clientX-from)*(max-min)/420),{signal});
      for(const end of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(end,()=>stop.abort(),{signal});
    }}
    @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();set(value-Math.sign(e.deltaY)*step*(max-min>50*step?2:1))}}}
    @dblclick=${()=>change(rest)}
    @keydown=${(e:KeyboardEvent)=>{const way=['ArrowRight','ArrowUp'].includes(e.key)?1:['ArrowLeft','ArrowDown'].includes(e.key)?-1:0;if(way){e.preventDefault();set(value+way*step)}}}>${label}<b>${show(value)}</b></span>`;
}

type Tone={key:string;label:unknown;value:number;on:boolean;pick:()=>void;change:(value:number)=>void};
/** One side of light and colour: picked here, changed by dragging on the picture (or the wheel and the arrow keys here). */
export const toneWord=({key,label,value,on,pick,change}:Tone)=>html`<button type="button" class="tone" data-key=${key} aria-pressed=${on} style=${styleMap({'--v':String(value)})}
  @click=${pick} @dblclick=${()=>change(0)}
  @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();change(value-Math.sign(e.deltaY)*2)}}}
  @keydown=${(e:KeyboardEvent)=>{const way=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(way){e.preventDefault();change(value+way)}}}>${label}${value?html`<u>${signed(value)}</u>`:nothing}</button>`;

type Mark={id:string;url:string;name:string;kind:string};
export function signatureWords(stamps:Mark[],state:object|null,change:(state:object|null)=>void,openBox:()=>void){
  const rest=signatureDefaults(),s={...rest,...state},set=(patch:object)=>change({...s,...patch}),chosen=stamps.find(row=>row.id===s.id);
  const tones=['auto','light','dark'],tone=tones.indexOf(s.tone);
  return html`${word(tr('없음','None'),!chosen,()=>change(null))}
    ${stamps.map(row=>html`<button type="button" class="mark" data-kind=${row.kind} aria-pressed=${row.id===s.id} title=${row.name} @click=${()=>set({id:row.id})}><img src=${row.url} alt=${row.name}></button>`)}
    ${word(tr('서명함','Signature box'),false,openBox)}
    ${chosen?html`${gap}${word(tr(['색 자동','밝게','어둡게'][tone],['Auto colour','Light','Dark'][tone]),tone>0,()=>set({tone:tones[(tone+1)%3]}))}
      ${word(tr('외곽선','Outline'),!!s.halo,()=>set({halo:!s.halo}))}
      ${dragWord({label:tr('크기','Size') as string,value:s.size,min:4,max:40,rest:rest.size,change:size=>set({size})})}
      ${dragWord({label:tr('진하기','Opacity') as string,value:s.opacity,min:10,max:100,rest:rest.opacity,change:opacity=>set({opacity})})}`:nothing}`;
}
