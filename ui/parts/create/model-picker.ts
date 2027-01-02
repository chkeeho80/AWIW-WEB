// The model in use on a Create screen, as the button that opens the chooser (ui/parts/model-chooser). The screen says what it
// makes with now and puts in what is chosen; this keeps the list the button's name and picture come from.
import {css,html} from 'lit';
import {forModel} from '../../data/create-loras.ts';
import {ModelChoices} from '../../data/model-choices.ts';
import type {ChoiceKind,ModelChoice,ModelList,ModelValues} from '../../data/model-choices.ts';
import {modelChipLabel,modelDot,modelFace,modelFaceStyles,modelTitle,openModelChooser,severalOf} from '../model-chooser/chooser.ts';
import type {ModelAnswer,Several} from '../model-chooser/chooser.ts';
import {modelStem} from '../../../shared/composer-lora-assets.js';
import type {LoraSource} from '../lora-dial/dial.ts';

export type Making={
  kind:ChoiceKind;environmentId:string;signal:AbortSignal;fetcher?:typeof fetch;
  /** What is being made, said on the card the models stand around, and its width over its height. */
  title:string;ratio?:number;
  /** Its name where the list does not know it. */
  name:string;
  now(list:ModelList):ModelChoice|null;values?:ModelValues;
  loras?:{source:LoraSource;files:string[];rows:{name:string}[]};
  use(answer:ModelAnswer):void;
  kept?():void;
  /** Only which model is asked, without its numbers, and only of those that are ready. */
  only?:boolean;
  /** Several can be chosen, of which one is drawn by lot each time. */
  several?:Several;
};
export class ModelPicker{
  /** The models as last read. */
  list:ModelList|null=null;
  private key='';
  private again=0;
  private refresh:()=>void;
  constructor(refresh:()=>void){this.refresh=refresh}
  private read(making:Making){
    const {kind,environmentId,fetcher,signal}=making,key=environmentId;
    this.key=key;
    new ModelChoices(fetcher).list(environmentId,kind,!making.only).then(list=>{if(!signal.aborted&&key===this.key){this.list=list;this.refresh()}},()=>{this.again=Date.now()+10000});
  }
  /** The name of the model in use, the same wherever the screen says it. */
  title(making:Making){const pool=this.pool(making),now=this.list&&making.now(this.list);return pool.length>1?severalOf(pool.length):now?modelTitle(now):making.name}
  private pool(making:Making){return this.list&&making.several?.now(this.list)||[]}
  /** What each of these model files is called: the library's name without what its author added to it, told apart by the version when two are the same. */
  names(files:string[]){
    const at=(name:string)=>name.replaceAll('\\','/').toLowerCase();
    const rows=files.map(file=>{const found=this.list?.items.find(row=>at(row.file)===at(file));return {name:found&&modelTitle(found).split(' | ')[0].trim()||modelStem(file),version:found?.version}});
    return rows.map(({name,version})=>version&&rows.filter(row=>row.name===name).length>1?name+' '+version:name);
  }
  view(making:Making,off=false){
    const {environmentId,fetcher,loras}=making;
    // While ComfyUI is off or starting there is no list; the screen draws anew when that changes.
    if(environmentId&&(environmentId!==this.key||!this.list&&this.again&&Date.now()>this.again)){this.list=null;this.again=0;this.read(making)}
    const now=this.list&&making.now(this.list),name=this.title(making),pool=this.pool(making);
    const open=(event:Event)=>void openModelChooser({
      choices:new ModelChoices(fetcher),list:this.list,environmentId,kind:making.kind,signal:making.signal,create:!making.only,now:making.now,values:making.values,use:making.use,only:making.only,several:making.several,
      kept:()=>{this.read(making);making.kept?.()},from:{element:event.currentTarget as HTMLElement,title:making.title,ratio:making.ratio},
      ...(loras?{loras:{source:choice=>forModel(loras.source,choice),files:async()=>loras.files,rows:loras.rows}}:{}),
    });
    return html`<button type="button" class="model-button" data-model-chooser ?disabled=${off||!environmentId} aria-label=${modelChipLabel(name)} title=${name} @click=${open}>${pool.length>1?html`<span class="faces">${pool.slice(0,3).map(modelDot)}</span><span class="cut">${name}</span>`:modelFace(now,name)}</button>`;
  }
}
export const modelButtonStyles=[modelFaceStyles,css`
  button.model-button{display:inline-flex;justify-self:start;align-items:center;gap:9px;width:auto;max-width:min(100%,340px);height:36px;padding:0 15px 0 7px;border:0;border-radius:var(--radius-pill);background:var(--create-line);color:inherit;font-size:var(--font-size-13);font-weight:var(--weight-medium);cursor:pointer}
  button.model-button:hover{background:color-mix(in srgb,var(--color-ink) 16%,transparent)}
  .model-button .faces{display:flex}
  .model-button .faces i+i{margin-left:-9px}
  .model-button .cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`];
