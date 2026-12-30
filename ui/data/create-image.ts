import {creationJobs,requestRefused} from './creation-jobs.ts';
import {goesInEnglish} from '../../shared/spoken-lines.js';
import { appRequest } from '../../shared/app-request.js';
import { composerExecutionRequest, newComposerEnvironment, retainComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { composerJobEnvironment, rememberComposerJobEnvironment, restoreComposerJobEnvironments } from '../../shared/composer-job-environments.js';
import { imageOutputFiles, chooseImageRecipe, imageModelStatus, restoreImageDraft } from '../../shared/image-draft.js';
import { composeImagePrompt, itemText, loadMaterialCatalog, restoreImageMaterials, restoreImageMaterialRuns } from '../../shared/image-materials.js';
import {createLoraSource} from './create-loras.ts';
import { t } from '../../shared/i18n.js';
import {reportEngineError} from '../../shared/comfy-engine.js';
import {readEnvironments} from './comfy-environments.ts';
import '../../shared/locales/composer-image.js';
import type {BlendRow} from './model-blend.ts';
import {restoreFix,type Fix,type Step} from './image-fix.ts';
import {restoreBranch,type Branch,type Way} from './image-remix.ts';
import type {UsedSettings} from './image-assistance.ts';

export const imageText = (key:string, values?:Record<string,unknown>) => t('composerImage.'+key, values);
export type Draft = Omit<ReturnType<typeof restoreImageDraft>,'loras'> & {
  modelPrompt?:{of:string;text:string};replacementPrompt?:string;engine?:string;blend?:BlendRow[];fromCell?:boolean;loras: {name:string;strengthModel:number;strengthClip:number}[]
};
type Environment = { id:string; executionBinding?:object; name?:string };
type ModelField = { selected?:string; choices?:string[]; label?:string; optional?:boolean; type?:string };

type Recipe = {
  modelSelection?:boolean;defaultOutputSubfolder?:string;setupRequired?:boolean;components?:{name:string;label:string;status?:string}[];
  id:string; name?:string; title?:string; label?:string; available:boolean; supportsNegativePrompt?:boolean; promptFormat?:string; secondModel?:string;
  processing?:{upscale?:{available?:boolean;vaeModes?:{manual?:{available?:boolean};auto?:{available?:boolean}}};}; modelFields?:Partial<Record<keyof Draft,ModelField>>; requiredLoras?:Draft['loras'];
};
type Catalog = { recipes:Recipe[]; options?:{output?:{maxSubfolderLength?:number;root?:string;browseable?:boolean};loras?:string[]; samplers?:string[]; schedulers?:string[]}; upscale?:{available?:boolean} };
type Material = {sourceType:string;sourceId:string;name:string;text:string;preview?:string;colors?:string[]};
export type MaterialChoice = {id:string;name:string;nameKo?:string;group?:string;preview?:string;colors?:string[];text?:string};
type Job = {stage?:{id?:string};createdAt?:string;startedAt?:string;name?:string;graph?:object;prompt?:object;purpose?:string;promptId:string;status:string;settings?:Draft;error?:string;finishedAt?:string;outputsDeleted?:boolean;progress?:{node?:{value?:number;max?:number};status?:string};files?:{index?:number;url:string;filename:string;type:string}[]};
type Snapshot = {
  workspace?:string; draft:Draft; materials:Material[]; materialRuns:Record<string,{prompt:string;materials:Material[]}>;
  environmentId:string; executionBinding:object|null; random:boolean; preserveModelSelection:boolean;
  upscaleManualTileSize?:number;
  loraAdvanced?:boolean;loraAdvancedByName?:Record<string,boolean>; cleanupNewlines?:string;
  jobIds:string[]; jobEnvironments:Record<string,string>; selectedId:string; file:number; imageUncertain:boolean;
  /** Changes made to pictures by words (image-fix.ts). With `root` and nothing selected, the opened picture is on the stage. */
  fix:Fix;
  /** Pictures grown from pictures, six at a time (image-remix.ts). `on`: the page shows the picture among them. */
  branch:Branch;
  /** Two pictures made of the same words and seed to compare: with the draft, and with an earlier picture's settings. */
  twos:string[][];
  editor?:unknown; characterEdit?:unknown; pendingImage?:unknown;
};
const validId = (value:unknown):value is string => typeof value==='string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const path = (id:string) => '/api/comfy/environments/'+encodeURIComponent(id);
export const imageActive = (job:Job) => ['pending','queued','running','preparing','canceling'].includes(job.status);
const message = (e:unknown) => e instanceof Error ? e.message : String(e);

function restore({remixStage,remix:_,...value}:Partial<Snapshot>&{remixStage?:unknown;remix?:unknown}):Snapshot {
  const ids = Array.isArray(value.jobIds) ? [...new Set(value.jobIds.filter(validId))].slice(-256) : [];
  const selectedId = validId(value.selectedId) ? value.selectedId : '';
  if(selectedId && !ids.includes(selectedId)) ids.push(selectedId);
  const fix=restoreFix(value.fix,ids);
  const environmentId = value.environmentId || '';
  // Preserve the untouched editor, masks and character context of old combined works.
  return {...value, environmentId, executionBinding:value.executionBinding??null,
    draft:restoreImageDraft(value.draft), random:value.random!==false, preserveModelSelection:!!value.preserveModelSelection,
    materials:restoreImageMaterials(value.materials), materialRuns:restoreImageMaterialRuns(value.materialRuns,ids),
    jobIds:ids, jobEnvironments:restoreComposerJobEnvironments(value.jobEnvironments,ids,environmentId),
    twos:(Array.isArray(value.twos)?value.twos:[]).filter(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(id=>ids.includes(id))).slice(-64),
    selectedId, fix, branch:restoreBranch(value.branch,ids,remixStage), file:Math.max(0,Math.trunc(value.file||0)), imageUncertain:value.imageUncertain===true};
}

export class ImageSession {
  work:Snapshot;
  environments:Environment[]=[];
  catalog?:Catalog;
  builtin?:unknown;
  choices?:Record<string,MaterialChoice[]>;
  jobs:Job[]=[];
  private historyReady=false;
  error='';
  loading=false;
  /** The model list has been answered for this work, with models or without. Until then a screen does not say that something is missing. */
  asked=false;
  dispatching=false;
  canceling=false;
  private timer?:number;
  private controller = new AbortController();
  private query=0;
  private history=0;
  private schedulePoll(){
    if(this.signal.aborted||!this.work.environmentId)return;
    clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>{
      if(document.hidden||this.loading||this.dispatching||this.canceling)this.schedulePoll();
      else void this.poll(true);
    },this.running?500:2000);
  }
  private notify: (persist:boolean)=>void;
  readonly fetcher:typeof fetch;

  private fillDefaults:(apply:()=>void)=>void;
  constructor(initial:Partial<Snapshot>, fetcher:typeof fetch, notify:(persist:boolean)=>void, fillDefaults:(apply:()=>void)=>void) {
    this.fillDefaults=fillDefaults;
    this.work=restore(initial);
    this.fetcher=fetcher;
    this.notify=notify;
  }
  get signal(){return this.controller.signal}
  get draft(){return this.work.draft}
  get recipe(){return this.catalog?.recipes.find(r=>r.id===this.draft.recipeId)}
  get selected(){return this.jobs.find(j=>j.promptId===this.work.selectedId)}
  get running(){return this.jobs.find(job=>job.status==='running')||this.jobs.find(imageActive)}
  /** The words are laid out for the model by an AI before they are sent. */
  get layingOut(){const words=this.draft.prompt.trim();return this.dispatching&&!words.startsWith('{')&&(this.recipe?.promptFormat==='json'||goesInEnglish(words))}
  get submissionBlocked(){return this.dispatching || this.canceling || this.work.imageUncertain}
  get busy(){return this.submissionBlocked || !!this.running}
  get stoppable(){const job=this.selected;return job&&imageActive(job)&&job.status!=='canceling'?job:undefined}
  get ready(){
    const upscale=this.recipe?.processing?.upscale;
    const mode=upscale?.vaeModes?.[this.draft.upscale.tileSize===0?"auto":"manual"]||upscale;
    return !!this.recipe?.available && !imageModelStatus(this.draft,this.recipe,this.work.preserveModelSelection,imageText).missing &&
      !(this.draft.includeUpscale && mode?.available===false);
  }
  fresh(){return restore({workspace:'create-image',...newComposerEnvironment(this.environments,this.work.environmentId)})}
  duplicate(value:Snapshot){
    const {draft,random,environmentId,executionBinding,materials,preserveModelSelection,cleanupNewlines,fix}=value;
    return restore({workspace:'create-image',draft,random,environmentId,executionBinding,materials,preserveModelSelection,cleanupNewlines,fix:restoreFix(fix,[])});
  }
  install(value:Snapshot){
    this.dispose();
    this.controller=new AbortController();
    this.work=restore(value);
    this.jobs=[];this.historyReady=false;this.catalog=undefined; this.error=''; this.loading=this.asked=false;
  }
  dispose(){clearTimeout(this.timer);this.controller.abort();this.query++;this.history++}
  private request(url:string,body?:unknown){
    const {signal}=this;
    return appRequest(url,{body,signal,fetcher:this.fetcher,isCurrent:()=>!signal.aborted});
  }
  choose(id:string){
    if(!this.catalog || this.busy)return;
    chooseImageRecipe(this.draft,this.catalog.recipes,id);
    this.work.preserveModelSelection=false;
    this.notify(true);
  }
  async materials(){
    const {signal}=this;
    const choices=await loadMaterialCatalog(this.fetcher);
    signal.throwIfAborted();
    this.choices=choices;
    return choices;
  }
  material(category:string,item:MaterialChoice){
    return {sourceType:category,sourceId:item.id,name:item.name,text:itemText(category,item),preview:item.preview,colors:item.colors};
  }
  get loraSource(){
    return createLoraSource(()=>this.work,()=>this.work.environmentId,()=>[this.draft.modelName,...(this.recipe?.components||[]).map(row=>row.name)],this.signal,this.fetcher);
  }
  async refresh(){
    const seq=++this.query, work=this.work;
    const before=JSON.stringify(work.draft);
    this.loading=true;this.error='';this.notify(false);
    try{
      const data=await readEnvironments(this.signal);
      if(seq!==this.query)return false;
      this.environments=data.items;this.builtin=data.builtin;
      const previous=work.environmentId;
      if(previous && work.jobIds.length)this.historyReady=await this.poll();
      if(seq!==this.query)return false;
      const target={environmentId:work.environmentId,executionBinding:work.executionBinding,environments:this.environments};
      retainComposerEnvironment(target,{busy:!!this.running||this.canceling||work.imageUncertain});
      const bind=()=>{work.environmentId=target.environmentId;work.executionBinding=target.executionBinding};
      if(previous)bind();else this.fillDefaults(bind);
      if(previous!==work.environmentId){this.historyReady=false}
      if(!work.environmentId){this.catalog=undefined;return false}
      if(!previous||!work.jobIds.length||previous!==work.environmentId)this.historyReady=await this.poll();
      if(seq!==this.query)return false;
      const result:Catalog=await this.request(path(work.environmentId)+'/image/catalog');
      if(seq!==this.query)return false;
      this.catalog=result;
      if(!work.preserveModelSelection)this.fillDefaults(()=>{
        if(!this.draft.recipeId && result.recipes.length){
          const initial=result.recipes.find(r=>r.available)||result.recipes[0];
          if(JSON.stringify(work.draft)===before)chooseImageRecipe(this.draft,result.recipes,initial.id);
          else this.draft.recipeId=initial.id;
        }
        for(const key of ['modelName','clipName1','clipName2','vaeName'] as const){
          this.draft[key] ||= this.recipe?.modelFields?.[key]?.selected||'';
        }
      });
      this.notify(true);
      return this.ready;
    }catch(e){if(seq===this.query){this.catalog=undefined;this.error=reportEngineError(work.environmentId,e)?'':message(e)}return false}
    finally{if(seq===this.query){this.loading=false;this.asked=true;this.notify(false)}}
  }
  // What the last read of the results failed with. It goes away by itself once they can be read again.
  private historyError='';
  async poll(background=false){
    clearTimeout(this.timer);
    const work=this.work,seq=++this.history;

    const current=()=>seq===this.history;
    try{
      const page=await creationJobs<Job>(work,(env,own)=>this.request(path(env)+'/image/jobs'+own),
        imageText('historyError'),current);
      if(!page||!current())return false;
      const {list,deleted}=page;
      // Edits aren't included in the generation list. Reconcile submitted jobs even during list lag.
      const detailIds=new Set<string>([work.selectedId,...Object.keys(work.fix.steps).filter(id=>!list.has(id)),...Object.keys(work.branch.ways).filter(id=>!list.has(id)),
        ...this.jobs.filter(job=>imageActive(job)&&!list.has(job.promptId)).map(job=>job.promptId)]);
      for(const id of detailIds){
        if(!id||!work.jobIds.includes(id)||deleted.has(id))continue;
        const known=this.jobs.find(job=>job.promptId===id);
        if(background&&id===work.selectedId&&!work.imageUncertain&&known?.status==='complete'&&list.get(id)?.status==='complete'&&imageOutputFiles(known).length){
          list.set(id,{...known,...list.get(id)});continue;
        }
        if(id!==work.selectedId&&known?.status==='complete'&&imageOutputFiles(known).length){list.set(id,known);continue}
        const owner=composerJobEnvironment(work,id);
        const value=await this.request(path(owner)+'/image/jobs/'+encodeURIComponent(id));
        if(!current())return false;
        const job=value.job||value;
        if(value.connectionError||job.connectionError||job.promptId!==id)throw new Error(value.connectionError||job.connectionError||imageText('historyError'));
        if(job.outputsDeleted){list.delete(id);deleted.add(id)}
        else list.set(id,job);
      }
      const selectionRemoved=deleted.has(work.selectedId);
      this.jobs=work.jobIds.slice().reverse().flatMap(id=>list.get(id)??[]);
      if(selectionRemoved||(!work.selectedId&&!work.fix.root&&this.jobs.length)){
        work.selectedId=this.jobs[0]?.promptId||'';work.file=0;this.notify(true);
      }
      if(this.selected?.status==='complete'&&work.file&&!imageOutputFiles(this.selected)[work.file]){
        work.file=0;this.notify(true);
      }
      if(this.error===this.historyError)this.error='';
      this.historyError='';
      return true;
    }catch(e){if(current())this.error=this.historyError=message(e);return false}
    finally{
      if(current()){
        this.schedulePoll();
        this.notify(false);
      }
    }
  }
  async recover(){
    if(!this.work.imageUncertain||this.dispatching||this.loading)return;
    const work=this.work;
    await this.refresh();
    if(this.work!==work||!this.catalog||this.error||this.running||!this.historyReady)return;
    work.imageUncertain=false;this.notify(true);
  }
  async stop(ids=this.stoppable?[this.stoppable.promptId]:[]){
    if(!ids.length||this.dispatching||this.canceling)return;
    this.canceling=true;this.notify(false);
    const {signal}=this;
    // The last one first, so that none of them begins while the others are being stopped.
    try{for(const id of ids.slice().reverse())await this.request(path(composerJobEnvironment(this.work,id))+'/cancel',{promptId:id});await this.poll()}
    finally{if(!signal.aborted){this.canceling=false;this.notify(false)}}
  }
  /** One that came to nothing leaves the work. */
  drop(id:string){
    const {work}=this;
    delete work.fix.steps[id];delete work.branch.ways[id];
    work.jobIds=work.jobIds.filter(row=>row!==id);this.jobs=this.jobs.filter(row=>row.promptId!==id);
  }
  private show(id:string){this.work.selectedId=id;this.work.file=0}
  private async submit(body:object,settings?:Draft){
    const {work}=this;
    const edit=!settings;
    work.imageUncertain=true;this.notify(true);
    const value=await this.request(path(work.environmentId)+(edit?'/image/edit/generate':'/image/generate'),composerExecutionRequest(work,body));
    const id=value.job?.promptId||value.promptId||value.prompt_id;
    if(!validId(id))throw new Error(imageText('networkHelp'));
    work.imageUncertain=false;
    rememberComposerJobEnvironment(work,id);
    work.jobIds=[...new Set([...work.jobIds,id])].slice(-256);
    this.jobs=[{status:'queued',...value.job,promptId:id,settings:value.settings||value.job?.settings||settings,
      ...(edit?{purpose:'edit'}:{})},...this.jobs.filter(j=>j.promptId!==id)];
    return id;
  }
  /** Changes the picture on the stage as said. The change is remembered before its picture is there. */
  async change(body:object,step:Step,words:string){
    if(this.submissionBlocked||this.loading)return;
    const {work,signal}=this;
    this.dispatching=true;this.error='';work.fix.said={...step,words};this.notify(false);
    try{
      const id=await this.submit(body);
      delete work.fix.said;this.show(id);work.fix.steps[id]=step;work.fix.tip=id;
      this.notify(true);
      return id;
    }catch(e){
      if(signal.aborted)return;
      delete work.fix.said;
      if(requestRefused(e))work.imageUncertain=false;
      this.error=work.imageUncertain?imageText('networkHelp'):message(e);
    }finally{
      if(!signal.aborted){this.dispatching=false;this.notify(true);if(this.running)await this.poll()}
    }
  }
  /** Pictures grown from one. The picture on the stage stays, and each is remembered as soon as it is accepted. */
  async grow(rows:{body:object;way:Way}[],wanted:()=>boolean){
    const {work,signal}=this,made:string[]=[];
    if(this.submissionBlocked)return made;
    this.dispatching=true;this.notify(false);
    try{
      for(const {body,way} of rows){
        if(!wanted())break;
        const id=await this.submit(body);
        work.branch.ways[id]=way;made.push(id);this.notify(true);
      }
    }catch(e){
      if(!signal.aborted){if(requestRefused(e))work.imageUncertain=false;this.error=work.imageUncertain?imageText('networkHelp'):message(e)}
    }finally{
      if(!signal.aborted){this.dispatching=false;this.notify(true);if(made.length)await this.poll()}
    }
    return made;
  }
  /** Materials kept by name alone get their words from the catalogue. */
  async wordMaterials(){
    const {work}=this;
    if(!work.materials.some(row=>!row.text))return;
    const choices=await this.materials();
    work.materials=work.materials.map(row=>{
      if(row.text)return row;
      const found=choices[row.sourceType]?.find((item:MaterialChoice)=>item.id===row.sourceId);
      if(!found)throw new Error(imageText('unavailable'));
      return this.material(row.sourceType,found);
    });
  }
  /** What is sent to be made: the draft with the words of its materials in the prompt. */
  settings():Draft{
    const {work}=this,settings=structuredClone(work.draft);
    settings.prompt=composeImagePrompt(settings.prompt,work.materials);
    if(this.recipe?.supportsNegativePrompt===false)settings.negativePrompt='';
    return settings;
  }
  /** The same picture asked for with other settings. Both read the same English, so only the settings differ. */
  private withSettings(settings:Draft,other:UsedSettings,sent?:Draft['modelPrompt']):Draft{
    const recipe=this.catalog?.recipes.find(row=>row.id===other.recipeId);
    const next:Draft={...structuredClone(settings),...structuredClone(other),generation:{...other.generation,seed:settings.generation.seed},
      negativePrompt:recipe?.supportsNegativePrompt===false?'':this.draft.negativePrompt};
    delete next.modelPrompt;
    if(sent&&recipe?.promptFormat!=='json'&&this.recipe?.promptFormat!=='json')next.modelPrompt=sent;
    return next;
  }
  async generate(validate:()=>boolean,admit?:()=>Promise<boolean>,sameSeed=false,other?:UsedSettings){
    // Only an explicit, ordinary generation can be queued behind an accepted job.
    if(this.submissionBlocked||(admit&&this.running)||this.loading||!this.ready||!validate())return;
    const {work,signal}=this;
    const target=work.environmentId,binding=JSON.stringify(work.executionBinding);
    this.dispatching=true;this.notify(false);
    try{
      const ready=await this.refresh();
      if(!ready||!this.historyReady||this.error||signal.aborted||(admit&&this.running)||!validate())return;
      if(target!==work.environmentId||binding!==JSON.stringify(work.executionBinding)){this.error=imageText("invalidStored");return}
      await this.wordMaterials();
      if(admit && (!await admit()||signal.aborted||!validate()))return;
      const settings=this.settings();
      if(work.random&&!sameSeed)settings.generation.seed=crypto.getRandomValues(new Uint32Array(1))[0];
      const id=await this.submit({settings},settings);
      this.show(id);
      const keep=(made:string)=>{if(work.materials.length)work.materialRuns[made]={prompt:work.draft.prompt,materials:structuredClone(work.materials)}};
      keep(id);
      this.notify(true);
      if(other){
        const second=this.withSettings(settings,other,this.jobs.find(job=>job.promptId===id)?.settings?.modelPrompt);
        const twin=await this.submit({settings:second},second);
        keep(twin);
        work.twos=[...work.twos,[id,twin]].slice(-64);
      }
      return id;
    }catch(e){
      if(signal.aborted)return;
      if(requestRefused(e))work.imageUncertain=false;
      this.error=work.imageUncertain?imageText('networkHelp'):message(e);
    }finally{
      if(!signal.aborted){
        this.dispatching=false;this.notify(true);
        if(this.running||work.selectedId)await this.poll();
      }
    }
  }
}
