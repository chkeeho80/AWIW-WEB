import {readEnvironments} from '../../data/comfy-environments.ts';
import {isPreparing} from '../../data/first-run.ts';
import {create,currentJob,stopMaking,suggest,type HomeJob,type HomeKind,type HomeModel,type Plan} from '../../data/home.ts';
import type {Adjusted} from './adjust.ts';
import type {HomeContext} from './context.ts';
import {getLocale} from '../../../shared/i18n.js';
import {modelName,tr} from './text.ts';

type Option={id:string;label:string;main?:boolean;focus?:boolean};
export type Status={text:string;options?:Option[];wide?:'writer'|'model'|'choice';
  /** Models to pick one of, and the one picked now. */
  models?:{id:string;name:string;about:string;size:string;licence:string}[];chosen?:string};
type Stage={
  changed():void;
  /** A galaxy rises from the sentence, takes on a kind's colours, or fades away. */
  gather(idea:string,kind:HomeKind|'auto'):void;
  recolour(kind:HomeKind):void;
  dissolve():void;
  land(job:HomeJob):void;
  /** The sentence is back in the middle, with these words in it. */
  returned(idea:string):void;
};
type Made={id?:string;intent?:unknown;writer:string};
const ACTIVE=['downloading','preparing','generating','saving','aligning'];
const ABOUT:Record<string,string>={'z-image-turbo':'about_z',krea2:'about_krea','moss-image':'about_moss'};
const gigabytes=(bytes:number)=>Math.max(.1,bytes/1e9).toFixed(1);
class GivenUp extends Error {}

/** One sentence on its way to one result: the draft, the choices it needs from the person, and the job on the server. */
export class Making {
  busy=false;
  /** The sentence being made; it stands above the galaxy. */
  said='';
  status:Status|null=null;
  /** The draft on the table while the person adjusts it. */
  draft:Plan|null=null;
  private answer?:(id:string)=>void;
  private adjusted?:(result:Adjusted|null)=>void;
  private readonly stage:Stage;
  private readonly context:HomeContext;
  private readonly signal:AbortSignal;
  constructor(stage:Stage,context:HomeContext,signal:AbortSignal){this.stage=stage;this.context=context;this.signal=signal;}

  private say(status:Status|null){this.status=status;this.stage.changed()}
  /** Waits for one of the options; "cancel" gives the whole sentence up. */
  private async ask(status:Status){
    const id=await new Promise<string>(done=>{this.answer=done;this.say(status)});
    if(id==='cancel')throw new GivenUp();
    this.say({text:tr('thinking')});
    return id;
  }
  press(id:string){
    if(id==='stop')void stopMaking().catch(()=>{});
    // What could not be made stays written down, to be tried again.
    else if(id==='close')this.settle(this.said);
    else this.answer?.(id);
  }
  finishAdjusting(result:Adjusted|null){this.adjusted?.(result)}
  settle(idea=''){
    this.busy=false;this.said='';this.draft=null;
    this.say(null);
    this.stage.returned(idea);
  }
  private fail(message:string){
    this.stage.dissolve();
    this.busy=false;this.draft=null;
    this.say({text:message,options:[{id:'close',label:tr('close')}]});
  }

  async submit(idea:string,kind:HomeKind|'auto',{adjust,suggestPair}:{adjust:boolean;suggestPair:boolean}){
    this.busy=true;this.said=idea;
    this.stage.gather(idea,kind);
    this.say({text:tr('thinking')});
    try{
      const request={idea,kind,...(suggestPair?{suggestPair}:{}),language:getLocale()==='en'?'en':'ko'};
      let plan=await this.plan(request);
      // The engine is still being prepared: the draft is made again once the models can be seen.
      if(!plan.environment&&plan.kind!=='voice'&&await this.engineComes())plan=await this.plan(request);
      this.stage.recolour(plan.kind);
      if(plan.brain?.kind==='paid'&&plan.brain.name)this.say({text:tr('thinkingWith',{name:plan.brain.name})});
      if(!plan.environment&&plan.kind!=='voice'){this.fail(tr('noEngine'));return;}
      const reviewedPicks=adjust?await this.adjust(plan):undefined;
      await this.chooseModel(plan);
      const job=await create({...asked(plan),idea,reviewedPicks});
      this.signal.throwIfAborted();
      await this.watch({id:job?.id,intent:this.context.reviewCues(plan,!!plan.editedFields),writer:this.context.writerLabel(plan.brain)});
    }catch(error){
      if(this.signal.aborted)return;
      if(error instanceof GivenUp){this.stage.dissolve();this.settle(idea);return;}
      const {code,message}=error as Error&{code?:string};
      this.fail(code==='no-engine'?tr('noEngine'):tr('failed',{message}));
    }
  }
  /** The AI is asked; it can be given up while it thinks. */
  private async suggested(request:object){
    const stop=new AbortController();
    this.answer=()=>stop.abort();
    this.say({text:tr('thinking'),options:[{id:'cancel',label:tr('cancel')}]});
    try{return await suggest(request,AbortSignal.any([this.signal,stop.signal]));}
    catch(error){throw stop.signal.aborted?new GivenUp():error;}
    finally{this.answer=undefined;if(!this.signal.aborted)this.say({text:tr('thinking')});}
  }
  private async plan(request:object){
    const plan=await this.suggested(request),offer=plan.writerOffer;
    if(!offer)return plan;
    const {text,options}=this.context.pictureWriter(offer);
    const id=await this.ask({text,wide:'writer',options:[...options.map(({id,title,best})=>({id,label:title,main:!!best})),{id:'cancel',label:tr('cancel'),focus:true}]});
    return this.suggested({...request,writerChoice:{token:offer.token,id}});
  }
  private async adjust(plan:Plan){
    const result=await new Promise<Adjusted|null>(done=>{this.adjusted=done;this.draft=plan;this.say(null)});
    if(!result)throw new GivenUp();
    this.draft=null;
    Object.assign(plan,result.changes);
    if(Object.keys(result.changes).length)plan.editedFields=Object.keys(result.changes);
    this.say({text:tr('thinking')});
    return result.picked;
  }
  /** Another model Reminique would pick, or a model that is not on this PC yet: the person decides. */
  private async chooseModel(plan:Plan){
    const other=plan.kind==='image'&&this.context.pictureChoice(plan,plan.models),cancel={id:'cancel',label:tr('cancel')};
    if(other){
      const id=await this.ask({text:other.reason,wide:'model',options:[{id:'keep',label:other.keep,main:true,focus:true},{id:'use',label:other.use},cancel]});
      if(id==='use')plan.model=other.model;
      return;
    }
    const chosen=plan.models?.find(item=>item.id===plan.model);
    if(chosen?.owned!==false)return;
    if(plan.kind==='image'){plan.model=await this.pickModel(plan.models!,plan.model);return;}
    const owned=plan.models!.find(item=>item.owned&&!(item.id==='minimax-h3'&&Number(plan.seconds)<5)),model=modelName(plan.model);
    const text=chosen.missingBytes?tr('needs',{model,gb:gigabytes(chosen.missingBytes)}):tr('needsNoSize',{model});
    const id=await this.ask({text,options:[{id:'download',label:tr('downloadMake'),main:true},
      ...(owned?[{id:owned.id,label:tr('useOwned',{model:modelName(owned.id)})}]:[]),cancel]});
    if(id!=='download')plan.model=id;
  }

  /** The picture models side by side: what each is good at, its size and its licence. */
  private async pickModel(models:HomeModel[],first:string){
    const rows=models.map(({id,owned,missingBytes,license})=>({id,name:modelName(id),about:ABOUT[id]?tr(ABOUT[id]!):'',
      size:owned?tr('here'):missingBytes?gigabytes(missingBytes)+' GB':'',licence:license==='apache-2.0'?tr('free'):license==='krea-community'?tr('krea'):''}));
    for(let chosen=first;;){
      const {owned,missingBytes}=models.find(({id})=>id===chosen)!;
      const go=owned?tr('makeNow'):tr('downloadMake')+(missingBytes?` · ${gigabytes(missingBytes)} GB`:'');
      const id=await new Promise<string>(done=>{this.answer=done;this.say({text:tr('pickModel'),wide:'choice',models:rows,chosen,options:[{id:'go',label:go,main:true,focus:chosen===first},{id:'cancel',label:tr('cancel')}]});});
      if(id==='cancel')throw new GivenUp();
      if(id==='go'){this.say({text:tr('thinking')});return chosen;}
      chosen=id;
    }
  }
  /** Waits while the built-in ComfyUI is being prepared; false when nothing prepares it. */
  private async engineComes(){
    let left=false;
    for(;;){
      const {items,builtin}=await readEnvironments(this.signal);
      if(items.length){this.say({text:tr('thinking')});return true;}
      if(!isPreparing(builtin?.status))return false;
      this.answer=()=>{left=true;};
      if(this.status?.text!==tr('engineSoon'))this.say({text:tr('engineSoon'),options:[{id:'cancel',label:tr('cancel')}]});
      for(let i=0;i<10&&!left;i++)if(!await this.pause(300))this.signal.throwIfAborted();
      if(left)throw new GivenUp();
    }
  }

  /** A result still being made when Home opens picks up where it is. Gives back the last job when it is over. */
  async resume(){
    const job=await currentJob(this.signal).catch(()=>null);
    if(job&&ACTIVE.includes(job.status))void this.watch();
    else return job;
  }
  private async watch(made?:Made){
    for(;;){
      let job:HomeJob|null;
      try{job=await currentJob(this.signal)}
      catch{if(!await this.pause(2000))return;continue;}
      // The app was started again meanwhile: nothing is being made any more.
      if(!job){if(this.busy){this.stage.dissolve();this.settle(this.said);}return;}
      if(ACTIVE.includes(job.status)){
        if(!this.busy){this.busy=true;this.said=job.idea||'';this.stage.gather('',job.kind);}
        this.say({text:[made?.writer,progress(job)].filter(Boolean).join(' · '),options:[{id:'stop',label:tr('stop')}]});
        if(!await this.pause(1200))return;
        continue;
      }
      if(job.status==='complete'&&job.result){
        if(made?.id&&job.id===made.id)job.intent=made.intent;
        this.say(null);
        this.stage.land(job);
      }else if(job.status==='stopped'){this.stage.dissolve();this.settle(job.idea||this.said);}
      else if(job.status==='failed')this.fail(tr('failed',{message:job.error||''}));
      return;
    }
  }
  /** False when Home was left meanwhile. */
  private async pause(ms:number){
    await new Promise(done=>setTimeout(done,ms));
    return !this.signal.aborted;
  }
}
/** What the server takes to make each kind, out of everything it drafted. */
function asked(plan:Plan){
  const names=['kind','model','prompt','shape','editedFields',...(plan.kind==='image'?['pictureReceipt']:['sfxReceipt','voiceReceipt','musicReceipt','videoReceipt',
    'bpm','generateAudio','lyrics','seconds','instruction'])];
  return Object.fromEntries(names.map(name=>[name,plan[name as 'prompt']]));
}
function progress({status,download,progress}:HomeJob){
  if(status==='downloading'&&download)return tr('downloading')+(download.totalBytes?` · ${Math.floor(download.completedBytes/download.totalBytes*100)}%`:'');
  if(status==='preparing'||status==='saving'||status==='aligning')return tr(status);
  // A picture being saved: its model file may be read once first, for the name Civitai knows it by.
  if(progress?.stage==='saving'){const read=progress.node?.percent;return typeof read==='number'?`${tr('reading')} · ${Math.floor(read)}%`:tr('saving');}
  const percent=Math.floor(progress?.percent||0);
  return percent?`${tr('generating')} · ${percent}%`:tr('loading');
}
