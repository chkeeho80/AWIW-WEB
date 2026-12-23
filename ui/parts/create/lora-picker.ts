// The "add a LoRA" button of the Create screens and the film's cards, and what is known about each added file (its name, picture and words).
// Choosing itself is the dial's (ui/parts/lora-dial).
import {html} from 'lit';
import {koEn} from '../../../shared/i18n.js';
import {loraKey} from '../../../shared/composer-lora-assets.js';
import {openLoraDial,type LoraDetails,type LoraRequest,type LoraSource} from '../lora-dial/dial.ts';

export type {LoraDetails};

export class LoraPicker {
  private assets=new Map<string,LoraDetails|null>();
  private looking=false;
  private dial?:ReturnType<typeof openLoraDial>;
  private now!:LoraRequest;
  private update:()=>void;
  constructor(update:()=>void){this.update=update}
  reset(){this.close();this.assets=new Map();this.looking=false}
  close(){this.dial?.leave();this.dial=undefined}
  details(env:string,name:string){return this.assets.get(loraKey(env,name))}
  remember(env:string,name:string,model:LoraDetails){if(model)this.assets.set(loraKey(env,name),model)}
  hydrate(source:LoraSource,rows:{name:string}[]){
    const env=source.environment();
    if(!env||this.looking||source.signal.aborted)return;
    const next=rows.find(l=>!this.assets.has(loraKey(env,l.name)));
    if(next)void this.lookup(source,next.name);
  }
  async lookup(source:LoraSource,name:string){
    if(this.looking)return;
    const entries=this.assets,env=source.environment(),key=loraKey(env,name);
    this.looking=true;
    try{entries.set(key,await source.resolve(name))}
    catch{entries.set(key,null)} // An unavailable asset still has a usable file name.
    finally{
      if(this.assets===entries){this.looking=false;if(!source.signal.aborted)this.update()}
    }
  }
  /** Drawn again with every change of the screen, so an open dial always works with the latest of these. */
  view(source:LoraSource,files:string[],rows:{name:string}[],add:LoraRequest['add'],caption='＋'){
    const title=koEn('LoRA 찾기','Find LoRAs'),before=this.now?.files;
    this.now={source,files,selected:rows.map(row=>row.name),add};
    if(this.dial?.isConnected){if(before!==files)this.dial.gather();this.dial.requestUpdate()}
    return html`<button data-find-lora aria-label=${title} title=${title} @click=${()=>{this.dial=openLoraDial(()=>this.now)}}>${caption}</button>`;
  }
}
