// The star in Create › Image: what it sees of the work, what an earlier picture can be here, and the changes it may put in.
import {css} from 'lit';
import {koEn} from '../../../shared/i18n.js';
import type {Change} from '../../data/ask-star.ts';
import type {Habit} from '../../data/star-voice.ts';
import type {Earlier} from '../../data/image-assistance.ts';
import type {ImageSession} from '../../data/create-image.ts';
import {imageActive} from '../../data/create-image.ts';
import {imageOutputFiles} from '../../../shared/image-draft.js';
import {changedText,habitText,StarHost,swapped,type Done,type Making,type Use} from '../../parts/star/host.ts';
import {starFriend} from '../../parts/star/friend.ts';
import type {EarlierPictures} from './earlier.ts';

type Hooks={
  session:()=>ImageSession;root:()=>ShadowRoot;id:()=>string;save:()=>void;model:()=>string;earlier:()=>EarlierPictures;usable:()=>boolean;
  /** The words can be written, also while a picture is being made. */
  writable:()=>boolean;
  /** The composer is opened for reading, and whatever lay over the work is put away. */
  ready:()=>void;/** False when the model can not make it so. */shape:(value:string)=>boolean;repaint:()=>void;
  /** What is written is sent off to be made; the number of the picture on its way. */
  make:()=>Promise<string|undefined>;
};

export class ImageStar extends StarHost{
  private at:Hooks;
  constructor(at:Hooks){super();this.at=at}
  protected usable(){return this.at.usable()}
  protected changed(){if(this.speaking)this.at.ready();this.at.repaint()}
  protected get working(){const s=this.at.session();return s.busy||!!s.running}
  private ran='';
  /** A picture just came out. Beside the one before it from the same words, the star may have a favourite. */
  made(){
    const s=this.at.session(),{work,selected:job}=s,{ran}=this;
    if(s.running){this.ran=s.running.promptId;return}
    if(!ran||job?.promptId!==ran||job.status!=='complete')return;
    this.ran='';
    const now=imageOutputFiles(job),two=now.length>1,before=two?job:s.jobs.slice(s.jobs.indexOf(job)+1).find(row=>row.status==='complete'&&imageOutputFiles(row).length&&row.settings?.prompt===job.settings?.prompt);
    if(!now.length||!before||!job.settings?.prompt||work.fix.root||work.twos.some(ids=>ids.includes(ran)))return;
    void starFriend.made(this,imageOutputFiles(before)[0].url,now[two?1:0].url,side=>{
      if(this.at.session().work!==work)return;
      work.selectedId=(side==='left'?before:job).promptId;work.file=two&&side==='right'?1:0;this.at.save();void s.poll();
    });
  }
  get making(){return 'image' as const}
  private onItsWay(id:string):Making{
    const s=this.at.session(),job=()=>s.jobs.find(row=>row.promptId===id);
    return {id,ready:async signal=>{
      while(!signal.aborted&&(!job()||imageActive(job()!)))await new Promise(done=>setTimeout(done,300));
      return imageOutputFiles(job())[0]?.url;
    }};
  }
  async make(){const id=await this.at.make();return id?this.onItsWay(id):undefined}
  latest(words:string){
    const s=this.at.session(),job=s.jobs.find(row=>row.status==='complete'&&imageOutputFiles(row).length&&row.settings?.prompt===words&&row.settings.recipeId===s.draft.recipeId);
    return job&&this.onItsWay(job.promptId);
  }
  show(id:string){const s=this.at.session();s.work.selectedId=id;s.work.file=0;this.at.save();void s.poll()}
  work(){const id=this.at.id();return id?{kind:'image',id}:undefined}
  words(){return this.at.session().draft.prompt}
  values(){
    const {draft:d}=this.at.session(),{steps,cfg}=d.generation;
    return {model:this.at.model(),size:`${d.width} × ${d.height}`,steps,cfg,loras:d.loras.map(row=>({name:row.name,strength:row.strengthModel}))};
  }
  marks(){
    const root=this.at.root();
    return {words:root.querySelector('.prompt')||root.querySelector('.ask'),picture:root.querySelector('.stage :is(.result,.two,.paper)'),values:root.querySelector('.how .chips')};
  }
  named(item:Earlier){return this.at.earlier().said(item)}
  short(file:string){return this.at.earlier().said({base:file,loras:[]}).name}
  uses(item:Earlier):Use[]{
    const earlier=this.at.earlier(),s=this.at.session();
    return [
      {id:'start',label:koEn('이 그림에서 시작','Start from this picture'),to:'picture',run:async()=>{earlier.start(item);return 'leave'}},
      ...item.ready&&!earlier.like(item)&&s.ready?[{id:'both',label:koEn('둘 다 만들어 비교','Create both to compare'),to:'picture' as const,run:async()=>{await earlier.both(item);return earlier.comparing?'leave' as const:undefined}}]:[],
      ...item.ready?[{id:'set',label:koEn('이 설정으로 만들기','Use these settings'),to:'values' as const,run:()=>earlier.useThere(item)}]:[]
    ];
  }
  habitual(){
    const {draft:d,recipe:r}=this.at.session();
    return {making:'image' as const,values:{...r?.modelSelection&&d.modelName?{model:d.modelName}:{},size:`${d.width} × ${d.height}`,loras:d.loras.map(row=>({name:row.name,strength:row.strengthModel}))}};
  }
  settle(habit:Habit){
    const s=this.at.session(),{work,draft}=s,{item,what,value}=habit;
    if(!this.at.writable()||s.submissionBlocked)return;
    if(what!=='shape')return item&&(()=>this.at.earlier().useThere(item));
    return ()=>{
      const {width,height}=draft;
      if(!this.at.shape(String(value)))return;
      return {text:habitText(habit),undo:()=>{if(this.at.session().work===work){Object.assign(draft,{width,height});this.at.save();this.at.repaint()}}};
    };
  }
  settled(){
    const {work}=this.at.session(),{prompt:_,...was}=structuredClone(work.draft);
    return ()=>{if(this.at.session().work===work){Object.assign(work.draft,was);this.at.save();this.at.repaint()}};
  }
  change(change:Change):Done|undefined{
    const s=this.at.session(),{work}=s,{draft}=work,here=()=>this.at.session().work===work,{save}=this.at;
    if(!this.at.writable()||s.submissionBlocked)return;
    if(change.what==='words'){
      const put=swapped(draft.prompt,change);if(!put)return;
      draft.prompt=put.text;save();
      return {text:changedText(change),undo:()=>{if(here()){draft.prompt=put.back(draft.prompt);save()}}};
    }
    if(change.what==='lora'){
      const row=draft.loras.find(({name})=>name===change.from);if(!row)return;
      const {strengthModel,strengthClip}=row;
      row.strengthModel=change.to;if(strengthClip===strengthModel)row.strengthClip=change.to;save();
      return {text:changedText(change,this.short(change.from)),undo:()=>{if(here()){Object.assign(row,{strengthModel,strengthClip});save()}}};
    }
    const {what}=change,was=draft.generation[what];
    draft.generation[what]=change.to;save();
    return {text:changedText(change),undo:()=>{if(here()){draft.generation[what]=was;save()}}};
  }
}

export const askStyles=css`
  main[data-speaking] :is(.earlier,.ideas) {opacity:0;pointer-events:none}
  main[data-speaking=both] .stage>:is(.wash,.result-frame,.two) {opacity:0;transition:opacity var(--duration-slow)}
`;
