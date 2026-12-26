import type {ChooseAsset,CreationContext} from './creation-context.ts';
import {appRequest} from '../../shared/app-request.js';
import {composerHint} from '../../shared/composer-hints.js';
import {creationJobs,requestRefused} from './creation-jobs.ts';
import {libraryHasResult} from '../../shared/create-library-check.js';
import {goesInEnglish} from '../../shared/spoken-lines.js';
import {composerJobEnvironment,rememberComposerJobEnvironment,restoreComposerJobEnvironments} from '../../shared/composer-job-environments.js';
import {composerEnvironmentBinding,composerExecutionRequest,newComposerEnvironment,retainComposerEnvironment} from '../../shared/composer-execution-environment.js';
import {restoreMusicDraft,musicRecipeCatalogs,musicEngineSnapshot,restoreMusicEngineDrafts,changeMusicEngine,musicGenerationSettings} from '../../shared/music-engine-drafts.js';
import {musicText as tr,restoreMaterials,musicFile,musicRepaintIssue,followMusicHints,generationStyleFor,safeMusicSourceUrl} from '../../shared/music-authoring.js';
import {musicStyles,musicThemeIdeaValues,musicMaterialChoices,musicSoundChoices,restoreMusicSound,buildMusicStyle,mergeMusicSoundStyle,MUSIC_SOUND_VERSION} from '../../shared/music-writing-materials.js';
import {estimateMusicDuration} from '../../shared/music-duration.js';
import {MusicWriting,writingRecord} from './music-writing.ts';
import {STORY_SOUND} from './music-stories.ts';
import {reportEngineError} from '../../shared/comfy-engine.js';
import {readEnvironments} from './comfy-environments.ts';

type Draft=ReturnType<typeof restoreMusicDraft>;
type Env={id:string;name?:string;executionBinding?:object};
type Bounds={min?:number;max?:number};
type Recipe={id:string;name:string;ready?:boolean;reason?:string;models?:string[];defaults?:Draft;formats?:string[];supportsInstrumental?:boolean;
  choices?:Record<string,string[]>;repaint?:{ready:boolean;reason?:string;extend?:boolean};
  limits?:{steps?:Bounds;maxDuration?:Bounds;bpm?:Bounds;seed?:Bounds;styleMaxLength?:number;lyricsMaxLength?:number}};
type Job={promptId:string;status:string;name?:string;outputsDeleted?:boolean;settings?:Draft&{modelPrompt?:{of:string;text:string}};files?:{filename:string;mimeType?:string;url:string;duration?:number}[];
  createdAt?:string;startedAt?:string;finishedAt?:string;graph?:object;prompt?:object;error?:string;stage?:{id?:string};
  progress?:{stage?:string|{kind?:string;id?:string};percent?:number;node?:{label?:string;value?:number;max?:number};
    currentNode?:{title?:string};nodeTitle?:string;nodeName?:string};
  assetRegistrations?:{status?:string;assetId?:string;revision?:string;error?:string}[]};
type Audio={assetId:string;revision:string;url:string;name:string;duration:number};

type Material=Omit<ReturnType<typeof restoreMaterials>,'locks'>&{locks:Record<string,boolean>};
type Sound=Omit<ReturnType<typeof restoreMusicSound>,'locks'>&{locks:Record<string,boolean>};
export type MusicWork={draft:Draft;materials:Material;sound:Sound;styleLocked:boolean;engineDrafts:Record<string,object>;
  durationAuto:boolean;aceLanguageAuto:boolean;aceTempoAuto:boolean;random:boolean;environmentId:string;executionBinding:object|null;
  jobIds:string[];jobEnvironments:Record<string,string>;selectedJobId:string;generationUncertain:boolean;writingAi:ReturnType<typeof writingRecord>};
export type Incoming={settings:Draft;environmentId?:string};
export type MusicContext=CreationContext<MusicWork>&{
  chooseAsset:ChooseAsset;
  preparation?:(value:unknown)=>{actionLabel?:string;detail?:string;title?:string}|null;
  openWorkflow?:(value:object)=>void;
};
const validId=(id:string)=>typeof id==='string'&&/^[\w-]{1,200}$/.test(id);
const base=(id:string)=>'/api/comfy/environments/'+encodeURIComponent(id);
const active=(j:Job)=>['queued','running','canceling','preparing'].includes(j.status);
const error=(e:unknown)=>e instanceof Error?e.message:String(e);
export const storageKey='awiw.composer.music.v1';
function restoreSong(value:Partial<MusicWork>={}):MusicWork{
  const draft=restoreMusicDraft(value.draft),ace=draft.recipeId==='ace-step-1.5';
  const durationAuto=value.durationAuto??!value.draft;
  const sound=restoreMusicSound(value.sound,draft.style) as Sound;
  if(value.sound?.version===MUSIC_SOUND_VERSION){
    if(sound.preset==='custom'&&!sound.customStyle&&draft.style)sound.customStyle=draft.style;
    else draft.style=buildMusicStyle(sound);
  }
  const jobIds=Array.isArray(value.jobIds)?[...new Set(value.jobIds.filter(validId))]:[];
  const environmentId=typeof value.environmentId==='string'?value.environmentId:'';
  return {draft,sound,materials:restoreMaterials(value.materials) as Material,durationAuto,random:value.random!==false,
    aceTempoAuto:value.aceTempoAuto??!(ace&&value.draft?.bpm),aceLanguageAuto:value.aceLanguageAuto??!(ace&&value.draft?.language),
    engineDrafts:restoreMusicEngineDrafts(value.engineDrafts,draft,durationAuto),styleLocked:!!value.styleLocked,
    environmentId,executionBinding:value.executionBinding??null,jobIds,jobEnvironments:restoreComposerJobEnvironments(value.jobEnvironments,jobIds,environmentId),
    selectedJobId:jobIds.includes(value.selectedJobId||'')?value.selectedJobId!:'',generationUncertain:value.generationUncertain===true,
    writingAi:writingRecord(value.writingAi)};
}
export class MusicSession{
  work:MusicWork;
  ctx:MusicContext;
  writing:MusicWriting;
  repaint:()=>void;
  save:(edit?:boolean)=>void;
  jobs:Job[]=[];others:Job[]=[];peek?:Job;
  environments:Env[]=[];builtin?:unknown;
  recipes:Recipe[]=[];output?:{root?:string;browseable?:boolean;maxSubfolderLength?:number};
  /** The model list has been answered for this work, with models or without. Until then a screen does not say that something is missing. */
  asked=false;
  loading=false;sending=false;canceling=false;releasing=false;sourceLoading=false;
  error='';historyError='';sourceError='';storageError=false;
  source?:Audio;
  private lifetime=new AbortController();
  private query=0;private sourceRead=0;private history=0;private inspection=0;
  private timer?:number;
  constructor(ctx:MusicContext,initial:Partial<MusicWork>,repaint:()=>void,save:(edit?:boolean)=>void){
    this.work=restoreSong(initial);this.ctx=ctx;this.writing=new MusicWriting(this);this.repaint=repaint;this.save=save;
  }
  get signal(){return this.lifetime.signal}
  get draft(){return this.work.draft}
  get recipe(){return this.recipes.find(r=>r.id===this.draft.recipeId)}
  get ace(){return this.draft.recipeId==='ace-step-1.5'}
  get editing(){return this.ace&&this.draft.taskType==='repaint'}
  get selected(){return this.jobs.find(j=>j.promptId===this.work.selectedJobId)}
  get running(){return this.jobs.find(active)}
  get executing(){return this.sending||this.canceling||this.releasing||this.sourceLoading||!!this.running}
  get busy(){return this.executing||this.work.generationUncertain}
  get canGenerate(){return !(this.loading||this.busy||this.writing.executing||this.reason||this.peek||this.signal.aborted)}
  get formats(){return (this.recipe?.formats||[]).filter(x=>['flac','mp3','wav'].includes(x))}
  get estimate(){
    const params={...this.draft,bpm:this.ace?this.draft.bpm:undefined,limits:this.recipe?.limits?.maxDuration};
    return estimateMusicDuration(params);
  }
  get reason(){return this.requirement?.message||''}
  get requirement(){
    const need=(field:string,message:string)=>({field,message});
    const d=this.draft,r=this.recipe;
    if(this.work.generationUncertain)return need('',tr('networkHelp'));
    if(!this.work.environmentId)return need('',tr('noEnvironment'));
    if(!r?.ready)return need('',composerHint(r)||tr('engineSetup',{engine:r?.name||d.recipeId}));
    if(!r.models?.includes(d.checkpoint))return need('checkpoint',tr('needsModel'));
    if(!this.formats.includes(d.format))return need('format',tr('needsFormat'));
    if(this.editing){
      const issue=musicRepaintIssue({draft:d,source:this.source,sourceLoading:this.sourceLoading,sourceError:this.sourceError,
        environmentId:this.work.environmentId,sourceEnvironmentId:this.sourceOwner},r.repaint);
      if(issue)return need(this.source?'repaintingStart':'source',issue);
    }
    if(!d.style.trim())return need('style',tr('needsStyle'));
    const max=r.limits?.styleMaxLength||10000;
    if(generationStyleFor(d).length>max)return need('style',tr('styleLengthError',{max}));
    if(!d.lyrics.trim()&&!r.supportsInstrumental||d.lyrics.length>(r.limits?.lyricsMaxLength||50000))return need('lyrics',tr('needsLyrics'));
    if(this.ace)for(const k of ['keyscale','timesignature','language'] as const){
      if(r.choices?.[k]?.length&&!r.choices[k].includes(d[k]))return need(k,tr('needsSettings'));
    }
    for(const k of ['steps','seed','bpm','maxDuration'] as const){
      if(k==='bpm'&&!this.ace||k==='seed'&&this.work.random)continue;
      const n=d[k],limit=r.limits?.[k];
      if(!Number.isFinite(n)||n<(limit?.min??0)||n>(limit?.max??Infinity)||k!=='maxDuration'&&!Number.isSafeInteger(n))return need(k,tr('invalidSettings'));
    }
    if(/^(?:[A-Za-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)|[\u0000-\u001f]/.test(d.folder)||d.folder.length>(this.output?.maxSubfolderLength||180))return need('folder',tr('invalidFolder'));
    return null;
  }
  fresh(){
    const w=this.work;
    const draft=restoreMusicDraft({...w.draft,style:'',lyrics:'',folder:'',taskType:'text2music',sourceAssetId:'',sourceRevision:'',repaintingStart:0,repaintingEnd:0});
    return restoreSong({...newComposerEnvironment(this.environments,w.environmentId),draft,durationAuto:w.durationAuto,
      random:w.random,aceTempoAuto:w.aceTempoAuto,aceLanguageAuto:w.aceLanguageAuto});
  }
  duplicate(value:MusicWork){
    return restoreSong({...value,jobIds:[],selectedJobId:'',generationUncertain:false,writingAi:writingRecord({direction:value.writingAi?.direction})});
  }
  install(value:MusicWork){
    this.dispose();this.lifetime=new AbortController();
    this.work=restoreSong(value);this.writing=new MusicWriting(this);
    this.jobs=[];this.others=[];this.peek=undefined;this.recipes=[];this.source=undefined;
    this.written='';
    this.asked=this.sourceLoading=this.sending=this.loading=this.canceling=this.releasing=false;
    this.error=this.historyError=this.sourceError='';this.output=undefined;
    this.repaint();
  }
  dispose(){
    clearTimeout(this.timer);this.query++;this.history++;this.inspection++;this.sourceRead++;
    this.lifetime.abort();
  }
  fail=(e:unknown)=>{if(!this.signal.aborted&&(e as Error).name!=='AbortError'){this.error=error(e);this.repaint()}};
  setTiming(key:'maxDuration'|'bpm',value:number,event?:Event){
    this.draft[key]=value;
    if(key==='bpm')this.work.aceTempoAuto=false;
    else this.work.durationAuto=false;
    if(event)this.ctx.workControls.select(event,key==='bpm'?'bpm':'seconds',value);
    this.change();
    return this.draft[key]===value;
  }
  setStyle(value:string){
    const next=mergeMusicSoundStyle(this.work.sound,value);
    this.draft.style=next.style;this.work.sound=next.sound;this.change();
  }
  prepareSetting(field:string,value:unknown){
    if(this.busy||this.sourceLoading||this.editing)return;
    const limits=this.recipe?.limits;
    if(field==='style'&&typeof value==='string'&&value.length<=(limits?.styleMaxLength||10000)){
      if(this.work.sound.preset==='custom'&&this.work.sound.customStyle!==this.draft.style)return;
      return ()=>{this.setStyle(value);return true};
    }
    if(typeof value!=='number'||!Number.isFinite(value))return;
    if(field!=='seconds'&&!(field==='bpm'&&this.ace&&Number.isInteger(value)))return;
    const key=field==='bpm'?'bpm':'maxDuration',bounds=limits?.[key];
    if(value<(bounds?.min??(key==='bpm'?10:1))||value>(bounds?.max??(key==='bpm'?300:Infinity)))return;
    return ()=>this.setTiming(key,value);
  }
  change(edit=true){
    if(this.ace)followMusicHints(this.work,this.recipe);
    if(!this.editing&&this.work.durationAuto&&this.estimate)this.draft.maxDuration=this.estimate.recommendedSeconds;
    this.work.engineDrafts[this.draft.recipeId]=musicEngineSnapshot(this.draft,this.work.durationAuto);
    this.save(edit);
  }
  /** A story brings its hook and a fitting sound. What the person chose by hand (the locks) stays. */
  story(id:string){
    const {materials:m,sound,styleLocked}=this.work,[preset,vocalist,mood]=STORY_SOUND[id],next=musicThemeIdeaValues(id,m.language);
    m.theme=next.theme;m.themeIdea=id;m.locks.theme=false;
    if(!m.locks.keyphrase)m.keyphrase=next.keyphrase;
    if(!m.locks.mood)m.mood=mood;
    if(!styleLocked)this.genre(preset);
    if(!sound.locks.vocalist)sound.vocalist=vocalist;
    this.sounds();
  }
  // Finer choices nobody made by hand go back to what suits the genre.
  private genre(id:string){
    const {sound}=this.work;sound.preset=id;
    for(const key of ['vocals','instruments','tempo'] as const)if(!sound.locks[key])sound[key]='preset';
  }
  private sounds(){this.draft.style=buildMusicStyle(this.work.sound);this.change()}
  /** The words of the sentence and the settings, chosen by hand. An empty value gives the choice back. */
  preset(id:string){
    const {sound}=this.work;
    if(sound.preset==='custom'&&sound.customStyle)this.written=sound.customStyle;
    this.work.styleLocked=!!id;this.genre(id||'custom');
    if(!id)sound.customStyle='';else if(id==='custom')sound.customStyle=this.written;
    this.sounds();
  }
  /** The sound in the person's or an AI's own words, kept while another genre is tried. */
  private written='';
  get described(){return this.work.sound.customStyle||this.written}
  pickSound(key:keyof typeof musicSoundChoices,value:string){
    const {sound}=this.work;sound[key]=value;sound.locks[key]=value!=='preset';this.sounds();
  }
  pickMaterial(key:keyof typeof musicMaterialChoices,value:string){
    const m=this.work.materials;m[key]=value;m.locks[key]=!!value;this.change();
  }
  note(key:'theme'|'keyphrase',value:string){
    const m=this.work.materials;
    m[key]=value;m.themeIdea='';m.locks[key]=!!value.trim();
    // The hook of a story goes with its theme.
    if(key==='theme'&&!value.trim()&&!m.locks.keyphrase)m.keyphrase='';
    this.change();
  }
  /** Turns genre, voice and mood to something else, except those chosen by hand. */
  mix(){
    const {sound,materials:m,styleLocked}=this.work;
    const other=(list:string[],now:string)=>{const rest=list.filter(x=>x!==now&&x!=='preset');return rest[Math.floor(Math.random()*rest.length)]};
    if(!styleLocked)this.genre(other(musicStyles.map(x=>x.id),sound.preset));
    if(!sound.locks.vocalist)sound.vocalist=other(musicSoundChoices.vocalist,sound.vocalist);
    if(!m.locks.mood)m.mood=other(musicMaterialChoices.mood,m.mood);
    this.sounds();
  }
  /** Zero follows the lyrics. */
  length(seconds:number,event?:Event){
    if(seconds)return this.setTiming('maxDuration',seconds,event);
    this.ctx.workControls.invalidate();this.work.durationAuto=true;this.change();
  }
  switchEngine(id:string){
    const r=this.recipes.find(x=>x.id===id);
    if(!r||this.busy||id===this.draft.recipeId)return;
    const w=this.work;
    this.ctx.workControls.invalidate();
    Object.assign(w,changeMusicEngine(w.draft,w.durationAuto,w.engineDrafts,id,r,w.materials.language));
    this.source=undefined;this.sourceError='';this.change();
    if(this.editing&&this.draft.sourceAssetId)void this.resolve(this.draft.sourceAssetId);
  }
  reuse(value:Incoming){
    if(!value?.settings||typeof value.settings!=='object'||this.busy||this.writing.busy||this.loading)return false;
    const d=restoreMusicDraft(value.settings),w=this.work;
    if(value.environmentId&&this.environments.some(x=>x.id===value.environmentId)){
      w.environmentId=value.environmentId;w.executionBinding=composerEnvironmentBinding(this.environments,w.environmentId);
    }
    w.draft=d;w.durationAuto=w.random=false;w.aceTempoAuto=w.aceLanguageAuto=!this.ace;
    this.source=undefined;this.peek=undefined;w.sound=restoreMusicSound(undefined,d.style) as Sound;
    this.change();return true;
  }
  private request(path:string,body?:object){
    const {signal}=this;
    return appRequest(path,{body,signal,fetcher:this.ctx.fetcher,isCurrent:()=>!signal.aborted,fallback:tr('connectionError'),describe:reply=>composerHint(reply?.error,'message')});
  }
  waveform=(url:string)=>this.request(url);
  private sourceOwner='';
  async resolve(assetId:string,init=false){
    if(!this.editing||!assetId||init&&this.sending||this.signal.aborted)return;
    const env=this.work.environmentId,d=this.draft,token=++this.sourceRead;
    this.sourceLoading=true;this.sourceError='';
    if(init||this.source?.assetId!==assetId||this.sourceOwner!==env)this.source=undefined;
    if(init){d.sourceAssetId=assetId;d.sourceRevision='';this.work.durationAuto=false}
    this.repaint();
    try{
      const reply=await this.request(base(env)+'/music/sources',{assetId}),v=reply.source||reply;
      if(d!==this.draft||token!==this.sourceRead||env!==this.work.environmentId||assetId!==d.sourceAssetId)return;
      if(v.assetId!==assetId||!v.revision||!Number.isFinite(v.duration)||v.duration<=0)throw Error(tr('sourceUnavailable'));
      if(!init&&d.sourceRevision&&d.sourceRevision!==v.revision)throw Error(tr('sourceChanged'));
      this.source={...v,url:safeMusicSourceUrl(v.url)};this.sourceOwner=env;d.sourceRevision=v.revision;
      if(init){d.repaintingStart=Math.max(0,Math.round((v.duration-8)*100)/100);d.repaintingEnd=d.maxDuration=v.duration}
      this.change(init);
    }catch(e){if(token===this.sourceRead){this.source=undefined;this.sourceError=error(e)}}
    finally{if(token===this.sourceRead){this.sourceLoading=false;this.repaint()}}
  }
  private schedule(){
    clearTimeout(this.timer);
    if(this.signal.aborted)return;
    this.timer=window.setTimeout(async()=>{
      if(this.signal.aborted)return;
      if(!document.hidden){
        if(this.writing.active||this.writing.record.uncertain)void this.writing.refresh();
        if(!this.loading&&!this.sending){
          if(!this.recipes.length)return this.refresh();
          if(this.work.jobIds.length||this.others.length||this.work.generationUncertain)return this.poll();
        }
      }
      this.schedule();
    },this.ctx.pollMs??(this.running||this.writing.active?1800:this.jobs.length||this.others.length?2000:6000));
  }
  async refresh(){
    if(this.loading)return false;
    const seq=++this.query,w=this.work;
    this.loading=true;this.error='';this.repaint();
    try{
      const data=await readEnvironments(this.signal);
      if(seq!==this.query)return false;
      this.environments=data.items;this.builtin=data.builtin;
      const target={environmentId:w.environmentId,executionBinding:w.executionBinding,environments:this.environments};
      retainComposerEnvironment(target,{busy:!!this.running||w.generationUncertain||this.canceling});
      w.environmentId=target.environmentId;w.executionBinding=target.executionBinding;
      if(!w.environmentId){this.recipes=[];return false}
      const cat=await this.request(base(w.environmentId)+'/music/catalog');
      if(seq!==this.query)return false;
      this.recipes=musicRecipeCatalogs(cat);this.output=cat.options?.output;
      const r=this.recipe,checkpoint=r?.defaults?.checkpoint;
      if(!w.draft.checkpoint&&checkpoint&&r.models?.includes(checkpoint))w.draft.checkpoint=checkpoint;
      if(this.editing&&w.draft.sourceAssetId)await this.resolve(w.draft.sourceAssetId);
      if(seq!==this.query)return false;
      this.change(false);
      return await this.poll();
    }catch(e){if(seq===this.query){this.recipes=[];if(!reportEngineError(w.environmentId,e))this.fail(e)}return false}
    finally{if(seq===this.query){this.loading=false;this.asked=true;this.repaint();this.schedule()}}
  }
  owner(id:string){return composerJobEnvironment(this.work,id)}
  private async detail(id:string,env:string){
    const data=await this.request(base(env)+'/music/jobs/'+encodeURIComponent(id)),job=data.job||data;
    if(data.connectionError||job.promptId!==id)throw Error(tr('historyError'));
    return job as Job;
  }
  async inspect(id:string){
    const token=++this.inspection;
    this.peek=undefined;
    if(!id||this.busy||!this.others.some(j=>j.promptId===id)){this.repaint();return}
    const job=await this.detail(id,this.work.environmentId),file=musicFile(job);
    if(!file||!await libraryHasResult(this.ctx.fetcher,file,job.finishedAt))return;
    if(token===this.inspection&&!this.busy){this.peek=job;this.repaint()}
  }
  async choose(id:string){
    if(!this.work.jobIds.includes(id))return;
    this.inspection++;this.peek=undefined;this.work.selectedJobId=id;this.save();await this.poll();
  }
  async poll(){
    const w=this.work,token=++this.history,current=()=>token===this.history;
    if(!w.environmentId)return false;
    try{
      const page=await creationJobs<Job>(w,(env,own)=>this.request(base(env)+'/music/jobs'+own),j=>!!musicFile(j),tr('historyError'),current);
      if(!page||!current())return false;
      const {list,deleted,others}=page;
      const ids=new Set([w.selectedJobId,...this.jobs.filter(active).map(x=>x.promptId)]);
      for(const id of ids){
        if(!id||deleted.has(id))continue;
        const row=list.get(id),previous=this.jobs.find(x=>x.promptId===id);
        if(row&&id!==w.selectedJobId)continue;
        if(row&&previous&&previous.status===row.status&&(previous.graph||previous.prompt)){
          list.set(id,{...previous,...row});continue;
        }
        try{
          const job=await this.detail(id,this.owner(id));
          if(job.outputsDeleted)deleted.add(id);else list.set(id,job);
        }catch(e){
          if((e as {statusCode?:number}).statusCode!==404||previous&&active(previous))throw e;
          deleted.add(id);
        }
      }
      if(!current())return false;
      const before=w.selectedJobId;
      if(deleted.size)w.jobIds=w.jobIds.filter(id=>!deleted.has(id));
      this.jobs=w.jobIds.slice().reverse().flatMap(id=>list.get(id)??[]);
      if(!this.selected)w.selectedJobId=this.jobs[0]?.promptId||'';
      if(!this.running){
        const live=await Promise.all(others.map(x=>libraryHasResult(this.ctx.fetcher,musicFile(x),x.finishedAt)));
        if(!current())return false;
        this.others=others.filter((_,i)=>live[i]);
        if(this.peek&&!this.others.some(j=>j.promptId===this.peek?.promptId))this.peek=undefined;
      }
      this.historyError='';
      if(before!==w.selectedJobId||deleted.size)this.save();
      return true;
    }catch(e){if(current())this.historyError=error(e);return false}
    finally{if(current()){this.repaint();this.schedule()}}
  }
  async reconnect(){
    if(!this.sending&&this.work.generationUncertain&&await this.refresh()){
      this.work.generationUncertain=false;this.error='';this.save();
    }
  }
  /** Being sent, and the style is put into English first. */
  get translating(){return this.sending&&goesInEnglish(generationStyleFor(this.draft))}
  async generate(){
    if(!this.canGenerate)return;
    const w=this.work,env=w.environmentId;
    this.sending=true;this.repaint();
    try{
      if(!await this.refresh()||this.work!==w||env!==w.environmentId||this.running||this.reason||this.signal.aborted)return;
      const settings={...musicGenerationSettings(w.draft),style:generationStyleFor(w.draft)};
      if(w.random)Object.assign(settings,{seed:crypto.getRandomValues(new Uint32Array(1))[0]});
      const body=composerExecutionRequest(w,{settings});
      w.generationUncertain=true;this.save();
      const value=await this.request(base(env)+'/music/generate',body);
      const id=value.job?.promptId||value.prompt_id;
      if(!validId(id))throw Error(tr('networkHelp'));
      if(w!==this.work)return;
      w.generationUncertain=false;
      rememberComposerJobEnvironment(w,id,env);
      if(!w.jobIds.includes(id))w.jobIds.push(id);
      this.jobs=[value.job||{promptId:id,status:'queued'},...this.jobs.filter(j=>j.promptId!==id)];
      w.selectedJobId=id;this.inspection++;this.peek=undefined;this.save(true);
      await this.poll();
    }catch(e){
      if(w!==this.work||this.signal.aborted)return;
      if(requestRefused(e))w.generationUncertain=false;
      this.error=w.generationUncertain?tr('networkHelp'):error(e);this.save();
    }finally{if(w===this.work){this.sending=false;this.repaint()}}
  }
  async stop(){
    const id=this.running?.promptId;if(!id||this.canceling)return;
    this.canceling=true;this.repaint();
    try{await this.request(base(this.owner(id))+'/cancel',{promptId:id});await this.poll()}
    finally{this.canceling=false;this.repaint()}
  }
  async release(){
    if(this.busy||!this.work.environmentId)return;
    this.releasing=true;this.repaint();
    try{await this.request(base(this.work.environmentId)+'/memory/release',{});this.ctx.toast(tr('memoryReleased'))}
    finally{this.releasing=false;this.repaint()}
  }
  async asset(edit=false){
    const job=this.selected,file=musicFile(job);
    if(!job||!file||this.busy||this.peek||this.writing.busy)return;
    const env=this.owner(job.promptId),work=this.work;
    const {assetId}=await this.request(base(env)+'/music/jobs/'+encodeURIComponent(job.promptId)+'/asset',{fileIndex:job.files!.indexOf(file)});
    if(!assetId)throw Error(tr('assetUnavailable'));
    if(this.signal.aborted||work!==this.work||this.selected?.promptId!==job.promptId||this.peek)return;
    if(edit&&job.settings?.recipeId==='ace-step-1.5'){
      if(this.reuse({settings:{...job.settings,taskType:'repaint',sourceAssetId:assetId,sourceRevision:''}}))await this.resolve(assetId,true);
    }else this.ctx.navigate?.('assets','music?asset='+encodeURIComponent(assetId));
  }
}
