import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {videoModelFields,videoModelChoices,selectVideoModelChoice} from '../../../shared/composer-video-models.js';
import {VIDEO_MODEL_FIELDS,videoFrameConstraints} from '../../../shared/composer-video-settings.js';
import {videoFrameLimits,videoFpsLimits,requestedVideoFrameCount,resolveVideoDuration,videoDurationOptions} from '../../../shared/composer-video-duration.js';
import {selectVideoDecodingProfile} from '../../../shared/composer-video-decoding.js';
import {samplingProfileLoras} from '../../../shared/composer-video-sampling.js';
import {basename,matchingVideoPreset,videoPresetFiles,H3_WAYS} from '../../../shared/video-presets.js';
import {insertPromptTriggers} from '../../../shared/composer-prompt-tools.js';
import {direction,outputSubfolder} from '../../data/creation-context.ts';
import {choices} from '../../parts/choices.ts';
import {slider} from '../../parts/create/slider.ts';
import {ModelPicker,type Making} from '../../parts/create/model-picker.ts';
import {LoraPicker} from '../../parts/create/lora-picker.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {modelStem} from '../../../shared/composer-lora-assets.js';
import type {ModelAnswer} from '../../parts/model-chooser/chooser.ts';
import {modelChip,stageText as st,type LineChip} from '../../parts/create/settings-deck.ts';
import {videoText as tr} from '../../data/create-video.ts';
import type {Preset,VideoSession} from '../../data/create-video.ts';

const input=(e:Event)=>e.target as HTMLInputElement;
const options=(values:string[],value:string)=>[...new Set([value,...values])].map(x=>html`<option .value=${x} ?selected=${x===value}>${x||'—'}</option>`);
const loraSupport=(s:VideoSession)=>s.recipe?.loraSupport as {available?:boolean;phases?:string[];clip?:boolean}|undefined;
export class VideoSettings {
  picker:LoraPicker;
  private models:ModelPicker;
  private manual=false;
  private update:()=>void;
  private editor?:Preset&{env:string;error:string;saving:boolean;files:string[]};
  private timer?:number;
  private hdd:string[]=[];
  private diskKey='';
  constructor(update:()=>void){this.update=update;this.picker=new LoraPicker(update);this.models=new ModelPicker(update)}
  clear(){clearTimeout(this.timer);this.diskKey='';this.hdd=[];this.editor=undefined;this.manual=false;this.apart.clear();this.picker.reset()}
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
  /** The quiet line under the composer. The wheel turns the shape and the seed where they stand. */
  chips(s:VideoSession):LineChip[]{
    const d=s.draft,turn=(change:(e:Event)=>void)=>(_:number,e:Event)=>{if(s.canEdit())change(e)},wide=d.width>=d.height;
    return [{section:'models',body:modelChip(this.modelName(s),this.ready(s),s.execution)},
      {section:'size',body:(d.width===d.height?k('정사각 ','Square '):wide?k('가로 ','Wide '):k('세로 ','Tall '))+d.width+' × '+d.height,wheel:turn(e=>this.rotate(s,wide?'portrait':'landscape',e))},
      {section:'lora',body:d.loras.length?html`LoRA <strong>${d.loras.length}</strong>`:k('LoRA 없음','No LoRA')},
      {section:'size',body:s.work.random?st('randomSeed'):st('seed',{seed:d.seed}),wheel:turn(()=>{s.work.random=!s.work.random;s.changed()})}];
  }
  private files(s:VideoSession){
    const d=s.draft,r=s.recipe!,need=videoModelFields(r,d),found=videoModelChoices(r,d);
    const field=(key:string,label:string,values:string[],value:string,set:(v:string)=>void)=>html`<label>${label}
      <select data-field=${key} @change=${(e:Event)=>{set(input(e).value);s.changed()}}>${options(values,value)}</select></label>`;
    const fields=[...VIDEO_MODEL_FIELDS,['audioVae','audioVaes','audioVaeName']].filter(([key])=>need.includes(key));
    return html`<details class="files" data-files><summary><small>${k('파일','Files')}</small><span>${fields.map(([key,,label])=>d.models[key]?modelStem(basename(d.models[key])):tr(label)+' · '+tr('missing')).join('  ·  ')}</span></summary>
      <div class="pick">${fields.map(([key,list,label])=>field(key,tr(label),r.models?.[list]||[],d.models[key]||'',v=>{s.ctx.workControls?.invalidate();d.models[key]=v}))}
        ${r.decodingProfiles?field('decoder',k('디코더','Decoder'),r.decodingProfiles.map(p=>p.id),d.decodingProfileId,id=>Object.assign(d,selectVideoDecodingProfile(r,d,id))):nothing}
        ${r.samplingProfiles?field('sampling',k('샘플링 방식','Sampling'),r.samplingProfiles.map(p=>p.id),d.samplingProfileId||'base',id=>{
          const profile=r.samplingProfiles?.find(p=>p.id===id);
          if(!profile||profile.available===false)return;
          try{d.loras=samplingProfileLoras(r,d.loras,id);d.samplingProfileId=id;if(profile.steps)d.steps=profile.steps}catch(e){s.fail(e)}
        }):nothing}
        ${r.family==='h3'?field('sampler',k('샘플러','Sampler'),['',...s.samplers],String(d.sampler||''),v=>d.sampler=v):nothing}</div>
      <div class="line inset"><button class="word" ?disabled=${!found.choices[0].ready} @click=${()=>{const models=selectVideoModelChoice(r,d,'catalog-default');if(models){s.ctx.workControls?.invalidate();d.models=models;s.changed()}}}>${k('기본 파일로 되돌리기','Back to the default files')}</button>
        ${H3_WAYS.some(id=>s.recipes.some(v=>v.id===id))?html`<button class="word" data-new-preset @click=${()=>this.edit(s)}>${k('내 구성으로 저장','Save as my setup')}</button>`:nothing}</div>
      ${s.presets.map(p=>html`<div class="line inset"><span>${p.name}</span><button class="word" @click=${()=>this.edit(s,p)}>${tr('presetEditorEdit')}</button>
        <button class="word" @click=${()=>{if(confirm(k('이 구성을 삭제할까요?','Delete preset?')))void s.preset(p.id).catch(s.fail)}}>${k('삭제','Delete')}</button></div>`)}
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
  /** LoRAs whose two strengths are set apart by hand, by name. */
  private apart=new Set<string>();
  private loras(s:VideoSession){
    const d=s.draft,support=loraSupport(s),env=s.execution;
    const weight=(label:string,value:number,change:(value:number)=>void)=>slider({label,value,min:-10,max:10,step:.05,from:-2,to:2,change:value=>{change(value);s.changed()}});
    return html`<div class="line loras" data-section="lora"><small>LoRA</small>${d.loras.length?html`<b>${d.loras.length}</b>`:nothing}
      ${support?.available?this.picker.view(s.loraSource,s.loras,d.loras,(name,model)=>{
        if(!s.canEdit()||s.draft!==d||s.execution!==env||d.loras.length>=16||d.loras.some(l=>l.name===name))return false;
        this.picker.remember(s.execution,name,model);d.loras.push({name,strengthModel:1,strengthClip:support.clip===false?0:1,phase:'both'});s.changed();return true;
      }):html`<span class="hint">${k('이 모델은 LoRA를 쓰지 않아요','This model takes no LoRA')}</span>`}</div>
      ${d.loras.map((l,i)=>{
        const model=l.strengthModel??1,clip=l.strengthClip??1,both=support?.clip!==false,mixed=both&&model!==clip,apart=both&&(mixed||this.apart.has(l.name)),asset=this.picker.details(env,l.name),phases=support?.phases||[];
        return html`<div class="line lora"><button title=${l.name} @click=${()=>this.picker.lookup(s.loraSource,l.name)}>${asset?.displayName||modelStem(basename(l.name))}</button>
          ${apart?html`${weight(k('모델','Model'),model,v=>l.strengthModel=v)}${weight('CLIP',clip,v=>l.strengthClip=v)}`:weight(k('세기','Strength'),model,v=>{l.strengthModel=v;if(both)l.strengthClip=v})}
          ${both?html`<button class="word" aria-pressed=${apart} @click=${()=>{if(apart){this.apart.delete(l.name);l.strengthClip=model;s.changed()}else{this.apart.add(l.name);this.update()}}}>${k('개별 조절','Separate')}</button>`:nothing}
          ${phases.length>1?html`<select aria-label=${k('쓰는 단계','Phase')} @change=${(e:Event)=>{l.phase=input(e).value;s.changed()}}>${options(phases,l.phase)}</select>`:nothing}
          <button class="away" aria-label=${k('빼기','Remove')} @click=${()=>{d.loras.splice(i,1);s.changed()}}>×</button>
          ${asset?.triggerWords.map(word=>html`<button @click=${()=>{const words=insertPromptTriggers(s.words,[word]);if(words.length<=16000)s.write(words)}}>${word}</button>`)}</div>`})}`;
  }
  private rotate(s:VideoSession,value:string,event?:Event){
    const d=s.draft;
    const from=d.width===d.height?s.recipe?.defaults||{}:d,{width=d.width,height=d.height}=from;
    if(d.width!==d.height&&direction(d)===value||width===height)return false;
    const [long,short]=width>height?[width,height]:[height,width];
    [d.width,d.height]=value==='portrait'?[short,long]:[long,short];
    if(event)s.ctx.workControls?.select(event,'shape',direction(d));
    s.changed();return true;
  }
  sound(s:VideoSession,value:boolean,event?:Event){
    const d=s.draft;
    d.generateAudio=value;
    if(value&&!d.models.audioVae)d.models.audioVae=s.recipe?.defaults?.models?.audioVae||'';
    if(event)s.ctx.workControls?.select(event,'generateAudio',value);
    s.changed();return true;
  }
  private setTime(s:VideoSession,seconds:number,rate=s.draft.fps){
    const d=s.draft;
    const next={...d,fps:rate},{minFrames,maxFrames}=videoDurationOptions(s.recipe,next);
    d.frames=Math.min(maxFrames??Infinity,Math.max(minFrames??1,requestedVideoFrameCount(seconds,rate,videoFrameConstraints(s.recipe,d))??d.frames));
    d.fps=rate;
  }
  /** What the length can be with this model, in half seconds. */
  seconds(s:VideoSession){
    const {minSeconds,maxSeconds,inputMaxSeconds}=videoDurationOptions(s.recipe,s.draft),now=s.draft.frames/s.draft.fps;
    return {min:Math.max(.5,Math.floor((minSeconds??now)*2)/2),max:Math.floor((inputMaxSeconds??maxSeconds??now)*2)/2};
  }
  length(s:VideoSession,seconds:number,event?:Event){
    if(!s.canEdit())return;
    this.setTime(s,seconds);
    if(event)s.ctx.workControls?.select(event,'seconds',seconds);
    s.changed();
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
    if(field==='prompt'&&typeof value==='string'&&value.length<=16000)return ()=>{s.write(value);return true};
  }
  /** What is fixed in this model, said once instead of a slider that does not move. */
  private about(s:VideoSession){
    const r=s.recipe;
    if(!r)return '';
    const fixed=(b?:{min?:number;max?:number}|null)=>b?.min!==undefined&&b.min===b.max?b.min:0,steps=fixed(r.limits?.steps),fps=fixed(videoFpsLimits(r,s.draft));
    return [r.modes?.includes('text')?'':r.modes?.includes('image')?k('그림에서 시작하는 모델이에요','Starts from a picture'):k('참고 그림을 받는 모델이에요','Takes references'),
      steps||fps?[steps?k(steps+'단계','fixed '+steps+' steps'):'',fps?k('초당 '+fps+'장','fixed '+fps+' fps'):''].filter(Boolean).join(', ')+k(' 고정',''):'',
      r.audioSupport?.available?'':k('소리는 만들지 않아요','No sound')].filter(Boolean).join(' · ');
  }
  view(s:VideoSession){
    this.inspect(s);
    const d=s.draft,r=s.recipe,L=r?.limits,fps=videoFpsLimits(r,d),frames=videoFrameLimits(r,d),time=this.seconds(s),half=Math.round(d.frames/d.fps*2)/2;
    const model=html`<div class="line"><small>${k('모델','Model')}</small>${this.models.view(this.making(s),!s.recipes.length)}
      <span class="hint">${s.asked&&(!r||!videoModelChoices(r,d).current.ready)?tr('chooseModelFiles'):this.about(s)}</span></div>`;
    if(s.approvalNeeded())return html`<fieldset ?disabled=${s.locked}><section class="models">${model}</section></fieldset>`;
    const moves=(b?:{min?:number;max?:number}|null)=>!b||b.min!==b.max;
    const toggle=(label:string,on:boolean,set:(v:boolean)=>void)=>html`<label class="switch soft"><input type="checkbox" role="switch" .checked=${live(on)} @change=${(e:Event)=>{set(input(e).checked);s.changed()}}>${label}</label>`;
    const pick=(label:string,value:string,rows:[string,string][],set:(v:string)=>void)=>choices({label,value,options:rows.map(([id,label])=>({id,label})),onPick:v=>{set(v);s.changed()}});
    const side=(key:'width'|'height',label:string)=>slider({label,value:d[key],min:L?.[key]?.min??64,max:L?.[key]?.max??4096,step:L?.[key]?.step||1,editing:'shape',
      change:(v,e)=>{d[key]=v;s.ctx.workControls?.select(e,'shape',direction(d));s.changed()}});
    const number=(key:'steps'|'cfg',label:string,step:number,to:number,min:number,max:number)=>slider({label,value:d[key],min:L?.[key]?.min??min,max:L?.[key]?.max??max,step,to:Math.min(to,L?.[key]?.max??to),change:v=>{d[key]=v;s.changed()}});
    const memory=(mode:string)=>mode==='conservative'?k('아껴 쓰기','Sparing'):k('균형','Balanced');
    return html`<fieldset ?disabled=${s.locked}>
      <section class="parameters" data-section="size">
        <div><small>${k('모양','Shape')}</small><div class="shapes">${[true,false].map(wide=>html`<button data-cv-action="shape" data-value=${wide?'landscape':'portrait'} aria-pressed=${d.width!==d.height&&(d.width>d.height)===wide}
          @click=${(e:Event)=>this.rotate(s,wide?'landscape':'portrait',e)}><i></i>${wide?k('가로','Wide'):k('세로','Tall')}</button>`)}</div></div>
        <div><small>${k('크기','Size')}</small>${this.manual?html`<div class="pair">${side('width',k('가로','Width'))}${side('height',k('세로','Height'))}</div>`:html`<strong>${d.width} × ${d.height}</strong>`}
          <button class="word" @click=${()=>{this.manual=!this.manual;this.update()}}>${this.manual?k('완료','Done'):k('직접 정하기','Custom size')}</button></div>
        <div class="pair">${r?html`<div class="length">${slider({label:k('길이 (초)','Length (s)'),value:Math.min(time.max,Math.max(time.min,half)),...time,step:.5,editing:'seconds',change:(v,e)=>this.length(s,v,e)})}</div>
          ${moves(L?.steps)?number('steps',k('단계','Steps'),1,60,1,1000):nothing}
          ${moves(fps)?slider({label:k('초당 장수','FPS'),value:d.fps,min:fps?.min??1,max:fps?.max??120,to:Math.min(60,fps?.max??60),step:1,editing:'seconds',change:v=>{this.setTime(s,d.frames/d.fps,v);s.ctx.workControls?.invalidate();s.changed()}}):nothing}`:nothing}</div>
        <div><small>${tr('seed')}</small>${toggle(k('매번 새로','Random'),s.work.random,v=>s.work.random=v)}${s.work.random?nothing:html`<input class="seed" type="number" required min="0" max=${Number.MAX_SAFE_INTEGER} step="1" aria-label=${tr('seed')}
          .value=${live(String(d.seed))} @input=${(e:Event)=>{if(input(e).validity.valid){d.seed=input(e).valueAsNumber;s.changed()}}}>`}</div>
      </section>
      <section class="models" data-section="models">${model}
        ${r?this.files(s):nothing}
        ${this.hdd.length?html`<p>${k('느린 디스크(HDD)에서 읽어요','Read from a slow disk (HDD)')} · ${this.hdd.join(', ')}</p>`:nothing}
        ${this.loras(s)}</section>
      <section data-section="writer"><div class="line"><small>${k('글 쓰는 AI','Writing AI')}</small>${choices({label:k('글 쓰는 AI','Writing AI'),value:s.writer,
        options:[...s.writers.map(w=>({id:w.id,label:w.name||w.id})),{id:'local',label:k('이 PC의 AI','Local AI')}],onPick:id=>s.chooseWriter(id)})}<span class="hint">${k('아이디어와 초별로 나누기를 맡아요','For Ideas and Split by seconds')}</span></div></section>
      ${r?html`<details data-section="detail"><summary><small>${k('세부','Details')}</small><span>${k(`${d.frames}장 · 초당 ${d.fps}장 · 메모리 `,`${d.frames} frames · ${d.fps} fps · memory `)}${memory(d.memoryMode)}</span></summary>
        ${frames||moves(L?.cfg)?html`<div class="line inset">${frames?slider({label:k('장수','Frames'),value:d.frames,min:frames.min,max:frames.max,step:frames.step,editing:'seconds',change:v=>{d.frames=v;s.ctx.workControls?.invalidate();s.changed()}}):nothing}
          ${moves(L?.cfg)?number('cfg','CFG',.05,15,0,100):nothing}</div>`:nothing}
        ${d.mode==='reference'?html`<div class="line inset"><small>${k('참고 그림 크기','Reference size')}</small>${pick(k('참고 그림 크기','Reference size'),d.refImageSize||'match',[['match',k('영상에 맞춤','Match the video')],['max',k('크게','Largest')]],v=>d.refImageSize=v)}</div>`:nothing}
        <div class="line inset"><small>${k('메모리','Memory')}</small>${pick(k('메모리','Memory'),d.memoryMode,['balanced','conservative'].map(id=>[id,memory(id)]),v=>d.memoryMode=v)}
          <button class="word" @click=${()=>void s.release().catch(s.fail)}>${k('지금 비우기','Free it now')}</button></div></details>
      ${r.supportsNegativePrompt===false?nothing:html`<details data-section="negative"><summary><small>${st('avoid')}</small><span>${d.negativePrompt.trim()||k('영상에 나오지 않았으면 하는 것','What should not appear')}</span></summary>
        <textarea aria-label=${st('avoid')} maxlength="16000" .value=${live(d.negativePrompt)} @input=${(e:Event)=>{d.negativePrompt=input(e).value;s.changed()}}></textarea></details>`}`:nothing}
      <details data-section="output"><summary><small>${k('저장','Save')}</small><span>${d.output.format.toUpperCase()} · ${d.output.folder||k('자동 폴더','Automatic folder')}</span></summary>
        <div class="line"><small>${k('형식','Format')}</small>${pick(k('형식','Format'),d.output.format,[['mp4','MP4'],['webm','WEBM'],['avi','AVI'],['webp',k('움직이는 WEBP','Animated WEBP')]],v=>d.output.format=v)}
          ${toggle(k('워크플로 포함','Embed workflow'),d.output.embedWorkflow,v=>d.output.embedWorkflow=v)}</div>
        <div class="line"><small>${k('저장 폴더','Folder')}</small><input class="folder" aria-label=${k('저장 폴더','Folder')} maxlength="180" placeholder=${k('비워 두면 모델과 날짜로 나눠요','Empty: sorted by model and date')} .value=${live(d.output.folder)} @input=${(e:Event)=>{d.output.folder=input(e).value;s.changed()}}>
          ${s.ctx.chooseFolder?html`<button class="word" @click=${()=>this.folder(s).catch(s.fail)}>${k('폴더 고르기','Choose a folder')}</button>`:nothing}</div></details>
    </fieldset>`;
  }
}
