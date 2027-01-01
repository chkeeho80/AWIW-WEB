// The star in Create › Video: what it sees of the work, what an earlier picture can be here, and the changes it may put in.
import {koEn} from '../../../shared/i18n.js';
import type {Change} from '../../data/ask-star.ts';
import type {VideoSession} from '../../data/create-video.ts';
import type {Habit} from '../../data/star-voice.ts';
import type {Earlier} from '../../data/image-assistance.ts';
import {changedText,habitText,StarHost,swapped,type Done,type Use} from '../../parts/star/host.ts';

type Hooks={session:()=>VideoSession;root:()=>ShadowRoot;id:()=>string;usable:()=>boolean;model:()=>string;/** One setting as it shall be, when the model can. */prepare:(field:string,value:unknown)=>(()=>boolean)|undefined;/** Whatever lay over the work is put away. */ready:()=>void;repaint:()=>void};

export class VideoStar extends StarHost{
  private at:Hooks;
  constructor(at:Hooks){super();this.at=at}
  private get s(){return this.at.session()}
  protected usable(){return this.at.usable()}
  protected changed(){if(this.speaking)this.at.ready();this.at.repaint()}
  protected get working(){return this.s.locked||this.s.progress.active}
  get making(){return 'video' as const}
  work(){const id=this.at.id();return id?{kind:'video',id}:undefined}
  words(){return this.s.words}
  values(){
    const {draft:d}=this.s;
    return {model:this.at.model(),size:`${d.width} × ${d.height}`,seconds:d.frames/d.fps,steps:d.steps,loras:d.loras.map(row=>({name:row.name,strength:row.strengthModel}))};
  }
  marks(){
    const root=this.at.root();
    return {words:root.querySelector('.prompt'),picture:root.querySelector('.studio :is(video,.start-image,.film)'),values:root.querySelector('.how .chips')};
  }
  uses(item:Earlier):Use[]{
    return this.s.locked?[]:[{id:'start',label:koEn('이 그림에서 시작','Start from this picture'),to:'picture',run:async()=>{
      try{return await this.s.handoff('image',{assetId:item.id})?'leave':undefined}catch(error){this.s.fail(error);return 'leave'}
    }}];
  }
  habitual(){const {draft:d}=this.s;return {making:'video' as const,values:{size:`${d.width} × ${d.height}`,seconds:d.frames/d.fps}}}
  settle(habit:Habit){
    const {s}=this,{work}=s,{draft}=work,put=this.at.prepare(habit.what,habit.value);
    return put&&(()=>{
      const {width,height,frames}=draft;
      if(!put())return;
      return {text:habitText(habit),undo:()=>{if(this.s.work===work&&s.canEdit()){Object.assign(draft,{width,height,frames});s.changed()}}};
    });
  }
  settled(){
    const {work}=this.s,{prompt:_,...was}=structuredClone(work.draft);
    return ()=>{if(this.s.work===work){Object.assign(work.draft,was);this.s.changed()}};
  }
  change(change:Change):Done|undefined{
    const {s}=this,{work}=s,{draft}=work,here=()=>this.s.work===work&&s.canEdit();
    if(!s.canEdit()||change.what==='cfg')return;
    if(change.what==='words'){
      const put=swapped(s.words,change);if(!put)return;
      s.write(put.text);return {text:changedText(change),undo:()=>{if(here())s.write(put.back(s.words))}};
    }
    if(change.what==='lora'){
      const row=draft.loras.find(({name})=>name===change.from);if(!row)return;
      const {strengthModel,strengthClip}=row;
      row.strengthModel=change.to;if(strengthClip===strengthModel)row.strengthClip=change.to;s.changed();
      return {text:changedText(change,this.short(change.from)),undo:()=>{if(here()){Object.assign(row,{strengthModel,strengthClip});s.changed()}}};
    }
    const was=draft.steps;draft.steps=change.to;s.changed();
    return {text:changedText(change),undo:()=>{if(here()){draft.steps=was;s.changed()}}};
  }
}
