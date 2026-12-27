import {LitElement,html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {workText} from '../../../shared/creation-text.js';
import {activeMotion} from '../../../shared/motion-project.js';
import {workSentence} from '../../../shared/composer-work-summary.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import '../../parts/create/comfy-off.ts';
import {railStyles} from '../../parts/create/recent.ts';
import {WorkMenu,stopped,workStyles} from '../../parts/create/work-menu.ts';
import {SettingsDeck} from '../../parts/create/settings-deck.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {sentenceStyles} from '../../parts/create/sentence.ts';
import {settingsRowStyles} from '../../parts/create/settings-rows.ts';
import {trayStyles} from '../../parts/create/tray.ts';
import {fitDials,wordDialStyles} from '../../parts/create/word-dial.ts';
import {MotionSession,type MotionContext,type InputMethod,type Role} from '../../data/create-motion.ts';
import {motionStyles} from './styles.ts';
import {motionSettings} from './settings.ts';
import {MotionWords} from './words.ts';
import {MotionFind} from './find.ts';
import {actions,takes,transport} from './results.ts';
import {frame,notice,trim} from './stage.ts';
import {MotionStage} from './player.ts';

class CreateMotion extends LitElement{
  static styles=[base,controls,createStyles,settingsRowStyles,workStyles,railStyles,restStyles,boxStyles,wordDialStyles,sentenceStyles,trayStyles,motionStyles];
  private menu=new WorkMenu(()=>this.requestUpdate(),{kind:'motion',sentence:row=>workSentence('motion',row)});
  private deck!:SettingsDeck;
  private stage!:MotionStage;
  private rest=new ComposerRest(()=>this.requestUpdate());
  private words!:MotionWords;
  private find!:MotionFind;
  private get root(){return this.shadowRoot!}
  private refresh=()=>{this.requestUpdate();return this.updateComplete};
  session!:MotionSession;
  async start(ctx:MotionContext,restoreCurrent=false){
    this.deck=new SettingsDeck(this.root,this.refresh);
    const s=this.session=new MotionSession(ctx,this.refresh,()=>{
      this.stage.clear();this.deck.open=false;this.words.open='';this.rest.settle(this.root);this.find.reset();
    });
    this.find=new MotionFind(this.root,s);
    this.words=new MotionWords(s,()=>{this.deck.open=false;this.rest.wake()},this.pick);
    this.stage=new MotionStage(this.root,s);
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(s.state.picker&&!e.isComposing){this.find.key(e);return}
      if(e.isComposing||e.key!=='Escape'||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.words.close())return;
      if(this.deck.open)this.deck.close();
    },{signal:s.signal});
    for(const name of ['loadedmetadata','load'])this.root.addEventListener(name,this.stage.measure,{signal:s.signal,capture:true});
    this.requestUpdate();
    await s.start(this.root,restoreCurrent);await this.updateComplete;
  }
  disconnectedCallback(){
    this.find?.reset();this.stage?.clear();this.menu.leave();this.session?.dispose();super.disconnectedCallback();
  }
  protected willUpdate(){
    // The settings and the ways in unfold in the same place: what was opened last stays.
    if(this.deck?.open&&this.words?.open)this.words.open='';
  }
  protected updated(){
    fitDials(this.root);
    if(!this.session)return;
    this.find.update();
    this.stage.update();
  }
  private pick=(role:Role,method:InputMethod)=>{
    const s=this.session;
    if(s.locked)return;
    if(method==='search'){this.deck.open=false;this.words.open='';void this.find.begin();return}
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
      ${frame(this.session,role,this.pick,this.stage,this.words.show)}
    </section>`;
  }
  private make(){
    this.words.open='';this.deck.open=false;this.rest.settle(this.root);
    return this.session.project.make();
  }
  private fold=(e:Event)=>{
    // A take that is opened is looked at, like the stage itself.
    if((e.target as Element).closest('button:not([data-take]),a,input,[data-strip]'))return;
    if(this.deck.open)this.deck.close();this.words.close();this.rest.settle(this.root);
  };
  private dock(){
    if(this.session.state.picker)return html`<section class="dock" @pointermove=${followLight}>${this.find.tray()}${this.find.say()}</section>`;
    const s=this.session,p=s.project,v=s.state,step=p.stepNow(),running=v.takes.find(activeMotion);
    const resting=this.rest.resting((step==='result'||step==='running')&&!this.deck.open&&!this.words.open);
    return html`<section class="dock" @pointermove=${followLight} ?data-resting=${resting}>
      ${this.deck.fold(motionSettings(s))}${this.words.tray()}
      <div class="ask" @click=${(e:Event)=>{if(!(e.target as Element).closest('button'))this.rest.wake()}}>${this.words.say()}
        ${running?html`<button class="stop" data-act="stop" ?disabled=${v.stopping} @click=${()=>p.stop(running.id)}>${k('멈추기','Stop')}</button>`:
          html`<button class="run" data-act="make" ?disabled=${s.locked||!p.wayCat()?.ready||!v.base||!v.ref} title=${v.base&&v.ref?nothing:tr('needInputs')}
            @click=${this.make}>${resting?k('한 번 더','One more'):k('만들기','Make it')}</button>`}</div>
      ${this.words.sentence()}${notice(s)}
      ${this.deck.line(this.words.chips(),html`<button type="button" class="keep" ?disabled=${s.works.blocked()||!s.works.hasCurrent()} @click=${()=>s.works.save().catch(s.fail)}>${workText('save')}</button>`)}
    </section>`;
  }
  protected render(){
    const s=this.session;if(!s)return nothing;
    const p=s.project,v=s.state,step=p.stepNow(),swap=p.swapOn(),job=v.job,result=step==='result'&&job;
    return html`<main>
      ${job?.status==='done'?html`<div class="wash" aria-hidden="true">${keyed(job.id,html`<img src=${p.route('jobs/'+job.id+'/thumb')} alt="">`)}</div>`:nothing}
      ${this.menu.view(s.works,false,s.state.takes.filter(take=>take.status==='done'||stopped(take)).length)}
      <div class="viewport" @click=${this.fold}>
        <div class="bench" data-cmw data-step=${step} data-view=${v.view} ?data-away=${!!v.picker} ?inert=${!!v.picker}>
          <div class="scene" data-cmw-scene aria-hidden="true"><i data-beam="ref"></i><i data-beam="base"></i><i class="cmw-floor"></i></div>
          ${takes(s,this.menu)}
          <header class="hello" data-cmw-box="hello" ?inert=${step!=='empty'}><h2>${tr(swap?'helloTitleSwap':'helloTitle')}</h2><p>${tr(swap?'helloHelpSwap':'helloHelp')}</p></header>
          ${this.inputFrame('ref')}${this.inputFrame('base')}
          <canvas class="light" data-cmw-light aria-hidden="true"></canvas>
          ${result?html`${actions(s,job)}${job.status==='done'?keyed(job.id,transport(s,job,this.stage.seek)):nothing}`:trim(s,this.stage)}
        </div>
        ${v.picker?this.find.view():nothing}
      </div>
      ${this.dock()}
      <awiw-comfy-off .engine=${v.env} .launcher=${()=>s.ctx.navigate?.('comfy','launcher')}></awiw-comfy-off>
      ${this.input('ref')}${this.input('base')}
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
