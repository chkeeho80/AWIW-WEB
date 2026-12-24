import {html, css, nothing} from 'lit';
import {ModelPicker,modelButtonStyles,type Making} from '../../parts/create/model-picker.ts';
import {choiceOf} from '../../../shared/model-choice.js';
import {LoraPicker, type LoraDetails} from '../../parts/create/lora-picker.ts';
import {loraKey,modelStem,normalizeName as normalized,validName} from '../../../shared/composer-lora-assets.js';
import {live} from 'lit/directives/live.js';
import {koEn} from '../../../shared/i18n.js';
import {chooseImageShape, imageModelFields,manualTileSize,imageOutputDestination} from '../../../shared/image-draft.js';
import {cleanupPrompt} from '../../../shared/prompt-cleanup.js';
import {insertPromptTriggers} from '../../../shared/composer-prompt-tools.js';
import {direction,type WorkControls} from '../../data/creation-context.ts';
import type {ImageSuggestions} from '../../data/image-assistance.ts';
import {imageText as tr, type ImageSession, type Draft} from '../../data/create-image.ts';
import {modelChip,stageText as st,type LineChip} from '../../parts/create/settings-deck.ts';

type ModelKey='modelName'|'clipName1'|'clipName2'|'vaeName';
type NumberKey<T>={[P in keyof T]:T[P] extends number?P:never}[keyof T];
export class ImageSettings {
  private undo?:Pick<Draft,'prompt'|'negativePrompt'>;
  private picker=new LoraPicker(()=>this.refresh());
  private models=new ModelPicker(()=>this.refresh());
  hydrate(s:ImageSession){
    if(!s.loading)this.picker.hydrate(s.loraSource,s.draft.loras);
  }
  private manual=false;
  private refresh:()=>void;
  private controls:()=>WorkControls<ImageSession["work"]>;
  constructor(refresh:()=>void,controls:()=>WorkControls<ImageSession["work"]>){this.refresh=refresh;this.controls=controls}
  shape(s:ImageSession,value:string,save:()=>void,event?:Event){
    const d=s.draft,previous=direction(d);
    chooseImageShape(d,s.recipe,value);
    const actual=direction(d);
    if(event&&actual!==previous)this.controls().select(event,'shape',actual);
    save();return actual===value;
  }
  private drag(event:PointerEvent){
    const input=event.target;
    if(!(input instanceof HTMLInputElement)||input.disabled||!event.isPrimary||event.button!==0||!input.validity.valid)return;
    const origin=event.clientX,start=input.valueAsNumber,step=Number(input.step);
    const stop=new AbortController();
    input.setPointerCapture(event.pointerId);
    input.addEventListener('pointermove',e=>{
      if(e.pointerId!==event.pointerId)return;
      const value=start+Math.trunc((e.clientX-origin)/6)*step;
      input.valueAsNumber=Math.min(Number(input.max),Math.max(Number(input.min),Number(value.toFixed(2))));
      input.dispatchEvent(new Event('input',{bubbles:true}));
    },{signal:stop.signal});
    input.addEventListener('lostpointercapture',()=>stop.abort(),{once:true});
  }
  clear(){this.picker.reset();this.undo=undefined;this.manual=false}
  modelLabel(s:ImageSession){return this.models.title(this.making(s,()=>{}))}
  private plainLabel(s:ImageSession){
    const r=s.recipe;
    return (r?.modelSelection&&s.draft.modelName&&modelStem(s.draft.modelName))||r?.name||r?.label||st(s.asked?'noModel':'filmChecking');
  }
  /** The model it is made with. Only a change of recipe starts from that recipe's own values; another file of the same one keeps the rest. */
  private making(s:ImageSession,save:()=>void):Making{
    const d=s.draft,g=d.generation;
    return {kind:'image',environmentId:s.work.environmentId,signal:s.signal,fetcher:s.fetcher,title:koEn('새 그림','New picture'),ratio:d.width/d.height,name:this.plainLabel(s),values:{steps:g.steps,cfg:g.cfg},
      now:list=>choiceOf('image',{recipeId:d.recipeId,modelName:d.modelName,steps:g.steps,cfg:g.cfg},[...list.mine,...list.items])||list.items.find(row=>row.standard&&row.recipe===d.recipeId)||null,
      loras:{source:s.loraSource,files:s.catalog?.options?.loras||[],rows:d.loras},
      use:({choice,values,loras})=>{
        if(s.draft!==d||s.busy||!choice.recipe)return;
        this.controls().invalidate();
        if(choice.recipe!==d.recipeId)s.choose(choice.recipe);
        if(choice.file&&(s.recipe?.modelFields?.modelName||s.recipe?.modelSelection))d.modelName=choice.file;
        g.steps=values.steps??choice.steps??g.steps;g.cfg=values.cfg??choice.cfg??g.cfg;
        const own=(choice.loras||[]).map(({name,strengthModel=1})=>({name,strengthModel,strengthClip:strengthModel})),kept=choice.preset?d.loras.filter(row=>s.recipe?.requiredLoras?.some(need=>normalized(need.name)===normalized(row.name))):d.loras;
        d.loras=[...kept,...[...own,...loras.map(name=>({name,strengthModel:1,strengthClip:1}))].filter(row=>!kept.some(have=>normalized(have.name)===normalized(row.name)))];
        save();
      }};
  }
  /** The quiet line under the composer. The wheel turns the shape, the steps and the seed where they stand. */
  chips(s:ImageSession,save:()=>void):LineChip[]{
    const d=s.draft,g=d.generation,shapes=['square','portrait','landscape'];
    const turn=(change:(step:number,e:Event)=>void)=>(step:number,e:Event)=>{if(!s.busy)change(step,e)};
    return [
      {section:'model',body:modelChip(this.modelLabel(s),s.asked?s.ready:undefined,s.work.environmentId)},
      {section:'size',body:d.width+' × '+d.height,wheel:turn((step,e)=>this.shape(s,shapes[(shapes.indexOf(direction(d))+step+3)%3],save,e))},
      {section:'sampling',body:st('sampling',{...g}),wheel:turn(step=>{g.steps=Math.min(1000,Math.max(1,g.steps+step));save()})},
      {section:'lora',body:html`LoRA <strong>${d.loras.length}</strong>`},
      {section:'seed',body:s.work.random?st('randomSeed'):st('seed',{seed:g.seed}),wheel:turn(()=>{s.work.random=!s.work.random;save()})},
      ...(d.includeUpscale?[{section:'finish',body:st('finish',{target:d.upscale.target.toUpperCase()})}]:[]),
      ...(d.includeRefiner?[{section:'finish',body:st('polish')}]:[]),
      {section:'negative',body:st('avoid')}
    ];
  }
  view(s:ImageSession,save:()=>void,suggestions:ImageSuggestions,browse?:()=>void){
    const w=s.work,d=s.draft,g=d.generation,o=d.output,c=s.catalog,options=c?.options,recipe=s.recipe;
    const numeric=<T extends object>(owner:T,key:NumberKey<T>,min:number,max:number,step=1,prefix='')=>{
      const field=String(key);
      return html`<label>${tr(({pngCompression:'compression',tileSize:'upscaleTileSize',tileOverlap:'upscaleTileOverlap'} as Record<string,string>)[field]||field)}<input type="number" data-ci-field=${prefix+field} data-work-editing=${field==='width'||field==='height'?'shape':nothing} required min=${min} max=${max} step=${step}
        .value=${String(owner[key])} @input=${(event:Event)=>{
          const el=event.target as HTMLInputElement;
          if(el.validity.valid){
            Object.assign(owner,{[key]:el.valueAsNumber});
            if(field==='width'||field==='height')this.controls().select(event,'shape',direction(d));
            save();
          }
        }}></label>`;
    };
    const select=(key:string,label:string,choices:string[],value:string,update:(val:string)=>void)=>html`<label>${label}
      <select aria-label=${label} data-ci-field=${key} @change=${(e:Event)=>{update((e.target as HTMLSelectElement).value);save()}}>
        ${!choices.includes(value)?html`<option selected disabled>${value?modelStem(value)+' · '+tr('missing'):tr('chooseModelFile')}</option>`:nothing}
        ${choices.map(name=>html`<option .selected=${name===value} .value=${name}>${modelStem(name)}</option>`)}
      </select></label>`;
    const toggle=(label:string,value:boolean,set:(v:boolean)=>void)=>html`<label class="switch soft">
      <input type="checkbox" role="switch" .checked=${live(value)} @change=${(e:Event)=>{set((e.target as HTMLInputElement).checked);save()}}>${label}</label>`;
    const shape=direction(d);
    const env=w.environmentId;
    const add=(name:string,details?:LoraDetails)=>{
      if(s.busy||s.work!==w||s.draft!==d||env!==w.environmentId||!validName(name)||d.loras.length>=64||
        d.loras.some(l=>normalized(l.name)===normalized(name)))return false;
      d.loras.push({name,strengthModel:1,strengthClip:1});
      this.picker.remember(env,name,details);
      save();return true;
    };
    return html`<fieldset ?disabled=${s.busy}>
      <section class="parameters" data-section="size">
        <div><small>${koEn('모양','Shape')}</small><div class="shapes">
          ${['square','portrait','landscape'].map(key=>html`<button data-ci-action="size" data-value=${key} aria-pressed=${key===shape}
            @click=${(e:Event)=>this.shape(s,key,save,e)}><i></i>${key==='square'?koEn('정사각','Square'):tr(key)}</button>`)}
        </div></div>
        <div><small>${koEn('크기','Size')}</small>
          ${this.manual?html`<div class="pair">${numeric(d,'width',512,2048,64)}${numeric(d,'height',512,2048,64)}</div>`:html`<strong>${d.width} × ${d.height}</strong>`}
          <button class="manual" @click=${()=>{this.manual=!this.manual;this.refresh()}}>${this.manual?tr('settingsDone'):koEn('크기 직접','Custom size')}</button>
        </div>
        <div class="pair" data-section="sampling" @pointerdown=${(e:PointerEvent)=>this.drag(e)}>${numeric(g,'steps',1,1000,1,'generation.')}${numeric(g,'cfg',0,100,.1,'generation.')}</div>
        <div data-section="seed"><small>${tr('seed')}</small>
          ${toggle(koEn('매번 새로','Random'),w.random,v=>w.random=v)}
          ${w.random?nothing:numeric(g,'seed',0,2**50,1,'generation.')}
        </div>
      </section>
      <div class="line sample">${select('generation.sampler',tr('sampler'),options?.samplers||[],g.sampler,v=>g.sampler=v)}
        ${select('generation.scheduler',tr('scheduler'),options?.schedulers||[],g.scheduler,v=>g.scheduler=v)}</div>
      <div class="hint">${koEn('숫자를 좌우로 끌어 바꿔요 · 눌러서 직접 입력','Drag a number sideways or click to type')}</div>
      <section class="models" data-section="model">
        <div class="line"><small>${koEn('이미지 모델','Image model')}</small>
          ${this.models.view(this.making(s,save))}
          <button aria-label=${tr('refresh')} ?disabled=${s.loading} @click=${()=>s.refresh()}>☷</button>
          <label><input type="checkbox" data-rm-suggest .checked=${live(suggestions.enabled)}
            @change=${(e:Event)=>{try{suggestions.set((e.target as HTMLInputElement).checked)}catch{s.error=tr('storageError')}}}>
            ${koEn('레미니크 조합 자동 제안','Suggest pairs with Reminique')}</label>
          ${d.recipeId&&!s.ready?html`<span role="alert">${tr('invalidStored')}</span>`:nothing}
        </div>
        ${recipe?.components?.map(item=>html`<small>${item.label} · ${item.name?modelStem(item.name):item.status}</small>`)}
        ${recipe&&imageModelFields(recipe,tr).length?html`<small>${tr('modelCompatibility')}</small>`:nothing}
        ${recipe?.setupRequired?html`<p>${tr('manualModelSetup')}</p>`:nothing}
        ${imageModelFields(recipe,tr).filter((field:{key:ModelKey})=>field.key!=='modelName').map((field:{type?:string;key:ModelKey;label?:string;choices?:string[];optional?:boolean})=>
          field.type==='embedded'?html`<small>${field.label||field.key} · ${tr('embedded')}</small>`:select(field.key,field.label||tr(field.key==='clipName1'?'textEncoder1':field.key==='clipName2'?'textEncoder2':'vae'),[...(field.optional?['']:[]),...field.choices||[]],d[field.key],v=>{this.controls().invalidate();d[field.key]=v}))}
        <div data-section="lora" class="line loras"><small>LoRA</small> ${d.loras.length}
          ${this.picker.view(s.loraSource,options?.loras||[],d.loras,add)}
        </div>
        ${d.loras.map((row,index)=>{
          const key=loraKey(env,row.name),asset=this.picker.details(env,row.name);
          const mixed=row.strengthModel!==row.strengthClip;
          const advanced=w.loraAdvancedByName?.[key]??(w.loraAdvanced!==false&&mixed);
          const required=recipe?.requiredLoras?.some(l=>normalized(l.name)===normalized(row.name));
          return html`<div class="line lora">
            ${asset?.previewUrl?html`<img src=${asset.previewUrl} alt="" width="48" height="48">`:nothing}
            <button title=${row.name} @click=${()=>this.picker.lookup(s.loraSource,row.name)}>${asset?.displayName||row.name}</button>
            <small>${[asset?.version,asset?.base].filter(Boolean).join(' · ')}</small>
            ${required?html`<span>${tr('requiredLora',{name:row.name})} · ${row.strengthModel} / ${row.strengthClip}</span>`:html`
              <button aria-pressed=${advanced} @click=${()=>{
                w.loraAdvancedByName={...w.loraAdvancedByName,[key]:!advanced};save();
              }}>${koEn('개별 조절','Separate weights')}</button>
              ${advanced?html`${numeric(row,'strengthModel',-20,20,.05,'loras.'+index+'.')}
                ${numeric(row,'strengthClip',-20,20,.05,'loras.'+index+'.')}`:
                html`<label>${tr('loraWeight')} <input type="number" required min="-20" max="20" step=".05"
                  data-ci-field=${'loras.'+index+'.weight'} .value=${String(row.strengthModel)} @input=${(e:Event)=>{
                    const input=e.target as HTMLInputElement;
                    if(input.validity.valid){row.strengthModel=row.strengthClip=input.valueAsNumber;save()}
                  }}></label>
                  ${mixed?tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip}):nothing}`}
              <button aria-label=${koEn('제거','Remove')} @click=${()=>{d.loras.splice(index,1);save()}}>×</button>`}
            ${asset&&asset.triggerWords.length>1?html`<button @click=${()=>{d.prompt=insertPromptTriggers(d.prompt,asset.triggerWords);save()}}>${koEn('모두 넣기','Insert all')}</button>`:nothing}
            ${asset?.triggerWords.map(word=>html`<button @click=${()=>{d.prompt=insertPromptTriggers(d.prompt,[word]);save()}}>${word}</button>`)}
          </div>`;
        })}
      </section>
      <section class="line finish" data-section="finish"><strong>${koEn('마무리','Finish')}</strong>
        ${toggle(tr('aiUpscale'),d.includeUpscale,v=>d.includeUpscale=v)}
        ${d.includeUpscale?html`${select('upscale.target',tr('target'),['2k','4k'],d.upscale.target,v=>d.upscale.target=v)}
          <label>${tr('upscaleVaeMode')}
            <select data-ci-upscale-mode @change=${(event:Event)=>{
              if(manualTileSize(d.upscale.tileSize))w.upscaleManualTileSize=d.upscale.tileSize;
              d.upscale.tileSize=(event.target as HTMLSelectElement).value==='auto'?0:
                manualTileSize(w.upscaleManualTileSize)?w.upscaleManualTileSize!:1024;
              save();
            }}>
              ${['auto','manual'].map(mode=>html`<option value=${mode} .selected=${(mode==='auto')===(d.upscale.tileSize===0)}>${tr('upscaleVae_'+mode)}</option>`)}
            </select>
          </label>
          ${d.upscale.tileSize?html`${numeric(d.upscale,'tileSize',64,4096,64,'upscale.')}
            ${numeric(d.upscale,'tileOverlap',0,Math.min(1024,d.upscale.tileSize-8),8,'upscale.')}`:nothing}
          <small>${tr('upscaleVaeHelp_'+(d.upscale.tileSize?'manual':'auto'))}</small>`:html`<small>SeedVR2 · ${d.upscale.target.toUpperCase()}</small>`}
        ${toggle(tr('optionalPolish'),d.includeRefiner,v=>d.includeRefiner=v)}
        ${d.includeRefiner?html`${numeric(d.refiner,'strength',0,2,.05,'refiner.')}<small>${tr('refineHelp')}</small>`:nothing}
      </section>
      <details data-section="negative"><summary>${tr('negative')} · ${tr('cleanup')}</summary>
        ${recipe?.supportsNegativePrompt===false?tr('noNegative'):html`<textarea aria-label=${tr('negative')} placeholder=${tr('negativePlaceholder')}
          maxlength="262144" data-ci-field="negativePrompt" .value=${live(d.negativePrompt)} @input=${(e:Event)=>{d.negativePrompt=(e.target as HTMLTextAreaElement).value;save()}}></textarea>`}
        <div class="line">${select('cleanup',tr('cleanupNewlines'),['keep','comma','space'],w.cleanupNewlines||'keep',v=>w.cleanupNewlines=v)}
          <button @click=${()=>{
            this.undo={prompt:d.prompt,negativePrompt:d.negativePrompt};
            d.prompt=cleanupPrompt(d.prompt,{newlineMode:w.cleanupNewlines});
            if(recipe?.supportsNegativePrompt!==false)d.negativePrompt=cleanupPrompt(d.negativePrompt,{newlineMode:w.cleanupNewlines});
            save();
          }}>${tr('cleanup')}</button>
          ${this.undo?html`<button @click=${()=>{Object.assign(d,this.undo);this.undo=undefined;save()}}>${tr('undoCleanup')}</button>`:nothing}
        </div>
      </details>
      <details data-section="output"><summary>${koEn('저장','Save')} <b>${o.format.toUpperCase()} · ${o.subfolder||koEn('자동 폴더','Automatic folder')}</b></summary>
        <div class="line">${select('output.format',tr('format'),['png','jpeg','webp'],o.format,v=>o.format=v)}
          ${o.format==='png'?numeric(o,'pngCompression',0,9,1,'output.'):numeric(o,'quality',1,100,1,'output.')}
          ${toggle(koEn('워크플로 포함','Embed workflow'),o.embedWorkflow,v=>o.embedWorkflow=v)}
          <label>${tr('saveFolder')}<input maxlength=${options?.output?.maxSubfolderLength||180} data-ci-field="output.subfolder" .value=${live(o.subfolder)} @input=${(e:Event)=>{o.subfolder=(e.target as HTMLInputElement).value;save()}}></label>
          <output data-ci-output-path>${imageOutputDestination('',o.subfolder,recipe?.defaultOutputSubfolder,tr('comfyOutput'))}</output>
          ${browse?html`<button @click=${browse}>${tr('browseFolder')}</button>`:nothing}
          <button @click=${()=>{o.subfolder='';save()}}>${tr('automaticFolder')}</button>
        </div>
      </details>
    </fieldset>`;
  }
}

export const settingsStyles=[...modelButtonStyles,css`
  .settings-pane label,.settings-pane small,.manual {color:var(--create-muted);font-weight:600;font-size:var(--font-size-11)}
  .parameters,.pair,.shapes,.line {display:flex;align-items:center;justify-content:space-evenly;gap:18px}
  .parameters {min-height:146px;flex-wrap:wrap;padding:10px}
  .parameters>div {display:grid;justify-items:center;gap:7px;min-width:150px}
  .parameters>div>strong,.parameters label.switch {font-size:var(--font-size-20);font-weight:700;color:var(--create-paper)}
  .parameters>.pair {display:flex;gap:12px;border-inline:1px solid var(--create-line);padding-inline:14px}
  .pair input {display:block;margin:auto}
  .parameters label {text-align:center}
  .parameters>.pair input {background:transparent;border:0;width:106px;font-weight:700;font-size:var(--font-size-create-sheet)}
  .manual {border-bottom:1px dashed var(--create-muted)}
  .shapes {gap:4px}
  .shapes button {width:56px;display:grid;justify-items:center;align-items:center;grid-template-rows:26px 18px;gap:1px;font-size:var(--font-size-11);color:var(--create-muted);padding:6px 0;border-radius:var(--radius-12);border:1px solid transparent}
  .shapes i {display:block;border:1px solid currentColor;border-radius:var(--radius-4);width:20px;height:20px}
  [data-value=portrait] i {width:15px;height:24px}
  [data-value=landscape] i {width:24px;height:15px}
  .shapes [aria-pressed=true] {color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);border-color:color-mix(in srgb,var(--color-accent) 52%,transparent)}
  .line {justify-content:flex-start;flex-wrap:wrap;min-height:36px;font-size:var(--font-size-create-compact)}
  .sample {justify-content:center;padding:7px 0 19px}
  .line select {max-width:260px;color:var(--create-paper);font-size:var(--font-size-13)}
  .sample select {border:0;appearance:none;background:transparent}
  option {background:var(--create-panel)}
  .hint {height:24.5px;font-size:var(--font-size-11);text-align:center;color:var(--create-muted)}
  @media(max-height:800px){
    .hint{display:none}
    .parameters{min-height:128px;padding:6px}
    .sample{padding:0 0 2px}
  }
  .models {min-height:100px;border-block:1px solid var(--create-line);padding:10px 22px}
  .models>small {display:block;overflow-wrap:anywhere;line-height:1.6;margin:4px 5px}
  .models>label {display:inline-grid;gap:5px;width:min(48%,380px);margin:5px}
  .loras {justify-content:flex-end;gap:12px}
  [data-find-lora] {border:1px solid var(--create-line);border-radius:var(--radius-pill);height:30px;width:32px}
  .lora button {max-width:220px;overflow:hidden;text-overflow:ellipsis}
  .finish {min-height:56px;padding:8px 22px}
  .line label.switch {font-size:var(--font-size-14);color:var(--create-paper)}
  details {border-top:1px solid var(--create-line);margin-inline:14px}
  summary {padding:11px 8px;cursor:pointer;list-style:none;font-size:var(--font-size-create-compact);color:var(--create-muted)}
  summary::after {content:'›';float:right}
  summary b {color:var(--create-paper)}
  [data-ci-output-path] {flex-basis:100%;color:var(--create-muted);overflow-wrap:anywhere}
  details textarea {width:100%;min-height:88px}
  details .line {padding-block:12px}
`];
