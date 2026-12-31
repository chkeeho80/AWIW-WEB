import type {ChooseAsset,CreationContext} from './creation-context.ts';
import {recentPictures} from './creation-context.ts';
import {appRequest} from '../../shared/app-request.js';
import {composerExecutionRequest,newComposerEnvironment,retainComposerEnvironment} from '../../shared/composer-execution-environment.js';
import {composerJobEnvironment,rememberComposerJobEnvironment,restoreComposerJobEnvironments} from '../../shared/composer-job-environments.js';
import {creationJobs,requestRefused} from './creation-jobs.ts';
import {readEnvironments} from './comfy-environments.ts';
import {reportEngineError} from '../../shared/comfy-engine.js';
import {videoComposerCatalog,videoModelChoices,selectVideoModelChoice} from '../../shared/composer-video-models.js';
import {resetVideoSources,restoreVideoDraft,sizeLikePicture,videoRecipeDraft} from '../../shared/composer-video-settings.js';
import {videoSetupReason} from '../../shared/video-setup.js';
import {isH3VideoRecipe} from '../../shared/composer-video-recipe-family.js';
import {matchingVideoPreset,videoPresetDraft,videoPresetRecipe,fetchVideoPresets,sendVideoPreset} from '../../shared/video-presets.js';
import {valid,path} from '../../shared/video-notice.js';
import {VIDEO_REFERENCE_FIELDS,canAddVideoReference} from '../../shared/video-references.js';
import {videoFile,videoFileIndex,videoEditorAssetLeaf} from '../../shared/video-media.js';
import {goesInEnglish} from '../../shared/spoken-lines.js';
import {VIDEO_CAMERAS,splitCamera,videoWorkPrompt} from '../../shared/video-cameras.js';
import {videoProgress} from '../../shared/composer-video-execution.js';
import {imageReader,stopReading} from './image-reader.ts';
import {createLoraSource} from './create-loras.ts';
import {t} from '../../shared/i18n.js';
import '../../shared/locales/composer-video.js';

export const videoText=(key:string,values?:Record<string,unknown>)=>t('composerVideo.'+key,values);
const tr=videoText;
export const route=(id:string)=>'/api/comfy/environments/'+encodeURIComponent(id)+'/video';
type Draft=ReturnType<typeof restoreVideoDraft>;
type Media={filename?:string;url?:string;revision?:string;duration?:number;width?:number;height?:number;fps?:number;index?:number;assetId?:string;role?:string};
type Take={promptId:string;status:string;finishedAt?:string;createdAt?:string;submittedAt?:string;connectionError?:unknown;environmentId?:string;name?:string;files?:Media[];
  assetRegistrations?:Record<number,{status:string;assetId?:string}>;settings?:Draft&{modelPrompt?:{of:string;text:string}};graph?:object;prompt?:object;error?:string};
type Source={kind:string;assetId?:string;promptId?:string;fileIndex?:number;environmentId?:string};
/** One video as the screen shows it: a take, a clip that was brought in, or a result of another work being looked at. */
export type Clip={id:string;name:string;source:Source;sourceInfo?:Media};
type Env={id:string;name:string;executionBinding?:object};
/** One saved work is one video: how it is made, the runs made for it (by number only) and the chosen one.
    environmentId is the ComfyUI the next run uses; sourceEnvironmentId keeps the pictures, clips and sounds put into it.
    trim and audioTrack belong to older works, finished here before Edit did that: they are kept as they were. */
export type VideoWork={environmentId:string;executionBinding:object|null;sourceEnvironmentId:string;draft:Draft;random:boolean;moves:object|null;
  /** How the camera moves (shared/video-cameras.js); empty leaves it to the model. */
  camera:string;
  jobIds:string[];jobEnvironments:Record<string,string>;selectedJobId:string;generationUncertain:boolean;submittedAt:string;
  takeNames:Record<string,string>;hiddenJobIds:string[];clip:{source:Source;name:string}|null;trim:object|null;audioTrack:object|null};
export type VideoContext=CreationContext<{draft:Draft;recipe:VideoSession['recipe']}|undefined>&{
  chooseAsset?:ChooseAsset;launcher?:()=>void;openWorkflow?:(value:object)=>void;
  preparation?:(info:unknown)=>{title:string;detail:string}|null;
};
/** What the screen does with the saved work around this session. */
type Host={id:()=>string;title:()=>string;repaint:()=>void;save:(edit?:boolean)=>void;fill:(apply:()=>void)=>void;
  open:(work:VideoWork,title?:string)=>Promise<unknown>};

type Recipe=NonNullable<Parameters<typeof restoreVideoDraft>[1]>&{
  name:string;models?:Record<string,string[]>;supportsLastFrame?:boolean;limits?:Record<string,{min:number;max:number;step:number}>;
  decodingProfiles?:{id:string;name:string}[];audioSupport?:{available:boolean};samplers?:string[]
};
type Material=Media&{id:string;name?:string};
export type Preset={id:string;name:string;primary:string;recipes:string[];steps:number|null;sampler:string;loras:{name:string;strengthModel:number;strengthClip?:number;phase?:string}[]};
type MovePlan={prompt:string;seconds:number;camera:string;scene:unknown;first:unknown;sounds:unknown;after:unknown;has:unknown;times?:[number,number][];moves:{en:string;ko:string;extra?:unknown}[]};
type Receipt={version:string;acknowledged:boolean;licenseUrl:string;requestUrl:string};
type Kind=keyof typeof VIDEO_REFERENCE_FIELDS;
const refKeys=Object.entries(VIDEO_REFERENCE_FIELDS) as [Kind,string][];
export type Incoming={assetId?:string;sourceId?:string;promptId?:string;fileIndex?:number;environmentId?:string;name?:string;settings?:Draft};
const writerKey='awiw.composer.video.moves.writer.v1',catalogKey='awiw.composer.video.catalog.v1',settingsKey='awiw.composer.video.settings.v1';
const fresh=(r:Recipe)=>restoreVideoDraft({...r.defaults,recipeId:r.id,mode:r.modes?.includes('text')?'text':r.modes?.[0]||'text'},r);
const ready=(r:Recipe)=>videoModelChoices(r,fresh(r)).current.ready;
// A new work starts with a model that can go on from words alone; a picture put in later changes the way by itself.
const initial=(rows:Recipe[])=>rows.find(r=>r.modes?.includes('text')&&ready(r))||rows.find(ready)||rows.find(r=>r.available)||rows[0];
/** Whether it starts from a picture or from the words is decided by what is in it, not by a switch. */
function byPicture(d:Draft,r?:Recipe){
  const mode=d.sourceId||d.lastSourceId?'image':'text';
  if(d.mode!=='reference'&&r?.modes?.includes(mode))d.mode=mode;
  return d;
}
/** A size nobody chose takes the shape of the first picture; one the person set stays. */
function followPicture(d:Draft,r:Recipe|undefined,before?:Material,now?:Material){
  const {width,height}=r?.defaults||{};
  if(!r||!width||!height)return;
  const of=(x?:Material)=>sizeLikePicture(r,{width,height},x),was=of(before);
  if(d.width===was.width&&d.height===was.height)Object.assign(d,of(now));
}
const validId=(id:unknown)=>typeof id==='string'&&/^[\w-]{1,200}$/.test(id);
const active=(j:Take)=>['queued','running','canceling','preparing'].includes(j.status);
const materials=(d:Draft)=>[d.sourceId,d.lastSourceId,d.guideSourceId,...refKeys.flatMap(([,key])=>(d[key]||[]) as string[])].filter(Boolean);
function restoreVideoWork(v:Partial<VideoWork>={}):VideoWork{
  const environmentId=v.environmentId||'',jobIds=[...new Set((v.jobIds||[]).filter(validId))];
  return {environmentId,executionBinding:v.executionBinding??null,sourceEnvironmentId:v.sourceEnvironmentId||environmentId,
    draft:restoreVideoDraft(v.draft),random:v.random!==false,moves:v.moves||null,camera:v.camera&&Object.hasOwn(VIDEO_CAMERAS,v.camera)?v.camera:'',jobIds,
    jobEnvironments:restoreComposerJobEnvironments(v.jobEnvironments,jobIds,environmentId),selectedJobId:jobIds.includes(v.selectedJobId||'')?v.selectedJobId!:'',
    generationUncertain:v.generationUncertain===true,submittedAt:v.submittedAt||'',takeNames:{...v.takeNames},hiddenJobIds:[...v.hiddenJobIds||[]],
    clip:v.clip?.source?v.clip:null,trim:v.trim||null,audioTrack:v.audioTrack||null};
}
/** Something of the person's own is in it. Settings alone do not make a work; they are only remembered for the next one. */
export const authoredVideo=(v:VideoWork)=>!!(v.draft?.prompt?.trim()||v.draft?.negativePrompt?.trim()||materials(v.draft).length||v.moves||v.jobIds?.length||v.clip||v.audioTrack||v.generationUncertain);

export class VideoSession {
  work:VideoWork;
  ctx:VideoContext;
  private host:Host;
  private lifetime=new AbortController();
  /** The model list has been answered for this work, with models or without. Until then a screen does not say that something is missing. */
  asked=false;loading=true;transition=false;online=false;storageError=false;error='';
  environments:Env[]=[];builtin?:unknown;
  recipes:Recipe[]=[];presets:Preset[]=[];samplers:string[]=[];loras:string[]=[];outputRoot='';
  sources=new Map<string,Material>();
  jobs:Take[]=[];
  private clipInfo?:Media;private clipJob?:Take;
  private submitting=false;private canceling=false;
  private query=0;private history=0;private timer?:number;
  private catalogOf='';private restored?:VideoWork;private settled?:VideoWork;private consulted?:VideoWork;
  private choices=new Map<string,Pick<Parameters<typeof videoRecipeDraft>[1],'models'|'input'|'decodingProfileId'>>();
  constructor(ctx:VideoContext,host:Host){
    this.ctx=ctx;this.host=host;
    let last;try{last=JSON.parse(ctx.storage?.getItem(settingsKey)||'null')}catch{this.storageError=true}
    this.work=restoreVideoWork({draft:last?.draft,random:last?.random});
    try{const known=JSON.parse(ctx.storage?.getItem(catalogKey)||'null');if(known?.environmentId){this.catalog(known.catalog);this.catalogOf=known.environmentId}}catch{this.storageError=true}
    void this.readPresets().catch(this.fail);
  }
  get id(){return this.host.id()}
  get signal(){return this.lifetime.signal}
  get draft(){return this.work.draft}
  get execution(){return this.work.environmentId}
  get owner(){return this.work.sourceEnvironmentId||this.work.environmentId}
  get uncertain(){return this.work.generationUncertain}
  get recipe(){return this.recipes.find(r=>r.id===this.draft.recipeId)}
  get loraSource(){return createLoraSource(()=>this.draft,()=>this.execution,()=>[this.draft.models.primary,this.draft.models.secondary].filter(Boolean),this.signal,this.ctx.fetcher)}
  get running(){return this.jobs.find(active)}
  get busy(){return this.submitting||this.canceling||this.transition||!!this.running}
  get locked(){return this.loading||this.busy||this.uncertain||this.signal.aborted}
  canEdit(){return !this.locked&&!this.approvalNeeded()}
  private repaint=()=>this.host.repaint();
  fail=(e:unknown)=>{if(!this.signal.aborted&&(e as Error)?.name!=='AbortError'){this.error=(e as Error)?.message||String(e);this.repaint()}};
  changed(){this.host.save(true);this.fit()}
  private async request(url:string,body?:unknown,signal=this.signal){
    const data=await appRequest(url,{body,signal,fetcher:this.ctx.fetcher,isCurrent:()=>!signal.aborted});
    signal.throwIfAborted();return data;
  }
  async exclusive<T>(task:()=>Promise<T>){
    if(this.transition||this.signal.aborted)throw Error(tr('projectBusy'));
    this.transition=true;this.error='';this.repaint();
    const {signal}=this;
    try{return await task()}finally{if(!signal.aborted){this.transition=false;this.repaint()}}
  }
  // A new work starts from the settings used last, also on the next visit. Settings alone are not kept as a work.
  private get settings(){
    const draft={...resetVideoSources(this.draft),prompt:'',negativePrompt:''} as Draft;
    followPicture(draft,this.recipe,this.sources.get(this.draft.sourceId));
    return {draft,random:this.work.random};
  }
  remember(){
    if(this.draft.recipeId)try{this.ctx.storage?.setItem(settingsKey,JSON.stringify(this.settings))}catch{this.storageError=true}
  }
  fresh(){return restoreVideoWork({...newComposerEnvironment(this.environments,this.execution),...this.settings})}
  duplicate(value:VideoWork){
    return restoreVideoWork({...value,jobIds:[],jobEnvironments:{},selectedJobId:'',generationUncertain:false,submittedAt:'',takeNames:{},hiddenJobIds:[]});
  }
  install(value:VideoWork){
    this.dispose();this.lifetime=new AbortController();this.work=restoreVideoWork(value);
    this.sources.clear();this.choices.clear();
    this.jobs=[];
    this.clipInfo=this.clipJob=undefined;this.approved=this.restored=this.settled=this.consulted=undefined;
    this.asked=this.transition=this.submitting=this.canceling=false;this.loading=true;this.error='';
  }
  dispose(){this.decide?.(false);this.cancel();clearTimeout(this.timer);clearTimeout(this.fitting);this.query++;this.history++;this.lifetime.abort()}
  private approved?:VideoWork;
  notice?:Receipt;
  private decide?:(consent:boolean)=>void;
  approvalNeeded(){return isH3VideoRecipe({id:this.draft.recipeId})&&this.approved!==this.work}
  /** The person turned H3 down: it is not asked again by itself, only when they choose H3 or press to read the notice. */
  private declined=false;
  consent(answer:boolean){this.declined=!answer;this.decide?.(answer)}
  private async authorize(draft:Draft,unasked=false){
    if(!isH3VideoRecipe({id:draft.recipeId}))return true;
    const license:Receipt=await this.request(path);
    if(!valid(license))throw Error(tr('connectionError'));
    if(license.acknowledged)return true;
    if(unasked&&this.declined)return false;
    this.notice=license;this.repaint();
    const approved=await new Promise<boolean>(resolve=>this.decide=resolve);
    this.notice=undefined;this.decide=undefined;this.repaint();
    if(!approved)return false;
    const result=await this.request(path,{version:license.version,acknowledged:true});
    return !!valid(result)&&result.acknowledged&&result.version===license.version;
  }
  async review(){
    if(await this.authorize(this.draft)){this.approved=this.work;this.changed()}
  }
  private catalog(data:Record<string,unknown>){
    const catalog=videoComposerCatalog(data);
    this.samplers=catalog.options?.samplers||[];
    this.outputRoot=catalog.options?.output?.root||'';this.recipes=catalog.recipes;this.loras=catalog.options?.loras||catalog.loras||[];
  }
  async refresh(){
    const seq=++this.query,w=this.work,now=()=>seq===this.query;
    // Reading the models again behind an open work must not close it to the person: what they type or press then would be lost.
    this.loading=!this.asked;this.error='';this.repaint();
    try{
      const list=await readEnvironments(this.signal);
      if(!now())return false;
      this.environments=list.items;this.builtin=list.builtin;
      const target={environmentId:w.environmentId,executionBinding:w.executionBinding,environments:this.environments};
      retainComposerEnvironment(target,{busy:!!this.running||this.submitting||this.uncertain});
      this.host.fill(()=>{
        w.environmentId=target.environmentId;w.executionBinding=target.executionBinding;
        // An empty work has nothing kept anywhere yet, so what is put into it goes where it will be made.
        if(!authoredVideo(w)||!w.sourceEnvironmentId)w.sourceEnvironmentId=w.environmentId;
      });
      const env=w.environmentId;
      if(this.catalogOf!==env){this.recipes=[];this.loras=[];this.online=this.asked=false}
      await Promise.all([env?this.readCatalog(env,now):this.online=false,this.restore(w).catch(this.fail),this.poll()]);
      if(!now())return false;
      await this.settle(w);
      return now();
    }catch(e){if(now())this.fail(e);return false}
    finally{if(now()){this.loading=false;this.asked=true;this.repaint();this.schedule()}}
  }
  private async readCatalog(env:string,now:()=>boolean){
    try{
      const data=await this.request(route(env)+'/catalog');
      if(!now())return;
      this.catalog(data);this.catalogOf=env;this.online=true;
      try{this.ctx.storage?.setItem(catalogKey,JSON.stringify({environmentId:env,catalog:data}))}catch{this.storageError=true}
    }catch(e){if(!now())return;this.online=false;if(!reportEngineError(env,e))this.fail(e)}
  }
  // What the work names by number is read once each time it is opened.
  private async restore(w:VideoWork){
    if(this.restored===w)return;
    this.restored=w;
    const clip=w.clip;
    if(!this.environments.some(e=>e.id===this.owner)&&(materials(w.draft).length||clip))throw Error(tr('savedWorkEnvironmentUnavailable'));
    await Promise.all([this.restoreSources(w.draft,this.owner,this.sources),clip?this.readClip(clip.source):null]);
  }
  private async readClip(source:Source){
    const info:Media=await this.request(route(this.owner)+'/probe',{source});
    const job=source.promptId?await this.request(route(source.environmentId||this.owner)+'/jobs/'+encodeURIComponent(source.promptId)).catch(()=>null):null;
    if(this.work.clip?.source!==source)return;
    this.clipInfo=info;this.clipJob=job?.job||job||undefined;this.repaint();
  }
  private async settle(w:VideoWork){
    if(this.recipes.length&&this.settled!==w){
      this.settled=w;
      const first=w.draft.recipeId?null:initial(this.recipes);
      this.host.fill(()=>{w.draft=first?{...fresh(first),prompt:w.draft.prompt,negativePrompt:w.draft.negativePrompt}:byPicture(restoreVideoDraft(w.draft,this.recipe),this.recipe)});
    }
    if(w.draft.recipeId&&this.consulted!==w){
      this.consulted=w;
      if(this.approvalNeeded()&&await this.authorize(w.draft,true))this.approved=w;
    }
  }
  private schedule(){
    clearTimeout(this.timer);
    if(this.signal.aborted)return;
    this.timer=window.setTimeout(()=>{
      if(this.signal.aborted)return;
      if(document.hidden||this.loading)return this.schedule();
      void this.poll();
    },this.ctx.pollMs??2000);
  }
  /** Moves to a way of starting: with the model in use when it can, else with the one made for it. */
  async start(mode:'image'|'text'|'reference'){
    const able=this.recipes.filter(r=>r.modes?.includes(mode)),own=mode==='reference'?'fasth3-omni':'minimax-h3';
    const r=able.find(r=>r===this.recipe)||able.find(r=>r.id===own&&ready(r))||able.find(ready)||able.find(r=>r.available)||able[0];
    if(!r)throw Error(tr('unavailable'));
    return this.changeModel(r.id,undefined,mode);
  }
  async changeModel(id:string,preset?:Preset,mode?:string){
    const r=this.recipes.find(r=>r.id===(preset?videoPresetRecipe(preset,id):id));
    if(!r||this.locked)return false;
    this.ctx.workControls.invalidate();
    if(preset&&!r.models?.primary?.includes(preset.primary))throw Error(tr('presetFileMissing',{file:preset.primary}));
    return this.exclusive(async()=>{
      const d=this.draft;
      const key=(id:string)=>JSON.stringify([this.execution,id]);
      let next=r===this.recipe?structuredClone(d):videoRecipeDraft(d,{id:r.id,recipe:r,previousRecipe:this.recipe,...this.choices.get(key(r.id)),firstSourceId:d.sourceId||d.referenceSourceIds?.[0]});
      if(mode&&r.modes?.includes(mode)){
        next.mode=mode;
        if(mode==='reference'){
          next.sourceId='';next.lastSourceId='';next.referenceSourceIds??=[];next.refImageSize??='match';
        }else{
          delete next.referenceSourceIds;delete next.referenceVideoSourceIds;delete next.referenceAudioSourceIds;delete next.refImageSize;delete next.guideSourceId;
          if(mode==='text'){next.sourceId='';next.lastSourceId=''}
          else if(!next.sourceId)next.sourceId=d.referenceSourceIds?.[0]||'';
        }
      }
      if(preset)next=videoPresetDraft(next,preset,r);
      else if(!mode&&r===this.recipe){
        const old=matchingVideoPreset(this.presets,d);
        if(old){
          next.models=selectVideoModelChoice(r,next,'catalog-default')||next.models;
          delete next.sampler;
          next.loras=next.loras.filter(l=>!old.loras.some((row:{name:string})=>row.name===l.name));
          const profile=r.samplingProfiles?.find(v=>v.id===(d.samplingProfileId||'base'))||r.samplingProfiles?.[0];
          if(profile?.steps)next.steps=profile.steps;
        }
      }
      if(!mode)byPicture(next,r);
      if(r!==this.recipe)followPicture(next,r,undefined,this.sources.get(next.sourceId));
      if(!await this.authorize(next))return false;
      if(d.recipeId&&r!==this.recipe){
        const {models,decodingProfileId,mode,sourceId,lastSourceId,referenceSourceIds,referenceVideoSourceIds,referenceAudioSourceIds,guideSourceId,refImageSize}=d;
        this.choices.set(key(d.recipeId),structuredClone({models,decodingProfileId,input:{mode,sourceId,lastSourceId,referenceSourceIds,referenceVideoSourceIds,referenceAudioSourceIds,guideSourceId,refImageSize}}));
      }
      const picture=next.mode==='reference'?next.referenceSourceIds?.[0]:next.sourceId;
      if(d.mode!==next.mode||this.pictureId!==(picture||'')){
        if(this.plan&&this.moves?.line)next.prompt=this.moves.line;
        this.work.moves=null;
      }
      this.approved=this.work;this.work.draft=next;this.changed();return true;
    });
  }
  async readPresets(){
    const items=await fetchVideoPresets(this.ctx.fetcher||fetch);this.signal.throwIfAborted();
    this.presets=items;this.repaint();
  }
  async preset(id:string,body?:object){
    await sendVideoPreset(this.ctx.fetcher||fetch,!body?'DELETE':id?'PUT':'POST',id?'/'+encodeURIComponent(id):'',body);
    await this.readPresets();
  }
  private async source(env:string,body:object):Promise<Material>{
    const data=await this.request(route(env)+'/sources',body);const value=data.source||data;
    if(!value.id)throw Error(tr('referenceMissing'));return value;
  }
  private async restoreSources(d:Draft,env:string,store:Map<string,Material>){
    const ids:[string,Kind][]=[...[d.sourceId,d.lastSourceId,d.guideSourceId].filter(Boolean).map(id=>[id!,'image'] as [string,Kind]),
      ...refKeys.flatMap(([kind,key])=>((d[key]||[]) as string[]).map(id=>[id,kind] as [string,Kind]))];
    await Promise.all(ids.map(async([sourceId,mediaType])=>{
      const x=await this.source(env,{sourceId,...(mediaType==='image'?{}:{mediaType})});store.set(sourceId,x);
    }));
  }
  remaining(kind:Kind){return 15-((this.draft[VIDEO_REFERENCE_FIELDS[kind]]||[]) as string[]).reduce((n,id)=>n+(this.sources.get(id)?.duration||0),0)}
  pictures(){return recentPictures(url=>this.request(url))}
  private async describePicture(assetId:string){
    const id=this.pictureId,work=this.work;
    if(!id||!assetId||this.moves?.pictureText)return;
    const data=await this.request('/api/gallery/images/'+encodeURIComponent(assetId)).catch(()=>null);
    const prompt=String(data?.metadata?.positive||'').trim().slice(0,4000);
    if(prompt&&work===this.work&&id===this.pictureId&&!this.moves?.pictureText&&!this.signal.aborted){
      work.moves={...this.moves,pictureText:prompt};this.changed();
    }
  }
  async attach(role:Kind|'sourceId'|'lastSourceId'|'guideSourceId',body:{assetId?:string;dataUrl?:string;name?:string;trimStart?:number;trimEnd?:number}){
    if(!this.canEdit()||!this.owner)return;
    if((role==='sourceId'||role==='lastSourceId')&&this.draft.mode==='text'&&!await this.start('image'))return;
    const ref=Object.hasOwn(VIDEO_REFERENCE_FIELDS,role),kind=ref?role as Kind:'image';
    if(ref&&(this.draft.mode!=='reference'||!canAddVideoReference(this.draft,kind)))throw Error(tr('referenceMultimodalLimit'));
    const length=Number(body.trimEnd)-Number(body.trimStart);
    // (A sound under two seconds is filled up with silence as it is brought in.)
    if(kind!=='image'&&(!(kind==='audio'?length>0:length>=2)||length>this.remaining(kind)||Number(body.trimStart)<0))throw Error(tr('referenceRangeInvalid',{max:this.remaining(kind)}));
    await this.exclusive(async()=>{
      const source=await this.source(this.owner,{...body,...(kind==='image'?{}:{mediaType:kind})});
      if(kind!=='image'&&(source.duration||length)>this.remaining(kind)+.001)throw Error(tr('referenceMultimodalLimit'));
      if(role==='sourceId'&&source.id!==this.pictureId||role==='image'&&!this.pictureId)this.resetMoves();
      this.sources.set(source.id,source);
      if(ref){const key=VIDEO_REFERENCE_FIELDS[kind];this.draft[key]=[...new Set([...((this.draft[key]||[]) as string[]),source.id])]}
      else{
        if(role==='sourceId')followPicture(this.draft,this.recipe,this.sources.get(this.draft.sourceId),source);
        this.draft[role]=source.id;
      }
      if(body.assetId&&source.id===this.pictureId)await this.describePicture(body.assetId);
      this.changed();
    });
  }
  detach(key:'sourceId'|'lastSourceId'|'guideSourceId'){
    if(!this.canEdit())return;
    if(key==='sourceId'){this.resetMoves();followPicture(this.draft,this.recipe,this.sources.get(this.draft.sourceId))}
    this.draft[key]='';byPicture(this.draft,this.recipe);this.changed();
  }
  /** Something sent here from another screen, or the settings of a take used again, begins a new work. */
  async handoff(kind:'image'|'settings'|'video',value:Incoming){
    if(this.locked)return false;
    const next=await this.exclusive(async()=>{
      const env=value.environmentId||this.owner||this.execution;
      if(!env||!this.environments.some(e=>e.id===env))throw Error(tr('savedWorkEnvironmentUnavailable'));
      const work=this.fresh();
      work.sourceEnvironmentId=env;
      let title:string|undefined,picture='';
      if(kind==='video'){
        if(!value.assetId)return;
        const name=title=String(value.name||tr('untitledVideo'));
        work.clip={source:{kind:'asset',assetId:value.assetId},name};
      }else if(kind==='image'){
        const {assetId,sourceId,promptId,fileIndex}=value;
        if(!assetId&&!sourceId&&!(promptId&&Number.isInteger(fileIndex)))return;
        const x=await this.source(env,assetId?{assetId}:sourceId?{sourceId}:{promptId,fileIndex}),rows=this.recipes.filter(r=>r.modes?.includes('image'));
        const r=rows.find(r=>r.id===work.draft.recipeId)||rows.find(ready)||rows.find(r=>r.available)||rows[0];
        if(!r)throw Error(tr('unavailable'));
        title=(x.name||value.name||tr('untitledVideo')).replace(/\.[^./\\]+$/,'');picture=assetId||'';
        const draft=r.id===work.draft.recipeId?work.draft:fresh(r);
        work.draft={...draft,...sizeLikePicture(r,draft,x),mode:'image',sourceId:x.id};
      }else{
        if(!value.settings||typeof value.settings.recipeId!=='string')return;
        work.draft=restoreVideoDraft(value.settings,this.recipes.find(r=>r.id===value.settings?.recipeId));work.random=false;
        Object.assign(work.draft,{prompt:splitCamera(work.draft.prompt).prompt});work.camera=splitCamera(value.settings.prompt).camera;
        await this.restoreSources(work.draft,env,new Map());
      }
      // (What was sent is kept whatever the person says to the notice of H3, which the opened work asks for itself.)
      return {work,title:title?.slice(0,160),picture};
    });
    if(!next||!await this.host.open(next.work,next.title))return false;
    if(next.picture)await this.describePicture(next.picture);
    return true;
  }
  get reason(){
    if(this.uncertain)return tr('networkHelp');
    if(!this.online||this.locked||this.approvalNeeded())return tr(this.busy?'projectBusy':this.loading?'checking':'unavailable');
    return this.setup()||(!this.draft.prompt.trim()?tr('promptRequired'):'');
  }
  private setup(){
    const d=this.draft,id=this.id;
    return videoSetupReason({catalog:{recipes:this.recipes},sceneId:id,source:this.sources.get(d.sourceId),lastSource:this.sources.get(d.lastSourceId),
      guideSource:this.sources.get(d.guideSourceId||'')},{id,settings:d},(key:string)=>this.sources.get(key),tr);
  }
  get progress(){
    return videoProgress({job:this.running||this.job,submitting:this.submitting,canceling:this.canceling,uncertain:this.uncertain,
      loading:this.loading,ready:this.online,reason:this.reason});
  }
  jobEnvironment(id:string){return composerJobEnvironment(this.work,id)}
  private take(job:Take):Clip{
    const file=videoFile(job),env=job.environmentId||this.owner;
    const source={kind:'job',promptId:job.promptId,fileIndex:Math.max(0,videoFileIndex(job,file)),...(env===this.owner?{}:{environmentId:env})};
    return {id:env+':'+job.promptId,name:this.work.takeNames[job.promptId]||job.name||file?.filename||job.promptId,source,sourceInfo:file};
  }
  /** The clip brought in from the Library or from another work. */
  private get brought():Clip|undefined{
    const clip=this.work.clip;
    return clip?{id:'clip:'+(clip.source.assetId||clip.source.promptId),name:clip.name,source:clip.source,sourceInfo:this.clipInfo}:undefined;
  }
  get candidates(){return [...this.jobs.map(j=>this.take(j)),...(this.brought?[this.brought]:[])]}
  get selected():Clip|undefined{
    const job=this.jobs.find(j=>j.promptId===this.work.selectedJobId);
    return job?this.take(job):this.brought;
  }
  jobFor(clip?:Clip){
    const id=clip?.source.promptId;
    return id?[...this.jobs,...(this.clipJob?[this.clipJob]:[])].find(j=>j.promptId===id):undefined;
  }
  get job(){return this.jobFor(this.selected)}
  get file(){return this.selected?.sourceInfo}
  choose(c:Clip){
    const w=this.work,id=c.source.promptId||'';
    const next=c.id===this.brought?.id?'':id;
    if(next!==w.selectedJobId&&this.canEdit()){w.selectedJobId=next;this.changed()}
    this.repaint();
  }
  rename(c:Clip,name:string){
    if(!this.canEdit())return;
    if(c.id===this.brought?.id)this.work.clip={...this.work.clip!,name};else this.work.takeNames={...this.work.takeNames,[c.source.promptId!]:name};
    this.changed();
  }
  remove(c:Clip){
    if(!this.canEdit())return;
    const w=this.work,id=c.source.promptId||'';
    if(c.id===this.brought?.id){w.clip=null;this.clipInfo=this.clipJob=undefined}
    else{w.hiddenJobIds=[...w.hiddenJobIds,id];this.jobs=this.jobs.filter(j=>j.promptId!==id)}
    if(w.selectedJobId===id||!w.selectedJobId)w.selectedJobId=w.clip?'':this.jobs[0]?.promptId||'';
    this.changed();
  }
  // What the last read of the results failed with. It goes away by itself once they can be read again.
  private historyError='';
  async poll(){
    const w=this.work,token=++this.history,current=()=>token===this.history;
    if(!w.environmentId&&!w.jobIds.length)return false;
    try{
      const seen:Take[]=[];
      const page=await creationJobs<Take>(w,async(env,own)=>{
        const data=await this.request(route(env)+'/jobs'+own);
        for(const job of data.items||[])job.environmentId=env;
        if(env===w.environmentId)seen.push(...data.items||[]);
        return data;
      },tr('networkHelp'),current);
      if(!page||!current())return false;
      // The page may close before the answer to a request arrives. The run it started is still this work's.
      if(w.generationUncertain&&!this.submitting&&w.submittedAt){
        const lost=seen.find(j=>!w.jobIds.includes(j.promptId)&&(j.submittedAt||'')>=w.submittedAt&&j.settings?.prompt===this.sent.trim());
        if(lost){this.accept(w,lost,w.environmentId);page.list.set(lost.promptId,lost)}
      }
      const {list,deleted}=page,hidden=new Set(w.hiddenJobIds);
      this.jobs=w.jobIds.slice().reverse().flatMap(id=>hidden.has(id)?[]:list.get(id)??[]);
      this.host.fill(()=>{
        if(deleted.size)w.jobIds=w.jobIds.filter(id=>!deleted.has(id));
        if(!w.clip&&!this.jobs.some(j=>j.promptId===w.selectedJobId))w.selectedJobId=this.jobs[0]?.promptId||'';
      });
      if(deleted.size)this.host.save();
      if(this.error===this.historyError)this.error='';
      this.historyError='';
      return !this.jobs.some(j=>j.connectionError);
    }catch(e){if(current()){this.fail(e);this.historyError=this.error}return false}
    finally{if(current()){this.repaint();this.schedule()}}
  }
  private accept(w:VideoWork,job:Take,env:string){
    rememberComposerJobEnvironment(w,job.promptId,env);
    if(!w.jobIds.includes(job.promptId))w.jobIds=[...w.jobIds,job.promptId];
    Object.assign(w,{generationUncertain:false,selectedJobId:job.promptId});
    this.changed();
  }
  async run(){
    if(this.reason||this.unfit)return;
    await this.exclusive(async()=>{
      const w=this.work,env=w.environmentId;
      if(!await this.refresh()||w!==this.work||env!==w.environmentId||this.running||!await this.authorize(w.draft))return;
      this.approved=w;
      const issue=this.setup();
      if(issue||!this.online)throw Error(issue||tr('unavailable'));
      const body=composerExecutionRequest(w,{settings:{...w.draft,prompt:this.sent},random:w.random,sourceEnvironmentId:this.owner});
      this.submitting=true;w.generationUncertain=true;w.submittedAt=new Date().toISOString();this.host.save(true);
      try{
        const reply=await this.request(route(env)+'/generate',body),job:Take=reply.job||reply,id=job.promptId||reply.prompt_id;
        if(!validId(id))throw Error(tr('networkHelp'));
        const take={...job,promptId:id,environmentId:env,status:job.status||'queued'};
        this.jobs=[take,...this.jobs];this.accept(w,take,env);
      }catch(e){
        if(this.signal.aborted)return;
        if(requestRefused(e))w.generationUncertain=false;
        this.host.save();
        throw w.generationUncertain?Error(tr('networkHelp')):e;
      }finally{if(w===this.work)this.submitting=false}
    });
    await this.poll();
  }
  async reconnect(){
    if(!this.uncertain||this.loading||this.submitting)return;
    if(await this.refresh()&&this.online&&await this.poll()&&this.uncertain){this.work.generationUncertain=false;this.changed()}
  }
  async stop(){
    const id=this.running?.promptId;if(!id||this.canceling)return;
    this.canceling=true;this.repaint();
    try{await this.request(route(this.jobEnvironment(id)).replace(/\/video$/,'')+'/cancel',{promptId:id});await this.poll()}
    finally{this.canceling=false;this.repaint()}
  }
  async release(){await this.exclusive(()=>this.request(route(this.execution)+'/memory/release',{}))}
  /** The Library's number of the video on the stage; one that is not there yet is put there. */
  private async asset(){
    const c=this.selected,src=c?.source;if(!c||!src)return;
    const {assetId}=src.assetId?src:await this.request(route(src.environmentId||this.owner)+'/jobs/'+encodeURIComponent(src.promptId!)+'/asset',{fileIndex:src.fileIndex});
    return this.selected?.id===c.id?assetId as string|undefined:undefined;
  }
  async showInLibrary(){
    const id=await this.asset();
    if(id)this.ctx.navigate?.('assets','videos?asset='+encodeURIComponent(id));
  }
  async finish(leaving:()=>void){
    const leaf=videoEditorAssetLeaf(await this.asset());
    if(!leaf)return;
    leaving();this.ctx.navigate?.('edit',leaf);
  }
  private storageRead=0;
  async disks(){
    const token=++this.storageRead,d=this.draft;
    const roles:Record<string,string>={primary:'diffusion_models',secondary:'diffusion_models',textEncoder:'text_encoders',projection:'text_encoders',vae:'vae',audioVae:'vae',videoDecoder:'vae'};
    const models=[...Object.entries(d.models).filter(([k,v])=>v&&roles[k]).map(([k,name])=>({role:roles[k],name})),...d.loras.map(l=>({role:'loras',name:l.name}))];
    const data=await this.request(route(this.execution)+'/storage',{models});
    if(token===this.storageRead&&d===this.draft)return data.models?.filter((m:{mediaType:string})=>m.mediaType==='hdd').map((m:{name:string})=>m.name) as string[];
  }
  private thinking?:AbortController;
  private readerId='';
  get working(){return !!this.thinking}
  cancel(){
    this.thinking?.abort();this.thinking=undefined;
    stopReading(this.ctx.fetcher||fetch,this.readerId);this.readerId='';this.repaint();
  }
  /** Who thinks up the ideas and splits the line by seconds: a connected AI, or the one of this computer. */
  writers:{id:string;name?:string}[]=[];
  writer='local';
  /** Belongs to the screen, not to one work: opening a work must not call the question off. */
  async readWriters(signal:AbortSignal){
    this.writers=(await this.request('/api/video/moves/status',undefined,signal)).paid||[];
    const saved=this.ctx.storage?.getItem(writerKey);
    this.writer=saved==='local'||this.writers.some(w=>w.id===saved)?saved!:this.writers[0]?.id||'local';this.repaint();
  }
  chooseWriter(id:string){
    this.writer=id;
    try{this.ctx.storage?.setItem(writerKey,id)}catch{this.storageError=true}
    this.repaint();
  }
  get moves(){return this.work.moves as {line?:string;pictureText?:string;given?:string;plan?:MovePlan|null}|undefined}
  get plan(){const p=this.moves?.plan;return p?.prompt===this.draft.prompt?p:undefined}
  /** What the person wrote. While it is split into moves, what is sent is the text of the moves. */
  get words(){return this.plan&&this.moves?.line||this.draft.prompt}
  write(text:string){
    const m=this.moves;
    this.draft.prompt=m?.plan&&text===m.line?m.plan.prompt:text;this.changed();
  }
  /** One sentence again. What was read from the picture stays. */
  gather(){
    if(!this.plan||!this.canEdit())return;
    this.draft.prompt=this.words;this.work.moves={...this.moves,plan:null};this.changed();
  }
  /** The text the model receives. The moves carry the camera themselves. */
  get sent(){return videoWorkPrompt(this.work)}
  /** Being sent, and the words are put into English first. */
  get translating(){return this.submitting&&goesInEnglish(this.sent)}
  get camera(){return this.work.camera||this.plan?.camera||''}
  // The moves carry their times and the camera in the text, so another length or camera writes it again, without any AI.
  get unfit(){
    const p=this.plan,upTo=(seconds:number)=>Math.min(20,seconds);
    return !!p&&(upTo(p.seconds)!==upTo(this.draft.frames/this.draft.fps)||p.camera!==this.camera);
  }
  private fitting?:number;
  private fit(){
    clearTimeout(this.fitting);
    if(this.unfit)this.fitting=window.setTimeout(()=>void this.motion('',undefined,true).catch(this.fail),350);
  }
  get pictureId(){return this.draft.mode==='reference'?this.draft.referenceSourceIds?.[0]:this.draft.mode==='image'?this.draft.sourceId:''}
  resetMoves(){
    const original=this.moves?.line;
    if(this.plan&&original)this.draft.prompt=original;
    this.work.moves=null;
  }
  setDescription(text:string){
    if(!this.canEdit()||this.working)return;
    this.work.moves={...this.moves,[this.pictureId?'pictureText':'given']:text.slice(0,4000)};
    this.changed();
  }
  async motion(line:string,index?:number,refit=false){
    if(!this.canEdit()||this.working)return;
    const brain=this.writer;
    if(!refit&&!line.trim()||line.length>600)throw Error(tr(line.trim()?'promptTooLong':'promptRequired'));
    const own=this.thinking=new AbortController(),work=this.work,d=this.draft,before=d.prompt;
    const api=(suffix:string,body:object)=>this.request('/api/video/moves'+suffix,body,own.signal);
    const old=this.moves,way=d.mode==='text'?'text':'picture',seconds=d.frames/d.fps,id=this.pictureId;
    const current=()=>!own.signal.aborted&&this.work===work&&this.draft===d&&d.prompt===before&&this.pictureId===id&&seconds===d.frames/d.fps&&this.canEdit();
    let failed=false;
    this.repaint();
    try{
      let plan=this.plan,picture=old?.pictureText||'';
      if(index!==undefined||refit){
        if(!plan)return;
        const moves=plan.moves.slice();
        let after=plan.after;
        if(index!==undefined){
          if(!moves[index])return;
          const result=await api('/line',{ko:line.trim(),has:plan.has,brain,first:plan.first,moves:moves.map(({en})=>({en})),index});
          if(!current())return;
          moves[index]={en:result.en,ko:result.ko,extra:result.extra};after=result.after||after;
        }
        const params={camera:this.camera,scene:plan.scene,first:plan.first,moves,after,sounds:plan.sounds,seconds};
        const result=await api('/compose',params);
        plan={...plan,...params,prompt:result.prompt,times:result.times};
      }else{
        if(way==='picture'){
          if(!id||!this.sources.has(id))throw Error(tr('referenceMissing'));
          if(!picture.trim()){
            const reader=imageReader(this.ctx.fetcher||fetch,own.signal,value=>this.readerId=value);
            const state=await reader.status(this.owner);
            if(!current())return;
            const result=await reader.analyze(this.owner,id,'en',reader.analysisModel(state));
            if(!current())return;
            picture=(result.analysis?.prompt||'').trim().slice(0,4000);
            if(!picture)throw Error(tr('referenceMissing'));
            work.moves={...old,pictureText:picture};this.changed();
          }
        }
        plan=await api('',{way,line:line.trim(),brain,seconds,camera:this.camera||'fixed',...(way==='picture'?{picture}:{given:old?.given||''})});
      }
      if(!current())return;
      if(!plan?.prompt?.trim()||plan.prompt.length>16000||!Array.isArray(plan.moves))throw Error(tr('unavailable'));
      work.moves={...old,...(picture?{pictureText:picture}:{}),plan,way,line:index===undefined&&!refit?line:old?.line||''};
      d.prompt=plan.prompt;this.changed();
    }catch(error){failed=true;throw error}
    // Turned again while this one was being written: the answer was dropped, so the moves are fitted once more.
    finally{if(this.thinking===own)this.cancel();if(!failed)this.fit()}
  }
}
