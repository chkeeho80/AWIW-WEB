import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {FPS,LENGTHS,SWAP_LENGTHS} from '../../../shared/motion-authoring.js';
import type {SettingsDeck} from '../../parts/create/settings-deck.ts';
import type {MotionSession} from '../../data/create-motion.ts';

import {createDial} from '../../../shared/settings-dial.js';
import {t} from '../../../shared/i18n.js';
import '../../../shared/locales/settings-deck.js';

const sd=(key:string)=>t('settingsDeck.'+key);

export class MotionSettings{
  private dial=createDial({commitOnRelease:true,format:(v:number)=>String(Number(v.toFixed(1)))});
  view(s:MotionSession,deck:SettingsDeck){
    const p=s.project,d=s.state.draft,swap=p.swapOn(),cat=p.wayCat(),ready=!!cat?.ready;
    const pace=d.swapPace==='fast'?'fast':'detail',seconds=p.usedSeconds(d.seconds);
    const lengths=swap?SWAP_LENGTHS:LENGTHS;
    const stops=lengths.includes(d.seconds)?lengths:[...lengths,d.seconds].sort((a,b)=>a-b);
    this.dial.update({label:sd('length'),unit:sd('seconds'),value:d.seconds,stops,min:stops[0],max:stops.at(-1),
      onCommit:(next:number)=>p.number('seconds',next)});
    const chips=[
      {section:'way',body:html`<i class="ready" ?data-on=${ready}></i>${tr(swap?'waySwap':'wayMove')}`},
      {section:'engine',body:swap?'H3 Ref2VA':'SCAIL-2'},
      {section:swap?'size':'engine',body:tr(swap?(pace==='fast'?'paceFast':'paceDetail'):d.quality)},
      ...swap?[]:[{section:'size',body:d.width+' × '+d.height}],
      {section:'size',body:Math.round(seconds*10)/10+' s'},{section:'save',body:'MP4'}];
    const segment=(field:string,items:string[],current:string)=>html`<div class="segments">
      ${items.map(id=>html`<button data-seg=${field} data-value=${id} aria-pressed=${id===current}
        @click=${()=>p.segment(field,id)}>${tr(field==='swapPace'?id==='fast'?'paceFast':'paceDetail':id)}</button>`)}</div>`;
    const toggle=(name:keyof typeof d.options,key:string)=>html`<button role="switch" class="toggle" data-opt=${name}
      aria-checked=${d.options[name]} title=${tr(key+'Hint')}
      @click=${()=>{d.options[name]=!d.options[name];s.changed()}}><i></i>${tr(key)}</button>`;
    const size=(key:'width'|'height')=>html`<label>${tr(key)}
      <input type="number" data-num=${key} step="32" min="256" max="1280" .value=${live(String(d[key]))}
        @change=${(e:Event)=>{const field=e.currentTarget as HTMLInputElement;
          p.number(key,field.valueAsNumber);field.value=String(d[key])}}></label>`;
    const way=(id:string,key:string)=>html`<button data-seg="engine" data-value=${id} aria-pressed=${d.engine===id}
      @click=${()=>p.segment('engine',id)}><b>${stageIcon(id==='scail'?'activity':'shuffle')} ${tr(key)}</b><small>${tr(key+'Hint')}</small></button>`;
    const mode=swap?segment('swapPace',['detail','fast'],pace):segment('quality',['fast','quality'],d.quality);
    const body=html`<div class="options">
      <section data-section="way"><div class="methods" role="group" aria-label=${tr('way')}>
        ${way('scail','wayMove') }${way('swap','waySwap')}</div></section>
      <section class="model" data-section="size">
        ${swap?nothing:html`<div class="shape" role="group" aria-label=${sd('shape')}>
          ${['portrait','landscape'].map(id=>html`<button data-seg="orientation" data-value=${id} aria-pressed=${d.orientation===id}
            @click=${()=>p.segment('orientation',id)}><i></i>${sd(id)}</button>`)}
        </div>
        <details class="dimensions"><summary><small>${sd('size')}</small><b>${d.width} × ${d.height}</b><small>${sd('sizeEdit')}</small></summary>
          <div class="sizes">${size('width')} ${size('height')}</div>
        </details>`}
        ${this.dial.element}
        <div class="fixed" title=${sd('fixedFps')}><small>${sd('fps')}</small><b>${FPS}</b><small>${sd('fixedFpsShort')}</small></div>
        <div data-section="engine"><small>${tr(swap?'pace':'mode')}</small>${mode}</div>
      </section>
      <small class="hint">${sd('dragHint')}</small>
      <section data-section="auto" class="switches">${toggle('frame',swap?'oCloser':'oFrame')}
        ${swap?nothing:html`${toggle('faces','oFaces')}${toggle('neighbors','oNeighbors')}`}
        ${toggle('sound',swap?'oSoundSwap':'oSound')}</section>
      <div class="save-line" data-section="save"><small>${sd('save')}　MP4 · ${tr('auto2')}</small>
        <small>${swap?tr('swapEngine'):'SCAIL-2 · '+(/fp8/i.test(cat?.models?.model||'fp8')?'fp8':'fp16')} · ${tr(ready?'ready':'notReady')} ${!ready?cat?.reason:nothing}</small>
      </div>
      ${swap?html`<small>${tr(pace==='fast'?'paceFastHint':'paceDetailHint')} · ${tr('swapSpec')}</small>`:nothing}
    </div>`;
    return deck.controls(chips,body);
  }
}
