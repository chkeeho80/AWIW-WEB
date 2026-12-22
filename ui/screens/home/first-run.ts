import {LitElement,html} from 'lit';
import {getLocale} from '../../../shared/i18n.js';
import {finishFirstRun,finishStep,welcomeData,type PictureJob,type Step,type WelcomeData} from '../../data/first-run.ts';
import {base} from '../../parts/base.ts';
import {Background} from './background.ts';
import {bringAssets} from './bring.ts';
import type {HomeContext} from './context.ts';
import {firstPicture} from './first-picture.ts';
import {welcomeStyle} from './first-run-style.ts';
import {tr} from './first-run-text.ts';
import {askKey,meetHelper,prepareEngine} from './prepare.ts';
import {Talk} from './talk.ts';

/** What every step of the welcome works with. */
export type Welcome={talk:Talk;data:WelcomeData;background:Background;context:HomeContext;root:()=>ParentNode;review(job:PictureJob):void};
const STEPS:[Step,(welcome:Welcome)=>Promise<void>][]=[['assets',bringAssets],['engine',prepareEngine],['civitai',askKey],['ai',meetHelper],['picture',firstPicture]];

/**
 * The welcome on a first visit. Each step asks one thing, waits for the person, then folds into a quiet line above.
 * Every number shown is read from the app: found folders, registered sources and live progress.
 */
export class FirstRun extends LitElement {
  context!:HomeContext;
  /** The last step finished on an earlier visit; the welcome goes on after it. */
  step?:Step|null;
  done!:()=>void;
  private life=new AbortController();
  private dialog?:HTMLDialogElement;
  private talk=new Talk(this,selector=>this.renderRoot.querySelector<HTMLElement>(selector),this.life.signal);
  private data=welcomeData(this.life.signal);
  private background=new Background(this.data,()=>this.requestUpdate(),this.life.signal);

  protected override firstUpdated(){void this.run()}
  override disconnectedCallback(){super.disconnectedCallback();this.life.abort();this.dialog?.close()}

  private async run():Promise<void>{
    const {talk,data,background,context}=this;
    const welcome={talk,data,background,context,root:()=>this.renderRoot,review:(job:PictureJob)=>{this.dialog=context.review(job)}};
    try{
      while(this.next){
        const [name,run]=this.next;
        await run(welcome);
        this.step=name;
        // The conversation goes on even when this is not kept; only resuming is lost.
        await talk.quiet(finishStep(name));
      }
      await talk.say(tr('setupDone'));
      await talk.choose([['home',tr('home'),'main']]);
      await finishFirstRun('finished');
      this.done();
    }catch(error){
      if(this.life.signal.aborted)return;
      talk.clear();
      await talk.say(tr('error',{message:(error as Error).message})).catch(()=>{});
      const again=await talk.choose([['retry',tr('retry'),'main'],['skip',tr('skip'),'quiet']]).catch(()=>null);
      if(again?.key==='retry'){talk.clear();return this.run();}
      if(again)await this.skip();
    }
  }
  private get next(){return STEPS[STEPS.findIndex(([name])=>name===this.step)+1]}
  /** Home opens even when this is not kept; the welcome then returns on the next visit. */
  private async skip(){
    await finishFirstRun('skipped').catch(()=>{});
    this.done();
  }
  protected override render(){
    return html`<section class=${this.talk.busy?'busy':''} aria-label=${tr('hello')}><div class="ground" aria-hidden="true"><i></i><i></i></div>
      <header><span class="date">${new Date().toLocaleDateString(getLocale(),{month:'long',day:'numeric',weekday:'long'})}</span>
        <span class="pills" aria-live="polite">${this.background.render()}</span><button type="button" class="skip" @click=${this.skip}>${tr('skip')}</button></header>
      <div class="flow">${this.talk.render()}</div></section>`;
  }
  static override styles=[base,welcomeStyle];
}
customElements.define('awiw-home-first-run',FirstRun);
declare global{interface HTMLElementTagNameMap{'awiw-home-first-run':FirstRun}}
