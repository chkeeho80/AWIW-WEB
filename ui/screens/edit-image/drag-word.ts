import {html} from 'lit';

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
