import {html,nothing,type LitElement,type TemplateResult} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import type {Scene} from './first-run-scene.ts';
import {tr} from './first-run-text.ts';

type Block=()=>TemplateResult|typeof nothing;
/** Words are asked for each time they are drawn, so they follow the language while they stand there. */
export type Said=()=>string;
type Option=[key:string,label:Said,note?:Said];
/** How long what was said takes to go. */
const LEAVING=650;

/**
 * The words of the welcome, low on the screen like a caption: what is said on the left, what can be answered on the right.
 * The steps are written as they are spoken (await ask); leaving the screen ends every wait.
 */
export class Words {
  private now:Block[]=[];
  private past:Block[]=[];
  /** The answer that is lit: the one pointed at or reached with the keyboard, which Enter takes. */
  private lit=0;
  private readonly host:LitElement;
  private readonly scene:Scene;
  readonly signal:AbortSignal;
  constructor(host:LitElement,scene:Scene,signal:AbortSignal){this.host=host;this.scene=scene;this.signal=signal;}

  changed(){this.host.requestUpdate()}
  find<T extends HTMLElement>(selector:string){return this.host.renderRoot.querySelector<T>('.front:not(.gone) '+selector)}
  show(block:Block){this.now=[...this.now,block];this.changed();return block}
  private drop(block:Block){this.now=this.now.filter(shown=>shown!==block);this.changed()}
  /** What was said goes before the next thing is said. */
  async move(){
    if(!this.now.length)return;
    this.past=this.now;this.now=[];this.changed();
    await this.scene.wait(LEAVING);
    this.past=[];this.changed();
  }
  title(text:Said){return this.show(()=>html`<h1>${text()}</h1>`)}
  say(text:Said){return this.show(()=>html`<p class="sub">${text()}</p>`)}

  /** Asks and waits for the answer. */
  ask(text:Said,sub:Said|null,options:Option[]){
    this.title(text);
    if(sub)this.say(sub);
    return this.choose(options);
  }
  /** Nothing moves on until the person picks. */
  async choose(options:Option[]){
    const {next,block}=this.form<string>(done=>this.buttons(options,done),'.acts button'),value=await next();
    this.drop(block);
    return value;
  }
  buttons(options:Option[],done:(key:string)=>void){
    return html`<div class="acts">${options.map(([key,label,note],i)=>html`<button type=${key==='submit'?'submit':'button'} class=${i===this.lit?'lit':''} data-key=${key}
      @pointermove=${this.point} @focus=${()=>this.light(i)} @click=${()=>{if(key!=='submit')done(key);}}>${label()}${note?html`<small>${note()}</small>`:nothing}</button>`)}</div>`;
  }
  /** Only a pointer that moves picks: an answer may come up under one that rests. It takes the keyboard along, so Enter takes what is lit. */
  private point=({currentTarget}:PointerEvent)=>{(currentTarget as HTMLElement).focus({preventScroll:true});};
  private light(i:number){if(i!==this.lit){this.lit=i;this.changed();}}
  /** Shows a part that stays while its answer is checked and may be asked again; between answers it takes none. */
  form<T>(render:(done:(value:T)=>void,checking:boolean)=>TemplateResult,focus:string){
    let done:((value:T)=>void)|undefined;
    this.lit=0;
    const block=this.show(()=>html`<div class="answer">${render(value=>{const answered=done;done=undefined;answered?.(value);},!done)}</div>`);
    const next=()=>{
      this.signal.throwIfAborted();
      void this.host.updateComplete.then(()=>this.find(focus)?.focus({preventScroll:true}));
      return new Promise<T>((answered,left)=>{
        done=answered;
        this.signal.addEventListener('abort',()=>left(this.signal.reason),{once:true});
        this.changed();
      });
    };
    return {next,block};
  }
  /** What the app answers, or nothing when it could not; being left still ends the step. */
  async quiet<T>(read:Promise<T>){
    try{return await read}
    catch{this.signal.throwIfAborted();return null}
  }
  /** Something the next question rests on. Not knowing is not the same as there being nothing: the person is told, and may try again. */
  async known<T>(read:()=>Promise<T>,missed:Said){
    for(;;){
      try{return {answer:await read()}}
      catch{this.signal.throwIfAborted()}
      await this.move();
      if(await this.ask(missed,()=>tr('missedSub'),[['retry',()=>tr('retry')],['next',()=>tr('goOn')]])==='next')return null;
      await this.move();
    }
  }
  render(){
    const layer=(blocks:Block[],gone:boolean)=>html`<div class="front ${gone?'gone':''}" ?inert=${gone} aria-live=${gone?'off':'polite'}>${repeat(blocks,block=>block,block=>block())}</div>`;
    return html`${layer(this.past,true)}${layer(this.now,false)}`;
  }
}
