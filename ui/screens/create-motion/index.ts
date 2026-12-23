import {LitElement,html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import '../../parts/create/comfy-off.ts';
import {Recent,railStyles} from '../../parts/create/recent.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {SettingsDeck,deckStyles} from '../../parts/create/settings-deck.ts';
import {MotionSession,type MotionContext,type InputMethod,type Role} from '../../data/create-motion.ts';
import {motionStyles} from './styles.ts';
import {dialStyles} from '../../parts/create/dial.ts';
import {MotionSettings} from './settings.ts';
import {FilmSearch} from './stock.ts';
import {actions,takes,steps,transport} from './results.ts';
import {bottom,frame,notice,trim} from './stage.ts';
import {MotionStage} from './player.ts';

class CreateMotion extends LitElement{
  static styles=[base,controls,createStyles,workStyles,deckStyles,dialStyles,railStyles,motionStyles];
  private recentRail=new Recent(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('motion',row));
  private deck!:SettingsDeck;
  private stage!:MotionStage;
  private settings=new MotionSettings();
  private stock=new FilmSearch();
  private get root(){return this.shadowRoot!}
  private refresh=()=>{this.requestUpdate();return this.updateComplete};
  session!:MotionSession;
  async start(ctx:MotionContext,restoreCurrent=false){
    this.deck=new SettingsDeck(this.root,this.refresh);
    const s=this.session=new MotionSession(ctx,this.refresh,()=>{
      this.stage.clear();this.deck.open=false;this.stock.reset();
    });
    this.stage=new MotionStage(this.root,s);
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.isComposing||e.key!=='Escape'||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.deck.open)this.deck.close();
    },{signal:s.signal});
    for(const name of ['loadedmetadata','load'])this.root.addEventListener(name,this.stage.measure,{signal:s.signal,capture:true});
    this.requestUpdate();
    await s.start(this.root,restoreCurrent);await this.updateComplete;
  }
  disconnectedCallback(){
    this.stock.reset();this.stage?.clear();this.session?.dispose();super.disconnectedCallback();
  }
  protected updated(){
    if(!this.session)return;
    const dialog=this.root.querySelector<HTMLDialogElement>('dialog.stock');
    if(dialog&&!dialog.open)dialog.showModal();
    if(!dialog)this.stock.reset();
    this.stage.update();
  }
  private pick=(role:Role,method:InputMethod)=>{
    const s=this.session;
    if(s.locked)return;
    if(method==='search'){void s.project.openStock('ref');return}
    if(s.state.picker)s.project.closePicker();
    if(method==='assets')void s.asset(role);
    else this.root.querySelector<HTMLInputElement>('[data-file="'+role+'"]')?.click();
  };
  private input(role:Role){
    return html`<input type="file" hidden data-file=${role} accept=${role==='ref'?'video/mp4,video/webm,video/quicktime':'image/png,image/jpeg,image/webp'}
      @change=${(event:Event)=>{const field=event.currentTarget as HTMLInputElement,file=field.files?.[0];field.value='';void this.session.file(role,file)}}>`;
  }
  private inputFrame(role:Role){
    const ref=role==='ref';
    const drop=(e:DragEvent)=>{
      const el=e.currentTarget as HTMLElement;
      if(e.type==='dragleave'){if(!el.contains(e.relatedTarget as Node))el.removeAttribute('data-over');return}
      if(!e.dataTransfer?.types.includes('Files'))return;
      e.preventDefault();
      if(e.type==='dragover')el.dataset.over='';
      else{el.removeAttribute('data-over');void this.session.file(role,e.dataTransfer.files[0])}
    };
    return html`<section class=${ref?'frame cmw-ref':'frame cmw-person'} data-cmw-box=${ref?'ref':'person'} data-cmw-drop=${role}
      @drop=${drop} @dragover=${drop} @dragleave=${drop}>
      ${frame(this.session,role,this.pick,this.stage)}
    </section>`;
  }
  protected render(){
    const s=this.session;if(!s)return nothing;
    const p=s.project,v=s.state,step=p.stepNow(),swap=p.swapOn(),job=v.job,result=step==='result'&&job;
    return html`<main>
      ${job?.status==='done'?html`<div class="wash" aria-hidden="true">${keyed(job.id,html`<img src=${p.route('jobs/'+job.id+'/thumb')} alt="">`)}</div>`:nothing}
      ${this.menu.view(s.works,true,false,'motion')}
      <div class="viewport" ?inert=${this.deck.open}>
        <div class="bench" data-cmw data-step=${step} data-view=${v.view}>
          <div class="scene" data-cmw-scene aria-hidden="true"><i data-beam="ref"></i><i data-beam="base"></i><i class="cmw-floor"></i><canvas></canvas></div>
          ${notice(s)}${takes(s,this.recentRail)}
          <header class="hello" data-cmw-box="hello" ?inert=${step!=='empty'}>
            <em>${tr('helloKicker')}</em><h2>${tr(swap?'helloTitleSwap':'helloTitle')}</h2><p>${tr(swap?'helloHelpSwap':'helloHelp')}</p>
          </header>
          ${this.inputFrame('ref')}${this.inputFrame('base')}
          <span class="arrow" data-cmw-box="flow" ?inert=${step==='empty'||step==='result'}>
            <svg viewBox="0 0 90 24" preserveAspectRatio="none" aria-hidden="true"><path d="M4 12H78"/><path d="M78 6l9 6-9 6z"/></svg>
            <small>${tr(swap?'flowSwap':'flowMove')}</small></span>
          ${step==='running'&&job?html`<div data-cmw-box="making" aria-live="polite">${steps(s,job,true)}</div>`:nothing}
          ${result?html`${actions(s,job,this.refresh)}
            ${job.status==='done'?keyed(job.id,transport(s,job,this.refresh,this.stage.seek)):nothing}`:trim(s,this.stage)}
        </div>
      </div>
      <div class="dock" ?data-expanded=${this.deck.open}>${this.settings.view(s,this.deck)}${bottom(s,this.pick)}</div>
      <awiw-comfy-off .engine=${v.env} .launcher=${()=>s.ctx.navigate?.('comfy','launcher')}></awiw-comfy-off>
      ${this.input('ref')}${this.input('base')}
      ${v.picker?this.stock.view(s,v.picker,method=>this.pick('ref',method),this.refresh):nothing}
    </main>`;
  }
}
customElements.define('awiw-create-motion',CreateMotion);
export function mount(host:HTMLElement,ctx:MotionContext,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateMotion();host.replaceChildren(screen);
  const ready=screen.start(ctx,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openAsset:async(item:Parameters<MotionSession['openAsset']>[0])=>{
    await ready;return screen.session.openAsset(item);
  }};
}
