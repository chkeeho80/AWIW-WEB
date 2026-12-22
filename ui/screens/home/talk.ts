import {html,nothing,type LitElement,type TemplateResult} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {motionReduced} from '../../parts/base.ts';

type Block=()=>TemplateResult|typeof nothing;
export type Option=[key:string,label:string,look?:'main'|'quiet'];

/**
 * A conversation on the screen: it says one thing, waits for the person, then folds the exchange into a quiet line
 * above. The steps are written as they are spoken (await say, await choose); leaving the screen ends every wait.
 */
export class Talk {
  busy=false;
  private leaving=false;
  private past:{question:string;answer:string}[]=[];
  private now:Block[]=[];
  private readonly host:LitElement;
  private readonly find:(selector:string)=>HTMLElement|null;
  readonly signal:AbortSignal;
  constructor(host:LitElement,find:(selector:string)=>HTMLElement|null,signal:AbortSignal){this.host=host;this.find=find;this.signal=signal;}

  changed(){this.host.requestUpdate()}
  wait(ms:number){
    this.signal.throwIfAborted();
    return new Promise<void>((done,left)=>{
      const timer=setTimeout(done,motionReduced()?Math.min(ms,120):ms);
      this.signal.addEventListener('abort',()=>{clearTimeout(timer);left(this.signal.reason);},{once:true});
    });
  }
  /** Shows a part until it is taken away or the exchange is over. */
  show(block:Block){this.now.push(block);this.changed();return block}
  drop(block:Block){this.now=this.now.filter(shown=>shown!==block);this.changed()}
  clear(){this.now=[];this.changed()}
  /** A line lands one character at a time and resolves after the last one. */
  async say(text:string,size:'small'|'middle'|'big'='middle'){
    const letters=motionReduced()?text:[...text].map((letter,i)=>html`<span class="letter" style="animation-delay:${i*34}ms">${letter===' '?'\u00a0':letter}</span>`);
    this.show(()=>html`<p class="say ${size}">${letters}</p>`);
    await this.wait(text.length*34+380);
  }
  add(text:string){return this.show(()=>html`<p class="sub">${text}</p>`)}
  /** Nothing moves on until the person picks. */
  async choose(options:Option[]){
    const chosen=await this.answer<Option>(done=>html`<div class="actions">${options.map((option,i)=>
      html`<button type="button" class="button ${option[2]??''}" data-key=${option[0]} style="animation-delay:${i*80}ms" @click=${()=>done(option)}>${option[1]}</button>`)}</div>`,'.actions:last-child button');
    return {key:chosen[0],label:chosen[1]};
  }
  /** Shows a part that ends with an answer. */
  async answer<T>(render:(done:(value:T)=>void)=>TemplateResult,focus:string){
    const {next,block}=this.form(render,focus),value=await next();
    this.drop(block);
    return value;
  }
  /** Shows a part that stays while its answer is checked and may be asked again; between answers it takes none. */
  form<T>(render:(done:(value:T)=>void,checking:boolean)=>TemplateResult,focus:string){
    let done:((value:T)=>void)|undefined;
    const block=this.show(()=>render(value=>{const answered=done;done=undefined;answered?.(value);},!done));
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
  /** The finished exchange folds into one quiet line above. */
  async settle(question:string,answer:string){
    this.leaving=true;this.changed();
    await this.wait(380);
    this.leaving=false;
    this.past=[...this.past,{question,answer}].slice(-3);
    this.clear();
  }
  async working<T>(work:Promise<T>){
    this.busy=true;this.changed();
    try{return await work}
    finally{this.busy=false;this.changed()}
  }
  /** What the app answers, or nothing when it could not; being left still ends the step. */
  async quiet<T>(read:Promise<T>){
    try{return await read}
    catch{this.signal.throwIfAborted();return null}
  }
  render(){
    return html`<div class="past">${repeat(this.past,line=>line,({question,answer})=>html`<div>${question}${answer?html`<em>→ ${answer}</em>`:nothing}</div>`)}</div>
      <div class="now ${this.leaving?'leaving':''}" aria-live="polite">${repeat(this.now,block=>block,block=>block())}</div>`;
  }
}
