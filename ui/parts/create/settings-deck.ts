import {html, css, nothing, type TemplateResult} from 'lit';
import {t} from '../../../shared/i18n.js';
import '../../../shared/locales/create-stage-frame.js';
import {engineDown} from '../../../shared/comfy-engine.js';

export const stageText=(key:string,values?:Record<string,unknown>)=>t('createStage.'+key,values);

// Whether a model is ready, in words. Nothing while it is not known: the list is still on its way (undefined), or
// ComfyUI is off (comfy-off.ts says so).
const readiness=(ready:boolean|undefined,engine='')=>
  ready===undefined||engineDown(engine)?'':stageText(ready?'filmReady':'filmNotReady');
export function modelChip(name:string,ready:boolean|undefined,engine=''){
  const word=readiness(ready,engine);
  return html`<i class="model-ready" data-ready=${word?ready!:'unknown'}></i><strong title=${name}>${name}</strong>
    ${word?html`<span>${word}</span>`:nothing}`;
}

// The active work owns the fields. Keep the form mounted even when the drawer is closed
// so invalid fields can reveal their section before the browser tries to focus them.
export type LineChip={section:string;body:string|TemplateResult;wheel?:(step:number,e:Event)=>void;press?:()=>void};
export class SettingsDeck {
  open=false;
  private turnedAt=0;
  private origin?:HTMLElement;
  private root:ShadowRoot;
  private update:()=>Promise<unknown>;
  constructor(root:ShadowRoot,update:()=>Promise<unknown>){this.root=root;this.update=update}
  async show(section='',origin?:HTMLElement){
    if(!this.open)this.origin=origin||this.root.activeElement as HTMLElement;
    this.open=true;await this.update();
    const pane=this.root.querySelector<HTMLElement>('.settings-pane');
    const target=section?pane?.querySelector<HTMLElement>('[data-section="'+section+'"]'):null;
    if(target instanceof HTMLDetailsElement)target.open=true;
    if(target)target.scrollIntoView({block:'nearest'});
    else if(pane)pane.scrollTop=0;
    pane?.focus({preventScroll:true});
  }
  close(){
    this.open=false;void this.update();this.origin?.focus({preventScroll:true});
  }
  private pane(content:unknown){
    return html`<section class="settings-pane" role="region" aria-label=${stageText('settings')} tabindex="-1" ?hidden=${!this.open}>
      <header><strong>${stageText('settings')}</strong><button type="button" aria-label=${stageText('closeSettings')} @click=${()=>this.close()}>×</button></header>
      ${content}
    </section>`;
  }
  /** Inside the composer (composer-box.ts): the settings unfold above the words. */
  fold(content:unknown){return html`<div class="fold" ?data-open=${this.open}><div>${this.pane(content)}</div></div>`}
  /** Under the composer: how it is made, in one quiet line. The wheel turns a value where it stands. */
  line(chips:LineChip[],trailing?:TemplateResult){
    return html`<div class="how"><nav class="chips">
      ${chips.map(({section,body,wheel,press})=>html`<button type="button" title=${wheel?stageText('wheelChanges'):nothing}
        @wheel=${wheel?{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();if(e.timeStamp-this.turnedAt<90)return;this.turnedAt=e.timeStamp;wheel(Math.sign(e.deltaY),e)}}:nothing}
        @click=${(e:Event)=>press?press():this.show(section,e.currentTarget as HTMLElement)}>${body}</button>`)}
      <button type="button" data-sf-all aria-expanded=${this.open} @click=${()=>this.open?this.close():this.show()}>${stageText('allSettings')}</button>
    </nav>${trailing}</div>`;
  }
}

export const readyStyles=css`
  .model-ready {width:8px;height:8px;flex:none;border-radius:var(--radius-pill);color:var(--create-warning);background:currentColor;box-shadow:var(--shadow-create-dot)}
  .model-ready[data-ready=true] {color:var(--create-mint)}
  .model-ready[data-ready=unknown] {color:var(--create-muted);box-shadow:none}
`;
