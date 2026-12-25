import type {ChooseAsset,CreationContext} from './creation-context.ts';
import {readMedia} from '../../shared/read-media.js';
import {loadVoiceShape} from '../../shared/voice-wave.js';
import {appRequest} from '../../shared/app-request.js';
import {active,bounded,canPrepareRuntime,exampleLine,folderInvalid,hasSavedResult,phase,prerequisiteStates,
  restoreReference,restoreSource,restoreVoiceDraft,runtimePrerequisite,safeVoiceMediaUrl,
  sttModel,tr,validId,voiceDirection,voiceInputIssue,voicePayload,voiceRuntime,voiceTakes,voiceWork,
  ASR_MODEL} from '../../shared/voice-authoring.js';
import {readerCode,rememberedDial,mixedDial,VOICE_STARTS} from '../../shared/voice-direction.js';
import {base as castPath,createVoiceAudition,restoreCharacterDraft} from '../../shared/voice-audition.js';
import {voiceReferences} from '../../shared/voice-references.js';
import {createVoiceMicrophone,microphoneProblem} from '../../shared/voice-microphone.js';

type Source=NonNullable<ReturnType<typeof restoreSource>>;
type Dial=Record<'age'|'who'|'voice'|'heart'|'scene'|'pace',number>;
// english: the person's own direction (of) as it is sent, and the nearest turned words to draw it with.
type Draft=Omit<ReturnType<typeof restoreVoiceDraft>,'english'|'dial'>&{dial:Dial;english:{of:string;english:string;look?:Pick<Dial,'heart'|'voice'|'pace'>}|null};
type Mode='tts'|'stt';
export type Purpose='source'|'reference';
type Receipt={assetId?:string;workId?:string;route?:string;text?:string;savedAt?:string};
export type VoiceRun={
  id:string;kind:Mode;status:string;purpose?:string;batchId?:string;take?:number;phase?:string;progress?:number|{value:number;max:number};createdAt?:string;completedAt?:string;updatedAt?:string;
  error?:string|{message:string};result?:{text?:string;url?:string;duration?:number;audioProcessing?:{type:string;status:string}};
  settings?:{modelId?:string;lora?:string;text?:string;direction?:string;directionWords?:string;seed?:number;language?:string;referenceSourceId?:string;referenceText?:string;
    /** Only in results of the earlier models: a ready-made speaker, and how they were told to speak. */ voice?:string;instruction?:string};
  source?:Source;referenceSource?:Source;saved?:Receipt;
};
export type VoiceWork={
  mode:Mode;draft:Draft;source:Source|null;reference:Source|null;referenceTextVersion:number;
  referenceAsr:ReturnType<typeof import('../../shared/voice-authoring.js').restoreReferenceAsr>;
  textSource:ReturnType<typeof import('../../shared/voice-authoring.js').restoreTextSource>;
  transcript:string;transcriptEdited:boolean;transcripts:Record<string,{text:string;edited:boolean}>;
  jobIds:string[];selectedJobId:string;resultName:string;
};
type MicState={status:string;elapsedSeconds:number;supported:boolean;error?:{code?:string};stopReason?:string};
export type VoiceContext=CreationContext<VoiceWork>&{chooseAsset:ChooseAsset;microphoneFactory?:typeof createVoiceMicrophone};
type Setup={status:string;message?:string;progress?:number};
type Catalog={setupStatus?:Setup;setup?:Setup;output?:{root:string};outputDirectory?:string;
  voices?:Source[];ttsModels?:Speech[]};
type Speech={modelId:string;ready:boolean;label?:string;loras?:{id:string;label:string}[]};
type Person={id:string;name:string;ownVoice?:{text:string;savedAt:string}};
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
  /** The person's own direction that is being put into English right now. */
  asking='';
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
    this.refs=voiceReferences({state:this.work,runtime:this,alive:()=>!this.signal.aborted,busy:()=>this.busy,
      referenceRequest,paint:this.paint,persist:this.save});
    this.cast=createVoiceAudition({request:this.request,getDraft:()=>{
      this.draft.character??=restoreCharacterDraft(undefined);return this.draft;
    },onChange:(edited?:boolean)=>edited?this.save(true):this.paint(),toast:(message='',details?:{kind:string})=>ctx.toast(message,details),
    setLine:(text='')=>{if(!this.draft.text.trim()||exampleLine(this.draft))Object.assign(this.draft,{text,voiceOffer:''})}});
    this.mic=(ctx.microphoneFactory||createVoiceMicrophone)({getWindow:()=>window,maxSeconds:120,onState:(v?:MicState)=>{
      if(!v||this.signal.aborted)return;
      this.micState=v;
      if(v.status==='error')this.error=microphoneProblem(v.error);
      this.paint();
      if(v.status==='idle'&&v.stopReason&&!this.ending)void this.finishRecording();
    }});
    this.micState=this.mic.getState();
  }
  get draft(){return this.work.draft}
  get tts(){return this.work.mode==='tts'}
  get character(){return this.tts&&this.draft.way==='character'}
  get modelId(){return this.tts?this.draft.model:this.draft.sttModel}
  get model(){return voiceRuntime(this.catalog,this.modelId)}
  get root(){return this.catalog?.output?.root||this.catalog?.outputDirectory}
  get speeches(){return this.catalog?.ttsModels||[]}
  get voices(){return this.catalog?.voices||[]}
  /** Characters whose own voice was chosen in Create › Character voice. */
  get people(){return ((this.cast.state.characters||[]) as Person[]).filter(person=>person.ownVoice)}
  get setupState(){return this.catalog?.setupStatus||this.catalog?.setup}
  get installing(){return this.settingUp||this.setupState?.status==='running'}
  /** Speech made here, one entry for the takes that were made together. */
  get batches(){return VoiceSession.together(this.jobs.filter(job=>job.kind==='tts'))}
  get otherBatches(){return VoiceSession.together(this.others)}
  private static together(rows:VoiceRun[]){
    const sets=new Map<string,VoiceRun[]>();
    for(const row of rows){const key=row.batchId||row.id,set=sets.get(key);if(set)set.push(row);else sets.set(key,[row])}
    return [...sets.values()].map(set=>set.sort((a,b)=>(a.take||0)-(b.take||0)));
  }
  /** The takes on the stage. */
  get lanes(){
    const shown=this.playingJob;if(!shown||!this.tts)return [];
    return (this.peek?this.otherBatches:this.batches).find(set=>set.some(job=>job.id===shown.id))||[shown];
  }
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
    this.running||this.casting)}
  get reason(){
    if(this.character)return this.cast.blocker();
    if(this.recording)return tr(this.micState.status==='requesting'?'microphoneRequesting':
      this.micState.status==='recording'?'microphoneRecording':'microphonePreparing',{time:Math.floor(this.micState.elapsedSeconds)});
    if(this.uploading)return tr('uploading');
    if(this.installing)return tr('installing');
    if(this.submitting)return tr('submitting');
    if(this.running)return phase(this.running);
    if(this.loading)return tr('refreshing');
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
    await Promise.allSettled([this.refresh(),this.poll(),this.refs.pollReferenceAsr(),this.character?this.characters():this.cast.load(false)]);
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
    this.refs.stopReferenceAsr();this.lifetime.abort();clearTimeout(this.timer);this.micEpoch++;this.mic.dispose();
  }
  async characters(){
    if(!this.cast.state.characters)await this.cast.load();
    if(!this.signal.aborted)await this.cast.poll();
  }
  change(){this.error='';this.save(true)}
  prepareSetting(field:string,value:unknown){
    if(this.busy)return;
    if(field==='writtenDirection'){
      if(!value||typeof value!=='object'||!('words' in value)||!('english' in value))return;
      const {words,english}=value,before=readerCode(this.work);
      if(!before||typeof words!=='string'||typeof english!=='string'||!words||!english||words.length>1000||english.length>1000)return;
      return ()=>{
        if(this.busy||readerCode(this.work)!==before)return false;
        this.draft.voiceOffer='voiceOffer' in value&&typeof value.voiceOffer==='string'?value.voiceOffer:'';
        this.draft.english={of:words,english};this.direct(words);return true;
      };
    }
    if(typeof value!=='string')return;
    if(field==='voice'){
      const before=readerCode(this.work),dial=rememberedDial(value);
      if(!before||!dial||before===value)return;
      return ()=>{
        if(this.busy||readerCode(this.work)!==before)return false;
        Object.assign(this.draft.dial,dial);this.draft.start=-1;this.change();return true;
      };
    }
    if(field==='direction'&&value.length<=1000)return ()=>{this.direct(value);return true};
  }
  // ---- who speaks and how
  /** One of the turned words; the direction the person wrote gives way to them. */
  turn(key:keyof Draft['dial'],index:number,event:Event){this.draft.dial[key]=index;this.draft.start=-1;this.ctx.workControls.select(event,'voice',readerCode(this.work));this.change()}
  begin(start:number,language:'ko'|'en',event?:Event){
    const from=VOICE_STARTS[start],text=from&&(language==='en'?from.textEn:from.textKo);
    if(!from||!text||this.submitting)return;
    Object.assign(this.draft,{text,voiceOffer:'',dial:{...from.dial},start,direction:''});
    if(event)this.ctx.workControls.select(event,'voice',readerCode(this.work));
    this.work.textSource=null;this.clearStage();this.change();
  }
  mix(){Object.assign(this.draft,{dial:mixedDial(),start:-1,direction:''});this.clearStage();this.change()}
  /** Back from the voices to the line and who says it. */
  toPlan(){this.clearStage();this.save(true)}
  private clearStage(){this.peek=undefined;this.work.selectedJobId='';this.work.resultName=''}
  direct(words:string,authored=false){
    const d=this.draft;d.direction=words;d.directionAuthored=authored&&!!words.trim();d.start=-1;
    if(words.trim())d.asRecorded=false;else if(this.work.reference)d.asRecorded=true;
    if(d.english?.of!==words.trim())d.english=null;
    this.change();
  }
  /** The model takes English only. What the person wrote is put into English, and shown, before anything is made. */
  async translate(){
    const of=this.draft.direction.trim();
    if(voiceDirection(this.work).english!==null)return true;
    if(this.asking===of)return false;
    this.asking=of;this.error='';this.paint();
    try{
      const found=await this.request('/api/voice/direction',{text:of});
      if(this.draft.direction.trim()!==of)return false;
      this.draft.english={of,english:found.english,...(found.look?{look:found.look}:{})};this.save(true);return true;
    }catch(e){
      if((e as {code?:string}).code==='no-ai')this.fail(Error(tr('directionNeedsAi')));else this.fail(e);
      return false;
    }finally{if(this.asking===of)this.asking='';this.paint()}
  }
  /** Everything after this is said by one voice: a kept one, a recording or a character's own. Without one, by new voices. */
  hold(voice:Source|null,words=voice?.referenceText||''){
    if(this.submitting||this.uploading)return;
    this.refs.stopReferenceAsr({forget:true});
    this.work.reference=voice;this.work.referenceTextVersion++;
    Object.assign(this.draft,{referenceText:words,asRecorded:true,direction:'',start:-1});
    this.clearStage();this.change();
    if(voice&&!words)void this.refs.startReferenceAsr();
  }
  /** A finished voice is kept under a name and goes on speaking. */
  async goOn(job:VoiceRun,name:string){return this.keep({runId:job.id,name})}
  async keep(body:{runId?:string;sourceId?:string;name:string;referenceText?:string}){
    if(this.uploading)return;
    this.uploading=true;this.error='';this.paint();
    let kept:Source|null=null;
    try{
      const reply=await this.request('/api/voice/voices',body);kept=restoreSource(reply.voice||reply);
      await this.refreshVoices();
    }catch(e){this.fail(e)}
    finally{this.uploading=false;this.paint()}
    if(kept&&!this.signal.aborted){
      if(body.runId){
        // Automatic reuse of the just-named take isn't a switch to a competing voice.
        this.draft.voiceOffer='';this.hold(kept);
      }else if(this.work.reference?.id===kept.id){this.work.reference=kept;this.change()}
    }
  }
  async letGo(id:string){
    if(this.busy)return;
    try{await this.request('/api/voice/voices/'+encodeURIComponent(id),{},'DELETE');await this.refreshVoices();this.paint()}
    catch(e){this.fail(e)}
  }
  private async refreshVoices(){
    const reply=await this.request('/api/voice/voices');
    if(this.catalog)this.catalog={...this.catalog,voices:reply.items||reply.voices||[]};
  }
  async speakAs(id:string){
    const person=this.people.find(one=>one.id===id);
    if(!person?.ownVoice||this.uploading)return;
    this.uploading=true;this.error='';this.paint();
    let source:Source|null=null;
    try{
      const reply=await this.ctx.fetcher(castPath+'/characters/'+encodeURIComponent(id)+'/voice?v='+encodeURIComponent(person.ownVoice.savedAt),{signal:this.signal});
      if(!reply.ok)throw Error(tr('sourceMissing'));
      const sound=await reply.blob();
      source=await this.readSource({name:person.name,dataUrl:await readMedia(new File([sound],person.name+'.'+(sound.type.split('/')[1]||'wav').replace('mpeg','mp3'),{type:sound.type}),this.signal)});
    }catch(e){this.fail(e)}
    finally{this.uploading=false;this.paint()}
    if(source&&!this.signal.aborted)this.hold({...source,name:person.name},person.ownVoice.text);
  }
  mode(value:Mode){
    if(this.busy)return;
    this.ctx.workControls.invalidate();
    this.work.mode=value;this.peek=undefined;this.change();
    if(this.character)void this.characters();else void this.otherTakes();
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
    // Speech goes on the stage only when it is made or chosen there; a transcript also when nothing else is.
    if(select||run.kind==='stt'&&!w.selectedJobId)w.selectedJobId=run.id;
    if(w.selectedJobId===run.id&&run.kind==='stt'&&this.matchesSource(run)&&run.status==='complete'&&typeof run.result?.text==='string'){
      const edit=w.transcripts[run.id];
      w.transcript=bounded(edit?.text??run.result.text,64000);w.transcriptEdited=!!edit?.edited;
    }
  }
  select(job:VoiceRun){
    if(this.busy)return;
    this.peek=undefined;this.work.mode=job.kind;this.work.resultName='';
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
    if(this.tts&&!await this.translate()||this.busy||this.signal.aborted)return;
    this.mutations++;this.submitting=true;this.error='';this.paint();
    try{
      const value=await this.request('/api/voice/runs',voicePayload(this.work));
      const run=value.run||value;
      if(!validId(run.id)||run.kind!==this.work.mode||run.purpose==='reference')throw Error(tr('error'));
      if(!this.tts){this.work.transcript='';this.work.transcriptEdited=false}
      this.work.resultName='';
      for(const one of [...(value.runs||[run])].reverse())this.accept(one,true);
      // Pressed again, other numbers make other voices.
      if(this.tts)this.draft.seed=(this.draft.seed+voiceTakes(this.work))%2147483648;
      this.save(true);
    }catch(e){this.fail(e)}
    finally{this.submitting=false;this.paint()}
  }
  async cancel(){
    if(this.cast.auditioning())return this.cast.cancel();
    const jobs=this.jobs.filter(active).reverse();if(!jobs.length||this.cancelling)return;
    this.mutations++;this.cancelling=true;this.paint();
    try{for(const job of jobs){const data=await this.request(runPath(job.id),{},'DELETE');this.accept(data.run||data)}this.save()}
    catch(e){this.fail(e)}
    finally{this.cancelling=false;this.paint()}
  }
  async saveResult(job:VoiceRun){
    if(this.saving||this.submitting||this.peek||!(this.tts?this.lanes:[this.playingJob]).includes(job)||job.status!=='complete'||hasSavedResult(job))return;
    const w=this.work,name=w.resultName.trim()&&w.resultName.trim()+(this.lanes.length>1?' '+job.take:'');
    if(job.kind==='tts'&&folderInvalid(this.draft.folder||'')){this.error=tr('saveFolderHelp');this.paint();return}
    const body={...(name?{name}:{}),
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
      w.draft={...restoreVoiceDraft(v) as Draft,sttLanguage:d.sttLanguage,sttModel:d.sttModel,folder:d.folder,takes:d.takes};
      w.reference=restoreReference(job.referenceSource,v);w.referenceTextVersion++;
      if(this.peek)this.clearStage();
    }else{
      d.sttLanguage=v.language||'Auto';d.sttModel=sttModel(v.modelId);w.source=restoreSource(job.source)||w.source;
    }
    if(job.kind==='tts')this.work.textSource=null;
    this.mode(job.kind);
  }
  shape(url:string){return loadVoiceShape(url,window,this.ctx.fetcher)}
  private replaceSource(source:Source|null){
    const w=this.work;
    if(w.source?.id!==source?.id||w.source?.revision!==source?.revision){
      w.transcript='';w.transcriptEdited=false;w.resultName='';
    }
    w.source=source;
  }
  remove(purpose:Purpose){
    if(this.busy)return;
    if(purpose==='reference')return this.hold(null);
    this.replaceSource(null);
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
  async upload(input:File|{assetId:string},purpose:Purpose,micToken?:number){
    if(this.signal.aborted||this.uploading||this.busy&&micToken===undefined)return false;
    this.uploading=true;this.error='';this.paint();
    const w=this.work;
    let held:Source|null=null;
    try{
      const body=input instanceof File?{name:input.name,dataUrl:await readMedia(input,this.signal)}:input;
      if(this.signal.aborted||micToken!==undefined&&micToken!==this.micEpoch)return false;
      const source=await this.readSource(body);
      if(purpose==='reference')w.mode='tts';else{this.replaceSource(source);w.mode='stt'}
      if(purpose==='reference')held=source;else{this.peek=undefined;this.save(true)}
      return true;
    }catch(e){this.fail(e);return false}
    finally{
      this.uploading=false;this.paint();
      if(held)this.hold(held);
    }
  }
  async record(){
    if(this.tts||this.busy||!this.model?.ready||this.signal.aborted)return;
    this.micEpoch++;this.error='';
    try{await this.mic.start()}catch(e){if((e as Error).name!=='AbortError'){this.error=microphoneProblem(e as {code?:string});this.paint()}}
  }
  abortRecording(){if(this.uploading)return;this.micEpoch++;this.ending=false;this.mic.cancel();this.paint()}
  async finishRecording(){
    if(this.ending||this.tts||this.signal.aborted)return;
    const token=this.micEpoch;this.ending=true;this.paint();
    try{
      const capture=await this.mic.stop();
      if(!capture||token!==this.micEpoch||this.signal.aborted)return;
      if(await this.upload(capture.file,'source',token)&&token===this.micEpoch&&!this.signal.aborted){
        this.ending=false;await this.generate();
      }
    }catch(e){if(token===this.micEpoch)this.fail(e)}
    finally{if(token===this.micEpoch){this.ending=false;this.paint()}}
  }
}
