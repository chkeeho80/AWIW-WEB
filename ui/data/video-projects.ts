import type {ChooseAsset} from './creation-context.ts';
import {appRequest} from '../../shared/app-request.js';
import {composerEnvironmentBinding, composerExecutionRequest, newComposerEnvironment} from '../../shared/composer-execution-environment.js';
import {videoProjectPayload,videoProjectFingerprint,mergeVideoProjectRefresh,recoverVideoProject,recoverVideoAudioTrack} from '../../shared/composer-video-project-state.js';
import {restoreVideoDraft} from '../../shared/composer-video-settings.js';
import {isReadOnlyVideoProject} from '../../shared/video-archive.js';
import {savedWorkMatches} from '../../shared/composer-work-summary.js';
import {t} from '../../shared/i18n.js';
import {readEnvironments} from './comfy-environments.ts';
import '../../shared/locales/composer-video.js';

export const videoText=(key:string,values?:Record<string,unknown>)=>t('composerVideo.'+key,values);
export const route=(id:string)=>'/api/comfy/environments/'+encodeURIComponent(id)+'/video';
export type Draft=ReturnType<typeof restoreVideoDraft>;
export type Media={filename?:string;url?:string;revision?:string;duration?:number;width?:number;height?:number;fps?:number;index?:number;assetId?:string;role?:string};
export type Take={promptId:string;finishedAt?:string;createdAt?:string;runId?:string;connectionError?:unknown;environmentId?:string;name?:string;status:string;files?:Media[];assetRegistrations?:Record<number,{status:string;assetId?:string}>;settings?:Draft;graph?:object;prompt?:object;error?:string};
export type Clip=NonNullable<Parameters<typeof videoProjectPayload>[0]['timeline']>[number]&{sourceInfo?:Media};
type Summary={id:string;environmentId:string;name:string;revision:number;workSummary?:object;environmentRegistered?:boolean;updatedAt:string;savedAt?:string;saveKind?:string;deletedAt?:string};
type Scene={id:string;name:string;settings:Draft;random:boolean;candidates:Take[];selectedCandidateId?:string;moves?:object|null};
type Track={source:{kind:string;assetId?:string;uploadId?:string};sourceInfo?:Media;[key:string]:unknown};
export type Project=Summary&{scenes:Scene[];timeline:Clip[];clips:Clip[];clipNames:{name:string;source:Clip['source']}[];hiddenJobIds:string[];
  audioTrack?:Track|null;run?:{id?:string;status:string;executionEnvironmentId?:string};exports:{id:string;status:string;url?:string;assetId?:string;saveStatus?:string;outputAvailable?:boolean;format:string}[]};
type Env={id:string;name:string;runtimeState?:string;connection?:string};
export type VideoContext={
  storage?:Storage;fetcher?:typeof fetch;pollMs?:number;restoreCurrent?:boolean;
  workControls?:{mount:(root:ShadowRoot,signal:AbortSignal,target:()=>unknown,initial:()=>unknown)=>void;fresh:(id?:string)=>void;take:(id:string)=>Record<string,string>|undefined;settleInitial:()=>Promise<void>};
  toast?:(value:string)=>void;launcher?:()=>void;openWorkflow?:(value:object)=>void;navigate?:(page:string,leaf:string)=>void;
  preparation?:(info:unknown)=>{title:string;detail:string}|null;
  watch?:(notify:()=>void,signal:AbortSignal)=>void;
  chooseFolder?:(path:string)=>Promise<string|null>;chooseAsset?:ChooseAsset;
};
const key='awiw.composer.video.v1';
const uuid=()=>crypto.randomUUID();
export function blank(draft=restoreVideoDraft(null),name=videoText('untitledVideo'),random=true):Project{
  return {id:'draft-'+uuid(),name,environmentId:'',revision:0,updatedAt:'',scenes:[{id:uuid(),name:'Scene 1',settings:draft,random,candidates:[]}],
    timeline:[],clips:[],clipNames:[],hiddenJobIds:[],exports:[]};
}
const row=(p:Summary)=>({...p,title:p.name,...(p.workSummary?{snapshot:{draft:p.workSummary}}:{})});
type Saved={draft?:Draft;edited?:boolean;random?:boolean;environmentId?:string;generationEnvironmentId?:string;projectRefs:Record<string,{id:string;sceneId:string;clipId:string}>;openedProjectIds:Record<string,string[]>;recovery:Record<string,Project>};

// A single writer owns the original project even when its screen has gone away.
// Draft creation and any edits made during that request use the same queue.
export class VideoProjects {
  ctx:VideoContext;
  protected repaint:()=>void;
  protected lifetime=new AbortController();
  get signal(){return this.lifetime.signal}
  project=blank();
  get scene(){return this.project.scenes[0]}
  get draft(){return this.scene.settings}
  get owner(){return this.project.environmentId}
  get transient(){return !this.project.revision&&this.project.id.startsWith('draft-')}
  get archive(){return isReadOnlyVideoProject(this.project)}
  get busy(){return ['running','stopping'].includes(this.project.run?.status||'')||this.project.exports?.some(x=>['queued','running','exporting','canceling'].includes(x.status))}
  get locked(){return this.loading||this.busy||this.transition||this.signal.aborted}
  blocked=()=>this.locked;
  listing=false;loading=true;transition=false;conflict=false;error='';savingError='';storageError=false;
  clipId='';environments:Env[]=[];execution='';builtin?:unknown;
  protected summaries:Summary[]=[];
  protected saved:Saved;
  // The person changed a setting of a new work that has nothing in it yet. It is not saved as a work, only remembered.
  protected edited=false;
  private base=videoProjectFingerprint(this.project);
  private writer?:Promise<void>;
  private creating?:Promise<unknown>;
  get initialSave(){return this.transient?this.creating:undefined}
  private timer?:number;
  private manual=false;

  private readOnlyRecovery=false;
  private listRead=0;
  private started=false;
  private lastStored?:string;
  canEdit(){return !this.archive&&!this.conflict&&!this.readOnlyRecovery&&!this.locked}
  get dirty(){return this.base!==videoProjectFingerprint(this.project)}
  get readOnly(){return this.archive||this.readOnlyRecovery}
  constructor(ctx:VideoContext,repaint:()=>void){
    this.ctx=ctx;this.repaint=repaint;
    let kept;
    try{kept=JSON.parse(ctx.storage?.getItem(key)||'{}')}catch{this.storageError=true}
    this.saved={...kept,projectRefs:kept?.projectRefs||{},recovery:kept?.recovery||{},openedProjectIds:kept?.openedProjectIds||{}};
  }
  protected async request(url:string,body?:unknown,signal=this.signal){
    const data=await appRequest(url,{body,signal,fetcher:this.ctx.fetcher,isCurrent:()=>!signal.aborted});
    signal.throwIfAborted();return data;
  }
  protected target(suffix='',id=this.project.id,env=this.owner){return route(env)+'/projects/'+encodeURIComponent(id)+suffix}
  protected bound(env:string,body:object){return composerExecutionRequest({executionBinding:composerEnvironmentBinding(this.environments,env)},body)}
  protected async environmentsList(){
    const data=await readEnvironments(this.signal);
    this.environments=data.items;this.builtin=data.builtin;
    this.execution=this.busy?this.project.run?.executionEnvironmentId||this.execution||this.owner:newComposerEnvironment(this.environments,this.execution).environmentId;
    if(!this.owner)this.project.environmentId=this.execution;
  }
  sourceKey=(s:Clip['source'])=>s.kind==='asset'?'asset:'+s.assetId:JSON.stringify([s.environmentId||this.owner,s.promptId,s.fileIndex||0]);
  fail=(e:unknown)=>{if(!this.signal.aborted&&(e as Error)?.name!=='AbortError'){this.error=(e as Error)?.message||String(e);this.repaint()}};
  private remember(){
    const p=this.project,env=this.owner;
    if(!this.started)return;
    if(this.signal.aborted)try{if(this.ctx.storage?.getItem(key)!==this.lastStored)return}catch{return}
    const kept=this.saved;
    if(!this.transient){
      kept.projectRefs[env]={id:p.id,sceneId:this.scene.id,clipId:this.clipId};
      if(!this.readOnly){
        const k=env+':'+p.id;
        if(this.dirty)kept.recovery[k]={revision:p.revision,...videoProjectPayload(p)} as unknown as Project;else delete kept.recovery[k];
      }
    }
    if(!this.transient||this.dirty||this.edited){kept.draft=this.draft;kept.random=this.scene.random;kept.edited=this.edited}
    try{this.lastStored=JSON.stringify({...kept,environmentId:env,generationEnvironmentId:this.execution});this.ctx.storage?.setItem(key,this.lastStored);this.storageError=false}
    catch{this.storageError=true}
  }
  private updateList(){
    const p=this.project;
    if(!this.transient){
      const ids=this.saved.openedProjectIds[this.owner]??=[];
      if(!ids.includes(p.id))ids.push(p.id);
      this.summaries=[p,...this.summaries.filter(i=>i.id!==p.id)];
    }
    this.remember();this.repaint();
  }
  protected resetBase(){this.base=videoProjectFingerprint(this.project)}
  protected select(p:Project,owner:string,restore=false){
    clearTimeout(this.timer);
    if(!p?.scenes?.length)throw Error(videoText('unavailable'));
    this.project=p;p.environmentId=owner;
    p.clips??=[];p.timeline??=[];p.exports??=[];p.hiddenJobIds??=[];p.clipNames??=[];
    this.resetBase();this.edited=false;this.conflict=false;this.error=this.savingError='';this.started=true;
    const local=restore&&this.saved.recovery[owner+':'+p.id];
    this.readOnlyRecovery=!!local&&isReadOnlyVideoProject(local);
    if(local&&!this.readOnly){
      this.project=recoverVideoProject(p,local,this.sourceKey) as Project;
      if(Object.hasOwn(local,'audioTrack'))this.project.audioTrack=recoverVideoAudioTrack(local.audioTrack,p.audioTrack);
      this.conflict=local.revision!==p.revision;
    }
    this.clipId=this.saved.projectRefs[owner]?.id===p.id?this.saved.projectRefs[owner].clipId:'';
    this.ctx.workControls?.fresh(this.transient?this.scene.id:undefined);
    this.updateList();
  }
  protected merge(p:Project,preserveRevision=false){
    if(p.id!==this.project.id||p.revision<this.project.revision)return;
    mergeVideoProjectRefresh(this.project,p,{sourceKey:this.sourceKey,preserveRevision,authoringChanged:this.dirty});
  }
  protected async activate(p:Project,owner:string,restore=false){this.select(p,owner,restore)}
  protected async load(id:string,restore=true){
    const entry=this.summaries.find(x=>x.id===id);
    if(entry?.environmentRegistered===false)throw Error(videoText('savedWorkEnvironmentUnavailable'));
    const env=entry?.environmentId||this.owner;
    const data=await this.request(this.target('',id,env));
    await this.activate(data.project||data,env,restore);
  }
  protected async listAll(){
    const token=++this.listRead;this.listing=true;this.repaint();
    try{const data=await this.request('/api/comfy/video/projects');
      if(token===this.listRead)this.summaries=(data.items||[]).filter((p:Summary)=>!p.deletedAt)
    }finally{if(token===this.listRead){this.listing=false;this.repaint()}}
  }
  tabs(){const ids=Object.values(this.saved.openedProjectIds).flat();return [this.project,...this.summaries.filter(p=>p.id!==this.project.id&&ids.includes(p.id))].map(row)}
  current(){return row(this.project)}
  getActiveId(){return this.project.id}
  list(query:string){return this.summaries.map(row).filter(p=>savedWorkMatches('video',p,query))}
  getSaveStatus(){
    const message=this.storageError?videoText('storageError'):this.conflict?videoText('saveConflict'):this.savingError;
    return {phase:message?'error':this.writer?'saving':this.dirty?'pending':this.transient?'unmodified':'saved',message,canRetry:!!this.savingError&&!this.conflict};
  }
  changed(){
    const d=this.draft;
    if(this.transient&&this.dirty)this.edited=true;
    if(this.transient&&!this.writer&&!d.prompt.trim()&&!d.negativePrompt.trim()&&!d.sourceId&&!d.loras.length&&!d.referenceSourceIds?.length&&!d.referenceVideoSourceIds?.length&&!d.referenceAudioSourceIds?.length&&!this.project.timeline.length&&!this.scene.moves&&this.project.name===videoText('untitledVideo'))this.resetBase();
    this.remember();this.repaint();clearTimeout(this.timer);
    if(!this.signal.aborted&&this.dirty&&this.owner&&!this.readOnly&&!this.busy&&!this.conflict)this.timer=window.setTimeout(()=>void this.flush().catch(this.fail),700);
  }
  protected writable(){return !this.readOnly&&!this.conflict}
  async flush(manual=false):Promise<void>{
    clearTimeout(this.timer);
    if(!this.writable()){
      if(this.dirty||manual)throw Error(videoText(this.conflict?'saveConflict':'unavailable'));
      return;
    }
    if(manual)this.manual=true;
    if(this.writer)return this.writer;
    if(!this.dirty&&!this.manual)return;
    if(!this.owner)throw Error(videoText('registerHelp'));
    this.writer=this.write().catch(e=>{
      this.conflict=e.status===409;this.savingError=e.message;this.remember();throw e;
    }).finally(()=>{this.creating=undefined;this.writer=undefined;this.repaint()});
    this.repaint();return this.writer;
  }
  private async write(){
    const p=this.project,owner=this.owner;
    while(p===this.project&&(this.dirty||this.manual)){
      const first=this.transient,saveKind=this.manual?'manual':'auto';this.manual=false;
      const payload=structuredClone(videoProjectPayload(p)),sent=videoProjectFingerprint(p);
      const body=first?this.bound(owner,{...payload,draft:payload.scenes[0].settings,random:payload.scenes[0].random,saveKind}):{...payload,revision:p.revision,saveKind};
      const receipt=appRequest(first?route(owner)+'/projects':this.target('/save'),{body,fetcher:this.ctx.fetcher,headers:this.ctx.workControls?.take(first?'new':p.id)});
      if(first)this.creating=receipt;
      const data=await receipt;
      const remote:Project=data.project||data;
      if(!remote.id||(!first&&remote.id!==p.id)||!(remote.revision>0)||remote.revision<p.revision)throw Error(videoText('saveFailed'));
      if(first){p.id=remote.id;this.scene.id=remote.scenes[0].id}
      const unchanged=videoProjectFingerprint(p)===sent;
      this.merge(remote);this.savingError='';
      this.base=unchanged?videoProjectFingerprint(p):sent;
      if(first)await this.ctx.workControls?.settleInitial();
      this.updateList();
    }
  }
  async rename(title:string){
    if(!this.canEdit()||!title.trim())return false;
    this.project.name=title.trim().slice(0,160);this.changed();await this.flush();return true;
  }
  async exclusive<T>(task:()=>Promise<T>){
    if(this.transition||this.signal.aborted)throw Error(videoText('projectBusy'));
    this.transition=true;this.error='';this.repaint();
    try{return await task()}finally{this.transition=false;this.repaint()}
  }
  async action(name:string,id=''){
    if(name==='open'){await this.listAll();return true}
    if(this.locked)return false;
    if(name==='save'||name==='retry'){await this.flush(name==='save');return true}
    if(name==='dismiss'){return true}
    if((name==='choose'||name==='activate')&&id===this.project.id)return true;
    return this.exclusive(async()=>{
      const closing=name==='close'&&id===this.project.id;
      if(name!=='reload')await this.flush(name==='duplicate'&&this.transient);
      if(closing)id=this.project.id;
      this.signal.throwIfAborted();
      const p=this.project,selected=this.summaries.find(x=>x.id===id),env=selected?.environmentId||this.owner;
      if(name==='new')await this.activate(blank(),this.execution);
      if(name==='activate'||name==='choose')await this.load(id);
      if(name==='reload')await this.load(p.id,false);
      if(name==='duplicate'&&!this.readOnly){
        const data=await this.request(this.target('/duplicate'),{revision:p.revision,name:videoText('projectCopy',{name:p.name}).slice(0,160)});
        await this.activate(data.project||data,this.owner);
      }
      if(name==='delete'||name==='close'){
        if(name==='delete'){
          if(!selected||selected.environmentRegistered===false||id===p.id&&this.readOnly)return false;
          await this.request(this.target('/delete',id,env),{revision:id===p.id?p.revision:selected.revision});
          this.summaries=this.summaries.filter(x=>x.id!==id);
        }
        const ids=this.saved.openedProjectIds[env]=(this.saved.openedProjectIds[env]||[]).filter(k=>k!==id);
        if(id===p.id){if(ids.length)await this.load(ids[0]);else await this.activate(blank(),this.execution)}
        this.remember();this.repaint();
      }
      return true;
    });
  }
  stop(){
    clearTimeout(this.timer);
    if(!this.busy&&this.dirty&&!this.savingError)void this.flush().catch(this.fail);
    this.lifetime.abort();
  }
}
