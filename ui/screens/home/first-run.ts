import {LitElement,html,nothing} from 'lit';
import {ref} from 'lit/directives/ref.js';
import {getLocale} from '../../../shared/i18n.js';
import {chooseLanguage} from '../../data/app-language.ts';
import {finishFirstRun,finishStep,welcomeData,type Step,type WelcomeData} from '../../data/first-run.ts';
import {skyPages} from '../../data/home.ts';
import {thumbnail} from '../../data/library-media.ts';
import {base} from '../../parts/base.ts';
import {Background} from './background.ts';
import {bringAssets,placeWords,type Place} from './bring.ts';
import type {HomeContext} from './context.ts';
import type {Spot,Sun} from './first-run-light.ts';
import {Scene} from './first-run-scene.ts';
import {welcomeStyle} from './first-run-style.ts';
import {tr} from './first-run-text.ts';
import {Words} from './first-run-words.ts';
import {askKey,meetHelper,prepareEngine} from './prepare.ts';
import type {HomeSky} from './sky-screen.ts';

type Named={name:string;about:string};
/** What every step of the welcome works with. */
export type Welcome={words:Words;scene:Scene;data:WelcomeData;background:Background;context:HomeContext;
  /** Which AIs are signed in here. Asking them takes a few seconds, so it starts with the welcome. */
  helpers:Promise<Awaited<ReturnType<WelcomeData['brain']>>|null>;
  /** Lets a star rise: a found place, or an AI with its name. */
  show(star:Place):void;show(star:Sun,named:Named):void;
  /** Takes the words beside the stars away; the stars stay. */
  unname():void;
  /** The newest pictures drift past, far out of focus. */
  flyPictures():Promise<void>};
const STEPS:[Step,(welcome:Welcome)=>Promise<void>][]=[['assets',bringAssets],['engine',prepareEngine],['civitai',askKey],['ai',meetHelper]];
const FLYING=14;
/** How long the light stays over Home's sentence before it fades. */
const LIGHT_STAYS=6000;

/**
 * The welcome on a first visit: one orange light, and the space that moves around it. Each step asks one thing, and the
 * last flight ends on Home, where the first sentence is made as every later one is. Every number shown is read from the
 * app: found folders, registered sources and live progress.
 */
export class FirstRun extends LitElement {
  static override properties={landed:{state:true}};
  context!:HomeContext;
  /** The last step finished on an earlier visit; the welcome goes on after it. */
  step?:Step|null;
  /** Home opens below, to be landed on. */
  home!:()=>HomeSky;
  declare private landed:boolean;
  private life=new AbortController();
  /** Ends the steps; the light still flies Home after it. */
  private steps=new AbortController();
  private data=welcomeData(this.steps.signal);
  private background=new Background(this.data,()=>this.requestUpdate(),this.steps.signal);
  private scene!:Scene;
  private words!:Words;
  private signs:{star:Sun;named?:Named}[]=[];
  private pictures:string[]=[];
  constructor(){super();this.landed=false}

  override connectedCallback(){super.connectedCallback();this.context.alone(true)}
  protected override firstUpdated(){
    const find=(name:string)=>this.renderRoot.querySelector<HTMLCanvasElement>(name)!;
    this.scene=new Scene({host:this,space:find('.space'),front:find('.light'),signal:this.life.signal,steps:this.steps.signal,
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
    const {words,scene,data,background,context}=this,{light,space}=scene;
    const helpers=words.quiet(data.brain(true));
    helpers.catch(()=>{});
    const welcome:Welcome={words,scene,data,background,context,helpers,
      show:(star:Sun,named?:Named)=>{scene.suns=[...scene.suns,star];this.signs=[...this.signs,{star,named}];this.requestUpdate();},
      unname:()=>{this.signs=[];this.requestUpdate();},flyPictures:()=>this.flyPictures()};
    try{
      if(this.step){light.put(scene.middle);light.toLit=1;space.fill=.3;}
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
      scene.clear();light.toLit=1;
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
    await this.arrive('skipped').catch(()=>{});
  };
  /** The last flight. Home opens even when this is not kept; the welcome then returns on the next visit. */
  private async arrive(outcome:'finished'|'skipped'){
    const {scene,words}=this,{light,space}=scene;
    void finishFirstRun(outcome).catch(()=>{});
    scene.clear();space.toShown=0;space.fill=1;light.toLit=1;
    await words.move(1000,60);
    this.context.alone(false);
    const home=this.home();
    this.landed=true;
    await home.updateComplete;
    if(!home.isConnected)return;
    scene.landed=true;light.toSize=.8;
    /** Where the light is, in the pixels of the window, whatever Home is showing. */
    const over=():Spot=>{const {x,y,width}=scene.box(home.question);return {x:x+width/2,y:Math.max(44,y-54*scene.unit)};};
    void scene.lead(over,1200);
    // It shows where to write and fades by itself. If something is made before that, it becomes the middle of the galaxy and goes out in what was made.
    let resting=0;
    const leave=(size:number,pace:number)=>{home.guide=undefined;light.pace=pace;light.toLit=0;light.toSize=size;void scene.wait(5000/pace).then(()=>this.remove(),()=>{});};
    const rest=()=>{const mine=++resting;void scene.wait(LIGHT_STAYS).then(()=>{if(home.guide&&mine===resting)leave(.5,.7);},()=>{});};
    home.guide={
      making:()=>{resting++;light.toSize=.9;void scene.lead(()=>({x:scene.width/2,y:scene.height*.52}),1300);},
      back:()=>{light.toSize=.8;void scene.lead(over,1300);rest();},
      done:()=>leave(1.6,1.6),
    };
    rest();
  }
  private async flyPictures(){
    const {signal}=this.steps,newest=skyPages(signal).read(0).then(async({entries})=>{
      const ids=entries.filter(({kind})=>kind==='image').slice(0,FLYING).map(({assetId})=>thumbnail(assetId));
      const read=await Promise.allSettled(ids.map(src=>Object.assign(new Image(),{src}).decode()));
      return ids.filter((_,i)=>read[i]!.status==='fulfilled');
    }).catch(()=>[]);
    // The flight does not wait for pictures that are slow to come.
    this.pictures=await Promise.race([newest,this.scene.wait(1500).then(()=>[] as string[])]);
    this.requestUpdate();
    await this.updateComplete;
    this.scene.pass([...this.renderRoot.querySelectorAll<HTMLElement>('.flying img')]);
  }

  private sign({star,named}:{star:Sun;named?:Named}){
    const side=star.under?'under':star.across>.5?'right':'',gone=star.leaving?'gone':'',here=ref(element=>{star.element=element as HTMLElement|undefined});
    if(named)return html`<div class="sign ${side} ${gone}" ${here}><span><b>${named.name}</b><em>${named.about}</em></span></div>`;
    const {many,about,where,title}=placeWords(star as Place);
    return html`<button type="button" class="sign ${side} ${gone} ${star.on?'':'off'}" aria-pressed=${star.on} title=${title} ?inert=${!!star.leaving} ${here}
      @click=${()=>{star.on=!star.on;this.words.changed();}}><span><b>${many}</b><em>${about}</em><small>${where}</small></span></button>`;
  }
  private get other(){return getLocale()==='ko'?'en':'ko'}
  protected override render(){
    return html`<section class=${this.landed?'landed':''} aria-label=${tr('hello')} ?inert=${this.landed}>
      <canvas class="space" aria-hidden="true"></canvas>
      <div class="flying" aria-hidden="true">${this.pictures.map(src=>html`<img src=${src} alt="">`)}</div>
      <canvas class="light" aria-hidden="true"></canvas>
      ${this.words&&!this.landed?html`${this.words.render()}<div class="signs">${this.signs.map(sign=>this.sign(sign))}</div>`:nothing}
      <header><p role="status">${this.background.render()}</p>
        <button type="button" lang=${this.other} @click=${()=>void chooseLanguage(this.other).catch(()=>{})}>${this.other==='ko'?'한국어':'English'}</button>
        <button type="button" @click=${this.skip}>${tr('skip')}</button></header></section>`;
  }
  static override styles=[base,welcomeStyle];
}
customElements.define('awiw-home-first-run',FirstRun);
declare global{interface HTMLElementTagNameMap{'awiw-home-first-run':FirstRun}}
