import {LitElement,html,nothing} from 'lit';
import {ref} from 'lit/directives/ref.js';
import {getLocale} from '../../../shared/i18n.js';
import {chooseLanguage} from '../../data/app-language.ts';
import {finishFirstRun,finishStep,welcomeData,type Step,type WelcomeData} from '../../data/first-run.ts';
import {base} from '../../parts/base.ts';
import {Background} from './background.ts';
import {bringAssets,placeWords,type Place} from './bring.ts';
import type {HomeContext} from './context.ts';
import {Scene,smooth,type Sign} from './first-run-scene.ts';
import type {Vector} from './first-run-space.ts';
import {welcomeStyle} from './first-run-style.ts';
import {tr} from './first-run-text.ts';
import {Words} from './first-run-words.ts';
import {askKey,meetHelper,prepareEngine} from './prepare.ts';
import type {HomeSky} from './sky-screen.ts';

type Named=Sign&{name:string;about:string};
/** What every step of the welcome works with. */
export type Welcome={words:Words;scene:Scene;data:WelcomeData;background:Background;context:HomeContext;
  /** Which AIs are signed in here. Asking them takes a few seconds, so it starts with the welcome. */
  helpers:Promise<Awaited<ReturnType<WelcomeData['brain']>>|null>;
  /** Lets the found places come out, each with its words. */
  place(places:Place[]):void;
  /** Takes the words under the places away; their lights stay. */
  unname():void;
  /** Lets the name of an AI come out at a place of the galaxy. */
  name(at:Vector,name:string,about:string):void};
/** Tells the scene which element the words of a place are. */
const here=(sign:Sign)=>ref(element=>{sign.element=element as HTMLElement|undefined});
const STEPS:[Step,(welcome:Welcome)=>Promise<void>][]=[['assets',bringAssets],['engine',prepareEngine],['civitai',askKey],['ai',meetHelper]];
/** How long the galaxy takes to go over into Home's own sky. */
const LANDING=2600;

/**
 * The welcome on a first visit: every file found here is a light, and what is brought in becomes one galaxy, looked at from
 * another side at every step. Each step asks one thing, and the last flight ends on Home, where the first sentence is made
 * as every later one is. Every number shown is read from the
 * app: found folders, registered sources and live progress.
 */
export class FirstRun extends LitElement {
  static override properties={landed:{state:true},unnamed:{state:true}};
  context!:HomeContext;
  /** The last step finished on an earlier visit; the welcome goes on after it. */
  step?:Step|null;
  /** Home opens below, to be landed on. */
  home!:()=>HomeSky;
  declare private landed:boolean;
  declare private unnamed:boolean;
  private life=new AbortController();
  /** Ends the steps; the way Home still follows. */
  private steps=new AbortController();
  private data=welcomeData(this.steps.signal);
  private background=new Background(this.data,()=>this.requestUpdate(),this.steps.signal);
  private scene!:Scene;
  private words!:Words;
  constructor(){super();this.landed=this.unnamed=false}

  override connectedCallback(){super.connectedCallback();this.context.alone(true)}
  protected override firstUpdated(){
    this.scene=new Scene({host:this,space:this.renderRoot.querySelector('canvas')!,signal:this.life.signal,steps:this.steps.signal,
      resized:unit=>this.style.setProperty('--unit',unit.toFixed(4))});
    this.words=new Words(this,this.scene,this.steps.signal);
    void this.run();
  }
  override disconnectedCallback(){
    super.disconnectedCallback();
    this.steps.abort();this.life.abort();
    this.context.alone(false);
  }

  private async run():Promise<void>{
    const {words,scene,data,background,context}=this;
    const helpers=words.quiet(data.brain(true));
    helpers.catch(()=>{});
    const welcome:Welcome={words,scene,data,background,context,helpers,
      place:places=>{this.unnamed=false;scene.hold(places);this.requestUpdate();},
      unname:()=>{this.unnamed=true;},
      name:(at,name,about)=>{const named:Named={at,leaving:false,name,about};scene.names=[...scene.names,named];this.requestUpdate();}};
    try{
      while(this.next){
        const [name,step]=this.next;
        await step(welcome);
        this.step=name;
        // The welcome goes on even when this is not kept; only resuming is lost.
        await words.quiet(finishStep(name));
      }
      await this.arrive('finished');
    }catch(error){
      if(this.steps.signal.aborted)return;
      scene.clear();
      await words.move().catch(()=>{});
      const again=await words.ask(tr('error'),(error as Error).message,[['retry',tr('retry')],['skip',tr('skip')]]).catch(()=>null);
      if(again==='retry')return this.run();
      if(again)await this.skip();
    }
  }
  private get next(){return STEPS[STEPS.findIndex(([name])=>name===this.step)+1]}
  private skip=async()=>{
    if(this.steps.signal.aborted)return;
    this.steps.abort();this.scene.steps=this.life.signal;
    await this.arrive(this.step==='ai'?'finished':'skipped').catch(()=>{});
  };
  /** The last flight goes in over the galaxy, and its lights go over into Home's own. Home opens even when this is not kept; the welcome then returns on the next visit. */
  private async arrive(outcome:'finished'|'skipped'){
    const {scene,words}=this,skipped=this.steps.signal.aborted;
    void finishFirstRun(outcome).catch(()=>{});
    scene.clear();
    await words.move();
    if(!skipped){
      scene.round({pitch:.07,distance:11,x:2,y:3.3,yaw:scene.space.view.yaw+.5},6600);
      await scene.wait(4200);
      scene.fly({sky:1},2400,smooth);
    }
    this.context.alone(false);
    const home=this.home();
    this.landed=true;
    await home.updateComplete;
    await scene.wait(LANDING);
    this.remove();
  }

  private place(place:Place){
    const {many,about,where,title}=placeWords(place),gone=place.leaving||this.unnamed;
    return html`<button type="button" class="sign ${gone?'gone':''} ${place.on?'':'off'}" aria-pressed=${place.on} title=${title} ?inert=${gone} ${here(place)}
      @click=${()=>{place.on=!place.on;this.words.changed();}}><span><b>${many}</b><em>${about}</em><small>${where}</small></span></button>`;
  }
  private name(named:Named){
    return html`<div class="sign name ${named.leaving?'gone':''}" ${here(named)}><span><b>${named.name}</b><em>${named.about}</em></span></div>`;
  }
  private get other(){return getLocale()==='ko'?'en':'ko'}
  protected override render(){
    return html`<section class=${this.landed?'landed':''} aria-label=${tr('hello')} ?inert=${this.landed}>
      <canvas aria-hidden="true"></canvas>
      ${this.words&&!this.landed?html`${this.words.render()}<div class="signs">${(this.scene.finds as Place[]).map(place=>this.place(place))}${(this.scene.names as Named[]).map(named=>this.name(named))}</div>`:nothing}
      <header><p role="status">${this.background.render()}</p>
        <button type="button" lang=${this.other} @click=${()=>void chooseLanguage(this.other).catch(()=>{})}>${this.other==='ko'?'한국어':'English'}</button>
        <button type="button" @click=${this.skip}>${tr('skip')}</button></header></section>`;
  }
  static override styles=[base,welcomeStyle];
}
customElements.define('awiw-home-first-run',FirstRun);
declare global{interface HTMLElementTagNameMap{'awiw-home-first-run':FirstRun}}
