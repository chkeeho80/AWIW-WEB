import {css,html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';

// A word of a sentence that is turned where it stands: wheel, drag, arrow keys, or a press on the word above or below.
// A press on the word itself opens its whole list. Voice says who speaks with it, Image how the picture looks.
type WordDial={key:string;words:string[];now:number;open:boolean;turn:(to:number,e:Event)=>void;press:()=>void;label?:string;disabled?:boolean};
const WINDOW=2,ALL=40; // a long list (the styles) draws only the words near the chosen one

let turnedAt=0,from:number|undefined,moved=false; // one pointer at a time, whatever is drawn again meanwhile
export function wordDial({key,words,now,open,turn,press,label,disabled}:WordDial){
  const to=(next:number,e:Event)=>{if(next!==now&&words[next]!==undefined&&!disabled)turn(next,e)};
  const first=words.length>ALL?Math.max(0,now-WINDOW):0,near=words.length>ALL?words.slice(first,now+WINDOW+1):words;
  return html`<div class="dial" data-dial=${key} role="group" aria-label=${label||nothing} ?data-open=${open}
    @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();if(e.timeStamp-turnedAt<90)return;turnedAt=e.timeStamp;to(now+Math.sign(e.deltaY),e)}}}
    @keydown=${(e:KeyboardEvent)=>{const step={ArrowUp:-1,ArrowDown:1}[e.key];if(!step)return;
      e.preventDefault();const box=e.currentTarget as HTMLElement;to(now+step,e);
      requestAnimationFrame(()=>box.querySelector<HTMLElement>('[data-away="0"]')?.focus())}}
    @pointerdown=${(e:PointerEvent)=>{from=e.clientY;moved=false}}
    @pointermove=${(e:PointerEvent)=>{
      if(from===undefined||!e.buttons){from=undefined;return}
      const by=e.clientY-from;if(Math.abs(by)>(e.currentTarget as HTMLElement).offsetHeight*.8){moved=true;from=e.clientY;to(now-Math.sign(by),e)}
    }}>
    ${repeat(near,(_,n)=>first+n,(word,n)=>{const i=first+n;return html`<button type="button" data-away=${Math.min(3,Math.abs(i-now))} style=${styleMap({'--away':String(i-now)})}
      tabindex=${i===now?0:-1} aria-expanded=${i===now?String(open):nothing} ?disabled=${disabled}
      @click=${(e:Event)=>{if(moved)return;if(i!==now)to(i,e);else press()}}>${word}</button>`})}
  </div>`;
}
/** After the screen has drawn: each word takes the room of the one chosen now. */
export function fitDials(root:ParentNode){
  for(const dial of root.querySelectorAll<HTMLElement>('.dial')){
    const now=dial.querySelector<HTMLElement>('[data-away="0"]');if(!now)continue;
    for(const near of dial.querySelectorAll<HTMLElement>('[data-away="1"]'))near.toggleAttribute('data-wide',near.offsetWidth*.72>now.offsetWidth+8);
    dial.style.width=now.offsetWidth+'px';
  }
}
export const wordDialStyles=css`
  /* Only the words that show take the pointer: Chrome gives a press on an unseen word below to its dial, which kept it from what lies there. */
  .dial {position:relative;height:1.3em;touch-action:none;pointer-events:none}
  .dial button {position:absolute;left:var(--dial-from,50%);top:0;translate:calc(-1 * var(--dial-from,50%)) calc(var(--away) * 1.02em);transform-origin:var(--dial-from,50%) 50%;scale:.72;opacity:0;white-space:nowrap;line-height:1.3;color:var(--create-paper)}
  .dial [data-away="0"] {scale:1;opacity:1;color:var(--dial-tint);pointer-events:auto}
  .dial:is(:hover,:focus-within) [data-away="1"] {opacity:.6;pointer-events:auto}
  .dial[data-open] [data-away="0"] {text-decoration:underline 2px;text-underline-offset:.24em}
  @container style(--motion:full){
    .dial {transition:width .4s var(--ease-motion)}
    .dial button {transition:translate .45s var(--ease-motion),opacity .35s,color .3s,scale .45s var(--ease-motion)}
  }
`;
