import type {ChooseAsset} from './creation-context.ts';
import {createCharacterProject} from '../../shared/character-project.js';
import {characterIsDeleted,normalizeCharacterGeneration} from '../../shared/character-studio-state.js';
import {createCharacterAuditions,BASE} from '../../shared/character-auditions.js';
import {characterDeletion} from '../../shared/character-deletion.js';
import {exportCharacterPack} from '../../shared/character-pack.js';
import {ROOM_ROLES} from '../../shared/character-camera.js';
import {onEngineReady} from '../../shared/comfy-engine.js';
import {appRequestInit} from '../../shared/app-request.js';
import {createLoraSource} from './create-loras.ts';
import '../../shared/locales/character-studio.js';
import '../../shared/locales/character-evolution.js';
import '../../shared/locales/character-delete.js';
import {t} from '../../shared/i18n.js';
import {readEnvironments} from './comfy-environments.ts';

export type CharacterContext={
  fetcher?:typeof fetch; storage?:Storage;sessionStorage?:Storage;pollMs?:number;
  toast?:(message:string,options?:{kind:string})=>void;
  openImageEdit?:(...args:unknown[])=>unknown;
  chooseAsset?:ChooseAsset;
  navigate?:(page:string,leaf:string)=>void;
};
export type Picture={assetId:string;name?:string;approved?:boolean;recipeName?:string;prompt?:string};
type Generation={width:number;height:number;loras:{name:string;strengthModel:number;strengthClip:number}[]};
type Draft={id:string;name:string;appearance:Record<string,string>;canonicalId:string;candidates:Picture[];candidateRecipeId:string;
  candidatePrompt:string;referencePrompts:Record<string,string>;references:Record<string,Picture|undefined>;generation:Generation;
  savedAt?:string;updatedAt:string;saveKind:string;lifecycleVersion:number;environmentId:string;wear?:string;
  jobs:{status:string;error?:string;kind:string;role?:string;nativeId?:string;promptId?:string;settings?:{replacementPrompt?:string};replacementPrompt?:string}[];voice?:{savedAt:string;text:string}};
type Project=ReturnType<typeof createCharacterProject>;
type State=Omit<Project['cs'],'collection'|'catalog'|'editCatalog'|'environments'|'referenceDefaults'|'viewStep'|'autoRun'|'candidateRun'|'usedIn'|'referenceQueue'> & {
  collection:{activeId:string;items:Draft[];openIds:string[]};viewStep:number|null;
  catalog?:{recipes?:{id:string;name:string;available:boolean}[];options?:{loras?:string[]}};
  editCatalog?:{editing?:{flux3ReferenceEdit?:{available?:boolean;outputSize?:{available:boolean};loraSupport?:{available?:boolean}}}};
  referenceDefaults:Record<string,string>;environments:{id:string;name:string}[];
  candidateRun?:{done:number;total:number;stopped:boolean};autoRun?:{done:number;total:number;stopped:boolean;role:string;attempt:number;judging:boolean};
  usedIn:{characterId:string;rows:null|{id:string;name:string;cards:number}[]};
  referenceQueue:{isRunning():boolean;cancel():void;getStatus():{characterId:string;phase:string;roles:{role:string;phase:string}[]}|null};
};
type ReviewFile={name:string;role:string;path?:string;reason?:string};
type Review={id:string;revision:number;expiresAt:string;deleteGeneratedFiles:boolean;characterId:string;
  deleting:ReviewFile[];preserved:ReviewFile[]};
type Voice=ReturnType<typeof createCharacterAuditions>;
type Trial={id:string;status:string;line?:string;error?:string;cancelRequested?:boolean;
  candidates:{status:string;note?:string;error?:string;label?:string}[]};

export class CharacterSession{
  readonly p:Project;
  readonly cs:State;
  readonly ctx:CharacterContext;
  readonly redraw:()=>void;
  private fetcher:typeof fetch;
  private signal:AbortSignal;
  private selection=0;

  private audition?:Voice;
  private deletion;
  readonly loras;
  error='';
  review?:Review;
  deleting=false;
  private reviewing=0;
  private expiry?:number;
  reviewingId='';
  constructor(ctx:CharacterContext,signal:AbortSignal,redraw:()=>void){
    this.ctx=ctx;this.signal=signal;this.redraw=redraw;
    this.fetcher=ctx.fetcher??window.fetch.bind(window);
    this.deletion=characterDeletion(this.fetcher);
    const visible=()=>!signal.aborted;
    this.p=createCharacterProject({signal,environments:()=>readEnvironments(signal),fetcher:this.fetcher,toast:ctx.toast??(()=>{}),storage:ctx.storage,sessionStorage:ctx.sessionStorage,
      openImageEdit:ctx.openImageEdit,pollMs:ctx.pollMs??2200,visible,paint:redraw,paintResults:redraw,paintLibrary:redraw,
      paintFaceScores:redraw,paintStatus:redraw,paintBatchStatus:redraw,repaintSynced:()=>{
        if(!visible())return;
        this.cs.syncPaintNeeded=false;
        if(this.cs.syncRefreshNeeded)void this.p.refresh();else redraw();
      }});
    this.cs=this.p.cs as unknown as State;
    this.loras=createLoraSource(()=>this.draft,()=>this.p.effectiveEnvironment(this.draft),
      ()=>this.p.loraModel(this.role||'candidate').files,this.fetcher,signal,this.p.tr('referenceLoraUnavailable'));
    const unsubscribe=onEngineReady((id:string)=>{
      if(!this.cs.catalog&&id===this.cs.catalogEnvironmentId&&!this.cs.loading)void this.p.refresh();
    });
    signal.addEventListener('abort',()=>{
      unsubscribe();this.clearReview();this.audition?.stop();this.p.faceSimilarity.stop();
      this.cs.loadEpoch++;this.cs.presentationEpoch++;
      if(this.cs.referenceQueue.isRunning())this.cs.referenceQueue.cancel();
      if(this.cs.candidateRun)this.cs.candidateRun.stopped=true;
      if(this.cs.autoRun)this.cs.autoRun.stopped=true;
      clearTimeout(this.cs.timer);clearTimeout(this.cs.syncPaintTimer??undefined);clearTimeout(this.cs.saveTimer??undefined);
      if(this.cs.dirty&&this.cs.sharedReady)void this.p.sync.flush().catch(this.fail);
    },{once:true});
  }
  get draft():Draft{return this.p.current()}
  get active():Draft{return this.p.currentView()}
  get blocked(){return this.p.busy()||!!this.cs.candidateRun||!!this.cs.autoRun||!!this.audition?.state.phase||this.deleting}
  get role(){
    const d=this.active;
    return !d?.canonicalId?'':ROOM_ROLES.includes(this.cs.reviewRole)?this.cs.reviewRole:d.references.fullbody?'fullbody':d.references.front?'front':'portrait';
  }
  get step(){return this.p.viewedStep(this.active)??0}
  get inRoom(){
    if(!this.cs.sharedReady||this.cs.home||!this.draft?.canonicalId)return false;
    const step=this.step;
    return step===2||step===3;
  }
  get referenceReady(){
    const cap=this.cs.editCatalog?.editing?.flux3ReferenceEdit;
    return !!(cap?.available&&cap.outputSize?.available);
  }
  private loraFiles?:{env:string;files:string[]};
  get files(){
    return this.loraFiles?.env===this.p.effectiveEnvironment(this.draft)?this.loraFiles!.files:this.cs.catalog?.options?.loras||[];
  }
  async listLoras(){
    const env=this.p.effectiveEnvironment(this.draft),epoch=this.cs.loadEpoch;
    if(!env||this.loraFiles?.env===env)return;
    const files=await this.p.api.allLoraChoices(env,{signal:this.signal});
    if(this.signal.aborted||epoch!==this.cs.loadEpoch||!this.draft||env!==this.p.effectiveEnvironment(this.draft))return;
    this.loraFiles={env,files};this.redraw();
  }
  get generation():Generation{return this.p.generation(this.role||'candidate')}
  get trash():Draft[]{return this.p.savedWorks('',true)}
  get live(){return this.cs.collection.items.filter(row=>!characterIsDeleted(row))}
  get voice(){
    if(!this.audition)this.audition=createCharacterAuditions({fetcher:this.fetcher,toast:this.ctx.toast,
      before:async()=>{clearTimeout(this.cs.saveTimer??undefined);await this.p.sync.flush()},
      after:async()=>{await this.p.sync.loadLatest({apply:true})},onChange:this.redraw,pollMs:this.ctx.pollMs??2500});
    return this.audition;
  }
  get trial(){return this.voice.state.audition as Trial|null}
  fail=(e:unknown)=>{this.error=e instanceof Error?e.message:String(e);this.redraw()};
  run=async(action:()=>unknown)=>{this.error='';try{await action()}catch(e){this.fail(e)}finally{this.redraw()}};
  async start(id='',restore=false){
    const {cs,p}=this,epoch=cs.presentationEpoch;
    const params=new URLSearchParams(location.hash.split('?')[1]);
    const entry=id||params.get('characterId')||params.get('work');
    await p.sync.initialize();
    if(this.signal.aborted||epoch!==cs.presentationEpoch)return;
    cs.sharedReady=true;
    if(entry&&!p.showCharacter(entry))this.error=p.ex('targetChanged');
    if(!entry&&restore&&p.current())p.showCharacter(p.current().id);
    if(cs.home||!p.current()){p.addDraft({entry:true});return}
    await p.refresh();
  }
  update(){
    const {cs,p,draft:d}=this;
    if(this.audition&&this.audition.state.characterId!==d?.id){this.audition.stop();this.audition=undefined}
    if(cs.editReturning)return;
    if(this.inRoom)p.loadTryScores(this.role);
    p.syncFaceSimilarity(false);
    if(!d?.canonicalId)return;
    if(cs.viewStep===4&&cs.usedIn.characterId!==d.id){cs.usedIn={characterId:d.id,rows:null};void p.loadUsedIn(d.id)}
    if(this.role&&this.role!==cs.reviewRole)cs.reviewRole=this.role;
  }
  save(){void this.p.persist();this.redraw()}
  async reload(){
    this.loraFiles=undefined;
    if(this.cs.dirty&&!await this.p.persist({immediate:true,touch:false}))return;
    await this.p.sync.loadLatest({apply:true});
    if(!this.signal.aborted)await this.p.refresh();
  }
  async manual(){
    if(!await this.p.persist({immediate:true,touch:false,manual:true}))throw Error(this.cs.storageError||this.p.tr('sharedSaveError'));
  }
  async activate(id:string){
    if(!this.p.showCharacter(id))return false;
    await this.p.persist({touch:false});await this.p.refresh();return true;
  }
  async close(id:string){
    const closed=this.p.closeTab(id);if(!closed)return;
    const [path,query]=location.hash.split('?'),params=new URLSearchParams(query);
    for(const key of ['characterId','work'])if(params.get(key)===id)params.delete(key);
    if(query&&query!==params.toString())history.replaceState(history.state,'',path+(params.size?'?'+params:''));
    if(closed.active&&!this.draft)this.p.addDraft({entry:true});
    else if(closed.active)await this.p.refresh();
    if(!closed.transient)await this.p.persist({immediate:true,touch:false,touchId:id});
  }
  async retry(){
    await this.p.sync.retryPreservingLocal();this.cs.sharedReady=true;this.cs.storageError='';
    if(!this.draft)this.p.addDraft({entry:true});else await this.p.refresh();
  }
  async export(pack:boolean){
    const d=this.draft;if(!d||this.blocked)return;
    if(!pack)return {text:this.p.store.exportJSON({items:[d],openIds:[d.id],activeId:d.id}),mime:'application/json',filename:'awiw-character-'+d.id+'.json'};
    if(!await this.p.persist({immediate:true,touch:false}))throw Error(this.p.tr('sharedSaveError'));
    return exportCharacterPack({id:d.id,fetcher:this.fetcher,signal:this.signal});
  }
  choose(){
    if(!this.ctx.chooseAsset||this.blocked)return;
    const {role,draft,cs}=this,epoch=cs.loadEpoch,own=++this.selection;
    const selected=()=>!this.signal.aborted&&own===this.selection&&this.draft?.id===draft.id&&epoch===cs.loadEpoch&&role===this.role;
    const labels:Record<string,string>={
      useThis:this.p.tr(role?'useReferenceAsset':'addCandidate'),
      assetsDescription:role?this.p.tr('chooseReferenceHelp',{view:this.p.tr('role_'+role)}):this.p.tr('chooseImageHelp'),
    };
    return this.ctx.chooseAsset({mediaType:'image',words:key=>labels[key],use:async (item,isCurrent=()=>true)=>{
      const current=()=>isCurrent()&&selected();
      if(!current()||!item.assetId)return false;
      const ok=await this.p.chooseAsset(role,item,current,this.signal);
      if(ok&&current()){if(!role){cs.candidateLook=item.assetId;cs.viewStep=1}else cs.looking={role,assetId:item.assetId};this.redraw()}
      return ok;
    }});
  }
  changeGeneration(next:Partial<Generation>){
    const settings=normalizeCharacterGeneration({...this.generation,...next});
    Object.assign(this.generation,settings);this.save();
  }
  setRole(role:string){
    if(this.role!==role){this.selection++;this.cs.looking={role:'',assetId:''}}
    this.cs.reviewRole=role;this.cs.viewStep=2;
    if(role!=='portrait'&&this.audition?.state.open)this.audition.close();
    this.redraw();
  }
  async removeVoice(){
    const id=this.draft.id;
    clearTimeout(this.cs.saveTimer??undefined);await this.p.sync.flush();
    if(this.draft?.id!==id||this.signal.aborted)return;
    const response=await this.fetcher(BASE+'/characters/'+encodeURIComponent(id)+'/voice',appRequestInit(undefined,{method:'DELETE'}));
    if(!response.ok)throw Error(this.p.tr('generationFailed'));
    await this.p.sync.loadLatest({apply:true});
  }
  clearReview(){
    clearTimeout(this.expiry);this.review=undefined;this.reviewingId='';this.reviewing++;
  }
  get expired(){
    return !this.review||Date.parse(this.review.expiresAt)<=Date.now()||this.p.sync.getStatus().revision!==this.review.revision;
  }
  async reviewTrash(id:string,deleteMaterials=false){
    this.clearReview();const epoch=this.reviewing;
    this.reviewingId=id;this.redraw();
    try{
      clearTimeout(this.cs.saveTimer??undefined);await this.p.sync.flush();
      const latest=await this.p.sync.loadLatest({apply:true});
      if(epoch!==this.reviewing)return;
      if(!this.trash.some(d=>d.id===id))throw Error(this.p.ex('targetChanged'));
      const {request,reviewDeletion}=this.deletion;
      const next=await reviewDeletion({request,id,revision:latest.revision,deleteMaterials});
      if(epoch!==this.reviewing)return;
      this.review=next;
      this.expiry=window.setTimeout(this.redraw,Math.max(0,Date.parse(next.expiresAt)-Date.now()+1));
    }catch{
      if(epoch===this.reviewing)throw Error(t('characterDelete.reviewError'));
    }finally{if(epoch===this.reviewing)this.reviewingId=''}
  }
  async purge(){
    const review=this.review;
    if(this.deleting||!review||this.expired||!this.trash.some(d=>d.id===review.characterId))throw Error(this.p.ex('targetChanged'));
    this.deleting=true;this.clearReview();this.redraw();
    try{
      const {request,confirmDeletion,readDeletion}=this.deletion;
      const input={id:review.characterId,request,review};
      const receipt=await confirmDeletion(input).catch(()=>readDeletion(input).catch(()=>null));
      const op=receipt?.operation;
      if(!op?.characterDeleted){
        const message=!op||op.status==='applying'?'pending':['partial','interrupted','failed'].includes(op.status)?op.status:'incomplete';
        throw Error(t('characterDelete.'+message));
      }
      this.ctx.toast?.(t('characterDelete.done'));
    }finally{this.deleting=false;await this.p.sync.loadLatest({apply:true});await this.p.refresh()}
  }
}
