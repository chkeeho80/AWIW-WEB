import {bindCreationWork} from '../../../shared/active-creation.js';
import {LitElement,html,nothing} from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {live} from 'lit/directives/live.js';
import {koEn} from '../../../shared/i18n.js';
import {st} from '../../../shared/character-words.js';
import {mountCharacterScene} from '../../../shared/character-stage-scene.js';
import {mountCharacterPick,mountCharacterRoom} from '../../../shared/character-camera.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {workStyles} from '../../parts/create/work-menu.ts';
import {LoraPicker} from '../../parts/create/lora-picker.ts';
import {CharacterSession,type CharacterContext,type Picture} from '../../data/create-character.ts';
import {Appearance,archive,raw} from './appearance.ts';
import {room,roomActions,roomControls,roomMenu,referenceInput,useView} from './room.ts';
import {Characters} from './works.ts';
import {settings} from './settings.ts';
import {styles} from './styles.ts';

class CreateCharacter extends LitElement{
  static styles=[base,controls,createStyles,workStyles,styles];
  private get root(){return this.shadowRoot!}
  private events=new AbortController();
  private look=new Appearance();
  private picker=new LoraPicker(()=>this.requestUpdate());
  private library!:Characters;
  private person='';
  private picture?:Picture;
  private zoomed=false;
  private pickerTarget='';
  private stage?:Element|null;
  private scene?:ReturnType<typeof mountCharacterScene>;
  private stopRoom?:()=>void;
  session!:CharacterSession;
  async start(ctx:CharacterContext,options:{characterId?:string;restoreCurrent?:boolean}){
    const s=this.session=new CharacterSession(ctx,this.events.signal,()=>{if(this.isConnected)this.requestUpdate()});
    bindCreationWork(this.ownerDocument,'character',this.events.signal,()=>{
      const id=s.cs.collection.activeId;
      return s.cs.sharedReady&&!s.cs.home&&!s.p.transientIds.has(id)?s.draft?.id:'';
    });
    this.library=new Characters(s,this.root);
    await s.run(()=>s.start(options.characterId,options.restoreCurrent));
    await this.updateComplete;
  }
  private stop(){
    this.scene?.stop();this.scene=undefined;this.stopRoom?.();this.stopRoom=undefined;
  }
  disconnectedCallback(){
    this.stop();this.events.abort();this.picker.close();super.disconnectedCallback();
  }
  private show=(row:Picture)=>{
    this.zoomed=false;this.picture=row;this.requestUpdate();
    const dialog=this.root.querySelector<HTMLDialogElement>('#large');
    dialog?.showModal();void this.updateComplete.then(()=>dialog?.querySelector('section')?.focus());
  };
  private settings=()=>this.root.querySelector<HTMLDialogElement>('#settings')?.showModal();
  protected willUpdate(){
    if(!this.session)return;
    const s=this.session;
    if(this.person!==s.draft?.id){
      this.person=s.draft?.id||'';this.picture=undefined;this.look.reset();this.picker.reset();
    }
    s.update();
    const target=s.draft?[s.p.effectiveEnvironment(s.draft),s.role||s.draft.candidateRecipeId].join(':'):'';
    if(this.pickerTarget!==target){this.pickerTarget=target;this.picker.close()}
  }
  protected updated(){
    const s=this.session;if(!s||!this.isConnected)return;
    const node=this.root.querySelector('.stage'),build=s.draft?.appearance.bodyType;
    if(s.draft)this.picker.hydrate(s.loras,s.generation.loras);
    if(this.stage!==node){
      this.stop();this.stage=node;
      if(node?.hasAttribute('data-cr-room')){
        this.stopRoom=mountCharacterRoom(this.root,{build});
      }else if(node?.querySelector('[data-cs-scene]')){
        this.scene=mountCharacterScene(node);
        if(node.hasAttribute('data-cr-pick'))mountCharacterPick(this.root,this.scene,{build});
      }
    }
    if(node?.classList.contains('who'))this.scene?.update({mode:'who',build});
  }
  private preview(row:Picture){
    const {draft:d,p}=this.session,rows=d.candidates;
    const at=rows.findIndex(item=>item.assetId===row.assetId);
    const move=(delta:number)=>{
      this.picture=rows[(at+delta+rows.length)%rows.length];this.zoomed=false;this.requestUpdate();
    };
    const browse=at>=0&&rows.length>1;
    return html`<section tabindex="0" @keydown=${(event:KeyboardEvent)=>{
      if(browse&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){
        event.preventDefault();move(event.key==='ArrowRight'?1:-1);
      }
    }}>
      ${browse?html`<button @click=${()=>move(-1)} aria-label=${koEn('이전','Previous')}>‹</button>
        ${at+1} / ${rows.length} <button @click=${()=>move(1)} aria-label=${koEn('다음','Next')}>›</button>`:nothing}
      ${row.recipeName||p.named(d)}
      <div class="picture"><button aria-pressed=${this.zoomed} title=${koEn('확대 또는 축소','Toggle zoom')}
        @click=${()=>{this.zoomed=!this.zoomed;this.requestUpdate()}}>
        <img src=${raw(row)} alt=${row.name||p.named(d)}></button></div>
    </section>`
  }
  private body(){
    const s=this.session,{p,cs,draft:d}=s;
    if(!cs.sharedReady||!d||cs.home)return html`<section class="waiting">${s.error||cs.storageError||(!cs.sharedReady?p.tr('loading'):p.tr('untitled'))}
      ${s.error||cs.storageError?html`<button @click=${()=>s.run(()=>s.retry())}>${koEn('다시 시도','Retry')}</button>`:nothing}
      ${cs.sharedReady?html`<button @click=${()=>s.run(()=>p.addDraft())}>${koEn('새 캐릭터','New character')}</button>`:nothing}</section>`;
    const step=s.step,chosen=!!d.canonicalId,faces=!!cs.candidateRun||!!d.candidates.length&&step!==0;
    const space=s.inRoom;
    const error=s.error||cs.connectionError||cs.storageError;
    return keyed(d.id,html`
      ${!chosen?this.look.stage(s,faces,this.look.sent?settings(s,this.picker):nothing,this.show):
        space?room(s,this.show,this.settings):step===4?useView(s,this.show):archive(s,this.show)}
      <section class="console">
        ${chosen?roomControls(s,this.settings,this.picker):this.look.controls(s,faces,this.settings,this.picker)}
        <div class="entry"><label>${st('name')}<input data-cs-name ?disabled=${s.blocked} maxlength="160" placeholder=${st('namePlaceholder')} .value=${live(d.name)}
          @input=${(e:Event)=>{d.name=(e.target as HTMLInputElement).value;s.save()}}></label>
          ${space?referenceInput(s):nothing}</div>
        <div class="foot">${error?html`<span role="alert" title=${error}>${error}</span>`:nothing}
          ${!cs.loading&&(!p.effectiveEnvironment(d)||!cs.catalog)&&!engineDown(p.effectiveEnvironment(d))?html`<button @click=${()=>s.run(()=>p.refresh())}>${koEn('연결 확인','Reconnect')}</button>`:nothing}
          ${chosen?roomActions(s):this.look.actions(s,faces)}</div>
      </section>
      <awiw-comfy-off .engine=${p.effectiveEnvironment(d)} .launcher=${()=>s.ctx.navigate?.('comfy','launcher')}></awiw-comfy-off>
      <dialog class="sheet" id="settings" @close=${()=>this.picker.close()}>
        <form method="dialog"><button>${st('close')}</button></form><h2>${st('settingsTitle')}</h2>
        ${space?roomMenu(s,this.show):nothing}
        ${settings(s,this.picker)}${s.error?html`<p role="alert">${s.error}</p>`:nothing}
      </dialog>
      <dialog class="sheet" id="large" @close=${()=>{this.picture=undefined;this.requestUpdate()}}>
        <form method="dialog"><button>${st('close')}</button></form>
        ${this.picture?this.preview(this.picture):nothing}
      </dialog>`);
  }
  render(){return this.session?html`<main>${this.library.view()}${this.body()}</main>`:nothing}
}
customElements.define('awiw-create-character',CreateCharacter);
export function mount(host:HTMLElement,ctx:CharacterContext,options:{characterId?:string;restoreCurrent?:boolean}={}){
  const screen=new CreateCharacter();host.replaceChildren(screen);
  const ready=screen.start(ctx,options);
  return {ready,unmount:()=>screen.remove(),openWork:async(value:unknown)=>{await ready;return screen.session.p.openWork(value)},
    /** A face made elsewhere begins a new character: it stands among the faces, still to be chosen. Sent again, the character it began opens. */
    startFrom:async({assetId,name}:{assetId:string;name:string})=>{
      await ready;const {p,cs}=screen.session,known=p.withFace(assetId);if(known)return p.openWork(known.id);
      const draft=p.addDraft();if(!draft)return false;
      Object.assign(draft,{name});
      const taken=await p.chooseAsset('',{assetId,name},()=>true,screen.session.signal);
      if(taken){cs.candidateLook=assetId;cs.viewStep=1;screen.requestUpdate()}
      return taken;
    },
    receiveEditedAsset:async(value:Parameters<CharacterSession['p']['receiveEditedAsset']>[0])=>{
      await ready;return screen.session.p.receiveEditedAsset(value)
    }};
}
