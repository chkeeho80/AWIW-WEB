import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k,t} from '../../../shared/i18n.js';
import {videoModelFields,videoModelChoices,selectVideoModelChoice} from '../../../shared/composer-video-models.js';
import {VIDEO_MODEL_FIELDS,videoFrameConstraints} from '../../../shared/composer-video-settings.js';
import {videoFrameLimits,videoFpsLimits,requestedVideoFrameCount,resolveVideoDuration,videoDurationOptions} from '../../../shared/composer-video-duration.js';
import {selectVideoDecodingProfile} from '../../../shared/composer-video-decoding.js';
import {samplingProfileLoras} from '../../../shared/composer-video-sampling.js';
import {basename,matchingVideoPreset,videoPresetFiles,H3_WAYS} from '../../../shared/video-presets.js';
import {insertPromptTriggers} from '../../../shared/composer-prompt-tools.js';
import {direction,outputSubfolder} from '../../data/creation-context.ts';
import {ModelPicker,type Making} from '../../parts/create/model-picker.ts';
import {LoraPicker} from '../../parts/create/lora-picker.ts';
import '../../../shared/locales/settings-deck.js';
import {engineDown} from '../../../shared/comfy-engine.js';
import type {ModelAnswer} from '../../parts/model-chooser/chooser.ts';
import {modelChip,stageText as st} from '../../parts/create/settings-deck.ts';
import {videoText as tr,type Draft} from '../../data/create-video.ts';
import type {Preset,VideoSession} from '../../data/create-video.ts';

const input=(e:Event)=>e.target as HTMLInputElement;
const options=(values:string[],value:string)=>[...new Set([value,...values])].map(x=>html`<option .value=${x} ?selected=${x===value}>${x||'—'}</option>`);
const modeName=(mode:string)=>mode==='image'?k('이미지로 영상 만들기','Image to video'):mode==='reference'?k('참조로 영상 만들기','Reference to video'):k('텍스트로 영상 만들기','Text to video');
const size=(d:Draft)=>d.width+' × '+d.height;
const loraSupport=(s:VideoSession)=>s.recipe?.loraSupport as {available?:boolean;phases?:string[];clip?:boolean}|undefined;
export class VideoSettings {
  picker:LoraPicker;
  private models:ModelPicker;
  manual=false;
  private update:()=>void;
  private editor?:Preset&{env:string;error:string;saving:boolean;files:string[]};
  private timer?:number;
  private hdd:string[]=[];
  private diskKey='';
  constructor(update:()=>void){this.update=update;this.picker=new LoraPicker(update);this.models=new ModelPicker(update)}
  clear(){clearTimeout(this.timer);this.diskKey='';this.hdd=[];this.editor=undefined;this.picker.reset()}
  private async folder(s:VideoSession){
    const {draft,execution,outputRoot}=s;
    if(!outputRoot)return;
    const path=await s.ctx.chooseFolder?.(outputRoot);
    if(!path||s.signal.aborted||draft!==s.draft||execution!==s.execution||outputRoot!==s.outputRoot)return;
    const folder=outputSubfolder('video',outputRoot,path);
    if(folder===null)throw Error(tr('chooseOutputSubfolder'));
    draft.output.folder=folder;s.changed();
  }
  private inspect(s:VideoSession){
    if(!s.online)return;
    const key=JSON.stringify([s.execution,s.draft.models,s.draft.loras.map(l=>l.name)]);
    if(this.diskKey===key)return;
    this.diskKey=key;clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>void s.disks().then(rows=>{if(key===this.diskKey){this.hdd=rows||[];this.update()}}).catch(s.fail),350);
  }
  /** The model by name; nothing is being checked while ComfyUI is off. */
  modelName(s:VideoSession){return this.models.title(this.making(s))}
  private plainName(s:VideoSession){
    return s.recipe?.name||(engineDown(s.execution)?s.draft.recipeId||st('noModel'):st('filmChecking'));
  }
  // Not known until the model list has been read.
  ready(s:VideoSession){return s.asked?!!s.recipe&&videoModelChoices(s.recipe,s.draft).current.ready:undefined}
  private making(s:VideoSession):Making{
    const d=s.draft,same=(file?:string)=>basename(file)===basename(d.models.primary);
    return {kind:'video',environmentId:s.execution,signal:s.signal,fetcher:s.ctx.fetcher,title:k('새 영상','New video'),ratio:d.width/d.height,name:this.plainName(s),values:{steps:d.steps},
      now:list=>{
        const preset=matchingVideoPreset(s.presets,d),way=(row:{recipes?:string[]})=>row.recipes?.includes(d.recipeId);
        return list.mine.find(row=>row.preset===preset?.id)||list.items.find(row=>way(row)&&same(row.file))||list.items.find(row=>way(row)&&row.standard)||null;
      },
      loras:loraSupport(s)?.available?{source:s.loraSource,files:s.loras,rows:d.loras}:undefined,
      use:answer=>void this.choose(s,answer).catch(s.fail)};
  }
  /** Goes on in the way in use when the model can; its file, a set number of steps and added LoRAs are then put in. */
  private async choose(s:VideoSession,{choice,values,loras}:ModelAnswer){
    if(choice.preset&&!s.presets.some(p=>p.id===choice.preset))await s.readPresets();
    const preset=s.presets.find(p=>p.id===choice.preset),way=choice.recipes?.includes(s.draft.recipeId)?s.draft.recipeId:choice.recipes?.[0];
    if(!way||!await s.changeModel(way,preset))return;
    const d=s.draft;
    if(!preset&&s.recipe?.models?.primary?.includes(choice.file))d.models.primary=choice.file;
    if(values.steps&&!choice.fixedSteps)d.steps=values.steps;
    for(const name of loras)if(d.loras.length<16&&!d.loras.some(l=>l.name===name))d.loras.push({name,strengthModel:1,strengthClip:loraSupport(s)?.clip===false?0:1,phase:'both'});
    s.changed();
  }
  chips(s:VideoSession){
    const d=s.draft;
    return [{section:'models',body:modelChip(this.modelName(s),this.ready(s),s.execution)},{section:'models',body:modeName(d.mode)},
      {section:'size',body:size(d)},{section:'size',body:(d.frames/d.fps).toFixed(2)+' s · '+d.fps+' fps'},{section:'output',body:d.output.format.toUpperCase()}];
  }
  private modelFiles(s:VideoSession){
    const d=s.draft,r=s.recipe,need=r?videoModelFields(r,d):[],choices=videoModelChoices(r,d);
    const field=(key:string,label:string,values:string[],value:string,set:(v:string)=>void)=>html`<label>${label}
      <select data-field=${key} @change=${(e:Event)=>{set(input(e).value);s.changed()}}>${options(values,value)}</select></label>`;
    return html`<details data-files><summary>${k('모델 파일 · 고급','Model files · Advanced')}</summary>
      <button ?disabled=${!choices.choices[0].ready} @click=${()=>{const models=selectVideoModelChoice(r,d,'catalog-default');if(models){s.ctx.workControls?.invalidate();d.models=models;s.changed()}}}>${k('기본 파일 적용','Default files')}</button>
      ${[...VIDEO_MODEL_FIELDS,['audioVae','audioVaes','audioVaeName']].filter(([key])=>need.includes(key)).map(([key,list,label])=>
        field(key,tr(label),r?.models?.[list]||[],d.models[key]||'',v=>{s.ctx.workControls?.invalidate();d.models[key]=v}))}
      ${r?.decodingProfiles?field('decoder',k('디코더','Decoder'),r.decodingProfiles.map(p=>p.id),d.decodingProfileId,id=>Object.assign(d,selectVideoDecodingProfile(r,d,id))):nothing}
      ${r?.samplingProfiles?field('sampling',k('샘플링 방식','Sampling'),r.samplingProfiles.map(p=>p.id),d.samplingProfileId||'base',id=>{
        const profile=r.samplingProfiles?.find(p=>p.id===id);
        if(!profile||profile.available===false)return;
        try{d.loras=samplingProfileLoras(r,d.loras,id);d.samplingProfileId=id;if(profile.steps)d.steps=profile.steps}catch(e){s.fail(e)}
      }):nothing}
      ${r?.family==='h3'?html`<label>${k('샘플러','Sampler')}<input .value=${String(d.sampler||'')} @change=${(e:Event)=>{d.sampler=input(e).value;s.changed()}}></label>
        `:nothing}
      ${H3_WAYS.some(id=>s.recipes.some(v=>v.id===id))?html`
        <button data-new-preset @click=${()=>this.edit(s)}>${tr('presetEditorNew')}</button>
        ${s.presets.map(p=>html`<div>${p.name} <button @click=${()=>this.edit(s,p)}>${tr('presetEditorEdit')}</button>
          <button @click=${()=>{if(confirm(k('이 구성을 삭제할까요?','Delete preset?')))void s.preset(p.id).catch(s.fail)}}>${k('삭제','Delete')}</button></div>`)}`:nothing}
    </details>`;
  }
  private edit(s:VideoSession,p?:Preset){
    const d=s.draft,files=videoPresetFiles({recipes:s.recipes});
    this.editor={id:p?.id||'',env:s.execution,error:'',saving:false,files,loras:structuredClone(p?.loras||[]),
      name:p?.name||'',primary:p?.primary||(files.includes(d.models.primary)?d.models.primary:files[0]),
      steps:p?p.steps:8,sampler:p?.sampler||'',recipes:p?.recipes||(H3_WAYS.includes(d.recipeId)?[d.recipeId]:H3_WAYS)};
    this.update();
  }
  presetDialog(s:VideoSession){
    const p=this.editor;
    if(!p)return nothing;
    const submit=async(e:SubmitEvent)=>{
      e.preventDefault();
      const form=e.currentTarget as HTMLFormElement,fields=new FormData(form),name=String(fields.get('name')).trim();
      const recipes=fields.getAll('way'),primary=fields.get('primary'),steps=fields.get('steps'),sampler=fields.get('sampler');
      if(p.saving||!s.canEdit())return;
      p.error=p.env!==s.execution?tr('unavailable'):!name?tr('presetNameNeeded'):!recipes.length?tr('presetWayNeeded'):!primary?tr('presetFileNeeded'):'';
      if(p.error){this.update();return}
      p.saving=true;this.update();
      try{
        await s.preset(p.id,{name,recipes,primary,steps:steps?Number(steps):null,sampler,loras:p.loras});
        if(this.editor===p)form.closest('dialog')?.close();
      }catch(err){p.error=(err as Error).message}
      finally{p.saving=false;this.update()}
    };
    return html`<dialog data-media data-preset aria-labelledby="preset-title" @cancel=${(e:Event)=>{if(p.saving)e.preventDefault()}}
      @close=${()=>{if(this.editor===p){this.editor=undefined;this.update()}}}>
      <form @submit=${submit}><h3 id="preset-title">${tr(p.id?'presetEditorEdit':'presetEditorNew')}</h3>
        <fieldset ?disabled=${p.saving}>
          <label>${tr('presetNameLabel')} <input autofocus name="name" maxlength="60" required .value=${p.name}></label>
          <div>${H3_WAYS.map(id=>html`<label><input name="way" type="checkbox" value=${id} .checked=${p.recipes.includes(id)}>${tr(id==='fasth3-omni'?'presetWayReference':'presetWayStart')}</label>`)}</div>
          <label>${tr('presetFile')} <select required name="primary">${options(p.files,p.primary||'')}</select></label>
          <label>${tr('samplerName')} <select name="sampler">${options(['',...s.samplers],p.sampler)}</select></label>
          <label>${tr('presetStepsLabel')} <input name="steps" type="number" min="2" max="60" .value=${String(p.steps??'')}></label>
          <p>${tr('presetStepsHint')}</p>
          ${p.loras.map((l,i)=>html`<div class="lora-row">
            <select aria-label=${tr('presetLoraFile')} @change=${(e:Event)=>l.name=input(e).value}>${options(s.loras,l.name)}</select>
            <input aria-label=${tr('presetLoraWeight')} type="number" min="-10" max="10" step=".05" required .value=${String(l.strengthModel??1)}
              @input=${(e:Event)=>{if(input(e).validity.valid)l.strengthModel=input(e).valueAsNumber}}>
            <button type="button" aria-label=${tr('presetLoraRemove')} @click=${()=>{p.loras.splice(i,1);this.update()}}>×</button></div>`)}
          <button type="button" data-preset-add ?disabled=${p.loras.length>=15||!s.loras.length}
            @click=${()=>{p.loras.push({name:s.loras[0],strengthModel:1});this.update()}}>＋ ${tr('presetLoraAdd')}</button>
          <p role="status">${p.error}</p>
          <button type="button" @click=${(e:Event)=>input(e).closest('dialog')?.close()}>${tr('presetCancel')}</button>
          <button type="submit">${tr(p.saving?'presetSaving':p.id?'presetSaveChanges':'presetCreate')}</button>
        </fieldset>
      </form></dialog>`;
  }
  private loras(s:VideoSession){
    const d=s.draft,support=loraSupport(s);
    const env=s.execution;
    return html`<div>LoRA　${d.loras.length}
      ${support?.available?this.picker.view(s.loraSource,s.loras,d.loras,(name,model)=>{
        if(!s.canEdit()||s.draft!==d||s.execution!==env||d.loras.length>=16||d.loras.some(l=>l.name===name))return false;
        this.picker.remember(s.execution,name,model);d.loras.push({name,strengthModel:1,strengthClip:support.clip===false?0:1,phase:'both'});s.changed();return true;
      }):html`<button class="add-file" disabled aria-label=${k('LoRA 추가','Add LoRA')}>＋</button>`}</div>
      ${d.loras.map((l,i)=>html`<div class="lora-row"><button title=${l.name} @click=${()=>this.picker.lookup(s.loraSource,l.name)}>${this.picker.details(s.execution,l.name)?.displayName||l.name}</button>
        ${(['strengthModel','strengthClip'] as const).map(key=>key==='strengthClip'&&support?.clip===false?nothing:html`<label>${key==='strengthModel'?'Model':'CLIP'}
          <input type="number" min="-10" max="10" step="0.05" .value=${live(String(l[key]??1))} @input=${(e:Event)=>{if(input(e).validity.valid){l[key]=input(e).valueAsNumber;s.changed()}}}></label>`)}
        <select aria-label="Phase" @change=${(e:Event)=>{l.phase=input(e).value;s.changed()}}>${options(support?.phases||['both'],l.phase)}</select>
        <button @click=${()=>{d.loras.splice(i,1);s.changed()}}>×</button>
        ${this.picker.details(s.execution,l.name)?.triggerWords.map(word=>html`<button @click=${()=>{const prompt=insertPromptTriggers(d.prompt,[word]);if(prompt.length<=16000){d.prompt=prompt;s.changed()}}}>${word}</button>`)}
      </div>`)}`;
  }
  private rotate(s:VideoSession,value:string,event?:Event){
    const d=s.draft;
    if(d.width===d.height||direction(d)===value)return false;
    [d.width,d.height]=[d.height,d.width];
    if(event)s.ctx.workControls?.select(event,'shape',direction(d));
    s.changed();return true;
  }
  private sound(s:VideoSession,value:boolean,event?:Event){
    const d=s.draft;
    d.generateAudio=value;
    if(value&&!d.models.audioVae)d.models.audioVae=s.recipe?.defaults?.models?.audioVae||'';
    if(event)s.ctx.workControls?.select(event,'generateAudio',value);
    s.changed();return true;
  }
  private setTime(s:VideoSession,seconds:number,rate=s.draft.fps){
    const d=s.draft;
    d.frames=requestedVideoFrameCount(seconds,rate,videoFrameConstraints(s.recipe,d))??d.frames;
    d.fps=rate;
  }
  prepareSetting(s:VideoSession,field:string,value:unknown){
    const d=s.draft,r=s.recipe;
    if(!s.canEdit()||!r)return;
    if(field==='shape'&&(value==='portrait'||value==='landscape')&&d.width!==d.height&&direction(d)!==value){
      const fits=(n:number,b?:{min?:number;max?:number;step?:number})=>n>=(b?.min??1)&&n<=(b?.max??Infinity)&&(n-(b?.min??0))%(b?.step||1)===0;
      if(fits(d.height,r.limits?.width)&&fits(d.width,r.limits?.height))return ()=>this.rotate(s,value);
    }
    if(field==='seconds'&&typeof value==='number'){
      const next=resolveVideoDuration(r,value,d.fps,{generateAudio:d.generateAudio});
      if(next.valid&&next.frames!==d.frames)return ()=>{this.setTime(s,value);s.changed();return d.frames===next.frames};
    }
    if(field==='generateAudio'&&typeof value==='boolean'&&value!==d.generateAudio){
      if(value&&(!r.audioSupport?.available||!(r.models?.audioVaes||[]).includes(d.models?.audioVae||r.defaults?.models?.audioVae||'')))return;
      return ()=>this.sound(s,value);
    }
    if(field==='prompt'&&typeof value==='string'&&value.length<=16000)return ()=>{d.prompt=value;s.changed();return true};
  }
  view(s:VideoSession,ideas? :()=>void){
    this.inspect(s);
    const d=s.draft,r=s.recipe,fps=videoFpsLimits(r,d),frames=videoFrameLimits(r,d),duration=videoDurationOptions(r,d);
    const sd=(key:string)=>t('settingsDeck.'+key);
    const fixedRate=fps?.min!==undefined&&fps.min===fps.max;
    const number=(key:string,n:number,save:(n:number)=>void,bounds?:{min?:number;max?:number;step?:number}|null)=>html`<input aria-label=${key} data-cv-field=${key} data-field=${key}
      data-work-editing=${key==='duration'||key==='frames'||key==='fps'?'seconds':key==='width'||key==='height'?'shape':nothing}
      type="number" required ?readonly=${key==='fps'&&fixedRate} min=${bounds?.min??0} max=${bounds?.max??Number.MAX_SAFE_INTEGER} step=${bounds?.step||1} .value=${live(String(n))}
      @change=${(e:Event)=>{
        const el=input(e);
        if(!el.checkValidity()){el.reportValidity();return}
        save(el.valueAsNumber);
        if(key==='width'||key==='height')s.ctx.workControls?.select(e,'shape',direction(d));
        if(key==='duration')s.ctx.workControls?.select(e,'seconds',el.valueAsNumber);
        if(key==='frames'||key==='fps')s.ctx.workControls?.invalidate();
        s.changed();
      }}>`;
    const modelChoice=html`<div class="model-file">
        <div>${k('영상 모델','Video model')} ${s.asked&&(!r||!videoModelChoices(r,d).current.ready)?html`<span>${tr('chooseModelFiles')}</span>`:nothing}
          ${s.approvalNeeded()?nothing:html`<button title=${k('모델 파일 · 고급','Model files · Advanced')} ?disabled=${!r} @click=${(e:Event)=>{
            const files=input(e).closest('fieldset')?.querySelector<HTMLDetailsElement>('[data-files]');
            if(files){files.open=!files.open;if(files.open)files.querySelector('summary')?.focus()}
          }}><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none"><path d="M1 3h8m3 0h3M1 8h3m3 0h8M1 13h7m3 0h4M9 1v4M6 6v4m3 1v4"/></svg></button>`}
        </div>
        ${this.models.view(this.making(s),!s.recipes.length)}</div>`;
    if(s.approvalNeeded())return html`<fieldset ?disabled=${s.locked}>${modelChoice}</fieldset>`;
    return html`<fieldset ?disabled=${s.locked}>
      <div class="parameters" data-section="size">
        <div>${k('모양','Shape')}<section>${[true,false].map(wide=>html`<button data-cv-action="shape" data-value=${wide?'landscape':'portrait'} aria-pressed=${(d.width>=d.height)===wide} @click=${(e:Event)=>this.rotate(s,wide?'landscape':'portrait',e)}><i class=${wide?'wide':'tall'}></i>${wide?k('가로','Wide'):k('세로','Tall')}</button>`)}</section></div>
        <div>${k('크기','Size')}${this.manual?html`<span>${number('width',d.width,n=>d.width=n,r?.limits?.width)} × ${number('height',d.height,n=>d.height=n,r?.limits?.height)}</span>`:html`<strong>${size(d)}</strong>`}
          <button @click=${()=>{this.manual=!this.manual;this.update()}}>${k('크기 직접','Custom size')}</button></div>
        <div>${k('길이','Length')}<b>${number('duration',+(d.frames/d.fps).toFixed(2),n=>this.setTime(s,n),{min:.01,step:.01})} ${k('초','s')}</b></div>
        <div>${k('초당 프레임','FPS')}<b>${number('fps',d.fps,n=>this.setTime(s,d.frames/d.fps,n),fps)}</b>${fixedRate?html`<small>${sd('fixedFpsShort')}</small>`:nothing}</div>
        ${r?.audioSupport?.available||d.generateAudio?html`<div>
          <label class="sound-mode">${sd('audio')}
            <input type="checkbox" role="switch" data-cv-field="generateAudio" .checked=${d.generateAudio} @input=${(e:Event)=>this.sound(s,input(e).checked,e)}>
            ${sd(d.generateAudio?'on':'off')}
          </label></div>`:nothing}
      </div>
      <div class="model-row" data-section="models">
        ${modelChoice}
        <select class="video-mode" ?disabled=${!r?.modes||r.modes.length<2} aria-label=${k('입력 방식','Input mode')} @change=${(e:Event)=>void s.changeModel(d.recipeId,undefined,input(e).value).catch(s.fail)}>
          ${(r?.modes||[d.mode]).map(m=>html`<option value=${m} ?selected=${m===d.mode}>${modeName(m)}</option>`)}
        </select>
        ${this.loras(s)}
      </div>
      ${r?html`${this.modelFiles(s)}
        <button ?disabled=${!ideas} @click=${ideas}>${k('영상 아이디어 · AI','Video ideas · AI')}</button>
        ${this.hdd.length?html`<p>HDD · ${this.hdd.join(', ')}</p>`:nothing}
        <details><summary>${k('프레임 · 생성 설정','Frames · Generation')} · ${d.frames}</summary>
          <label>Frames ${number('frames',d.frames,n=>d.frames=n,frames)}</label>
          ${duration.valid?html`<small>${duration.minFrames} – ${duration.maxFrames}</small>`:nothing}
          <label>Steps ${number('steps',d.steps,n=>d.steps=n,r.limits?.steps)}</label>
          <label>CFG ${number('cfg',d.cfg,n=>d.cfg=n,{step:.01})}</label>
          <label>Seed ${number('seed',d.seed,n=>{d.seed=n;s.work.random=false})}</label>
          <label><input type="checkbox" .checked=${s.work.random} @change=${(e:Event)=>{s.work.random=input(e).checked;s.changed()}}>${st('randomSeed')}</label>
          <label>${k('메모리','Memory')}<select @change=${(e:Event)=>{d.memoryMode=input(e).value;s.changed()}}>${options(['balanced','conservative'],d.memoryMode)}</select></label>
          <button @click=${()=>void s.release().catch(s.fail)}>${k('메모리 반환','Release memory')}</button>
          ${r.supportsNegativePrompt===false?nothing:html`<textarea aria-label="Negative" placeholder="Negative" maxlength="16000" .value=${live(d.negativePrompt)} @input=${(e:Event)=>{d.negativePrompt=input(e).value;s.changed()}}></textarea>`}
        </details>`:nothing}
      <details data-section="output"><summary class="output-label">${k('저장','Save')} <b>${d.output.format.toUpperCase()} · ${d.output.folder||k('자동 폴더','Automatic folder')}</b></summary>
        <select aria-label="Format" @change=${(e:Event)=>{d.output.format=input(e).value;s.changed()}}>${options(['mp4','webm','avi','webp'],d.output.format)}</select>
        <input aria-label="Folder" maxlength="180" .value=${live(d.output.folder)} @input=${(e:Event)=>{d.output.folder=input(e).value;s.changed()}}>
        ${s.ctx.chooseFolder?html`<button @click=${()=>this.folder(s).catch(s.fail)}>…</button>`:nothing}
        <label><input type="checkbox" .checked=${d.output.embedWorkflow} @change=${(e:Event)=>{d.output.embedWorkflow=input(e).checked;s.changed()}}>Workflow</label>
      </details>
    </fieldset>`;
  }
}
