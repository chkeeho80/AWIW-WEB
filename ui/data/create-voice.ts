import type {ChooseAsset,CreationContext} from './creation-context.ts';
import {readMedia} from '../../shared/read-media.js';
import {loadPeaks} from '../../shared/voice-wave.js';
import {appRequest} from '../../shared/app-request.js';
import {active,bounded,canPrepareRuntime,checkedVoicePreview,voicePreviewDelay,COSY_MODEL,folderInvalid,hasSavedResult,microphoneError,phase,prerequisiteStates,
  restoreReference,restoreSource,restoreVoiceDraft,runtimePrerequisite,safeVoiceMediaUrl,
  sttModel,tr,ttsModel,TTS_MODEL,validId,voiceInputIssue,voicePayload,voiceRuntime,voiceSpeakers,voiceWork,
  VOICES,ASR_MODEL} from '../../shared/voice-authoring.js';
import {createVoiceAudition,restoreCharacterDraft} from '../../shared/voice-audition.js';
import {voiceReferences} from '../../shared/voice-references.js';
import {createVoiceMicrophone} from '../../shared/voice-microphone.js';


type Source=NonNullable<ReturnType<typeof restoreSource>>;
type Draft=ReturnType<typeof restoreVoiceDraft>;
type Mode='tts'|'stt';
export type Purpose='source'|'reference';
type Receipt={assetId?:string;workId?:string;route?:string;text?:string;savedAt?:string};
export type VoiceRun={
  id:string;kind:Mode;status:string;purpose?:string;phase?:string;progress?:number|{value:number;max:number};createdAt?:string;completedAt?:string;updatedAt?:string;
  error?:string|{message:string};result?:{text?:string;url?:string;duration?:number;audioProcessing?:{type:string;status:string}};
  settings?:Partial<Draft>&{modelId?:string;voice?:string;referenceSource?:Source};source?:Source;referenceSource?:Source;saved?:Receipt;
};
export type VoiceWork={
  mode:Mode;draft:Draft;source:Source|null;reference:Source|null;referenceChoice:string;referenceTextVersion:number;
  referenceAsr:ReturnType<typeof import('../../shared/voice-authoring.js').restoreReferenceAsr>;
  textSource:ReturnType<typeof import('../../shared/voice-authoring.js').restoreTextSource>;
  transcript:string;transcriptEdited:boolean;transcripts:Record<string,{text:string;edited:boolean}>;
  jobIds:string[];selectedJobId:string;resultName:string;
};
type MicState={status:string;elapsedSeconds:number;supported:boolean;error?:{code?:string};stopReason?:string};
export type VoiceContext=CreationContext<VoiceWork>&{chooseAsset:ChooseAsset;microphoneFactory?:typeof createVoiceMicrophone};
type Setup={status:string;message?:string;progress?:number};
type Catalog={setupStatus?:Setup;setup?:Setup;output?:{root:string};outputDirectory?:string;
  voicePresets?:{id:string;ready:boolean;language:string;gender:string;name?:string;url?:string}[]};
export const runAudio=(job?:VoiceRun)=>job?.kind==='tts'&&job.status==='complete'?
  safeVoiceMediaUrl(job.result?.url||'/api/voice/runs/'+encodeURIComponent(job.id)+'/file'):'';
const runPath=(id:string)=>'/api/voice/runs/'+encodeURIComponent(id);
const message=(e:unknown)=>(e as Error).message||tr('error');

export class VoiceSession {
  readonly ctx:VoiceContext;
  readonly work:VoiceWork;
  readonly refs:ReturnType<typeof voiceReferences>;
  readonly cast:ReturnType<typeof createVoiceAudition>;
  private lifetime=new AbortController();
  readonly signal=this.lifetime.signal;
  readonly paint:()=>void;
  readonly save:(edit?:boolean)=>void;
  readonly mic:ReturnType<typeof createVoiceMicrophone>;
  micState:MicState={status:'idle',elapsedSeconds:0,supported:false};
  private micEpoch=0;
  private ending=false;
  private timer?:number;
  private polling=false;
  private mutations=0;
  private checking=new Map<string,Promise<boolean>>();
  private recent:VoiceRun[]=[];
  private previewRequest?:AbortController;
  private previewCache=new Map<string,string>();
  previewBusy='';previewUrl='';previewId='';previewMessage='';
  catalog?:Catalog;
  /** The model list has been answered for this work, with models or without. Until then a screen does not say that something is missing. */
  asked=false;
  loading=false;uploading=false;settingUp=false;submitting=false;saving=false;cancelling=false;importing=false;
  jobs:VoiceRun[]=[];others:VoiceRun[]=[];peek?:VoiceRun;
  error='';historyError='';storageError=false;
  constructor(ctx:VoiceContext,value:unknown,paint:()=>void,save:(edit?:boolean)=>void){
    this.ctx=ctx;this.work=voiceWork(value) as VoiceWork;
    this.paint=()=>{if(!this.signal.aborted)paint()};
    this.save=edit=>{if(!this.signal.aborted)save(edit)};
    const referenceRequest=(url:string,body?:object,method?:string)=>appRequest(url,{method,body,fetcher:ctx.fetcher,fallback:tr('error')});
    this.refs=voiceReferences({state:this.work,runtime:this,alive:()=>!this.signal.aborted,canChoose:()=>!this.importing,busy:()=>this.busy,
      request:this.request,referenceRequest,paint:this.paint,persist:this.save,syncText:this.paint,resetView:this.paint});
    this.cast=createVoiceAudition({request:this.request,getDraft:()=>{
      this.draft.character??=restoreCharacterDraft(undefined);return this.draft;
    },onChange:(edited?:boolean)=>edited?this.save(true):this.paint(),toast:(message='',details?:{kind:string})=>ctx.toast(message,details),
    setLine:(text='')=>{if(!this.draft.text.trim())this.draft.text=text}});
    this.mic=(ctx.microphoneFactory||createVoiceMicrophone)({getWindow:()=>window,maxSeconds:120,onState:(v?:MicState)=>{
      if(!v||this.signal.aborted)return;
      this.micState=v;
      if(v.status==='error')this.error=microphoneError(v.error?.code);
      this.paint();
      if(v.status==='idle'&&v.stopReason&&!this.ending)void this.finishRecording();
    }});
    this.micState=this.mic.getState();
  }
  get draft(){return this.work.draft}
  get tts(){return this.work.mode==='tts'}
  get character(){return this.tts&&this.draft.way==='character'}
  get cosy(){return this.tts&&this.draft.model===COSY_MODEL}
  get modelId(){return this.tts?this.draft.model:this.draft.sttModel}
  get model(){return voiceRuntime(this.catalog,this.modelId)}
  get root(){return this.catalog?.output?.root||this.catalog?.outputDirectory}
  get speakers(){
    const rows=voiceRuntime(this.catalog,this.draft.model)?.voices;
    return voiceSpeakers({selected:this.draft.speaker,ready:this.model?.ready,speakers:rows?.length?rows:VOICES});
  }
  get setupState(){return this.catalog?.setupStatus||this.catalog?.setup}
  get installing(){return this.settingUp||this.setupState?.status==='running'}
  get takes(){return this.jobs.filter(job=>job.kind==='tts')}
  get running(){return this.jobs.find(active)}
  get selected(){return this.jobs.find(x=>x.id===this.work.selectedJobId)}
  get playingJob(){
    const job=this.selected;
    if(!this.tts&&job?.source&&!this.matchesSource(job))return;
    return this.peek||(job?.kind===this.work.mode?job:undefined);
  }
  get recording(){return this.ending||['requesting','recording','processing'].includes(this.micState.status)}
  get casting(){
    const x=this.cast.state;
    return this.cast.auditioning()||x.directing||x.starting||x.keeping>=0||x.dismissing;
  }
  get busy(){return !!(this.submitting||this.uploading||this.installing||this.saving||this.cancelling||this.recording||
    this.running||this.casting||this.previewBusy)}
  get reason(){
    if(this.character)return this.cast.blocker();
    if(this.previewBusy)return tr('speakerPreviewWorking');
    if(this.recording)return tr(this.micState.status==='requesting'?'microphoneRequesting':
      this.micState.status==='recording'?'microphoneRecording':'microphonePreparing',{time:Math.floor(this.micState.elapsedSeconds)});
    if(this.uploading)return tr('uploading');
    if(this.installing)return tr('installing');
    if(this.submitting)return tr('submitting');
    if(this.running)return phase(this.running);
    if(this.loading)return tr('refreshing');
    if(this.model?.ready&&this.tts&&!this.cosy&&this.speakers.some(x=>x.id===this.draft.speaker&&x.unavailable))return tr('speakerUnknown');
    return voiceInputIssue(this.work,this.model);
  }
  fail=(e:unknown)=>{if(!this.signal.aborted&&(e as Error)?.name!=='AbortError'){this.error=message(e);this.paint()}};
  request=(url:string,body?:object,method?:string)=>appRequest(url,{method,body,fetcher:this.ctx.fetcher,signal:this.signal,
    isCurrent:()=>!this.signal.aborted,fallback:tr('error'),extra:reply=>{
      const detail=reply?.error;
      if(detail?.code==='voice-comfy-python-required'&&detail.action==='openLauncher'){
        const status=detail.prerequisite?.status;
        if(this.model)this.model.runtimePrerequisite={id:'comfy-python',ready:false,status:prerequisiteStates.has(status)?status:'unknown',action:'openLauncher'};
      }
      return {};
    }});
  async start(){
    await Promise.allSettled([this.refresh(),this.poll(),this.refs.pollReferenceAsr(),this.character?this.characters():null]);
    const schedule=()=>{
      if(this.signal.aborted)return;
      this.timer=window.setTimeout(async()=>{
        if(!document.hidden){
          await Promise.allSettled([this.poll(),this.refs.pollReferenceAsr(),this.character?this.cast.poll():null,
            this.installing||runtimePrerequisite(this.model)?.status==='preparing'?this.refresh():null]);
        }
        schedule();
      },this.ctx.pollMs??(this.busy||this.refs.referenceActive(this.work.referenceAsr)?1500:6000));
    };
    schedule();
  }
  dispose(){
    this.previewRequest?.abort();this.refs.stopReferenceAsr();this.lifetime.abort();clearTimeout(this.timer);this.micEpoch++;this.mic.dispose();
  }
  async characters(){
    if(!this.cast.state.characters)await this.cast.load();
    if(!this.signal.aborted)await this.cast.poll();
  }
  change(){this.error='';this.save(true)}
  private canPickSpeaker(id:string){
    return !this.busy&&this.draft.speaker!==id&&this.speakers.some(x=>x.id===id&&!x.unavailable);
  }
  pickSpeaker(id:string,event?:Event){
    if(!this.canPickSpeaker(id))return false;
    this.draft.speaker=id;this.clearPreview();
    if(event)this.ctx.workControls.select(event,'voice',id);
    this.change();return true;
  }
  prepareSetting(field:string,value:unknown){
    if(this.busy||typeof value!=='string')return;
    if(field==='voice'&&this.canPickSpeaker(value))return ()=>this.pickSpeaker(value);
    if(field==='instruct'&&value.length<=500)return ()=>{this.draft.instruct=value;this.change();return true};
  }
  mode(value:Mode){
    if(this.busy)return;
    this.ctx.workControls.invalidate();
    this.work.mode=value;this.peek=undefined;this.clearPreview();this.change();
    if(this.character)void this.characters();else{void this.refs.ensureDefaultReference();void this.otherTakes()}
  }
  way(value:string){
    if(this.busy)return;
    this.draft.way=value;this.mode('tts');
  }
  async refresh(){
    if(this.loading||this.signal.aborted)return;
    this.loading=true;this.paint();
    try{this.catalog=await this.request('/api/voice/catalog');this.error=''}
    catch(e){this.fail(e)}
    finally{this.loading=false;this.asked=true;this.paint();if(!this.signal.aborted)this.refs.resume()}
  }
  async setup(reference=false){
    const id=reference?this.work.referenceAsr?.modelId||this.draft.sttModel:this.modelId;
    if(this.busy||this.loading||!canPrepareRuntime(voiceRuntime(this.catalog,id)))return;
    this.settingUp=true;this.paint();
    try{
      const result=await this.request('/api/voice/setup',this.tts&&!reference?{kind:'tts',modelId:this.modelId}:{kind:'stt'});
      this.catalog={...this.catalog,setupStatus:result.setup};await this.refresh();
    }catch(e){this.fail(e)}
    finally{this.settingUp=false;this.paint();if(!this.signal.aborted)this.refs.resume()}
  }
  hub(id=this.modelId){
    if(this.installing||this.loading)return;
    const bundle=id===ASR_MODEL?'qwen3-asr-06b':id,env=voiceRuntime(this.catalog,id)?.environmentId||'';
    this.ctx.navigate?.('comfy','model-hub?'+new URLSearchParams({intent:'voice',environmentId:env,bundle,returnTo:'composer/voice'}));
  }
  private matchesSource(job:VoiceRun){
    const src=job.source,current=this.work.source;
    return !src||src.id===current?.id&&(!src.revision||!current?.revision||src.revision===current.revision);
  }
  private accept(run:VoiceRun,select=false){
    if(!run||!validId(run.id)||run.purpose==='reference'||!['tts','stt'].includes(run.kind))return;
    const index=this.jobs.findIndex(x=>x.id===run.id);
    if(index>=0)this.jobs[index]=run;else this.jobs.unshift(run);
    const w=this.work;
    if(!w.jobIds.includes(run.id))w.jobIds.unshift(run.id);
    if(select||!w.selectedJobId)w.selectedJobId=run.id;
    if(w.selectedJobId===run.id&&run.kind==='stt'&&this.matchesSource(run)&&run.status==='complete'&&typeof run.result?.text==='string'){
      const edit=w.transcripts[run.id];
      w.transcript=bounded(edit?.text??run.result.text,64000);w.transcriptEdited=!!edit?.edited;
    }
  }
  select(job:VoiceRun){
    if(this.busy)return;
    this.clearPreview();this.peek=undefined;this.work.mode=job.kind;this.work.resultName='';
    if(job.kind==='stt')this.work.source=restoreSource(job.source)||this.work.source;
    this.accept(job,true);this.save();void this.otherTakes();
  }
  editTranscript(text:string,edited=true){
    const w=this.work,job=this.playingJob;w.transcript=text;w.transcriptEdited=edited;
    if(job?.kind==='stt')w.transcripts[job.id]={text,edited};
    this.save(true);
  }
  private async available(job:VoiceRun){
    const url=runAudio(job);
    if(!url)return false;
    const known=this.checking.get(url);
    if(known)return known;
    const pending=Promise.resolve().then(()=>this.ctx.fetcher(url,{headers:{Range:'bytes=0-0'},signal:this.signal})).then(res=>{
      void res.body?.cancel();
      if(!res.ok&&res.status!==404)this.checking.delete(url);
      return res.ok;
    }).catch(()=>{this.checking.delete(url);return false});
    this.checking.set(url,pending);
    return pending;
  }
  // A slow file from another work must not delay the current take, its stop button or the next poll.
  private async otherTakes(){
    if(!this.tts||this.character)return;
    const rows=this.recent;
    const available=await Promise.all(rows.map(job=>this.available(job)));
    if(this.signal.aborted||rows!==this.recent)return;
    this.others=rows.filter((_,i)=>available[i]);
    if(this.peek&&!this.others.some(x=>x.id===this.peek?.id))this.peek=undefined;
    this.paint();
  }
  async poll(){
    if(this.polling||this.signal.aborted||this.submitting||this.cancelling||this.saving)return;
    const w=this.work,revision=this.mutations;
    this.polling=true;
    try{
      const page=await this.request('/api/voice/runs');
      if(revision!==this.mutations)return;
      if(!Array.isArray(page.items))throw Error(tr('error'));
      const rows:VoiceRun[]=page.items.filter((j:VoiceRun)=>j&&validId(j.id)&&j.purpose!=='reference');
      const ids=[...w.jobIds],before=w.selectedJobId,transcript=w.transcript;
      for(const id of ids){
        let row=rows.find(x=>x.id===id);
        if(!row){
          try{
            const detail=await this.request(runPath(id));row=detail.run||detail;
          }catch(e){
            if(revision!==this.mutations)return;
            if((e as {statusCode?:number}).statusCode!==404)throw e;
            w.jobIds=w.jobIds.filter(x=>x!==id);this.jobs=this.jobs.filter(x=>x.id!==id);
            if(w.selectedJobId===id)w.selectedJobId='';
          }
        }
        if(revision!==this.mutations)return;
        if(row?.id===id)this.accept(row);
      }
      this.jobs.sort((a,b)=>w.jobIds.indexOf(a.id)-w.jobIds.indexOf(b.id));
      this.recent=rows.filter(x=>!w.jobIds.includes(x.id)&&runAudio(x))
        .sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,24);
      void this.otherTakes();
      this.historyError='';
      if(before!==w.selectedJobId||ids.length!==w.jobIds.length||transcript!==w.transcript)this.save();
    }catch(e){this.historyError=message(e)}
    finally{this.polling=false;this.paint()}
  }
  async generate(){
    if(this.busy||this.reason||this.peek||this.signal.aborted)return;
    if(this.character)return this.cast.generate();
    this.mutations++;this.submitting=true;this.error='';this.paint();
    try{
      const value=await this.request('/api/voice/runs',voicePayload(this.work));
      const run=value.run||value;
      if(!validId(run.id)||run.kind!==this.work.mode||run.purpose==='reference')throw Error(tr('error'));
      if(!this.tts){this.work.transcript='';this.work.transcriptEdited=false}
      this.work.resultName='';this.accept(run,true);this.save(true);
    }catch(e){this.fail(e)}
    finally{this.submitting=false;this.paint()}
  }
  async cancel(){
    if(this.cast.auditioning())return this.cast.cancel();
    const job=this.running;if(!job||this.cancelling)return;
    this.mutations++;this.cancelling=true;this.paint();
    try{const data=await this.request(runPath(job.id),{},'DELETE');this.accept(data.run||data);this.save()}
    catch(e){this.fail(e)}
    finally{this.cancelling=false;this.paint()}
  }
  async saveResult(job:VoiceRun){
    if(this.busy||job!==this.playingJob||job!==this.selected||job.status!=='complete'||hasSavedResult(job))return;
    const w=this.work;
    if(job.kind==='tts'&&folderInvalid(this.draft.folder||'')){this.error=tr('saveFolderHelp');this.paint();return}
    const body={...(w.resultName.trim()?{name:w.resultName.trim()}:{}),
      ...(job.kind==='stt'?{text:w.transcript}:{folder:this.draft.folder})};
    this.mutations++;this.saving=true;this.error='';this.paint();
    try{
      const value=await this.request(runPath(job.id)+'/save',body);
      const saved=value.work?{workId:value.work.workId||value.work.id,route:value.work.route,text:value.work.text,savedAt:value.work.savedAt}:
        {assetId:value.asset?.id||value.asset?.assetId,route:value.route||value.asset?.route};
      const receipt=value.run||{...job,saved};
      if(receipt.id!==job.id||!hasSavedResult(receipt))throw Error(tr('error'));
      this.accept(receipt);this.save();this.ctx.toast(tr(job.kind==='tts'?'savedAudio':'savedText'));
    }catch(e){this.fail(e)}
    finally{this.saving=false;this.paint()}
  }
  reuse(job:VoiceRun){
    if(this.busy||!job.settings)return;
    this.ctx.workControls.fresh();
    const w=this.work,d=this.draft,v=job.settings;
    if(job.kind==='tts'){
      this.refs.stopReferenceAsr({forget:true});
      w.draft=restoreVoiceDraft({...v,...(ttsModel(v.modelId||v.model)!==TTS_MODEL?{instruct:d.instruct}:{}),
        sttLanguage:d.sttLanguage,sttModel:d.sttModel,folder:d.folder});
      const ref=restoreReference(job.referenceSource||v.referenceSource,v) as Source|null;
      w.reference=ref;w.referenceChoice=ref?.presetId||(ref?'custom':'auto');w.referenceTextVersion++;
    }else{
      d.sttLanguage=v.language||'Auto';d.sttModel=sttModel(v.modelId||v.model);w.source=restoreSource(job.source)||w.source;
    }
    if(job.kind==='tts')this.work.textSource=null;
    this.mode(job.kind);
  }
  peaks(url:string){return loadPeaks(url,window,120,this.ctx.fetcher)}
  private replaceSource(source:Source|null){
    const w=this.work;
    if(w.source?.id!==source?.id||w.source?.revision!==source?.revision){
      w.transcript='';w.transcriptEdited=false;w.resultName='';
    }
    w.source=source;
  }
  remove(purpose:Purpose){
    if(this.busy)return;
    if(purpose==='source')this.replaceSource(null);
    else{
      this.refs.stopReferenceAsr({forget:true});this.work.referenceChoice='custom';this.work.reference=null;
      this.draft.referenceText='';this.work.referenceTextVersion++;
    }
    this.change();
  }
  private async readSource(body:{assetId:string}|{name:string;dataUrl:string}){
    const reply=await this.request('/api/voice/sources',body),source=restoreSource(reply.source||reply);
    if(!source||'assetId' in body&&source.assetId&&source.assetId!==body.assetId)throw Error(tr('sourceMissing'));
    return source;
  }
  // Resolve a library handoff before creating its work or replacing the active voice session.
  async importSource(assetId:string){
    this.uploading=true;this.error='';this.paint();
    try{return await this.readSource({assetId})}
    finally{this.uploading=false;this.paint()}
  }
  async upload(input:File|{assetId:string},purpose:Purpose,auto=true,micToken?:number){
    if(this.signal.aborted||this.uploading||this.busy&&micToken===undefined)return false;
    this.uploading=true;this.error='';this.paint();
    const w=this.work,version=w.referenceTextVersion,prior=w.reference;
    if(purpose==='reference')this.refs.stopReferenceAsr({forget:true});
    let accepted=false;
    try{
      const body=input instanceof File?{name:input.name,dataUrl:await readMedia(input,this.signal)}:input;
      if(this.signal.aborted||micToken!==undefined&&micToken!==this.micEpoch)return false;
      const source=await this.readSource(body);
      if(purpose==='reference'){
        w.reference=source;w.referenceChoice=source.presetId||'custom';w.mode='tts';
        if(auto&&prior&&version===w.referenceTextVersion){w.draft.referenceText='';w.referenceTextVersion++}
      }else{this.replaceSource(source);w.mode='stt'}
      accepted=true;this.peek=undefined;this.save(true);return true;
    }catch(e){this.fail(e);return false}
    finally{
      this.uploading=false;this.paint();
      if(accepted&&auto&&purpose==='reference')void this.refs.startReferenceAsr();
    }
  }
  async record(){
    if(this.tts||this.busy||!this.model?.ready||this.signal.aborted)return;
    this.micEpoch++;this.error='';
    try{await this.mic.start()}catch(e){if((e as Error).name!=='AbortError'){this.error=microphoneError((e as {code:string}).code);this.paint()}}
  }
  abortRecording(){if(this.uploading)return;this.micEpoch++;this.ending=false;this.mic.cancel();this.paint()}
  async finishRecording(){
    if(this.ending||this.tts||this.signal.aborted)return;
    const token=this.micEpoch;this.ending=true;this.paint();
    try{
      const capture=await this.mic.stop();
      if(!capture||token!==this.micEpoch||this.signal.aborted)return;
      if(await this.upload(capture.file,'source',false,token)&&token===this.micEpoch&&!this.signal.aborted){
        this.ending=false;await this.generate();
      }
    }catch(e){if(token===this.micEpoch)this.fail(e)}
    finally{if(token===this.micEpoch){this.ending=false;this.paint()}}
  }
  previewFailed(){
    this.previewCache.delete(this.modelId+'/'+this.previewId);this.clearPreview();
    this.previewMessage=tr('speakerPreviewLoadError');this.paint();
  }
  clearPreview(){this.previewRequest?.abort();this.previewRequest=undefined;this.previewBusy=this.previewUrl=this.previewId=this.previewMessage='';this.paint()}
  async preview(id:string){
    const item=this.speakers.find(x=>x.id===id);
    if(this.busy||!item||item.unavailable||this.cosy)return;
    this.clearPreview();
    const modelId=this.modelId,key=modelId+'/'+id;
    const {signal}=this.previewRequest=new AbortController();
    const current=()=>!signal.aborted&&!this.signal.aborted&&this.modelId===modelId;
    this.previewId=id;this.previewUrl='';this.previewMessage='';
    const hit=this.previewCache.get(key)||(item.preview.status==='complete'?item.preview.url:'');
    if(hit){this.previewUrl=hit;this.paint();return}
    const existing=validId(item.preview.id)&&active(item.preview);
    if(!existing&&(!this.model?.ready||item.preview.canGenerate===false)){this.previewId='';this.previewMessage=tr('speakerPreviewUnavailable');this.paint();return}
    this.previewBusy=id;this.previewMessage=tr('speakerPreviewPreparing',{name:item.label});this.paint();
    try{
      let pending=item.preview;
      for(let i=0;i<120&&current();i++){
        const resume=validId(pending.id)&&['queued','running'].includes(pending.status);
        const response=await appRequest(resume?'/api/voice/previews/'+encodeURIComponent(pending.id):'/api/voice/previews',
          {fetcher:this.ctx.fetcher,body:resume?undefined:{modelId,voice:id},signal,isCurrent:current,fallback:tr('speakerPreviewFailed')});
        if(!current())return;
        const row=checkedVoicePreview(response.preview,modelId,id);
        if(row.status==='complete'){
          const url=row.url;if(!url)throw Error(tr('speakerPreviewLoadError'));
          this.previewCache.set(key,url);this.previewUrl=url;return;
        }
        if(!['running','queued'].includes(row.status))throw Error(tr(row.status==='cancelled'?'speakerPreviewCancelled':'speakerPreviewFailed'));
        this.previewMessage=tr(row.status==='queued'?'speakerPreviewQueued':'speakerPreviewPreparing',{name:item.label});this.paint();
        pending=row;await voicePreviewDelay(signal);
      }
      if(current())this.previewMessage=tr('speakerPreviewWaiting');
    }catch(e){if(current())this.previewMessage=message(e)}
    finally{if(current()){this.previewBusy='';if(this.previewUrl)this.previewMessage='';else this.previewId='';this.paint()}}
  }
}
