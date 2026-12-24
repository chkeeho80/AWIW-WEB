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
import {slider,sliderStyles} from '../../parts/create/slider.ts';
import {choices as words,choicesStyles} from '../../parts/choices.ts';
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
    const numeric=<T extends object>(owner:T,key:NumberKey<T>,min:number,max:number,step=1,prefix='',use:{from?:number;to?:number;note?:string}={})=>{
      const field=String(key),shaped=field==='width'||field==='height';
      return slider({...use,min,max,step,value:owner[key] as number,field:prefix+field,editing:shaped?'shape':undefined,
        label:tr(({pngCompression:'compression',tileSize:'upscaleTileSize',tileOverlap:'upscaleTileOverlap'} as Record<string,string>)[field]||field),
        change:(value,e)=>{Object.assign(owner,{[key]:value});if(shaped)this.controls().select(e,'shape',direction(d));save()}});
    };
    const select=(key:string,label:string,choices:string[],value:string,update:(val:string)=>void,read=modelStem)=>html`<label>${label}
      <select aria-label=${label} data-ci-field=${key} @change=${(e:Event)=>{update((e.target as HTMLSelectElement).value);save()}}>
        ${!choices.includes(value)?html`<option selected disabled>${value?read(value)+' · '+tr('missing'):tr('chooseModelFile')}</option>`:nothing}
        ${choices.map(name=>html`<option .selected=${name===value} .value=${name}>${read(name)}</option>`)}
      </select></label>`;
    const toggle=(label:string,value:boolean,set:(v:boolean)=>void)=>html`<label class="switch soft">
      <input type="checkbox" role="switch" .checked=${live(value)} @change=${(e:Event)=>{set((e.target as HTMLInputElement).checked);save()}}>${label}</label>`;
    const shape=direction(d);
    const fields:{type?:string;key:ModelKey;label?:string;choices?:string[];optional?:boolean}[]=imageModelFields(recipe,tr).filter((field:{key:ModelKey})=>field.key!=='modelName');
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
          <button class="word" @click=${()=>{this.manual=!this.manual;this.refresh()}}>${this.manual?tr('settingsDone'):koEn('직접 정하기','Custom size')}</button>
        </div>
        <div class="pair" data-section="sampling">${numeric(g,'steps',1,1000,1,'generation.',{to:60})}${numeric(g,'cfg',0,100,.1,'generation.',{to:15})}</div>
        <div data-section="seed"><small>${tr('seed')}</small>
          ${toggle(koEn('매번 새로','Random'),w.random,v=>w.random=v)}
          ${w.random?nothing:html`<input type="number" class="seed" aria-label=${tr('seed')} data-ci-field="generation.seed" required min="0" max=${2**50} step="1" .value=${live(String(g.seed))}
            @input=${(e:Event)=>{const input=e.target as HTMLInputElement;if(input.validity.valid){g.seed=input.valueAsNumber;save()}}}>`}
        </div>
      </section>
      <div class="line sample">${select('generation.sampler',tr('sampler'),options?.samplers||[],g.sampler,v=>g.sampler=v)}
        ${select('generation.scheduler',tr('scheduler'),options?.schedulers||[],g.scheduler,v=>g.scheduler=v)}</div>
      <section class="models" data-section="model">
        <div class="line"><small>${koEn('모델','Model')}</small>
          ${this.models.view(this.making(s,save))}
          <button class="renew" title=${tr('refresh')} aria-label=${tr('refresh')} ?disabled=${s.loading} @click=${()=>s.refresh()}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 6.5A7 7 0 1 0 17 10M16.5 3v4h-4"/></svg></button>
          <label><input type="checkbox" data-rm-suggest .checked=${live(suggestions.enabled)}
            @change=${(e:Event)=>{try{suggestions.set((e.target as HTMLInputElement).checked)}catch{s.error=tr('storageError')}}}>
            ${koEn('레미니크 조합 자동 제안','Suggest pairs with Reminique')}</label>
          ${d.recipeId&&!s.ready?html`<span role="alert">${tr('invalidStored')}</span>`:nothing}
        </div>
        ${recipe?.setupRequired?html`<p>${tr('manualModelSetup')}</p>`:nothing}
        ${recipe?.components?.length?html`<details class="files" ?open=${recipe.setupRequired||recipe.components.some(item=>!item.name)}>
          <summary><small>${koEn('파일','Files')}</small><span>${recipe.components.map(item=>item.name?modelStem(item.name):item.label+' · '+item.status).join('  ·  ')}</span></summary>
          ${fields.length?html`<div class="pick">${fields.map(field=>field.type==='embedded'?html`<small>${field.label||field.key} · ${tr('embedded')}</small>`:
            select(field.key,field.label||tr(field.key==='clipName1'?'textEncoder1':field.key==='clipName2'?'textEncoder2':'vae'),[...(field.optional?['']:[]),...field.choices||[]],d[field.key],v=>{this.controls().invalidate();d[field.key]=v}))}</div>
          <p>${tr('modelCompatibility')}</p>`:nothing}</details>`:nothing}
        <div data-section="lora" class="line loras"><small>LoRA</small>${d.loras.length?html`<b>${d.loras.length}</b>`:nothing}
          ${this.picker.view(s.loraSource,options?.loras||[],d.loras,add)}
        </div>
        ${d.loras.map((row,index)=>{
          const key=loraKey(env,row.name),asset=this.picker.details(env,row.name);
          const mixed=row.strengthModel!==row.strengthClip;
          const advanced=w.loraAdvancedByName?.[key]??(w.loraAdvanced!==false&&mixed);
          const required=recipe?.requiredLoras?.some(l=>normalized(l.name)===normalized(row.name));
          return html`<div class="line lora">
            ${asset?.previewUrl?html`<img src=${asset.previewUrl} alt="" width="48" height="48">`:nothing}
            <button title=${row.name} @click=${()=>this.picker.lookup(s.loraSource,row.name)}>${asset?.displayName||modelStem(row.name.split(/[\\/]/).at(-1)!)}</button>
            <small>${[asset?.version,asset?.base].filter(Boolean).join(' · ')}</small>
            ${required?html`<span>${tr('requiredLora',{name:row.name})} · ${row.strengthModel} / ${row.strengthClip}</span>`:html`
              ${advanced?html`${numeric(row,'strengthModel',-20,20,.05,'loras.'+index+'.',{from:-2,to:2})}
                ${numeric(row,'strengthClip',-20,20,.05,'loras.'+index+'.',{from:-2,to:2})}`:
                html`${slider({label:tr('loraWeight'),field:'loras.'+index+'.weight',value:row.strengthModel,min:-20,max:20,step:.05,from:-2,to:2,change:value=>{row.strengthModel=row.strengthClip=value;save()}})}
                  ${mixed?tr('loraMixedValues',{model:row.strengthModel,text:row.strengthClip}):nothing}`}
              <button class="word" aria-pressed=${advanced} @click=${()=>{
                w.loraAdvancedByName={...w.loraAdvancedByName,[key]:!advanced};save();
              }}>${koEn('개별 조절','Separate weights')}</button>
              <button class="away" aria-label=${koEn('제거','Remove')} @click=${()=>{d.loras.splice(index,1);save()}}>×</button>`}
            ${asset&&asset.triggerWords.length>1?html`<button @click=${()=>{d.prompt=insertPromptTriggers(d.prompt,asset.triggerWords);save()}}>${koEn('모두 넣기','Insert all')}</button>`:nothing}
            ${asset?.triggerWords.map(word=>html`<button @click=${()=>{d.prompt=insertPromptTriggers(d.prompt,[word]);save()}}>${word}</button>`)}
          </div>`;
        })}
      </section>
      <section data-section="finish"><div class="line"><small>${koEn('마무리','Finish')}</small>
        ${toggle(tr('aiUpscale'),d.includeUpscale,v=>d.includeUpscale=v)}
        ${d.includeUpscale?html`${select('upscale.target',tr('target'),['2k','4k'],d.upscale.target,v=>d.upscale.target=v,name=>name.toUpperCase())}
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
        </div><div class="line inset">${toggle(tr('optionalPolish'),d.includeRefiner,v=>d.includeRefiner=v)}
        ${d.includeRefiner?html`${numeric(d.refiner,'strength',0,2,.05,'refiner.')}<small>${tr('refineHelp')}</small>`:nothing}</div>
      </section>
      <details data-section="negative"><summary><small>${st('avoid')}</small><span>${d.negativePrompt.trim()||tr('negative')}</span></summary>
        ${recipe?.supportsNegativePrompt===false?html`<p class="inset">${tr('noNegative')}</p>`:html`<textarea aria-label=${tr('negative')} placeholder=${tr('negativePlaceholder')}
          maxlength="262144" data-ci-field="negativePrompt" .value=${live(d.negativePrompt)} @input=${(e:Event)=>{d.negativePrompt=(e.target as HTMLTextAreaElement).value;save()}}></textarea>`}
        <div class="line inset">${select('cleanup',tr('cleanupNewlines'),['keep','comma','space'],w.cleanupNewlines||'keep',v=>w.cleanupNewlines=v,name=>tr('newlines_'+name))}
          <button class="word" title=${tr('cleanupHelp')} @click=${()=>{
            this.undo={prompt:d.prompt,negativePrompt:d.negativePrompt};
            d.prompt=cleanupPrompt(d.prompt,{newlineMode:w.cleanupNewlines});
            if(recipe?.supportsNegativePrompt!==false)d.negativePrompt=cleanupPrompt(d.negativePrompt,{newlineMode:w.cleanupNewlines});
            save();
          }}>${tr('cleanup')}</button>
          ${this.undo?html`<button class="quiet" @click=${()=>{Object.assign(d,this.undo);this.undo=undefined;save()}}>${tr('undoCleanup')}</button>`:nothing}
        </div>
      </details>
      <details data-section="output"><summary><small>${koEn('저장','Save')}</small><span>${o.format.toUpperCase()} · ${o.subfolder||koEn('자동 폴더','Automatic folder')}</span></summary>
        <div class="line"><small>${tr('format')}</small>
          ${words({label:tr('format'),value:o.format,options:['png','jpeg','webp'].map(id=>({id,label:id.toUpperCase()})),onPick:v=>{o.format=v;save()}})}
          ${o.format==='png'?numeric(o,'pngCompression',0,9,1,'output.',{note:koEn('화질은 그대로, 높을수록 파일이 작고 저장이 느려요','Same picture: higher is smaller and slower to save')}):
            numeric(o,'quality',1,100,1,'output.',{note:koEn('높을수록 선명하고 파일이 커요','Higher is sharper and larger')})}
          ${toggle(koEn('워크플로 포함','Embed workflow'),o.embedWorkflow,v=>o.embedWorkflow=v)}</div>
        <div class="line"><small>${tr('saveFolder')}</small>
          <input class="folder" aria-label=${tr('saveFolder')} placeholder=${koEn('비워 두면 모델과 날짜로 나눠요','Empty: sorted by model and date')} maxlength=${options?.output?.maxSubfolderLength||180} data-ci-field="output.subfolder" .value=${live(o.subfolder)} @input=${(e:Event)=>{o.subfolder=(e.target as HTMLInputElement).value;save()}}>
          ${browse?html`<button class="word" @click=${browse}>${tr('browseFolder')}</button>`:nothing}
          ${o.subfolder?html`<button class="quiet" @click=${()=>{o.subfolder='';save()}}>${tr('automatic')}</button>`:nothing}
          <output data-ci-output-path>${imageOutputDestination('',o.subfolder,recipe?.defaultOutputSubfolder,tr('comfyOutput'))}</output></div>
      </details>
    </fieldset>`;
  }
}

// Every row begins with its name in one column, so the eye runs down the names.
export const settingsStyles=[...modelButtonStyles,choicesStyles,sliderStyles,css`
  .settings-pane fieldset {--name:84px;padding:0 8px 8px}
  .settings-pane label,.settings-pane small {color:var(--create-muted);font-weight:600;font-size:var(--font-size-12)}
  .settings-pane .word {color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters,.pair,.shapes,.line {display:flex;align-items:center}
  .parameters {justify-content:space-between;align-items:start;flex-wrap:wrap;gap:22px 28px;padding:4px 0 20px}
  .parameters>div {display:grid;justify-items:start;gap:5px;min-width:120px}
  .parameters>div>strong,.parameters label.switch {font-size:var(--font-size-20);font-weight:700;color:var(--create-paper)}
  .parameters .pair {display:flex;align-items:start;gap:26px}
  .settings-pane :is(select,.folder,.seed) {height:36px;padding-block:0;padding-left:12px;border:0;border-radius:var(--radius-8);background-color:var(--create-line);color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters .seed {width:170px;text-align:left}
  .parameters small {display:flex;align-items:center;height:26px}
  .parameters .slider {width:118px}
  .parameters .slider label {align-items:center}
  .shapes {gap:4px;margin-left:-6px}
  .shapes button {width:56px;display:grid;justify-items:center;align-items:center;grid-template-rows:26px 18px;gap:1px;font-size:var(--font-size-11);color:var(--create-muted);padding:6px 0;border-radius:var(--radius-12);border:1px solid transparent}
  .shapes i {display:block;border:1px solid currentColor;border-radius:var(--radius-4);width:20px;height:20px}
  [data-value=portrait] i {width:15px;height:24px}
  [data-value=landscape] i {width:24px;height:15px}
  .shapes [aria-pressed=true] {color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);border-color:color-mix(in srgb,var(--color-accent) 52%,transparent)}
  .line {flex-wrap:wrap;gap:12px 22px;padding:13px 0;font-size:var(--font-size-13)}
  .line>small:first-child,summary>small {flex:none;width:var(--name)}
  .line label:not(.switch) {display:flex;align-items:center;gap:10px}
  .line label.switch {font-size:var(--font-size-14);color:var(--create-paper)}
  .line select {max-width:260px}
  option {background:var(--create-panel)}
  .settings-pane fieldset>:is(section,details):not(.parameters) {border-top:1px solid var(--create-line)}
  .sample {padding:0 0 18px}
  .sample label:first-child {display:grid;grid-template-columns:var(--name) auto;gap:22px}
  .renew {display:grid;place-items:center;width:32px;height:32px;margin-left:-12px;border-radius:var(--radius-pill);color:var(--create-muted)}
  .renew:hover:enabled {color:var(--create-paper);background:var(--create-line)}
  .renew svg {width:16px}
  .models .line {padding-bottom:7px}
  .models p {margin:0 0 10px var(--name);padding-left:22px;font-size:var(--font-size-12);color:var(--create-muted)}
  .pick {display:flex;flex-wrap:wrap;gap:12px 22px;padding:6px 0 12px calc(var(--name) + 22px)}
  .pick label {display:grid;gap:7px;width:min(46%,340px)}
  [data-find-lora] {border-radius:var(--radius-pill);background:var(--create-line);height:32px;width:32px}
  [data-find-lora]:hover {background:color-mix(in srgb,var(--create-paper) 16%,transparent)}
  :is(.lora,.inset) {padding-left:calc(var(--name) + 22px)}
  p.inset {margin:4px 0;color:var(--create-muted);font-size:var(--font-size-13)}
  .line:has(+.inset) {padding-bottom:0}
  .lora>button {max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lora>button[title] {width:180px;text-align:left}
  .line.lora .slider {width:150px}
  .lora .away {width:28px;height:28px;font-size:var(--font-size-16);color:var(--create-muted)}
  .lora .away:hover {color:var(--create-paper)}
  [data-section] {scroll-margin-top:44px}
  .lora img {border-radius:var(--radius-8);object-fit:cover}
  summary {display:flex;align-items:center;gap:22px;min-height:46px;cursor:pointer;list-style:none;font-size:var(--font-size-13);color:var(--create-paper)}
  .files summary {min-height:34px;color:var(--create-muted)}
  summary span {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  summary:hover {color:var(--create-paper)}
  summary::after {content:'›';color:var(--create-muted);font-size:var(--font-size-16);transition:rotate var(--duration-fast)}
  details[open]>summary::after {rotate:90deg}
  .folder {flex:1;min-width:200px;max-width:420px}
  [data-ci-output-path] {flex-basis:100%;margin:-4px 0 0 calc(var(--name) + 22px);font-size:var(--font-size-12);color:var(--create-muted);overflow-wrap:anywhere}
  details textarea {display:block;width:calc(100% - var(--name) - 22px);min-height:88px;margin-left:calc(var(--name) + 22px)}
  .line .slider {width:240px}
`];
