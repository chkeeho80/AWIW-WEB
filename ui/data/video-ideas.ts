import {appRequest} from '../../shared/app-request.js';
import {getLocale,koEn} from '../../shared/i18n.js';
import {identity,kind,opaque,active,terminal} from '../../shared/video-idea-context.js';
import {STORAGE,availableModels,modelIssue,modelCredit,snapshot,restoreVideoIdeas,storeVideoIdea,trimVideoHistory} from '../../shared/video-idea-records.js';
import {STORAGE as legacyKey,contextKey,restoreVideoPromptAssistance,active as pending} from '../../shared/video-prompt-records.js';
import {composerExecutionRequest,composerEnvironmentBinding} from '../../shared/composer-execution-environment.js';
import {route,type VideoSession} from './create-video.ts';

type Model={id:string;name:string;provider:string;available?:boolean;environmentId?:string};
type Idea={id:string;prompt:string;approachId?:string;title?:string;summary?:string;beats?:{description:string}[]};
type Snapshot=ReturnType<typeof snapshot>;
type Credit=ReturnType<typeof modelCredit>;
type History={runId:string;model:Credit;snapshot:Snapshot};
type Entry=Partial<History>&{
  idea:string;usePrompt:boolean;candidates:Idea[];revisionDrafts:Record<string,string>;status?:string;error?:string;
  single?:History&{prompt:string};revision?:History&{candidate:Idea};lastRunId?:string;undo?:{before:string;after:string};
};
type Target=Omit<History,'runId'>&{id:string;key:string;kind:string;baseRunId?:string;candidateId?:string;status:string};
type Job={id:string;status:string;phase?:string;kind?:string;input:Record<string,string>};
const base='/api/video/ideas';
const invalid=()=>new Error(koEn('이 작업에 맞는 AI 응답을 확인하지 못했어요','No matching response for this scene'));
const read=(s:VideoSession,key:string)=>{
  try{return JSON.parse(s.ctx.storage?.getItem(key)||'null')}catch{s.storageError=true;return null}
};
export class VideoIdeas {
  private s:VideoSession;
  private update:()=>void;
  private task?:AbortController;
  private serial=0;
  private cache:ReturnType<typeof restoreVideoIdeas>;
  private records:Record<string,Entry>;
  private legacy:ReturnType<typeof restoreVideoPromptAssistance>&{records:Record<string,{snapshot?:{prompt:string};suggestion?:string}>};
  private legacyBusy=false;
  private timer?:number;
  private target?:Target;
  foreign=false;
  private checked='';
  private shown='';
  private results=new Map<Idea,History&{mode:string}>();
  /** Reading the picture comes before the ideas when a signed-in AI writes them. */
  phase='';
  private options:Model[]=[];private local='';private reader=false;
  ideas:Idea[]=[];error='';
  constructor(s:VideoSession,update:()=>void){
    this.s=s;this.update=update;
    this.cache=restoreVideoIdeas(read(s,STORAGE));this.records=this.cache.records;
    this.legacy=restoreVideoPromptAssistance(read(s,legacyKey)) as typeof this.legacy;
  }
  get busy(){return !!this.task||this.legacyBusy||this.foreign}
  private context(){
    const s=this.s,d=s.draft;
    return {environmentId:s.owner,executionEnvironmentId:s.execution,projectId:s.id,sceneId:s.id,recipeId:d.recipeId,mode:d.mode,
      sourceId:d.sourceId||'',...(d.lastSourceId?{lastSourceId:d.lastSourceId}:{}),...(d.mode==='reference'?{referenceSourceIds:d.referenceSourceIds||[]}:{}),
      includeAudio:d.generateAudio,duration:d.frames/d.fps,language:getLocale()==='ko'?'Korean':'English'};
  }
  private key(){return identity(this.context())}
  get row(){return this.records[this.key()]}
  get canUndo(){return !!this.row?.undo&&this.row.undo.after===this.s.draft.prompt}
  private save(){
    trimVideoHistory(this.records,this.key(),this.cache.run);
    try{this.s.ctx.storage?.setItem(STORAGE,JSON.stringify(this.cache))}catch{this.s.storageError=true}
  }
  private entry(){
    return this.records[this.key()]??={idea:'',usePrompt:false,candidates:[],revisionDrafts:{}};
  }
  /** The AI chosen in the settings answers here too. A signed-in one gets words only, so a picture needs the reader of this computer. */
  get model():Model|undefined{
    const s=this.s,writer=s.writers.find(w=>w.id===s.writer);
    if(!writer)return this.options.find(m=>m.id===this.local&&this.compatible(m));
    return s.draft.mode==='text'||this.reader?{id:writer.id,name:writer.name||writer.id,provider:'paid'}:undefined;
  }
  private compatible(m:Model){return !modelIssue(m,this.context())}
  get needsSetup(){
    if(this.checked!==this.catalogKey()||this.model)return false;
    return this.s.writer!=='local'||!this.options.length||this.options.some(m=>['modelNotPrepared','modelNeedsVision','textModelOnly'].includes(modelIssue(m,this.context())));
  }
  get ready(){return this.checked===this.catalogKey()&&!!this.model}
  private catalogKey(){return JSON.stringify([this.key(),this.s.execution])}
  edit(idea:string,usePrompt:boolean){
    if(!this.key())return;
    Object.assign(this.entry(),{idea:idea.slice(0,2000),usePrompt,touchedAt:Date.now()});
    this.save();this.update();
  }
  private show(){
    this.shown=this.key();this.results.clear();
    const row=this.row;
    if(row?.single)this.results.set({prompt:row.single.prompt,id:row.single.runId},{...row.single,mode:'prompt'});
    if(row?.revision)this.results.set(row.revision.candidate,{...row.revision,mode:'revision'});
    if(row?.runId&&row.snapshot)for(const idea of row.candidates){
      this.results.set(idea,{runId:row.runId,snapshot:row.snapshot,model:row.model||null,mode:'ideas'});
    }
    this.ideas=[...this.results.keys()];this.update();
  }
  credit(idea:Idea){return this.results.get(idea)?.model?.name}
  revisable(idea:Idea){return this.results.get(idea)?.mode!=='prompt'}
  changed(idea:Idea){
    const then=this.results.get(idea)?.snapshot,now=this.context();
    return !then||this.shown!==this.key()||then.prompt!==this.s.draft.prompt&&!this.canUndo||then.duration!==now.duration||
      then.includeAudio!==!!now.includeAudio||then.idea!==this.row?.idea||then.usePrompt!==!!this.row?.usePrompt;
  }
  private request(path:string,body?:object,signal=this.s.signal){
    return appRequest(path,{body,signal,fetcher:this.s.ctx.fetcher});
  }
  async refresh(){
    const s=this.s,serial=++this.serial,env=s.execution,key=this.key(),catalog=this.catalogKey();
    if(this.busy&&!this.foreign)return;
    this.error='';this.checked='';this.foreign=false;
    if(key)this.entry();
    this.show();
    const status=await this.request(base+'/status?environmentId='+encodeURIComponent(env));
    if(serial!==this.serial||catalog!==this.catalogKey()||s.signal.aborted)return;
    this.options=availableModels(status,env);
    const preferred=s.draft.mode==='text'?status.textModelId:status.imageModelId;
    this.reader=status.readerReady===true;
    this.local=this.options.find(m=>m.id===preferred&&this.compatible(m))?.id||this.options.find(m=>this.compatible(m))?.id||'';
    this.checked=catalog;
    const match:Job|undefined=key&&[status.activeRun,...(status.runs||[])].find(j=>j&&opaque(j.id)&&identity(j.input)===key);
    this.foreign=active(status.activeRun)&&status.activeRun?.id!==match?.id;
    this.update();
    const stored=this.cache.run;
    const target=stored?.key===key?stored:null;
    if(target||match&&match.id!==this.row?.lastRunId){
      const id=target?.id||match!.id,input=match?.input||{};
      const model=target?.model||modelCredit({id:input.modelId,name:input.modelName});
      const task=this.task=new AbortController();this.update();
      try{
        const job=(await this.request(base+'/runs/'+encodeURIComponent(id),undefined,task.signal)).run;
        if(task.signal.aborted||this.key()!==key||job?.id!==id)return;
        await this.receive(job,target||{id,key,model,kind:kind(match),baseRunId:input.baseRunId,candidateId:input.candidateId,
          snapshot:snapshot({...input,usePrompt:input.mode!=='text'&&!!input.prompt}),status:job.status},task);
      }catch(e){if(!task.signal.aborted)this.error=(e as Error).message}
      finally{this.end(task)}
    }
  }
  clear(){
    this.serial++;this.task?.abort();this.task=undefined;this.target=undefined;
    this.foreign=false;this.checked='';this.options=[];this.ideas=[];this.results.clear();this.error='';
  }
  stop(){this.clear();clearTimeout(this.timer)}
  private end(task:AbortController){if(this.task===task){this.task=undefined;this.target=undefined;this.update()}}
  cancel(){
    const old=this.legacy.run;
    if(this.legacyBusy&&old){
      void this.request(route(old.environmentId)+'/prompt-assist/jobs/'+encodeURIComponent(old.promptId)+'/cancel',{}).catch(this.s.fail);
      return;
    }
    const id=this.target?.id;
    if(!this.task)return;
    this.task.abort();this.end(this.task);
    if(id)void this.request(base+'/runs/'+encodeURIComponent(id)+'/cancel',{}).catch(this.s.fail);
  }
  async resume(){
    const target=this.legacy.run,s=this.s;
    if(!target||s.signal.aborted||this.legacyBusy)return;
    this.legacyBusy=true;this.update();
    try{
      const data=await this.request(route(target.environmentId)+'/prompt-assist/jobs/'+encodeURIComponent(target.promptId));
      const job=data.job||data;
      if(s.signal.aborted)return;
      if(job.promptId&&job.promptId!==target.promptId||job.settings?.sourceId&&job.settings.sourceId!==JSON.parse(target.contextKey)[4])throw invalid();
      if(pending(job)||job.status==='complete'&&job.suggestionPending){
        this.timer=window.setTimeout(()=>{this.legacyBusy=false;void this.resume()},s.ctx.pollMs||1500);return;
      }
      const row=this.legacy.records[target.contextKey];
      if(job.status==='complete'&&typeof job.suggestion==='string'&&job.suggestion.length<=16000){
        row.suggestion=job.suggestion;row.snapshot=target.snapshot;
      }
      this.legacy.run=null;
      try{s.ctx.storage?.setItem(legacyKey,JSON.stringify(this.legacy))}catch{s.storageError=true}
    }catch(e){s.fail(e)}
    this.legacyBusy=false;this.update();
  }
  get recovered(){
    const row=this.legacy.records[contextKey(this.context())];
    return row?.snapshot?.prompt===this.s.draft.prompt?row?.suggestion:'';
  }
  useRecovered(){
    if(!this.recovered||!this.s.canEdit()||this.busy)return;
    const row=this.entry(),after=this.recovered!;
    row.undo={before:this.s.draft.prompt,after};
    this.s.draft.prompt=after;this.s.changed();this.save();
  }
  private async receive(job:Job,target:Target,task:AbortController){
    const {signal}=task;
    for(;;){
      signal.throwIfAborted();
      if(!job||job.id!==target.id||identity(job.input)!==target.key||kind(job)!==target.kind||
         target.model&&job.input.modelId!==target.model.id||
         target.kind==='revision'&&(job.input.baseRunId!==target.baseRunId||job.input.candidateId!==target.candidateId))throw invalid();
      if(!active(job))break;
      this.target=target;if(this.phase!==job.phase){this.phase=job.phase||'';this.update()}
      this.cache.run={...target,baseRunId:target.baseRunId||'',candidateId:target.candidateId||'',phase:'',completedStages:0,status:job.status};this.save();
      await new Promise(resolve=>setTimeout(resolve,this.s.ctx.pollMs||1500));signal.throwIfAborted();
      job=(await this.request(base+'/runs/'+encodeURIComponent(target.id),undefined,signal)).run;
    }
    if(!terminal(job.status))throw invalid();
    const row=this.records[target.key];
    if(!row)return;
    storeVideoIdea(row,job,target,target.model,invalidMessage);
    if(this.cache.run?.id===job.id)this.cache.run=null;
    this.save();
    if(this.key()!==target.key)return;
    if(row.status!=='complete')this.error=row.error||invalidMessage();
    this.show();
  }
  async generate(mode:'ideas'|'prompt'|'revision',instruction:string,candidate?:Idea){
    const s=this.s,model=this.model;
    if(!s.canEdit()||s.working||this.busy||!model||!this.ready)return;
    const d=s.draft,before=d.prompt,task=this.task=new AbortController(),signal=task.signal;
    const prior=candidate&&this.results.get(candidate),entry=this.entry();
    this.error='';this.phase='';this.update();
    try{
      if(mode==='revision'&&(!candidate||!prior||!this.revisable(candidate)||this.changed(candidate)||!instruction.trim()))throw invalid();
      if(d.mode==='text'&&!before.trim()&&!instruction.trim())throw invalid();
      if(d.mode==='image'&&!s.sources.has(d.sourceId)||d.lastSourceId&&!s.sources.has(d.lastSourceId)||
        d.mode==='reference'&&(!d.referenceSourceIds?.length||d.referenceSourceIds.some((id:string)=>!s.sources.has(id))))throw invalid();
      const key=this.key(),ctx=this.context();
      if(!key||d.referenceAudioSourceIds?.length||d.referenceVideoSourceIds?.length)throw invalid();
      if(mode!=='revision')entry.idea=instruction;
      const snap=snapshot({...ctx,prompt:before,idea:entry.idea,usePrompt:entry.usePrompt});
      const body={...(model.provider==='paid'?{brain:model.id}:{modelId:model.id}),...ctx,...(mode==='revision'?{baseRunId:prior!.runId,candidateId:candidate!.id,instruction}:
        {idea:instruction,prompt:mode==='prompt'||d.mode==='text'||entry.usePrompt?before:''})};
      const binding=model.provider==='comfy'||model.id.startsWith('comfy-te-')?composerEnvironmentBinding(s.environments,s.execution):null;
      const suffix=mode==='revision'?'/revisions':mode==='prompt'?'/prompts':'/runs';
      const job=(await this.request(base+suffix,composerExecutionRequest({executionBinding:binding},body),signal)).run;
      if(!opaque(job?.id))throw invalid();
      await this.receive(job,{id:job.id,key,kind:mode,model:modelCredit(model),status:job.status,
        baseRunId:prior?.runId,candidateId:candidate?.id,snapshot:snap},task);
    }catch(e){if(!signal.aborted)this.error=(e as Error).message}
    finally{this.end(task)}
  }
  apply(idea?:Idea,confirmed=false){
    const s=this.s,entry=this.row,result=idea&&this.results.get(idea);
    if(!s.canEdit()||this.busy||s.working||!entry)return;
    if(!idea&&this.canUndo){s.draft.prompt=entry.undo!.before;delete entry.undo}
    else if(idea&&result&&this.shown===this.key()&&(!this.changed(idea)||confirmed)){
      entry.undo={before:s.draft.prompt,after:idea.prompt};s.draft.prompt=idea.prompt;
    }else{this.error=invalidMessage();this.update();return}
    this.save();s.changed();
    const action=!idea?'undoIdea':result?.mode==='prompt'?'rewrite':result?.mode==='revision'?'revision':'idea';
    void this.request('/api/reminique/video-choice',{projectId:s.id,action,approach:idea?.approachId||''}).catch(s.fail);
  }
}
function invalidMessage(){return invalid().message}
