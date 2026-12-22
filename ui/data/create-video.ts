import {reportEngineError} from '../../shared/comfy-engine.js';
import {VideoProjects,blank,videoText as tr,route,type Project,type Clip,type Draft,type Media,type Take} from './video-projects.ts';
import {videoComposerCatalog,videoModelChoices,selectVideoModelChoice} from '../../shared/composer-video-models.js';
import {resetVideoSources,restoreVideoDraft,videoRecipeDraft} from '../../shared/composer-video-settings.js';
import {videoAuthoringFingerprint} from '../../shared/composer-video-project-state.js';
import {videoSetupReason} from '../../shared/video-setup.js';
import {isReadOnlyVideoProject,videoArchiveItems} from '../../shared/video-archive.js';
import {isH3VideoRecipe} from '../../shared/composer-video-recipe-family.js';
import {matchingVideoPreset,videoPresetDraft,videoPresetRecipe,fetchVideoPresets,sendVideoPreset} from '../../shared/video-presets.js';
import {valid,path} from '../../shared/video-notice.js';
import {VIDEO_REFERENCE_FIELDS,canAddVideoReference} from '../../shared/video-references.js';
import {videoFile,videoFileIndex,safeVideoAudioUrl} from '../../shared/video-media.js';
import {recentPictures} from './creation-context.ts';
import {libraryHasResult,withoutDeletedOutputs} from '../../shared/create-library-check.js';
import {resolveVideoExecution} from '../../shared/composer-video-execution.js';
import {imageReader,stopReading} from './image-reader.ts';
import {createLoraSource} from './create-loras.ts';

type Recipe=NonNullable<Parameters<typeof restoreVideoDraft>[1]>&{
  name:string;models?:Record<string,string[]>;supportsLastFrame?:boolean;limits?:Record<string,{min:number;max:number;step:number}>;
  decodingProfiles?:{id:string;name:string}[];audioSupport?:{available:boolean};samplers?:string[]
};
type Source=Media&{id:string;name?:string};
export type Preset={id:string;name:string;primary:string;recipes:string[];steps:number|null;sampler:string;loras:{name:string;strengthModel:number;strengthClip?:number;phase?:string}[]};
type MovePlan={prompt:string;camera:string;scene:unknown;first:unknown;sounds:unknown;after:unknown;has:unknown;times?:unknown;moves:{en:string;ko:string;extra?:unknown}[]};
type Receipt={version:string;acknowledged:boolean;licenseUrl:string;requestUrl:string};
type Kind=keyof typeof VIDEO_REFERENCE_FIELDS;
const refKeys=Object.entries(VIDEO_REFERENCE_FIELDS) as [Kind,string][];
type Incoming={assetId?:string;sourceId?:string;promptId?:string;fileIndex?:number;environmentId?:string;name?:string;settings?:Draft};
const catalogKey='awiw.composer.video.catalog.v1';
const fresh=(r:Recipe)=>restoreVideoDraft({...r.defaults,recipeId:r.id,mode:r.modes?.includes('text')?'text':r.modes?.[0]||'text'},r);
const ready=(r:Recipe)=>videoModelChoices(r,fresh(r)).current.ready;
const initial=(rows:Recipe[])=>{
  return rows.find(r=>r.id==='fasth3-omni'&&ready(r))||rows.find(ready)||rows.find(r=>r.available)||rows[0];
};
const item=(value:{project?:Project}|Project):Project=>('project' in value?value.project:value) as Project;

export class VideoSession extends VideoProjects {
  /** The model list has been answered for this work, with models or without. Until then a screen does not say that something is missing. */
  asked=false;
  recipes:Recipe[]=[];presets:Preset[]=[];samplers:string[]=[];loras:string[]=[];online=false;outputRoot='';
  get recipe(){return this.recipes.find(r=>r.id===this.draft.recipeId)}
  get loraSource(){return createLoraSource(()=>this.draft,()=>this.execution,()=>[this.draft.models.primary,this.draft.models.secondary].filter(Boolean),this.ctx.fetcher||fetch,this.signal,tr('unavailable'))}
  sources=new Map<string,Source>();
  jobs:Take[]=[];
  selected?:Clip;
  private hidden=new Set<string>();
  others:Clip[]=[];
  private railKey='';
  private railChecked=0;
  private pollTimer?:number;
  private polling=false;
  private choices=new Map<string,Pick<Parameters<typeof videoRecipeDraft>[1],'models'|'input'|'decodingProfileId'>>();
  uncertain=false;
  override get locked(){return this.uncertain||super.locked}
  async reconnect(){
    if(!this.uncertain||super.locked||this.polling)return;
    await this.exclusive(()=>this.refresh());
    if(this.online&&await this.poll()){
      this.uncertain=false;this.error='';this.repaint();
    }
  }
  private stamp=0;
  private approved?:Project;
  notice?:Receipt;
  private decide?:(consent:boolean)=>void;
  approvalNeeded(){return !this.readOnly&&isH3VideoRecipe({id:this.draft.recipeId})&&this.approved!==this.project}
  protected writable(){return super.writable()&&!this.approvalNeeded()}
  canEdit(){return super.canEdit()&&!this.approvalNeeded()}
  consent(answer:boolean){this.decide?.(answer)}
  private async authorize(draft:Draft){
    if(!isH3VideoRecipe({id:draft.recipeId}))return true;
    const license:Receipt=await this.request(path);
    if(!valid(license))throw Error(tr('connectionError'));
    if(license.acknowledged)return true;
    this.notice=license;this.repaint();
    const approved=await new Promise<boolean>(resolve=>this.decide=resolve);
    this.notice=undefined;this.decide=undefined;this.repaint();
    if(!approved)return false;
    const result=await this.request(path,{version:license.version,acknowledged:true});
    return !!valid(result)&&result.acknowledged&&result.version===license.version;
  }
  async review(){
    if(await this.authorize(this.draft)){this.approved=this.project;this.changed()}
  }
  private catalog(data:Record<string,unknown>){
    const catalog=videoComposerCatalog(data);
    this.samplers=catalog.options?.samplers||[];
    this.outputRoot=catalog.options?.output?.root||'';this.recipes=catalog.recipes;this.loras=catalog.options?.loras||catalog.loras||[];
  }
  async refresh(){
    const previous=this.execution;
    await this.environmentsList();
    if(!this.execution){this.online=false;this.asked=!this.loading;return}
    if(previous!==this.execution){this.recipes=[];this.loras=[];this.online=this.asked=false}
    let data;
    try{data=await this.request(route(this.execution)+'/catalog')}
    catch(error){this.online=false;if(reportEngineError(this.execution,error))return;throw error}
    finally{this.asked=!this.loading} // the first opening is answered once its work is on show (start)
    this.catalog(data);this.online=true;
    if(!this.loading&&this.transient&&!this.draft.recipeId){
      const r=initial(this.recipes);
      if(r){
        const clean=!this.dirty;
        this.initializeRecipe(r);
        if(clean)this.resetBase();
        if(this.approvalNeeded()&&await this.authorize(this.draft))this.approved=this.project;
        this.changed();
      }
    }
    try{this.ctx.storage?.setItem(catalogKey,JSON.stringify({environmentId:this.execution,catalog:data}))}catch{this.storageError=true}
  }
  async start(params:URLSearchParams){
    try{
      try{const known=JSON.parse(this.ctx.storage?.getItem(catalogKey)||'null');if(known?.environmentId&&known.environmentId===this.saved.generationEnvironmentId){this.execution=known.environmentId;this.catalog(known.catalog)}}catch{this.storageError=true}
      const query=params.get('project');
      const resume=this.ctx.restoreCurrent&&!query&&params.get('newWork')!=='1';
      const env=this.saved.environmentId||'';
      const id=query||resume&&this.saved.projectRefs[env]?.id;
      const presets=this.readPresets().catch(this.fail);
      const list=id?this.listAll().catch(this.fail):Promise.resolve();
      await Promise.all([this.refresh().catch(this.fail),list,presets]);
      this.signal.throwIfAborted();
      const error=this.error;
      if(id&&this.summaries.some(p=>p.id===id))await this.load(id);
      else {
        const d=restoreVideoDraft(resume?this.saved.draft:undefined);
        if(params.get('newWork')==='1')d.prompt=(params.get('idea')||'').trim().slice(0,2000);
        await this.activate(blank(d,undefined,resume?this.saved.random:true),this.execution);
        if(resume)this.edited=!!this.saved.edited;
        if(id)this.error=tr('savedWorkEnvironmentUnavailable');
        if(d.prompt)this.changed();
      }
      this.error||=error;
    }catch(e){this.fail(e)}
    finally{this.loading=false;this.asked=true;this.repaint()}
    if(this.signal.aborted)return;
    await this.poll();
    this.pollTimer=window.setInterval(()=>{if(!document.hidden)void this.poll()},this.ctx.pollMs||2000);
    this.ctx.watch?.(()=>{if(!this.locked)void this.exclusive(()=>this.refresh()).catch(this.fail)},this.signal);
  }
  private initializeRecipe(r:Recipe){
    this.scene.settings={...fresh(r),prompt:this.draft.prompt,negativePrompt:this.draft.negativePrompt};
  }
  protected async activate(p:Project,env:string,restore=false){
    this.followRun=undefined;this.cancel();this.stamp++;this.selected=undefined;this.jobs=[];this.others=[];this.railKey='';this.hidden.clear();this.sources.clear();this.approved=undefined;
    this.choices.clear();this.select(p,env,restore);
    if(!this.readOnly){
      const r=initial(this.recipes);
      if(this.transient&&!this.draft.recipeId&&r)this.initializeRecipe(r);
      else this.scene.settings=restoreVideoDraft(this.draft,this.recipe);
      if(!restore||!this.dirty||!this.saved.recovery[env+':'+p.id])this.resetBase();
      if(this.approvalNeeded()&&await this.authorize(this.draft))this.approved=this.project;
      await this.restoreSources(this.draft,env,this.sources);
      const track=p.audioTrack;
      if(track&&!track.sourceInfo?.duration)await this.audio(track.source,track.sourceInfo?.revision);
    }
    this.selected=this.items.find(c=>c.id===this.clipId)||this.items[0]||this.candidates.find(c=>c.source.promptId===this.scene.selectedCandidateId);
    if(!this.selected&&this.project.run?.status==='running')this.followRun=this.project.run.id;
    this.repaint();
  }
  async changeModel(id:string,preset?:Preset,mode?:string){
    const r=this.recipes.find(r=>r.id===(preset?videoPresetRecipe(preset,id):id));
    if(!r||this.readOnly||this.locked||this.conflict)return false;
    this.ctx.workControls?.invalidate();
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
      if(!await this.authorize(next))return false;
      if(d.recipeId&&r!==this.recipe){
        const {models,decodingProfileId,mode,sourceId,lastSourceId,referenceSourceIds,referenceVideoSourceIds,referenceAudioSourceIds,guideSourceId,refImageSize}=d;
        this.choices.set(key(d.recipeId),structuredClone({models,decodingProfileId,input:{mode,sourceId,lastSourceId,referenceSourceIds,referenceVideoSourceIds,referenceAudioSourceIds,guideSourceId,refImageSize}}));
      }
      const picture=next.mode==='reference'?next.referenceSourceIds?.[0]:next.sourceId;
      if(d.mode!==next.mode||this.pictureId!==(picture||'')){
        if(this.plan&&this.moves?.line)next.prompt=this.moves.line;
        this.scene.moves=null;
      }
      this.approved=this.project;this.scene.settings=next;this.changed();return true;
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
  private async source(env:string,body:object):Promise<Source>{
    const data=await this.request(route(env)+'/sources',body);const value=data.source||data;
    if(!value.id)throw Error(tr('referenceMissing'));return value;
  }
  private async restoreSources(d:Draft,env:string,store:Map<string,Source>){
    const ids:[string,Kind][]=[...[d.sourceId,d.lastSourceId,d.guideSourceId].filter(Boolean).map(id=>[id!,'image'] as [string,Kind]),
      ...refKeys.flatMap(([kind,key])=>((d[key]||[]) as string[]).map(id=>[id,kind] as [string,Kind]))];
    await Promise.all(ids.map(async([sourceId,mediaType])=>{
      const x=await this.source(env,{sourceId,...(mediaType==='image'?{}:{mediaType})});store.set(sourceId,x);
    }));
  }
  remaining(kind:Kind){return 15-((this.draft[VIDEO_REFERENCE_FIELDS[kind]]||[]) as string[]).reduce((n,id)=>n+(this.sources.get(id)?.duration||0),0)}
  pictures(favorite:boolean){return recentPictures(url=>this.request(url),favorite)}
  private async describePicture(assetId:string){
    const id=this.pictureId,scene=this.scene;
    if(!id||!assetId||this.moves?.pictureText)return;
    const data=await this.request('/api/gallery/images/'+encodeURIComponent(assetId)).catch(()=>null);
    const prompt=String(data?.metadata?.positive||'').trim().slice(0,4000);
    if(prompt&&scene===this.scene&&id===this.pictureId&&!this.moves?.pictureText&&!this.signal.aborted){
      scene.moves={...this.moves,pictureText:prompt};this.changed();
    }
  }
  async attach(role:Kind|'sourceId'|'lastSourceId'|'guideSourceId',body:{assetId?:string;dataUrl?:string;name?:string;trimStart?:number;trimEnd?:number}){
    if(!this.canEdit()||!this.owner)return;
    const ref=Object.hasOwn(VIDEO_REFERENCE_FIELDS,role),kind=ref?role as Kind:'image';
    if(ref&&(this.draft.mode!=='reference'||!canAddVideoReference(this.draft,kind)))throw Error(tr('referenceMultimodalLimit'));
    const length=Number(body.trimEnd)-Number(body.trimStart);
    if(kind!=='image'&&(!(length>=2)||length>this.remaining(kind)||Number(body.trimStart)<0))throw Error(tr('referenceRangeInvalid',{max:this.remaining(kind)}));
    await this.exclusive(async()=>{
      const source=await this.source(this.owner,{...body,...(kind==='image'?{}:{mediaType:kind})});
      if(kind!=='image'&&(source.duration||length)>this.remaining(kind)+.001)throw Error(tr('referenceMultimodalLimit'));
      if(role==='sourceId'&&source.id!==this.pictureId||role==='image'&&!this.pictureId)this.resetMoves();
      this.sources.set(source.id,source);
      if(ref){const key=VIDEO_REFERENCE_FIELDS[kind];this.draft[key]=[...new Set([...((this.draft[key]||[]) as string[]),source.id])]}
      else this.draft[role]=source.id;
      if(body.assetId&&source.id===this.pictureId)await this.describePicture(body.assetId);
      this.changed();
    });
  }
  async handoff(kind:'image'|'settings'|'video',value:Incoming){
    if(this.locked)return false;
    return this.exclusive(async()=>{
      await this.flush();
      const env=value.environmentId||this.owner||this.execution;
      if(!env||!this.environments.some(e=>e.id===env))throw Error(tr('savedWorkEnvironmentUnavailable'));
      let draft=resetVideoSources(this.draft),name=value.name||tr('untitledVideo');
      const extra:{timeline?:Clip[]}={};
      if(kind==='video'){
        if(!value.assetId)return false;
        // An imported clip has no starting picture. Prefer a runnable text recipe
        // for an untouched draft, without changing a user's choice or a saved project.
        if(this.transient&&!this.dirty&&!this.edited&&this.recipe===initial(this.recipes)){
          const text=this.recipes.filter(r=>r.modes?.includes('text'));
          const model=text.find(ready)||text.find(r=>r.available);
          if(model)draft=fresh(model);
        }
        extra.timeline=[{id:'clip-'+crypto.randomUUID(),name,source:{kind:'asset',assetId:value.assetId},trimStart:0,trimEnd:null}];
      }else if(kind==='image'){
        const {assetId,sourceId,promptId,fileIndex}=value;
        if(!assetId&&!sourceId&&!(promptId&&Number.isInteger(fileIndex)))return false;
        const x=await this.source(env,assetId?{assetId}:sourceId?{sourceId}:{promptId,fileIndex});
        const rows:Recipe[]=env===this.execution?this.recipes:videoComposerCatalog(await this.request(route(env)+'/catalog')).recipes;
        const r=rows.find(r=>r.id===draft.recipeId&&r.modes?.includes('image'))||rows.find(r=>r.available&&r.modes?.includes('image'))||rows.find(r=>r.modes?.includes('image'));
        if(!r)throw Error(tr('unavailable'));
        name=(x.name||name).replace(/\.[^./\\]+$/,'');
        draft={...(env===this.owner&&r.id===draft.recipeId?draft:fresh(r)),mode:'image',sourceId:x.id,prompt:'',negativePrompt:''};
      }else{
        if(!value.settings||typeof value.settings.recipeId!=='string')return false;
        draft=restoreVideoDraft(value.settings,this.recipes.find(r=>r.id===value.settings?.recipeId));
        await this.restoreSources(draft,env,new Map());
      }
      if(!await this.authorize(draft))return false;
      const data=await this.request(route(env)+'/projects',this.bound(env,{draft,name:name.slice(0,160),random:kind!=='settings',...extra}));
      await this.activate(item(data),env);
      if(kind==='image'&&value.assetId)await this.describePicture(value.assetId);
      return true;
    });
  }
  async audio(source:{kind:string;assetId?:string;uploadId?:string},revision?:string){
    const data=await this.request(route(this.owner)+'/audio/probe',{source,...(revision?{sourceRevision:revision}:{})});
    const info=data.sourceInfo||data;
    if(!safeVideoAudioUrl(info.url)||revision&&info.revision!==revision)throw Error(tr('unavailable'));
    this.project.audioTrack={...(revision?this.project.audioTrack:{}),source,sourceInfo:info};
  }
  async uploadAudio(body:object){
    const data=await this.request(route(this.owner)+'/audio/sources',body);
    if(!safeVideoAudioUrl(data.sourceInfo?.url))throw Error(tr('unavailable'));
    this.project.audioTrack={source:data.source,sourceInfo:data.sourceInfo};
  }
  get reason(){
    const d=this.draft;
    if(this.uncertain)return tr('networkHelp');
    if(!this.online||this.locked||this.readOnly||this.approvalNeeded())return tr(this.busy?'projectBusy':this.loading?'checking':'unavailable');
    if(this.conflict)return tr('saveConflict');
    return this.setup()||(!d.prompt.trim()?tr('promptRequired'):'');
  }
  private setup(){const d=this.draft;return videoSetupReason({catalog:{recipes:this.recipes},sceneId:this.scene.id,source:this.sources.get(d.sourceId),
      lastSource:this.sources.get(d.lastSourceId),guideSource:this.sources.get(d.guideSourceId||'')},this.scene,(id:string)=>this.sources.get(id),tr)}
  get progress(){return resolveVideoExecution({project:this.project,jobs:this.jobs,selected:this.job,loading:this.loading,ready:this.online,reason:this.reason})}
  private fromJob=(job:Take)=>{
    const file=videoFile(job);
    return {kind:'job',promptId:job.promptId,fileIndex:Math.max(0,videoFileIndex(job,file)),...(job.environmentId&&job.environmentId!==this.owner?{environmentId:job.environmentId}:{})};
  };
  get items():Clip[]{
    if(!this.readOnly)return this.project.timeline;
    return videoArchiveItems(this.project,{sourceForCandidate:this.fromJob}) as Clip[];
  }
  private clips(jobs:Take[]){
    const results=new Map<string,Clip>();
    for(const job of jobs){
      const source=this.fromJob(job),id=this.sourceKey(source);
      if(results.has(id)||this.hidden.has(job.promptId)||this.project.hiddenJobIds.includes(job.promptId))continue;
      const name=this.project.clipNames.find(n=>this.sourceKey(n.source)===id)?.name||job.name||videoFile(job)?.filename||job.promptId;
      results.set(id,{id,name,source,sourceInfo:videoFile(job)});
    }
    return Array.from(results.values());
  }
  get candidates(){return this.clips(this.project.scenes.flatMap(s=>s.candidates||[]))}
  private refreshOthers(){
    if(this.readOnly)return;
    const own=new Set(this.candidates.map(c=>c.id));
    const recent=this.jobs.filter(j=>j.status==='complete'&&videoFile(j)&&!own.has(this.sourceKey(this.fromJob(j))))
      .sort((a,b)=>(b.finishedAt||b.createdAt||'').localeCompare(a.finishedAt||a.createdAt||''));
    const clips=this.clips(recent).slice(0,24);
    const key=JSON.stringify(clips.map(c=>[c.id,c.sourceInfo?.url,this.jobFor(c)?.finishedAt]));
    if(key===this.railKey&&Date.now()-this.railChecked<30000)return;
    if(key!==this.railKey)this.others=[];
    this.railKey=key;
    this.railChecked=Date.now();
    const stamp=this.stamp;
    // Check the indexed Library as one batch. Never show the Comfy download cache as proof of ownership.
    void Promise.all(clips.map(c=>libraryHasResult(this.ctx.fetcher||fetch,c.sourceInfo,this.jobFor(c)?.finishedAt))).then(alive=>{
      if(stamp!==this.stamp||this.signal.aborted||this.railKey!==key)return;
      this.others=clips.filter((_,i)=>alive[i]);this.repaint();
    });
  }
  jobFor(clip?:Clip){
    const src=clip?.source;
    return src?.kind==='job'?[...this.jobs,...this.project.scenes.flatMap(s=>s.candidates||[])].find(j=>j.promptId===src.promptId&&(j.environmentId||this.owner)===(src.environmentId||this.owner)):undefined;
  }
  get job(){return this.jobFor(this.selected)}
  get file():Media|undefined{return this.selected?.sourceInfo?.url?this.selected.sourceInfo:videoFile(this.job)}
  choose(c:Clip){
    this.followRun=undefined;this.selected=c;this.clipId=c.id;
    if(this.canEdit()&&this.scene.candidates?.some(j=>this.sourceKey(this.fromJob(j))===this.sourceKey(c.source))){
      this.scene.selectedCandidateId=c.source.promptId;this.changed();
    }
    this.repaint();
  }
  place(){
    const c=this.selected;if(!c||this.readOnly||!this.file)return;
    const old=this.project.timeline[0];
    if(old&&this.sourceKey(old.source)===this.sourceKey(c.source))return old;
    const clip={...c,id:'clip-'+crypto.randomUUID(),sourceInfo:this.file,trimStart:0,trimEnd:null};
    this.project.timeline=[clip];this.clipId=clip.id;this.selected=clip;this.changed();return clip;
  }
  async poll(){
    if(this.transition||this.polling||!this.owner||this.signal.aborted)return;
    this.polling=true;
    const p=this.project,token=this.stamp,epoch=p.revision;
    try{
      const envs=new Set([this.owner,this.execution,...p.scenes.flatMap(x=>(x.candidates||[]).map(j=>j.environmentId||this.owner))].filter(Boolean));
      const removed=new Set<string>();let healthy=true;
      const tasks=[...envs].map(async env=>{
        try{
          const data=await this.request(route(env)+'/jobs');
          if(!Array.isArray(data?.items))throw Error(tr('networkHelp'));
          return withoutDeletedOutputs(data.items,removed).map((j:Take)=>({...j,environmentId:j.environmentId||env}));
        }catch(e){healthy=false;this.fail(e);return this.jobs.filter(j=>j.environmentId===env)}
      });
      const [lists,reply]=await Promise.all([Promise.all(tasks),this.transient?null:this.request(this.target())]);
      if(token!==this.stamp||this.transition||this.signal.aborted||epoch!==p.revision)return;
      this.jobs=lists.flat();this.hidden=removed;
      if(reply){
        const updated=item(reply);
        if(updated.id===p.id&&updated.revision>=epoch){
          if(updated.revision!==epoch&&!this.dirty&&!this.busy&&!this.followRun){
            if(isReadOnlyVideoProject(updated)||videoAuthoringFingerprint(p)!==videoAuthoringFingerprint(updated)){
              this.conflict=true;this.error=tr('saveConflict');this.repaint();return;
            }
          }
          this.receiveRun(updated,this.dirty);
        }else healthy=false;
      }
      this.refreshOthers();
      this.repaint();
      return healthy&&!!reply&&!this.jobs.some(j=>j.connectionError);
    }catch(e){this.fail(e)}finally{this.polling=false}
  }
  // Follow only this submission. Choosing any take, even during a poll, ends the follow.
  private followRun?:string;
  private receiveRun(remote:Project,preserveRevision=false){
    const run=this.followRun,clean=run&&!this.dirty;
    this.merge(remote,preserveRevision);
    if(!run||this.readOnly)return;
    if(remote.run?.id!==run){this.followRun=undefined;return}
    if(!this.busy)this.followRun=undefined;
    const scene=remote.scenes.find(row=>row.id===this.scene.id);
    const take=scene?.candidates.find(job=>job.runId===run&&job.promptId===scene.selectedCandidateId);
    if(!take||['failed','canceled','interrupted'].includes(take.status))return;
    const id=this.sourceKey(this.fromJob(take)),clip=this.candidates.find(c=>c.id===id);
    // A queued take has no files yet. The playable file can have a different index on completion.
    if(!clip||this.selected?.id===clip.id&&this.selected.sourceInfo?.url===clip.sourceInfo?.url)return;
    this.scene.selectedCandidateId=take.promptId;
    this.selected=clip;this.clipId=clip.id;
    if(clean)this.resetBase();
  }
  async run(){
    if(this.reason)return;
    await this.exclusive(async()=>{
      const env=this.execution;await this.refresh();
      if(env!==this.execution||!this.recipe||!await this.authorize(this.draft))return;
      this.approved=this.project;
      const issue=this.setup();
      if(issue)throw Error(issue);
      await this.flush(this.transient&&!this.dirty);this.signal.throwIfAborted();
      try{
        const response=item(await this.request(this.target('/generate'),this.bound(env,{revision:this.project.revision,sceneIds:[this.scene.id],executionEnvironmentId:env})));
        if(response?.id!==this.project.id||!Number.isInteger(response.revision)||response.revision<this.project.revision)throw Error(tr('networkHelp'));
        this.followRun=response.run?.id;this.receiveRun(response);
      }catch(e){
        const status=(e as {statusCode?:number}).statusCode;
        if(!status||status<400||status>=500){this.uncertain=true;throw Error(tr('networkHelp'))}
        throw e;
      }
    });
    await this.poll();
  }
  async command(action:'stop'|'cancel'|'release'|'resave',id=''){
    await this.exclusive(async()=>{
      if(action==='release'){await this.request(route(this.execution)+'/memory/release',{});return}
      if(action==='resave'){
        await this.flush();
        this.merge(item(await this.request(this.target('/exports/'+encodeURIComponent(id)+'/save'),{revision:this.project.revision})));return;
      }
      if(action==='cancel'){this.merge(item(await this.request(this.target('/exports/'+encodeURIComponent(id)+'/cancel'),{})));return}
      if(['running','stopping'].includes(this.project.run?.status||''))this.merge(item(await this.request(this.target('/stop'),{})));
      else if(this.job)await this.request(route(this.job.environmentId||this.owner).replace(/\/video$/,'')+'/cancel',{promptId:this.job.promptId});
    });
  }
  async remove(c:Clip){
    if(!this.canEdit())return;
    const promptId=c.source.promptId!,k=this.sourceKey(c.source);
    const scene=this.project.scenes.find(row=>row.candidates?.some(j=>this.sourceKey(this.fromJob(j))===k));
    if(!scene)return;
    if(this.items.some(v=>this.sourceKey(v.source)===k))throw Error(tr('takeLinked'));
    await this.exclusive(async()=>{
      await this.flush();
      const reply=await this.request(this.target('/takes/remove'),{revision:this.project.revision,sceneId:scene.id,promptId});
      const p=item(reply);
      if(!p.hiddenJobIds?.includes(promptId))throw Error(tr('removeNeedsUpdate'));
      const approved=this.approved===this.project;
      this.select(p,this.owner);if(approved)this.approved=p;
      if(this.selected&&this.sourceKey(this.selected.source)===k)this.selected=undefined;
    });
  }
  get selectedAssetId(){
    const source=this.selected?.source;
    if(source?.kind==='asset')return source.assetId;
    const job=this.job;
    if(source?.kind!=='job'||job?.status!=='complete'||source.fileIndex==null)return;
    const registration=job.assetRegistrations?.[source.fileIndex];
    if(registration?.status==='complete')return registration.assetId;
  }
  async asset(){
    const src=this.selected?.source;if(!src)return;
    const data=src.assetId?src:await this.request(route(src.environmentId||this.owner)+'/jobs/'+encodeURIComponent(src.promptId!)+'/asset',{fileIndex:src.fileIndex});
    if(data.assetId&&this.selected?.source===src)this.ctx.navigate?.('assets','videos?asset='+encodeURIComponent(data.assetId));
  }
  async exportVideo(c:Clip,settings:object,upscale?:object){
    if(!c||this.locked||this.selected!==c)throw Error(tr('upscaleSourceChanged'));
    await this.exclusive(async()=>{
      const useClip=!!upscale||this.readOnly&&!this.project.timeline.length;
      if(!useClip&&!this.readOnly&&!this.place())throw Error(tr('upscaleSourceChanged'));
      const clip=this.selected,env=this.execution,revision=clip?.sourceInfo?.revision;
      await this.flush();
      if(clip!==this.selected||env!==this.execution||revision!==clip?.sourceInfo?.revision)throw Error(tr('upscaleSourceChanged'));
      const payload={revision:this.project.revision,target:useClip?'clip':'sequence',...(upscale?{}:settings),...(useClip?{source:c.source,sourceRevision:c.sourceInfo?.revision,trimStart:c.trimStart||0,trimEnd:c.trimEnd??null}:{})};
      const reply=await this.request(this.target('/export'),upscale?this.bound(this.execution,{...payload,format:'mp4',upscale,executionEnvironmentId:this.execution}):payload);
      this.merge(item(reply));
    });
  }
  async upscale(prepare?:boolean){
    return this.request(route(this.execution)+'/upscale/'+(prepare===undefined?'catalog':'rtx-setup'+(prepare?'/prepare':'')),prepare?{}:undefined);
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
  cameras:{id:string;ko:string;en:string}[]=[];
  get working(){return !!this.thinking}
  cancel(){
    this.thinking?.abort();this.thinking=undefined;
    stopReading(this.ctx.fetcher||fetch,this.readerId);this.readerId='';this.repaint();
  }
  async writers(){
    const status=await this.request('/api/video/moves/status');
    this.cameras=status.cameras||[];return status;
  }
  get moves(){return this.scene.moves as {line?:string;pictureText?:string;given?:string;plan?:MovePlan|null}|undefined}
  get plan(){const p=this.moves?.plan;return p?.prompt===this.draft.prompt?p:undefined}
  get pictureId(){return this.draft.mode==='reference'?this.draft.referenceSourceIds?.[0]:this.draft.mode==='image'?this.draft.sourceId:''}
  resetMoves(){
    const original=this.moves?.line;
    if(this.plan&&original)this.draft.prompt=original;
    this.scene.moves=null;
  }
  setDescription(text:string){
    if(!this.canEdit()||this.working)return;
    this.scene.moves={...this.moves,[this.pictureId?'pictureText':'given']:text.slice(0,4000)};
    this.changed();
  }
  async motion(line:string,brain:string,index?:number,camera?:string){
    if(!this.canEdit()||this.working)return;
    if(!line.trim()||line.length>600)throw Error(tr(line.trim()?'promptTooLong':'promptRequired'));
    const own=this.thinking=new AbortController(),scene=this.scene,d=this.draft,before=d.prompt;
    const api=(suffix:string,body:object)=>this.request('/api/video/moves'+suffix,body,own.signal);
    const old=this.moves,way=d.mode==='text'?'text':'picture',seconds=d.frames/d.fps,id=this.pictureId;
    const current=()=>!own.signal.aborted&&this.scene===scene&&this.draft===d&&d.prompt===before&&this.pictureId===id&&seconds===d.frames/d.fps&&this.canEdit();
    this.repaint();
    try{
      let plan=this.plan,picture=old?.pictureText||'';
      if(index!==undefined||camera){
        if(!plan)return;
        const moves=plan.moves.slice();
        let after=plan.after;
        if(index!==undefined){
          if(!moves[index])return;
          const result=await api('/line',{ko:line.trim(),has:plan.has,brain,first:plan.first,moves:moves.map(({en})=>({en})),index});
          if(!current())return;
          moves[index]={en:result.en,ko:result.ko,extra:result.extra};after=result.after||after;
        }
        const params={camera:camera||plan.camera,scene:plan.scene,first:plan.first,moves,after,sounds:plan.sounds,seconds};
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
            scene.moves={...old,pictureText:picture};this.changed();
          }
        }
        plan=await api('',{way,line:line.trim(),brain,seconds,camera:plan?.camera||'fixed',...(way==='picture'?{picture}:{given:old?.given||''})});
      }
      if(!current())return;
      if(!plan?.prompt?.trim()||plan.prompt.length>16000||!Array.isArray(plan.moves))throw Error(tr('unavailable'));
      scene.moves={...old,...(picture?{pictureText:picture}:{}),plan,way,line:index===undefined&&!camera?line:old?.line||''};
      d.prompt=plan.prompt;this.changed();
    }finally{if(this.thinking===own)this.cancel()}
  }
  override stop(){this.consent(false);this.cancel();clearInterval(this.pollTimer);super.stop()}
}
