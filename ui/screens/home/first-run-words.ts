import {html,nothing,type LitElement,type TemplateResult} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import type {Ease,Spot} from './first-run-light.ts';
import type {Scene} from './first-run-scene.ts';
import {smooth} from './first-run-space.ts';

type Block=()=>TemplateResult|typeof nothing;
type Option=[key:string,label:string|(()=>string)];
/** The light sweeps along the first sentence without stopping at either end. */
const hand:Ease=u=>smooth(u)+(u-smooth(u))*.35;
const SWEEP=2300,SURFACE=500;

/**
 * The words of the welcome: it says one thing, waits for the person, and what was said flies past as they move on. The
 * steps are written as they are spoken (await ask); leaving the screen ends every wait.
 */
export class Words {
  private now:Block[]=[];
  private past:Block[]=[];
  private passed=0;
  /** The answer the light rests on, which is the one Enter takes. */
  private lit=0;
  private readonly host:LitElement;
  private readonly scene:Scene;
  readonly signal:AbortSignal;
  constructor(host:LitElement,scene:Scene,signal:AbortSignal){this.host=host;this.scene=scene;this.signal=signal;}

  changed(){this.host.requestUpdate()}
  find<T extends HTMLElement>(selector:string){return this.host.renderRoot.querySelector<T>('.front:not(.gone) '+selector)}
  show(block:Block){this.now=[...this.now,block];this.changed();return block}
  drop(block:Block){this.now=this.now.filter(shown=>shown!==block);this.changed()}
  /** What was said flies past the person. */
  pass(){
    const mine=++this.passed;
    this.past=this.now;this.now=[];this.changed();
    void this.scene.wait(620).then(()=>{if(mine===this.passed){this.past=[];this.changed();}},()=>{});
  }
  /** Flies on to the next thing to say. */
  async move(ms?:number,speed?:number){this.pass();await this.scene.travel(ms,speed)}

  /** The letters come up from the middle outwards. The very first sentence is written by the light itself. */
  async title(text:string,{written=false,size=''}={}){
    const words=text.split(/(?<=\s)/),many=text.length;
    let delays:number[]=[],at=0;
    if(!written)delays=Array.from({length:many},(_,i)=>many>1?Math.abs(i-(many-1)/2)/((many-1)/2)*SURFACE:0);
    this.show(()=>{
      at=0;
      return html`<h1 class=${size} aria-label=${text}>${words.map(word=>html`<span aria-hidden="true">${[...word].map(letter=>
        html`<i class=${delays.length?'':'unwritten'} style="animation-delay:${Math.round(delays[at++]??0)}ms">${letter}</i>`)}</span>`)}</h1>`;
    });
    await this.host.updateComplete;
    if(!written)return this.scene.wait(SURFACE);
    const {scene}=this,{light,unit}=scene,line=()=>scene.box(this.find('h1')!),letters=[...this.host.renderRoot.querySelectorAll('.front:not(.gone) h1 i')].map(letter=>scene.box(letter));
    const from=letters[0]!.x-110*unit,to=letters.at(-1)!.x+letters.at(-1)!.width+60*unit,y=()=>line().y+line().height*.55;
    // When the light is over each letter; a letter on a second line waits for its turn there.
    delays=letters.map(({x,width})=>{
      const share=(x+width/2-from)/(to-from);
      let u=0;
      while(u<1&&hand(u)<share)u+=.01;
      return u*SWEEP;
    });
    this.changed();
    light.put({x:from,y:y()});light.toLit=1;
    return scene.lead(()=>({x:to,y:y()}),SWEEP,hand);
  }
  say(text:string){return this.show(()=>html`<p class="sub">${text}</p>`)}

  /** Asks and waits for the answer: the light comes to rest on the first one, and follows the one pointed at. */
  async ask(text:string,sub:string,options:Option[],{written=false}={}){
    const title=this.title(text,{written});
    if(sub)this.say(sub);
    return this.choose(options,title);
  }
  /** Nothing moves on until the person picks. `after` is what the light still has to do first. */
  choose(options:Option[],after:Promise<unknown>=Promise.resolve()){
    return this.answer<string>(done=>this.buttons(options,done),'.acts button',after);
  }
  buttons(options:Option[],done:(key:string)=>void){
    return html`<div class="acts">${options.map(([key,label],i)=>html`<button type=${key==='submit'?'submit':'button'} class=${i===this.lit?'lit':''} data-key=${key}
      @pointerenter=${()=>this.light(i)} @focus=${()=>this.light(i)} @click=${()=>{if(key!=='submit')done(key);}}>${typeof label==='string'?label:label()}</button>`)}</div>`;
  }
  private light(i:number){if(i!==this.lit){this.lit=i;this.changed();}}
  /** On the answer that is lit, wherever it is now. */
  private rest=():Spot=>{
    const button=this.find('.acts .lit');
    if(!button)return this.scene.light;
    const {x,y,height}=this.scene.box(button);
    return {x:x+height*.52,y:y+height/2};
  };
  /** Shows a part that ends with an answer. */
  async answer<T>(render:(done:(value:T)=>void)=>TemplateResult,focus:string,after?:Promise<unknown>){
    const {next,block}=this.form(render,focus,after),value=await next();
    this.drop(block);
    return value;
  }
  /** Shows a part that stays while its answer is checked and may be asked again; between answers it takes none. */
  form<T>(render:(done:(value:T)=>void,checking:boolean)=>TemplateResult,focus:string,after:Promise<unknown>=Promise.resolve()){
    let done:((value:T)=>void)|undefined;
    this.lit=0;
    const block=this.show(()=>render(value=>{const answered=done;done=undefined;answered?.(value);},!done));
    void after.then(()=>{if(this.now.includes(block))void this.scene.lead(this.rest,950);}).catch(()=>{});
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
  render(){
    const layer=(blocks:Block[],gone:boolean)=>html`<div class="front ${gone?'gone':''}" ?inert=${gone} aria-live=${gone?'off':'polite'}>${repeat(blocks,block=>block,block=>block())}</div>`;
    return html`${layer(this.past,true)}${layer(this.now,false)}`;
  }
}
