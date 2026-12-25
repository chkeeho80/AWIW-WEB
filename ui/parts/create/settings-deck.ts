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
  controls(chips:{section:string;body:string|TemplateResult}[],content:unknown,leading?:TemplateResult){
    return html`<nav class="chips">
      ${leading}
      ${chips.map(({section,body})=>html`<button type="button" @click=${(e:Event)=>this.show(section,e.currentTarget as HTMLElement)}>${body}</button>`)}
      <button type="button" data-sf-all aria-expanded=${this.open} @click=${()=>this.open?this.close():this.show()}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M2 4h4m3 0h5M2 8h8m3 0h1M2 12h1m3 0h8"/><circle cx="7.5" cy="4" r="1.5"/><circle cx="11.5" cy="8" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/></svg>
        ${stageText('allSettings')}</button>
    </nav>
    ${this.pane(content)}`;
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
export const deckStyles=css`
  ${readyStyles}
  .dock,.settings-pane {border:1px solid var(--create-line);background:color-mix(in srgb,var(--create-panel) 84%,transparent);border-radius:var(--radius-create-dock);box-shadow:var(--shadow-create-dock);backdrop-filter:blur(24px) saturate(1.2)}
  .dock {position:relative;width:min(920px,calc(100% - 56px));margin:0 auto 22px;container-type:inline-size}
  .dock:focus-within,.dock[data-expanded] {outline:1px solid color-mix(in srgb,var(--color-accent) 60%,transparent)}
  .chips {--focus-gap:-2px;display:flex;gap:6px;align-items:center;padding:10px 12px 0;overflow-x:auto;scrollbar-width:none}
  .chips button {display:flex;align-items:center;gap:7px;white-space:nowrap;font-size:var(--font-size-create-compact);height:30px;border-radius:var(--radius-pill);padding:0 11px;color:var(--create-muted);background:color-mix(in srgb,var(--create-paper) 4%,transparent);border:1px solid color-mix(in srgb,var(--create-paper) 8%,transparent)}
  .chips button:not([aria-expanded=true]):hover {background:var(--create-line)}
  .chips strong,.chips [aria-expanded=false] {color:var(--create-paper)}
  .chips strong,.chips button:last-child {font-weight:600;max-width:190px;overflow:hidden;text-overflow:ellipsis}
  .chips button:last-child {margin-left:auto;flex-shrink:0}
  .chips [aria-expanded=true] {background:var(--create-paper);color:var(--color-on-accent)}
  .settings-pane {position:absolute;bottom:calc(100% + 13px);left:-1px;right:-1px;max-height:calc(var(--stage-height) - 110px);overflow:auto;scrollbar-width:thin;padding:0 16px 6px;z-index:var(--layer-create-settings);background:var(--create-panel);animation:reveal var(--duration-base) both}
  .settings-pane:focus {outline:none}
  .settings-pane>header {display:flex;height:52px;align-items:center;justify-content:space-between;margin:0 6px}
  .settings-pane>header button:last-child {font-size:var(--font-size-20);color:var(--create-muted)}
  @keyframes reveal {from {opacity:0;transform:translateY(8px)}}
`;
