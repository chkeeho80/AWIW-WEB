import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {FPS} from '../../../shared/motion-authoring.js';
import {choices} from '../../parts/choices.ts';
import {slider} from '../../parts/create/slider.ts';
import type {MotionSession} from '../../data/create-motion.ts';

export function motionSettings(s:MotionSession){
  const p=s.project,d=s.state.draft,swap=p.swapOn(),cat=p.wayCat(),fast=swap&&d.swapPace==='fast';
  const list=p.lengths(),at=list.indexOf(d.seconds),last=Math.max(1,list.length-1);
  const size=(key:'width'|'height',label:string)=>slider({label,value:d[key],min:256,max:1280,step:32,field:key,change:v=>p.number(key,v)});
  const auto=(name:keyof typeof d.options,key:string)=>html`<label class="switch soft"><input type="checkbox" role="switch" data-opt=${name} .checked=${live(!!d.options[name])}
    @change=${(e:Event)=>{d.options[name]=(e.currentTarget as HTMLInputElement).checked;s.changed()}}>${tr(key)}<small>${tr(key+'Hint')}</small></label>`;
  return html`<fieldset ?disabled=${s.locked}>
    <section class="parameters" data-section="size">
      ${swap?html`<div><small>${k('크기','Size')}</small><strong>${d.options.frame?tr('oCloser'):k('영상 그대로','As the video')}</strong></div>`:
        html`<div><small>${k('모양','Shape')}</small><div class="shapes">${[['portrait',k('세로','Tall')],['landscape',k('가로','Wide')]].map(([id,label])=>html`<button type="button" data-value=${id} aria-pressed=${d.orientation===id}
          @click=${()=>p.segment('orientation',id)}><i></i>${label}</button>`)}</div></div>`}
      <div class="pair" data-section="length">${swap?nothing:html`${size('width',k('너비','Width'))}${size('height',k('높이','Height'))}`}
        <div class="slider"><label><span>${k('길이 (초)','Length (s)')}</span><strong>${d.seconds}</strong></label>
          <input type="range" data-length aria-label=${tr('length')} aria-valuetext=${d.seconds+tr('sec')} min="0" max=${last} style="--at:${at/last}" .value=${live(String(at))}
            @input=${(e:Event)=>p.number('seconds',list[(e.currentTarget as HTMLInputElement).valueAsNumber]??d.seconds)}></div></div>
      <div><small>${k('초당 장면','Frames a second')}</small><strong>${FPS}</strong></div>
    </section>
    <section><div class="line"><small>${k('만들기','Making')}</small>${swap?choices({label:k('만들기','Making'),value:fast?'fast':'detail',onPick:id=>p.segment('swapPace',id),
        options:[{id:'detail',label:k('꼼꼼하게','With care')},{id:'fast',label:k('빠르게','Quickly')}]}):choices({label:k('만들기','Making'),value:d.quality,onPick:id=>p.segment('quality',id),
        options:[{id:'fast',label:k('빠르게 (6단계)','Quickly (6 steps)')},{id:'quality',label:k('공들여 (40단계)','With care (40 steps)')}]})}
      ${swap?html`<span class="hint">${tr(fast?'paceFastHint':'paceDetailHint')}</span>`:nothing}</div></section>
    <section class="autos" data-section="auto"><small>${k('알아서 할 일','Done for you')}</small><div>${auto('frame',swap?'oCloser':'oFrame')}
      ${swap?nothing:html`${auto('faces','oFaces')}${auto('neighbors','oNeighbors')}`}</div></section>
    <section class="models" data-section="model"><div class="line"><small>${k('모델','Model')}</small><i class="model-ready" data-ready=${cat?String(!!cat.ready):'unknown'}></i>
      <span>${swap?tr('swapEngine'):'SCAIL-2 · '+(/fp8/i.test(cat?.models?.model||'fp8')?'fp8':'fp16')}</span></div>
      ${swap?html`<p>${tr('swapSpec')}</p>`:nothing}</section>
    <section><div class="line"><small>${k('저장','Save')}</small><span>MP4 · ${k('자동 폴더','Automatic folder')} (video/Motion)</span></div></section>
  </fieldset>`;
}
