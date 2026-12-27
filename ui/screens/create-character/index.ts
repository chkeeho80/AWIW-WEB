import {bindCreationWork} from '../../../shared/active-creation.js';
import {LitElement,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {engineDown} from '../../../shared/comfy-engine.js';
import {st} from '../../../shared/character-words.js';
import {base,motionReduced} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {sentenceStyles} from '../../parts/create/sentence.ts';
import {trayStyles} from '../../parts/create/tray.ts';
import {settingsRowStyles} from '../../parts/create/settings-rows.ts';
import {SettingsDeck} from '../../parts/create/settings-deck.ts';
import {fitDials,wordDialStyles} from '../../parts/create/word-dial.ts';
import {workStyles} from '../../parts/create/work-menu.ts';
import {LoraPicker} from '../../parts/create/lora-picker.ts';
import '../../parts/create/comfy-off.ts';
import {CharacterSession,type CharacterContext,type Picture} from '../../data/create-character.ts';
import {LookWords,type Box} from './words.ts';
import {Pictures,raw} from './pictures.ts';
import {Room} from './room.ts';
import {RoomVoice} from './voice.ts';
import {Characters} from './works.ts';
import {chips,settings} from './settings.ts';
import {styles} from './styles.ts';

/** How much smaller a long name is written, so that it stays beside the person. */
const fit=(name:string)=>Math.min(1,2.6/Math.max(1,[...name].reduce((wide,letter)=>wide+(letter>'\u2e7f'?.88:letter===' '?.22:.58),0))).toFixed(3);

class CreateCharacter extends LitElement{
  static styles=[base,controls,createStyles,settingsRowStyles,workStyles,boxStyles,wordDialStyles,sentenceStyles,trayStyles,styles];
  private get root(){return this.shadowRoot!}
  private events=new AbortController();
  private picker=new LoraPicker(()=>this.requestUpdate());
  private pictures=new Pictures(()=>this.requestUpdate());
  private box:Box={open:'',repaint:()=>this.requestUpdate(),shut:()=>{this.box.open='';this.requestUpdate()},preview:row=>this.show(row),
    toggle:id=>{this.box.open=this.box.open===id?'':id;if(this.box.open){this.shown=id;this.deck.open=false;if(id==='about')this.session.findUses()}this.requestUpdate()}};
  private words=new LookWords(this.box);
  private deck!:SettingsDeck;
  private library!:Characters;
  private room!:Room;
  private voice!:RoomVoice;
  private shown='';
  private person='';
  private target='';
  private picture?:Picture;
  private zoomed=false;
  private frame=0;
  private wheeled=0;
  private fresh=true;
  private mouse={x:.5,y:.5};
  session!:CharacterSession;
  async start(ctx:CharacterContext,options:{characterId?:string;restoreCurrent?:boolean}){
    const signal=this.events.signal,s=this.session=new CharacterSession(ctx,signal,()=>{if(this.isConnected)this.requestUpdate()});
    bindCreationWork(this.ownerDocument,'character',signal,()=>{
      const id=s.cs.collection.activeId;
      return s.cs.sharedReady&&!s.cs.home&&!s.p.transientIds.has(id)?s.draft?.id:'';
    });
    this.deck=new SettingsDeck(this.root,()=>{if(this.deck.open)this.box.open='';this.requestUpdate();return this.updateComplete});
    this.library=new Characters(s,this.root);
    this.voice=new RoomVoice(this.root,()=>this.requestUpdate());
    this.room=new Room(this.box,this.pictures,this.voice);
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;if(e.key!=='Escape'||e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.deck.open)this.deck.close();else if(this.box.open){this.words.leave(this.box.open);this.box.shut()}
    },{signal});
    const style=getComputedStyle(this),{figure}=this.words;
    figure.ruler=style.getPropertyValue('--create-word');figure.font=style.fontFamily;
    this.frame=requestAnimationFrame(this.draw);
    await s.run(()=>s.start(options.characterId,options.restoreCurrent));
    await this.updateComplete;
  }
  disconnectedCallback(){cancelAnimationFrame(this.frame);this.library?.leave();this.words.let();this.events.abort();this.picker.close();super.disconnectedCallback()}
  private get mode():'who'|'pick'|'room'{
    const {cs,draft:d,step}=this.session;
    return d.canonicalId?'room':cs.candidateRun||d.candidates.length&&step!==0?'pick':'who';
  }
  protected willUpdate(){
    const s=this.session;if(!s)return;
    if(this.person!==s.draft?.id){
      this.person=s.draft?.id||'';this.picture=undefined;this.box.open='';this.deck.open=false;this.words.reset();this.room.reset();this.picker.reset();
    }
    s.update();
    const target=s.draft?[s.p.effectiveEnvironment(s.draft),s.role||s.draft.candidateRecipeId].join(':'):'';
    if(this.target!==target){this.target=target;this.picker.close()}
  }
  protected updated(){
    const s=this.session;this.fresh=true;if(!s?.draft)return;
    this.picker.hydrate(s.loras,s.generation.loras);fitDials(this.root);
  }
  /** The person of light: here until a picture stands in their place. */
  private draw=(now:number)=>{
    this.frame=requestAnimationFrame(this.draw);
    const s=this.session,stage=this.root.querySelector<HTMLElement>('.stage');if(!s||!stage)return;
    const {figure}=this.words,mode=this.mode,still=motionReduced(),making=mode==='pick'?!!s.cs.candidateRun:mode==='room'&&s.p.studioMaking().has(s.role);
    figure.gone=mode!=='who'&&this.pictures.arrived(mode==='pick'?this.words.front(s):this.room.shown(s));
    figure.meet=mode==='pick';figure.scan=making;
    if(mode==='room'){figure.hold=figure.hover='';figure.step(s.role==='portrait')}
    const near=String(mode==='who'&&figure.close);if(stage.dataset.near!==near)stage.dataset.near=near;
    if(figure.gone&&figure.seen<.004||still&&!this.fresh&&!figure.moved&&figure.gone===figure.seen<.5)return;
    this.fresh=false;if(!figure.gone)this.words.follow(s.draft.appearance);
    const [light,points]=stage.querySelectorAll('canvas');
    figure.draw(light,points,stage.clientWidth,stage.clientHeight,Math.min(2,devicePixelRatio)*(stage.currentCSSZoom||1),now/1000,this.mouse,still);figure.moved=false;
  };
  // ---- the hand on the stage
  private point=(e:PointerEvent|MouseEvent)=>{
    const stage=e.currentTarget as HTMLElement,at=stage.getBoundingClientRect(),x=(e.clientX-at.left)/at.width,y=(e.clientY-at.top)/at.height;
    this.mouse={x,y};this.fresh=true;
    if(this.mode==='who')this.words.touch(this.session,e,x*stage.clientWidth,y*stage.clientHeight,stage.querySelector<HTMLElement>('.tip')!);
  };
  private away=(e:PointerEvent)=>{this.fresh=true;this.words.away(e.currentTarget as HTMLElement)};
  private press=(e:MouseEvent)=>{
    if(e.button||(e.target as Element).closest('button,a,textarea'))return;
    if(this.deck.open)this.deck.close();
    if(this.mode==='who'){this.point(e);if(this.words.press()){e.preventDefault();this.root.querySelector<HTMLElement>('.called')?.blur()}}
    else this.box.shut();
  };
  private wheel={passive:false,handleEvent:(e:WheelEvent)=>{
    e.preventDefault();if(e.timeStamp-this.wheeled<420||Math.abs(e.deltaY)<4)return;
    this.wheeled=e.timeStamp;this.fresh=true;
    if(this.mode==='room')this.room.walk(this.session,e.deltaY<0?1:-1);else if(this.mode==='who')this.words.figure.step(e.deltaY<0);
  }};
  // ---- a picture, large
  private show(row:Picture){
    this.zoomed=false;this.picture=row;this.requestUpdate();
    const dialog=this.root.querySelector<HTMLDialogElement>('#large');
    dialog?.showModal();void this.updateComplete.then(()=>dialog?.querySelector('section')?.focus());
  }
  private large(row:Picture){
    const {draft:d,p}=this.session,rows=d.candidates,at=rows.findIndex(item=>item.assetId===row.assetId),browse=at>=0&&rows.length>1;
    const move=(by:number)=>{this.picture=rows[(at+by+rows.length)%rows.length];this.zoomed=false;this.requestUpdate()};
    return html`<section tabindex="0" @keydown=${(e:KeyboardEvent)=>{const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(by&&browse){e.preventDefault();move(by)}}}>
      ${browse?html`<button @click=${()=>move(-1)} aria-label=${k('이전','Previous')}>‹</button> ${at+1} / ${rows.length} <button @click=${()=>move(1)} aria-label=${k('다음','Next')}>›</button>`:nothing}
      ${row.recipeName||p.named(d)}
      <div class="picture"><button aria-pressed=${this.zoomed} title=${k('확대 또는 축소','Toggle zoom')} @click=${()=>{this.zoomed=!this.zoomed;this.requestUpdate()}}><img src=${raw(row)} alt=${row.name||p.named(d)}></button></div></section>`;
  }
  // ---- the screen
  private faces(){
    const s=this.session,rows=s.draft.candidates,at=rows.indexOf(this.words.front(s));
    return html`<div class="faces">${rows.map((row,i)=>{
      const place=(i-at+rows.length)%rows.length;
      return html`<button class="face" data-p=${place} data-id=${row.assetId} ?data-in=${this.pictures.arrived(row)} ?inert=${place>4} aria-pressed=${!place} aria-label=${s.p.tr('candidateNumber',{number:i+1})}
        @click=${()=>{if(!place)return this.show(row);s.cs.candidateLook=row.assetId;s.redraw()}}>${this.pictures.view(s,row)}${row.recipeName?html`<small>${row.recipeName}</small>`:nothing}</button>`})}
      ${rows.length&&s.cs.candidateRun?html`<i class="scan"></i>`:nothing}</div>`;
  }
  private notice(){
    const s=this.session,{cs,p,draft:d}=s,env=p.effectiveEnvironment(d),unsure=p.pending()[0]?.job.status==='uncertain'?p.pending()[0].job:null,error=s.error||cs.connectionError||cs.storageError||unsure?.error;
    const lost=!cs.loading&&(!env||!cs.catalog)&&!engineDown(env);
    return error||lost||unsure?html`<div class="notice" role=${error?'alert':nothing}><span>${error||p.tr(lost?'noEnvironment':'checkRequest')}</span>
      ${lost?html`<button @click=${()=>s.run(()=>p.refresh())}>${k('연결 확인','Reconnect')}</button>`:
        unsure?html`<button data-check-request ?disabled=${cs.polling} @click=${()=>s.run(()=>p.poll())}>${p.tr('checkRequest')}</button>`:nothing}</div>`:nothing;
  }
  private dock(mode:string){
    const s=this.session,{open}=this.box,id=open||this.shown,mine=['tries','about'].includes(id)?'room':'who';
    return html`<section class="dock" @pointermove=${followLight}>
      ${this.deck.fold(settings(s,this.picker))}
      <div class="fold" ?data-open=${!!open}><div ?inert=${!open}>${!id||mine!==(mode==='room'?'room':'who')?nothing:mode==='room'?this.room.tray(s,id):this.words.tray(s,id)}</div></div>
      ${mode==='who'?this.words.ask(s):mode==='pick'?this.words.choose(s):this.room.ask(s)}${this.notice()}
      ${this.deck.line(chips(s,this.box),html`<button type="button" class="keep" ?disabled=${s.blocked} @click=${()=>s.run(()=>s.manual())}>${s.p.tr('saveCharacter')}</button>`)}
    </section>`;
  }
  private waiting(){
    const s=this.session,{cs,p}=s,error=s.error||cs.storageError;
    return html`<section class="waiting"><p role=${error?'alert':'status'}>${error||(!cs.sharedReady?p.tr('loading'):p.tr('untitled'))}</p>
      ${error?html`<button @click=${()=>s.run(()=>s.retry())}>${k('다시 시도','Retry')}</button>`:nothing}
      ${cs.sharedReady?html`<button @click=${()=>s.run(()=>p.addDraft())}>${k('새 캐릭터','New character')}</button>`:nothing}</section>`;
  }
  protected render(){
    const s=this.session;if(!s||!this.library)return nothing;
    const {cs,draft:d,p}=s;
    if(!cs.sharedReady||!d||cs.home)return html`<main>${this.library.view()}${this.waiting()}</main>`;
    const mode=this.mode,guide={who:k('사람을 직접 눌러도 바뀌어요 · 휠로 다가가기','Press the person to change them · wheel to walk closer'),
      pick:d.candidates.length>1?k('뒤에 선 사람을 누르면 앞으로 나와요','Press someone behind to bring them forward'):'',room:k('휠로 다가가기 · 끌어서 돌려 세우기','Wheel to walk closer · drag to turn them round')};
    return html`<main data-mode=${mode}>${this.library.view()}
      <div class="stage" data-cs-scene data-state=${mode} ?data-making=${!!cs.candidateRun} data-at=${mode==='room'?this.room.at(s):nothing}
        @pointermove=${this.point} @pointerleave=${this.away} @mousedown=${this.press} @wheel=${this.wheel}>
        <input class="called" style=${`font-size:calc(var(--font-size-character-wall) * ${fit(d.name)})`} data-cs-name aria-label=${st('name')} placeholder=${st('name')} spellcheck="false" maxlength="160" ?disabled=${s.blocked} .value=${live(d.name)}
          @input=${(e:Event)=>{d.name=(e.target as HTMLInputElement).value;s.save()}}>
        <canvas aria-hidden="true"></canvas><canvas aria-hidden="true"></canvas>
        ${mode==='pick'?this.faces():mode==='room'?this.room.stage(s):nothing}
        <div class="tip" aria-hidden="true"><span></span><b></b></div>
        <p class="guide">${guide[mode]}</p></div>
      ${this.library.rail(this.box)}${this.dock(mode)}
      <awiw-comfy-off .engine=${p.effectiveEnvironment(d)} .launcher=${()=>s.ctx.navigate?.('comfy','launcher')}></awiw-comfy-off>
      <dialog class="sheet" id="large" @close=${()=>{this.picture=undefined;this.requestUpdate()}}>
        <form method="dialog"><button>${st('close')}</button></form>${this.picture?this.large(this.picture):nothing}</dialog></main>`;
  }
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
